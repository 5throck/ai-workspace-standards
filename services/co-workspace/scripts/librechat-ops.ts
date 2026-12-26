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
 *   bun services/co-workspace/scripts/librechat-ops.ts chat-rules   <admin email>
 *   bun services/co-workspace/scripts/librechat-ops.ts render-config <model id>
 *   bun services/co-workspace/scripts/librechat-ops.ts check-model  [<model id>]
 *
 * `render-config` writes <state>/librechat.generated.yaml: the shipped librechat.yaml with the
 * model id as the fallback model list. up.sh runs it at every start.
 *
 * `check-model` reports what LibreChat would do with a model id (without one, the id of the stack).
 * It reads the configuration that is mounted in the running `api` container and asks the provider
 * for its model list from inside that container, so the key stays there. It makes no model call.
 * Exit 0: accepted or not checked, 1: refused or the check could not run.
 *
 * `roles` needs a running stack and an administrator of the tenant. It signs in as that person and
 * sets who may create agents through the role routes of LibreChat (touch point B4), then reads the
 * roles back: ordinary users use shared agents only, and the service account has a role of its
 * own. It is not done through librechat.yaml, which at start reaches administrators too and not
 * the role records of a tenant. It also writes the link sharing values that librechat.yaml
 * declares, so that the tenant's role record matches the configuration. Run it before the
 * converter; a later run is safe.
 *
 * `chat-rules` sets who may chat with which agent, through the configuration routes (B4):
 * ordinary users choose among the PM agents of the converted teams, administrators are exempt. It
 * reads the PM ids from the converter's mapping files and reads the values back. Run it after the
 * converter, and again when a team is added or removed.
 *
 * The vendor scripts ask for passwords and confirmations on the terminal, so no password is ever
 * an argument. Every person and the service account belong to the one tenant of the stack: the
 * management API needs a tenant, and an administrator may share only objects of their own tenant.
 * Env: CO_WORKSPACE_NEXT_STATE (the folder that up.sh made), CO_WORKSPACE_NEXT_PROJECT,
 * LIBRECHAT_URL for `roles` and `chat-rules` (default: the loopback port of the stack; HTTPS, or
 * HTTP to this machine, as for the converter),
 * LIBRECHAT_CONFIG_FILE (for `roles`), CO_WORKSPACE_NEXT_DATA (default: as in stack.env).
 */
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { secureUrl } from "../src/converter/librechat";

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

/** What the `roles` command writes, given the text of librechat.yaml. ADMIN is left as it is. */
export function rolePermissions(config: string): Record<string, Permissions> {
  const links = (Bun.YAML.parse(config) as any)?.interface?.sharedLinks;
  if (![links?.create, links?.share, links?.public].every((v) => typeof v === "boolean")) {
    throw new Error("librechat.yaml needs interface.sharedLinks with create, share and public");
  }
  return {
    USER: {
      AGENTS: may(true, false),
      // One agent in a chat, and no remote agent API.
      MULTI_CONVO: { USE: false },
      REMOTE_AGENTS: may(false, false),
      SHARED_LINKS: { CREATE: links.create, SHARE: links.share, SHARE_PUBLIC: links.public },
    },
    [SERVICE_ACCOUNT.role]: { AGENTS: may(true, true), SKILLS: may(true, true), MCP_SERVERS: may(true, false) },
  };
}

const EMAIL_RE = /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$/;
const WORD_RE = /^[\p{L}\p{N} ._-]{1,64}$/u;
const COMPOSE_FILE = join(import.meta.dir, "..", "docker", "librechat", "docker-compose.yml");
const USAGE = "usage: librechat-ops.ts service-account | create-admin|create-user <email> <name> <username> | delete-user|roles|chat-rules <email> | render-config <model id> | check-model [<model id>]";

/** The characters of a model id that goes into the generated configuration. */
export const MODEL_ID_RE = /^[A-Za-z0-9_.:/@+~-]{1,256}$/;
export const GENERATED_CONFIG = "librechat.generated.yaml";
const FALLBACK_LINE = /^([ \t]*default: )\[mock-model\](\r?)$/gm;

