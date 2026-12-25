/** The files of the co-workspace-next stack (no Docker): pins, ports, mounts, secrets, approval. */
import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createIssuer, orphaned } from "../../services/co-workspace/scripts/dev-oidc-issuer";
import { memberScript, mongoScript, serviceAccountScript, SERVICE_ACCOUNT } from "../../services/co-workspace/scripts/librechat-ops";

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

  test("creates the service account once and never changes it again", () => {
    const script = serviceAccountScript();
    expect(script).toContain("$setOnInsert");
    expect(script).not.toContain("$set:");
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
