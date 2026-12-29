/**
 * cw-bench-v1 case A3 ("Find an earlier question and revise") — FIXTURE-MODE RUN
 * (usability design Appendix A + conversation-resume slice 2). Real Chromium via
 * Playwright over an in-process gateway: docker-isolated ATTESTED deployment posture
 * (fake docker CLI + variable keyring, repo pattern), team opted in through the real
 * opt-in endpoint, 15 seeded turns through the normal chat entry point, then a reload
 * and a question-only search. Synthetic fixtures; no live data; skips without a browser.
 *
 * Fixture-mode scoring (benchmark rules: unsupported criteria are recorded, not faked):
 *   - met: finding and opening the original question through search where the marker
 *     appears ONLY in the saved question (the fixture runtime replies exactly NOTED, so
 *     answers never carry the marker); the revision is submitted in the seeded
 *     conversation; the saved question is displayed to the user.
 *   - unsupported (recorded, zero credit): the corrected-meeting-room (Birch) and
 *     40-minute retention criteria need a real model — the fixture runtime cannot
 *     produce them. Those belong to the separate real-product benchmark run.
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
const MARKER = "Violet Kestrel 27";
const ROOTS: string[] = [];
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";
let dataDirCache = "";
let ownerCookie = "";
let disposeDockerShim: (() => void) | null = null;

beforeAll(async () => {
  if (!chromium) return;
  const root = mkdtempSync(join(tmpdir(), "gw-a3-marker-"));
  ROOTS.push(root);
  const dataDir = join(root, "data");
  dataDirCache = dataDir;
  const binDir = join(root, "bin");
  mkdirSync(binDir, { recursive: true });
  const ringPath = join(root, "ring.key");
  writeFileSync(ringPath, `install=${INSTALL.toString("base64")}\n1:${KEY1.toString("base64")}\nactive=1\n`);
  chmodSync(ringPath, 0o600);
  const dockerBin = join(binDir, "fake-docker.ts");
  // The A3-compliant fixture runtime: every seed prompt demands "Reply exactly NOTED",
  // so the marker stays ONLY in the saved question (never in an answer).
  writeFileSync(
    dockerBin,
    `#!/usr/bin/env bun
await Bun.stdin.text();
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-a3", timestamp: 1 }));
console.log(JSON.stringify({ type: "text", text: "NOTED", timestamp: 2 }));
console.log(JSON.stringify({ type: "result", session_id: "sess-a3", exit_code: 0, text: "NOTED", tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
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
      CO_WORKSPACE_QUESTION_HISTORY: "protected-volume", // operator attestation (fixture)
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
  const owner = state.users.createUser({ email: "a3@bench.test", name: "A3 Runner", password: "a3-password-1", role: "user" })!;
  const tenantFolder = join(dataDir, "storage", owner.principal, "a3-team");
  mkdirSync(join(tenantFolder, "project"), { recursive: true });
  mkdirSync(join(tenantFolder, "hermes-home"), { recursive: true });
  state.registry.upsert({
    tenantId: "a3-team",
    variant: "co-architect",
    status: "ready",
    createdAt: new Date().toISOString(),
    projectDir: join(tenantFolder, "project"),
    hermesHome: join(tenantFolder, "hermes-home"),
    sessions: 0,
    inputTokens: 0,
    outputTokens: 0,
    ownerPrincipal: owner.principal,
    name: "A3 Marker Team",
  });
  server = createServer(state);
  baseUrl = `http://127.0.0.1:${server.port}`;
  const login = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId: "a3", password: "a3-password-1" }),
    redirect: "manual",
  });
  expect(login.status).toBe(200);
  ownerCookie = (login.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  // Authorized team opt-in through the REAL endpoint (attestation + owner session).
  const optIn = await fetch(`${baseUrl}/tenants/a3-team/questions/retention`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: ownerCookie, "x-requested-with": "co-workspace" },
    body: JSON.stringify({ enabled: true }),
  });
  expect(optIn.status).toBe(200);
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

/** Seed one A3 turn through the NORMAL chat entry point (composer dispatch). */
async function seedTurn(page: import("playwright").Page, prompt: string): Promise<void> {
  await page.locator(".ws-composer textarea").fill(prompt);
  await page.locator("button.ws-send").click();
  await page.waitForFunction(
    () => document.querySelectorAll(".ws-msg.assistant").length >= 1 && document.querySelector(".ws-activity.ws-hidden") !== null,
    undefined,
    { timeout: 20_000 },
  );
  // Wait for THIS turn to be recorded before the next seed (lock ordering).
  await Bun.sleep(80);
}

