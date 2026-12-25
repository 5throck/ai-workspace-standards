/** One container for each call, through the Docker CLI and the broker. The argument list here
 * must match the broker's tool profile exactly. */
import { dirname } from "node:path";
import { redactText } from "../redaction";
import type { WorkspaceConfig } from "./config";
import { ToolError, type WorkspaceDirs } from "./paths";
import { above, quotaMessage, usage, type Usage } from "./quota";

export interface RunRequest {
  kind: "script" | "code" | "fs";
  /** Arguments after the cow-tool subcommand. */
  argv: string[];
  stdin?: string | Uint8Array;
  dirs: WorkspaceDirs;
  /** "" = no team mount. */
  teamDir: string;
  timeoutMs: number;
  signal: AbortSignal;
  /** Bytes kept for each stream (the end). Default 64 KiB. */
  maxOutputBytes?: number;
  /** Mount the workspace folders read-only. */
  readOnly?: boolean;
  /** Container name, when the caller must be able to remove it later. Must match the broker's rule. */
  name?: string;
  /** Longest wait for a free container slot of this user. Default 30 s. */
  slotWaitMs?: number;
  /** Return stdout as bytes, unchanged, in `bytes` (file downloads). */
  raw?: boolean;
}
export interface RunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
  cancelled: boolean;
  bytes?: Uint8Array;
  /** Set when the run left the workspace over one of its limits; the text for the user. */
  quota?: string;
}

const SLOT_WAIT_MS = 30_000;
const MAX_SLOT_WAITERS = 64;

interface Slots {
  active: number;
  waiters: Array<() => void>;
}
const slotTables = new WeakMap<WorkspaceConfig, Map<string, Slots>>();

/** At most `cfg.userContainers` containers of one user at a time. Resolves to the release
 * function, or null when the call was cancelled while it waited. */
async function acquireSlot(cfg: WorkspaceConfig, owner: string, signal: AbortSignal, waitMs: number): Promise<(() => void) | null> {
  let table = slotTables.get(cfg);
  if (!table) slotTables.set(cfg, (table = new Map()));
  let slots = table.get(owner);
  if (!slots) table.set(owner, (slots = { active: 0, waiters: [] }));
  const s = slots;
  const t = table;
  const busy = () => new ToolError("too many tool runs of this user at the same time; try again shortly");
  const release = () => {
    const next = s.waiters.shift();
    if (next) return next();
    s.active--;
    if (s.active === 0) t.delete(owner);
  };
  if (s.active < cfg.userContainers) {
    s.active++;
    return release;
  }
  if (s.waiters.length >= MAX_SLOT_WAITERS) throw busy();
  return new Promise((resolve, reject) => {
    // A released slot is handed over without lowering the count.
    const take = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      resolve(release);
    };
    const leave = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      s.waiters.splice(s.waiters.indexOf(take), 1);
    };
    const abort = () => (leave(), resolve(null));
    const timer = setTimeout(() => (leave(), reject(busy())), waitMs);
    s.waiters.push(take);
    signal.addEventListener("abort", abort);
  });
}

export const MAX_OUTPUT_BYTES = 64 * 1024;
const KILL_RETRY_MS = 250;
const KILL_ATTEMPTS = 40;
/** Shortest pause between two measurements of the workspace while a script or code runs; a
 * measurement that takes longer is followed by a pause of the same length. The limits are soft;
 * the hard limit belongs to the filesystem. */
const QUOTA_CHECK_MS = 500;
/** A workspace that cannot be measured when a run starts gets this long before the first check,
 * so that the run can restore the folder that is not readable. */
const QUOTA_REPAIR_MS = 10_000;

