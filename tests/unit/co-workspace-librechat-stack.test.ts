/** The files of the co-workspace-next stack (no Docker): pins, ports, mounts, secrets, approval. */
import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createIssuer, orphaned } from "../../services/co-workspace/scripts/dev-oidc-issuer";
import { applyChatRules, applyRoles, checkModel, GENERATED_CONFIG, main as ops, memberScript, MODEL_LIST_SCRIPT, modelVerdict, mongoScript, OPS_USER_AGENT, renderConfig, roleDifferences, rolePermissions, serviceAccountScript, SERVICE_ACCOUNT, teamEntries } from "../../services/co-workspace/scripts/librechat-ops";
import { MAX_SUBAGENTS } from "../../services/co-workspace/src/converter/template";

const DIR = join(import.meta.dir, "../../services/co-workspace/docker/librechat");
const read = (name: string) => readFileSync(join(DIR, name), "utf8");
const yaml = (name: string) => Bun.YAML.parse(read(name)) as any;
const compose = yaml("docker-compose.yml");
const issuerFile = yaml("docker-compose.local-issuer.yml");
const config = yaml("librechat.yaml");
const service = (name: string) => compose.services[name];

describe("compose", () => {
  test("is its own project, and no image is a literal version", () => {
    expect(compose.name).toBe("co-workspace-next");
    for (const [name, s] of Object.entries<any>({ ...compose.services, issuer: issuerFile.services.issuer })) {
      expect(s.image, name).toStartWith("${");
      expect(s.container_name, name).toBeUndefined();
    }
    expect(service("api").image).toContain("LIBRECHAT_IMAGE");
    expect(service("mongodb").image).toContain("MONGODB_IMAGE");
    expect(service("cache").image).toContain("VALKEY_IMAGE");
    for (const name of ["api", "mongodb", "cache"]) expect(service(name).image).toContain(":?");
  });

  test("publishes loopback ports only: the web application, the links and the local issuer", () => {
    const published = Object.entries<any>(compose.services).flatMap(([name, s]) => (s.ports ?? []).map((p: string) => [name, p]));
    expect(published.map(([name]) => name).sort()).toEqual(["api", "workspace"]);
    for (const [, p] of [...published, ["issuer", issuerFile.services.api.ports[0]]]) expect(p).toStartWith("127.0.0.1:");
    expect(service("workspace").ports[0]).toEndWith(":9041");
    for (const name of ["db", "mcp", "dockerapi"]) expect(compose.networks[name].internal).toBe(true);
    expect(service("mongodb").networks).toEqual(["db"]);
    expect(service("cache").networks).toEqual(["db"]);
    expect(service("broker").networks).toEqual(["dockerapi"]);
  });

  test("no mount covers LibreChat code, and only the broker mounts the Docker socket", () => {
    const targets = service("api").volumes.map((v: string) => v.replace(/^\$\{[^}]*\}|^[^:]+/, "").split(":")[1]);
    expect(targets.sort()).toEqual(["/app/client/public/images", "/app/librechat.yaml", "/app/logs", "/app/uploads"]);
    const socket = Object.entries<any>(compose.services).filter(([, s]) => (s.volumes ?? []).some((v: string) => v.includes("docker.sock")));
    expect(socket.map(([name]) => name)).toEqual(["broker"]);
    expect(service("broker").cap_drop).toEqual(["ALL"]);
    expect(service("broker").cap_add).toEqual(["DAC_READ_SEARCH"]);
    expect(service("broker").read_only).toBe(true);
    for (const [name, s] of Object.entries<any>(compose.services)) {
      expect(s.mem_limit, name).toBeDefined();
      expect(s.privileged, name).toBeUndefined();
    }
  });

  test("MongoDB authenticates and the application user has one database; Valkey has a password and persists", () => {
    expect(service("mongodb").command).toContain("--auth");
    const init = read("mongo-init.js");
    expect(init.match(/role:/g)).toHaveLength(1);
    expect(init).toContain('{ role: "readWrite", db: "LibreChat" }');
    expect(service("api").environment.MONGO_URI).toContain("mongodb://librechat:${MONGO_APP_PASSWORD:?}@");
    const cache = service("cache").command.join(" ");
    for (const line of ["requirepass", "appendonly yes", "maxmemory-policy noeviction"]) expect(cache).toContain(line);
    for (const name of ["mongodb", "cache", "workspace", "api"]) expect(service(name).healthcheck, name).toBeDefined();
  });

  test("the workspace limits can be set, with the defaults of the server", () => {
    expect(service("workspace").environment).toMatchObject({
      WORKSPACE_QUOTA_BYTES: "${WORKSPACE_QUOTA_BYTES:-1073741824}",
      WORKSPACE_MAX_FILES: "${WORKSPACE_MAX_FILES:-20000}",
    });
  });

  test("registration is off and Redis streams are on, whatever the environment says", () => {
    const env = service("api").environment;
    expect(env).toMatchObject({ ALLOW_REGISTRATION: "false", ALLOW_SOCIAL_REGISTRATION: "false", ALLOW_SOCIAL_LOGIN: "false", USE_REDIS: "true", USE_REDIS_STREAMS: "true" });
  });

  test("the sample holds no value for a secret, and every secret is one that up.sh generates", () => {
    const sample = Object.fromEntries(read(".env.sample").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => l.split("=")));
    expect(sample.ALLOW_REGISTRATION).toBe("false");
    const secrets = read("up.sh").match(/^SECRETS="([^"]+)"/m)![1].split(" ");
    for (const name of [...secrets, "LLM_API_KEY"]) expect(sample[name], name).toBe("");
    const used = [read("docker-compose.yml"), read("docker-compose.local-issuer.yml")].join("").matchAll(/\$\{([A-Z_]*(?:SECRET|PASSWORD|KEY|TOKEN|CREDS_IV))[:}]/g);
    for (const [, name] of used) expect([...secrets, "LLM_API_KEY"]).toContain(name);
    for (const file of ["docker-compose.yml", "librechat.yaml", "up.sh"]) expect(read(file)).not.toMatch(/(SECRET|PASSWORD|TOKEN)\s*[:=]\s*["']?[0-9a-f]{16}/i);
  });

  test.skipIf(process.platform === "win32")("up.sh: a variable of the operator's shell cannot replace a generated secret", () => {
    const dir = mkdtempSync(join(tmpdir(), "cow-up-"));
    try {
      writeFileSync(join(dir, "docker"), '#!/bin/sh\nenv > "$CO_WORKSPACE_NEXT_STATE/seen.env"\n');
      chmodSync(join(dir, "docker"), 0o755);
      writeFileSync(join(dir, "stack.env"), "JWT_SECRET=from-file\n");
      const secrets = [...read("up.sh").match(/^SECRETS="([^"]+)"/m)![1].split(" "), "LLM_API_KEY", "LLM_BASE_URL"];
      const r = Bun.spawnSync(["sh", join(DIR, "up.sh"), "down"], {
        env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir, CO_WORKSPACE_NEXT_STATE: dir, ...Object.fromEntries(secrets.map((n) => [n, "from-shell"])) },
      });
      expect(r.exitCode).toBe(0);
      expect(readFileSync(join(dir, "seen.env"), "utf8")).not.toContain("from-shell");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("no script or client file imitates a browser", () => {
    const files = ["docker-compose.yml", "docker-compose.local-issuer.yml", "librechat.yaml", "up.sh"].map(read);
    for (const name of ["convert-team.ts", "contract-librechat.ts", "contract-browser.ts", "librechat-ops.ts", "dev-oidc-issuer.ts"]) {
      files.push(readFileSync(join(DIR, "../../scripts", name), "utf8"));
    }
    files.push(readFileSync(join(DIR, "../../src/converter/librechat.ts"), "utf8"));
    for (const text of files) expect(text).not.toMatch(/Mozilla\/|AppleWebKit|setUserAgentOverride|--user-agent|LIBRECHAT_USER_AGENT/);
  });
});

describe("librechat.yaml", () => {
  const servers = Object.entries<any>(config.mcpServers);

  test("one MCP server for each team, with the identity headers and no OAuth", () => {
    expect(servers.map(([name]) => name)).toEqual(["workspace-co-consult", "workspace-co-work", "workspace-co-design"]);
    expect(service("workspace").environment.WORKSPACE_VARIANTS).toBe("co-consult,co-work,co-design");
    for (const [name, s] of servers) {
      expect(s.url).toBe(`http://workspace:9040/mcp/${name.slice("workspace-".length)}`);
      expect(s.requiresOAuth).toBe(false);
      expect(s.timeout).toBe(180000);
      expect(Object.keys(s.headers).sort()).toEqual(["X-Conversation-ID", "X-User-ID", "X-WS-Token"]);
      expect(s.headers["X-WS-Token"]).toBe("${WORKSPACE_SERVICE_TOKEN}");
    }
  });

  test("users cannot add MCP servers or make a shared link public", () => {
    expect(config.interface.mcpServers).toEqual({ use: true, create: false, share: false, public: false });
    expect(config.interface.sharedLinks.public).toBe(false);
  });

  test("the chat menu does not list the team servers: people use them through agents", () => {
    for (const [name, s] of servers) expect(s.chatMenu, name).toBe(false);
  });

  test("approval: code always asks, scripts may be allowed for a conversation, the rest runs", () => {
    const a = config.endpoints.agents.toolApproval;
    expect(a).toMatchObject({ enabled: true, mode: "default", allowAlways: true });
    expect(config.endpoints.agents.maxSubagents).toBe(30);
    for (const [name] of servers) {
      for (const tool of ["run_code", "start_code_job"]) expect(a.ask).toContain(`mcp:${name}:${tool}`);
      for (const tool of ["run_script", "start_script_job"]) expect([...a.ask, ...a.allow]).not.toContain(`mcp:${name}:${tool}`);
      for (const tool of ["list_files", "read_file", "write_file", "share_file", "import_upload", "get_job", "cancel_job"]) {
        expect(a.allow).toContain(`mcp:${name}:${tool}`);
      }
    }
  });

  test("the management API binds one client to the password-less account that ops creates", () => {
    const { oidc, clients } = config.endpoints.agents.managementApi.auth;
    expect(oidc.enabled).toBe(true);
    expect(clients).toEqual([{ clientId: "co-workspace-converter", userId: SERVICE_ACCOUNT.id, tenantId: SERVICE_ACCOUNT.tenantId }]);
    expect(serviceAccountScript()).toContain(SERVICE_ACCOUNT.id);
    expect(serviceAccountScript()).not.toContain("password");
    const env = issuerFile.services.issuer.environment;
    expect([oidc.issuer, oidc.audience, clients[0].clientId]).toEqual([env.OIDC_ISSUER, env.OIDC_AUDIENCE, env.OIDC_CLIENT_ID]);
    expect(oidc.jwksUri).toBe(`${env.OIDC_ISSUER}/jwks`);
    expect(issuerFile.services.issuer.network_mode).toBe("service:api");
    expect(memberScript("A@Example.test", true)).toContain('"role":"ADMIN"');
    expect(memberScript("a@example.test", false)).not.toContain("role");
    expect(memberScript("a@example.test", false)).toContain(SERVICE_ACCOUNT.tenantId);
  });
});

/** WCAG 2 contrast ratio of two "R G B" colors. */
function contrast(a: string, b: string): number {
  const luminance = (rgb: string) => {
    const [r, g, bl] = rgb.split(" ").map((v) => {
      const c = Number(v) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

describe("theme", () => {
  const theme = config.interface.theme;
  const ACCENT = ["rgb-accent-primary", "rgb-accent-primary-hover", "rgb-link", "rgb-link-hover"];
  const SUBMIT = ["rgb-surface-submit", "rgb-surface-submit-hover"];
  // The page colors of the pinned release, which the theme leaves as they are.
  const PAGE = { light: ["255 255 255"], dark: ["33 33 33", "13 13 13"] };

  test("is an inline version 1 theme that sets the accent colors of both modes and nothing else", () => {
    expect(theme).toMatchObject({ version: 1, name: "co-workspace" });
    expect(Object.keys(theme).sort()).toEqual(["modes", "name", "version"]);
    expect(Object.keys(theme.modes).sort()).toEqual(["dark", "light"]);
    for (const mode of ["light", "dark"] as const) {
      expect(Object.keys(theme.modes[mode])).toEqual(["colors"]);
      const colors = theme.modes[mode].colors;
      expect(Object.keys(colors).sort()).toEqual([...ACCENT, ...SUBMIT].sort());
      for (const value of Object.values<string>(colors)) {
        expect(value).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
        expect(Math.max(...value.split(" ").map(Number))).toBeLessThanOrEqual(255);
      }
    }
  });

  test.each(["light", "dark"] as const)("%s colors keep a contrast of 4.5 to 1", (mode) => {
    const colors = theme.modes[mode].colors;
    for (const token of SUBMIT) expect(contrast("255 255 255", colors[token]), token).toBeGreaterThanOrEqual(4.5);
    for (const token of ACCENT) {
      for (const page of PAGE[mode]) expect(contrast(colors[token], page), `${token} on ${page}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

// The design forbids direct database access; this bootstrap is the one recorded deviation.
describe("database bootstrap", () => {
  test("uses the application user, not the database administrator", () => {
    const argv = mongoScript("print(1)").join(" ");
    expect(argv).toContain('-u librechat -p "$MONGO_APP_PASSWORD" --authenticationDatabase LibreChat');
    expect(argv).not.toContain("ROOT");
    expect(service("mongodb").environment.MONGO_APP_PASSWORD).toBe("${MONGO_APP_PASSWORD:?}");
  });

  test("creates the service account once; a later run changes its role and nothing else", () => {
    let query: any[] = [];
    new Function("db", "ObjectId", "print", serviceAccountScript())(
      { users: { updateOne: (...args: any[]) => ((query = args), { acknowledged: true }) } },
      (id: string) => id,
      () => {},
    );
    const [filter, update, options] = query;
    expect(filter).toEqual({ _id: SERVICE_ACCOUNT.id });
    expect(options).toEqual({ upsert: true });
    expect(update.$set).toEqual({ role: "co-workspace-converter" });
    expect(Object.keys(update.$setOnInsert).sort()).toEqual(["createdAt", "email", "emailVerified", "name", "provider", "tenantId", "username"]);
  });

  test("places only a local account that has no tenant yet", () => {
    for (const admin of [true, false]) {
      expect(memberScript("a@example.test", admin)).toContain('{"email":"a@example.test","provider":"local","tenantId":{"$exists":false}}');
    }
  });

  test("no other service file talks to the database", () => {
    const root = join(import.meta.dir, "../../services/co-workspace");
    const direct = ["src/workspace", "src/converter", "scripts"].flatMap((folder) =>
      readdirSync(join(root, folder))
        .filter((f) => f.endsWith(".ts") && f !== "librechat-ops.ts" && /\bmongosh\b|from "(mongodb|mongoose)"|mongodb:\/\//.test(readFileSync(join(root, folder, f), "utf8")))
        .map((f) => `${folder}/${f}`),
    );
    expect(direct).toEqual([]);
  });
});

/** The login and role routes of LibreChat, as far as the role step uses them. */
function fakeRoles(options: { tenantId?: string; ignoreWrites?: boolean; loginStatus?: number; login?: object } = {}) {
  const tenantId = "tenantId" in options ? options.tenantId : "co-workspace";
  const roles: Record<string, any> = {
    USER: { name: "USER", tenantId, permissions: { AGENTS: { USE: true, CREATE: true, SHARE: false, SHARE_PUBLIC: false }, BOOKMARKS: { USE: true } } },
  };
  const calls: string[] = [];
  const agents = new Set<string>();
  const fetcher = async (url: string | URL | Request, init: RequestInit = {}) => {
    const path = new URL(String(url)).pathname;
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    agents.add(headers.get("user-agent") ?? "");
    calls.push(`${method} ${path}`);
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    if (path === "/api/auth/login") {
      return Response.json(options.login ?? { token: "t" }, { status: options.loginStatus ?? 200 });
    }
    if (headers.get("authorization") !== "Bearer t") return new Response("", { status: 401 });
    if (path === "/api/admin/roles") {
      if (roles[body.name]) return Response.json({ error: "exists" }, { status: 409 });
      roles[body.name] = { name: body.name, tenantId, permissions: body.permissions };
      return Response.json({ role: roles[body.name] }, { status: 201 });
    }
    const [, name, permissions] = path.match(/^\/api\/admin\/roles\/([^/]+)(\/permissions)?$/)!;
    const role = roles[name];
    if (!role) return Response.json({ error: "Role not found" }, { status: 404 });
    // The pinned release answers 200 also when the write failed.
    if (permissions && !options.ignoreWrites) {
      for (const [type, values] of Object.entries<any>(body.permissions)) role.permissions[type] = { ...role.permissions[type], ...values };
    }
    return Response.json({ role });
  };
  return { fetcher: fetcher as typeof fetch, roles, calls, agents };
}

describe("role step", () => {
  const ROLE_PERMISSIONS = rolePermissions(read("librechat.yaml"));
  const apply = (fake: ReturnType<typeof fakeRoles>) => applyRoles("http://127.0.0.1:9045", "admin@example.test", "secret-password", ROLE_PERMISSIONS, fake.fetcher);

  test("ordinary users may use agents but not create or share them; the converter may create but not share", () => {
    expect(ROLE_PERMISSIONS.USER.AGENTS).toEqual({ USE: true, CREATE: false, SHARE: false, SHARE_PUBLIC: false });
    expect(Object.keys(ROLE_PERMISSIONS).sort()).toEqual(["USER", "co-workspace-converter"]);
    expect(ROLE_PERMISSIONS["co-workspace-converter"]).toEqual({
      AGENTS: { USE: true, CREATE: true, SHARE: false, SHARE_PUBLIC: false },
      SKILLS: { USE: true, CREATE: true, SHARE: false, SHARE_PUBLIC: false },
      MCP_SERVERS: { USE: true, CREATE: false, SHARE: false, SHARE_PUBLIC: false },
    });
  });

  test("ordinary users have one agent in a chat and no remote agent API", () => {
    expect(ROLE_PERMISSIONS.USER.MULTI_CONVO).toEqual({ USE: false });
    expect(ROLE_PERMISSIONS.USER.REMOTE_AGENTS).toEqual({ USE: false, CREATE: false, SHARE: false, SHARE_PUBLIC: false });
  });

  test("the link sharing values of ordinary users are those of librechat.yaml", () => {
    const links = config.interface.sharedLinks;
    expect(ROLE_PERMISSIONS.USER.SHARED_LINKS).toEqual({ CREATE: links.create, SHARE: links.share, SHARE_PUBLIC: links.public });
    const other = rolePermissions("interface:\n  sharedLinks: { create: false, share: true, public: true }\n");
    expect(other.USER.SHARED_LINKS).toEqual({ CREATE: false, SHARE: true, SHARE_PUBLIC: true });
    expect(() => rolePermissions("interface: {}\n")).toThrow("interface.sharedLinks");
  });

  test("creates the converter role, sets both roles and reads them back; a second run works too", async () => {
    const fake = fakeRoles();
    await apply(fake);
    expect(fake.calls[0]).toBe("POST /api/auth/login");
    // The record of the tenant is checked before anything is written.
    expect(fake.calls[1]).toBe("GET /api/admin/roles/USER");
    expect(fake.calls.slice(-2)).toEqual(["GET /api/admin/roles/USER", "GET /api/admin/roles/co-workspace-converter"]);
    expect(fake.roles.USER.permissions.AGENTS.CREATE).toBe(false);
    expect(fake.roles.USER.permissions.BOOKMARKS).toEqual({ USE: true });
    expect([...fake.agents]).toEqual([OPS_USER_AGENT]);
    await apply(fake);
    expect(fake.roles["co-workspace-converter"].permissions.AGENTS.CREATE).toBe(true);
  });

  test("fails when the values read back differ, although LibreChat answered 200", async () => {
    await expect(apply(fakeRoles({ ignoreWrites: true }))).rejects.toThrow("USER.AGENTS.CREATE is true, not false");
  });

  test("writes nothing when the administrator is not in the tenant of the stack", async () => {
    const fake = fakeRoles({ tenantId: undefined });
    await expect(apply(fake)).rejects.toThrow("tenant");
    expect(fake.calls).toEqual(["POST /api/auth/login", "GET /api/admin/roles/USER"]);
  });

  test("a failed sign-in stops the step and does not repeat the password", async () => {
    for (const options of [{ loginStatus: 422 }, { login: { twoFAPending: true } }]) {
      const fake = fakeRoles(options);
      const error = await apply(fake).then(() => undefined, (e: Error) => e);
      expect(error?.message).toContain("sign-in");
      expect(error?.message).not.toContain("secret-password");
      expect(fake.calls).toEqual(["POST /api/auth/login"]);
    }
  });

  test("a value that is missing counts as not set", () => {
    expect(roleDifferences("r", { AGENTS: { CREATE: false, USE: true } }, { AGENTS: { USE: true } })).toEqual([]);
    expect(roleDifferences("r", { AGENTS: { CREATE: false, USE: true } }, undefined)).toEqual(["r.AGENTS.USE is false, not true"]);
  });

  test("the command wants an e-mail address and takes no password argument", async () => {
    expect(await ops(["roles"], {})).toBe(2);
    expect(await ops(["roles", "not-an-address"], {})).toBe(2);
    expect(await ops(["roles", "admin@example.test", "a-password"], {})).toBe(2);
  });

  test("librechat.yaml sets no agent permission: at start it would also reach administrators", () => {
    expect(config.interface.agents).toBeUndefined();
  });
});

describe("chat rules", () => {
  const spec = (team: string, agent: string) => ({ name: team, label: team, preset: { endpoint: "agents", agent_id: agent } });

  function dataDir(teams: Record<string, object>): string {
    const dir = mkdtempSync(join(tmpdir(), "cow-rules-"));
    for (const [variant, state] of Object.entries(teams)) {
      mkdirSync(join(dir, "teams", variant), { recursive: true });
      writeFileSync(join(dir, "teams", variant, "sync-state.json"), JSON.stringify(state));
    }
    return dir;
  }

  test("librechat.yaml starts closed: enforced, with one hidden entry that names no real agent", () => {
    expect(config.modelSpecs).toEqual({
      enforce: true,
      prioritize: true,
      list: [{ name: "not-ready", label: "Not ready", showInMenu: false, preset: { endpoint: "agents", agent_id: "agent_not_ready" } }],
    });
    expect(config.endpoints.agents.maxSubagents).toBe(MAX_SUBAGENTS);
    expect(config.endpoints.agents.capabilities).not.toContain("run_in_background");
  });

  test("the list holds the PM of each converted team, from the converter's mapping files", () => {
    const dir = dataDir({
      "co-work": { objects: { "co-work/agents/pm.md": { id: "agent_w" }, "co-work/agents/a.md": { id: "agent_x" } } },
      "co-consult": { objects: { "co-consult/agents/pm.md": { id: "agent_c" }, "co-consult/worker": { id: "agent_y" } } },
    });
    try {
      expect(teamEntries(dir)).toEqual([spec("co-consult", "agent_c"), spec("co-work", "agent_w")]);
      writeFileSync(join(dir, "teams/co-work/sync-state.json"), JSON.stringify({ objects: {} }));
      expect(() => teamEntries(dir)).toThrow("co-work");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(() => teamEntries(join(dir, "none"))).toThrow("converter");
  });

  /** The login, role and configuration routes, as far as the chat rules use them. */
  function fakeConfig(options: { ignoreWrites?: boolean; tenantId?: string } = {}) {
    const stored: Record<string, any> = { __base__: {}, ADMIN: { interface: { keep: true } } };
    const calls: string[] = [];
    const fetcher = async (url: string | URL | Request, init: RequestInit = {}) => {
      const path = new URL(String(url)).pathname;
      const method = init.method ?? "GET";
      calls.push(`${method} ${path}`);
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      if (path === "/api/auth/login") return Response.json({ token: "t" });
      if (path.startsWith("/api/admin/roles/")) return Response.json({ role: { tenantId: options.tenantId ?? "co-workspace" } });
      const name = path.match(/^\/api\/admin\/config\/role\/([^/]+)/)![1];
      if (method === "PATCH" && !options.ignoreWrites) {
        for (const { fieldPath, value } of body.entries) {
          const keys: string[] = fieldPath.split(".");
          const last = keys.pop()!;
          keys.reduce((at, key) => (at[key] ??= {}), stored[name])[last] = value;
        }
      }
      return Response.json({ config: { overrides: stored[name] } });
    };
    return { fetcher: fetcher as typeof fetch, stored, calls };
  }
  const LIST = [spec("co-consult", "agent_c")];
  const apply = (fake: ReturnType<typeof fakeConfig>) => applyChatRules("http://127.0.0.1:9045", "admin@example.test", "secret-password", LIST, fake.fetcher);

  test("writes the list to the base and the exception to ADMIN, field by field, and reads both back", async () => {
    const fake = fakeConfig();
    await apply(fake);
    expect(fake.stored.__base__).toEqual({ modelSpecs: { enforce: true, prioritize: true, list: LIST } });
    expect(fake.stored.ADMIN).toEqual({ modelSpecs: { enforce: false }, interface: { keep: true, modelSelect: true, parameters: true, presets: true } });
    expect(fake.calls.filter((c) => c.startsWith("PATCH"))).toEqual(["PATCH /api/admin/config/role/__base__/fields", "PATCH /api/admin/config/role/ADMIN/fields"]);
    expect(fake.calls.slice(-2)).toEqual(["GET /api/admin/config/role/__base__", "GET /api/admin/config/role/ADMIN"]);
    const before = structuredClone(fake.stored);
    await apply(fake);
    expect(fake.stored).toEqual(before);
  });

  test("fails when a value read back differs, and writes nothing outside the tenant", async () => {
    await expect(apply(fakeConfig({ ignoreWrites: true }))).rejects.toThrow("modelSpecs");
    const other = fakeConfig({ tenantId: "other" });
    await expect(apply(other)).rejects.toThrow("tenant");
    expect(other.calls.some((c) => c.startsWith("PATCH"))).toBe(false);
  });

  test("the command wants an e-mail address", async () => {
    expect(await ops(["chat-rules"], {})).toBe(2);
    expect(await ops(["chat-rules", "a@example.test", "x"], {})).toBe(2);
  });
});

describe("the address that the administrator's password goes to", () => {
  const REFUSED = ["http://chat.example.test", "http://10.0.0.5:9045", "https://user:pw@chat.example.test", "not a url"];

  test("is checked as the converter checks it, before any request", async () => {
    for (const base of REFUSED) {
      let requests = 0;
      const fetcher = (async () => (requests++, Response.json({}))) as unknown as typeof fetch;
      await expect(applyRoles(base, "admin@example.test", "secret-password", {}, fetcher)).rejects.toThrow("HTTPS");
      await expect(applyChatRules(base, "admin@example.test", "secret-password", [], fetcher)).rejects.toThrow("HTTPS");
      expect(requests, base).toBe(0);
    }
  });

  test("is checked by both commands before the password is asked", async () => {
    for (const command of ["roles", "chat-rules"]) {
      const proc = Bun.spawn(["bun", join(DIR, "../../scripts/librechat-ops.ts"), command, "admin@example.test"], {
        env: { ...process.env, LIBRECHAT_URL: "http://chat.example.test" },
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
      });
      // stdin stays open: a command that asked for the password would not end.
      const timer = setTimeout(() => proc.kill(), 10_000);
      const [err, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
      clearTimeout(timer);
      proc.stdin.end();
      expect(code, command).toBe(1);
      expect(err, command).toContain("LIBRECHAT_URL");
      expect(err, command).not.toContain("Password");
    }
  });
});

describe("local issuer", () => {
  const cfg = { clientId: "c", clientSecret: "s".repeat(32), issuer: "http://127.0.0.1:9455", audience: "a" };
  const ask = async (handler: (r: Request) => Promise<Response>, form: Record<string, string>) =>
    handler(new Request("http://x/token", { method: "POST", body: new URLSearchParams(form) }));

  test("signs a token that its public key set verifies, for the right client only", async () => {
    const handler = await createIssuer(cfg);
    const ok = await ask(handler, { grant_type: "client_credentials", client_id: "c", client_secret: cfg.clientSecret });
    expect(ok.status).toBe(200);
    const [head, body, signature] = ((await ok.json()) as any).access_token.split(".");
    const { keys } = (await (await handler(new Request("http://x/jwks"))).json()) as any;
    expect(Object.keys(keys[0])).not.toContain("d");
    const key = await crypto.subtle.importKey("jwk", keys[0], { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, Buffer.from(signature, "base64url"), new TextEncoder().encode(`${head}.${body}`))).toBe(true);
    const claims = JSON.parse(Buffer.from(body, "base64url").toString());
    expect(claims).toMatchObject({ iss: cfg.issuer, aud: "a", sub: "c", azp: "c" });
    expect(claims.exp - claims.iat).toBe(300);
    expect((await ask(handler, { grant_type: "client_credentials", client_id: "c", client_secret: "wrong" })).status).toBe(401);
    expect((await ask(handler, { grant_type: "client_credentials", client_id: "d", client_secret: cfg.clientSecret })).status).toBe(401);
    expect((await ask(handler, { grant_type: "password", client_id: "c", client_secret: cfg.clientSecret })).status).toBe(400);
  });

  test("refuses a short secret, and notices that it was left without a network", async () => {
    await expect(createIssuer({ ...cfg, clientSecret: "short" })).rejects.toThrow("32 bytes");
    const lo = { address: "127.0.0.1", internal: true } as any;
    expect(orphaned({ lo: [lo] })).toBe(true);
    expect(orphaned({ lo: [lo], eth0: [{ address: "10.0.0.2", internal: false } as any] })).toBe(false);
  });
});

describe("model list: the generated configuration", () => {
  const source = read("librechat.yaml");

  test("differs from the shipped file in one line and keeps fetch", () => {
    const lines = renderConfig(source, "vendor/model:free").split("\n");
    const changed = source.split("\n").flatMap((line, i) => (line === lines[i] ? [] : [[line.trim(), lines[i].trim()]]));
    expect(lines).toHaveLength(source.split("\n").length);
    expect(changed).toEqual([["default: [mock-model]", 'default: ["vendor/model:free"]']]);
    expect((Bun.YAML.parse(renderConfig(source, "x")) as any).endpoints.custom[0].models).toEqual({ default: ["x"], fetch: true });
  });

  test("an id stays text", () => {
    for (const id of ["vendor/model:free", "@cf/x/y", "1.0", "true", "null", "~", "a+b~c", "x".repeat(256)]) {
      expect((Bun.YAML.parse(renderConfig(source, id)) as any).endpoints.custom[0].models.default, id).toEqual([id]);
    }
  });

  test("refuses another character, and a source without exactly one fallback line", () => {
    for (const id of ["", "a b", 'a"b', "a]b", "a\nb", "$HOME", "a,b", "\uBAA8\uB378", "x".repeat(257)]) {
      expect(() => renderConfig(source, id), JSON.stringify(id)).toThrow("a model id holds");
    }
    for (const other of [source.replace("default: [mock-model]", "default: [other]"), source + "\n        default: [mock-model]\n"]) {
      expect(() => renderConfig(other, "m")).toThrow("exactly one line");
    }
  });
});

describe("model list: the report", () => {
  const verdict = (id: string, list: Parameters<typeof modelVerdict>[2], defaults = ["m"]) => modelVerdict(id, defaults, list);

  test("each row of the table", () => {
    expect(verdict("m", { ids: ["a", "m"] })).toMatchObject({ code: 0, text: expect.stringContaining("[OK]") });
    // A list with entries replaces the fallback, so the fallback does not help here.
    expect(verdict("m", { ids: ["a", "b"] })).toEqual({ code: 1, text: "[FAIL] LibreChat refuses the model m: the provider's list does not name it. The list: a, b" });
    const warn = verdict("m", { nothing: "HTTP 404" });
    expect(warn.code).toBe(0);
    expect(warn.text).toStartWith("[WARN] no list of the provider (HTTP 404)");
    expect(warn.text).toContain("nobody has checked");
    expect(verdict("z", { nothing: "no connection" })).toMatchObject({ code: 1, text: expect.stringContaining("[FAIL] LibreChat refuses the model z") });
    expect(verdict("z", { skipped: "why" })).toEqual({ code: 0, text: "[WARN] the model z is not checked: why" });
  });

  test("names at most 20 ids of the provider, without control characters", () => {
    const ids = ["\u001b[31mred\u0007\n[OK] forged\u202e\u2028x", ...Array.from({ length: 24 }, (_, i) => `id-${i}`)];
    const { text } = verdict("m\u001b", { ids });
    expect(text).not.toMatch(/[\p{C}\p{Zl}\p{Zp}]/u);
    expect(text).toContain("[31mred[OK] forgedx, id-0");
    expect(text).toEndWith("id-18 and 5 more");
  });

  const mounted = (edit: (e: any) => void = () => {}) => {
    const doc = Bun.YAML.parse(renderConfig(read("librechat.yaml"), "m")) as any;
    edit(doc.endpoints.custom[0]);
    return JSON.stringify(doc);
  };
  const container = (file: string, answer = '{"ids":["m"]}') => {
    const commands: string[] = [];
    return { commands, inApi: async (c: string[]) => (commands.push(c[0]), { code: 0, out: c[0] === "cat" ? file : `${answer}\n` }) };
  };

  test("reads the mounted file and asks only with the address and key of the stack", async () => {
    const asked = container(mounted());
    expect((await checkModel("m", asked.inApi)).text).toStartWith("[OK]");
    expect(asked.commands).toEqual(["cat", "node"]);
    for (const file of [mounted((e) => (e.name = "other")), mounted((e) => (e.baseURL = "https://other.example/v1")), mounted((e) => (e.apiKey = ["literal", "key", "value"].join("-")))]) {
      const quiet = container(file);
      const got = await checkModel("m", quiet.inApi);
      expect(got.code).toBe(0);
      expect(got.text).toStartWith("[WARN] the model m is not checked");
      expect(got.text).not.toContain("literal-key-value");
      expect(quiet.commands).toEqual(["cat"]);
    }
  });

  test("with fetch off only models.default counts, and no request is made", async () => {
    const off = container(mounted((e) => (e.models = { default: ["m"], fetch: false })));
    expect((await checkModel("m", off.inApi)).text).toStartWith("[WARN] no list of the provider (the configuration does not fetch it)");
    expect((await checkModel("z", off.inApi)).code).toBe(1);
    expect(off.commands).toEqual(["cat", "cat"]);
  });

  test("a check that cannot run fails", async () => {
    expect((await checkModel("m", async () => ({ code: 1, out: "" }))).code).toBe(1);
    expect((await checkModel("m", container("a: [").inApi)).text).toContain("not valid YAML");
    expect((await checkModel("m", container(mounted(), "Error: x").inApi)).code).toBe(1);
  });

  test("the request in the container: address, key and each kind of answer; the key is not printed", async () => {
    const key = "test-key-of-this-unit-test";
    const seen: Array<[string, string | null]> = [];
    let reply = () => Response.json({ data: [{ id: "a" }, { id: "b" }] });
    const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => (seen.push([new URL(r.url).pathname, r.headers.get("authorization")]), reply()) });
    const ask = async (url = `http://127.0.0.1:${server.port}/v1/`) => {
      const proc = Bun.spawn([process.execPath, "-e", MODEL_LIST_SCRIPT], { env: { LLM_BASE_URL: url, LLM_API_KEY: key }, stdout: "pipe", stderr: "pipe" });
      const out = (await new Response(proc.stdout).text()) + (await new Response(proc.stderr).text());
      expect(out).not.toContain(key);
      return JSON.parse(out);
    };
    try {
      expect(await ask()).toEqual({ ids: ["a", "b"] });
      expect(seen).toEqual([["/v1/models", `Bearer ${key}`]]);
      reply = () => new Response("no", { status: 404 });
      expect(await ask()).toEqual({ nothing: "HTTP 404" });
      reply = () => Response.json({ models: [] });
      expect(await ask()).toEqual({ nothing: "an answer of another form" });
      reply = () => new Response("<html>");
      expect(await ask()).toEqual({ nothing: "an answer of another form" });
      reply = () => Response.json({ data: [] });
      expect(await ask()).toEqual({ nothing: "an empty list" });
    } finally {
      server.stop(true);
    }
    expect(await ask()).toEqual({ nothing: "no connection" });
    expect(MODEL_LIST_SCRIPT).toContain("AbortSignal.timeout(5000)");
  });
});

describe.skipIf(process.platform === "win32")("model list: up.sh with a stub docker", () => {
  const KEY = "stub-model-key-of-this-test";
  const freePort = () => {
    const s = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
    const port = s.port;
    s.stop(true);
    return String(port);
  };
  /** A state folder and a `docker` that records each call and what compose would see. */
  function stack(list = '{"ids":["model-a","model-b"]}') {
    const dir = mkdtempSync(join(tmpdir(), "cow-model-"));
    writeFileSync(
      join(dir, "docker"),
      `#!/bin/sh
d="$CO_WORKSPACE_NEXT_STATE"; [ -n "$d" ] || d="${dir}"
echo "$*" >> "${dir}/calls"
case "$*" in
  *" up -d --wait"*) echo "config=\${LIBRECHAT_CONFIG_FILE-unset} model=\${LIBRECHAT_AGENT_MODEL-unset}" >> "${dir}/up" ;;
  *"exec -T api cat /app/librechat.yaml"*) f=$(sed -n 's/^LIBRECHAT_CONFIG_FILE=//p' "${dir}/stack.env"); f="\${LIBRECHAT_CONFIG_FILE:-$f}"
    [ -n "$f" ] || f="${dir}/librechat.generated.yaml"; cat "$f" ;;
  *"exec -T api node -e"*) echo '${list}' ;;
esac
`,
    );
    chmodSync(join(dir, "docker"), 0o755);
    const ports = { LIBRECHAT_PORT: freePort(), LINK_PORT: freePort(), ISSUER_PORT: freePort() };
    const up = (env: Record<string, string> = {}) => {
      const r = Bun.spawnSync(["sh", join(DIR, "up.sh")], {
        env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir, CO_WORKSPACE_NEXT_STATE: dir, ...ports, ...env },
      });
      return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
    };
    const text = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "");
    return { dir, up, text, generated: join(dir, GENERATED_CONFIG), stored: () => text("stack.env").match(/^LIBRECHAT_AGENT_MODEL=.*$/gm), lastUp: () => text("up").trim().split("\n").at(-1) };
  }
  const first = { LLM_BASE_URL: "http://provider.invalid/v1", LLM_API_KEY: KEY };
  const using = (run: (s: ReturnType<typeof stack>) => void, list?: string) => () => {
    const s = stack(list);
    try {
      run(s);
      expect(s.text("calls")).not.toContain(KEY);
    } finally {
      rmSync(s.dir, { recursive: true, force: true });
    }
  };

  test("the first start needs a model id of allowed characters, before it writes a file", using((s) => {
    for (const env of [first, { ...first, LIBRECHAT_AGENT_MODEL: "bad id" }, { ...first, LIBRECHAT_AGENT_MODEL: "x".repeat(257) }]) {
      const r = s.up(env);
      expect(r.code).toBe(1);
      expect(r.out).toContain("LIBRECHAT_AGENT_MODEL");
      expect(existsSync(join(s.dir, "stack.env"))).toBe(false);
      expect(existsSync(s.generated)).toBe(false);
    }
  }), 30_000);

  test("stores the value, writes the file, passes its path to compose and checks; a new value replaces the old one", using((s) => {
    const r = s.up({ ...first, LIBRECHAT_AGENT_MODEL: "model-a" });
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("[OK] LibreChat accepts the model model-a");
    expect(r.out).not.toContain(KEY);
    expect(s.stored()).toEqual(["LIBRECHAT_AGENT_MODEL=model-a"]);
    expect(readFileSync(s.generated, "utf8")).toBe(renderConfig(read("librechat.yaml"), "model-a"));
    expect(statSync(s.generated).mode & 0o777).toBe(0o644);
    expect(s.lastUp()).toBe(`config=${s.generated} model=unset`);
    expect(s.text("stack.env")).not.toContain("LIBRECHAT_CONFIG_FILE");

    const changed = s.up({ LIBRECHAT_AGENT_MODEL: "model-b" });
    expect(changed.code, changed.out).toBe(0);
    expect(changed.out).toContain("LIBRECHAT_AGENT_MODEL: model-a -> model-b");
    expect(s.stored()).toEqual(["LIBRECHAT_AGENT_MODEL=model-b"]);
    expect(readFileSync(s.generated, "utf8")).toContain('default: ["model-b"]');

    // An empty value of the shell neither replaces the stored one nor hides it from compose.
    const empty = s.up({ LIBRECHAT_AGENT_MODEL: "", LIBRECHAT_CONFIG_FILE: "" });
    expect(empty.code, empty.out).toBe(0);
    expect(s.lastUp()).toBe(`config=${s.generated} model=unset`);
    expect(s.up({ LIBRECHAT_AGENT_MODEL: "a b" }).code).toBe(1);
    expect(s.stored()).toEqual(["LIBRECHAT_AGENT_MODEL=model-b"]);
  }), 60_000);

  test("a failed check ends with an error and leaves the stack running", using((s) => {
    const r = s.up({ ...first, LIBRECHAT_AGENT_MODEL: "model-z" });
    expect(r.code).toBe(1);
    expect(r.out).toContain("[FAIL] LibreChat refuses the model model-z");
    expect(r.out).toContain("The stack keeps running");
    expect(s.text("calls")).not.toMatch(/ (down|stop|rm)( |$)/m);
  }), 30_000);

  test("a stack.env without the value still starts, with a warning and no check", using((s) => {
    expect(s.up({ ...first, LIBRECHAT_AGENT_MODEL: "model-a" }).code).toBe(0);
    writeFileSync(join(s.dir, "stack.env"), s.text("stack.env").replace(/^LIBRECHAT_AGENT_MODEL=.*\n/m, ""));
    rmSync(s.generated);
    rmSync(join(s.dir, "calls"));
    const r = s.up();
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("[WARN] LIBRECHAT_AGENT_MODEL is not set");
    expect(s.lastUp()).toBe("config=unset model=unset");
    expect(existsSync(s.generated)).toBe(false);
    expect(s.text("calls")).not.toContain("exec -T api");
  }), 60_000);

  test("a configuration file of the installer is used as it is, from the shell or from stack.env", using((s) => {
    const own = join(s.dir, "own.yaml");
    const content = renderConfig(read("librechat.yaml"), "model-a") + "# mine\n";
    writeFileSync(own, content, { mode: 0o600 });
    const shell = s.up({ ...first, LIBRECHAT_AGENT_MODEL: "model-a", LIBRECHAT_CONFIG_FILE: own });
    expect(shell.code, shell.out).toBe(0);
    expect(s.lastUp()).toBe(`config=${own} model=unset`);
    writeFileSync(join(s.dir, "stack.env"), `${s.text("stack.env")}LIBRECHAT_CONFIG_FILE=${own}\n`);
    const stored = s.up();
    expect(stored.code, stored.out).toBe(0);
    // Not exported: compose reads the path from stack.env.
    expect(s.lastUp()).toBe("config=unset model=unset");
    expect(existsSync(s.generated)).toBe(false);
    expect(readFileSync(own, "utf8")).toBe(content);
    expect(statSync(own).mode & 0o777).toBe(0o600);
  }), 60_000);

  test("compose hands the model to api, and the sample lists it", () => {
    expect(service("api").environment.LIBRECHAT_AGENT_MODEL).toBe("${LIBRECHAT_AGENT_MODEL:-}");
    expect(read(".env.sample")).toMatch(/^LIBRECHAT_AGENT_MODEL=$/m);
  });
});
