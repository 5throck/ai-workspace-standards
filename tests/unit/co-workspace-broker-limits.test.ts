/**
 * Broker policy/budget caps and broker limits route tests (design 2026-12-19 co-workspace
 * environment variables §3 item 11, §10 stage 4).
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BROKER_POLICY_VERSION,
  MAX_CREATE_BODY_BYTES,
  MAX_ENV_TOTAL_CHARS,
  checkRoute,
  loadPolicyConfig,
  validateCreate,
  type PolicyConfig,
} from "../../services/co-workspace/src/docker-broker-policy";
import { loadBrokerConfig, startBroker, type BrokerConfig, type BrokerHandle } from "../../services/co-workspace/src/docker-broker";
import {
  BROKER_LIMITS_TTL_MS,
  BrokerLimitsClient,
  primeBrokerLimits,
} from "../../services/co-workspace/src/broker-limits";
import { HttpError } from "../../services/co-workspace/src/http";
import { startFakeDockerDaemon, type FakeDaemon } from "../helpers/fake-docker-daemon";
import { MAX_STORE_BUDGET_BYTES, computeStoreBudget } from "../../services/co-workspace/src/variable-delivery";

const posixOnly = process.platform === "win32";
const T = 15_000;
const FIXTURE = JSON.parse(readFileSync(join(import.meta.dir, "../fixtures/docker-cli/create-request.json"), "utf8"));
const NAME = new URLSearchParams(FIXTURE.query).get("name") as string;
const DATA = "/srv/co-data";
const CFG: PolicyConfig = { ...loadPolicyConfig({}), dataDirHost: DATA };
const SRC = join(import.meta.dir, "../../services/co-workspace/src");
const UA = FIXTURE.headers["user-agent"] as string;

function fixtureText(): string {
  return (FIXTURE.body as string).split("<DATA>").join(DATA);
}
function fixtureBody(): any {
  return JSON.parse(fixtureText());
}

function req(method: string, target: string, headers: Record<string, string> = {}, body = ""): string {
  const h: Record<string, string> = { Host: "api.moby.localhost", "User-Agent": UA, ...headers };
  if (body && h["Content-Length"] === undefined) h["Content-Length"] = String(Buffer.byteLength(body));
  return `${method} ${target} HTTP/1.1\r\n${Object.entries(h).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n${body}`;
}

async function exchange(port: number, raw: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve(buf.toString("latin1"));
    };
    Bun.connect({
      hostname: "127.0.0.1",
      port,
      allowHalfOpen: true,
      socket: {
        open(sock) {
          sock.write(raw);
        },
        data(_s, chunk) {
          buf = Buffer.concat([buf, chunk]);
        },
        end(sock) {
          sock.end();
        },
        close() {
          finish();
        },
        error(_s, err) {
          if (!done) reject(err);
        },
      },
    }).catch(reject);
    setTimeout(() => finish(), 3000);
  });
}

const statusOf = (resp: string) => Number(resp.slice(9, 12));
function headerBody(resp: string): { headers: string; body: string } {
  const i = resp.indexOf("\r\n\r\n");
  return { headers: resp.slice(0, i), body: resp.slice(i + 4) };
}

interface Env {
  root: string;
  data: string;
  fake: FakeDaemon;
  broker: BrokerHandle;
  cfg: BrokerConfig;
  logs: string[];
}

let cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const f of cleanups.reverse()) await f();
  cleanups = [];
});

function setup(opts: { cfg?: Partial<BrokerConfig> } = {}): Env {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "cows-limits-")));
  const data = `${root}/data`;
  mkdirSync(`${data}/storage/default/demo/project`, { recursive: true });
  mkdirSync(`${data}/storage/default/demo/hermes-home`, { recursive: true });
  const fake = startFakeDockerDaemon({ createId: "c".repeat(64) });
  const logs: string[] = [];
  const cfg: BrokerConfig = {
    ...loadBrokerConfig({ CO_WORKSPACE_DATA_DIR_HOST: data, CO_WORKSPACE_BROKER_SOCKET: fake.socketPath }),
    port: 0,
    hostname: "127.0.0.1",
    log: (l) => logs.push(l),
    ...opts.cfg,
  };
  const broker = startBroker(cfg);
  cleanups.push(async () => {
    await broker.stop();
    await fake.stop();
    rmSync(root, { recursive: true, force: true });
  });
  return { root, data, fake, broker, cfg, logs };
}

describe("broker policy caps and store-variable Env rules", () => {
  test("policy constants are the shared caps", () => {
    expect(MAX_CREATE_BODY_BYTES).toBe(128 * 1024);
    expect(MAX_ENV_TOTAL_CHARS).toBe(64 * 1024);
    expect(BROKER_POLICY_VERSION).toBe(2);
  });

  test("store env names accepted when shared name rules pass; canonical copy preserved", () => {
    const body = fixtureBody();
    body.Env.push("MY_APP_ENDPOINT=https://example.test", "MY_SETTING=value");
    const res = validateCreate(JSON.stringify(body), CFG, NAME);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.canonical.Env).toContain("MY_APP_ENDPOINT=https://example.test");
      expect(res.canonical.Env).toContain("MY_SETTING=value");
    }
  });

  test("store-provided DOCKER_HOST / DOCKER_* / proxy names are rejected explicitly", () => {
    for (const name of ["DOCKER_HOST", "DOCKER_CONFIG", "DOCKER_BUILDKIT", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY"]) {
      const body = fixtureBody();
      body.Env.push(`${name}=evil`);
      const res = validateCreate(JSON.stringify(body), CFG, NAME);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason).toContain(`Env ${name} not allowed`);
        expect(res.reason).toContain("reserved");
      }
    }
  });

  test("reserved namespaces and provider credentials stay refused/rejected", () => {
    const bad = ["CO_WORKSPACE_API_KEYS=x", "PATH=/evil", "HERMES_SHARED_AUTH_DIR=/x", "GOOGLE_CLIENT_SECRET=x", "GEMINI_API_KEY=x", "LD_PRELOAD=x"];
    for (const entry of bad) {
      const body = fixtureBody();
      body.Env.push(entry);
      const res = validateCreate(JSON.stringify(body), CFG, NAME);
      expect(res.ok, entry).toBe(false);
    }
    const twoProviders = fixtureBody();
    twoProviders.Env.push("ANTHROPIC_API_KEY=x");
    expect(validateCreate(JSON.stringify(twoProviders), CFG, NAME).ok).toBe(false);
    const token = fixtureBody();
    token.Env.push("ANTHROPIC_AUTH_TOKEN=x");
    expect(validateCreate(JSON.stringify(token), CFG, NAME).ok).toBe(true);
  });

  test("per-entry 16 KiB and total 64 KiB Env caps rejected; body >128 KiB rejected", () => {
    const bigEntry = fixtureBody();
    bigEntry.Env = ["HERMES_HOME=/work/hermes-home", "HERMES_ACCEPT_HOOKS=1", `BIG_VAR=${"x".repeat(17 * 1024)}`];
    const res1 = validateCreate(JSON.stringify(bigEntry), CFG, NAME);
    expect(res1.ok).toBe(false);
    if (!res1.ok) expect(res1.reason).toContain("Env entry too long");

    const overTotal = fixtureText() + " ".repeat(129 * 1024);
    const res2 = validateCreate(overTotal, CFG, NAME);
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.reason).toContain("body too large");
  });

  function envAtExactTotal(): { body: any; env: string[] } {
    const body = fixtureBody();
    const env: string[] = [
      "HERMES_HOME=/work/hermes-home",
      "HERMES_ACCEPT_HOOKS=1",
      `OPENAI_API_KEY=${"k".repeat(4096)}`,
    ];
    let total = env.reduce((n, s) => n + s.length, 0);
    let i = 0;
    while (total < MAX_ENV_TOTAL_CHARS) {
      const name = `EXTRA_${i++}`;
      const overhead = name.length + 1;
      const remaining = MAX_ENV_TOTAL_CHARS - total;
      const valueLen = Math.min(4096, remaining - overhead);
      const entry = `${name}=${"v".repeat(valueLen)}`;
      env.push(entry);
      total += entry.length;
    }
    expect(total).toBe(MAX_ENV_TOTAL_CHARS);
    body.Env = env;
    return { body, env };
  }

  test("Env budget boundary: exact 64 KiB with max provider pair passes; one more character refuses", () => {
    const { body } = envAtExactTotal();
    const ok = validateCreate(JSON.stringify(body), CFG, NAME);
    expect(ok.ok).toBe(true);
    const over = JSON.parse(JSON.stringify(body));
    const last = over.Env.length - 1;
    over.Env[last] = `${over.Env[last]}x`;
    const res = validateCreate(JSON.stringify(over), CFG, NAME);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain("Env too large");
  });

  test("max Cmd + max variable set (within store budget) passes real validateCreate", () => {
    const body = fixtureBody();
    body.Cmd = Array.from({ length: 8 }, () => "x".repeat(4096)); // 32 KiB Cmd cap
    const storeEntries: Array<{ name: string; value: string }> = [];
    const env = ["HERMES_HOME=/work/hermes-home", "HERMES_ACCEPT_HOOKS=1", "OPENAI_API_KEY=test-key"];
    for (let i = 0; i < 8; i++) {
      const name = `STORE_VAR_${i}`;
      const value = `value-${i}-`.padEnd(4000, "y");
      storeEntries.push({ name, value });
      env.push(`${name}=${value}`);
    }
    expect(computeStoreBudget(storeEntries)).toBeLessThanOrEqual(MAX_STORE_BUDGET_BYTES);
    body.Env = env;
    const res = validateCreate(JSON.stringify(body), CFG, NAME);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect((res.canonical.Env as string[]).length).toBe(env.length);
      expect((res.canonical.Cmd as string[]).length).toBe(8);
    }
  });
});

describe("checkRoute /coworkspace/limits", () => {
  test("GET allowed in any mode; other methods and query keys rejected", () => {
    for (const cfg of [CFG, { ...CFG, dataVolume: "vol" }]) {
      const ok = checkRoute("GET", "/coworkspace/limits", cfg, {});
      expect(ok.allowed && ok.op === "limits" && ok.mode === "buffered").toBe(true);
      expect(checkRoute("GET", "/coworkspace/limits?x=1", cfg, {}).allowed).toBe(false);
    }
    for (const method of ["POST", "HEAD", "DELETE"]) {
      expect(checkRoute(method, "/coworkspace/limits", CFG, {}).allowed).toBe(false);
    }
  });
});

describe("raw broker /coworkspace/limits route", () => {
  test.skipIf(posixOnly)("answers JSON caps itself (token checked), rejects methods/body, never proxies Docker", async () => {
    const e = setup({ cfg: { brokerToken: "s3cret" } });
    const port = e.broker.port;
    const get = (headers: Record<string, string> = {}, body = "") =>
      exchange(port, req("GET", "/coworkspace/limits", { "Content-Length": "0", ...headers }, body));
    // missing/wrong token
    expect(statusOf(await exchange(port, req("GET", "/coworkspace/limits")))).toBe(403);
    expect(statusOf(await get({ "X-Co-Workspace-Token": "wrong" }))).toBe(403);
    // correct token
    const ok = await get({ "X-Co-Workspace-Token": "s3cret" });
    expect(statusOf(ok)).toBe(200);
    const { headers, body } = headerBody(ok);
    expect(headers).toContain("Content-Type: application/json");
    expect(JSON.parse(body)).toEqual({
      ok: true,
      policyVersion: BROKER_POLICY_VERSION,
      maxCreateBodyBytes: MAX_CREATE_BODY_BYTES,
      maxEnvTotalChars: MAX_ENV_TOTAL_CHARS,
    });
    // other methods
    expect(
      statusOf(await exchange(port, req("POST", "/coworkspace/limits", { "X-Co-Workspace-Token": "s3cret", "Content-Length": "0" }))),
    ).toBe(403);
    // non-zero body rejected
    expect(statusOf(await get({ "X-Co-Workspace-Token": "s3cret", "Content-Length": "5" }, "hello"))).toBe(400);
    // never proxied to the daemon
    expect(e.fake.requests).toEqual([]);
  }, T);

  test.skipIf(posixOnly)("without brokerToken configured GET answers directly; query key rejected", async () => {
    const e = setup();
    const ok = await exchange(e.broker.port, req("GET", "/coworkspace/limits"));
    expect(statusOf(ok)).toBe(200);
    expect(JSON.parse(headerBody(ok).body).maxCreateBodyBytes).toBe(MAX_CREATE_BODY_BYTES);
    expect(statusOf(await exchange(e.broker.port, req("GET", "/coworkspace/limits?x=1")))).toBe(403);
    expect(e.fake.requests).toEqual([]);
  }, T);

  test.skipIf(posixOnly)("raw broker accepts a create with store variables and rejects DOCKER_HOST + >128KiB body", async () => {
    const e = setup();
    const body = JSON.parse((FIXTURE.body as string).split("<DATA>").join(e.data));
    body.Env.push("MY_SETTING=store-value");
    const created = await exchange(
      e.broker.port,
      req("POST", `/v1.56/containers/create?name=${NAME}`, { "Content-Type": "application/json" }, JSON.stringify(body)),
    );
    expect(statusOf(created)).toBe(201);
    const forwarded = e.fake.requests.find((r) => r.path.endsWith("/containers/create"))!;
    expect(forwarded).toBeDefined();
    expect(JSON.parse(forwarded.body).Env).toContain("MY_SETTING=store-value");
    expect(e.logs.join("\n")).not.toContain("store-value");

    const before = e.fake.requests.length;
    const bad = JSON.parse(JSON.stringify(body));
    bad.Env.push("DOCKER_HOST=tcp://evil:2375");
    const rejected = await exchange(
      e.broker.port,
      req("POST", `/v1.56/containers/create?name=${NAME}`, { "Content-Type": "application/json" }, JSON.stringify(bad)),
    );
    expect(statusOf(rejected)).toBe(403);
    expect(e.fake.requests.length).toBe(before);

    const tooBig = await exchange(
      e.broker.port,
      req("POST", `/v1.56/containers/create?name=${NAME}`, {
        "Content-Type": "application/json",
        "Content-Length": String(MAX_CREATE_BODY_BYTES + 1),
      }),
    );
    expect(statusOf(tooBig)).toBe(413);
    expect(e.fake.requests.length).toBe(before);
  }, T);

  test("static compose: dockerapi network is internal and carries only broker + gateway, never turn containers", () => {
    const compose = readFileSync(join(SRC, "../docker/docker-compose.isolation.yml"), "utf8");
    expect(compose).toContain("networks: [dockerapi]");
    expect(compose).toContain("networks: [default, dockerapi]");
    expect(compose).toContain("networks:\n  dockerapi:\n    internal: true");
    // The broker is not on the default network; turn containers run with the Docker default/bridge network only.
    const networkLines = compose.split("\n").filter((l) => /^\s+networks:/.test(l));
    expect(networkLines).toEqual(["    networks: [dockerapi]", "    networks: [default, dockerapi]"]);
    // Broker policy only accepts default/bridge NetworkMode for create bodies (turn containers
    // stay on the Docker default network and cannot reach the internal dockerapi network).
    const body = fixtureBody();
    body.HostConfig.NetworkMode = "dockerapi";
    expect(validateCreate(JSON.stringify(body), CFG, NAME).ok).toBe(false);
  });
});

describe("BrokerLimitsClient", () => {
  const MATCH = {
    ok: true,
    policyVersion: BROKER_POLICY_VERSION,
    maxCreateBodyBytes: MAX_CREATE_BODY_BYTES,
    maxEnvTotalChars: MAX_ENV_TOTAL_CHARS,
  };

  function client(
    responses: Array<{ status?: number; body?: unknown; throw?: boolean }>,
    clock: { now: number },
    headersSeen: Array<Record<string, string>> = [],
  ): { c: BrokerLimitsClient; calls: { n: number } } {
    const calls = { n: 0 };
    const c = new BrokerLimitsClient({
      now: () => clock.now,
      env: () => ({ DOCKER_HOST: "tcp://docker-broker:2375", CO_WORKSPACE_BROKER_TOKEN: "tok-1" }),
      fetchImpl: async (_url, init) => {
        calls.n += 1;
        if (init?.headers) headersSeen.push(init.headers as Record<string, string>);
        const r = responses[Math.min(calls.n - 1, responses.length - 1)]!;
        if (r.throw) throw new Error("network down");
        return new Response(JSON.stringify(r.body ?? MATCH), {
          status: r.status ?? 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    return { c, calls };
  }

  test("fresh cache skips fetch for 60s; older cache refetches; sends broker token", async () => {
    const clock = { now: 1_000_000 };
    const headersSeen: Array<Record<string, string>> = [];
    const { c, calls } = client([{ body: MATCH }, { body: MATCH }], clock, headersSeen);
    const first = await c.requireFreshMatching();
    expect(first.policyVersion).toBe(BROKER_POLICY_VERSION);
    expect(calls.n).toBe(1);
    expect(headersSeen[0]!["x-co-workspace-token"]).toBe("tok-1");
    clock.now += BROKER_LIMITS_TTL_MS;
    await c.requireFreshMatching();
    expect(calls.n).toBe(1); // exactly 60s old is still fresh ("older than 60 seconds")
    clock.now += 1;
    await c.requireFreshMatching();
    expect(calls.n).toBe(2);
  });

  test("stale cache + no answer refuses 503 broker_policy_mismatch (stale cached answer never authorizes)", async () => {
    const clock = { now: 1_000_000 };
    const { c, calls } = client([{ body: MATCH }, { throw: true }], clock);
    await c.requireFreshMatching();
    expect(c.hasFreshCache()).toBe(true);
    clock.now += BROKER_LIMITS_TTL_MS + 1;
    expect(c.hasFreshCache()).toBe(false);
    try {
      await c.requireFreshMatching();
      throw new Error("expected refusal");
    } catch (err) {
      expect(err).toBeInstanceOf(HttpError);
      expect((err as HttpError).status).toBe(503);
      expect((err as HttpError).code).toBe("broker_policy_mismatch");
    }
    expect(calls.n).toBe(2);
  });

  test("mismatched policy version or caps refuses 503 (fresh or refetched)", async () => {
    const clock = { now: 1_000_000 };
    const mismatches = [
      { ...MATCH, policyVersion: BROKER_POLICY_VERSION + 1 },
      { ...MATCH, maxCreateBodyBytes: MAX_CREATE_BODY_BYTES - 1 },
      { ...MATCH, maxEnvTotalChars: MAX_ENV_TOTAL_CHARS + 1 },
    ];
    for (const body of mismatches) {
      const { c } = client([{ body }], clock);
      try {
        await c.requireFreshMatching();
        throw new Error("expected mismatch");
      } catch (err) {
        expect(err).toBeInstanceOf(HttpError);
        expect((err as HttpError).status).toBe(503);
        expect((err as HttpError).code).toBe("broker_policy_mismatch");
      }
    }
    // stale matching cache then mismatch on refresh -> refused
    const clock2 = { now: 1_000_000 };
    const { c: c2 } = client([{ body: MATCH }, { body: { ...MATCH, policyVersion: 1 } }], clock2);
    await c2.requireFreshMatching();
    clock2.now += BROKER_LIMITS_TTL_MS + 1;
    try {
      await c2.requireFreshMatching();
      throw new Error("expected mismatch");
    } catch (err) {
      expect((err as HttpError).code).toBe("broker_policy_mismatch");
    }
  });

  test("fresh cached mismatch refetches once; matching answer recovers, persistent mismatch still refuses 503", async () => {
    const clock = { now: 1_000_000 };
    const mismatch = { ...MATCH, policyVersion: BROKER_POLICY_VERSION + 1 };

    // Boot read caches a mismatched answer; the next requireFreshMatching sees a fresh
    // cache, refetches once, and accepts the matching answer.
    const recovered = client([{ body: mismatch }, { body: MATCH }], clock);
    await recovered.c.refresh();
    expect(recovered.calls.n).toBe(1);
    const limits = await recovered.c.requireFreshMatching();
    expect(limits.policyVersion).toBe(BROKER_POLICY_VERSION);
    expect(recovered.calls.n).toBe(2);

    // Fresh cached mismatch + refetch still mismatched -> refused after exactly one refetch.
    const persistent = client([{ body: mismatch }, { body: { ...MATCH, maxCreateBodyBytes: MAX_CREATE_BODY_BYTES - 1 } }], clock);
    await persistent.c.refresh();
    try {
      await persistent.c.requireFreshMatching();
      throw new Error("expected mismatch");
    } catch (err) {
      expect(err).toBeInstanceOf(HttpError);
      expect((err as HttpError).status).toBe(503);
      expect((err as HttpError).code).toBe("broker_policy_mismatch");
    }
    expect(persistent.calls.n).toBe(2);

    // Fresh cached mismatch + refetch failure -> 503, never trusts the old cached answer.
    const unreachable = client([{ body: mismatch }, { throw: true }], clock);
    await unreachable.c.refresh();
    try {
      await unreachable.c.requireFreshMatching();
      throw new Error("expected refusal");
    } catch (err) {
      expect(err).toBeInstanceOf(HttpError);
      expect((err as HttpError).status).toBe(503);
      expect((err as HttpError).code).toBe("broker_policy_mismatch");
    }
    expect(unreachable.calls.n).toBe(2);
  });

  test("malformed answer / non-200 status counts as no answer; missing DOCKER_HOST fails closed", async () => {
    const clock = { now: 1_000_000 };
    const { c } = client([{ status: 200, body: { ok: false } }], clock);
    try {
      await c.requireFreshMatching();
      throw new Error("expected refusal");
    } catch (err) {
      expect((err as HttpError).status).toBe(503);
      expect((err as HttpError).code).toBe("broker_policy_mismatch");
    }
    const noHost = new BrokerLimitsClient({
      env: () => ({}),
      fetchImpl: async () => new Response("{}"),
      now: () => clock.now,
    });
    try {
      await noHost.requireFreshMatching();
      throw new Error("expected refusal");
    } catch (err) {
      expect((err as HttpError).status).toBe(503);
      expect((err as HttpError).code).toBe("broker_policy_mismatch");
    }
  });

  test("primeBrokerLimits refreshes only in docker + inject mode and logs failures without throwing", async () => {
    const clock = { now: 1_000_000 };
    const { c, calls } = client([{ body: MATCH }], clock);
    await primeBrokerLimits({ cfg: { isolation: "process", variablesMode: "inject" }, brokerLimits: c });
    expect(calls.n).toBe(0);
    await primeBrokerLimits({ cfg: { isolation: "docker", variablesMode: "store" }, brokerLimits: c });
    expect(calls.n).toBe(0);
    await primeBrokerLimits({ cfg: { isolation: "docker", variablesMode: "inject" }, brokerLimits: c });
    expect(calls.n).toBe(1);
    expect(c.hasFreshCache()).toBe(true);

    const fail = client([{ throw: true }], clock);
    const logs: string[] = [];
    await primeBrokerLimits({
      cfg: { isolation: "docker", variablesMode: "inject" },
      brokerLimits: fail.c,
      log: (l) => logs.push(l),
    });
    expect(logs.join("\n")).toContain("broker limits boot read failed");
  });
});
