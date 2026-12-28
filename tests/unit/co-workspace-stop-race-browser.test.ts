/**
 * Stop/cancel race — browser regression (atlas Stage 2 finding). Real Chromium via
 * Playwright over an in-process gateway with per-scenario fixtures (fake Hermes), or
 * SKIPS when no Chromium/Chrome binary is available.
 *
 * The killed runtime's terminal frame can reach the browser BEFORE the cancel HTTP
 * response settles (SIGTERM exit ≠ 0 races the ack). Semantics under test (PM/reviewer
 * ruling — never optimistic cancellation from stopRequested alone):
 *   1. HELD SUCCESSFUL ACK: a nonzero exit arriving while the cancel is unsettled holds
 *      the terminal label; the settled ack (state "cancelled") renders Stopped — the
 *      truthful, authoritative outcome;
 *   2. REJECTED CANCEL + INDEPENDENT TERMINAL: a rejected cancel (403) followed by the
 *      runtime's own nonzero exit renders the truthful Failed — never Stopped;
 *   3. CANCEL TOO LATE — SERVER PAYLOAD "failed": the run already finished failed before
 *      the cancel could register; the ack payload's settled state renders truthful
 *      Failed (the payload, not stopRequested, decides).
 *
 * Preserved invariants pinned statically (run without a browser too): one Stop request,
 * run-scoped cancel only, generation + attached-bubble stale-response guard, genuine
 * completion winner, team/run ownership untouched.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SERVICE = join(import.meta.dir, "..", "..", "services", "co-workspace");
const chat = () => readFileSync(join(SERVICE, "web", "ws", "chat.js"), "utf8");

describe("stop/cancel race — source contracts (no DOM needed)", () => {
  test("an unsettled Stop holds the nonzero-exit label; only settled outcomes paint", () => {
    const src = chat();
    // Hold branch: a nonzero exit on an unsettled Stop records the exit but paints
    // neither Stopped nor Failed until the cancel settles.
    expect(src).toContain("else if (turn.stopRequested && !turn.cancelSettled) turn.stopPendingExit = p.exitCode; // hold");
    // A settled authoritative cancellation still repaints Stopped when the frame lands late.
    expect(src).toContain('if (turn.cancelSettled === "cancelled") transition("cancelled");');
    // Everything else (no Stop, or a settled failed cancel) stays the truthful failure.
    expect(src).toContain("else transition(\"failedExit\");");
  });

  test("Stopped renders only for AUTHORITATIVE cancellation (matching runId + cancelled state)", () => {
    const src = chat();
    // Explicit valid payload check: THIS run's id AND the settled cancelled state —
    // missing/malformed/mismatched/non-cancelled payloads are never defaulted.
    expect(src).toContain('const authoritative = typeof body?.runId === "string" && body.runId === turn.runId && body?.state === "cancelled";');
    const settledIdx = src.indexOf("const authoritative = typeof body?.runId");
    const cancelledIdx = src.indexOf("if (authoritative) {", settledIdx);
    const stoppedPaint = src.indexOf('appendState(turn.bubble, tr("workspace.stateStopped"));', cancelledIdx);
    expect(cancelledIdx).toBeGreaterThan(settledIdx);
    expect(stoppedPaint).toBeGreaterThan(cancelledIdx);
    // ANY non-authoritative settlement settles a held nonzero exit truthfully — never Stopped.
    expect(src).toContain("} else if (turn.stopPendingExit !== null) {");
    expect(src).toContain("// Non-authoritative settlement (already failed / completed on its own, or a");
    // A failed/timed-out cancel settles the held exit as the runtime's own failure —
    // even when a silent stream closure already moved the turn to disconnected.
    expect(src).toContain('turn.cancelSettled = "failed";');
    expect(src).toContain("gen === viewGen && turn.stopPendingExit !== null && turn.bubble.isConnected");
  });

  test("a late stream error after an authoritative Stop never overwrites the Stopped label", () => {
    const src = chat();
    // streamError cannot transition a stopped turn (only queued/streaming become error)
    // AND the ⚠ paint is confined to an error that actually landed there — the same
    // guard pattern as the failedExit branch. (A dedicated in-browser variant is not
    // deterministically constructible: a fulfilled SSE body cannot be appended after the
    // ack settles, and a real server kill removes the error source before it can fire —
    // so the guard is pinned at the source level, with the adjacent orderings covered by
    // the held-ack, late-cancel, and terminal-envelope browser scenarios.)
    const errIdx = src.indexOf('} else if (p.type === "error") {');
    const branch = src.slice(errIdx, src.indexOf('} else if (p.type === "done") {', errIdx));
    expect(branch).toContain('transition("streamError");');
    const guardIdx = branch.indexOf('if (turn.state === "error") {');
    const paintIdx = branch.indexOf("appendState(bubble, `⚠");
    expect(guardIdx).toBeGreaterThan(-1);
    expect(paintIdx).toBeGreaterThan(guardIdx);
    expect(branch.indexOf("bubble.dataset.turnState = turn.state;")).toBeGreaterThan(-1);
  });

  test("recovery noncancel outcome never announces Stopped and never hangs busy; EOF-before-ack reconciles", () => {
    const src = chat();
    // Slice from the HANDLER start: the finalize helper is defined before the cancel call.
    const handlerIdx = src.indexOf('stopBtn.addEventListener("click"');
    const tail = src.slice(handlerIdx, src.indexOf("formEl.addEventListener", handlerIdx));
    // The suppressed-recovery finalize runs for every settled outcome (a window open at
    // click time OR one the killed stream opened afterwards), but the Stopped
    // announcement is confined to the AUTHORITATIVE branch.
    expect(tail).toContain("const finalizeSuppressedRecovery = (authoritativeSettled) => {");
    expect(tail).toContain('if (activeTurn === turn && (wasRecovering || typeof turn.recoveryAbort === "function")) {');
    expect(tail).toContain("finalizeSuppressedRecovery(authoritative);");
    expect(tail).toContain("finalizeSuppressedRecovery(false);");
    const helperStart = tail.indexOf("const finalizeSuppressedRecovery = (authoritativeSettled) => {");
    const helperBody = tail.slice(helperStart, tail.indexOf("};", helperStart));
    const authIdx = helperBody.indexOf("if (authoritativeSettled) {");
    const sayIdx = helperBody.indexOf('app.say(tr("workspace.stateStopped"));');
    expect(authIdx).toBeGreaterThan(-1);
    expect(sayIdx).toBeGreaterThan(authIdx);
    // The non-authoritative branches end the suppressed recovery explicitly: partial
    // kept, prompt restored (disconnected truth), controls released — never Stopped.
    const nonAuthIdx = helperBody.indexOf("} else if (turn.stopPendingExit !== null) {");
    const nonAuth = helperBody.slice(nonAuthIdx);
    expect(nonAuth).toContain("workspace.stateDisconnected");
    expect(nonAuth).toContain('inputEl.value = turn.message ?? ""');
    expect(nonAuth).toContain("setBusy(false);");
    expect(nonAuth).not.toContain("workspace.stateStopped");
    // EOF-before-ack: the authoritative ack RECONCILES a disconnected/recovery-deferred
    // bubble to Stopped (the closure must not swallow the exact matching cancelled proof);
    // a held nonzero exit reconciles truthfully to Failed.
    expect(src).toContain('if (turn.state !== "stopped") turn.state = "stopped"; // authoritative reconciliation');
    expect(src).toContain('if (turn.state !== "error") turn.state = "error"; // reconcile the held exit truthfully');
  });

  test("one Stop request, run-scoped cancel, genuine completion winner, stale-response guard", () => {
    const src = chat();
    expect(src).toContain("/runs/${encodeURIComponent(turn.runId)}/cancel");
    // No tenant-wide fallback (run ownership preserved).
    expect(src).not.toContain("`/tenants/${encodeURIComponent(turn.tenantId)}/cancel`");
    // The stale view (team switch) never receives the settled paint; a newer turn does
    // not revoke the run's own bubble.
    expect(src).toContain("if (gen === viewGen && turn.bubble.isConnected) {");
    // Genuine completion winner: only "cancelled" paints Stopped; "completed" falls through.
    const completedIdx = src.indexOf("is the genuine-completion winner");
    expect(completedIdx).toBeGreaterThan(-1);
  });
});

// ── browser scenarios ──────────────────────────────────────────────────────────

import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { loadConfig } from "../../services/co-workspace/src/config";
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
      /* try next browser option */
    }
  }
  if (!browserLaunchOpts) chromium = null;
} catch {
  chromium = null;
}