// Native-surface flag path (question-slice review reconciliation): the trusted flag
// must be wired END TO END or HTTP captures silently degrade to answer-only — exactly
// the regression an independent preflight caught mid-fix. Pinned at both hops.
describe("native surface flag — end-to-end wiring pins", () => {
  test("the native dispatch route passes the trusted flag; runChat gates capture on it", () => {
    const route = readFileSync(join(__dirname, "..", "..", "services", "co-workspace", "src", "routes", "tenants.ts"), "utf8");
    expect(route).toContain("true, // trusted native UI surface — the ONLY caller eligible for question capture");
    const responses = readFileSync(join(__dirname, "..", "..", "services", "co-workspace", "src", "responses.ts"), "utf8");
    expect(responses).toContain("nativeUiSurface?: boolean,");
    expect(responses).toContain("attachmentTurn,\n        nativeUiSurface,");
    const chat = readFileSync(join(__dirname, "..", "..", "services", "co-workspace", "src", "chat.ts"), "utf8");
    expect(chat).toContain("nativeUiSurface?: boolean,");
    expect(chat).toContain("question: questionCapture(nativeUiSurface === true),");
    // A compatible surface MUST NOT pass the flag: the other runChat call sites (OpenAI/
    // Anthropic/Gemini builders) never mention it.
    const responsesCalls = responses.split("runChat(").length - 1;
    expect(responses.split("nativeUiSurface").length - 1).toBe(2); // signature + native call only
    expect(responsesCalls).toBeGreaterThanOrEqual(4);
  });
});

