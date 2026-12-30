/**
 * Browser reconnect (docs/designs/2026-12-28-co-workspace-browser-reconnect-design.md) —
 * real Chromium A4 outage/recovery over the in-process gateway with a deterministic
 * local runtime and a CONTROLLABLE loopback proxy (a real transport cut; browser offline
 * emulation alone can leave an open stream untouched).
 *
 * Covers: A4 in flight (10s offline, completion once in the same bubble), completed
 * offline (deltas + result-only), deadline/explicit recovery (composer empty restore,
 * edits preserved, attachment reselect, no automatic resend), Stop racing an in-flight
 * recovery, team switch during a pending read, membership revocation during the outage,
 * header loss (no recovery request), storage bound + kept longer partial, and the 375 /
 * English + Korean status announcements. Skips (does not fail) without Chromium.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { request as httpRequest } from "node:http";
import net from "node:net";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { rmWithRetry } from "../helpers/rm-with-retry";
import { createServer, createState } from "../../services/co-workspace/src/server";
import type { GatewayState } from "../../services/co-workspace/src/state";

let chromium: (typeof import("playwright"))["chromium"] | null = null;
let browserLaunchOpts: Record<string, unknown> | null = null;
try {
  chromium = ((await import("playwright")) as typeof import("playwright")).chromium;
  const candidates: Array<Record<string, unknown>> = [{}, { channel: "chrome" }];
  if (process.env.CHROME_PATH) candidates.unshift({ executablePath: process.env.CHROME_PATH });
  for (const executablePath of [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ]) {
    if (existsSync(executablePath)) candidates.push({ executablePath });
  }
  for (const opts of candidates) {
    try {
      const probe = await chromium.launch(opts);
      await probe.close();
      browserLaunchOpts = opts;
      break;
    } catch {
      /* next */
    }
  }
  if (!browserLaunchOpts) chromium = null;
} catch {
  chromium = null;
}

const ROOTS: string[] = [];
const CREATED: Array<{ state: GatewayState; server: ReturnType<typeof createServer> }> = [];
let seq = 0;

function fakeHermes(startsLog: string, releaseGate: string): string {
  return `#!/usr/bin/env bun
import { appendFileSync, existsSync } from "node:fs";
const input = await Bun.stdin.text();
const tag = /TAG=([A-Za-z0-9_-]+)/.exec(input)?.[1] ?? "t";
appendFileSync(${JSON.stringify(startsLog)}, tag + "\\n");
const releaseGate = ${JSON.stringify(releaseGate)};
const sleepMs = Number(/SLEEP=(\\d+)/.exec(input)?.[1] ?? 0);
const resultOnly = input.includes("RESULT_ONLY");
const diverge = input.includes("DIVERGE");
const longLen = Number(/LONG=(\\d+)/.exec(input)?.[1] ?? 0);
const noSession = input.includes("NO_SESSION");
const sys = noSession
  ? { type: "system", subtype: "init", model: "fake", timestamp: 1 }
  : { type: "system", subtype: "init", model: "fake", session_id: "sess-b-" + tag, timestamp: 1 };
console.log(JSON.stringify(sys));
if (resultOnly) {
  if (sleepMs > 0) await Bun.sleep(sleepMs);
  console.log(JSON.stringify({ type: "result", session_id: sys.session_id ?? null, exit_code: 0, text: "Result only answer.", tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 4 }));
} else if (diverge) {
  console.log(JSON.stringify({ type: "text", text: "Partial answer one.", timestamp: 2 }));
  // Observable barrier: stay active after streaming the partial until the test releases
  // the gate, so the proxy drop always lands while this run is still running.
  const gateDeadline = Date.now() + 15000;
  while (!existsSync(releaseGate)) {
    if (Date.now() >= gateDeadline) {
      console.error("fake-hermes: DIVERGE release gate did not open within 15000ms: " + releaseGate);
      process.exit(1);
    }
    await Bun.sleep(10);
  }
  console.log(JSON.stringify({ type: "result", session_id: sys.session_id ?? null, exit_code: 0, text: "A different saved answer.", tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 4 }));
} else if (longLen > 0) {
  const long = "A".repeat(longLen);
  console.log(JSON.stringify({ type: "text", text: long, timestamp: 2 }));
  if (sleepMs > 0) await Bun.sleep(sleepMs);
  console.log(JSON.stringify({ type: "result", session_id: sys.session_id ?? null, exit_code: 0, text: long, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 4 }));
} else {
  console.log(JSON.stringify({ type: "text", text: "Partial answer one.", timestamp: 2 }));
  if (sleepMs > 0) await Bun.sleep(sleepMs);
  console.log(JSON.stringify({ type: "text", text: " Final answer two.", timestamp: 3 }));
  console.log(JSON.stringify({ type: "result", session_id: sys.session_id ?? null, exit_code: 0, text: "Partial answer one. Final answer two.", tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 4 }));
}
`;
}

