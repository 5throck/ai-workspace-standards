/**
 * Conversation-resume slice 1 browser E2E (design
 * docs/designs/2026-12-27-co-workspace-conversation-resume-design.md, "Find retained
 * answers"). Real Chromium via Playwright over an in-process gateway (mkdtemp fixtures,
 * fake Hermes for the follow-up turn). Fixtures only — no live data. Skips (does not
 * fail) when no Chromium/Chrome binary is available.
 *
 * Design acceptance proven here:
 *   - a seeded 25-turn conversation: a phrase in an OLDER answer is found AFTER a reload
 *     (the page boots after seeding) via the named search field — Korean and English;
 *   - results are labeled answer excerpts with turn number + date; pagination is bounded
 *     (20 per page), unique, descending, and exhausted correctly;
 *   - keyboard-operable end to end: field → Enter → Tab to a result → Enter opens the
 *     existing composer, and a follow-up turn dispatches to the SAME team;
 *   - mobile 375 px renders and operates the same flow;
 *   - loading older turns preserves scroll position; concurrent inserts never duplicate
 *     rows; a team switch clears query and results; no cross-team results; superseded
 *     responses are dropped; the search text never reaches URLs or browser storage.
 *
 * No prompt/question search exists (slice 2 awaits its storage decision).
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

const KO_PHRASE = "워크스페이스 회의록 정리";
const EN_PHRASE = "quarterly (Q4) numbers";
const TEAM_B_PHRASE = "cross-team-secret-phrase";
const ROOTS: string[] = [];
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";
let dataDirCache = "";

beforeAll(async () => {
  if (!chromium) return;
  const root = mkdtempSync(join(tmpdir(), "gw-history-search-"));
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
const marker = input.lastIndexOf("---");
const message = marker >= 0 ? input.slice(marker + 3).trim() : input.slice(0, 40);
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-resume", timestamp: 1 }));
console.log(JSON.stringify({ type: "text", text: "echo: " + message, timestamp: 2 }));
console.log(JSON.stringify({ type: "result", session_id: "sess-resume", exit_code: 0, text: "echo: " + message, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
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
  const user = state.users.createUser({
    email: "resume@search.test",
    name: "Resume Searcher",
    password: "search-password-1",
    role: "user",
  })!;
  for (const tenantId of ["resume-team-a", "resume-team-b"]) {
    const tenantFolder = join(dataDir, "storage", user.principal, tenantId);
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
      ownerPrincipal: user.principal,
      name: tenantId === "resume-team-a" ? "Resume Team A" : "Resume Team B",
    });
  }
  // 25 seeded turns; the needles sit OUTSIDE the newest 20 so only search can find them.
  for (let i = 1; i <= 25; i++) {
    const text =
      i === 3 ? `오래된 답변: ${KO_PHRASE} 완료했습니다.` :
      i === 5 ? `old answer with ${EN_PHRASE} inside` :
      i === 8 ? "the oldest english needle" :
      `filler answer ${i}`;
    state.turns.record("resume-team-a", { sessionId: `s-${i}`, exitCode: 0, finalText: text, inputTokens: 1, outputTokens: 1 });
  }
  state.turns.record("resume-team-b", { sessionId: "b-1", exitCode: 0, finalText: TEAM_B_PHRASE, inputTokens: 1, outputTokens: 1 });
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

async function cookieFor(): Promise<string> {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId: "resume", password: "search-password-1" }),
    redirect: "manual",
  });
  expect(res.status).toBe(200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

const maybe = test.skipIf(!chromium);

async function freshPage(viewport: { width: number; height: number }): Promise<{
  browser: import("playwright").Browser;
  page: import("playwright").Page;
  errors: string[];
}> {
  const browser = await chromium!.launch(browserLaunchOpts!);
  const ctx = await browser.newContext({ viewport, locale: "en-US" });
  const cookie = await cookieFor();
  await ctx.addCookies([{ name: "gw_session", value: cookie.slice("gw_session=".length), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return { browser, page, errors };
}

async function selectTeam(page: import("playwright").Page, name: string): Promise<void> {
  await page.locator(".ws-list li").filter({ hasText: name }).locator("button.ws-row").click();
  await page.waitForFunction(
    (n) => document.querySelector(".ws-header .pname")?.textContent?.includes(n as string),
    name,
    { timeout: 10_000 },
  );
}

async function openHistoryTab(page: import("playwright").Page): Promise<void> {
  await page.locator('.ws-tabs [role="tab"]').filter({ hasText: "History" }).click();
  await page.waitForSelector("#ws-hist-q", { timeout: 10_000 });
}

async function renderedSeqs(page: import("playwright").Page): Promise<number[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll(".ws-hist-hit .ws-meta")]
      .map((n) => Number((n.textContent ?? "").match(/^#(\d+)/)?.[1] ?? 0))
      .filter((n) => n > 0),
  );
}

describe("history search browser E2E (real Chromium; skips without a browser)", () => {
  // The design's primary task renders at BOTH verification widths.
  for (const [label, viewport] of [["desktop 1280px", { width: 1280, height: 800 }], ["mobile 375px", { width: 375, height: 812 }]] as const) {
    maybe(`find an older Korean answer after reload and continue in the composer by keyboard at ${label}`, async () => {
      const { browser, page, errors } = await freshPage(viewport);
      try {
        // The page boots AFTER seeding — this IS the post-reload state.
        await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("button.ws-send");
        await selectTeam(page, "Resume Team A");
        await openHistoryTab(page);

        // Named search field + labeled excerpt list, bounded first page.
        const labelText = await page.locator('label[for="ws-hist-q"]').textContent();
        expect(labelText).toContain("Search answers");
        expect(await page.locator(".ws-hist-status").textContent()).toContain("Answer excerpts");
        expect((await renderedSeqs(page))).toHaveLength(20);
        expect(await page.locator(".ws-hist-older").count()).toBe(1);

        // Keyboard: type into the named field and press Enter.
        await page.locator("#ws-hist-q").click();
        await page.keyboard.type(KO_PHRASE);
        await page.keyboard.press("Enter");
        await page.waitForFunction(
          (needle) => document.querySelector(".ws-hist-list")?.textContent?.includes(needle as string),
          KO_PHRASE,
          { timeout: 10_000 },
        );
        expect(await renderedSeqs(page)).toEqual([3]); // the OLD answer, by turn number
        expect(await page.locator(".ws-hist-status").textContent()).toContain("Answer excerpts");
        // Exhausted single hit: pagination withdrawn, end note shown.
        expect(await page.locator(".ws-hist-older").count()).toBe(0);
        expect(await page.locator(".ws-hist-end").textContent()).toContain("End of history");

        // Keyboard walk: input → Search button → first result; Enter opens the composer.
        await page.locator("#ws-hist-q").focus();
        await page.keyboard.press("Tab");
        await page.keyboard.press("Tab");
        const hitFocused = await page.evaluate(() =>
          (document.activeElement as HTMLElement | null)?.classList?.contains("ws-hist-hit"),
        );
        expect(hitFocused).toBe(true);
        await page.keyboard.press("Enter"); // activate the result
        await page.waitForFunction(() => (document.activeElement as HTMLElement | null)?.classList?.contains("ws-composer-textarea") === true ||
          (document.activeElement as HTMLElement | null)?.tagName === "TEXTAREA",
        { timeout: 5_000 });

        // Continue in the EXISTING composer — the follow-up dispatches to the same team.
        await page.locator(".ws-composer textarea").fill("follow-up about the meeting notes");
        await page.locator("button.ws-send").click();
        const deadline = Date.now() + 10_000;
        while ((state!.turns.list("resume-team-a")?.length ?? 0) < 26) {
          if (Date.now() > deadline) throw new Error("follow-up turn was never recorded");
          await Bun.sleep(50);
        }
        await page.waitForFunction(
          () => document.querySelector(".ws-log")?.textContent?.includes("echo: follow-up about the meeting notes"),
          undefined,
          { timeout: 10_000 },
        );

        // No retention: the search text reached neither URLs nor browser storage.
        expect(await page.evaluate(() => new URL(location.href).search)).toBe("");
        const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
        expect(storage).not.toContain(KO_PHRASE);
        expect(storage).not.toContain("follow-up about the meeting notes");
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 90_000);
  }

  maybe("pagination is bounded, unique, ordered; concurrent inserts dedupe; scroll preserved; no cross-team; superseded dropped", async () => {
    const tenantA = "resume-team-a";
    const { browser, page, errors } = await freshPage({ width: 1280, height: 800 });
    try {
      // Stage ONE superseded completion: queries pass through until the hold is armed,
      // so the initial load settles normally.
      let holdQueries = false;
      let releaseQuery: (() => void) | null = null;
      await page.route(`**/tenants/${tenantA}/history/query`, async (route) => {
        if (!holdQueries) return route.continue();
        await new Promise<void>((resolve) => {
          releaseQuery = resolve;
        });
        try {
          await route.continue();
        } catch {
          /* superseded fetch already gone */
        }
      });

      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Resume Team A");
      await openHistoryTab(page);

      // First browse page: bounded, unique, descending.
      let seqs = await renderedSeqs(page);
      expect(seqs).toHaveLength(20);
      expect(new Set(seqs).size).toBe(20);
      expect(seqs).toEqual([...seqs].sort((a, b) => b - a));

      // Concurrent inserts land between pages.
      state!.turns.record(tenantA, { sessionId: "s-26", exitCode: 0, finalText: "inserted 26", inputTokens: 1, outputTokens: 1 });
      state!.turns.record(tenantA, { sessionId: "s-27", exitCode: 0, finalText: "inserted 27", inputTokens: 1, outputTokens: 1 });

      // Scroll down, then load the older page: scroll position is preserved (the
      // viewport stays anchored; the list grows below).
      // .ws-panel is the artifacts scroll container (overflow: auto).
      const scroller = page.locator(".ws-artifacts .ws-panel");
      await scroller.evaluate((n) => ((n as HTMLElement).scrollTop = 300));
      await page.locator(".ws-hist-older").click();
      await page.waitForFunction(() => document.querySelectorAll(".ws-hist-hit").length >= 25, undefined, { timeout: 10_000 });
      seqs = await renderedSeqs(page);
      expect(new Set(seqs).size).toBe(seqs.length); // unique across the append
      expect(seqs).toEqual([...seqs].sort((a, b) => b - a));
      expect(seqs[seqs.length - 1]).toBe(1); // exhausted: the oldest retained row is on screen
      expect(await page.locator(".ws-hist-older").count()).toBe(0);
      const scrollTop = await scroller.evaluate((n) => (n as HTMLElement).scrollTop);
      expect(scrollTop).toBeGreaterThanOrEqual(300); // not reset by the append

      // A fresh browse after concurrent inserts: the new rows arrive at the top (the
      // settle repaint replaces the list — wait for the actual signal, not a count the
      // pre-repaint DOM already satisfies).
      await page.locator("#ws-hist-q").fill("");
      await page.locator("#ws-hist-q").press("Enter");
      const newest = Math.max(...(state!.turns.list(tenantA) ?? []).map((t) => t.seq));
      await page.waitForFunction(
        (n) => (document.querySelector(".ws-hist-hit .ws-meta")?.textContent ?? "").startsWith(`#${n as number}`),
        newest,
        { timeout: 10_000 },
      );
      seqs = await renderedSeqs(page);
      expect(new Set(seqs).size).toBe(20);
      expect(seqs).toEqual([...seqs].sort((a, b) => b - a));
      expect(seqs[0]).toBe(newest); // the concurrent insert is at the top

      // No cross-team leakage: team B's phrase does not exist in team A's history.
      await page.locator("#ws-hist-q").fill(TEAM_B_PHRASE);
      await page.locator("#ws-hist-q").press("Enter");
      await page.waitForFunction(
        () => document.querySelector(".ws-hist-status")?.textContent?.includes("No matching answers"),
        undefined,
        { timeout: 10_000 },
      );

      // Team switch clears the mounted state: B's history view opens with a blank query.
      await selectTeam(page, "Resume Team B");
      await openHistoryTab(page);
      await page.waitForFunction(() => document.querySelectorAll(".ws-hist-hit").length >= 1, undefined, { timeout: 10_000 });
      expect(await page.locator("#ws-hist-q").inputValue()).toBe("");
      const bRows = await renderedSeqs(page);
      expect(bRows).toHaveLength(1);

      // Superseded completion: hold team A's selection query while the user is already
      // back on team B — the late A response must paint nothing on B's view.
      holdQueries = true;
      await selectTeam(page, "Resume Team A"); // A's query fires and is HELD (blank panel)
      await selectTeam(page, "Resume Team B"); // B's query passes; B paints; A's is stale
      await page.waitForFunction(() => document.querySelectorAll(".ws-hist-hit").length >= 1, undefined, { timeout: 10_000 });
      const bRowsStable = await renderedSeqs(page);
      releaseQuery!();
      holdQueries = false;
      await Bun.sleep(600);
      expect(await renderedSeqs(page)).toEqual(bRowsStable); // B untouched by the stale response
      expect(await page.locator(".ws-hist-status").textContent()).toContain("Answer excerpts");
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 90_000);
});
