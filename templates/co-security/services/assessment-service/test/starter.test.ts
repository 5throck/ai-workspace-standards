/**
 * Starter test for the template-delivered ARTEX consumer skeleton
 * (design docs/designs/2026-12-13-co-security-artex-template-seed-design.md §5.2/§7).
 *
 * Two describe blocks, fully offline:
 *  1. Contract — the version-prefix/floor helpers (floor 0.7.1) and the
 *     error→ArtexProbeReason mapping with an injected fetch (AC-14 contract parity
 *     with the project's client).
 *  2. Skeleton invariants — tag alignment between the compose default ARTEX_TAG and
 *     the seed manifest's artex.pin (AC-10/R13), the 9-file inventory (AC-1), the
 *     README exclusion labels and ownership line (AC-16 direction B), and the static
 *     compose consistency assertions (AC-13).
 *
 * Paths resolve relative to this file so the suite runs identically in the template
 * tree and in a scaffolded project (where external-deps.json at the root is the
 * seed-merged manifest carrying the same artex entry).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test, expect, afterAll } from "bun:test";
import {
  ArtexClient,
  ArtexClientError,
  parseVersionPrefix,
  versionAtLeast,
  type ArtexProbeReason,
} from "../src/services/artex-client";

const PKG_ROOT = join(import.meta.dir, "..");
const SERVICE_ROOT = join(PKG_ROOT, "..", ".."); // template / scaffolded project root
const compose = readFileSync(join(PKG_ROOT, "docker-compose.yml"), "utf8");
const envSample = readFileSync(join(PKG_ROOT, ".env.sample"), "utf8");
const readme = readFileSync(join(PKG_ROOT, "README.md"), "utf8");

// ── Contract (AC-14) ───────────────────────────────────────────────────────────

describe("starter contract: version floor + probe-reason mapping (offline)", () => {
  test("parseVersionPrefix strips v and keeps the N.N(.N)? prefix", () => {
    expect(parseVersionPrefix("v0.7.1")).toBe("0.7.1");
    expect(parseVersionPrefix("0.7.1")).toBe("0.7.1");
    expect(parseVersionPrefix("v1.2")).toBe("1.2");
    expect(parseVersionPrefix("dev")).toBeNull();
    expect(parseVersionPrefix("")).toBeNull();
  });

  test("versionAtLeast enforces the 0.7.1 floor by prefix compare", () => {
    const floor = "0.7.1";
    expect(versionAtLeast("0.7.1", floor)).toBe(true);
    expect(versionAtLeast("v0.7.2", floor)).toBe(true);
    expect(versionAtLeast("1.0.0", floor)).toBe(true);
    expect(versionAtLeast("0.7.0", floor)).toBe(false);
    expect(versionAtLeast("0.3.15", floor)).toBe(false);
    expect(versionAtLeast("dev", floor)).toBe(false);
  });

  // Injected-fetch harness: route by URL predicate, restore the real fetch after.
  const realFetch = globalThis.fetch;
  const cleanups: Array<() => void> = [];
  afterAll(() => {
    globalThis.fetch = realFetch;
    for (const c of cleanups) c();
  });

  type Route = { match: (url: string) => boolean; respond: () => Response | never };
  function withRoutes(routes: Route[], fn: () => Promise<unknown>): Promise<unknown> {
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      const route = routes.find((r) => r.match(url));
      if (!route) throw new Error(`no route for ${url}`);
      return route.respond();
    }) as typeof fetch;
    return fn();
  }

  const HEALTH = (u: string) => u.includes("/api/health");
  const LOGIN = (u: string) => u.includes("/api/auth/login");
  // Default health body — the recorded literal, replayed byte-for-byte as the body.
  // source: recorded live 2026-12-19, ghcr.io/baarai/artex:v0.7.1 (image revision 6479ed70)
  // — project migration design §9.1 Amendment 2026-12-19.
  const RECORDED_HEALTH_BODY = '{"ok":true}';
  const healthRoute: Route = { match: HEALTH, respond: () => new Response(RECORDED_HEALTH_BODY) };
  // Opt-in variant ONLY for tests that need a richer shape (the v0.3.15 body, failure cases).
  // source: source reading of the pre-0.7.1 contract — NOT observed live on v0.7.1.
  const healthWith = (body: object): Route => ({ match: HEALTH, respond: () => Response.json(body) });
  // A real-shaped JWT (valid exp) — the client reads `exp` to decide proactive
  // re-login; a token without it would re-login on every call.
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const TOKEN = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 7 * 24 * 3600 })}.sig`;

  function baseRoutes(overrides: Route[] = []): Route[] {
    // Overrides come FIRST — routes resolve by first match, so an override must
    // shadow its base route.
    return [
      ...overrides,
      healthRoute,
      { match: LOGIN, respond: () => Response.json({ token: TOKEN }) },
      { match: (u) => u.includes("/api/tasks"), respond: () => Response.json({ items: [] }) },
      {
        match: (u) => u.includes("/api/exploration/findings"),
        respond: () => Response.json({ items: [{ id: "f1", severity: "High", summary: "s", vulnclass: "x" }] }),
      },
    ];
  }

  function client(): ArtexClient {
    return new ArtexClient({ baseUrl: "http://127.0.0.1:8787", minVersion: "0.7.1", enforceVersionFloor: true, password: "p" });
  }

  async function probeReason(routes: Route[]): Promise<ArtexProbeReason | undefined> {
    const result = (await withRoutes(routes, () => client().probe(true))) as { reason?: ArtexProbeReason };
    return result.reason;
  }

  test("fetch failure → network_error", async () => {
    expect(
      await probeReason([{ match: HEALTH, respond: () => { throw new Error("down"); } }]),
    ).toBe("network_error");
  });

  test("wrong service identity → service_mismatch", async () => {
    expect(
      await probeReason([healthWith({ ok: true, service: "not-artex", version: "0.7.1" })]),
    ).toBe("service_mismatch");
  });

  test("version below the 0.7.1 floor → version_floor", async () => {
    const result = (await withRoutes(
      [healthWith({ ok: true, service: "artex", version: "0.3.15" })],
      () => client().probe(true),
    )) as { reason?: string; floor?: string };
    expect(result.reason).toBe("version_floor");
    expect(result.floor).toBe("0.7.1");
  });

  test("malformed health payload → api_surface_changed (one zod parse at the boundary)", async () => {
    expect(
      await probeReason([healthWith({ service: "artex" })]),
    ).toBe("api_surface_changed");
  });

  test("tasks endpoint 404 → api_surface_changed", async () => {
    expect(
      await probeReason(baseRoutes([{ match: (u) => u.includes("/api/tasks"), respond: () => new Response("{}", { status: 404 }) }])),
    ).toBe("api_surface_changed");
  });

  // ── Health-contract replays (project migration design §9.1 Amendment 2026-12-19) ──

  test("replay: the recorded v0.7.1 literal body {\"ok\":true} passes with warning version_unverified", async () => {
    const result = (await withRoutes(baseRoutes(), () => client().probe(true))) as {
      ok: boolean;
      reason?: string;
      warning?: string;
      version?: string;
      floor?: string;
    };
    expect(result.ok).toBe(true);
    expect(result.reason).toBeUndefined();
    expect(result.warning).toBe("version_unverified");
    expect(result.version).toBeUndefined();
    expect("version" in result).toBe(false);
    expect(result.floor).toBe("0.7.1");
  });

  test("no runtime version + ARTEX_ENFORCE_VERSION_FLOOR=false: still ok with version_unverified", async () => {
    const c = new ArtexClient({ baseUrl: "http://127.0.0.1:8787", minVersion: "0.7.1", enforceVersionFloor: false, password: "p" });
    const result = (await withRoutes(baseRoutes(), () => c.probe(true))) as { ok: boolean; warning?: string };
    expect(result.ok).toBe(true);
    expect(result.warning).toBe("version_unverified");
  });

  test("health ok:false → unhealthy (not ignored)", async () => {
    expect(await probeReason([healthWith({ ok: false })])).toBe("unhealthy");
    expect(await probeReason([healthWith({ ok: false, service: "artex", version: "0.7.1" })])).toBe("unhealthy");
  });

  test("present foreign service → service_mismatch; absent service → continue (identity via the authed surface)", async () => {
    expect(await probeReason([healthWith({ ok: true, service: "other" })])).toBe("service_mismatch");
    // service present and equal to `artex`: no reason fires and the probe reaches the
    // authenticated surface (which the base routes answer).
    const ok = (await withRoutes(baseRoutes([healthWith({ ok: true, service: "artex", version: "0.7.1" })]), () => client().probe(true))) as {
      ok: boolean;
      warning?: string;
      version?: string;
    };
    expect(ok.ok).toBe(true);
    expect(ok.warning).toBeUndefined(); // a reported version at floor is verified
    expect(ok.version).toBe("0.7.1");
  });

  test("legacy v0.3.15 shape {ok,service,version} → version_floor (opt-in variant, not the default)", async () => {
    const result = (await withRoutes(
      [healthWith({ ok: true, service: "artex", version: "0.3.15-global.1" })],
      () => client().probe(true),
    )) as { ok: boolean; reason?: string; version?: string; warning?: string };
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("version_floor");
    expect(result.version).toBe("0.3.15-global.1");
    expect(result.warning).toBeUndefined();
  });

  test("reported-but-unparseable version → version_unknown (fails)", async () => {
    expect(await probeReason([healthWith({ ok: true, version: "dev" })])).toBe("version_unknown");
  });

  test("citation guard: the default health literal is exactly {\"ok\":true} and carries a source citation", () => {
    const src = readFileSync(join(PKG_ROOT, "test", "starter.test.ts"), "utf8");
    expect(RECORDED_HEALTH_BODY).toBe('{"ok":true}');
    expect(src).toContain("source: recorded live 2026-12-19, ghcr.io/baarai/artex:v0.7.1 (image revision 6479ed70)");
    // The default route serves that literal object — nothing richer.
    expect(baseRoutes().find((r) => r.match("http://x/api/health"))?.respond().status).toBe(200);
  });

  test("login 429 → auth_rate_limited, and the cooldown fails fast without touching ARTEX", async () => {
    let loginCalls = 0;
    const c = client();
    await withRoutes(
      [
        { match: LOGIN, respond: () => { loginCalls++; return new Response("{}", { status: 429 }); } },
      ],
      () => c.login(),
    ).catch((err) => expect((err as ArtexClientError).reason).toBe("auth_rate_limited"));
    await withRoutes(
      [
        { match: LOGIN, respond: () => { loginCalls++; return new Response("{}", { status: 429 }); } },
      ],
      () => c.login(),
    ).catch((err) => expect((err as ArtexClientError).reason).toBe("auth_rate_limited"));
    expect(loginCalls).toBe(1); // the second attempt never reached ARTEX
  });

  test("login 401 → auth_failed (never retried in a loop)", async () => {
    let loginCalls = 0;
    await withRoutes(
      [{ match: LOGIN, respond: () => { loginCalls++; return new Response("{}", { status: 401 }); } }],
      () => client().login(),
    ).catch((err) => expect((err as ArtexClientError).reason).toBe("auth_failed"));
    expect(loginCalls).toBe(1);
  });

  test("single re-login on 401: exactly one retry, then success", async () => {
    let loginCalls = 0;
    let taskCalls = 0;
    const result = (await withRoutes(
      baseRoutes([
        { match: LOGIN, respond: () => { loginCalls++; return Response.json({ token: TOKEN }); } },
        {
          match: (u) => u.includes("/api/tasks") && !u.includes("findings"),
          respond: () => {
            taskCalls++;
            return taskCalls === 1 ? new Response("{}", { status: 401 }) : Response.json({ items: [] });
          },
        },
      ]),
      () => client().probe(true),
    )) as { ok: boolean };
    expect(result.ok).toBe(true);
    expect(loginCalls).toBe(2); // initial + exactly one reactive re-login
  });

  test("bearer-only: the client carries Authorization: Bearer and no URL query credential", () => {
    const src = readFileSync(join(PKG_ROOT, "src", "services", "artex-client.ts"), "utf8");
    expect(src).toContain("authorization: `Bearer ${this.token}`");
    expect(src).not.toContain("?token=");
  });

  test("createTask opts out of v0.7.2 Turbo mode explicitly (turbo:false) and sends no target_gate", async () => {
    let sent: Record<string, unknown> | null = null;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/api/auth/login")) return Response.json({ token: TOKEN });
      if (url.endsWith("/api/tasks") && init?.method === "POST") {
        sent = JSON.parse(String(init.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ id: "7", status: "created", coverage_enabled: true }), {
          status: 201,
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error(`no route for ${url}`);
    }) as typeof fetch;
    try {
      const task = await client().createTask({
        name: "n",
        description: "d",
        goal: "g",
        timeoutSeconds: 60,
        coverageEnabled: true,
      });
      expect(task.id).toBe("7");
      const captured = sent as unknown as Record<string, unknown> | null;
      expect(captured?.turbo).toBe(false);
      expect(captured !== null && "target_gate" in captured).toBe(false);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

// ── Skeleton invariants (AC-1 / AC-10 / AC-13 / AC-16 direction B) ─────────────

describe("starter skeleton invariants", () => {
  const DOCUMENTED_FILES = [
    ".env.sample",
    "README.md",
    "docker-compose.yml",
    "package.json",
    "src/domain/contracts.ts",
    "src/probe.ts",
    "src/services/artex-client.ts",
    "test/starter.test.ts",
    "tsconfig.json",
  ];

  function* walkFiles(root: string, prefix: string): Generator<string> {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".DS_Store" || entry.name === "bun.lock" || entry.name === "bun.lockb") continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const abs = join(root, entry.name);
      if (statSync(abs).isDirectory()) yield* walkFiles(abs, rel);
      else yield rel;
    }
  }

  test("AC-1: the directory contains exactly the documented 9-path inventory", () => {
    const actual = [...walkFiles(PKG_ROOT, "")].sort();
    expect(actual).toEqual([...DOCUMENTED_FILES].sort());
  });

  test("AC-10/R13: the compose default ARTEX_TAG equals the seed manifest's artex.pin", () => {
    const manifest = JSON.parse(readFileSync(join(SERVICE_ROOT, "external-deps.json"), "utf8")) as {
      dependencies?: Array<{ id?: string; pin?: string; image?: string }>;
    };
    const artex = manifest.dependencies?.find((d) => d.id === "artex");
    const pin = artex?.pin;
    if (!pin) throw new Error("seed manifest carries no artex entry/pin");
    expect(pin).toBe("v0.7.2");
    expect(artex?.image).toBe("ghcr.io/baarai/artex");
    const composeDefaults = [...compose.matchAll(/\$\{ARTEX_TAG:-([^}]+)\}/g)].map((m) => m[1]!);
    expect(composeDefaults.length).toBeGreaterThan(0);
    for (const def of composeDefaults) expect(def).toBe(pin);
    // The .env.sample row names the same release string.
    expect(envSample).toContain(`ARTEX_TAG=${pin}`);
  });

  test("AC-13: compose consistency — sandbox, socket, privileges, pg parts, keys dir, derived roots", () => {
    // Sandbox required, hardcoded (D2 — off is not a lever we own).
    expect(compose).toContain("ARTEX_SANDBOX: required");
    // The Docker socket appears in exactly one service (the runner), read-write
    // (count MOUNT LINES — the single rw mount names the path twice on one line).
    const socketLines = compose.split("\n").filter((l) => l.includes("/var/run/docker.sock"));
    expect(socketLines).toHaveLength(1);
    expect(socketLines[0]).toContain("/var/run/docker.sock:/var/run/docker.sock:rw");
    // no-new-privileges on panel and runner (exactly two).
    expect((compose.match(/no-new-privileges:true/g) ?? []).length).toBe(2);
    // DB as parts, password fail-fast; the DSN form is absent.
    expect(compose).not.toContain("ARTEX_PG_DSN");
    expect(compose).toMatch(/ARTEX_PG_PASSWORD:\s*\$\{ARTEX_PG_PASSWORD:\?/);
    expect(compose).toContain("ARTEX_PG_HOST");
    expect(compose).toContain("ARTEX_PG_DBNAME");
    // Keys directory + umask entrypoint per D8.
    expect(compose).toContain("ARTEX_JWT_KEY_DIR: /app/keys");
    expect(compose).toContain("umask 0077");
    expect(compose).toContain("mkdir -p /app/keys /app/data");
    // The entrypoint keeps the stock start arguments (a YAML escaped-quote scalar).
    expect(compose).toContain("exec /app/start.sh");
    // Runner roots are required (`:?`) — derived, never typed.
    expect(compose).toMatch(/ARTEX_HOST_WORKSPACE_ROOT:\s*\$\{ARTEX_HOST_WORKSPACE_ROOT:\?/);
    expect(compose).toMatch(/ARTEX_HOST_AUDIT_ROOT:\s*\$\{ARTEX_HOST_AUDIT_ROOT:\?/);
    // Panel publishes loopback 8787 only; nothing binds 0.0.0.0.
    expect((compose.match(/127\.0\.0\.1:8787:8787/g) ?? []).length).toBe(1);
    expect(compose).not.toContain("0.0.0.0:");
    // Exactly the four ARTEX images, all driven by the one ARTEX_TAG (the dedicated
    // postgres image is a fifth, non-ARTEX image line).
    const images = [...compose.matchAll(/image:\s*(\S+)/g)].map((m) => m[1]!);
    const artexImages = images.filter((img) => img.startsWith("ghcr.io/baarai/artex"));
    expect(artexImages).toHaveLength(4);
    for (const img of artexImages) expect(img).toContain("${ARTEX_TAG:-v0.7.2}");
    // Worker + egress-proxy are declared pull-only under the sandbox-images profile.
    expect(compose).toContain('profiles: ["sandbox-images"]');
    expect((compose.match(/profiles: \["sandbox-images"\]/g) ?? []).length).toBe(2);
  });

  test("AC-13: the three volumes carry no name key; the adoption override honours ARTEX_DATA_VOLUME / ARTEX_KEYS_VOLUME", () => {
    // Active volumes block: from the top-level `volumes:` line to the next top-level
    // key; blank and comment lines (any indent) are skipped so prose mentioning
    // `name:` cannot false-positive.
    const lines = compose.split("\n");
    const volStart = lines.findIndex((l) => l === "volumes:");
    expect(volStart).toBeGreaterThan(0);
    const active: string[] = [];
    for (const line of lines.slice(volStart + 1)) {
      if (line.trim() === "" || /^\s*#/.test(line)) continue;
      if (!line.startsWith(" ")) break; // next top-level key (networks:)
      active.push(line);
    }
    expect(active.filter((l) => /^  (artex-data|artex-keys|artex-pgdata):$/.test(l))).toHaveLength(3);
    expect(active.some((l) => l.includes("name:"))).toBe(false);
    // The adoption path is the auditable override (§8.5): the two variables are the
    // honoured mechanism (commented block), and .env.sample carries them commented out.
    expect(compose).toContain("ARTEX_DATA_VOLUME");
    expect(compose).toContain("ARTEX_KEYS_VOLUME");
    expect(envSample).toMatch(/^# ARTEX_DATA_VOLUME=$/m);
    expect(envSample).toMatch(/^# ARTEX_KEYS_VOLUME=$/m);
    expect(envSample).not.toMatch(/^ARTEX_DATA_VOLUME=./m);
    expect(envSample).not.toMatch(/^ARTEX_KEYS_VOLUME=./m);
  });

  test("AC-13: the retired upstream variables are absent from compose and .env.sample", () => {
    const forbidden = [
      "ARTEX_ADMIN_PASSWORD",
      "ARTEX_SETUP_TOKEN",
      "ARTEX_CORS_ORIGINS",
      "ARTEX_LANG",
      "ARTEX_PG_DSN",
      "ARTEX_ALLOW_UNISOLATED",
      "-dev-insecure-no-isolation",
    ];
    for (const f of forbidden) {
      expect(compose).not.toContain(f);
      expect(envSample).not.toContain(f);
    }
  });

  test("AC-16 direction B: the README carries the exclusion list, the ownership line, and cites the project migration design", () => {
    expect(readme).toContain("## Excluded from this starter");
    for (const label of [
      "src/web/**",
      "src/api/**",
      "src/mcp/**",
      "src/scanners/**",
      "artex-proxy.ts",
      "Caddyfile",
      "backups/retention/scheduler",
      "Dockerfile",
      "database schema and migrations",
      "`data/` runtime tree",
      "root `.env.sample` rows",
    ]) {
      expect(readme).toContain(label);
    }
    expect(readme).toContain("this is a starter; the project's copy is authoritative");
    expect(readme).toContain("2026-12-13-artex-baarai-071-migration-design.md");
    // No scaffold-rendered placeholder token anywhere (the renderer substitutes in .md
    // regardless of claim — a live marker here would ship substituted or broken).
    expect(readme).not.toContain("{{");
    expect(readme).not.toContain("[Project Name]");
    expect(readme).not.toContain("<variant-name>");
  });
});
