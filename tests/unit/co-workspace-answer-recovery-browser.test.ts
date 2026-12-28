/**
 * Answer presentation + explicit recovery browser E2E (usability design
 * docs/designs/2026-12-27-co-workspace-usability-acceptance-design.md, delivery order 2
 * "Show the answer and support recovery"). Real Chromium via Playwright over an
 * in-process gateway (mkdtemp fixtures, fake Hermes). No exploit tests, no live data.
 * Skips (does not fail) when no Chromium/Chrome binary is available.
 *
 * Fixture rule (same as co-workspace-team-switch-browser.test.ts): every scenario seeds
 * its OWN user with unique tenant ids — the registry is keyed by tenantId, so shared ids
 * would merge two users into one team and share its turns.
 *
 * Covered:
 *   - result-only turn (no text deltas, exit 0): the terminal finalText paints the
 *     answer EXACTLY once (no duplicate), no failure label, and Copy puts the exact
 *     answer on the clipboard;
 *   - non-zero exit (exitCode 3) after a text delta: the partial output is preserved,
 *     the exit is reflected ("Failed — exit code 3", never "complete"), the original
 *     prompt is restored into the composer for review, nothing auto-resends, and an
 *     explicit submit dispatches a new turn.
 *
 * The static describe below runs even without a browser: it pins the chat.js source
 * contracts the timing-sensitive paths rely on.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SERVICE = join(import.meta.dir, "..", "..", "services", "co-workspace");
const chat = () => readFileSync(join(SERVICE, "web", "ws", "chat.js"), "utf8");
const frames = () => readFileSync(join(SERVICE, "web", "ws", "sse-frames.js"), "utf8");
const i18n = () => readFileSync(join(SERVICE, "web", "i18n.js"), "utf8");

describe("answer presentation + recovery — source contracts (no DOM needed)", () => {
  test("a result-only terminal frame paints finalText exactly when nothing streamed", () => {
    const src = chat();
    // Fallback fires only on an EMPTY fullText and a non-empty string payload — and
    // NEVER on a turn the user already stopped (no new bytes after an explicit Stop,
    // Terra review): the text-delta stop guard and the fallback stop guard match.
    expect(src).toContain('if (turn.state !== "stopped" && !fullText && typeof p.finalText === "string" && p.finalText) {');
    // ...assigns the captured text (so voice/teardown see the same answer)...
    expect(src).toContain("fullText = p.finalText;");
    // ...and paints through the single body painter (no second append path).
    expect(src.match(/paintBody\(bubble, fullText\);/g)!.length).toBeGreaterThanOrEqual(2);
  });

  test("a turn WITH streamed deltas never appends or overwrites with finalText", () => {
    const src = chat();
    // The fallback is guarded by !fullText (plus the stopped guard) — with deltas
    // present the terminal text is ignored (the duplicate guard). The delta path keeps
    // its own accumulation.
    const fallbackIdx = src.indexOf('if (turn.state !== "stopped" && !fullText && typeof p.finalText === "string" && p.finalText) {');
    const deltaIdx = src.indexOf("fullText += p.text;");
    expect(fallbackIdx).toBeGreaterThan(-1);
    expect(deltaIdx).toBeGreaterThan(-1);
  });

  test("a non-zero exitCode reflects failure, preserves partial output, and cannot complete", () => {
    const src = chat();
    expect(src).toContain("} else if (p.exitCode !== 0) {");
    expect(src).toContain('transition("failedExit");');
    expect(src).toContain('tr("workspace.stateFailedExit", { code: String(p.exitCode) })');
    // failedExit only paints when the transition actually landed on error — a turn the
    // user already cancelled keeps its Stopped label.
    expect(src).toContain('if (turn.state === "error") {');
    expect(frames()).toContain('case "failedExit":');
  });

  test("null/missing exitCode is outcome-UNKNOWN — never Number(null) success", () => {
    const src = chat();
    // Terra review: exitCode is number|null. The strict type check comes FIRST, the
    // unknown branch maps to the outcome-unknown interrupted path (same as an
    // unterminated stream), and no numeric coercion of a possibly-null value remains.
    expect(src).toContain('if (p.exitCode === null || p.exitCode === undefined || typeof p.exitCode !== "number") {');
    const unknownIdx = src.indexOf('if (p.exitCode === null || p.exitCode === undefined || typeof p.exitCode !== "number") {');
    const failedIdx = src.indexOf("} else if (p.exitCode !== 0) {", unknownIdx);
    expect(failedIdx).toBeGreaterThan(unknownIdx); // unknown checked before non-zero
    expect(src.slice(unknownIdx, failedIdx)).toContain('transition("disconnected");');
    expect(src).not.toContain("Number(p.exitCode)");
    expect(src).not.toContain("Number(undefined)");
  });

  test("Copy binds the completed text at completion time and announces failure", () => {
    const src = chat();
    expect(src).toContain("function addCopyAnswer(bubble, text) {");
    expect(src).toContain("await navigator.clipboard.writeText(text);");
    // Copy is offered only for completed turns with text, in the owner branch.
    expect(src).toContain('if (turn.state === "complete") {');
    expect(src).toContain("if (fullText) addCopyAnswer(bubble, fullText);");
    expect(src).toContain('app.say(tr("common.requestFailed"));');
  });

  test("explicit recovery restores the original prompt; nothing auto-resends", () => {
    const src = chat();
    // Restore happens ONLY for unsuccessful outcomes, only in the owner branch, and
    // never clobbers a draft the user may have started.
    expect(src).toContain("if (!inputEl.value) inputEl.value = message;");
    // Reconnect explicit-recovery fallback: finishRecoveredTurn's restore sits INSIDE the
    // owner guard (`if (activeTurn === turn) {`) — never for a detached/stale turn.
    const fnStart = src.indexOf("const finishRecoveredTurn =");
    expect(fnStart).toBeGreaterThan(-1);
    const fnEnd = src.indexOf("const explicitRecoveryOutcome =", fnStart);
    expect(fnEnd).toBeGreaterThan(fnStart);
    const fn = src.slice(fnStart, fnEnd);
    const ownerIdx = fn.indexOf("if (activeTurn === turn) {");
    expect(ownerIdx).toBeGreaterThan(-1);
    const restoreIdx = fn.indexOf("if (!inputEl.value) inputEl.value = message;");
    expect(restoreIdx).toBeGreaterThan(ownerIdx);
    expect(fn.slice(ownerIdx, restoreIdx)).toContain("activeTurn = null;");
    // explicitRecoveryOutcome only delegates to finishRecoveredTurn (no separate restore
    // and no submit/POST in this fallback branch).
    const expEnd = src.indexOf("const beginTurnRecovery =", fnEnd);
    expect(expEnd).toBeGreaterThan(fnEnd);
    const explicitBranch = src.slice(fnEnd, expEnd);
    expect(explicitBranch).not.toContain("inputEl.value = message");
    expect(explicitBranch).not.toContain("send(");
    // The normal (non-reconnect) fallback branch restores inside the owner branch of the
    // turn's finally (existing behavior).
    const finallyIdx = src.indexOf("} finally {", src.indexOf("const handle = (frame) =>"));
    expect(finallyIdx).toBeGreaterThan(-1);
    const finallyOwner = src.indexOf("if (activeTurn === turn) {", finallyIdx);
    const finallyRestore = src.indexOf("if (!inputEl.value) inputEl.value = message;", finallyOwner);
    expect(finallyOwner).toBeGreaterThan(finallyIdx);
    expect(finallyRestore).toBeGreaterThan(finallyOwner);
    // The submit path stays the only dispatch trigger (explicit resend).
    expect(src).toContain("if (sendBtn.disabled) return;\n    void send(inputEl.value);");
  });

  test("voice-first interruptions reveal the buffered partial output and keep the outcome label", () => {
    const src = chat();
    // Review fix 1: voice-first holds text back while streaming; the interrupted branch
    // must reveal whatever buffered partial output arrived before standing voice down.
    expect(src).toContain("if (voiceFirst && fullText) {");
    // paintBody clears the state span — the outcome label is re-applied after the reveal.
    expect(src).toContain("const outcomeLabel = bubble.querySelector(\".state\")?.textContent ?? \"\";");
    expect(src).toContain("paintBody(bubble, fullText);\n            if (outcomeLabel) appendState(bubble, outcomeLabel);");
    // The reveal sits in the interrupted (non-complete) branch, before the voice stand-down.
    const branchIdx = src.indexOf("if (voiceFirst && fullText) {");
    const interruptedIdx = src.indexOf("app.voice?.onTurnInterrupted?.();", branchIdx);
    expect(interruptedIdx).toBeGreaterThan(branchIdx);
  });

  test("copy success is announced through the live status region and the accessible name", () => {
    const src = chat();
    // Review fix 3: the fixed status element is role=status aria-live=polite.
    expect(src).toContain("app.say(tr(\"workspace.copied\"));");
    expect(src).toContain('btn.setAttribute("aria-label", tr("workspace.copied"));');
  });

  test("the disconnected status teaches outcome-unknown + deliberate retry + attachment reselect in ALL locales", () => {
    const src = i18n();
    const values = [...src.matchAll(/"workspace\.stateDisconnected": "([^"]+)"/g)].map((m) => m[1]!);
    expect(values).toHaveLength(4); // en, ko, ja, es
    for (const value of values) {
      // Outcome unknown — the request MAY have acted (never claim "not sent").
      expect(value).not.toMatch(/not sent|전송되지 않았습니다|未送信|no enviado/i);
      // Deliberate retry + consumed-attachment reselect guidance.
      expect(value).toMatch(/deliberate|신중히|意図して|deliberada/i);
      expect(value).toMatch(/attachments|첨부 파일|添付ファイル|adjuntos/i);
    }
  });
});

// ── browser scenarios ──────────────────────────────────────────────────────────

import { afterAll, beforeAll } from "bun:test";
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

const ANSWER = "Result-only answer 42: fixture capital is Hanriver.";
const PARTIAL = "partial output before the crash";

/** One fresh, independent fixture user per scenario: login + N owned teams. */
type FixtureUser = { loginId: string; password: string; principal: string; tenantIds: string[] };
async function seedUser(teams: Array<[string, string]>): Promise<FixtureUser> {
  const n = ++userSeq;
  const loginId = `recovery-user-${n}`;
  const password = `browser-password-${n}`;
  const user = state.users.createUser({
    email: `${loginId}@recovery-browser.test`,
    name: `Recovery User ${n}`,
    password,
    role: "user",
  })!;
  const principal = user.principal;
  const tenantIds: string[] = [];
  for (const [base, name] of teams) {
    const tenantId = `${base}-u${n}`;
    const tenantFolder = join(dataDirCache, "storage", principal, tenantId);
    const projectDir = join(tenantFolder, "project");
    const hermesHome = join(tenantFolder, "hermes-home");
    mkdirSync(projectDir, { recursive: true });
    mkdirSync(hermesHome, { recursive: true });
    state.registry.upsert({
      tenantId,
      variant: "co-architect",
      status: "ready",
      createdAt: new Date().toISOString(),
      projectDir,
      hermesHome,
      sessions: 0,
      inputTokens: 0,
      outputTokens: 0,
      ownerPrincipal: principal,
      name,
    });
    tenantIds.push(tenantId);
  }
  return { loginId, password, principal, tenantIds };
}

