/**
 * Home conversation search — browser E2E (design
 * docs/designs/2026-12-27-co-workspace-home-conversation-search-design.md). Real
 * Chromium via Playwright over an in-process attested gateway (mkdtemp fixtures, fake
 * docker runtime for the follow-up turn). Fixtures only — no live data. Skips (does not
 * fail) when no Chromium/Chrome binary is available.
 *
 * Proven here:
 *   - FIVE-ACTION path from home on a WRONG team, keyboard-only at 1280:
 *     1 open the labeled "Search conversations" entry from the topbar,
 *     2 type a phrase from a saved question, 3 Tab to the result and Enter to open the
 *     EXACT older turn (seq 3 of 25 — outside the first history page), 4 composer is
 *     focused after jumping to the destination team's History, 5 type a follow-up and
 *     submit → the new turn is recorded on the destination team (not the old one);
 *   - the same path at 375 px (tap/touch-sized hit stays within the viewport);
 *   - Escape closes the dialog and restores focus to the search action;
 *   - a delayed earlier response can never paint over newer results;
 *   - an expired result (membership revoked after the result was shown) leaves the
 *     current team and the unsent composer draft untouched.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createServer, createState } from "../../services/co-workspace/src/server";
import { BrokerLimitsClient } from "../../services/co-workspace/src/broker-limits";
import { registerBunScriptBin } from "../helpers/bun-script-bin-shim";
import { BROKER_POLICY_VERSION, MAX_CREATE_BODY_BYTES, MAX_ENV_TOTAL_CHARS } from "../../services/co-workspace/src/docker-broker-policy";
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
      /* try next browser option */
    }
  }
  if (!browserLaunchOpts) chromium = null;
} catch {
  chromium = null;
}

const KEY1 = Buffer.alloc(32, 0x71);
const INSTALL = Buffer.alloc(16, 0x81);
const MARKER = "MARKER-KESTREL";
const SHARED_MARKER = "needle-shared";
const ROOTS: string[] = [];
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";
let ownerCookie = "";
let memberCookie = "";
let memberPrincipal = "";
let disposeDockerShim: (() => void) | null = null;