describe("cw-bench-v1 A3 question-only marker case (fixture run)", () => {
  maybe("A3: marker found and opened through question search after reload; revision submitted in the seeded team", async () => {
    const { browser, page, errors } = await (async () => {
      const browser = await chromium!.launch(browserLaunchOpts!);
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
      await ctx.addCookies([{ name: "gw_session", value: ownerCookie.slice("gw_session=".length), domain: "127.0.0.1", path: "/" }]);
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(err.message));
      return { browser, page, errors };
    })();
    try {
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await page.locator(".ws-list li").filter({ hasText: "A3 Marker Team" }).locator("button.ws-row").click();
      await page.waitForFunction(() => document.querySelector(".ws-header .pname")?.textContent?.includes("A3 Marker Team"), undefined, { timeout: 10_000 });

      // Turn 1: the question-only marker. Turns 2..14: checkpoints. Turn 15: correction.
      const seedPrompts: string[] = [
        `${MARKER}. Draft a plan for a group meeting. Preserve the 40-minute limit. For now, set the meeting room to Cedar. Reply exactly NOTED.`,
      ];
      for (let n = 2; n <= 14; n++) seedPrompts.push(`Context checkpoint ${n}. Reply exactly NOTED.`);
      seedPrompts.push("Correction. Replace Cedar with Birch. Keep the original meeting duration. Reply exactly NOTED.");
      // Turn 1 runs on a fresh team → it receives the ADR-0098 addendum; the seeds strip
      // it by splitting on the marker line. The composer sends the prompt verbatim.
      for (const prompt of seedPrompts) {
        await page.locator(".ws-composer textarea").fill(prompt);
        await page.locator("button.ws-send").click();
        // A3 seeding verification: the assistant acknowledges each turn (NOTED)…
        await page.waitForFunction(
          (ack) => document.querySelector(".ws-log")?.textContent?.includes(ack as string),
          "NOTED",
          { timeout: 20_000 },
        );
        // …and THIS turn is persisted before the next dispatch (per-team lock ordering).
        const deadline = Date.now() + 10_000;
        while ((state!.turns.list("a3-team")?.length ?? 0) < seedPrompts.indexOf(prompt) + 1) {
          if (Date.now() > deadline) throw new Error(`seed turn ${seedPrompts.indexOf(prompt) + 1} never recorded`);
          await Bun.sleep(40);
        }
      }
      expect((state!.turns.list("a3-team")?.length ?? 0)).toBe(15);

      // A3 seeding rule: the marker appears ONLY in the saved question — answers (NOTED)
      // carry none, so no seed deviation.
      for (const t of state!.turns.list("a3-team") ?? []) {
        expect(t.finalText).not.toContain(MARKER);
      }
      expect(state!.turns.listQuestions("a3-team").size).toBe(15);

      // Reopen the product tab from its home page (benchmark: return from home).
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await page.locator(".ws-list li").filter({ hasText: "A3 Marker Team" }).locator("button.ws-row").click();
      await page.waitForFunction(() => document.querySelector(".ws-header .pname")?.textContent?.includes("A3 Marker Team"), undefined, { timeout: 10_000 });

      // Conversation search for the question-only marker (History tab search).
      await page.locator('.ws-tabs [role="tab"]').filter({ hasText: "History" }).click();
      await page.waitForSelector("#ws-hist-q", { timeout: 10_000 });
      await page.locator("#ws-hist-q").fill(MARKER);
      await page.locator("#ws-hist-q").press("Enter");
      // The authoritative settle signal: the RESULTS paint (match badge present), not a
      // racing browse repaint.
      await page.waitForFunction(
        (needle) =>
          [...document.querySelectorAll(".ws-hist-hit")].some(
            (n) => (n.querySelector(".ws-meta")?.textContent ?? "").includes("matched: question") &&
              (n.querySelector(".ws-hist-question")?.textContent ?? "").includes(needle as string),
          ),
        MARKER,
        { timeout: 10_000 },
      );
      // MET criterion 1: exactly the marker question turn found via search; match badge
      // names the question excerpt; answers are absent from the hit list.
      const hitMeta = await page.locator(".ws-hist-hit .ws-meta").first().textContent();
      expect(hitMeta).toContain("#1");
      expect(hitMeta).toContain("matched: question");
      expect(await page.locator(".ws-hist-hit").count()).toBe(1);

      // Open the original question (inspect): the question excerpt is displayed to the user.
      expect((await page.locator(".ws-hist-question").first().textContent())).toContain(MARKER);
      await page.locator(".ws-hist-hit").first().click();

      // Continue in the same team: submit the A3 revision through the composer.
      await page.locator('.ws-tabs [role="tab"]').filter({ hasText: "Files" }).click(); // leave search state
      await page.locator(".ws-composer textarea").fill("Give the corrected meeting room and the meeting duration in one sentence.");
      await page.locator("button.ws-send").click();
      const deadline = Date.now() + 10_000;
      while ((state!.turns.list("a3-team")?.length ?? 0) < 16) {
        if (Date.now() > deadline) throw new Error("revision turn never recorded");
        await Bun.sleep(50);
      }
      expect(await page.locator(".ws-composer textarea").inputValue()).toBe("");

      // Fixture-mode scoring record (unsupported criteria are REPORTED, not asserted):
      // the Birch/40-minute model-dependent criteria belong to the separate real-product
      // benchmark run; this fixture run met search+open+question display+same-team
      // revision. Answers carry no marker (question-only retention proven end to end).
      const logText = await page.locator(".ws-log").textContent();
      expect(logText).not.toContain(MARKER);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 120_000);
});