beforeAll(async () => {
  if (!chromium) return;
  const root = mkdtempSync(join(tmpdir(), "gw-answer-recovery-"));
  ROOTS.push(root);
  const dataDir = join(root, "data");
  dataDirCache = dataDir;
  const workspaceDir = join(root, "ws");
  const seedHome = join(root, "seed");
  const binDir = join(root, "bin");
  mkdirSync(workspaceDir, { recursive: true });
  mkdirSync(seedHome, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  const fakeHermes = join(binDir, "fake-hermes.ts");
  writeFileSync(
    fakeHermes,
    `const input = await Bun.stdin.text();
// The gateway prepends the ADR-0098 addendum + "---" to a fresh tenant's FIRST message;
// the user's message is everything after the last marker.
const marker = input.lastIndexOf("---");
const message = marker >= 0 ? input.slice(marker + 3).trim() : input.slice(0, 40);
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-recovery", timestamp: 1 }));
if (message.includes("SLOW")) await Bun.sleep(1500);
if (message.includes("RESULT-ONLY")) {
  // Result-only runtime: no text deltas at all — only the terminal envelope carries
  // the answer (usability design: "See a result-only answer once").
  console.log(JSON.stringify({ type: "result", session_id: "sess-recovery", exit_code: 0, text: ${JSON.stringify(ANSWER)}, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
} else if (message.includes("FAIL-EXIT")) {
  // Streamed partial output, then an unsuccessful exit (delivery order 2: "Reflect
  // unsuccessful exits and preserve partial output"). The gateway reports the PROCESS
  // exit code in the terminal frame, so the fake must actually exit non-zero.
  console.log(JSON.stringify({ type: "text", text: ${JSON.stringify(PARTIAL)}, timestamp: 2 }));
  console.log(JSON.stringify({ type: "result", session_id: "sess-recovery", exit_code: 3, text: ${JSON.stringify(PARTIAL)}, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
  process.exit(3);
} else {
  console.log(JSON.stringify({ type: "text", text: "echo: " + message, timestamp: 2 }));
  console.log(JSON.stringify({ type: "result", session_id: "sess-recovery", exit_code: 0, text: "echo: " + message, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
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

async function freshContextPage(user: FixtureUser, opts: { initScripts?: Array<() => void> } = {}): Promise<{
  browser: import("playwright").Browser;
  page: import("playwright").Page;
  errors: string[];
}> {
  const browser = await chromium!.launch(browserLaunchOpts!);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
  for (const script of opts.initScripts ?? []) await ctx.addInitScript(script);
  const cookie = await cookieFor(user.loginId, user.password);
  await ctx.addCookies([{ name: "gw_session", value: cookie.slice("gw_session=".length), domain: "127.0.0.1", path: "/" }]);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseUrl });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return { browser, page, errors };
}

/** Status line is the mount-global announcement surface (`app.say`, role=status). */
const statusLine = (page: import("playwright").Page) => page.locator('div.ws-note[role="status"]');

async function selectTeam(page: import("playwright").Page, name: string): Promise<void> {
  await page.locator(".ws-list li").filter({ hasText: name }).locator("button.ws-row").click();
  await page.waitForFunction(
    (n) => document.querySelector(".ws-header .pname")?.textContent?.includes(n as string),
    name,
    { timeout: 10_000 },
  );
}

async function composerReady(page: import("playwright").Page): Promise<void> {
  await page.waitForFunction(() => {
    const send = document.querySelector("button.ws-send") as HTMLButtonElement | null;
    const input = document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null;
    return Boolean(send && input && !send.disabled && !input.disabled);
  }, undefined, { timeout: 10_000 });
}

async function sendPrompt(page: import("playwright").Page, message: string): Promise<void> {
  await page.locator(".ws-composer textarea").fill(message);
  await page.locator("button.ws-send").click();
}

async function waitForTurnCount(tenantId: string, count: number): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if ((state!.turns.list(tenantId)?.length ?? 0) >= count) return;
    await Bun.sleep(50);
  }
  throw new Error(`turn count ${count} for ${tenantId} was never reached`);
}

describe("answer presentation + recovery browser E2E (real Chromium; skips without a browser)", () => {
  maybe("a result-only answer paints once, without a failure label, and Copy carries the exact answer", async () => {
    const user = await seedUser([["recovery-readonly", "Result-Only Team"]]);
    const { browser, page, errors } = await freshContextPage(user);
    try {
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Result-Only Team");
      await composerReady(page);

      await sendPrompt(page, "RESULT-ONLY give me the fact");
      // The copy button appears at completion — the answer is on screen by then.
      await page.waitForSelector(".ws-copy-answer", { timeout: 15_000 });

      const logText = await page.locator(".ws-log").textContent();
      const occurrences = logText.split(ANSWER).length - 1;
      expect(occurrences).toBe(1); // result-only answer visible exactly once
      expect(logText).not.toContain("Failed — exit code"); // exit 0 is a success
      expect(logText).not.toContain("Interrupted");

      // Copy binds the completed text at completion time.
      await page.locator(".ws-copy-answer").click();
      await page.waitForFunction(
        (expected) => navigator.clipboard.readText().then((t) => t === expected),
        ANSWER,
        { timeout: 5_000 },
      );
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ANSWER);
      // Success is announced ACCESSIBLY: the fixed live status region (role=status,
      // aria-live=polite) says so, and the button's accessible name updates.
      expect(await statusLine(page).textContent()).toBe("Copied");
      expect(await page.locator(".ws-copy-answer").textContent()).toBe("Copied");
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);

  maybe("a non-zero exit preserves partial output, reflects the exit, and restores the prompt for explicit resend", async () => {
    const user = await seedUser([["recovery-failed", "Failed-Exit Team"]]);
    const tenantId = user.tenantIds[0]!;
    const { browser, page, errors } = await freshContextPage(user);
    try {
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Failed-Exit Team");
      await composerReady(page);

      await sendPrompt(page, "FAIL-EXIT turn");
      await waitForTurnCount(tenantId, 1);
      await page.waitForFunction(
        () => document.querySelector(".ws-log")?.textContent?.includes("Failed — exit code 3"),
        undefined,
        { timeout: 15_000 },
      );

      const logText = await page.locator(".ws-log").textContent();
      expect(logText).toContain(PARTIAL); // partial output preserved
      expect(logText.split(PARTIAL).length - 1).toBe(1); // …and not duplicated by finalText
      expect(logText).not.toContain("Copy answer"); // failed answer offers no Copy
      await composerReady(page); // the failure did not strand the composer

      // Explicit recovery: the original prompt is back in the composer for review…
      const restored = await page.locator(".ws-composer textarea").inputValue();
      expect(restored).toBe("FAIL-EXIT turn");
      // …and nothing auto-resends: the turn count stays at 1 without user action.
      await Bun.sleep(1_200);
      expect((state!.turns.list(tenantId)?.length ?? 0)).toBe(1);

      // Explicit submission dispatches a NEW turn (the restored draft sends as-is).
      await page.locator("button.ws-send").click();
      await waitForTurnCount(tenantId, 2);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);

  maybe("a voice-first interrupted turn paints the buffered partial output, keeps the outcome label, and stands voice down", async () => {
    const user = await seedUser([["recovery-voice", "Voice-First Team"]]);
    const tenantId = user.tenantIds[0]!;
    const { browser, page, errors } = await freshContextPage(user, {
      initScripts: [
        // Stub the TTS stack deterministically: the voice orb becomes available (the
        // support probe just needs a truthy speechSynthesis), utterances "end"
        // immediately, and a probe records what the loop did.
        () => {
          const probe = { speakCalls: [] as string[], cancelCalls: 0 };
          class FakeUtterance {
            text: string;
            constructor(text: string) {
              this.text = text;
            }
          }
          (window as unknown as Record<string, unknown>).speechSynthesis = {
            cancel: () => {
              probe.cancelCalls++;
            },
            speak: (u: { text: string; onend?: () => void }) => {
              probe.speakCalls.push(u.text);
              setTimeout(() => u.onend?.(), 0);
            },
            resume: () => {},
          };
          (window as unknown as Record<string, unknown>).SpeechSynthesisUtterance = FakeUtterance;
          (window as unknown as Record<string, unknown>).__voiceProbe = probe;
          localStorage.setItem("gw-voice-enabled", "1");
        },
      ],
    });
    try {
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Voice-First Team");
      await composerReady(page);

      // Enter voice conversation mode: the orb appears (enabled + supported) and arms
      // voice-first presentation for the next dispatch.
      await page.waitForSelector(".ws-voice-orb:not(.ws-hidden)", { timeout: 10_000 });
      await page.locator(".ws-voice-orb").click();
      await page.waitForFunction(
        () => (document.querySelector(".ws-voice-orb") as HTMLElement | null)?.getAttribute("aria-pressed") === "true",
        undefined,
        { timeout: 5_000 },
      );

      // FAIL-EXIT hermes: a text delta streams (buffered, NOT painted in voice-first),
      // then the turn ends with exit code 3 — an interrupted, unsuccessful outcome.
      await sendPrompt(page, "FAIL-EXIT turn");
      await waitForTurnCount(tenantId, 1);
      await page.waitForFunction(
        () => document.querySelector(".ws-log")?.textContent?.includes("Failed — exit code 3"),
        undefined,
        { timeout: 15_000 },
      );

      // THE FIX: the buffered partial output is REVEALED in voice-first mode too
      // (pre-fix it stayed hidden until a successful completion spoke it).
      const bodyText = await page.locator('.ws-msg.assistant [class="body"]').first().textContent();
      expect(bodyText).toContain(PARTIAL);
      // The outcome label survives the reveal (paintBody clears the state span).
      expect(await page.locator('.ws-msg.assistant .state').first().textContent()).toBe("Failed — exit code 3");
      // Explicit recovery still applies in voice-first: prompt restored for review.
      expect(await page.locator(".ws-composer textarea").inputValue()).toBe("FAIL-EXIT turn");
      await composerReady(page);
      // Voice stood down with the interruption: the orb is not stuck in the
      // thinking/speaking states (the turn-taking loop settled instead of hanging on a
      // dead turn), the conversation mode itself stays armed by design, and TTS never
      // claimed the failed answer's summary.
      await page.waitForFunction(() => {
        const orb = document.querySelector(".ws-voice-orb") as HTMLElement | null;
        return Boolean(orb && !orb.classList.contains("thinking") && !orb.classList.contains("speaking"));
      }, undefined, { timeout: 5_000 });
      const speakCalls = await page.evaluate(() => (window as unknown as { __voiceProbe: { speakCalls: string[] } }).__voiceProbe.speakCalls);
      expect(speakCalls).toHaveLength(0);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);

  maybe("a null exitCode terminal frame is outcome-UNKNOWN: recovery applies, no Copy, no success claim", async () => {
    const user = await seedUser([["recovery-nullexit", "Unknown-Exit Team"]]);
    const { browser, page, errors } = await freshContextPage(user);
    try {
      // Craft the wire deterministically: a streamed delta, then a terminal done frame
      // whose exitCode is NULL (exitCode is number|null). The request never reaches a
      // runtime — this exercises exactly the client's frame handling.
      await page.route(`**/tenants/${user.tenantIds[0]!}/chat`, async (route) => {
        await route.fulfill({
          status: 200,
          headers: { "content-type": "text/event-stream", "x-run-id": "run-craft-null" },
          body: ': thinking…\n\ndata: {"type":"text","text":"partial before unknown"}\n\ndata: {"type":"done","sessionId":"s-craft","exitCode":null,"finalText":"terminal text unknown"}\n\n',
        });
      });

      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Unknown-Exit Team");
      await composerReady(page);

      await sendPrompt(page, "NULL-EXIT turn");
      await page.waitForFunction(
        () => document.querySelector(".ws-log")?.textContent?.includes("outcome unknown"),
        undefined,
        { timeout: 15_000 },
      );

      const logText = await page.locator(".ws-log").textContent();
      expect(logText).toContain("partial before unknown"); // delivered bytes stay visible
      expect(logText).not.toContain("terminal text unknown"); // duplicate guard: deltas win
      expect(logText).toContain("outcome unknown"); // NEVER a success claim for null
      expect(await page.locator(".ws-copy-answer").count()).toBe(0); // not "complete"
      expect(await page.locator(".ws-composer textarea").inputValue()).toBe("NULL-EXIT turn"); // recovery
      await composerReady(page);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);

  maybe("a result-only done frame with null exitCode paints the delivered answer but stays outcome-unknown", async () => {
    const user = await seedUser([["recovery-nullexit2", "Unknown-Exit Only Team"]]);
    const { browser, page, errors } = await freshContextPage(user);
    try {
      // Result-only runtime variant: NO deltas, terminal finalText, null exitCode. The
      // fallback shows the delivered bytes — under the UNKNOWN banner, not "complete".
      await page.route(`**/tenants/${user.tenantIds[0]!}/chat`, async (route) => {
        await route.fulfill({
          status: 200,
          headers: { "content-type": "text/event-stream", "x-run-id": "run-craft-null2" },
          body: 'data: {"type":"done","sessionId":"s-craft2","exitCode":null,"finalText":"unknown result-only answer"}\n\n',
        });
      });

      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Unknown-Exit Only Team");
      await composerReady(page);

      await sendPrompt(page, "NULL-EXIT result only");
      await page.waitForFunction(
        () => document.querySelector(".ws-log")?.textContent?.includes("unknown result-only answer"),
        undefined,
        { timeout: 15_000 },
      );

      const logText = await page.locator(".ws-log").textContent();
      expect(logText.split("unknown result-only answer").length - 1).toBe(1); // fallback painted once
      expect(logText).toContain("outcome unknown"); // null is NOT success
      expect(await page.locator(".ws-copy-answer").count()).toBe(0);
      expect(await page.locator(".ws-composer textarea").inputValue()).toBe("NULL-EXIT result only");
      await composerReady(page);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);

  maybe("a terminal envelope landing after an explicit Stop appends NO new bytes", async () => {
    const user = await seedUser([["recovery-stoprace", "Stop-Race Team"]]);
    const tenantId = user.tenantIds[0]!;
    const { browser, page, errors } = await freshContextPage(user);
    try {
      // Craft ONLY the cancel: it acknowledges instantly and AUTHORITATIVELY (the
      // payload carries this run's id + the settled "cancelled" state — strict payload
      // validation), so the client paints "Stopped" well before the real (SLOW) runtime
      // finishes. The real SSE stream then delivers its text deltas AND the terminal
      // done frame (with finalText) AFTER the explicit Stop — every byte of it must be
      // suppressed.
      await page.route(`**/tenants/${tenantId}/runs/*/cancel`, async (route) => {
        const runId = route.request().url().split("/runs/")[1]!.split("/")[0]!;
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ runId, state: "cancelled" }) });
      });

      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Stop-Race Team");
      await composerReady(page);

      await sendPrompt(page, "SLOW stop race");
      await page.waitForFunction(() => {
        const b = document.querySelector("button.ws-stop") as HTMLButtonElement | null;
        return Boolean(b && !b.classList.contains("ws-hidden"));
      }, undefined, { timeout: 15_000 });
      await page.locator("button.ws-stop").click();
      await page.waitForFunction(
        () => document.querySelector(".ws-log")?.textContent?.includes("Stopped"),
        undefined,
        { timeout: 10_000 },
      );

      // Let the runtime finish and flush its delta + terminal envelope.
      await waitForTurnCount(tenantId, 1);
      await Bun.sleep(1_000);

      // THE FIX: no new bytes after Stop — no body was ever painted (the streamed text
      // and the terminal finalText are both suppressed), only the Stopped outcome.
      expect(await page.locator(".ws-msg.assistant .body").count()).toBe(0);
      expect(await page.locator(".ws-msg.assistant .state").textContent()).toBe("Stopped");
      expect((await page.locator(".ws-log").textContent()).includes("echo: SLOW stop race")).toBe(false);
      expect(await page.locator(".ws-copy-answer").count()).toBe(0); // stopped ≠ complete
      expect(await page.locator(".ws-composer textarea").inputValue()).toBe("SLOW stop race"); // recovery
      await composerReady(page);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);
});
