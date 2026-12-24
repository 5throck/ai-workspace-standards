/**
 * Operator steps inside the co-workspace-next stack. This is the only caller of the vendor
 * scripts in the LibreChat image (touch point B6).
 *
 * Deviation from the integration boundary of the design (no reading or writing of the database):
 * the management API binds its client to a user id and a tenant id, and no vendor script or admin
 * route of the pinned release sets a tenant for a local account. So this file, and no other,
 * writes two things: the service account, once, and the tenant of a person it has just created.
 * It signs in as the application user of the one database. An upgrade has to check both writes
 * (contract check "vendor").
 *
 *   bun services/co-workspace/scripts/librechat-ops.ts service-account
 *   bun services/co-workspace/scripts/librechat-ops.ts create-admin <email> <name> <username>
 *   bun services/co-workspace/scripts/librechat-ops.ts create-user  <email> <name> <username>
 *   bun services/co-workspace/scripts/librechat-ops.ts delete-user  <email>
 *
 * The vendor scripts ask for passwords and confirmations on the terminal, so no password is ever
 * an argument. Every person and the service account belong to the one tenant of the stack: the
 * management API needs a tenant, and an administrator may share only objects of their own tenant.
 * Env: CO_WORKSPACE_NEXT_STATE (the folder that up.sh made), CO_WORKSPACE_NEXT_PROJECT.
 */
import { homedir } from "node:os";
import { join } from "node:path";

export const SERVICE_ACCOUNT = {
  id: "c0c0c0c0c0c0c0c0c0c0c0c0",
  tenantId: "co-workspace",
  email: "converter@co-workspace.invalid",
  name: "co-workspace converter",
  username: "co-workspace-converter",
};

const EMAIL_RE = /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$/;
const WORD_RE = /^[\p{L}\p{N} ._-]{1,64}$/u;
const COMPOSE_FILE = join(import.meta.dir, "..", "docker", "librechat", "docker-compose.yml");
const USAGE = "usage: librechat-ops.ts service-account | create-admin|create-user <email> <name> <username> | delete-user <email>";

/** mongosh source. It reads the database credentials from the container environment. */
export function mongoScript(body: string): string[] {
  return [
    "exec", "-T", "mongodb", "sh", "-c",
    'exec mongosh --quiet -u librechat -p "$MONGO_APP_PASSWORD" --authenticationDatabase LibreChat LibreChat --eval "$1"',
    "sh", body,
  ];
}

/** The account of the management API binding: no password and no sign-in provider secret, so
 * nobody can sign in as it. Its tenant id is what the binding in librechat.yaml names. Written
 * only when it does not exist yet; a later run changes nothing. */
export function serviceAccountScript(): string {
  const a = SERVICE_ACCOUNT;
  return `const r = db.users.updateOne({ _id: ObjectId("${a.id}") }, { $setOnInsert: Object.assign(${JSON.stringify({
    email: a.email,
    name: a.name,
    username: a.username,
    tenantId: a.tenantId,
    provider: "local",
    emailVerified: true,
    role: "USER",
  })}, { createdAt: new Date() }) }, { upsert: true }); print(r.acknowledged)`;
}

/** Puts a new person into the tenant of the stack, and makes an administrator one. It matches
 * only a local account without a tenant, so it cannot move or promote one that was placed. */
export function memberScript(email: string, admin: boolean): string {
  const set = { tenantId: SERVICE_ACCOUNT.tenantId, ...(admin ? { role: "ADMIN" } : {}) };
  const filter = { email: email.toLowerCase(), provider: "local", tenantId: { $exists: false } };
  return `const r = db.users.updateOne(${JSON.stringify(filter)}, { $set: ${JSON.stringify(set)} }); if (r.matchedCount !== 1) quit(1)`;
}

export async function main(argv: string[], env: Record<string, string | undefined> = process.env): Promise<number> {
  const state = env.CO_WORKSPACE_NEXT_STATE || join(homedir(), ".co-workspace-next");
  const project = env.CO_WORKSPACE_NEXT_PROJECT || "co-workspace-next";
  const compose = ["docker", "compose", "-p", project, "--env-file", join(state, "stack.env"), "-f", COMPOSE_FILE];
  const run = async (args: string[]) => Bun.spawn([...compose, ...args], { stdin: "inherit", stdout: "inherit", stderr: "inherit" }).exited;
  const [command, email = "", name = "", username = ""] = argv;
  // Without a terminal, for example when a test pipes the password, compose must not ask for one.
  const vendor = (script: string[]) => run(["exec", ...(process.stdin.isTTY ? [] : ["-T"]), "api", "node", ...script]);

  if (command === "service-account") return run(mongoScript(serviceAccountScript()));
  if (command === "delete-user" && EMAIL_RE.test(email)) {
    return vendor(["config/delete-user.js", email]);
  }
  if ((command === "create-admin" || command === "create-user") && EMAIL_RE.test(email) && WORD_RE.test(name) && /^[a-z0-9._-]{1,64}$/.test(username)) {
    const code = await vendor(["config/create-user.js", email, name, username, "--email-verified=true"]);
    // The service account is in the database already, so the vendor script does not make the
    // first person an administrator by itself.
    return code === 0 ? run(mongoScript(memberScript(email, command === "create-admin"))) : code;
  }
  console.error(USAGE);
  return 2;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
