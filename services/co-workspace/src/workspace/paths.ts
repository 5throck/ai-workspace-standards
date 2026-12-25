/** Workspace key, folder layout and relative path rules. */
import { lchownSync, lstatSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isDeniedName } from "../tenant-files";
import type { WorkspaceConfig } from "./config";
import type { Caller } from "./identity";
import { CONVERSATION_ID_RE, USER_ID_RE } from "./identity";

/** Parts of a path that is written; a deeper tree could not be measured against the limits. */
const MAX_WRITE_PARTS = 32;

/** An error whose message is safe to show to the model and the user. */
export class ToolError extends Error {}

/** 16 hex of SHA-256 over "user\0<userId>\0<variant>". The "user" prefix leaves room for group
 * keys in stage 3. */
export function workspaceKey(c: Caller): string {
  return new Bun.CryptoHasher("sha256").update(`user\0${c.userId}\0${c.variant}`).digest("hex").slice(0, 16);
}

export interface WorkspaceDirs {
  key: string;
  shared: string;
  conversation: string;
  /** Current team bundle, when one is installed. */
  team?: string;
  /** User id, for the per-user container cap. Link requests carry none and count by key. */
  owner?: string;
}

/** Creates a directory owned by the tool user. Something else in its place (a script can leave a
 * link) is removed without being followed. No chmod or chown that follows links: a running
 * container could swap the new directory for one. */
export function privateDir(path: string): void {
  try {
    if (lstatSync(path).isDirectory()) return;
    rmSync(path);
  } catch (e) {
    if ((e as { code?: string }).code !== "ENOENT") throw e;
  }
  try {
    mkdirSync(path, { mode: 0o700 });
  } catch (e) {
    if ((e as { code?: string }).code === "EEXIST") return;
    throw e;
  }
  if (process.getuid?.() === 0) lchownSync(path, 10000, 10000);
}

export async function ensureWorkspace(cfg: WorkspaceConfig, c: Caller): Promise<WorkspaceDirs> {
  if (!USER_ID_RE.test(c.userId)) throw new ToolError("no valid user and conversation");
  return { ...workspaceDirs(cfg, workspaceKey(c), c.conversationId), owner: c.userId };
}

/** Folders of one conversation by workspace key: what a signed link names. */
export function workspaceDirs(cfg: WorkspaceConfig, key: string, conversationId: string): WorkspaceDirs {
  if (!/^[0-9a-f]{16}$/.test(key) || !CONVERSATION_ID_RE.test(conversationId)) throw new ToolError("no valid user and conversation");
  const root = join(cfg.dataDir, "workspaces", key);
  const shared = join(root, "shared");
  const conversation = join(root, "conversations", conversationId);
  mkdirSync(join(cfg.dataDir, "workspaces"), { recursive: true, mode: 0o755 });
  for (const p of [root, shared, join(root, "conversations"), conversation, join(conversation, "inputs"), join(conversation, "output")]) {
    privateDir(p);
  }
  return { key, shared, conversation };
}

export interface ToolPath {
  root: "conversation" | "shared" | "team";
  rel: string;
}

/** Tool paths: "inputs/...", "output/..." or "shared/...", and "team/..." for reads. */
export function parseToolPath(p: unknown, mode: "read" | "write"): ToolPath {
  const refuse = (why: string): never => {
    throw new ToolError(`path refused: ${why}. Use inputs/, output/, shared/ or team/ (read only).`);
  };
  if (typeof p !== "string" || p === "") return refuse("a relative path is required");
  if (p.length > 1024 || /[\x00-\x1f\x7f\\]/.test(p)) refuse("it holds a control character or a backslash, or is too long");
  const segments = p.split("/");
  for (const s of segments) {
    if (s === "" || s === "." || s === "..") refuse("it is not a normalized relative path");
    if (Buffer.byteLength(s) > 255) refuse("a name is too long");
    if (isDeniedName(s.toLowerCase()) || s.startsWith(".cow-tmp-")) refuse(`the name ${s} is not allowed`);
  }
  const [head, ...rest] = segments;
  if (head !== "inputs" && head !== "output" && head !== "shared" && head !== "team") return refuse("unknown folder");
  if (mode === "write") {
    if (head === "inputs" || head === "team") refuse(`${head}/ is read only`);
    if (rest.length === 0) refuse("a file name is required");
    if (segments.length > MAX_WRITE_PARTS) refuse(`it has more than ${MAX_WRITE_PARTS} parts`);
  }
  return head === "shared" || head === "team" ? { root: head, rel: rest.join("/") } : { root: "conversation", rel: p };
}
