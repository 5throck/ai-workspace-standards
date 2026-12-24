/** List, read and write. Every operation runs in a tool container (spike S3 ruling), so the
 * server never opens a path that a script could have turned into a link. */
import { lstatSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeniedName } from "../tenant-files";
import type { WorkspaceConfig } from "./config";
import { parseToolPath, ToolError, type WorkspaceDirs } from "./paths";
import { runTool, type RunRequest, type RunResult } from "./runner";

export interface FileBackend {
  list(d: WorkspaceDirs, path: string, signal?: AbortSignal): Promise<string[]>;
  read(d: WorkspaceDirs, path: string, range?: { from: number; to: number }, signal?: AbortSignal): Promise<{ text: string; totalLines: number }>;
  write(d: WorkspaceDirs, path: string, content: string, signal?: AbortSignal): Promise<{ bytes: number }>;
}

const FS_TIMEOUT_MS = 30_000;
// A 256 KiB read can grow up to six times as JSON.
const FS_OUTPUT_BYTES = 2 * 1024 * 1024;
/** Same as the limit in docker/tools/cow-fs.ts. */
export const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;

/** Bytes of all regular files below `dir`. Links are not followed. */
function usedBytes(dir: string): number {
  let total = 0;
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    try {
      if (d.isDirectory()) total += usedBytes(p);
      else if (d.isFile()) total += lstatSync(p).size;
    } catch (e) {
      if ((e as { code?: string }).code !== "ENOENT") throw e;
    }
  }
  return total;
}

/** Size of the file that a write would replace; 0 when a component is a link or missing. */
function replacedBytes(base: string, rel: string): number {
  let cur = base;
  try {
    for (const s of rel.split("/")) {
      cur = join(cur, s);
      if (lstatSync(cur).isSymbolicLink()) return 0;
    }
    const st = lstatSync(cur);
    return st.isFile() ? st.size : 0;
  } catch {
    return 0;
  }
}

export class ContainerFileBackend implements FileBackend {
  /** Writes of one workspace queue up, so the quota check and the write cannot interleave. */
  private queues = new Map<string, Promise<unknown>>();

  constructor(
    private readonly cfg: WorkspaceConfig,
    private readonly run: (cfg: WorkspaceConfig, r: RunRequest) => Promise<RunResult> = runTool,
  ) {}

  /** One file operation in a container. Each is safe to repeat (a write replaces the whole file
   * by rename, and a timed out container is removed first), so a timeout is tried once more. */
  private async container(d: WorkspaceDirs, argv: string[], signal: AbortSignal | undefined, extra: Partial<RunRequest>): Promise<RunResult> {
    for (let attempt = 1; ; attempt++) {
      const started = Date.now();
      const r = await this.run(this.cfg, {
        kind: "fs",
        argv,
        dirs: d,
        teamDir: d.team ?? "",
        timeoutMs: FS_TIMEOUT_MS,
        signal: signal ?? new AbortController().signal,
        maxOutputBytes: FS_OUTPUT_BYTES,
        readOnly: argv[0] !== "write",
        ...extra,
      });
      if (!r.timedOut || r.cancelled || attempt === 2) return r;
      console.warn(`[workspace] file ${argv[0]} timed out after ${Date.now() - started} ms; trying once more`);
    }
  }

  private async fs(d: WorkspaceDirs, argv: string[], signal: AbortSignal | undefined, stdin?: string | Uint8Array): Promise<any> {
    const r = await this.container(d, argv, signal, { stdin });
    if (r.cancelled) throw new ToolError("cancelled");
    if (r.timedOut) throw new ToolError("the file operation timed out");
    let out: any;
    try {
      out = JSON.parse(r.stdout);
    } catch {
      console.error(`[workspace] file container failed (exit ${r.exitCode}): ${r.stderr.slice(-500)}`);
      throw new ToolError("the file operation failed. The error was logged.");
    }
    if (!out.ok) throw new ToolError(String(out.error));
    return out;
  }

  async list(d: WorkspaceDirs, path: string, signal?: AbortSignal): Promise<string[]> {
    if (path !== "") parseToolPath(path, "read");
    const out = await this.fs(d, ["list", path], signal);
    const entries = (out.entries as string[]).filter((e) => !e.split("/").some((s) => isDeniedName(s.toLowerCase())));
    return out.truncated ? [...entries, "(more files were not listed)"] : entries;
  }

  async read(d: WorkspaceDirs, path: string, range?: { from: number; to: number }, signal?: AbortSignal) {
    parseToolPath(path, "read");
    const out = await this.fs(d, ["read", path, ...(range ? [String(range.from), String(range.to)] : [])], signal);
    return { text: out.text as string, totalLines: out.totalLines as number };
  }

  async write(d: WorkspaceDirs, path: string, content: string, signal?: AbortSignal) {
    const { root, rel } = parseToolPath(path, "write");
    return this.store(d, path, root === "shared" ? d.shared : d.conversation, rel, content, signal);
  }

  /** An uploaded file into inputs/, which tools cannot write. Written inside a container like
   * every other file, so a link that a script left there cannot lead out of the workspace. */
  async writeUpload(d: WorkspaceDirs, name: string, content: Uint8Array) {
    const path = `inputs/${name}`;
    const { rel } = parseToolPath(path, "read");
    if (name.includes("/")) throw new ToolError("an upload name must not hold a folder");
    return this.store(d, path, d.conversation, rel, content);
  }

  /** The bytes of one file, read inside a container. */
  async download(d: WorkspaceDirs, path: string): Promise<Uint8Array> {
    parseToolPath(path, "read");
    const r = await this.container(d, ["cat", path], undefined, { raw: true, maxOutputBytes: MAX_DOWNLOAD_BYTES });
    if (r.exitCode !== 0 || r.timedOut || r.cancelled || r.truncated || !r.bytes) throw new ToolError("the file cannot be downloaded");
    return r.bytes;
  }

  private async store(d: WorkspaceDirs, path: string, base: string, rel: string, content: string | Uint8Array, signal?: AbortSignal) {
    const next = (this.queues.get(d.key) ?? Promise.resolve())
      .catch(() => {})
      .then(async () => {
        const after = usedBytes(dirname(d.shared)) - replacedBytes(base, rel) + Buffer.byteLength(content);
        if (after > this.cfg.quotaBytes) throw new ToolError(`the workspace quota of ${this.cfg.quotaBytes} bytes would be exceeded`);
        const out = await this.fs(d, ["write", path], signal, content);
        return { bytes: out.bytes as number };
      });
    this.queues.set(d.key, next);
    try {
      return await next;
    } finally {
      if (this.queues.get(d.key) === next) this.queues.delete(d.key);
    }
  }
}