/** Reads a stream to its end, holding at most `cap` bytes plus one chunk. */
async function tail(stream: ReadableStream<Uint8Array>, cap: number): Promise<{ bytes: Buffer; truncated: boolean }> {
  const parts: Uint8Array[] = [];
  let held = 0;
  let truncated = false;
  for await (const chunk of stream) {
    parts.push(chunk);
    held += chunk.length;
    while (parts.length > 1 && held - parts[0].length >= cap) {
      held -= parts.shift()!.length;
      truncated = true;
    }
  }
  let bytes = Buffer.concat(parts);
  if (bytes.length > cap) {
    bytes = bytes.subarray(bytes.length - cap);
    truncated = true;
  }
  // Do not start in the middle of a UTF-8 sequence.
  if (truncated) {
    let i = 0;
    while (i < 3 && i < bytes.length && (bytes[i] & 0xc0) === 0x80) i++;
    bytes = bytes.subarray(i);
  }
  return { bytes, truncated };
}

export function toolContainerArgv(cfg: WorkspaceConfig, r: RunRequest, name: string): string[] {
  const host = (path: string): string => {
    if (!path.startsWith(cfg.dataDir + "/") || path.includes(":")) throw new Error("mount source outside the data dir");
    return cfg.dataDirHost + path.slice(cfg.dataDir.length);
  };
  const ro = r.readOnly ? ":ro" : "";
  return [
    "run", "--rm", "-i", "--init", "--name", name,
    "--label", "co-workspace.tool=1", "--label", `co-workspace.instance=${cfg.instanceId}`, "--label", `co-workspace.workspace=${r.dirs.key}`,
    "--network", "none", "--read-only", "--user", "10000:10000", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--memory", "512m", "--memory-swap", "512m", "--cpus", "1", "--pids-limit", "256",
    "--tmpfs", "/tmp:rw,nosuid,nodev,size=67108864",
    ...(r.teamDir ? ["-v", `${host(r.teamDir)}:/work/team:ro`] : []),
    "-v", `${host(r.dirs.shared)}:/work/shared${ro}`,
    "-v", `${host(r.dirs.conversation)}:/work/conversation${ro}`,
    "-w", "/work/conversation", "--entrypoint", "/usr/local/bin/cow-tool", cfg.toolImage,
    r.kind, ...r.argv,
  ];
}

export function toolContainerName(key: string): string {
  return `co-workspace-tool-${key}-${Buffer.from(crypto.getRandomValues(new Uint8Array(4))).toString("hex")}`;
}

const notStarted = (): RunResult => ({ exitCode: -1, stdout: "", stderr: "", truncated: false, timedOut: false, cancelled: true });

export async function runTool(cfg: WorkspaceConfig, r: RunRequest): Promise<RunResult> {
  if (r.signal.aborted) return notStarted();
  const release = await acquireSlot(cfg, r.dirs.owner ?? r.dirs.key, r.signal, r.slotWaitMs ?? SLOT_WAIT_MS);
  if (!release) return notStarted();
  try {
    return r.signal.aborted ? notStarted() : await runContainer(cfg, r);
  } finally {
    release();
  }
}