beforeAll(async () => {
  if (!chromium) return;
  const root = mkdtempSync(join(tmpdir(), "gw-home-search-browser-"));
  ROOTS.push(root);
  const dataDir = join(root, "data");
  const binDir = join(root, "bin");
  mkdirSync(binDir, { recursive: true });
  const ringPath = join(root, "ring.key");
  writeFileSync(ringPath, `install=${INSTALL.toString("base64")}\n1:${KEY1.toString("base64")}\nactive=1\n`);
  chmodSync(ringPath, 0o600);
  const dockerBin = join(binDir, "fake-docker.ts");
  writeFileSync(
    dockerBin,
    `#!/usr/bin/env bun
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-hs", timestamp: 1 }));
console.log(JSON.stringify({ type: "text", text: "NOTED", timestamp: 2 }));
console.log(JSON.stringify({ type: "result", session_id: "sess-hs", exit_code: 0, text: "NOTED", tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
`,
  );
  chmodSync(dockerBin, 0o755);
  disposeDockerShim = registerBunScriptBin(dockerBin);
  state = createState(
    loadConfig({
      CO_WORKSPACE_HOST: "127.0.0.1",
      CO_WORKSPACE_PORT: "0",
      CO_WORKSPACE_DATA_DIR: dataDir,
      CO_WORKSPACE_WORKSPACE_DIR: join(root, "ws"),
      CO_WORKSPACE_VARIANTS: "co-architect",
      CO_WORKSPACE_LOGIN_REQUIRED: "true",
      CO_WORKSPACE_CSRF_REQUIRED: "true",
      CO_WORKSPACE_WEB_UI: "modular",
      CO_WORKSPACE_TENANT_MAX_TURNS: "100",
      CO_WORKSPACE_TENANT_MAX_TOKENS: "100000",
      CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "200000",
      CO_WORKSPACE_QUESTION_HISTORY: "protected-volume",
      CO_WORKSPACE_ISOLATION: "docker",
      CO_WORKSPACE_VARIABLES: "inject",
      CO_WORKSPACE_VARS_KEYRING_FILE: ringPath,
      CO_WORKSPACE_DOCKER_BIN: dockerBin,
      CO_WORKSPACE_INSTANCE_ID: "default",
    }),
  );
  state.brokerLimits = new BrokerLimitsClient({
    env: () => ({ DOCKER_HOST: "tcp://docker-broker:2375" }),
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ ok: true, policyVersion: BROKER_POLICY_VERSION, maxCreateBodyBytes: MAX_CREATE_BODY_BYTES, maxEnvTotalChars: MAX_ENV_TOTAL_CHARS }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  });
  const owner = state.users.createUser({ email: "hsb-owner@search.test", name: "HSB Owner", password: "hsb-password-1", role: "user" })!;
  const member = state.users.createUser({ email: "hsb-member@search.test", name: "HSB Member", password: "hsb-password-2", role: "user" })!;
  memberPrincipal = member.principal;
  state.users.createGroup({ groupId: "hsb-group", name: "HSB Group" });
  state.users.addMembers("hsb-group", [member.principal]);

  const seedTeam = (tenantId: string, ownerP: string, name: string, extra: Record<string, unknown> = {}) => {
    const folder = join(dataDir, "storage", ownerP, tenantId);
    mkdirSync(join(folder, "project"), { recursive: true });
    mkdirSync(join(folder, "hermes-home"), { recursive: true });
    state!.registry.upsert({
      tenantId,
      variant: "co-architect",
      status: "ready",
      createdAt: new Date().toISOString(),
      projectDir: join(folder, "project"),
      hermesHome: join(folder, "hermes-home"),
      sessions: 0,
      inputTokens: 0,
      outputTokens: 0,
      ownerPrincipal: ownerP,
      name,
      ...extra,
    });
  };
  seedTeam("bt-a-wrong", owner.principal, "Wrong Team");
  seedTeam("bt-b-marker", owner.principal, "Marker Team", { questionsOn: true });
  seedTeam("bt-s-shared", owner.principal, "Shared Marker Team", { teamKind: "shared", ownerGroup: "hsb-group", questionsOn: true });

  // 25 seeded turns on Marker Team; the marker question sits at seq 3 (outside the newest
  // 20, so only the bounded exact-turn query can open it).
  for (let i = 1; i <= 25; i++) {
    state.turns.record("bt-b-marker", {
      sessionId: `hs-${i}`,
      exitCode: 0,
      inputTokens: 1,
      outputTokens: 1,
      finalText: i === 3 ? "NOTED" : `filler answer ${i}`,
      callerKind: "session",
      question: { excerpt: i === 3 ? `${MARKER} planning follow-up question` : `filler question ${i}`, truncated: false },
    });
  }
  state.turns.record("bt-s-shared", {
    sessionId: "sts-1",
    exitCode: 0,
    inputTokens: 1,
    outputTokens: 1,
    finalText: "shared answer body",
    callerKind: "session",
    question: { excerpt: `${SHARED_MARKER} item from shared team`, truncated: false },
  });

  server = createServer(state);
  baseUrl = `http://127.0.0.1:${server.port}`;
  const login = async (loginId: string, password: string): Promise<string> => {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
      body: JSON.stringify({ loginId, password }),
      redirect: "manual",
    });
    expect(res.status).toBe(200);
    return (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  };
  ownerCookie = await login("hsb-owner", "hsb-password-1");
  memberCookie = await login("hsb-member", "hsb-password-2");
});

