/**
 * File status and download browser E2E (design
 * docs/designs/2026-12-30-co-workspace-file-status-and-model-precedence-design.md).
 * Real Chromium via Playwright over an in-process gateway (mkdtemp fixtures, fake Hermes,
 * synthetic files), at 1280 px and 375 px. No live data, no provider calls.
 *
 * Fixture production is recorded separately from what the browser observed: the fake
 * runtime writes no file (the fixture produces no file for the turn test), and known
 * files are written to the project directory before the browser opens the page.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createServer, createState } from "../../services/co-workspace/src/server";
import type { GatewayState } from "../../services/co-workspace/src/state";
import { CATALOGS } from "../../services/co-workspace/web/i18n.js";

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

const EN = CATALOGS.en as Record<string, string>;
const fmt = (key: string, vars: Record<string, string> = {}) => {
  let out = EN[key]!;
  for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, v);
  return out;
};
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pathRegex = (pathname: string) => new RegExp(`${escapeRe(pathname)}$`);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function waitUntil(check: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("condition was not met before timeout");
    await sleep(25);
  }
}

const BINARY = Uint8Array.from({ length: 4096 }, (_, i) => (i * 23 + 11) % 256);
const ROOTS: string[] = [];
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";
let dataDirCache = "";
let userSeq = 0;

type FixtureTeam = { tenantId: string; teamName: string; projectDir: string };
type FixtureUser = { loginId: string; password: string; principal: string; teams: FixtureTeam[] };

async function seedUserWithTeams(base: string, teamNames: string[]): Promise<FixtureUser> {
  const n = ++userSeq;
  state!.loginLimiter.reset();
  const loginId = `status-user-${n}`;
  const password = `status-password-${n}`;
  const user = state!.users.createUser({ email: `${loginId}@status-browser.test`, name: `Status User ${n}`, password, role: "user" })!;
  const teams: FixtureTeam[] = [];
  teamNames.forEach((teamName, i) => {
    const tenantId = `${base}-u${n}-${i}`;
    const tenantFolder = join(dataDirCache, "storage", user.principal, tenantId);
    const projectDir = join(tenantFolder, "project");
    mkdirSync(projectDir, { recursive: true });
    mkdirSync(join(tenantFolder, "hermes-home"), { recursive: true });
    state!.registry.upsert({
      tenantId,
      variant: "co-architect",
      status: "ready",
      createdAt: new Date().toISOString(),
      projectDir,
      hermesHome: join(tenantFolder, "hermes-home"),
      sessions: 0,
      inputTokens: 0,
      outputTokens: 0,
      ownerPrincipal: user.principal,
      name: teamName,
    });
    teams.push({ tenantId, teamName, projectDir });
  });
  return { loginId, password, principal: user.principal, teams };
}

beforeAll(async () => {
  if (!chromium) return;
  const root = mkdtempSync(join(tmpdir(), "gw-file-status-"));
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
  // Deterministic fixture runtime: echoes the prompt and produces NO file. The browser's
  // generation status must stay neutral ("unverified"), never claiming a manifest/file.
  writeFileSync(
    fakeHermes,
    `const input = await Bun.stdin.text();
const marker = input.lastIndexOf("---");
const message = marker >= 0 ? input.slice(marker + 3).trim() : input.slice(0, 40);
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-status", timestamp: 1 }));
console.log(JSON.stringify({ type: "text", text: "echo: " + message, timestamp: 2 }));
console.log(JSON.stringify({ type: "result", session_id: "sess-status", exit_code: 0, text: "echo: " + message, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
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

const cookieCache = new Map<string, string>();
async function cookieFor(user: FixtureUser): Promise<string> {
  const cached = cookieCache.get(user.loginId);
  if (cached) return cached;
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId: user.loginId, password: user.password }),
    redirect: "manual",
  });
  expect(res.status).toBe(200);
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  cookieCache.set(user.loginId, cookie);
  return cookie;
}

const maybe = test.skipIf(!chromium);

async function freshPage(user: FixtureUser, viewport: { width: number; height: number }) {
  const browser = await chromium!.launch(browserLaunchOpts!);
  const ctx = await browser.newContext({ viewport, locale: "en-US", acceptDownloads: true });
  const cookie = await cookieFor(user);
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

async function openFilesTab(page: import("playwright").Page): Promise<void> {
  const first = page.locator('.ws-tabs [role="tab"]').nth(0);
  if ((await first.getAttribute("aria-selected")) !== "true") await first.click();
  await page.waitForSelector(".ws-files-toolbar", { timeout: 10_000 });
}

async function composerReady(page: import("playwright").Page): Promise<void> {
  await page.waitForFunction(() => {
    const send = document.querySelector("button.ws-send") as HTMLButtonElement | null;
    const input = document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null;
    return Boolean(send && input && !send.disabled && !input.disabled);
  }, undefined, { timeout: 10_000 });
}

const statusText = (page: import("playwright").Page) => page.locator('.ws-files-status[role="status"]').textContent();

describe("file status + download browser E2E (real Chromium at 1280 and 375)", () => {
  for (const [label, viewport] of [["desktop 1280px", { width: 1280, height: 800 }], ["mobile 375px", { width: 375, height: 812 }]] as const) {
    maybe(`generation status, empty/failure discovery, retry, loaded directory and localized copy at ${label}`, async () => {
      const user = await seedUserWithTeams("status-discovery", [`Status Empty ${label}`, `Status Known ${label}`]);
      const [emptyTeam, knownTeam] = user.teams as [FixtureTeam, FixtureTeam];
      // Fixture production recorded before the browser opens: known files on disk; the
      // empty team's folder stays empty (and the runtime produces no file).
      mkdirSync(join(knownTeam.projectDir, "sub"), { recursive: true });
      writeFileSync(join(knownTeam.projectDir, "known.txt"), "known fixture\n", "utf8");
      writeFileSync(join(knownTeam.projectDir, "sub", "inner.txt"), "inner fixture\n", "utf8");
      expect(existsSync(join(knownTeam.projectDir, "known.txt"))).toBe(true);
      expect(existsSync(join(emptyTeam.projectDir, "known.txt"))).toBe(false);

      const { browser, page, errors } = await freshPage(user, viewport);
      let emptyListRequests = 0;
      page.on("request", (req) => {
        if (req.method() === "GET" && new URL(req.url()).pathname === `/tenants/${emptyTeam.tenantId}/files/`) emptyListRequests++;
      });
      try {
        await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("button.ws-send");
        await selectTeam(page, emptyTeam.teamName);
        await openFilesTab(page);
        // Empty 200 response: successful folder listing with the no-files-in-folder copy.
        await page.waitForFunction((t) => document.querySelector(".ws-files-empty")?.textContent === t, EN["workspace.noFilesInFolder"], { timeout: 10_000 });
        expect(await page.locator(".ws-file").count()).toBe(0);
        expect((await page.locator(".ws-files-panel, .ws-panel").first().textContent()) ?? "").not.toContain(EN["workspace.noFiles"]!);
        expect(await page.locator(".ws-files-refresh").isVisible()).toBe(true);
        expect(await page.locator(".ws-files-refresh").textContent()).toBe(EN["workspace.refreshFiles"]);
        const baselineRequests = emptyListRequests;
        // The persistent generation live region is mounted exposed+empty before the first update.
        expect(await page.evaluate(() => {
          const el = document.querySelector(".ws-files-generation");
          (window as unknown as { __genEl: Element | null }).__genEl = el;
          return Boolean(el && el.getAttribute("role") === "status" && el.getAttribute("aria-live") === "polite" && (el.textContent ?? "") === "" && !el.hasAttribute("hidden"));
        })).toBe(true);
        // Delay the turn-completion listing refresh so we can observe the generation live
        // region while the same-folder loading indicator and global status line are active.
        const emptyRootRegex = pathRegex(`/tenants/${emptyTeam.tenantId}/files/`);
        let releaseTurnList: (() => void) | null = null;
        const turnListGate = new Promise<void>((r) => (releaseTurnList = r));
        let turnListHit = false;
        await page.route(emptyRootRegex, async (route) => {
          turnListHit = true;
          await turnListGate;
          await route.continue();
        });

        // Complete a turn that produces no file (fixture writes nothing).
        await composerReady(page);
        await page.locator(".ws-composer textarea").fill("no file turn");
        await page.locator("button.ws-send").click();
        await page.waitForFunction(() => {
          const bubbles = [...document.querySelectorAll(".ws-msg.assistant")];
          const last = bubbles[bubbles.length - 1] as HTMLElement | undefined;
          return Boolean(last && last.dataset.turn === "done" && (last.textContent ?? "").includes("echo: no file turn"));
        }, undefined, { timeout: 15_000 });
        await waitUntil(() => turnListHit, 10_000);
        await page.waitForFunction((t) => document.querySelector(".ws-files-generation")?.textContent === t, EN["workspace.filesGenerationUnverified"], { timeout: 10_000 });
        await page.waitForFunction((t) => document.querySelector(".ws-files-loading")?.textContent === t, EN["workspace.refreshingFiles"], { timeout: 5_000 });
        // The persistent exposed region keeps its text + node identity while loading starts,
        // and is distinct from the global status line (which carries the loading message).
        expect(await page.evaluate(() => {
          const el = document.querySelector(".ws-files-generation");
          const win = window as unknown as { __genEl: Element | null };
          return Boolean(el && el === win.__genEl && el.getAttribute("role") === "status" && el.getAttribute("aria-live") === "polite" && !el.hasAttribute("hidden"));
        })).toBe(true);
        expect((await statusText(page)) ?? "").toBe(EN["workspace.filesLoading"]);
        expect(await page.locator(".ws-files-generation").textContent()).toBe(EN["workspace.filesGenerationUnverified"]);
        releaseTurnList!();
        // Exactly one listing request for the current folder from the verified completion.
        await waitUntil(() => emptyListRequests === baselineRequests + 1, 10_000);
        await page.waitForFunction(() => !document.querySelector(".ws-files-loading"), undefined, { timeout: 10_000 });
        await page.waitForFunction((t) => document.querySelector(".ws-files-empty")?.textContent === t, EN["workspace.noFilesInFolder"], { timeout: 10_000 });
        expect(emptyListRequests).toBe(baselineRequests + 1);
        await page.unroute(emptyRootRegex);
        // Neutral text stays out of ordinary answer bubbles and never claims a manifest.
        expect(await page.locator(".ws-msg.assistant").filter({ hasText: EN["workspace.filesGenerationUnverified"]! }).count()).toBe(0);
        expect(await page.locator(".ws-files-generation").textContent()).not.toMatch(/manifest|produced a file|no file/i);
        await page.waitForFunction((t) => document.querySelector('.ws-files-status[role="status"]')?.textContent === t, EN["workspace.noFilesInFolder"], { timeout: 10_000 });

        // Leaving Files for a delayed secondary tab synchronously clears Files rows/live
        // status and keeps focus on the destination tab; returning restores the status.
        const historyRegex = pathRegex(`/tenants/${emptyTeam.tenantId}/history/query`);
        let releaseHist: (() => void) | null = null;
        const histGate = new Promise<void>((r) => (releaseHist = r));
        await page.route(historyRegex, async (route) => {
          await histGate;
          await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ results: [], nextBeforeSeq: null }) });
        });
        await page.locator('.ws-tabs [role="tab"]').nth(2).click();
        await page.waitForFunction(() => document.querySelector('.ws-tabs [role="tab"]')?.parentElement?.querySelector('[data-tab="history"]')?.getAttribute("aria-selected") === "true", undefined, { timeout: 5_000 });
        expect(await page.locator(".ws-files-generation").textContent()).toBe("");
        expect(await page.locator(".ws-files-empty").count()).toBe(0);
        expect(await page.locator(".ws-file").count()).toBe(0);
        expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute("data-tab"))).toBe("history");
        releaseHist!();
        await page.waitForSelector(".ws-hist-status", { timeout: 10_000 });
        await page.unroute(historyRegex);
        await page.locator('.ws-tabs [role="tab"]').nth(0).click();
        await page.waitForFunction((t) => document.querySelector(".ws-files-generation")?.textContent === t, EN["workspace.filesGenerationUnverified"], { timeout: 10_000 });
        await page.waitForFunction((t) => document.querySelector(".ws-files-empty")?.textContent === t, EN["workspace.noFilesInFolder"], { timeout: 10_000 });

        // New copy in Korean, Japanese and Spanish (English checked above).
        for (const code of ["ko", "ja", "es"] as const) {
          await page.locator(".ws-topbar .langSel").selectOption(code);
          await page.locator(".ws-files-refresh").click();
          await page.waitForFunction((t) => document.querySelector(".ws-files-generation")?.textContent === t, CATALOGS[code]["workspace.filesGenerationUnverified"], { timeout: 10_000 });
          await page.waitForFunction(() => !document.querySelector(".ws-files-loading"), undefined, { timeout: 10_000 });
          expect(await page.locator(".ws-files-refresh").textContent()).toBe(CATALOGS[code]["workspace.refreshFiles"]);
          expect(await page.locator(".ws-files-empty").textContent()).toBe(CATALOGS[code]["workspace.noFilesInFolder"]);
        }
        await page.locator(".ws-topbar .langSel").selectOption("en");

        // Known team: directory 404 distinct from empty 200, Up navigation works.
        await selectTeam(page, knownTeam.teamName);
        await page.waitForSelector(".ws-file .file-open", { timeout: 10_000 });
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "known.txt", { timeout: 10_000 });
        expect(await page.locator(".ws-files-generation").textContent()).toBe(""); // cleared by ownership change
        const subPath = `/tenants/${knownTeam.tenantId}/files/sub`;
        const subRegex = pathRegex(subPath);
        let sub404Served = false;
        await page.route(subRegex, async (route) => {
          if (!sub404Served) {
            sub404Served = true;
            await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "path not found or not allowed" }) });
            return;
          }
          await route.continue();
        });
        await page.locator(".ws-file", { hasText: "sub" }).locator(".file-open").press("Enter");
        await page.waitForFunction((t) => document.querySelector(".ws-files-error")?.textContent?.includes(t), EN["workspace.filesUnavailable"], { timeout: 10_000 });
        expect(await page.locator(".ws-files-empty").count()).toBe(0); // distinct from empty 200
        expect(await page.locator(".ws-files-retry").isVisible()).toBe(true);
        expect(await page.locator(".ws-files-refresh").isVisible()).toBe(true);
        expect(await page.locator(".ws-files-up").isVisible()).toBe(true);
        expect(await page.locator(".ws-file").count()).toBe(0); // old root rows unavailable
        await page.locator(".ws-files-up").click();
        await page.waitForSelector(".ws-file .file-open", { timeout: 10_000 });
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "known.txt", { timeout: 10_000 });
        await page.locator(".ws-file", { hasText: "sub" }).locator(".file-open").press("Enter");
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "inner.txt", { timeout: 10_000 });
        await page.locator(".ws-files-up").click();
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "known.txt", { timeout: 10_000 });

        // Produce a known file (already on disk), fail the listing request once, retry.
        const rootPath = `/tenants/${knownTeam.tenantId}/files/`;
        const rootRegex = pathRegex(rootPath);
        let failOnce = true;
        await page.route(rootRegex, async (route) => {
          if (failOnce) {
            failOnce = false;
            await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "synthetic listing failure" }) });
            return;
          }
          await route.continue();
        });
        await page.locator(".ws-files-refresh").focus();
        expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.focusKey)).toBe("files-refresh");
        await page.keyboard.press("Enter");
        await page.waitForFunction((t) => document.querySelector(".ws-files-error")?.textContent?.includes(t), EN["workspace.filesDiscoveryFailed"], { timeout: 10_000 });
        expect(await page.locator(".ws-file").count()).toBe(0);
        await page.waitForFunction((t) => (document.querySelector('.ws-files-status[role="status"]')?.textContent ?? "").includes(t), "Files could not be loaded", { timeout: 5_000 });
        await page.locator(".ws-files-retry").focus();
        expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.focusKey)).toBe("files-retry");
        await page.keyboard.press("Enter");
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "known.txt", { timeout: 10_000 });
        // Retry action settles: focus returns to the surviving Refresh control.
        await page.waitForFunction(() => (document.activeElement as HTMLElement | null)?.dataset?.focusKey === "files-refresh", undefined, { timeout: 5_000 });
        expect(await page.locator(".ws-files-error").count()).toBe(0);

        // Same-folder refresh keeps the current rows, shows a loading marker and retains focus.
        await page.unroute(rootRegex);
        let releaseRefresh: (() => void) | null = null;
        const refreshGate = new Promise<void>((r) => (releaseRefresh = r));
        let refreshHit = false;
        await page.route(rootRegex, async (route) => {
          refreshHit = true;
          await refreshGate;
          await route.continue();
        });
        await page.locator(".ws-files-refresh").focus();
        await page.keyboard.press("Enter");
        await waitUntil(() => refreshHit, 5_000);
        await page.waitForFunction((t) => document.querySelector(".ws-files-loading")?.textContent === t, EN["workspace.refreshingFiles"], { timeout: 5_000 });
        expect(await page.locator(".ws-file", { hasText: "known.txt" }).count()).toBe(1); // rows kept
        expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.focusKey)).toBe("files-refresh");
        expect((await statusText(page)) ?? "").toContain("Loading files");
        releaseRefresh!();
        await page.waitForFunction(() => !document.querySelector(".ws-files-loading"), undefined, { timeout: 10_000 });
        expect(await page.locator(".ws-file", { hasText: "known.txt" }).count()).toBe(1);
        expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.focusKey)).toBe("files-refresh");
        await page.unroute(rootRegex);

        // QA blocker: delayed directory navigation removes old rows synchronously, shows
        // current-folder loading, and keeps keyboard focus/navigation usable (Up).
        await page.unroute(subRegex);
        let releaseSub: (() => void) | null = null;
        const subGate = new Promise<void>((r) => (releaseSub = r));
        let subHit = false;
        await page.route(subRegex, async (route) => {
          subHit = true;
          await subGate;
          await route.continue();
        });
        await page.locator(".ws-file", { hasText: "sub" }).locator(".file-open").press("Enter");
        await waitUntil(() => subHit, 5_000);
        await page.waitForFunction((t) => document.querySelector(".ws-files-loading")?.textContent === t, EN["workspace.filesLoading"], { timeout: 5_000 });
        // Old folder rows are gone from the DOM while the new folder request is pending.
        expect(await page.locator(".ws-file", { hasText: "known.txt" }).count()).toBe(0);
        expect(await page.locator(".ws-file").count()).toBe(0);
        expect(await page.locator(".ws-files-up").isVisible()).toBe(true);
        expect(await page.locator(".ws-files-refresh").isVisible()).toBe(true);
        expect(await page.locator(".ws-files-refresh").getAttribute("aria-disabled")).toBe("true");
        // Focus preserved onto a valid control in the current folder (Up).
        await page.waitForFunction(() => (document.activeElement as HTMLElement | null)?.dataset?.focusKey === "files-up", undefined, { timeout: 5_000 });
        releaseSub!();
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "inner.txt", { timeout: 10_000 });
        await page.waitForFunction(() => !document.querySelector(".ws-files-loading"), undefined, { timeout: 10_000 });
        expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.focusKey)).toBe("files-up");
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 120_000);

    maybe(`download pending/error/retry, body failure, team/directory ownership and focus at ${label}`, async () => {
      const user = await seedUserWithTeams("status-download", [`Status A ${label}`, `Status B ${label}`]);
      const [teamA, teamB] = user.teams as [FixtureTeam, FixtureTeam];
      writeFileSync(join(teamA.projectDir, "dl.bin"), BINARY);
      writeFileSync(join(teamB.projectDir, "other-team.txt"), "other team file\n", "utf8");
      expect(readFileSync(join(teamA.projectDir, "dl.bin")).length).toBe(BINARY.length);

      const { browser, page, errors } = await freshPage(user, viewport);
      // Deterministic response-body read failure toggle for the download URL.
      await page.addInitScript(() => {
        const orig = window.fetch.bind(window);
        (window as unknown as { __gwFailBody: boolean }).__gwFailBody = false;
        window.fetch = async (...args: Parameters<typeof fetch>) => {
          const res = await orig(...args);
          const target = typeof args[0] === "string" ? args[0] : args[0] instanceof URL ? args[0].href : args[0]?.url ?? "";
          if ((window as unknown as { __gwFailBody: boolean }).__gwFailBody && target.includes("/download/")) {
            const stream = new ReadableStream({ start(controller) { controller.error(new Error("body read failed")); } });
            return new Response(stream, { status: res.status, statusText: res.statusText, headers: res.headers });
          }
          return res;
        };
      });
      const downloadEvents: string[] = [];
      page.on("download", (d) => downloadEvents.push(d.suggestedFilename()));
      const dlRegex = pathRegex(`/tenants/${teamA.tenantId}/download/dl.bin`);
      let dlAttempts = 0;
      let releaseFirst: (() => void) | null = null;
      const firstGate = new Promise<void>((r) => (releaseFirst = r));
      await page.route(dlRegex, async (route) => {
        dlAttempts++;
        if (dlAttempts === 1) {
          await firstGate;
          await route.abort("failed");
          return;
        }
        await route.continue();
      });
      try {
        await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("button.ws-send");
        await selectTeam(page, teamA.teamName);
        await openFilesTab(page);
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "dl.bin", { timeout: 10_000 });

        // Attempt 1: pending feedback, then request failure (listing preserved + retry).
        const dlButton = page.locator(".ws-file", { hasText: "dl.bin" }).locator(".ws-file-dl");
        await dlButton.focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction((t) => document.querySelector(".ws-file-dl")?.textContent === t, EN["workspace.downloadingShort"], { timeout: 5_000 });
        expect(await dlButton.getAttribute("aria-disabled")).toBe("true");
        expect(await page.locator(".ws-file", { hasText: "dl.bin" }).getAttribute("aria-busy")).toBe("true");
        expect((await statusText(page)) ?? "").toBe(fmt("workspace.downloadPending", { name: "dl.bin" }));
        expect((await statusText(page)) ?? "").not.toContain("download started");
        releaseFirst!();
        await page.waitForFunction((t) => document.querySelector(".ws-file-dl-msg")?.textContent === t, fmt("workspace.downloadFailed", { name: "dl.bin" }), { timeout: 10_000 });
        expect(await page.locator(".ws-file", { hasText: "dl.bin" }).count()).toBe(1); // listing preserved
        expect(await page.locator(".ws-file-dl").textContent()).toBe(EN["workspace.retry"]);
        expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.focusKey)).toBe("download:dl.bin");
        expect((await statusText(page)) ?? "").toContain(fmt("workspace.downloadFailed", { name: "dl.bin" }));
        expect(downloadEvents).toHaveLength(0);
        expect(await page.locator(".ws-file", { hasText: "dl.bin" }).getAttribute("aria-busy")).toBeNull();

        // Attempt 2: response-body read failure (still retryable, listing preserved).
        await page.evaluate(() => { (window as unknown as { __gwFailBody: boolean }).__gwFailBody = true; });
        await page.locator(".ws-file-dl").focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction((t) => document.querySelector(".ws-file-dl")?.textContent === t, EN["workspace.downloadingShort"], { timeout: 5_000 });
        await waitUntil(() => dlAttempts >= 2, 5_000);
        await page.waitForFunction((t) => document.querySelector(".ws-file-dl")?.textContent === t, EN["workspace.retry"], { timeout: 10_000 });
        await page.waitForFunction((t) => document.querySelector(".ws-file-dl-msg")?.textContent === t, fmt("workspace.downloadFailed", { name: "dl.bin" }), { timeout: 10_000 });
        await page.waitForFunction(() => !document.querySelector('.ws-file[aria-busy="true"]'), undefined, { timeout: 5_000 });
        expect(await page.locator(".ws-file", { hasText: "dl.bin" }).count()).toBe(1);
        expect(downloadEvents).toHaveLength(0);
        expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.focusKey)).toBe("download:dl.bin");
        await page.evaluate(() => { (window as unknown as { __gwFailBody: boolean }).__gwFailBody = false; });

        // Attempt 3: success — complete bytes handed off, then announced; bytes match fixture.
        const downloadPromise = page.waitForEvent("download", { timeout: 15_000 });
        await page.keyboard.press("Enter");
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe("dl.bin");
        const saved = await download.path();
        const bytes = new Uint8Array(readFileSync(saved!));
        expect(bytes.length).toBe(BINARY.length);
        expect(bytes.every((b, i) => b === BINARY[i])).toBe(true);
        await page.waitForFunction((t) => (document.querySelector('.ws-files-status[role="status"]')?.textContent ?? "") === t, fmt("workspace.downloadReady", { name: "dl.bin" }), { timeout: 10_000 });
        expect(await page.locator(".ws-file-dl").textContent()).toBe(EN["workspace.download"]);
        expect(await page.locator(".ws-file", { hasText: "dl.bin" }).count()).toBe(1);
        expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.focusKey)).toBe("download:dl.bin");
        expect(downloadEvents).toEqual(["dl.bin"]);

        // Team switch while a download is pending: the old response cannot trigger a download.
        await page.unroute(dlRegex);
        let releaseDl2: (() => void) | null = null;
        const dl2Gate = new Promise<void>((r) => (releaseDl2 = r));
        await page.route(dlRegex, async (route) => {
          await dl2Gate;
          try {
            await route.continue();
          } catch {
            /* suppressed */
          }
        });
        await page.locator(".ws-file-dl").focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction((t) => document.querySelector(".ws-file-dl")?.textContent === t, EN["workspace.downloadingShort"], { timeout: 5_000 });
        await selectTeam(page, teamB.teamName);
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "other-team.txt", { timeout: 10_000 });
        expect(await page.locator(".ws-file", { hasText: "dl.bin" }).count()).toBe(0);
        expect(await page.locator(".ws-files-generation").textContent()).toBe("");
        releaseDl2!();
        await sleep(700);
        expect(downloadEvents).toEqual(["dl.bin"]); // no stale download triggered
        expect(await page.locator(".ws-file", { hasText: "other-team.txt" }).count()).toBe(1);
        expect(await page.locator(".ws-file", { hasText: "dl.bin" }).count()).toBe(0);
        expect((await statusText(page)) ?? "").not.toContain("download started");

        // Team switch while a refresh is pending: the old response cannot change the new view.
        const bFilesRegex = pathRegex(`/tenants/${teamB.tenantId}/files/`);
        let releaseB: (() => void) | null = null;
        const bGate = new Promise<void>((r) => (releaseB = r));
        await page.route(bFilesRegex, async (route) => {
          await bGate;
          await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ entries: [{ type: "file", name: "stale-from-b.txt", size: 1 }] }) });
        });
        await page.locator(".ws-files-refresh").focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction((t) => document.querySelector(".ws-files-loading")?.textContent === t, EN["workspace.refreshingFiles"], { timeout: 5_000 });
        expect(await page.locator(".ws-file", { hasText: "other-team.txt" }).count()).toBe(1); // same-folder refresh keeps rows
        await selectTeam(page, teamA.teamName);
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "dl.bin", { timeout: 10_000 });
        releaseB!();
        await sleep(700);
        const panelText = (await page.locator(".ws-panel").textContent()) ?? "";
        expect(panelText).not.toContain("stale-from-b.txt");
        expect(panelText).toContain("dl.bin");
        expect(await page.locator(".ws-files-error").count()).toBe(0);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 120_000);

    maybe(`Files current 401 reaches sign-in while stale listing/download 401 are suppressed at ${label}`, async () => {
      const user = await seedUserWithTeams("status-auth", [`Status Auth A ${label}`, `Status Auth B ${label}`]);
      const [teamA, teamB] = user.teams as [FixtureTeam, FixtureTeam];
      writeFileSync(join(teamA.projectDir, "dl.bin"), BINARY);
      writeFileSync(join(teamB.projectDir, "other-team.txt"), "other team\n", "utf8");
      const { browser, page, errors } = await freshPage(user, viewport);
      const downloadEvents: string[] = [];
      page.on("download", (d) => downloadEvents.push(d.suggestedFilename()));
      try {
        await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("button.ws-send");
        await selectTeam(page, teamA.teamName);
        await openFilesTab(page);
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "dl.bin", { timeout: 10_000 });

        // Stale listing 401 (refresh started on Team A, team switched to B before 401).
        const aFilesRegex = pathRegex(`/tenants/${teamA.tenantId}/files/`);
        let releaseList401: (() => void) | null = null;
        const list401Gate = new Promise<void>((r) => (releaseList401 = r));
        await page.route(aFilesRegex, async (route) => {
          await list401Gate;
          await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "auth required" }) });
        });
        await page.locator(".ws-files-refresh").focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction((t) => document.querySelector(".ws-files-loading")?.textContent === t, EN["workspace.refreshingFiles"], { timeout: 5_000 });
        await selectTeam(page, teamB.teamName);
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "other-team.txt", { timeout: 10_000 });
        releaseList401!();
        await sleep(600);
        expect(new URL(page.url()).pathname).toBe("/");
        expect(await page.locator(".ws-file", { hasText: "other-team.txt" }).count()).toBe(1);
        await page.unroute(aFilesRegex);

        // Stale download 401 (download started on Team A, team switched before the 401).
        await selectTeam(page, teamA.teamName);
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "dl.bin", { timeout: 10_000 });
        const dlRegex = pathRegex(`/tenants/${teamA.tenantId}/download/dl.bin`);
        let dlAuthAttempts = 0;
        let releaseDl401: (() => void) | null = null;
        const dl401Gate = new Promise<void>((r) => (releaseDl401 = r));
        await page.route(dlRegex, async (route) => {
          dlAuthAttempts++;
          if (dlAuthAttempts === 1) {
            await dl401Gate;
          }
          await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "auth required" }) });
        });
        await page.locator(".ws-file-dl").focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction((t) => document.querySelector(".ws-file-dl")?.textContent === t, EN["workspace.downloadingShort"], { timeout: 5_000 });
        await selectTeam(page, teamB.teamName);
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "other-team.txt", { timeout: 10_000 });
        releaseDl401!();
        await sleep(600);
        expect(new URL(page.url()).pathname).toBe("/");
        expect(await page.locator(".ws-file", { hasText: "other-team.txt" }).count()).toBe(1);
        expect(downloadEvents).toHaveLength(0);

        // Current download 401: recognized RequestError reaches the real shell sign-in path.
        await selectTeam(page, teamA.teamName);
        await page.waitForFunction((t) => (document.querySelector(".ws-file .file-name")?.textContent ?? "").includes(t), "dl.bin", { timeout: 10_000 });
        await page.locator(".ws-file-dl").focus();
        await page.keyboard.press("Enter");
        await page.waitForURL((url) => url.pathname === "/login", { timeout: 10_000 });
        expect(new URL(page.url()).pathname).toBe("/login");
        expect(downloadEvents).toHaveLength(0);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 90_000);
  }
});
