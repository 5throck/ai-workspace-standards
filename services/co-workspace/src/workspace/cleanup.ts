/** Operator command for the conversation folders. Run it inside the workspace server's container:
 *
 *   docker exec <workspace container> bun src/workspace/cleanup.ts list
 *   docker exec <workspace container> bun src/workspace/cleanup.ts remove <key> <conversation> [--apply]
 *
 * `list` prints one line for each conversation folder. `remove` without --apply only prints what it
 * would remove. Nothing is removed automatically, shared/ is never removed, and LibreChat's
 * database is not read: the operator decides which conversation is no longer needed.
 *
 * Exit: 0 done, 1 refused, 2 usage. */
import { Database } from "bun:sqlite";
import { existsSync, lstatSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { loadWorkspaceConfig, type WorkspaceConfig } from "./config";
import { CONVERSATION_ID_RE } from "./identity";
import { workspaceKey } from "./paths";
import { usage } from "./quota";

const KEY_RE = /^[0-9a-f]{16}$/;
const USAGE = "usage: cleanup.ts list | cleanup.ts remove <key> <conversation> [--apply]";

interface Use {
  user: string;
  team: string;
  at: string;
}

/** Who used a conversation folder last, from the audit table, opened read-only. */
function lastUses(cfg: WorkspaceConfig): Map<string, Use> {
  const path = join(cfg.dataDir, "workspace-server.db");
  const uses = new Map<string, Use>();
  if (!existsSync(path)) return uses;
  const db = new Database(path, { readonly: true });
  try {
    const rows = db.query("SELECT user, team, conversation, max(at) AS at FROM audit GROUP BY user, team, conversation").all() as Array<Use & { conversation: string }>;
    for (const r of rows) {
      uses.set(`${workspaceKey({ userId: r.user, variant: r.team, conversationId: r.conversation })}/${r.conversation}`, r);
    }
  } finally {
    db.close();
  }
  return uses;
}

/** A real folder; a link does not count. */
function isFolder(path: string): boolean {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

const folders = (path: string, name: RegExp): string[] =>
  isFolder(path)
    ? readdirSync(path, { withFileTypes: true }).filter((d) => d.isDirectory() && name.test(d.name)).map((d) => d.name).sort()
    : [];

const size = async (path: string) => {
  const { bytes } = await usage(path);
  return Number.isFinite(bytes) ? String(bytes) : "unreadable";
};

async function list(cfg: WorkspaceConfig, print: (line: string) => void): Promise<void> {
  const uses = lastUses(cfg);
  print("key  conversation  user  team  last-recorded-use  bytes");
  const root = join(cfg.dataDir, "workspaces");
  for (const key of folders(root, KEY_RE)) {
    for (const conversation of folders(join(root, key, "conversations"), CONVERSATION_ID_RE)) {
      const use = uses.get(`${key}/${conversation}`);
      print([key, conversation, use?.user ?? "-", use?.team ?? "-", use?.at ?? "-", await size(join(root, key, "conversations", conversation))].join("  "));
    }
  }
}

/** Why the folders of this workspace must not be touched now; undefined when they may. */
function busy(cfg: WorkspaceConfig, key: string): string | undefined {
  const labels = ["co-workspace.tool=1", `co-workspace.instance=${cfg.instanceId}`, `co-workspace.workspace=${key}`];
  const ps = Bun.spawnSync([cfg.dockerBin, "ps", ...labels.flatMap((l) => ["--filter", `label=${l}`]), "--format", "{{.ID}}"], {
    env: cfg.dockerEnv,
    stdout: "pipe",
    stderr: "pipe",
    timeout: 10_000,
  });
  if (ps.exitCode !== 0) return "the running tool containers cannot be checked";
  return ps.stdout.toString().trim() ? "a tool container of this workspace is running; try again when it has ended" : undefined;
}

export async function main(argv: string[], env: Record<string, string | undefined> = process.env, print: (line: string) => void = console.log): Promise<number> {
  const [command, key, conversation, flag, ...rest] = argv;
  const listing = command === "list" && argv.length === 1;
  const removing =
    command === "remove" && KEY_RE.test(key ?? "") && CONVERSATION_ID_RE.test(conversation ?? "") && (flag === undefined || flag === "--apply") && rest.length === 0;
  if (!listing && !removing) {
    print(USAGE);
    return 2;
  }
  const cfg = loadWorkspaceConfig(env);
  if (listing) {
    await list(cfg, print);
    return 0;
  }
  const workspace = join(cfg.dataDir, "workspaces", key);
  const target = join(workspace, "conversations", conversation);
  if (![workspace, join(workspace, "conversations"), target].every(isFolder)) {
    print(`refused: there is no conversation folder ${conversation} in workspace ${key}`);
    return 1;
  }
  // Measured first, so that the check stands right before the removal.
  const bytes = await size(target);
  const why = busy(cfg, key);
  if (why) {
    print(`refused: ${why}`);
    return 1;
  }
  if (flag !== "--apply") {
    print(`would remove ${target} (${bytes} bytes); nothing was removed. Add --apply to remove it.`);
    return 0;
  }
  // Links inside the folder are removed themselves; what they point to stays.
  try {
    rmSync(target, { recursive: true });
  } catch (e) {
    print(`refused: ${target} could not be removed completely (${(e as { code?: string }).code ?? "unknown error"})`);
    return 1;
  }
  print(`removed ${target} (${bytes} bytes)`);
  return 0;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