const ROOTS: string[] = [];
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";
let userSeq = 0;
let dataDirCache = "";
let gatesDir = "";

function releaseGate(name: string): void {
  writeFileSync(join(gatesDir, name), "release\n");
}

async function waitForRunSettled(tenantId: string, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const run = state
      ? [...state.runs.values()].find(
          (r) => r.tenantId === tenantId && (r.state === "completed" || r.state === "failed" || r.state === "cancelled"),
        )
      : undefined;
    if (run) return run;
    await Bun.sleep(20);
  }
  throw new Error(`run for ${tenantId} did not settle within ${timeoutMs}ms`);
}

const PARTIAL = "held partial output before the terminal exit";

/** One fresh, independent fixture user per scenario (unique tenant ids). */
async function seedUser(teamBase: string, teamName: string): Promise<{ loginId: string; password: string; tenantId: string }> {
  const n = ++userSeq;
  const loginId = `stop-race-user-${n}`;
  const password = `stop-race-password-${n}`;
  const user = state.users.createUser({
    email: `${loginId}@stop-race.test`,
    name: `Stop Race User ${n}`,
    password,
    role: "user",
  })!;
  const principal = user.principal;
  const tenantId = `${teamBase}-u${n}`;
  const tenantFolder = join(dataDirCache, "storage", principal, tenantId);
  mkdirSync(join(tenantFolder, "project"), { recursive: true });
  mkdirSync(join(tenantFolder, "hermes-home"), { recursive: true });
  state.registry.upsert({
    tenantId,
    variant: "co-architect",
    status: "ready",
    createdAt: new Date().toISOString(),
    projectDir: join(tenantFolder, "project"),
    hermesHome: join(tenantFolder, "hermes-home"),
    sessions: 0,
    inputTokens: 0,
    outputTokens: 0,
    ownerPrincipal: principal,
    name: teamName,
  });
  return { loginId, password, tenantId };
}