/** The shipped librechat.yaml with one change: the model id is the fallback model list. Throws. */
export function renderConfig(source: string, model: string): string {
  if (!MODEL_ID_RE.test(model)) throw new Error("a model id holds letters, digits and _ . : / @ + ~ - only, at most 256");
  if (source.match(FALLBACK_LINE)?.length !== 1) throw new Error("librechat.yaml needs exactly one line 'default: [mock-model]'");
  // Quoted, so that an id such as 1.0 or true stays text.
  return source.replace(FALLBACK_LINE, (_, start: string, end: string) => `${start}[${JSON.stringify(model)}]${end}`);
}

/** What the model list of the provider gave: ids, nothing and why, or why it was not asked. */
export type ModelList = { ids: string[] } | { nothing: string } | { skipped: string };

/** Without control, format and line separator characters: ids come from the provider. */
const printable = (text: string) => text.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").slice(0, 256);

/** A list of the provider that has entries replaces `models.default`; they are never merged. */
export function modelVerdict(model: string, defaults: string[], list: ModelList): { code: 0 | 1; text: string } {
  const id = printable(model);
  if ("skipped" in list) return { code: 0, text: `[WARN] the model ${id} is not checked: ${list.skipped}` };
  if ("ids" in list) {
    if (list.ids.includes(model)) return { code: 0, text: `[OK] LibreChat accepts the model ${id}: the provider lists it` };
    const named = list.ids.slice(0, 20).map(printable).join(", ");
    const more = list.ids.length > 20 ? ` and ${list.ids.length - 20} more` : "";
    return { code: 1, text: `[FAIL] LibreChat refuses the model ${id}: the provider's list does not name it. The list: ${named}${more}` };
  }
  if (!defaults.includes(model)) {
    return { code: 1, text: `[FAIL] LibreChat refuses the model ${id}: there is no list of the provider (${list.nothing}) and models.default does not name it` };
  }
  return { code: 0, text: `[WARN] no list of the provider (${list.nothing}). LibreChat accepts the model ${id} from models.default; nobody has checked that the provider knows it` };
}

/** Runs in the `api` container with node: the request of LibreChat for the model list, with its
 * address, key and time limit. It prints one JSON line and never the key or the address. */
export const MODEL_LIST_SCRIPT = `
const out = (value) => console.log(JSON.stringify(value));
(async () => {
  const r = await fetch(process.env.LLM_BASE_URL.replace(/\\/+$/, "") + "/models", {
    headers: { authorization: "Bearer " + process.env.LLM_API_KEY },
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) return out({ nothing: "HTTP " + r.status });
  const data = (await r.json().catch(() => undefined))?.data;
  if (!Array.isArray(data)) return out({ nothing: "an answer of another form" });
  if (!data.length) return out({ nothing: "an empty list" });
  out({ ids: data.map((item) => String(item?.id)) });
})().catch((e) => out({ nothing: e?.name === "TimeoutError" ? "no answer within 5 seconds" : "no connection" }));
`;

/** `inApi` runs a command in the `api` container and returns its standard output. */
export async function checkModel(model: string, inApi: (command: string[]) => Promise<{ code: number; out: string }>): Promise<{ code: 0 | 1; text: string }> {
  const failed = (what: string) => ({ code: 1 as const, text: `[FAIL] the model is not checked: ${what}` });
  const file = await inApi(["cat", "/app/librechat.yaml"]);
  if (file.code !== 0) return failed("the configuration of the api container could not be read; is the stack up?");
  let endpoint: any;
  try {
    endpoint = (Bun.YAML.parse(file.out) as any)?.endpoints?.custom?.find((e: any) => e?.name === "co-workspace");
  } catch {
    return failed("the mounted librechat.yaml is not valid YAML");
  }
  const skipped = (why: string) => modelVerdict(model, [], { skipped: why });
  if (!endpoint) return skipped("the mounted configuration has no endpoint co-workspace");
  const defaults: string[] = (endpoint.models?.default ?? []).map((m: any) => String(m?.name ?? m));
  if (!endpoint.models?.fetch) return modelVerdict(model, defaults, { nothing: "the configuration does not fetch it" });
  if (endpoint.baseURL !== "${LLM_BASE_URL}" || endpoint.apiKey !== "${LLM_API_KEY}") {
    return skipped("the mounted configuration names another address or key");
  }
  const asked = await inApi(["node", "-e", MODEL_LIST_SCRIPT]);
  let list: any;
  try {
    list = JSON.parse(asked.out.trim());
  } catch {
    return failed("the request for the model list could not run in the api container");
  }
  return modelVerdict(model, defaults, list);
}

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