afterAll(() => {
  server?.stop(true);
  if (state) {
    for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
      try {
        (store as { close?: () => void }).close?.();
      } catch {
        /* best effort */
      }
    }
  }
  disposeDockerShim?.();
  disposeDockerShim = null;
  for (const dir of ROOTS) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const maybe = test.skipIf(!chromium);

async function freshPage(viewport: { width: number; height: number }, cookie: string): Promise<{
  browser: import("playwright").Browser;
  page: import("playwright").Page;
  errors: string[];
}> {
  const browser = await chromium!.launch(browserLaunchOpts!);
  const ctx = await browser.newContext({ viewport, locale: "en-US" });
  await ctx.addCookies([{ name: "gw_session", value: cookie.slice("gw_session=".length), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return { browser, page, errors };
}

const pname = (page: import("playwright").Page): Promise<string> =>
  page.evaluate(() => (document.querySelector(".ws-header .pname")?.textContent ?? "").trim());

async function bootWorkspace(page: import("playwright").Page): Promise<void> {
  await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.ws-send", { timeout: 15_000 });
  await page.waitForFunction(() => (document.querySelector(".ws-header .pname")?.textContent ?? "").trim().length > 0, undefined, { timeout: 15_000 });
}

async function selectWrongTeam(page: import("playwright").Page): Promise<void> {
  if (!(await pname(page)).includes("Wrong Team")) {
    await page.locator(".ws-list li").filter({ hasText: "Wrong Team" }).locator("button.ws-row").click();
    await page.waitForFunction(() => (document.querySelector(".ws-header .pname")?.textContent ?? "").includes("Wrong Team"), undefined, { timeout: 10_000 });
  }
}

async function waitRecordedQuestion(tenantId: string, text: string, timeoutMs = 15_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const qs = state!.turns.listQuestions(tenantId);
    if ([...qs.values()].some((q) => q.excerpt.includes(text))) return true;
    await Bun.sleep(100);
  }
  return false;
}

describe("home conversation search — browser E2E (real Chromium; skips without a browser)", () => {
  maybe("five-action keyboard path from home on a wrong team at 1280 (exact older turn + same-team follow-up)", async () => {
    const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, ownerCookie);
    try {
      await bootWorkspace(page);
      await selectWrongTeam(page);

      // Discoverable, labeled entry in the topbar.
      const searchBtn = page.locator(".ws-search-btn");
      expect(await searchBtn.count()).toBe(1);
      expect(await searchBtn.getAttribute("aria-label")).toBe("Search conversations");
      expect(await searchBtn.textContent()).toBe("Search conversations");

      // 1 — open the dialog by keyboard from home on the wrong team.
      await searchBtn.focus();
      await page.keyboard.press("Enter");
      await page.waitForSelector(".ws-modal-wrap");
      await page.waitForFunction(() => document.activeElement?.id === "ws-cs-q", undefined, { timeout: 5_000 });
      expect(await page.locator(".ws-modal").getAttribute("role")).toBe("dialog");
      expect(await page.locator(".ws-cs-label").textContent()).toBe("Search saved questions");

      // 2 — type a phrase from a saved question.
      await page.keyboard.type(MARKER);
      await page.waitForSelector(".ws-cs-hit", { timeout: 10_000 });
      const hit = page.locator(".ws-cs-hit").first();
      const hitText = (await hit.textContent()) ?? "";
      expect(hitText).toContain(MARKER);
      expect(hitText).toContain("Marker Team");
      expect(hitText).toContain("#3");

      // 3 — Tab to the result and Enter opens the exact retained turn.
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.classList.contains("ws-cs-hit"))).toBe(true);
      await page.keyboard.press("Enter");

      // Destination team + History panel showing the exact turn (seq 3, outside the newest 20).
      await page.waitForFunction(() => (document.querySelector(".ws-header .pname")?.textContent ?? "").includes("Marker Team"), undefined, { timeout: 10_000 });
      await page.waitForFunction(
        () => [...document.querySelectorAll(".ws-hist-hit .ws-meta")].some((n) => (n.textContent ?? "").startsWith("#3")),
        undefined,
        { timeout: 10_000 },
      );
      expect(await page.locator(".ws-modal-wrap").count()).toBe(0);
      expect(await page.locator('.ws-tabs [role="tab"][aria-selected="true"]').textContent()).toBe("History");
      const exact = page.locator(".ws-hist-hit").filter({ hasText: "#3" }).first();
      expect(await exact.locator(".ws-hist-question").textContent()).toContain(MARKER);
      expect(await exact.locator(".ws-hist-excerpt").textContent()).toContain("NOTED");

      // 4 — the composer receives focus in the destination team.
      await page.waitForFunction(
        () => document.activeElement === document.querySelector(".ws-composer textarea"),
        undefined,
        { timeout: 10_000 },
      );

      // 5 — type a follow-up and submit → recorded on the DESTINATION team.
      const before = state!.turns.list("bt-b-marker").length;
      await page.keyboard.type("follow-up after home search");
      await page.keyboard.press("Enter");
      expect(await waitRecordedQuestion("bt-b-marker", "follow-up after home search")).toBe(true);
      expect(state!.turns.list("bt-b-marker").length).toBe(before + 1);
      expect(state!.turns.list("bt-a-wrong").length).toBe(0); // never dispatched to the old team
      await page.waitForFunction(() => [...document.querySelectorAll(".ws-msg.assistant")].some((n) => (n.textContent ?? "").includes("NOTED")), undefined, { timeout: 10_000 });
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 30_000);

  maybe("same path at 375 px (tap-sized hit inside the viewport)", async () => {
    const { browser, page, errors } = await freshPage({ width: 375, height: 667 }, ownerCookie);
    try {
      await bootWorkspace(page);
      await selectWrongTeam(page);
      await page.locator(".ws-search-btn").click();
      await page.waitForSelector("#ws-cs-q");
      await page.locator("#ws-cs-q").fill(MARKER);
      await page.waitForSelector(".ws-cs-hit", { timeout: 10_000 });
      const hit = page.locator(".ws-cs-hit").first();
      const box = await hit.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(375);
      await hit.click();
      await page.waitForFunction(() => (document.querySelector(".ws-header .pname")?.textContent ?? "").includes("Marker Team"), undefined, { timeout: 10_000 });
      await page.waitForFunction(
        () => [...document.querySelectorAll(".ws-hist-hit .ws-meta")].some((n) => (n.textContent ?? "").startsWith("#3")),
        undefined,
        { timeout: 10_000 },
      );
      await page.waitForFunction(
        () => document.activeElement === document.querySelector(".ws-composer textarea"),
        undefined,
        { timeout: 10_000 },
      );
      await page.locator(".ws-composer textarea").fill("mobile follow-up after search");
      await page.locator("button.ws-send").click();
      expect(await waitRecordedQuestion("bt-b-marker", "mobile follow-up after search")).toBe(true);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(overflow).toBeLessThanOrEqual(376);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 30_000);

  maybe("Escape closes the dialog and restores focus to the search action", async () => {
    const { browser, page } = await freshPage({ width: 1280, height: 800 }, ownerCookie);
    try {
      await bootWorkspace(page);
      await page.locator(".ws-search-btn").focus();
      await page.keyboard.press("Enter");
      await page.waitForSelector("#ws-cs-q");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null, undefined, { timeout: 5_000 });
      expect(await page.evaluate(() => document.activeElement?.classList.contains("ws-search-btn"))).toBe(true);
    } finally {
      await browser.close();
    }
  });

  maybe("a delayed earlier response never paints over newer results", async () => {
    const { browser, page } = await freshPage({ width: 1280, height: 800 }, ownerCookie);
    try {
      await bootWorkspace(page);
      let releaseStale!: () => void;
      const staleGate = new Promise<void>((resolve) => (releaseStale = resolve));
      let held = 0;
      await page.route("**/search/conversations", async (route) => {
        const body = route.request().postDataJSON() as { query?: string };
        if (body.query === "STALE-FIRST") {
          held++;
          await staleGate;
        }
        await route.continue();
      });
      await page.locator(".ws-search-btn").click();
      await page.waitForSelector("#ws-cs-q");
      await page.keyboard.type("STALE-FIRST");
      // Debounce (300 ms) fires the first request, which the route holds.
      for (let i = 0; i < 20 && held === 0; i++) await Bun.sleep(50);
      expect(held).toBe(1);
      // Newer query supersedes it.
      await page.locator("#ws-cs-q").fill(MARKER);
      await page.waitForFunction(() => document.querySelectorAll(".ws-cs-hit").length === 1, undefined, { timeout: 10_000 });
      expect(await page.locator(".ws-cs-hit").first().textContent()).toContain(MARKER);
      // Now the stale response arrives — it must be dropped.
      releaseStale();
      await Bun.sleep(500);
      const hits = await page.locator(".ws-cs-hit").allTextContents();
      expect(hits).toHaveLength(1);
      expect(hits[0]).toContain(MARKER);
      expect(await page.locator(".ws-cs-results").textContent()).not.toContain("STALE-FIRST");
    } finally {
      await browser.close();
    }
  });

  maybe("an expired result leaves the current team and the unsent draft untouched", async () => {
    const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, memberCookie);
    try {
      await bootWorkspace(page);
      await page.waitForFunction(() => (document.querySelector(".ws-header .pname")?.textContent ?? "").includes("Shared Marker Team"), undefined, { timeout: 10_000 });
      const composer = page.locator(".ws-composer textarea");
      await composer.fill("my unsent draft stays");
      await page.locator(".ws-search-btn").click();
      await page.waitForSelector("#ws-cs-q");
      await page.keyboard.type(SHARED_MARKER);
      await page.waitForSelector(".ws-cs-hit", { timeout: 10_000 });
      expect(await page.locator(".ws-cs-hit").first().textContent()).toContain("Shared Marker Team");

      // Membership revoked AFTER the result was shown (bounded query must re-check).
      state!.users.removeMembers("hsb-group", [memberPrincipal]);
      await page.locator(".ws-cs-hit").first().click();
      await page.waitForFunction(
        () => (document.querySelector(".ws-cs-status")?.textContent ?? "").includes("could not be opened"),
        undefined,
        { timeout: 10_000 },
      );
      // Dialog still open; current team, tab and draft unchanged.
      expect(await page.locator(".ws-modal-wrap").count()).toBe(1);
      expect(await pname(page)).toContain("Shared Marker Team");
      expect(await page.locator('.ws-tabs [role="tab"][aria-selected="true"]').textContent()).not.toBe("History");
      expect(await composer.inputValue()).toBe("my unsent draft stays");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null, undefined, { timeout: 5_000 });
      expect(await pname(page)).toContain("Shared Marker Team");
      expect(await composer.inputValue()).toBe("my unsent draft stays");
      expect(errors).toEqual([]);
    } finally {
      state!.users.addMembers("hsb-group", [memberPrincipal]); // fixture cleanup (idempotent)
      await browser.close();
    }
  });

  maybe(
    "input immediately invalidates an in-flight search (stale delayed response is dropped during the next debounce)",
    async () => {
      const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, ownerCookie);
      try {
        await bootWorkspace(page);
        await selectWrongTeam(page);
        // Timing-independent proof: record every hit question text ever painted into the
        // dialog results list.
        await page.evaluate(() => {
          (window as unknown as { __csHits: string[] }).__csHits = [];
          const obs = new MutationObserver(() => {
            const log = (window as unknown as { __csHits: string[] }).__csHits;
            for (const h of document.querySelectorAll(".ws-cs-hit .ws-cs-q")) {
              const t = h.textContent ?? "";
              if (t && !log.includes(t)) log.push(t);
            }
          });
          obs.observe(document.body, { childList: true, subtree: true });
        });
        let releaseFirst!: () => void;
        const firstGate = new Promise<void>((resolve) => (releaseFirst = resolve));
        let firstHeld = 0;
        await page.route("**/search/conversations", async (route) => {
          const body = route.request().postDataJSON() as { query?: string };
          if (body.query === "filler question") {
            firstHeld++;
            await firstGate;
          }
          await route.continue();
        });
        await page.locator(".ws-search-btn").click();
        await page.waitForSelector("#ws-cs-q");
        await page.keyboard.type("filler question");
        // Debounce (300 ms) fires the first search — held by the route.
        for (let i = 0; i < 60 && firstHeld === 0; i++) await Bun.sleep(50);
        expect(firstHeld).toBe(1);
        // Change the query: input must invalidate the in-flight search IMMEDIATELY
        // (the replacement search only STARTS after the 300 ms debounce). Release the
        // stale response now — it must be dropped, not painted.
        await page.locator("#ws-cs-q").fill(MARKER);
        releaseFirst();
        // The replacement (debounced) search paints the marker hit.
        await page.waitForFunction(
          () => document.querySelectorAll(".ws-cs-hit").length === 1 && (document.querySelector(".ws-cs-hit .ws-cs-q")?.textContent ?? "").includes("MARKER-KESTREL"),
          undefined,
          { timeout: 10_000 },
        );
        await Bun.sleep(350); // let any late stale paint land if it were going to
        const hits = await page.evaluate(() => (window as unknown as { __csHits: string[] }).__csHits);
        expect(hits.some((t) => t.includes("MARKER-KESTREL"))).toBe(true);
        expect(hits.every((t) => !t.includes("filler"))).toBe(true); // the stale response never painted
        expect(await page.locator(".ws-cs-hit").count()).toBe(1);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );

  maybe(
    "a pending hit-open validation is ignored when the query changes (late response never switches teams)",
    async () => {
      const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, ownerCookie);
      try {
        await bootWorkspace(page);
        await selectWrongTeam(page);
        let releaseValidation!: () => void;
        const validationGate = new Promise<void>((resolve) => (releaseValidation = resolve));
        let validationsHeld = 0;
        await page.route(`**/tenants/${encodeURIComponent("bt-b-marker")}/history/query`, async (route) => {
          const body = route.request().postDataJSON() as { query?: string };
          // The home-search open validation carries an empty query; hold only the first
          // such request (later History panel page loads must pass through).
          if (body.query === "" && validationsHeld === 0) {
            validationsHeld++;
            await validationGate;
          }
          await route.continue();
        });
        await page.locator(".ws-search-btn").click();
        await page.waitForSelector("#ws-cs-q");
        await page.keyboard.type(MARKER);
        await page.waitForSelector(".ws-cs-hit", { timeout: 10_000 });
        await page.locator(".ws-cs-hit").first().click(); // validation pending (held)
        for (let i = 0; i < 60 && validationsHeld === 0; i++) await Bun.sleep(50);
        expect(validationsHeld).toBe(1);
        // Edit the query while the validation is pending → the selection is stale.
        await page.locator("#ws-cs-q").fill("zzz-no-match");
        releaseValidation();
        await Bun.sleep(450); // > debounce + response processing
        // The late validation must NOT have switched teams, closed the dialog, or opened History.
        expect(await pname(page)).toContain("Wrong Team");
        expect(await page.locator(".ws-modal-wrap").count()).toBe(1);
        expect(await page.locator('.ws-tabs [role="tab"][aria-selected="true"]').textContent()).not.toBe("History");
        // The replacement query ran normally inside the still-open dialog.
        await page.waitForFunction(() => (document.querySelector(".ws-cs-status")?.textContent ?? "").includes("No matching saved questions"), undefined, { timeout: 10_000 });
        expect(await page.locator(".ws-cs-hit").count()).toBe(0);
        expect(await pname(page)).toContain("Wrong Team");
        expect(await page.locator(".ws-modal-wrap").count()).toBe(1);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );

  maybe(
    "when two hits are selected quickly, only the latest selection opens (stale validation ignored)",
    async () => {
      const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, ownerCookie);
      try {
        await bootWorkspace(page);
        await selectWrongTeam(page);
        const held: Array<() => void> = [];
        await page.route(`**/tenants/${encodeURIComponent("bt-b-marker")}/history/query`, async (route) => {
          const body = route.request().postDataJSON() as { query?: string };
          // Hold ONLY the two home-search validation requests; later History panel page
          // loads (same empty-query shape) pass through.
          if (body.query === "" && held.length < 2) {
            await new Promise<void>((resolve) => {
              held.push(resolve);
            });
          }
          await route.continue();
        });
        await page.locator(".ws-search-btn").click();
        await page.waitForSelector("#ws-cs-q");
        await page.keyboard.type("filler question");
        await page.waitForFunction(() => document.querySelectorAll(".ws-cs-hit").length >= 2, undefined, { timeout: 10_000 });
        const seqOf = async (i: number): Promise<number> => {
          const meta = (await page.locator(".ws-cs-hit").nth(i).locator(".ws-cs-meta").textContent()) ?? "";
          return Number(/#(\d+)/.exec(meta)?.[1] ?? 0);
        };
        const firstSeq = await seqOf(0);
        const secondSeq = await seqOf(1);
        expect(firstSeq).toBeGreaterThan(0);
        expect(secondSeq).toBeGreaterThan(firstSeq);
        await page.locator(".ws-cs-hit").nth(0).click(); // validation A pending (held)
        await page.locator(".ws-cs-hit").nth(1).click(); // validation B pending (A now stale)
        for (let i = 0; i < 60 && held.length < 2; i++) await Bun.sleep(50);
        expect(held.length).toBe(2);
        // The STALE first validation resolves first — nothing may switch or open.
        held[0]!();
        await Bun.sleep(250);
        expect(await pname(page)).toContain("Wrong Team");
        expect(await page.locator(".ws-modal-wrap").count()).toBe(1);
        // The LATEST selection resolves — it opens the exact second hit (turn #secondSeq).
        held[1]!();
        await page.waitForFunction(() => (document.querySelector(".ws-header .pname")?.textContent ?? "").includes("Marker Team"), undefined, { timeout: 10_000 });
        await page.waitForFunction(
          (seq) => [...document.querySelectorAll(".ws-hist-hit .ws-meta")].some((n) => (n.textContent ?? "").startsWith(`#${seq as number} ·`)),
          secondSeq,
          { timeout: 10_000 },
        );
        expect(await page.locator(".ws-modal-wrap").count()).toBe(0);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );

  maybe(
    "closing the dialog disconnects its per-dialog observer (no observer left on document.body)",
    async () => {
      const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, ownerCookie);
      try {
        await bootWorkspace(page);
        await selectWrongTeam(page);
        // Count MutationObserver instances created/disconnected after boot.
        await page.evaluate(() => {
          const Orig = window.MutationObserver;
          const stats = { created: 0, disconnected: 0 };
          (window as unknown as { __moStats: typeof stats }).__moStats = stats;
          window.MutationObserver = class extends Orig {
            constructor(cb: MutationCallback) {
              super(cb);
              stats.created++;
            }
            disconnect() {
              stats.disconnected++;
              return super.disconnect();
            }
          } as typeof MutationObserver;
        });
        // 1. open → Escape
        await page.locator(".ws-search-btn").click();
        await page.waitForSelector("#ws-cs-q");
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null);
        // 2. open → external removal (backdrop-style dismissal path)
        await page.locator(".ws-search-btn").click();
        await page.waitForSelector("#ws-cs-q");
        await page.evaluate(() => document.querySelector(".ws-modal-wrap")?.remove());
        await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null);
        // 3. open → Escape again
        await page.locator(".ws-search-btn").click();
        await page.waitForSelector("#ws-cs-q");
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null);
        await Bun.sleep(50); // let the self-dismissal observer microtask run
        const stats = await page.evaluate(() => (window as unknown as { __moStats: { created: number; disconnected: number } }).__moStats);
        expect(stats.created).toBeGreaterThanOrEqual(3); // one per dialog open
        expect(stats.disconnected).toBe(stats.created); // none left observing document.body
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );

  maybe(
    "typing immediately disables previous clickable hits and a stale hit click is ignored (event-generation guard)",
    async () => {
      const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, ownerCookie);
      try {
        await bootWorkspace(page);
        await selectWrongTeam(page);
        let validations = 0;
        await page.route(`**/tenants/${encodeURIComponent("bt-b-marker")}/history/query`, async (route) => {
          const body = route.request().postDataJSON() as { query?: string };
          if (body.query === "") validations++;
          await route.continue();
        });
        await page.locator(".ws-search-btn").click();
        await page.waitForSelector("#ws-cs-q");
        await page.keyboard.type("filler question");
        await page.waitForFunction(() => document.querySelectorAll(".ws-cs-hit").length === 20, undefined, { timeout: 10_000 });
        expect(await page.locator(".ws-cs-hit").first().isDisabled()).toBe(false);

        // Type a new query: the previous hits must become inert IMMEDIATELY — before the
        // 300 ms debounced search runs or repaints anything.
        await page.locator("#ws-cs-q").fill("zzz-no-match");
        const stale = await page.evaluate(() => {
          const hits = [...document.querySelectorAll(".ws-cs-hit")] as HTMLButtonElement[];
          const before = hits.length;
          const allDisabled = hits.every((b) => b.disabled);
          // A dispatched click bypasses the disabled state and still reaches listeners:
          // the event-generation guard must drop it (no validation request, no switch).
          hits[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
          return { before, allDisabled };
        });
        expect(stale.before).toBe(20); // still on screen until the replacement search settles
        expect(stale.allDisabled).toBe(true);
        await Bun.sleep(80);
        expect(validations).toBe(0); // the stale hit never validated
        expect(await pname(page)).toContain("Wrong Team");
        expect(await page.locator(".ws-modal-wrap").count()).toBe(1);

        // The replacement query settles: no matches; dialog stays open on the same team.
        await page.waitForFunction(
          () => (document.querySelector(".ws-cs-status")?.textContent ?? "").includes("No matching saved questions"),
          undefined,
          { timeout: 10_000 },
        );
        expect(await page.locator(".ws-cs-hit").count()).toBe(0);
        expect(validations).toBe(0);
        expect(await pname(page)).toContain("Wrong Team");
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );

  maybe(
    "More pagination is serialized: repeated activation while pending sends one append and appends no duplicate rows",
    async () => {
      const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, ownerCookie);
      try {
        await bootWorkspace(page);
        await selectWrongTeam(page);
        let releaseAppend!: () => void;
        const appendGate = new Promise<void>((resolve) => (releaseAppend = resolve));
        let appendRequests = 0;
        await page.route("**/search/conversations", async (route) => {
          const body = route.request().postDataJSON() as { query?: string; continuation?: unknown };
          if (body.continuation) {
            appendRequests++;
            await appendGate;
          }
          await route.continue();
        });
        await page.locator(".ws-search-btn").click();
        await page.waitForSelector("#ws-cs-q");
        await page.keyboard.type("filler question");
        await page.waitForFunction(
          () => document.querySelectorAll(".ws-cs-hit").length === 20 && document.querySelector(".ws-cs-more:not(.ws-hidden)") !== null,
          undefined,
          { timeout: 10_000 },
        );
        // Rapid repeated activation: real click + synthetic dispatched click + another
        // click in the same tick — only the FIRST may start an append.
        const moreState = await page.evaluate(() => {
          const b = document.querySelector(".ws-cs-more") as HTMLButtonElement;
          b.click();
          const disabledAfterFirst = b.disabled;
          b.dispatchEvent(new MouseEvent("click", { bubbles: true }));
          b.click();
          return { disabledAfterFirst };
        });
        expect(moreState.disabledAfterFirst).toBe(true);
        for (let i = 0; i < 60 && appendRequests === 0; i++) await Bun.sleep(50);
        await Bun.sleep(150); // give any (buggy) duplicate request time to appear
        expect(appendRequests).toBe(1);
        expect(await page.locator(".ws-cs-hit").count()).toBe(20); // nothing appended yet
        releaseAppend();
        await page.waitForFunction(() => document.querySelectorAll(".ws-cs-hit").length === 24, undefined, { timeout: 10_000 });
        await Bun.sleep(200);
        expect(appendRequests).toBe(1); // still exactly one append
        const seqs = await page.evaluate(() =>
          [...document.querySelectorAll(".ws-cs-hit .ws-cs-meta")].map((n) => Number(/#(\d+)/.exec(n.textContent ?? "")?.[1] ?? 0)),
        );
        expect(seqs.length).toBe(24);
        expect(new Set(seqs).size).toBe(24); // unique rows — the cursor was followed once
        expect(await page.locator(".ws-cs-more.ws-hidden").count()).toBe(1); // page 2 exhausted
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    },
    30_000,
  );
});


describe("home-search.js — review-fix source guards (no browser needed)", () => {
  test("input invalidates generations immediately; openHit guarded by openSeq; observer disconnected on close", () => {
    const src = readFileSync(join(import.meta.dir, "../../services/co-workspace/web/ws/home-search.js"), "utf8");
    // Input handler bumps BOTH generations immediately — before the 300 ms debounce timer.
    const inputStart = src.indexOf('field.addEventListener("input", () => {');
    const inputEnd = src.indexOf('field.addEventListener("keydown"', inputStart);
    expect(inputStart).toBeGreaterThan(0);
    const inputBlock = src.slice(inputStart, inputEnd);
    expect(inputBlock).toContain("dialog.searchSeq++;");
    expect(inputBlock).toContain("dialog.openSeq++;");
    expect(inputBlock.indexOf("dialog.searchSeq++")).toBeLessThan(inputBlock.indexOf("setTimeout"));
    expect(inputBlock.indexOf("dialog.openSeq++")).toBeLessThan(inputBlock.indexOf("setTimeout"));
    // openHit: per-selection generation captured before the await and re-checked after it.
    expect(src).toContain("const myOpen = ++dialog.openSeq;");
    expect(src).toContain("const isCurrent = () => isLive(myGen) && dialog.openSeq === myOpen;");
    expect(src).toContain("if (!isCurrent()) return; // stale: input changed, another hit was chosen, or closed");
    expect(src).toContain("if (!isCurrent()) return; // stale: never switch teams for a superseded selection");
    // A new (non-append) search supersedes any pending hit selection.
    expect(src).toContain("dialog.openSeq++; // a new search supersedes a pending hit validation");
    // Per-dialog observer: stored on the dialog, disconnected BEFORE the overlay is removed
    // on close, and disconnected when it dismisses the dialog itself.
    const closeBlock = src.slice(src.indexOf("function close("), src.indexOf("const isLive"));
    expect(closeBlock).toContain("dialog.observer?.disconnect();");
    expect(closeBlock.indexOf("dialog.observer?.disconnect();")).toBeLessThan(closeBlock.indexOf("dialog.wrap.remove();"));
    expect(src).toContain("observer.disconnect();");
    expect(src).toContain("dialog.observer = observer;");
  });

  test("stale hits and More are disarmed on input; hits carry an event-generation guard; More pagination is serialized", () => {
    const src = readFileSync(join(import.meta.dir, "../../services/co-workspace/web/ws/home-search.js"), "utf8");
    // Input handler disables the existing hit buttons + More immediately, before the debounce.
    const inputStart = src.indexOf('field.addEventListener("input", () => {');
    const inputBlock = src.slice(inputStart, src.indexOf('field.addEventListener("keydown"', inputStart));
    expect(inputBlock).toContain('for (const b of dialog.results.querySelectorAll(".ws-cs-hit")) b.disabled = true;');
    expect(inputBlock).toContain("dialog.more.disabled = true;");
    expect(inputBlock.indexOf("b.disabled = true")).toBeLessThan(inputBlock.indexOf("setTimeout"));
    expect(inputBlock.indexOf("dialog.more.disabled = true;")).toBeLessThan(inputBlock.indexOf("setTimeout"));
    // Hits carry the results generation; the click handler AND openHit entry guard it.
    expect(src).toContain("function paintHit(r, myGen, hitsSeq)");
    expect(src).toContain("if (!isLive(myGen) || dialog.searchSeq !== hitsSeq) return;");
    expect(src).toContain("void openHit(r, myGen, hitsSeq);");
    expect(src).toContain("async function openHit(r, myGen, hitsSeq)");
    // More: guarded click (pending / superseded generation) + serialized append with the
    // cursor captured at call time and resultsSeq tracking the painted generation.
    expect(src).toContain("if (!dialog || dialog.dismissed || dialog.morePending) return;");
    expect(src).toContain("if (dialog.searchSeq !== dialog.resultsSeq) return; // results belong to a superseded query");
    expect(src).toContain("if (dialog.morePending) return;");
    expect(src).toContain("if (dialog.searchSeq !== dialog.resultsSeq || !dialog.continuation) return;");
    expect(src).toContain("const appendCont = append ? dialog.continuation : null; // captured at call time");
    expect(src).toContain("resultsSeq: 0, openSeq: 0, morePending: false");
    expect(src).toContain("dialog.resultsSeq = mySeq;");
    expect(src).toContain("if (append) dialog.morePending = false;");
    expect(src).toContain("dialog.morePending = true;");
  });
});