beforeAll(async () => {
  if (!chromium) return;
  const root = mkdtempSync(join(tmpdir(), "gw-stop-race-"));
  ROOTS.push(root);
  const dataDir = join(root, "data");
  dataDirCache = dataDir;
  gatesDir = join(root, "gates");
  const workspaceDir = join(root, "ws");
  const seedHome = join(root, "seed");
  const binDir = join(root, "bin");
  mkdirSync(workspaceDir, { recursive: true });
  mkdirSync(seedHome, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  mkdirSync(gatesDir, { recursive: true });
  const fakeHermes = join(binDir, "fake-hermes.ts");
  writeFileSync(
    fakeHermes,
    `import { existsSync } from "node:fs";
const input = await Bun.stdin.text();
const marker = input.lastIndexOf("---");
const message = marker >= 0 ? input.slice(marker + 3).trim() : input.slice(0, 40);
const gateMatch = /GATE=([A-Za-z0-9_-]+)/.exec(message);
const gatePath = gateMatch ? ${JSON.stringify(gatesDir + "/")} + gateMatch[1] : "";
const waitGate = async () => {
  if (!gatePath) return;
  const deadline = Date.now() + 15000;
  while (!existsSync(gatePath)) {
    if (Date.now() >= deadline) {
      console.error("fake-hermes: stop-race gate did not open within 15000ms: " + gatePath);
      process.exit(1);
    }
    await Bun.sleep(10);
  }
};
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-stop-race", timestamp: 1 }));
if (message.includes("HOLD")) {
  // Streams a partial immediately, then stays alive at the gate so the run-id Stop can land mid-turn.
  console.log(JSON.stringify({ type: "text", text: ${JSON.stringify(PARTIAL)}, timestamp: 2 }));
  await waitGate();
  console.log(JSON.stringify({ type: "result", session_id: "sess-stop-race", exit_code: 0, text: ${JSON.stringify(PARTIAL)}, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
} else if (message.includes("FAIL-EXIT")) {
  // Streams a partial, then waits for the Stop/ack ordering gate before the runtime
  // ITSELF exits non-zero (independent terminal — the gateway reports the process exit code).
  console.log(JSON.stringify({ type: "text", text: ${JSON.stringify(PARTIAL)}, timestamp: 2 }));
  await waitGate();
  console.log(JSON.stringify({ type: "result", session_id: "sess-stop-race", exit_code: 1, text: ${JSON.stringify(PARTIAL)}, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
  process.exit(1);
} else if (message.includes("LATE-DONE")) {
  // Streams a partial, then waits at the gate until the Stop is dispatched; a cancel
  // whose route waits for this terminal settlement reads the "completed" state.
  console.log(JSON.stringify({ type: "text", text: "late partial", timestamp: 2 }));
  await waitGate();
  console.log(JSON.stringify({ type: "result", session_id: "sess-stop-race", exit_code: 0, text: "late partial", tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
} else {
  console.log(JSON.stringify({ type: "text", text: "echo: " + message, timestamp: 2 }));
  console.log(JSON.stringify({ type: "result", session_id: "sess-stop-race", exit_code: 0, text: "echo: " + message, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
}
`,
  );
  chmodSync(fakeHermes, 0o755);
  state = createState(
    loadConfig({
      CO_WORKSPACE_HOST: "127.0.0.1",
      CO_WORKSPACE_PORT: "0",
      CO_WORKSPACE_DATA_DIR: dataDir,
      CO_WORKSPACE_WORKSPACE_DIR: workspaceDir,
      CO_WORKSPACE_VARIANTS: "co-architect",
      CO_WORKSPACE_LOGIN_REQUIRED: "true",
      CO_WORKSPACE_CSRF_REQUIRED: "true",
      CO_WORKSPACE_WEB_UI: "modular",
      CO_WORKSPACE_BROWSER_RECONNECT: "true", // recovery scenario: eligible-run reconnect headers
      CO_WORKSPACE_TENANT_MAX_TURNS: "100",
      CO_WORKSPACE_TENANT_MAX_TOKENS: "100000",
      CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "200000",
      HERMES_BIN: fakeHermes,
      HERMES_BIN_PREFIX: "bun",
      CO_WORKSPACE_HERMES_SEED_HOME: seedHome,
    }),
  );
  server = createServer(state);
  baseUrl = `http://127.0.0.1:${server.port}`;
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
  for (const dir of ROOTS) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function cookieFor(loginId: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId, password }),
    redirect: "manual",
  });
  expect(res.status).toBe(200);
  const raw = (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  expect(raw).toContain("gw_session=");
  return raw;
}