const INSECURE_ADDRESS = "LIBRECHAT_URL must be HTTPS, or HTTP to this machine, without credentials in the URL";

/** Signs in as an administrator of the tenant of the stack and returns the call function of that
 * session. Nothing is written before the tenant is checked. Throws. */
async function adminSession(base: string, email: string, password: string, fetcher: typeof fetch) {
  if (!secureUrl(base)) throw new Error(INSECURE_ADDRESS);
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

  const tenant = (await call("GET", "/api/admin/roles/USER")).role?.tenantId;
  if (tenant !== SERVICE_ACCOUNT.tenantId) {
    throw new Error(`this administrator is not in the tenant ${SERVICE_ACCOUNT.tenantId}; make one with create-admin`);
  }
  return call;
}

/** Sets the role permissions of the tenant and reads them back. LibreChat can answer 200 although
 * a write failed, so only the values read back count. Throws. */
export async function applyRoles(base: string, email: string, password: string, roles: Record<string, Permissions>, fetcher: typeof fetch = fetch): Promise<void> {
  const call = await adminSession(base, email, password, fetcher);
  const read = async (name: string) => (await call("GET", `/api/admin/roles/${name}`)).role;
  // 409: the role is there already, and the permission call below brings it up to date.
  await call("POST", "/api/admin/roles", {
    name: SERVICE_ACCOUNT.role,
    description: "Team converter service account",
    permissions: roles[SERVICE_ACCOUNT.role],
  }, [409]);
  for (const [name, permissions] of Object.entries(roles)) {
    await call("PATCH", `/api/admin/roles/${name}/permissions`, { permissions });
  }
  const wrong: string[] = [];
  for (const [name, permissions] of Object.entries(roles)) {
    wrong.push(...roleDifferences(name, permissions, (await read(name))?.permissions));
  }
  if (wrong.length) throw new Error(`the roles were not written: ${wrong.join("; ")}`);
}

export interface TeamEntry {
  name: string;
  label: string;
  preset: { endpoint: "agents"; agent_id: string };
}

/** One entry for each team that the converter wrote: its PM agent. */
export function teamEntries(dataDir: string): TeamEntry[] {
  const root = join(dataDir, "teams");
  const variants = existsSync(root) ? readdirSync(root).filter((v) => existsSync(join(root, v, "sync-state.json"))).sort() : [];
  if (!variants.length) throw new Error(`no converted team below ${root}; run the converter first`);
  return variants.map((variant) => {
    const state = JSON.parse(readFileSync(join(root, variant, "sync-state.json"), "utf8"));
    const agentId = state.objects?.[`${variant}/agents/pm.md`]?.id;
    if (typeof agentId !== "string") throw new Error(`${variant}: the mapping file names no PM agent; run the converter for it`);
    return { name: variant, label: variant, preset: { endpoint: "agents", agent_id: agentId } };
  });
}

/** Writes the list of PM agents for everyone and the exception for ADMIN, field by field so that
 * other stored settings stay, then reads both back. The rule is in the base: when LibreChat cannot
 * load the overrides, it uses librechat.yaml, and ordinary users stay limited. Throws. */
