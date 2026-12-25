/**
 * File work inside a tool container: `cow-tool fs <list|read|write|cat> <path> [from to]`.
 * Paths are tool paths ("inputs/...", "output/...", "shared/...", "team/..."). The server has
 * already validated them; this helper re-checks the shape and refuses symlinks, because a
 * script may have left one. Prints one JSON line on stdout; `cat` prints the file bytes instead
 * and reports a refusal with exit code 3.
 */
import { closeSync, constants, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const WORK = process.env.COW_WORK_ROOT || "/work";
const MAX_READ_BYTES = 256 * 1024;
const MAX_SCAN_BYTES = 32 * 1024 * 1024;
const MAX_ENTRIES = 1000;
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;
const TEMP_PREFIX = ".cow-tmp-";

class Refused extends Error {}
const refuse = (message: string): never => {
  throw new Refused(message);
};

function locate(path: string): { base: string; segments: string[] } {
  const [root, ...rest] = path.split("/");
  if (rest.some((s) => s === "" || s === "." || s === "..")) refuse("path is not normalized");
  if (root === "inputs" || root === "output") return { base: join(WORK, "conversation"), segments: [root, ...rest] };
  if (root === "shared" || root === "team") return { base: join(WORK, root), segments: rest };
  return refuse("unknown root");
}

function stat(p: string) {
  try {
    return lstatSync(p);
  } catch (e) {
    if ((e as { code?: string }).code === "ENOENT") return null;
    throw e;
  }
}

/** Walks each component below the mount point. Returns null when a parent is missing. */
function walkPath(path: string, createParents = false): { full: string; st: ReturnType<typeof stat> } | null {
  const { base, segments } = locate(path);
  let cur = base;
  let st = segments.length === 0 ? stat(`${base}/.`) : null;
  for (let i = 0; i < segments.length; i++) {
    cur = join(cur, segments[i]);
    st = stat(cur);
    if (st?.isSymbolicLink()) refuse(`${path}: a symbolic link is in the path`);
    if (i === segments.length - 1) break;
    if (!st) {
      if (!createParents) return null;
      try {
        mkdirSync(cur, { mode: 0o755 });
      } catch (e) {
        if ((e as { code?: string }).code !== "EEXIST") throw e;
      }
      st = stat(cur);
    }
    if (!st?.isDirectory()) refuse(`${path}: not a directory in the path`);
  }
  return { full: cur, st };
}

function list(path: string): object {
  const entries: string[] = [];
  let truncated = false;
  const visit = (dir: string, prefix: string) => {
    for (const d of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (entries.length >= MAX_ENTRIES) {
        truncated = true;
        return;
      }
      if (d.name.startsWith(TEMP_PREFIX) || d.isSymbolicLink()) continue;
      const name = `${prefix}/${d.name}`;
      if (d.isDirectory()) visit(join(dir, d.name), name);
      else if (d.isFile()) entries.push(name);
    }
  };
  for (const root of path === "" ? ["inputs", "output", "shared"] : [path]) {
    const found = walkPath(root);
    if (!found?.st) continue;
    if (found.st.isFile()) entries.push(root);
    else visit(`${found.full}/.`, root);
  }
  return { entries, truncated };
}

function read(path: string, from?: number, to?: number): object {
  const found = walkPath(path);
  if (!found?.st) return refuse(`${path}: no such file`);
  if (!found.st.isFile()) refuse(`${path}: not a file`);
  const size = found.st.size;
  const ranged = from !== undefined && to !== undefined;
  if (size > MAX_SCAN_BYTES) refuse(`${path}: the file is too large to read (${size} bytes)`);
  if (!ranged && size > MAX_READ_BYTES) refuse(`${path}: ${size} bytes is above the 256 KiB read limit; ask for a line range with from and to`);
  const fd = openSync(found.full, constants.O_RDONLY | constants.O_NOFOLLOW);
  let text: string;
  try {
    text = readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (!ranged) return { text, totalLines: lines.length };
  const slice = lines.slice(from - 1, to).join("\n");
  if (Buffer.byteLength(slice) > MAX_READ_BYTES) refuse(`${path}: the line range is above the 256 KiB read limit; ask for a smaller range`);
  return { text: slice, totalLines: lines.length };
}

async function write(path: string): Promise<object> {
  const content = Buffer.from(await Bun.stdin.arrayBuffer());
  const { base, segments } = locate(path);
  if (segments.length === 0 || (base.endsWith("conversation") && segments.length < 2)) refuse(`${path}: a file name is required`);
  const found = walkPath(path, true)!;
  if (found.st && !found.st.isFile()) refuse(`${path}: not a regular file`);
  // Temporary file in the same directory, then rename: readers see one complete version.
  const tmp = join(dirname(found.full), `${TEMP_PREFIX}${crypto.randomUUID()}`);
  try {
    writeFileSync(tmp, content, { flag: "wx", mode: 0o644 });
    renameSync(tmp, found.full);
  } finally {
    rmSync(tmp, { force: true });
  }
  return { bytes: content.length };
}

async function cat(path: string): Promise<void> {
  const found = walkPath(path);
  if (!found?.st?.isFile()) refuse(`${path}: no such file`);
  if (found!.st!.size > MAX_DOWNLOAD_BYTES) refuse(`${path}: the file is too large to download`);
  const fd = openSync(found!.full, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    await Bun.write(Bun.stdout, readFileSync(fd));
  } finally {
    closeSync(fd);
  }
}

const [op, path = "", from, to] = process.argv.slice(2);
if (op === "cat") {
  try {
    await cat(path);
  } catch (e) {
    console.error(e instanceof Refused ? e.message : "file operation failed");
    process.exitCode = 3;
  }
} else try {
  const out =
    op === "list" ? list(path) : op === "read" ? read(path, from ? Number(from) : undefined, to ? Number(to) : undefined) : await write(path);
  console.log(JSON.stringify({ ok: true, ...out }));
} catch (e) {
  const message = e instanceof Refused ? e.message : `file operation failed (${(e as { code?: string }).code ?? "error"})`;
  console.log(JSON.stringify({ ok: false, error: message }));
}
