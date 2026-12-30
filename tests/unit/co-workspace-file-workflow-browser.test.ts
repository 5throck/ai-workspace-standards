/**
 * File-workflow browser E2E (design
 * docs/designs/2026-12-27-co-workspace-file-workflow-design.md). Real Chromium via
 * Playwright over an in-process gateway (mkdtemp fixtures, fake Hermes, synthetic files).
 * No live data, no exploit tests. Skips (does not fail) without a browser.
 *
 * Covered: byte-exact downloads through the real UI (blob anchor → Playwright download
 * event) at desktop and 375 px, with an English and a localized Korean filename; the text
 * preview preserved on its own route; a binary over the preview's 256 KB cap still
 * downloads; keyboard-operable file rows and Download buttons; the attachment lifecycle
 * (Waiting → Uploading → Ready / Failed) with the ready-count live status, draft
 * editable during staging, Send gated on pending uploads and unresolved failures,
 * explicit per-file retry, focus preserved on removal, and only ready ids reaching the
 * chat dispatch; team switches suppressing in-flight uploads and downloads.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

// Deterministic synthetic binary, sized over the 256 KB text-preview cap on purpose:
// the design offers Download even when Preview is unavailable.
const BINARY = Uint8Array.from({ length: 300 * 1024 }, (_, i) => (i * 17 + 3) % 256);
const NOTES = "meeting notes fixture (Q4)\nline two\n";
const KO_NOTES = "회의록: 워크스페이스 정리 완료.\n";

const ROOTS: string[] = [];
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";
let dataDirCache = "";
let userSeq = 0;

type FixtureTeam = { tenantId: string; teamName: string };
type FixtureUser = { loginId: string; password: string; principal: string; teams: FixtureTeam[] };
async function seedUserWithTeams(base: string, teamNames: string[]): Promise<FixtureUser> {
  const n = ++userSeq;
  state.loginLimiter.reset(); // per-process test state; see team-switch suite note
  const loginId = `files-user-${n}`;
  const password = `files-password-${n}`;
  const user = state.users.createUser({ email: `${loginId}@files-browser.test`, name: `Files User ${n}`, password, role: "user" })!;
  const teams: FixtureTeam[] = [];
  teamNames.forEach((teamName, i) => {
    const tenantId = `${base}-u${n}-${i}`;
    const tenantFolder = join(dataDirCache, "storage", user.principal, tenantId);
    const projectDir = join(tenantFolder, "project");
    mkdirSync(projectDir, { recursive: true });
    mkdirSync(join(tenantFolder, "hermes-home"), { recursive: true });
    writeFileSync(join(projectDir, "binary.bin"), BINARY);
    writeFileSync(join(projectDir, "notes.txt"), NOTES, "utf8");
    writeFileSync(join(projectDir, "보고서.txt"), KO_NOTES, "utf8");
    state.registry.upsert({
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
    teams.push({ tenantId, teamName });
  });
  return { loginId, password, principal: user.principal, teams };
}

beforeAll(async () => {
  if (!chromium) return;
  const root = mkdtempSync(join(tmpdir(), "gw-file-workflow-"));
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
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-files", timestamp: 1 }));
console.log(JSON.stringify({ type: "text", text: "echo: " + message, timestamp: 2 }));
console.log(JSON.stringify({ type: "result", session_id: "sess-files", exit_code: 0, text: "echo: " + message, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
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

// Chromium encodes a download's filename with the browser process locale: under POSIX/C a
// Korean name is unrepresentable and becomes "download" (T-20261229-004). Pin UTF-8 so the
// filename assertions test the app, not the host's locale.
const UTF8_LOCALE_ENV = { ...(process.env as Record<string, string>), LANG: "C.UTF-8", LC_ALL: "C.UTF-8" };

async function freshPage(
  user: FixtureUser,
  viewport: { width: number; height: number } = { width: 1280, height: 800 },
): Promise<{ browser: import("playwright").Browser; page: import("playwright").Page; errors: string[] }> {
  const browser = await chromium!.launch({ ...browserLaunchOpts!, env: UTF8_LOCALE_ENV });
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
  // Clicking the ACTIVE tab still issues a fresh listing (paintTabs always calls
  // ctl.setTab) whose repaint can replace row buttons mid-keyboard-action. Only
  // switch when another tab is active so the listing settles once before use.
  const filesTab = page.locator('.ws-tabs [role="tab"]').filter({ hasText: "Files" });
  if ((await filesTab.getAttribute("aria-selected")) !== "true") await filesTab.click();
  await page.waitForSelector(".ws-file .file-open", { timeout: 10_000 });
}

describe("file workflow browser E2E (real Chromium; skips without a browser)", () => {
  // The design's primary tasks render at BOTH verification widths.
  for (const [label, viewport] of [["desktop 1280px", { width: 1280, height: 800 }], ["mobile 375px", { width: 375, height: 812 }]] as const) {
    maybe(`byte-exact keyboard downloads (English + Korean names) and preserved text preview at ${label}`, async () => {
      const user = await seedUserWithTeams("files-dl", [`Files DL ${label}`]);
      const { browser, page, errors } = await freshPage(user, viewport);
      try {
        await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("button.ws-send");
        await selectTeam(page, user.teams[0]!.teamName);
        await openFilesTab(page);

        // Text preview preserved: keyboard Enter on the row's OPEN button. Locator
        // .press keeps focus + Enter bound to the live button if the list repaints.
        const notesOpen = page.locator(".ws-file", { hasText: "notes.txt" }).locator(".file-open");
        await notesOpen.press("Enter");
        await page.waitForFunction(() => document.querySelector(".ws-preview")?.textContent?.includes("meeting notes fixture (Q4)"), undefined, { timeout: 10_000 });

        // Binary download via keyboard: focus the Download button, press Enter. The
        // delivered bytes must match the fixture exactly.
        await openFilesTab(page);
        const dlButton = page.locator(".ws-file", { hasText: "binary.bin" }).locator("button.ws-file-dl");
        await dlButton.focus();
        const downloadPromise = page.waitForEvent("download", { timeout: 15_000 });
        await page.keyboard.press("Enter");
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe("binary.bin");
        const saved = await download.path();
        const bytes = new Uint8Array(readFileSync(saved!));
        expect(bytes.length).toBe(BINARY.length);
        expect(bytes.every((b, i) => b === BINARY[i]!)).toBe(true);

        // Localized filename downloads with its real name.
        const koButton = page.locator(".ws-file", { hasText: "보고서.txt" }).locator("button.ws-file-dl");
        await koButton.focus();
        const koPromise = page.waitForEvent("download", { timeout: 15_000 });
        await page.keyboard.press("Enter");
        const koDownload = await koPromise;
        expect(koDownload.suggestedFilename()).toBe("보고서.txt");
        expect(readFileSync((await koDownload.path())!, "utf8")).toBe(KO_NOTES);

        // A binary over the 256 KB preview cap still downloads (and previewing it
        // shows the bounded-preview note instead of breaking).
        await openFilesTab(page);
        await page.locator(".ws-file", { hasText: "binary.bin" }).locator(".file-open").click();
        await page.waitForFunction(() => document.querySelector(".ws-panel")?.textContent?.includes("exceeds the 256KB"), undefined, { timeout: 10_000 });
        expect(await page.locator(".ws-preview").count()).toBe(0);
        await openFilesTab(page);
        expect(await page.locator(".ws-file", { hasText: "binary.bin" }).locator("button.ws-file-dl").count()).toBe(1);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 90_000);
  }

  maybe("attachment lifecycle: Waiting/Uploading/Ready/Failed, ready count, retry, draft editable, only ready ids dispatch", async () => {
    const user = await seedUserWithTeams("files-up", ["Files Upload Team"]);
    const tenantId = user.teams[0]!.tenantId;
    const { browser, page, errors } = await freshPage(user);
    try {
      // Request #1: delayed success. Requests #2+: fail once, then succeed (retry path).
      let attachmentRequests = 0;
      await page.route(`**/tenants/${tenantId}/attachments*`, async (route) => {
        attachmentRequests++;
        if (attachmentRequests === 1) {
          await Bun.sleep(1_200); // delayed SUCCESS — still a real server staging
          await route.continue();
          return;
        }
        if (attachmentRequests === 2 || attachmentRequests === 4) {
          // bad.txt fails on its first attempt AND its explicit retry.
          await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "staging unavailable" }) });
          return;
        }
        await route.continue(); // good.txt + the settled retry stage for REAL
      });
      // Capture the dispatch payload: only READY ids may reach the chat route.
      let dispatchedAttachmentIds: string[] | null = null;
      await page.route(`**/tenants/${tenantId}/chat`, async (route) => {
        const payload = JSON.parse(route.request().postData() ?? "{}") as { attachmentIds?: string[] };
        dispatchedAttachmentIds = payload.attachmentIds ?? [];
        await route.continue();
      });

      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, user.teams[0]!.teamName);
      await composerReady(page);

      await page.locator('input[type="file"]').setInputFiles([
        { name: "slow.txt", mimeType: "text/plain", buffer: Buffer.from("slow") },
        { name: "bad.txt", mimeType: "text/plain", buffer: Buffer.from("bad") },
        { name: "good.txt", mimeType: "text/plain", buffer: Buffer.from("good") },
      ]);
      await page.waitForSelector(".ws-attach-chip");

      // Waiting is observable while the FIRST upload is in flight (sequential loop).
      await page.waitForFunction(
        () => [...document.querySelectorAll(".ws-attach-state")].some((n) => n.textContent === "Waiting"),
        undefined,
        { timeout: 5_000 },
      );
      // The draft is EDITABLE during staging.
      await page.locator(".ws-composer textarea").fill("draft text during staging");

      // Failure settles: the row stays VISIBLE as Failed with an explicit retry.
      await page.waitForFunction(
        () => [...document.querySelectorAll(".ws-attach-state")].some((n) => n.textContent === "Failed"),
        undefined,
        { timeout: 10_000 },
      );
      expect(await page.locator(".ws-attach-retry").count()).toBe(1);
      expect(await page.locator(".ws-attach-chip").count()).toBe(3); // draft uploads preserved
      expect(await page.locator(".ws-composer textarea").inputValue()).toBe("draft text during staging");
      // Send is gated while a failure remains unresolved.
      expect(await page.locator("button.ws-send").isDisabled()).toBe(true);

      // Explicit retry of the failed row: it re-stages (fails AGAIN here), and the row
      // stays visible with its retry affordance — the draft and ready uploads intact.
      await page.locator(".ws-attach-retry").click();
      await Bun.sleep(500); // the failing attempt settles quickly
      expect(await page.locator(".ws-attach-retry").count()).toBe(1);
      expect(await page.locator(".ws-attach-chip").count()).toBe(3);
      expect(await page.locator("button.ws-send").isDisabled()).toBe(true); // still gated

      // The failed row requires an explicit removal decision before sending.
      const badChip = page.locator(".ws-attach-chip", { hasText: "bad.txt" });
      await badChip.locator(".ws-attach-remove").click();
      await page.waitForFunction(() => document.querySelectorAll(".ws-attach-chip").length === 2, undefined, { timeout: 5_000 });
      // Ready count live status (no byte counts): 2 of 2 after the explicit removal.
      expect(await page.locator(".ws-attach-count").textContent()).toContain("2 of 2 files ready");

      // Only ready ids dispatch; the draft goes with them.
      await page.locator(".ws-composer textarea").fill("send with ready attachments");
      await page.locator("button.ws-send").click();
      const deadline = Date.now() + 10_000;
      while ((state!.turns.list(tenantId)?.length ?? 0) < 1) {
        if (Date.now() > deadline) throw new Error("turn was never recorded");
        await Bun.sleep(50);
      }
      expect(dispatchedAttachmentIds).not.toBeNull();
      expect(dispatchedAttachmentIds!.length).toBe(2); // only the READY staged ids
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  maybe("a team switch suppresses an in-flight upload and an in-flight download", async () => {
    const user = await seedUserWithTeams("files-mid", ["Mid-Flight Team A", "Mid-Flight Team B"]);
    const { browser, page, errors } = await freshPage(user);
    let downloadFired = false;
    try {
      let releaseUpload: (() => void) | null = null;
      const uploadHeld = new Promise<void>((resolve) => {
        releaseUpload = resolve;
      });
      await page.route(`**/tenants/${user.teams[0]!.tenantId}/attachments*`, async (route) => {
        await uploadHeld;
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "att-mid", name: "mid.txt", size: 4 }) });
      });
      let releaseDownload: (() => void) | null = null;
      const downloadHeld = new Promise<void>((resolve) => {
        releaseDownload = resolve;
      });
      await page.route(`**/tenants/${user.teams[0]!.tenantId}/download/**`, async (route) => {
        await downloadHeld;
        try {
          await route.continue();
        } catch {
          /* the suppressed page fetch already aborted */
        }
      });
      page.on("download", () => {
        downloadFired = true;
      });

      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, user.teams[0]!.teamName);
      await composerReady(page);

      await page.locator('input[type="file"]').setInputFiles({ name: "mid.txt", mimeType: "text/plain", buffer: Buffer.from("mid") });
      await page.waitForSelector(".ws-attach-chip");
      await openFilesTab(page);
      await page.locator(".ws-file", { hasText: "binary.bin" }).locator("button.ws-file-dl").click();

      // Switch to team B while BOTH are in flight.
      await selectTeam(page, user.teams[1]!.teamName);
      releaseUpload!();
      releaseDownload!();
      await Bun.sleep(1_000);

      expect(downloadFired).toBe(false); // the stale download never saved
      expect(await page.locator(".ws-attach-chip").count()).toBe(0); // B staged nothing
      await composerReady(page);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  maybe("keyboard-only failed-upload recovery works at 375 px with focus preserved on removal", async () => {
    const user = await seedUserWithTeams("files-mob", ["Files Mobile Team"]);
    const { browser, page, errors } = await freshPage(user, { width: 375, height: 812 });
    try {
      await page.route(`**/tenants/${user.teams[0]!.tenantId}/attachments*`, async (route) => {
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "staging unavailable" }) });
      });

      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, user.teams[0]!.teamName);
      await composerReady(page);

      await page.locator('input[type="file"]').setInputFiles({ name: "mob.txt", mimeType: "text/plain", buffer: Buffer.from("mobile") });
      await page.waitForFunction(
        () => [...document.querySelectorAll(".ws-attach-state")].some((n) => n.textContent === "Failed"),
        undefined,
        { timeout: 10_000 },
      );
      expect(await page.locator("button.ws-send").isDisabled()).toBe(true);

      // Keyboard-only removal: focus the failed chip's remove button, press Enter.
      await page.locator(".ws-attach-remove").focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.querySelectorAll(".ws-attach-chip").length === 0, undefined, { timeout: 5_000 });
      // Focus did NOT fall to the body — the attach button took over.
      const focusedIsAttach = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.classList?.contains("ws-attach"));
      expect(focusedIsAttach).toBe(true);
      expect(await page.locator("button.ws-send").isDisabled()).toBe(false);

      // Recovery complete: the composer submits normally at 375 px.
      await page.locator(".ws-composer textarea").fill("recovered at 375");
      await page.locator("button.ws-send").click();
      const deadline = Date.now() + 10_000;
      while ((state!.turns.list(user.teams[0]!.tenantId)?.length ?? 0) < 1) {
        if (Date.now() > deadline) throw new Error("turn was never recorded");
        await Bun.sleep(50);
      }
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 90_000);
});

async function composerReady(page: import("playwright").Page): Promise<void> {
  await page.waitForFunction(() => {
    const send = document.querySelector("button.ws-send") as HTMLButtonElement | null;
    const input = document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null;
    return Boolean(send && input && !send.disabled && !input.disabled);
  }, undefined, { timeout: 10_000 });
}