export async function applyChatRules(base: string, email: string, password: string, list: TeamEntry[], fetcher: typeof fetch = fetch): Promise<void> {
  const call = await adminSession(base, email, password, fetcher);
  // Creates the tenant's ADMIN record when it is not there yet: an override needs its role.
  await call("GET", "/api/admin/roles/ADMIN");
  const writes: Record<string, Array<{ fieldPath: string; value: unknown }>> = {
    __base__: [{ fieldPath: "modelSpecs", value: { enforce: true, prioritize: true, list } }],
    ADMIN: [
      { fieldPath: "modelSpecs.enforce", value: false },
      ...["modelSelect", "parameters", "presets"].map((key) => ({ fieldPath: `interface.${key}`, value: true })),
    ],
  };
  const path = (name: string) => `/api/admin/config/role/${name}`;
  for (const [name, entries] of Object.entries(writes)) await call("PATCH", `${path(name)}/fields`, { entries });
  const wrong: string[] = [];
  for (const [name, entries] of Object.entries(writes)) {
    const stored = (await call("GET", path(name))).config?.overrides;
    for (const { fieldPath, value } of entries) {
      const actual = fieldPath.split(".").reduce((at: any, key) => at?.[key], stored);
      if (!isDeepStrictEqual(actual, value)) wrong.push(`${name}.${fieldPath}`);
    }
  }
  if (wrong.length) throw new Error(`the chat rules were not written as sent: ${wrong.join(", ")}`);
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

/** A value of the stack's stack.env, or undefined. */
function stackValue(state: string, name: string): string | undefined {
  try {
    return readFileSync(join(state, "stack.env"), "utf8").match(new RegExp(`^${name}=(.+)$`, "m"))?.[1];
  } catch {
    return undefined; // No stack.env: the defaults.
  }
}

/** The web application on its loopback port, unless LIBRECHAT_URL names another address. */
const webAddress = (env: Record<string, string | undefined>, state: string) =>
  env.LIBRECHAT_URL || `http://127.0.0.1:${stackValue(state, "LIBRECHAT_PORT") ?? 9045}`;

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
  if (command === "render-config" && argv.length === 2) {
    try {
      const target = join(state, GENERATED_CONFIG);
      // Written in place, so that a running container keeps seeing the file it has mounted.
      writeFileSync(target, renderConfig(readFileSync(join(COMPOSE_FILE, "..", "librechat.yaml"), "utf8"), email));
      chmodSync(target, 0o644); // No secret, and the user of the container reads it.
      return 0;
    } catch (e) {
      console.error(`[FAIL] ${(e as Error).message}`);
      return 1;
    }
  }
  if (command === "check-model" && argv.length <= 2) {
    const model = email || stackValue(state, "LIBRECHAT_AGENT_MODEL");
    if (!model) {
      console.error("[FAIL] no model id: name one, or set LIBRECHAT_AGENT_MODEL with up.sh");
      return 1;
    }
    const verdict = await checkModel(model, async (inside) => {
      const proc = Bun.spawn([...compose, "exec", "-T", "api", ...inside], { stdout: "pipe", stderr: "ignore" });
      const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
      return { code, out };
    });
    console.log(verdict.text);
    return verdict.code;
  }
  if ((command === "roles" || command === "chat-rules") && argv.length === 2 && EMAIL_RE.test(email)) {
    try {
      const address = webAddress(env, state);
      // Checked and read before the password is asked, so that a bad value stops the run at once.
      if (!secureUrl(address)) throw new Error(INSECURE_ADDRESS);
      if (command === "roles") {
        const roles = rolePermissions(readFileSync(env.LIBRECHAT_CONFIG_FILE || join(COMPOSE_FILE, "..", "librechat.yaml"), "utf8"));
        await applyRoles(address, email, await askPassword(), roles);
        console.log("[OK] ordinary users may use shared agents and may not create or share agents");
      } else {
        const list = teamEntries(env.CO_WORKSPACE_NEXT_DATA || stackValue(state, "CO_WORKSPACE_NEXT_DATA") || join(state, "data"));
        await applyChatRules(address, email, await askPassword(), list);
        console.log(`[OK] ordinary users chat with the PM agent of: ${list.map((t) => t.name).join(", ")}; administrators are exempt`);
      }
    } catch (e) {
      console.error(`[FAIL] ${(e as Error).message}`);
      return 1;
    }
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
