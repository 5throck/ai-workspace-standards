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
 *   bun services/co-workspace/scripts/librechat-ops.ts roles        <admin email>
 *
 * `roles` needs a running stack and an administrator of the tenant. It signs in as that person and
 * sets who may create agents through the role routes of LibreChat (touch point B4), then reads the
 * roles back: ordinary users use shared agents only, and the service account has a role of its
 * own. It is not done through librechat.yaml, which at start reaches administrators too and not
 * the role records of a tenant. Run it before the converter; a later run is safe.
 *
 * The vendor scripts ask for passwords and confirmations on the terminal, so no password is ever
 * an argument. Every person and the service account belong to the one tenant of the stack: the
 * management API needs a tenant, and an administrator may share only objects of their own tenant.
 * Env: CO_WORKSPACE_NEXT_STATE (the folder that up.sh made), CO_WORKSPACE_NEXT_PROJECT,
 * LIBRECHAT_URL for `roles` (default: the loopback port of the stack).
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const SERVICE_ACCOUNT = {
  id: "c0c0c0c0c0c0c0c0c0c0c0c0",
  tenantId: "co-workspace",
  email: "converter@co-workspace.invalid",
  name: "co-workspace converter",
  username: "co-workspace-converter",
  /** Its own role: what ordinary users may not do, the converter still has to. */
  role: "co-workspace-converter",
};

export const OPS_USER_AGENT = "co-workspace-ops/0.1.0";

type Permissions = Record<string, Record<string, boolean>>;

const may = (USE: boolean, CREATE: boolean) => ({ USE, CREATE, SHARE: false, SHARE_PUBLIC: false });

/** What the `roles` command writes. ADMIN is left as it is. */
export const ROLE_PERMISSIONS: Record<string, Permissions> = {
  USER: { AGENTS: may(true, false) },
  [SERVICE_ACCOUNT.role]: { AGENTS: may(true, true), SKILLS: may(true, true), MCP_SERVERS: may(true, false) },
};

const EMAIL_RE = /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$/;
const WORD_RE = /^[\p{L}\p{N} ._-]{1,64}$/u;
const COMPOSE_FILE = join(import.meta.dir, "..", "docker", "librechat", "docker-compose.yml");
const USAGE = "usage: librechat-ops.ts service-account | create-admin|create-user <email> <name> <username> | delete-user|roles <email>";

/** mongosh source. It reads the database credentials from the container environment. */
export function mongoScript(body: string): string[] {
  return [
    "exec", "-T", "mongodb", "sh", "-c",
    'exec mongosh --quiet -u librechat -p "$MONGO_APP_PASSWORD" --authenticationDatabase LibreChat LibreChat --eval "$1"',
    "sh", body,
  ];
}

/** The account of the management API binding: no password and no sign-in provider secret, so
 * nobody can sign in as it. Its tenant id is what the binding in librechat.yaml names. It is made
 * once; a later run sets its role again and changes nothing else, so an account of an earlier
 * version moves to the new role. */
export function serviceAccountScript(): string {
  const a = SERVICE_ACCOUNT;
  return `const r = db.users.updateOne({ _id: ObjectId("${a.id}") }, { $set: ${JSON.stringify({ role: a.role })}, $setOnInsert: Object.assign(${JSON.stringify({
    email: a.email,
    name: a.name,
    username: a.username,
    tenantId: a.tenantId,
    provider: "local",
    emailVerified: true,
  })}, { createdAt: new Date() }) }, { upsert: true }); print(r.acknowledged)`;
}

/** The values of `expected` that a role does not hold. A missing value is a refusal. */
export function roleDifferences(name: string, expected: Permissions, actual: Permissions | undefined): string[] {
  return Object.entries(expected).flatMap(([type, values]) =>
    Object.entries(values)
      .filter(([key, value]) => (actual?.[type]?.[key] ?? false) !== value)
      .map(([key, value]) => `${name}.${type}.${key} is ${!value}, not ${value}`),
  );
}