interface RawRes { status: number; headers: Record<string, string | string[] | undefined>; body: string }
function rawReq(port: number, method: string, path: string, opts: { cookie?: string; headers?: Record<string, string>; body?: unknown } = {}): Promise<RawRes> {
  return new Promise((resolve, reject) => {
    const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const headers: Record<string, string> = {
      "x-requested-with": "co-workspace",
      ...(payload !== undefined ? { "content-type": "application/json", "content-length": String(Buffer.byteLength(payload)) } : {}),
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
      ...(opts.headers ?? {}),
    };
    const req = httpRequest({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

interface Env {
  root: string;
  state: GatewayState;
  server: ReturnType<typeof createServer>;
  port: number;
  startsLog: string;
  releaseGate: string;
  ownerCookie: string;
  memberCookie: string;
  ownerId: string;
  memberId: string;
  extraCookie: string;
  extraId: string;
}

async function startEnv(opts: { timing?: { graceMs?: number; guardMs?: number }; flagOff?: boolean; locale?: string } = {}): Promise<Env> {
  const n = ++seq;
  const root = mkdtempSync(join(tmpdir(), `gw-rcb-${n}-`));
  ROOTS.push(root);
  const dataDir = join(root, "data");
  const ws = join(root, "ws");
  const seed = join(root, "seed");
  const bin = join(root, "bin");
  mkdirSync(ws, { recursive: true });
  mkdirSync(seed, { recursive: true });
  mkdirSync(bin, { recursive: true });
  const startsLog = join(root, "starts.log");
  const releaseGate = join(root, "release.gate");
  const fake = join(bin, "fake-hermes.ts");
  writeFileSync(fake, fakeHermes(startsLog, releaseGate));
  chmodSync(fake, 0o755);
  const state = createState(
    loadConfig({
      CO_WORKSPACE_HOST: "127.0.0.1",
      CO_WORKSPACE_PORT: "0",
      CO_WORKSPACE_DATA_DIR: dataDir,
      CO_WORKSPACE_WORKSPACE_DIR: ws,
      CO_WORKSPACE_VARIANTS: "co-architect",
      CO_WORKSPACE_LOGIN_REQUIRED: "true",
      CO_WORKSPACE_CSRF_REQUIRED: "true",
      CO_WORKSPACE_WEB_UI: "modular",
      CO_WORKSPACE_TENANT_MAX_TURNS: "100",
      CO_WORKSPACE_TENANT_MAX_TOKENS: "100000",
      CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "200000",
      HERMES_BIN: fake,
      HERMES_BIN_PREFIX: "bun",
      CO_WORKSPACE_HERMES_SEED_HOME: seed,
      ...(opts.flagOff ? {} : { CO_WORKSPACE_BROWSER_RECONNECT: "true" }),
    }),
  );
  if (opts.timing) state.recoveryTiming = opts.timing;
  const server = createServer(state);
  CREATED.push({ state, server });
  const port = server.port;
  const owner = state.users.createUser({ email: `owner${n}@rcb.test`, name: "RCB Owner", password: "rcb-password-1", role: "user" })!;
  const member = state.users.createUser({ email: `member${n}@rcb.test`, name: "RCB Member", password: "rcb-password-2", role: "user" })!;
  const extra = state.users.createUser({ email: `extra${n}@rcb.test`, name: "RCB Extra", password: "rcb-password-3", role: "user" })!;
  state.users.createGroup({ groupId: `rcb-group-${n}`, name: "RCB Group" });
  state.users.addMembers(`rcb-group-${n}`, [member.principal]);
  const seedTeam = (tenantId: string, principal: string, extraFields: Record<string, unknown> = {}) => {
    // Shared teams map the group principal to the production `storage/shared` segment
    // (registry-db createTenant); a raw `group:<id>` directory is invalid on Windows.
    const storagePrincipal = principal.startsWith("group:") ? "shared" : principal;
    const folder = join(dataDir, "storage", storagePrincipal, tenantId);
    mkdirSync(join(folder, "project"), { recursive: true });
    mkdirSync(join(folder, "hermes-home"), { recursive: true });
    state.registry.upsert({
      tenantId,
      variant: "co-architect",
      status: "ready",
      createdAt: new Date().toISOString(),
      projectDir: join(folder, "project"),
      hermesHome: join(folder, "hermes-home"),
      sessions: 0,
      inputTokens: 0,
      outputTokens: 0,
      ownerPrincipal: principal,
      name: tenantId,
      ...extraFields,
    });
  };
  seedTeam(`rcb-main-${n}`, owner.principal);
  seedTeam(`rcb-second-${n}`, owner.principal);
  seedTeam(`rcb-shared-${n}`, `group:rcb-group-${n}`, { teamKind: "shared", ownerGroup: `rcb-group-${n}` });
  const login = async (loginId: string, password: string): Promise<string> => {
    const res = await rawReq(port, "POST", "/auth/login", { body: { loginId, password } });
    expect(res.status).toBe(200);
    return String((res.headers["set-cookie"] as string[] | string | undefined)?.[0] ?? res.headers["set-cookie"] ?? "").split(";")[0] ?? "";
  };
  const ownerId = `owner${n}`;
  const memberId = `member${n}`;
  const extraId = `extra${n}`;
  return {
    root, state, server, port, startsLog, releaseGate, ownerId, memberId, extraId,
    ownerCookie: await login(ownerId, "rcb-password-1"),
    memberCookie: await login(memberId, "rcb-password-2"),
    extraCookie: await login(extraId, "rcb-password-3"),
  };
}

/** Controllable loopback proxy: forwards to the gateway; `dropAndBlock` destroys every
 * socket and refuses new connections (a real transport interruption), `resume` lets new
 * connections through again. */
async function makeProxy(gatewayPort: number) {
  const sockets = new Set<net.Socket>();
  let blocked = false;
  const dropAll = () => {
    for (const s of sockets) {
      try { s.destroy(); } catch { /* closed */ }
    }
    sockets.clear();
  };
  const server = net.createServer((client) => {
    if (blocked) {
      client.destroy();
      return;
    }
    const upstream = net.connect(gatewayPort, "127.0.0.1");
    sockets.add(client);
    sockets.add(upstream);
    client.pipe(upstream);
    upstream.pipe(client);
    const cleanup = () => {
      sockets.delete(client);
      sockets.delete(upstream);
      try { client.destroy(); } catch { /* closed */ }
      try { upstream.destroy(); } catch { /* closed */ }
    };
    client.on("error", cleanup);
    upstream.on("error", cleanup);
    client.on("close", cleanup);
    upstream.on("close", cleanup);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as net.AddressInfo).port;
  return {
    port,
    base: `http://127.0.0.1:${port}`,
    dropAndBlock: () => { blocked = true; dropAll(); },
    resume: () => { blocked = false; },
    close: async () => { dropAll(); await new Promise<void>((resolve) => server.close(() => resolve())); },
  };
}

async function newBrowser(): Promise<import("playwright").Browser> {
  return chromium!.launch(browserLaunchOpts!);
}

async function newPage(browser: import("playwright").Browser, env: Env, base: string, opts: { cookie?: string; viewport?: { width: number; height: number }; locale?: string } = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport ?? { width: 1280, height: 800 }, locale: opts.locale === "ko" ? "ko-KR" : "en-US" });
  const cookie = (opts.cookie ?? env.ownerCookie).slice("gw_session=".length);
  await ctx.addCookies([{ name: "gw_session", value: cookie, domain: "127.0.0.1", path: "/" }]);
  if (opts.locale === "ko") {
    await ctx.addInitScript(() => { try { localStorage.setItem("gw-locale", "ko"); } catch { /* ignore */ } });
  }
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".ws-account-settings", { timeout: 15_000 });
  await page.waitForSelector(".ws-list li button.ws-row", { timeout: 15_000 });
  return { ctx, page, errors };
}

async function selectTeam(page: import("playwright").Page, name: string) {
  await page.locator(".ws-list li").filter({ hasText: name }).locator("button.ws-row").first().click();
  await page.waitForFunction((n) => (document.querySelector(".ws-header .pname")?.textContent ?? "").includes(n as string), name, { timeout: 15_000 });
  await page.waitForFunction(() => {
    const ta = document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null;
    return Boolean(ta && !ta.disabled);
  }, undefined, { timeout: 15_000 });
}

async function submit(page: import("playwright").Page, text: string, mode: "enter" | "click" = "enter") {
  await page.locator(".ws-composer textarea").fill(text);
  if (mode === "enter") await page.keyboard.press("Enter");
  else await page.locator("button.ws-send").click();
}

function lastAssistant(page: import("playwright").Page) {
  return page.locator(".ws-msg.assistant").last();
}

function runtimeStarts(env: Env): string[] {
  return existsSync(env.startsLog) ? readFileSync(env.startsLog, "utf8").split("\n").filter(Boolean) : [];
}

async function waitForPersistedRun(env: Env, tenantId: string, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const run = [...env.state.runs.values()].find((r) => r.tenantId === tenantId && Boolean(r.turnId) && r.recovery?.eligible);
    if (run && run.state === "completed" && run.recovery?.persistedTurnId === run.turnId) return run;
    await Bun.sleep(20);
  }
  throw new Error(`run for ${tenantId} did not complete and persist within ${timeoutMs}ms`);
}

async function historyCount(env: Env, tenantId: string, cookie = env.ownerCookie): Promise<number> {
  const res = await rawReq(env.port, "GET", `/tenants/${tenantId}/history`, { cookie });
  return res.status === 200 ? ((JSON.parse(res.body) as { turns?: unknown[] }).turns?.length ?? 0) : -1;
}

const maybe = test.skipIf(!chromium);

afterAll(() => {
  for (const entry of CREATED) {
    try { entry.server.stop(true); } catch { /* already stopped */ }
    for (const store of [entry.state.variables, entry.state.registry, entry.state.turns, entry.state.users, entry.state.audit]) {
      try { (store as { close?: () => void }).close?.(); } catch { /* best effort */ }
    }
  }
  for (const dir of ROOTS) rmWithRetry(dir);
});

describe("browser reconnect — real Chromium A4 outage/recovery (skips without a browser)", () => {
  maybe(
    "A4 in flight: 10s transport outage after first text reconnects and shows the completion once in the same bubble (one POST, one runtime start, one history row)",
    async () => {
      const env = await startEnv();
      const proxy = await makeProxy(env.port);
      const browser = await newBrowser();
      try {
        const { page, errors } = await newPage(browser, env, proxy.base);
        const main = `rcb-main-${seq}`;
        await selectTeam(page, main);
        let chatPosts = 0;
        let recoveryReads = 0;
        page.on("request", (r) => {
          if (r.method() === "POST" && r.url().endsWith(`/tenants/${main}/chat`)) chatPosts++;
          if (r.method() === "GET" && r.url().includes("/recovery")) recoveryReads++;
        });
        await submit(page, "TAG=inflight SLEEP=12000");
        await page.waitForFunction(() => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").includes("Partial answer one."), undefined, { timeout: 10_000 });
        // Turn still shows running with the exact-run Stop available.
        expect(await page.locator("button.ws-stop:not(.ws-hidden)").count()).toBe(1);
        expect(await page.locator("button.ws-stop").isDisabled()).toBe(false);
        const bubbleCountBefore = await page.locator(".ws-msg.assistant").count();
        // Transport interruption for ten seconds while the runtime is still running.
        const t0 = Date.now();
        proxy.dropAndBlock();
        await page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 8_000 });
        const during = await page.evaluate(() => ({
          label: ([...document.querySelectorAll(".ws-msg.assistant .state")].pop()?.textContent ?? "").trim(),
          stopVisible: document.querySelectorAll("button.ws-stop:not(.ws-hidden)").length === 1,
          stopEnabled: !(document.querySelector("button.ws-stop") as HTMLButtonElement).disabled,
          body: (document.querySelector(".ws-msg.assistant .body") as HTMLElement | null)?.textContent ?? "",
          statusRegion: [...document.querySelectorAll('[role="status"]')].map((n) => n.textContent ?? "").join(" | "),
          hasCopy: Boolean(document.querySelector(".ws-msg.assistant .ws-copy-answer")),
        }));
        expect(during.label).toContain("Reconnecting");
        expect(during.stopVisible).toBe(true);
        expect(during.stopEnabled).toBe(true);
        expect(during.body).toContain("Partial answer one.");
        expect(during.hasCopy).toBe(false);
        expect(during.statusRegion).toContain("Reconnecting");
        // Stay offline for ten seconds, then reconnect while the runtime is still active.
        await Bun.sleep(Math.max(0, 10_000 - (Date.now() - t0)));
        expect(Date.now() - t0).toBeGreaterThanOrEqual(9_900);
        proxy.resume();
        await page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && b.dataset.turnState === "complete" && (b.querySelector(".body")?.textContent ?? "").includes("Final answer two."));
        }, undefined, { timeout: 15_000 });
        const after = await page.evaluate(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          const text = (b?.querySelector(".body") as HTMLElement | null)?.textContent ?? "";
          return {
            text,
            finalCount: text.split("Final answer two.").length - 1,
            hasCopy: Boolean(b?.querySelector(".ws-copy-answer")),
            statusRegion: [...document.querySelectorAll('[role="status"]')].map((n) => n.textContent ?? "").join(" | "),
            composerEnabled: !(document.querySelector(".ws-composer textarea") as HTMLTextAreaElement).disabled,
            stopHidden: document.querySelectorAll("button.ws-stop:not(.ws-hidden)").length === 0,
          };
        });
        expect(after.text).toBe("Partial answer one. Final answer two.");
        expect(after.finalCount).toBe(1);
        expect(after.hasCopy).toBe(true);
        expect(after.statusRegion).toContain("Recovered");
        expect(after.composerEnabled).toBe(true);
        expect(after.stopHidden).toBe(true);
        expect(await page.locator(".ws-msg.assistant").count()).toBe(bubbleCountBefore); // same bubble, no extra turn
        expect(chatPosts).toBe(1);
        expect(runtimeStarts(env).filter((t) => t === "inflight").length).toBe(1);
        expect(await historyCount(env, main)).toBe(1);
        expect(recoveryReads).toBeGreaterThanOrEqual(1);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
        await proxy.close();
        env.server.stop(true);
      }
    },
    60_000,
  );

  maybe(
    "A4 completed offline: runtime finishes during the outage (deltas) and a result-only answer is recovered once after connectivity returns",
    async () => {
      const env = await startEnv({ timing: { graceMs: 5000, guardMs: 200 } });
      const proxy = await makeProxy(env.port);
      const browser = await newBrowser();
      try {
        const { page, errors } = await newPage(browser, env, proxy.base);
        const main = `rcb-main-${seq}`;
        await selectTeam(page, main);
        // Deltas followed by completion while offline.
        await submit(page, "TAG=deltas SLEEP=500");
        await page.waitForFunction(() => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").includes("Partial answer one."), undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 5_000 });
        await Bun.sleep(900); // runtime completed during the outage
        proxy.resume();
        await page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && b.dataset.turnState === "complete" && (b.querySelector(".body")?.textContent ?? "").includes("Final answer two."));
        }, undefined, { timeout: 10_000 });
        expect(await lastAssistant(page).locator(".body").textContent()).toBe("Partial answer one. Final answer two.");
        // Result-only answer (nothing streamed before the outage).
        await submit(page, "TAG=resultonly RESULT_ONLY SLEEP=300");
        await page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && b.classList.contains("pending") && document.querySelectorAll("button.ws-stop:not(.ws-hidden)").length === 1);
        }, undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 5_000 });
        await Bun.sleep(500);
        proxy.resume();
        await page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && b.dataset.turnState === "complete" && (b.querySelector(".body")?.textContent ?? "").includes("Result only answer."));
        }, undefined, { timeout: 10_000 });
        expect(await lastAssistant(page).locator(".body").textContent()).toBe("Result only answer.");
        expect(await lastAssistant(page).locator(".ws-copy-answer").count()).toBe(1);
        expect(await historyCount(env, main)).toBe(2);
        expect(runtimeStarts(env).length).toBe(2);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
        await proxy.close();
        env.server.stop(true);
      }
    },
    60_000,
  );

  maybe(
    "non-prefix divergence: the saved answer conflicts with the visible partial, so the partial snapshot is kept and explicit recovery is shown (no Copy, no resend, prompt restored)",
    async () => {
      const env = await startEnv({ timing: { graceMs: 3000, guardMs: 200 } });
      const proxy = await makeProxy(env.port);
      const browser = await newBrowser();
      try {
        const { page, errors } = await newPage(browser, env, proxy.base);
        const main = `rcb-main-${seq}`;
        await selectTeam(page, main);
        let chatPosts = 0;
        let recoveryGets = 0;
        page.on("request", (r) => {
          if (r.method() === "POST" && r.url().endsWith(`/tenants/${main}/chat`)) chatPosts++;
          if (r.method() === "GET" && r.url().includes(`/tenants/${main}/runs/`) && r.url().endsWith("/recovery")) recoveryGets++;
        });
        const prompt = "TAG=diverge DIVERGE";
        await submit(page, prompt);
        await page.waitForFunction(() => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").includes("Partial answer one."), undefined, { timeout: 10_000 });
        // The fixture parks on its release gate after the partial, so the runtime is
        // observably still active when the transport is cut.
        expect([...env.state.runs.values()].some((r) => r.tenantId === main && r.state === "running")).toBe(true);
        proxy.dropAndBlock();
        await page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 5_000 });
        writeFileSync(env.releaseGate, "release\n");
        const settledRun = await waitForPersistedRun(env, main);
        expect(env.state.turns.findByTurnId(main, settledRun.turnId!)?.finalText).toBe("A different saved answer.");
        proxy.resume();
        await page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && (b.dataset.turnState === "disconnected" || b.dataset.turnState === "error"));
        }, undefined, { timeout: 10_000 });
        expect(recoveryGets).toBeGreaterThanOrEqual(1);
        expect(await lastAssistant(page).locator(".body").textContent()).toBe("Partial answer one."); // snapshot of visible partial, never the conflicting saved answer
        expect((await lastAssistant(page).locator(".state").textContent()) ?? "").toContain("outcome unknown");
        expect(await lastAssistant(page).locator(".ws-copy-answer").count()).toBe(0);
        expect(await page.locator(".ws-composer textarea").inputValue()).toBe(prompt);
        expect(chatPosts).toBe(1);
        expect(runtimeStarts(env).filter((t) => t === "diverge")).toHaveLength(1);
        expect(errors).toEqual([]);
      } finally {
        // Release a parked fake runtime if the test failed before its barrier point.
        writeFileSync(env.releaseGate, "release\n");
        await browser.close();
        await proxy.close();
        env.server.stop(true);
      }
    },
    60_000,
  );

  maybe(
    "hung recovery status request: the independent recovery deadline aborts the unsettled fetch, ends busy state through explicit recovery, and a late response stays stale",
    async () => {
      const env = await startEnv({ timing: { graceMs: 3000, guardMs: 200 } });
      const proxy = await makeProxy(env.port);
      const browser = await newBrowser();
      try {
        const { page, errors } = await newPage(browser, env, proxy.base);
        const main = `rcb-main-${seq}`;
        await selectTeam(page, main);
        // Manual DOM waits (the page clock is faked below, so in-page polling timers freeze).
        const waitDom = async (fn: () => boolean, timeout = 10_000) => {
          const until = Date.now() + timeout;
          while (Date.now() < until) {
            if (await page.evaluate(fn)) return true;
            await Bun.sleep(25);
          }
          throw new Error("DOM condition timed out");
        };
        let chatPosts = 0;
        let recoveryRequests = 0;
        let stalledRunId = "";
        let releaseRoute!: () => void;
        const routeGate = new Promise<void>((r) => (releaseRoute = r));
        page.on("request", (r) => {
          if (r.method() === "POST" && r.url().endsWith(`/tenants/${main}/chat`)) chatPosts++;
        });
        await page.route("**/runs/*/recovery", async (route) => {
          recoveryRequests++;
          const m = /\/runs\/([^/]+)\/recovery/.exec(route.request().url());
          stalledRunId = m ? decodeURIComponent(m[1]) : "unknown";
          await routeGate; // status request stays unsettled
          try {
            await route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({ runId: stalledRunId, state: "completed", answer: "LATE RECOVERED ANSWER", truncated: false }),
            });
          } catch {
            /* the aborted fetch no longer wants this response */
          }
        });
        await page.clock.install();
        await submit(page, "TAG=hung SLEEP=20000");
        await waitDom(() => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").includes("Partial answer one."));
        proxy.dropAndBlock();
        await waitDom(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"));
        // Wait until the recovery status request is in flight and stalled.
        const reqUntil = Date.now() + 5000;
        while (Date.now() < reqUntil && recoveryRequests < 1) await Bun.sleep(25);
        expect(recoveryRequests).toBeGreaterThanOrEqual(1);
        // Advance past the 40s recovery budget while the status fetch never settles.
        await page.clock.fastForward(41_000);
        await waitDom(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && b.dataset.turnState === "disconnected" && !b.classList.contains("pending"));
        });
        // The independent deadline ended the recovery even though the request never resolved:
        // busy state cleared, partial kept, explicit-recovery label + prompt restored.
        const afterDeadline = await page.evaluate(() => ({
          body: ([...document.querySelectorAll(".ws-msg.assistant .body")].pop()?.textContent ?? ""),
          label: ([...document.querySelectorAll(".ws-msg.assistant .state")].pop()?.textContent ?? ""),
          composer: (document.querySelector(".ws-composer textarea") as HTMLTextAreaElement).value,
          composerDisabled: (document.querySelector(".ws-composer textarea") as HTMLTextAreaElement).disabled,
          stopVisible: document.querySelectorAll("button.ws-stop:not(.ws-hidden)").length,
          hasCopy: document.querySelectorAll(".ws-msg.assistant .ws-copy-answer").length,
        }));
        expect(afterDeadline.body).toBe("Partial answer one.");
        expect(afterDeadline.label).toContain("outcome unknown");
        expect(afterDeadline.composer).toBe("TAG=hung SLEEP=20000");
        expect(afterDeadline.composerDisabled).toBe(false);
        expect(afterDeadline.stopVisible).toBe(0);
        expect(afterDeadline.hasCopy).toBe(0);
        // Releasing the stalled request afterwards must not paint the late answer (stale guard).
        releaseRoute();
        await Bun.sleep(150);
        expect(await lastAssistant(page).locator(".body").textContent()).toBe("Partial answer one.");
        expect(await lastAssistant(page).locator(".ws-copy-answer").count()).toBe(0);
        expect(chatPosts).toBe(1);
        expect(runtimeStarts(env).filter((t) => t === "hung")).toHaveLength(1);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
        await proxy.close();
        env.server.stop(true);
      }
    },
    60_000,
  );

  maybe(
    "deadline / unknown: grace expiry leaves the partial intact with explicit recovery (prompt restored only when empty, edits preserved, attachments reselected, no automatic resend); restart and missing row fail closed; lost headers make no recovery request",
    async () => {
      const env = await startEnv({ timing: { graceMs: 1500, guardMs: 250 } });
      const proxy = await makeProxy(env.port);
      const browser = await newBrowser();
      try {
        const { page, errors } = await newPage(browser, env, proxy.base);
        const main = `rcb-main-${seq}`;
        // Armed by step 5. Installed here, not next to its submit: a route registered just
        // before a keypress can miss that request while Chromium is still arming
        // interception, and the turn then completes normally.
        let dropNextChat = false;
        let droppedChats = 0;
        await page.route(`**/tenants/${main}/chat`, (route) => {
          if (!dropNextChat) return route.continue();
          dropNextChat = false;
          droppedChats++;
          return route.abort("failed");
        });
        await selectTeam(page, main);
        let chatPosts = 0;
        page.on("request", (r) => {
          if (r.method() === "POST" && r.url().endsWith(`/tenants/${main}/chat`)) chatPosts++;
        });
        // 1. Deadline expiry with an edited composer (edit must be preserved).
        await submit(page, "TAG=hold SLEEP=20000");
        await page.waitForFunction(() => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").includes("Partial answer one."), undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 5_000 });
        // The user starts typing an edit while recovery is pending.
        await page.evaluate(() => {
          const ta = document.querySelector(".ws-composer textarea") as HTMLTextAreaElement;
          ta.value = "my edited draft";
          ta.dispatchEvent(new Event("input", { bubbles: true }));
        });
        proxy.resume();
        await page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && (b.dataset.turnState === "disconnected" || b.dataset.turnState === "error"));
        }, undefined, { timeout: 10_000 });
        const deadlineState = await page.evaluate(() => ({
          label: ([...document.querySelectorAll(".ws-msg.assistant .state")].pop()?.textContent ?? "").trim(),
          body: (document.querySelector(".ws-msg.assistant .body") as HTMLElement | null)?.textContent ?? "",
          composer: (document.querySelector(".ws-composer textarea") as HTMLTextAreaElement).value,
          hasCopy: Boolean(document.querySelector(".ws-msg.assistant .ws-copy-answer")),
          stopHidden: document.querySelectorAll("button.ws-stop:not(.ws-hidden)").length === 0,
        }));
        expect(deadlineState.body).toBe("Partial answer one.");
        expect(deadlineState.label).toContain("outcome unknown");
        expect(deadlineState.composer).toBe("my edited draft"); // edit preserved
        expect(deadlineState.hasCopy).toBe(false);
        expect(deadlineState.stopHidden).toBe(true);
        expect(chatPosts).toBe(1); // never auto-resends

        // 2. Empty composer: explicit recovery restores the original prompt.
        // Monotonic request count: capture the baseline BEFORE fill/Enter so a fast request
        // can never be erased by a later counter reset.
        const chatPostsBeforeTurn2 = chatPosts;
        await page.locator(".ws-composer textarea").fill("TAG=hold2 SLEEP=20000");
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => (document.querySelectorAll(".ws-msg.assistant .body").length >= 2) && ((document.querySelector(".ws-msg.assistant:last-child .body")?.textContent ?? "").includes("Partial answer one.")), undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 5_000 });
        proxy.resume();
        await page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && (b.dataset.turnState === "disconnected" || b.dataset.turnState === "error"));
        }, undefined, { timeout: 10_000 });
        expect(await page.locator(".ws-composer textarea").inputValue()).toBe("TAG=hold2 SLEEP=20000");
        expect(chatPosts - chatPostsBeforeTurn2).toBe(1); // exactly one POST for this turn; no auto-resend
        const startsBeforeResend = runtimeStarts(env).length;
        expect(startsBeforeResend).toBe(2);

        // 3. Missing stored row (no session id → nothing stored) fails closed to explicit recovery.
        await page.locator(".ws-composer textarea").fill("TAG=norow NO_SESSION SLEEP=300");
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => (document.querySelectorAll(".ws-msg.assistant").length >= 3) && ((document.querySelector(".ws-msg.assistant:last-child .body")?.textContent ?? "").includes("Partial answer one.")), undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 5_000 });
        await Bun.sleep(600);
        proxy.resume();
        await page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && (b.dataset.turnState === "disconnected" || b.dataset.turnState === "error"));
        }, undefined, { timeout: 10_000 });
        expect((await lastAssistant(page).locator(".state").textContent()) ?? "").toContain("outcome unknown");
        expect(await lastAssistant(page).locator(".body").textContent()).toBe("Partial answer one.");

        // 4. Simulated gateway restart (in-memory run mapping lost) → recovery read 404 → explicit recovery.
        await page.locator(".ws-composer textarea").fill("TAG=restart SLEEP=3000");
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => (document.querySelectorAll(".ws-msg.assistant").length >= 4) && ((document.querySelector(".ws-msg.assistant:last-child .body")?.textContent ?? "").includes("Partial answer one.")), undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 5_000 });
        env.state.runs.clear(); // restart: in-memory run mapping/eligibility is gone
        proxy.resume();
        await page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && (b.dataset.turnState === "disconnected" || b.dataset.turnState === "error"));
        }, undefined, { timeout: 10_000 });
        expect(await lastAssistant(page).locator(".body").textContent()).toBe("Partial answer one.");

        // 5. Lost dispatch headers: no run id → no recovery request, outcome unknown, prompt restored.
        await page.locator(".ws-composer textarea").fill("TAG=noheaders SLEEP=100");
        let recoveryGets = 0;
        const onReq = (r: import("playwright").Request) => {
          if (r.method() === "GET" && r.url().includes("/recovery")) recoveryGets++;
        };
        page.on("request", onReq);
        dropNextChat = true;
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && (b.dataset.turnState === "error" || b.dataset.turnState === "disconnected" || b.classList.contains("pending") === false));
        }, undefined, { timeout: 10_000 });
        await Bun.sleep(500);
        expect(droppedChats).toBe(1); // the headers really were lost
        expect(recoveryGets).toBe(0);
        expect(await lastAssistant(page).locator(".ws-copy-answer").count()).toBe(0);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
        await proxy.close();
        env.server.stop(true);
      }
    },
    90_000,
  );

  maybe(
    "Stop during reconnect wins over the recovery window; team switch during a pending read leaves the next team's view and controls untouched",
    async () => {
      const env = await startEnv({ timing: { graceMs: 8000, guardMs: 250 } });
      const proxy = await makeProxy(env.port);
      const browser = await newBrowser();
      try {
        const { page, errors } = await newPage(browser, env, proxy.base);
        const main = `rcb-main-${seq}`;
        const second = `rcb-second-${seq}`;
        await selectTeam(page, main);
        // Stop while reconnecting: keyboard reachable; recovered text is suppressed.
        await submit(page, "TAG=stoprace SLEEP=3000");
        await page.waitForFunction(() => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").includes("Partial answer one."), undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 5_000 });
        proxy.resume();
        await page.locator("button.ws-stop").focus();
        await page.keyboard.press("Enter"); // keyboard Stop
        await page.waitForFunction(() => (document.querySelector(".ws-msg.assistant .state")?.textContent ?? "").includes("Stopped"), undefined, { timeout: 5000 });
        await Bun.sleep(900);
        const stopped = await page.evaluate(() => ({
          body: (document.querySelector(".ws-msg.assistant .body") as HTMLElement | null)?.textContent ?? "",
          label: (document.querySelector(".ws-msg.assistant .state")?.textContent ?? "").trim(),
          hasCopy: Boolean(document.querySelector(".ws-msg.assistant .ws-copy-answer")),
          stopHidden: document.querySelectorAll("button.ws-stop:not(.ws-hidden)").length === 0,
        }));
        expect(stopped.body).toBe("Partial answer one.");
        expect(stopped.body).not.toContain("Final answer two.");
        expect(stopped.label).toContain("Stopped");
        expect(stopped.hasCopy).toBe(false);
        expect(stopped.stopHidden).toBe(true);
        const run = [...env.state.runs.values()].find((r) => r.tenantId === main)!;
        expect(run.cancelRequested).toBe(true);
        expect(run.recovery?.cancelReason).toBe("stop");
        // Team switch while a recovery read is pending: the next team's view is never repainted.
        await submit(page, "TAG=switch SLEEP=400");
        await page.waitForFunction(() => (document.querySelectorAll(".ws-msg.assistant").length >= 2) && ((document.querySelector(".ws-msg.assistant:last-child .body")?.textContent ?? "").includes("Partial answer one.")), undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 5_000 });
        proxy.resume();
        await selectTeam(page, second);
        await Bun.sleep(1200); // old run completes during grace; its callbacks must paint nothing here
        const nextView = await page.evaluate(() => ({
          pname: (document.querySelector(".ws-header .pname")?.textContent ?? "").trim(),
          logText: (document.querySelector(".ws-log")?.textContent ?? "").trim(),
          copy: document.querySelectorAll(".ws-log .ws-copy-answer").length,
          stopVisible: document.querySelectorAll("button.ws-stop:not(.ws-hidden)").length,
          composerEnabled: !(document.querySelector(".ws-composer textarea") as HTMLTextAreaElement).disabled,
        }));
        expect(nextView.pname).toContain(second);
        expect(nextView.logText).not.toContain("Partial answer one.");
        expect(nextView.logText).not.toContain("Final answer two.");
        expect(nextView.copy).toBe(0);
        expect(nextView.stopVisible).toBe(0);
        expect(nextView.composerEnabled).toBe(true);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
        await proxy.close();
        env.server.stop(true);
      }
    },
    60_000,
  );

  maybe(
    "authorization: membership revocation during the outage ends recovery without a claimed answer; attachment consumed before an unsuccessful recovery is never reattached automatically",
    async () => {
      const env = await startEnv({ timing: { graceMs: 1500, guardMs: 250 } });
      const proxy = await makeProxy(env.port);
      const browser = await newBrowser();
      try {
        const shared = `rcb-shared-${seq}`;
        const main = `rcb-main-${seq}`;
        // Shared-team member submits; membership is removed during the outage.
        const m = await newPage(browser, env, proxy.base, { cookie: env.memberCookie });
        await selectTeam(m.page, shared);
        await submit(m.page, "TAG=member SLEEP=8000");
        await m.page.waitForFunction(() => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").includes("Partial answer one."), undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await m.page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 5_000 });
        env.state.users.removeMembers(`rcb-group-${seq}`, [env.memberId]);
        proxy.resume();
        await m.page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && (b.dataset.turnState === "disconnected" || b.dataset.turnState === "error"));
        }, undefined, { timeout: 10_000 });
        expect(await lastAssistant(m.page).locator(".body").textContent()).toBe("Partial answer one.");
        expect(await lastAssistant(m.page).locator(".ws-copy-answer").count()).toBe(0);
        expect(await m.page.locator(".ws-modal-wrap").count()).toBe(0);
        await m.ctx.close();
        // Owner: attach a file, lose the transport; deadline cancels; the attachment is
        // consumed and NOT reattached automatically; the user must reselect explicitly.
        const o = await newPage(browser, env, proxy.base);
        await selectTeam(o.page, main);
        const attachPath = join(env.root, "memo.txt");
        writeFileSync(attachPath, "attachment fixture");
        await o.page.locator('input[type="file"]').setInputFiles(attachPath);
        await o.page.waitForFunction(() => Boolean(document.querySelector(".ws-attach-chip") && document.querySelector(".ws-attach-remove")), undefined, { timeout: 10_000 });
        let postsWithAttachments: number[] = [];
        o.page.on("request", (r) => {
          if (r.method() === "POST" && r.url().endsWith(`/tenants/${main}/chat`)) {
            const body = JSON.parse(r.postData() ?? "{}") as { attachmentIds?: string[] };
            postsWithAttachments.push(body.attachmentIds?.length ?? 0);
          }
        });
        await submit(o.page, "TAG=att SLEEP=8000");
        await o.page.waitForFunction(() => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").includes("Partial answer one."), undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await o.page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 5_000 });
        proxy.resume();
        await o.page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && (b.dataset.turnState === "disconnected" || b.dataset.turnState === "error"));
        }, undefined, { timeout: 10_000 });
        expect(await o.page.locator(".ws-attach-chip").count()).toBe(0); // consumed, not reattached
        expect(await o.page.locator(".ws-composer textarea").inputValue()).toContain("TAG=att SLEEP=8000");
        expect(postsWithAttachments).toEqual([1]); // exactly one handoff, no automatic resend
        // Explicit reselection + deliberate resend works.
        await o.page.locator('input[type="file"]').setInputFiles(attachPath);
        await o.page.waitForFunction(() => Boolean(document.querySelector(".ws-attach-chip") && document.querySelector(".ws-attach-remove")), undefined, { timeout: 10_000 });
        await o.page.locator("button.ws-send").click();
        await o.page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && b.dataset.turnState === "complete" && (b.querySelector(".body")?.textContent ?? "").includes("Final answer two."));
        }, undefined, { timeout: 10_000 });
        expect(postsWithAttachments).toEqual([1, 1]); // reselected attachment handed off once on resend
        expect(o.errors).toEqual([]);
      } finally {
        await browser.close();
        await proxy.close();
        env.server.stop(true);
      }
    },
    90_000,
  );

  maybe(
    "output bounds + Korean/375: a displayed partial longer than the 4,000-character stored excerpt is kept with a visible note; Korean reconnecting/recovered copy is announced at 375 px",
    async () => {
      const env = await startEnv({ timing: { graceMs: 5000, guardMs: 250 } });
      const proxy = await makeProxy(env.port);
      const browser = await newBrowser();
      try {
        // Korean at 375 px: reconnect copy + recovered announcement.
        const ko = await newPage(browser, env, proxy.base, { viewport: { width: 375, height: 812 }, locale: "ko" });
        const main = `rcb-main-${seq}`;
        await selectTeam(ko.page, main);
        await submit(ko.page, "TAG=ko SLEEP=700");
        await ko.page.waitForFunction(() => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").includes("Partial answer one."), undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await ko.page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("다시 연결 중"), undefined, { timeout: 5_000 });
        proxy.resume();
        await ko.page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && b.dataset.turnState === "complete" && (b.querySelector(".body")?.textContent ?? "").includes("Final answer two."));
        }, undefined, { timeout: 10_000 });
        const koStatus = await ko.page.evaluate(() => [...document.querySelectorAll('[role="status"]')].map((n) => n.textContent ?? "").join(" | "));
        expect(koStatus).toContain("복구됨");
        expect(await ko.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(376);
        await ko.ctx.close();
        // Long answer: displayed partial (4,300 chars) exceeds the stored 4,000-char excerpt.
        const en = await newPage(browser, env, proxy.base);
        await selectTeam(en.page, main);
        await submit(en.page, "TAG=long SLEEP=600 LONG=4300");
        await en.page.waitForFunction(() => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").length >= 4300, undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await en.page.waitForFunction(() => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"), undefined, { timeout: 5_000 });
        proxy.resume();
        await en.page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && b.dataset.turnState === "complete" && (b.querySelector(".ws-copy-answer") ?? null) !== null);
        }, undefined, { timeout: 10_000 });
        const longState = await en.page.evaluate(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          const body = (b?.querySelector(".body") as HTMLElement | null)?.textContent ?? "";
          return { length: body.length, startsA: body.startsWith("A"), note: (b?.querySelector(".state")?.textContent ?? "").trim(), hasCopy: Boolean(b?.querySelector(".ws-copy-answer")) };
        });
        expect(longState.length).toBe(4300); // longer displayed partial kept (not truncated to 4000)
        expect(longState.startsA).toBe(true);
        expect(longState.note).toContain("shorter than the displayed partial");
        expect(longState.hasCopy).toBe(true);
        expect(en.errors).toEqual([]);
      } finally {
        await browser.close();
        await proxy.close();
        env.server.stop(true);
      }
    },
    60_000,
  );

  maybe(
    "compatibility: with the flag off the same outage keeps the existing behavior (no recovery requests, prompt restored, no auto-resend)",
    async () => {
      const env = await startEnv({ flagOff: true });
      const proxy = await makeProxy(env.port);
      const browser = await newBrowser();
      try {
        const { page, errors } = await newPage(browser, env, proxy.base);
        const main = `rcb-main-${seq}`;
        await selectTeam(page, main);
        let recoveryGets = 0;
        let chatPosts = 0;
        page.on("request", (r) => {
          if (r.url().includes("/recovery")) recoveryGets++;
          if (r.method() === "POST" && r.url().endsWith(`/tenants/${main}/chat`)) chatPosts++;
        });
        await submit(page, "TAG=flagoff SLEEP=5000");
        await page.waitForFunction(() => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").includes("Partial answer one."), undefined, { timeout: 10_000 });
        proxy.dropAndBlock();
        await page.waitForFunction(() => {
          const b = [...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined;
          return Boolean(b && !b.classList.contains("pending"));
        }, undefined, { timeout: 10_000 });
        await Bun.sleep(500);
        const state = await page.evaluate(() => ({
          label: ([...document.querySelectorAll(".ws-msg.assistant .state")].pop()?.textContent ?? "").trim(),
          body: (document.querySelector(".ws-msg.assistant .body") as HTMLElement | null)?.textContent ?? "",
          composer: (document.querySelector(".ws-composer textarea") as HTMLTextAreaElement).value,
        }));
        expect(state.body).toBe("Partial answer one.");
        expect(state.label.length).toBeGreaterThan(0);
        expect(state.composer).toBe("TAG=flagoff SLEEP=5000"); // existing explicit restore
        expect(recoveryGets).toBe(0);
        expect(chatPosts).toBe(1);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
        await proxy.close();
        env.server.stop(true);
      }
    },
    40_000,
  );
});