async function runContainer(cfg: WorkspaceConfig, r: RunRequest): Promise<RunResult> {
  const name = r.name ?? toolContainerName(r.dirs.key);
  // Only a script or code can write without the server seeing it. A workspace that is already
  // over a limit may still run, so that files can be deleted, but it must not grow.
  const workspace = r.kind === "fs" || r.readOnly ? undefined : dirname(r.dirs.shared);
  const before = workspace ? await usage(workspace) : { bytes: 0, files: 0 };
  const caps: Usage = { bytes: cfg.quotaBytes, files: cfg.maxFiles };
  const finite = (n: number) => (Number.isFinite(n) ? n : 0);
  const limit: Usage = { bytes: Math.max(caps.bytes, finite(before.bytes)), files: Math.max(caps.files, finite(before.files)) };
  if (r.signal.aborted) return notStarted();
  const proc = Bun.spawn([cfg.dockerBin, ...toolContainerArgv(cfg, r, name)], {
    env: cfg.dockerEnv,
    stdin: typeof r.stdin === "object" ? r.stdin : new TextEncoder().encode(r.stdin ?? ""),
    stdout: "pipe",
    stderr: "pipe",
  });
  const docker = (...args: string[]) =>
    Bun.spawn([cfg.dockerBin, ...args], { env: cfg.dockerEnv, stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: 10_000 }).exited;

  let exited = false;
  let stopped: "timeout" | "cancel" | "quota" | undefined;
  let stopping: Promise<void> | undefined;
  const stop = (why: "timeout" | "cancel" | "quota") => {
    if (stopped || exited) return;
    stopped = why;
    // The stop can arrive before the daemon has created or started the container, so repeat
    // until the CLI returns.
    stopping = (async () => {
      for (let i = 0; i < KILL_ATTEMPTS && !exited; i++) {
        await docker("kill", name);
        await Promise.race([proc.exited, Bun.sleep(KILL_RETRY_MS)]);
      }
      if (!exited) proc.kill("SIGKILL");
    })();
  };
  const timer = setTimeout(() => stop("timeout"), r.timeoutMs);
  const onAbort = () => stop("cancel");
  r.signal.addEventListener("abort", onAbort);
  let measure: ReturnType<typeof setTimeout> | undefined;
  /** The measurement that ended the run for a limit. */
  let tripped: Usage | undefined;
  const watch = (pause: number) => {
    measure = setTimeout(async () => {
      const started = Date.now();
      const now = await usage(workspace!, limit);
      if (above(now, limit)) {
        tripped = now;
        stop("quota");
      } else if (!exited) watch(Math.max(QUOTA_CHECK_MS, Date.now() - started));
    }, pause);
  };
  if (workspace) watch(Number.isFinite(before.bytes) ? QUOTA_CHECK_MS : QUOTA_REPAIR_MS);
  try {
    const cap = r.maxOutputBytes ?? MAX_OUTPUT_BYTES;
    const [out, err, exitCode] = await Promise.all([
      tail(proc.stdout, cap),
      tail(proc.stderr, cap),
      proc.exited.then((code) => ((exited = true), code)),
    ]);
    if (stopped) {
      await stopping;
      // A container that was created but never started is not removed by --rm.
      await docker("rm", "-f", name);
    }
    // Docker's own failure (for example a broker refusal) names host paths: log it, never return it.
    if (exitCode === 125 && err.bytes.toString("utf8").startsWith("docker:")) {
      console.error(`[workspace] tool container could not start: ${err.bytes.toString("utf8").slice(-500)}`);
      throw new ToolError("the tool container could not start. The error was logged.");
    }
    // A run can end between two measurements.
    const after = workspace ? await usage(workspace) : before;
    // A run that was ended for a limit always reports it. Otherwise a value is reported when it
    // is over its limit, unless the run brought it down: a clean-up run is not a failure. That takes
    // a value that could be measured before and after.
    const value = (k: keyof Usage) =>
      stopped === "quota"
        ? (tripped![k] > limit[k] ? tripped![k] : 0)
        : after[k] > caps[k] && !(Number.isFinite(before[k]) && after[k] < before[k]) ? after[k] : 0;
    const reached: Usage = { bytes: value("bytes"), files: value("files") };
    const text = (b: Buffer) => redactText(b.toString("utf8"), cfg.redaction);
    return {
      exitCode,
      stdout: r.raw ? "" : text(out.bytes),
      ...(r.raw ? { bytes: out.bytes } : {}),
      stderr: text(err.bytes),
      truncated: out.truncated || err.truncated,
      timedOut: stopped === "timeout",
      cancelled: stopped === "cancel",
      ...(reached.bytes || reached.files ? { quota: quotaMessage(caps, reached) } : {}),
    };
  } finally {
    clearTimeout(timer);
    clearTimeout(measure);
    r.signal.removeEventListener("abort", onAbort);
    if (!exited) proc.kill("SIGKILL");
  }
}