const maybe = test.skipIf(!chromium);

async function clickStop(page: import("playwright").Page): Promise<void> {
  await page.locator(".ws-stop").click({ timeout: 10_000 });
}

async function freshPage(user: { loginId: string; password: string }): Promise<{
  browser: import("playwright").Browser;
  page: import("playwright").Page;
  errors: string[];
}> {
  const browser = await chromium!.launch(browserLaunchOpts!);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
  const cookie = await cookieFor(user.loginId, user.password);
  await ctx.addCookies([{ name: "gw_session", value: cookie.slice("gw_session=".length), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return { browser, page, errors };
}

async function bootAndSelect(page: import("playwright").Page, teamName: string): Promise<void> {
  await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.ws-send", { timeout: 15_000 });
  await page.locator(".ws-list li").filter({ hasText: teamName }).locator("button.ws-row").click();
  await page.waitForFunction(
    (n) => document.querySelector(".ws-header .pname")?.textContent?.includes(n as string),
    teamName,
    { timeout: 10_000 },
  );
  await page.waitForFunction(() => {
    const send = document.querySelector("button.ws-send") as HTMLButtonElement | null;
    const input = document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null;
    return Boolean(send && input && !send.disabled && !input.disabled);
  }, undefined, { timeout: 10_000 });
}

describe("stop/cancel race — browser scenarios (real Chrome/Chromium; skips without a browser)", () => {
  maybe("1. held successful ack: nonzero exit lands first, settled 'cancelled' ack renders Stopped (never Failed)", async () => {
    const user = await seedUser("stop-race-held", "Stop Race Held Team");
    const { browser, page, errors } = await freshPage(user);
    try {
      await bootAndSelect(page, "Stop Race Held Team");
      let cancelCount = 0;
      page.on("request", (r) => {
        if (r.method() === "POST" && r.url().includes("/runs/") && r.url().endsWith("/cancel")) cancelCount++;
      });
      // Deterministic success race: fetch the REAL cancel response (the server kills the
      // runtime and settles "cancelled") but HOLD it — the killed runtime's terminal SSE
      // frame reaches the browser while the ack is still in flight.
      let held: { route: import("playwright").Route; response: import("playwright").Response } | null = null;
      await page.route("**/runs/*/cancel", async (route) => {
        const response = await route.fetch();
        held = { route, response };
      });
      await page.locator(".ws-composer textarea").fill(`HOLD please GATE=${user.tenantId}`);
      await page.locator("button.ws-send").click();
      await page.waitForSelector(".ws-stop:not(.ws-hidden)", { timeout: 10_000 });
      await clickStop(page);
      // Wait for the real response to be observed (and held) before the interim window.
      const deadline = Date.now() + 10_000;
      while (!held && Date.now() < deadline) await Bun.sleep(25);
      expect(held).not.toBeNull();
      // Bounded observation of the held window: the terminal exit is landing but NO
      // terminal label may exist yet (neither Stopped nor Failed), and exactly ONE
      // cancel request was sent.
      await Bun.sleep(400);
      const interimTurnState = await page.evaluate(
        () => ([...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined)?.dataset.turnState ?? "",
      );
      const interimLog = await page.locator(".ws-log").textContent();
      expect(interimLog).not.toContain("Stopped");
      expect(interimLog).not.toContain("Failed");
      expect(interimTurnState).not.toBe("stopped");
      expect(interimTurnState).not.toBe("error");
      expect(cancelCount).toBe(1); // one run-scoped Stop request, never resent
      // Release the EXACT matching response: the settled authoritative ack renders Stopped.
      await held!.route.fulfill({ response: held!.response });
      await page.waitForFunction(() => document.body.textContent?.includes("Stopped") ?? false, undefined, { timeout: 10_000 });
      const logText = await page.locator(".ws-log").textContent();
      expect(logText).toContain(PARTIAL); // delivered bytes preserved
      expect(logText).not.toContain("Failed"); // no optimistic failure, no held-label mispaint
      expect(errors).toEqual([]);
    } finally {
      releaseGate(user.tenantId);
      await browser.close();
    }
  }, 30_000);

  maybe("2. rejected cancel + independent terminal: truthful Failed, never Stopped", async () => {
    const user = await seedUser("stop-race-reject", "Stop Race Reject Team");
    const { browser, page, errors } = await freshPage(user);
    try {
      await bootAndSelect(page, "Stop Race Reject Team");
      // Reject the Stop: cancellation FAILED — the runtime later exits non-zero on its own.
      await page.route("**/runs/*/cancel", (route) =>
        route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "forbidden" }) }),
      );
      await page.locator(".ws-composer textarea").fill(`FAIL-EXIT now GATE=${user.tenantId}`);
      await page.locator("button.ws-send").click();
      await page.waitForSelector(".ws-stop:not(.ws-hidden)", { timeout: 10_000 });
      const cancelRejected = page.waitForResponse(
        (r) => r.request().method() === "POST" && r.url().includes("/runs/") && r.url().endsWith("/cancel"),
        { timeout: 10_000 },
      );
      await clickStop(page);
      expect((await cancelRejected).status()).toBe(403);
      // Observable barrier: wait until the rejected cancel has actually settled in the UI
      // before releasing the runtime's own independent nonzero terminal exit.
      await page.waitForFunction(
        () => [...document.querySelectorAll('[role="status"]')].some((n) => (n.textContent ?? "").includes("forbidden")),
        undefined,
        { timeout: 10_000 },
      );
      releaseGate(user.tenantId);
      // The runtime's own nonzero exit settles the held label truthfully.
      await page.waitForFunction(() => (document.body.textContent ?? "").includes("Failed — exit code 1"), undefined, { timeout: 15_000 });
      const logText = await page.locator(".ws-log").textContent();
      expect(logText).toContain(PARTIAL); // partial output preserved
      expect(logText).not.toContain("Stopped"); // rejected cancel never claims a stop
      expect(errors).toEqual([]);
    } finally {
      releaseGate(user.tenantId);
      await browser.close();
    }
  }, 30_000);

  maybe("3. cancel too late — server payload 'failed': held label settles truthful from the payload", async () => {
    const user = await seedUser("stop-race-late", "Stop Race Late Team");
    const { browser, page, errors } = await freshPage(user);
    try {
      await bootAndSelect(page, "Stop Race Late Team");
      // The cancel registers only AFTER the runtime's own non-zero exit: the route waits
      // for the server run to settle, then releases the real response ("failed") verbatim.
      let settledBeforeCancel: string | null = null;
      let cancelPayloadState: string | undefined;
      await page.route("**/runs/*/cancel", async (route) => {
        try {
          settledBeforeCancel = (await waitForRunSettled(user.tenantId)).state;
          const response = await route.fetch();
          cancelPayloadState = ((await response.json()) as { state?: string }).state;
          await route.fulfill({ response });
        } catch {
          /* the scenario ended while the delayed registration was pending */
        }
      });
      await page.locator(".ws-composer textarea").fill(`FAIL-EXIT soon GATE=${user.tenantId}`);
      await page.locator("button.ws-send").click();
      await page.waitForSelector(".ws-stop:not(.ws-hidden)", { timeout: 10_000 });
      await clickStop(page);
      releaseGate(user.tenantId);
      await page.waitForFunction(() => (document.body.textContent ?? "").includes("Failed — exit code 1"), undefined, { timeout: 15_000 });
      expect(settledBeforeCancel).toBe("failed");
      expect(cancelPayloadState).toBe("failed");
      const logText = await page.locator(".ws-log").textContent();
      expect(logText).toContain(PARTIAL);
      expect(logText).not.toContain("Stopped");
      expect(errors).toEqual([]);
    } finally {
      releaseGate(user.tenantId);
      await browser.close();
    }
  }, 30_000);

  maybe("4. matching payload but run already COMPLETED: completion wins, no Stopped overwrite", async () => {
    const user = await seedUser("stop-race-done", "Stop Race Completed Team");
    const { browser, page, errors } = await freshPage(user);
    try {
      await bootAndSelect(page, "Stop Race Completed Team");
      // The cancel registers only after the runtime already finished successfully — the
      // route waits for the settled run, then releases the real "completed" payload.
      let settledBeforeCancel: string | null = null;
      let cancelPayloadState: string | undefined;
      await page.route("**/runs/*/cancel", async (route) => {
        try {
          settledBeforeCancel = (await waitForRunSettled(user.tenantId)).state;
          const response = await route.fetch();
          cancelPayloadState = ((await response.json()) as { state?: string }).state;
          await route.fulfill({ response });
        } catch {
          /* the scenario ended while the delayed registration was pending */
        }
      });
      await page.locator(".ws-composer textarea").fill(`LATE-DONE now GATE=${user.tenantId}`);
      await page.locator("button.ws-send").click();
      await page.waitForSelector(".ws-stop:not(.ws-hidden)", { timeout: 10_000 });
      await clickStop(page);
      releaseGate(user.tenantId);
      // The genuine completion renders normally (answer + Copy offered).
      await page.waitForSelector(".ws-copy-answer", { timeout: 15_000 });
      expect(settledBeforeCancel).toBe("completed"); // completed before the cancel ack
      expect(cancelPayloadState).toBe("completed");
      const logText = await page.locator(".ws-log").textContent();
      expect(logText).toContain("late partial");
      expect(logText).not.toContain("Stopped"); // a completed run is never Stopped
      expect(logText).not.toContain("Failed");
      expect(errors).toEqual([]);
    } finally {
      releaseGate(user.tenantId);
      await browser.close();
    }
  }, 30_000);

  maybe("5. malformed payload (missing runId + state): run continues, normal completion preserved, no Stopped", async () => {
    const user = await seedUser("stop-race-malformed", "Stop Race Malformed Team");
    const { browser, page, errors } = await freshPage(user);
    try {
      await bootAndSelect(page, "Stop Race Malformed Team");
      // 200 with an EMPTY payload: nothing authoritative — the run was never stopped and
      // completes normally on its own.
      await page.route("**/runs/*/cancel", (route) =>
        route.fulfill({ status: 200, contentType: "application/json", body: "{}" }),
      );
      await page.locator(".ws-composer textarea").fill(`HOLD malformed GATE=${user.tenantId}`);
      await page.locator("button.ws-send").click();
      await page.waitForSelector(".ws-stop:not(.ws-hidden)", { timeout: 10_000 });
      await clickStop(page);
      await page.waitForFunction(
        () => {
          const stop = document.querySelector("button.ws-stop") as HTMLButtonElement | null;
          return Boolean(stop && !stop.disabled);
        },
        undefined,
        { timeout: 10_000 },
      );
      releaseGate(user.tenantId);
      await page.waitForSelector(".ws-copy-answer", { timeout: 15_000 }); // completes on its own
      const logText = await page.locator(".ws-log").textContent();
      expect(logText).toContain(PARTIAL);
      expect(logText).not.toContain("Stopped");
      expect(logText).not.toContain("Failed");
      expect(errors).toEqual([]);
    } finally {
      releaseGate(user.tenantId);
      await browser.close();
    }
  }, 30_000);

  maybe("6. mismatched payload runId: never trusted, run completes normally, no Stopped", async () => {
    const user = await seedUser("stop-race-mismatch", "Stop Race Mismatch Team");
    const { browser, page, errors } = await freshPage(user);
    try {
      await bootAndSelect(page, "Stop Race Mismatch Team");
      await page.route("**/runs/*/cancel", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ runId: "run-other-transaction", state: "cancelled" }),
        }),
      );
      await page.locator(".ws-composer textarea").fill(`HOLD mismatch GATE=${user.tenantId}`);
      await page.locator("button.ws-send").click();
      await page.waitForSelector(".ws-stop:not(.ws-hidden)", { timeout: 10_000 });
      await clickStop(page);
      await page.waitForFunction(
        () => {
          const stop = document.querySelector("button.ws-stop") as HTMLButtonElement | null;
          return Boolean(stop && !stop.disabled);
        },
        undefined,
        { timeout: 10_000 },
      );
      releaseGate(user.tenantId);
      await page.waitForSelector(".ws-copy-answer", { timeout: 15_000 });
      const logText = await page.locator(".ws-log").textContent();
      expect(logText).toContain(PARTIAL);
      expect(logText).not.toContain("Stopped"); // a mismatched id never authorizes the paint
      expect(errors).toEqual([]);
    } finally {
      releaseGate(user.tenantId);
      await browser.close();
    }
  }, 30_000);

  maybe("7. recovery + noncancel outcome (payload completed): never Stopped, no hung busy, prompt restored", async () => {
    const user = await seedUser("stop-race-rc", "Stop Race Recovery Team");
    const { browser, page, errors } = await freshPage(user);
    try {
      await bootAndSelect(page, "Stop Race Recovery Team");
      const PROMPT = "HOLD recovery probe";
      // Hand-built eligible stream: reconnect-capable headers (runId + reconnect flag),
      // a partial delta, then EOF WITHOUT a terminal frame → transport loss → recovery.
      // SSE frames are delimited by BLANK lines (\n\n) — a single \n merges them into
      // one unparseable frame.
      const sseBody = [
        `data: ${JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-rc", timestamp: 1 })}`,
        `data: ${JSON.stringify({ type: "text", text: PARTIAL, timestamp: 2 })}`,
        "",
      ].join("\n\n");
      await page.route("**/tenants/*/chat", (route) =>
        route.fulfill({
          status: 200,
          headers: { "content-type": "text/event-stream", "x-run-id": "run-rc-fixture-1", "x-co-workspace-reconnect": "1" },
          body: sseBody,
        }),
      );
      // Keep the recovery window deterministically open: the poll reads a live run.
      await page.route("**/runs/*/recovery", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ runId: "run-rc-fixture-1", state: "running" }),
        }),
      );
      await page.locator(".ws-composer textarea").fill(PROMPT);
      await page.locator("button.ws-send").click();
      await page.waitForFunction((p) => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").includes(p), PARTIAL, { timeout: 10_000 });
      await page.waitForFunction(
        () => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"),
        undefined,
        { timeout: 10_000 },
      );
      // Stop during recovery; the fulfilled cancel payload matches the runId but reports
      // "completed" — NON-authoritative: never Stopped, explicit recovery truth instead.
      await page.route("**/runs/*/cancel", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ runId: "run-rc-fixture-1", state: "completed" }),
        }),
      );
      await clickStop(page);
      await page.waitForFunction(
        () => ([...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined)?.dataset.turnState === "disconnected",
        undefined,
        { timeout: 10_000 },
      );
      const logText = await page.locator(".ws-log").textContent();
      expect(logText).not.toContain("Stopped"); // never painted or announced
      expect(logText).toContain(PARTIAL); // partial output preserved
      expect(await page.locator(".ws-composer textarea").inputValue()).toBe(PROMPT); // prompt restored
      expect(await page.locator("button.ws-send").isDisabled()).toBe(false); // no hung busy
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 40_000);

  maybe("8. EOF-before-ack (no terminal frame): authoritative matching ack reconciles the bubble to Stopped without hung busy", async () => {
    const user = await seedUser("stop-race-eof", "Stop Race Eof Team");
    const { browser, page, errors } = await freshPage(user);
    try {
      await bootAndSelect(page, "Stop Race Eof Team");
      // Queued/streaming cancellation whose SSE closes WITHOUT any terminal frame before
      // the ack: the closure alone must not swallow the exact matching cancelled proof.
      const sseBody = [
        `data: ${JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-eof", timestamp: 1 })}`,
        `data: ${JSON.stringify({ type: "text", text: PARTIAL, timestamp: 2 })}`,
        "",
      ].join("\n\n");
      await page.route("**/tenants/*/chat", (route) =>
        route.fulfill({
          status: 200,
          headers: { "content-type": "text/event-stream", "x-run-id": "run-eof-fixture-1", "x-co-workspace-reconnect": "1" },
          body: sseBody,
        }),
      );
      // Keep the recovery window open until the Stop lands (deterministic hold).
      await page.route("**/runs/*/recovery", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ runId: "run-eof-fixture-1", state: "running" }),
        }),
      );
      await page.locator(".ws-composer textarea").fill("HOLD eof probe");
      await page.locator("button.ws-send").click();
      await page.waitForFunction(
        () => ([...document.querySelectorAll(".ws-msg.assistant")].pop()?.querySelector(".state")?.textContent ?? "").includes("Reconnecting"),
        undefined,
        { timeout: 10_000 },
      );
      // AUTHORITATIVE ack (matching runId + "cancelled") released while the stream is
      // already EOF'd into recovery: reconcile the bubble to Stopped, release controls.
      await page.route("**/runs/*/cancel", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ runId: "run-eof-fixture-1", state: "cancelled" }),
        }),
      );
      await clickStop(page);
      await page.waitForFunction(
        () => ([...document.querySelectorAll(".ws-msg.assistant")].pop() as HTMLElement | undefined)?.dataset.turnState === "stopped",
        undefined,
        { timeout: 10_000 },
      );
      const logText = await page.locator(".ws-log").textContent();
      expect(logText).toContain("Stopped"); // exact matching cancelled proof reconciled
      expect(logText).not.toContain("Disconnected"); // the closure did not swallow the proof
      expect(logText).toContain(PARTIAL); // delivered bytes preserved
      expect(await page.locator("button.ws-send").isDisabled()).toBe(false); // no hung busy
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 40_000);
});