/** Sets the role permissions of the tenant of the stack and reads them back. LibreChat can answer
 * 200 although a write failed, so only the values read back count. Throws. */
export async function applyRoles(base: string, email: string, password: string, fetcher: typeof fetch = fetch): Promise<void> {
  const headers: Record<string, string> = { "user-agent": OPS_USER_AGENT, "content-type": "application/json", accept: "application/json" };
  const call = async (method: string, path: string, body?: unknown, allowed: number[] = []): Promise<any> => {
    const r = await fetcher(base.replace(/\/+$/, "") + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
      redirect: "error",
    });
    if (!r.ok && !allowed.includes(r.status)) throw new Error(`${method} ${path} answered ${r.status}`);
    return r.json().catch(() => ({}));
  };
  const login = await call("POST", "/api/auth/login", { email, password }).catch((e: Error) => {
    throw new Error(`the sign-in of the administrator failed: ${e.message}`);
  });
  if (!login.token) throw new Error("the sign-in of the administrator returned no token (two-factor accounts are not supported)");
  headers.authorization = `Bearer ${login.token}`;

  const read = async (name: string) => (await call("GET", `/api/admin/roles/${name}`)).role;
  const tenant = (await read("USER"))?.tenantId;
  if (tenant !== SERVICE_ACCOUNT.tenantId) {
    throw new Error(`this administrator is not in the tenant ${SERVICE_ACCOUNT.tenantId}; make one with create-admin`);
  }
  // 409: the role is there already, and the permission call below brings it up to date.
  await call("POST", "/api/admin/roles", {
    name: SERVICE_ACCOUNT.role,
    description: "Team converter service account",
    permissions: ROLE_PERMISSIONS[SERVICE_ACCOUNT.role],
  }, [409]);
  for (const [name, permissions] of Object.entries(ROLE_PERMISSIONS)) {
    await call("PATCH", `/api/admin/roles/${name}/permissions`, { permissions });
  }
  const wrong: string[] = [];
  for (const [name, permissions] of Object.entries(ROLE_PERMISSIONS)) {
    wrong.push(...roleDifferences(name, permissions, (await read(name))?.permissions));
  }
  if (wrong.length) throw new Error(`the roles were not written: ${wrong.join("; ")}`);
}

/** Asks on the terminal without showing what is typed; without a terminal it reads one line. */
async function askPassword(): Promise<string> {
  process.stderr.write("Password: ");
  if (!process.stdin.isTTY) return (await Bun.stdin.text()).split(/\r?\n/)[0];
  process.stdin.setRawMode(true);
  let typed = "";
  for await (const chunk of process.stdin) {
    for (const c of chunk.toString()) {
      if (c === "\u0003") {
        process.stdin.setRawMode(false);
        process.exit(130);
      }
      if (c === "\r" || c === "\n") {
        process.stdin.setRawMode(false);
        process.stderr.write("\n");
        return typed;
      }
      typed = c === "\u007f" || c === "\b" ? typed.slice(0, -1) : typed + c;
    }
  }
  return typed;
}

/** The web application on its loopback port, unless LIBRECHAT_URL names another address. */
function webAddress(env: Record<string, string | undefined>, state: string): string {
  if (env.LIBRECHAT_URL) return env.LIBRECHAT_URL;
  let port: string | undefined;
  try {
    port = readFileSync(join(state, "stack.env"), "utf8").match(/^LIBRECHAT_PORT=(\d+)$/m)?.[1];
  } catch {
    // No stack.env: the default port.
  }
  return `http://127.0.0.1:${port ?? 9045}`;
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
  if (command === "roles" && argv.length === 2 && EMAIL_RE.test(email)) {
    try {
      await applyRoles(webAddress(env, state), email, await askPassword());
    } catch (e) {
      console.error(`[FAIL] ${(e as Error).message}`);
      return 1;
    }
    console.log("[OK] ordinary users may use shared agents and may not create or share agents");
    return 0;
  }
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
