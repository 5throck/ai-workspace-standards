/**
 * Deterministic browser E2E for chat attachments (design
 * 2026-12-20-co-workspace-attachments-design, remediation 2026-12-22).
 *
 * An in-process gateway (OS-assigned port) over mkdtemp fixtures, real Chromium via
 * Playwright, fake Hermes reading the staged file through the delivered message path.
 * Covers both composer UIs:
 *   - modular workspace (`/`): attach button → upload chip → send → runtime reads file →
 *     assistant bubble + staging cleanup; also asserts the stale-tab reload chip exists;
 *   - legacy workspace (`/legacy`): same upload/send/read/cleanup flow.
 * Skips (does not fail) when no Chromium/Chrome binary is available.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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

const ROOTS: string[] = [];
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";
let dataDir = "";

beforeAll(async () => {
  if (!chromium) return;
  const root = mkdtempSync(join(tmpdir(), "gw-attachments-browser-"));
  ROOTS.push(root);
  dataDir = join(root, "data");
  const workspaceDir = join(root, "ws");
  const seedHome = join(root, "seed");
  const binDir = join(root, "bin");
  mkdirSync(workspaceDir, { recursive: true });
  mkdirSync(seedHome, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  const fakeHermes = join(binDir, "fake-hermes.ts");
  writeFileSync(
    fakeHermes,
    `import { readFileSync } from "node:fs";
const input = await Bun.stdin.text();
let out = "no-attachment";
const m = input.match(/Attached files[^\\n]*\\n([^\\n]+)/);
if (m) {
  const p = m[1].match(/->\\s+(\\S+)/);
  if (p) out = "ATTACHMENT:" + readFileSync(p[1], "utf8");
}
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-browser", timestamp: 1 }));
console.log(JSON.stringify({ type: "text", text: out, timestamp: 2 }));
console.log(JSON.stringify({ type: "result", session_id: "sess-browser", exit_code: 0, text: out, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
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
  const alice = state.users.createUser({
    email: "alice@attachments-browser.test",
    name: "Alice Browser",
    password: "browser-password-1",
    role: "user",
  })!;
  const projectDir = join(root, "project");
  const hermesHome = join(root, "hermes");
  mkdirSync(projectDir, { recursive: true });
  mkdirSync(hermesHome, { recursive: true });
  state.registry.upsert({
    tenantId: "att-browser-1",
    variant: "co-architect",
    status: "ready",
    createdAt: new Date().toISOString(),
    projectDir,
    hermesHome,
    sessions: 0,
    inputTokens: 0,
    outputTokens: 0,
    ownerPrincipal: alice.principal,
    name: "Browser Team",
  });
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

async function waitForNoStagingDirs(): Promise<void> {
  const dir = join(dataDir, "attachments");
  for (let i = 0; i < 50; i++) {
    const leftovers = existsSync(dir) ? readdirSync(dir).filter((n) => n.startsWith("turn-")) : [];
    if (leftovers.length === 0) return;
    await Bun.sleep(100);
  }
  throw new Error("attachment staging directory was not released after the turn");
}

async function freshContextPage(): Promise<{ browser: import("playwright").Browser; page: import("playwright").Page; errors: string[] }> {
  const browser = await chromium!.launch(browserLaunchOpts!);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const cookie = await cookieFor("alice", "browser-password-1");
  await ctx.addCookies([{ name: "gw_session", value: cookie.slice("gw_session=".length), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return { browser, page, errors };
}

describe("chat attachments browser E2E (real Chromium; skips without a browser)", () => {
  maybe("modular workspace: attach → upload chip → send → runtime reads file → cleanup", async () => {
    const { browser, page, errors } = await freshContextPage();
    try {
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-attach");
      await page.waitForFunction(() => document.querySelector(".ws-header .pname")?.textContent?.includes("Browser Team"));
      // Stale-tab guard is present and hidden until /health.webBuild changes.
      const updateChip = page.locator(".ws-update-chip");
      expect(await updateChip.count()).toBe(1);
      expect(await updateChip.getAttribute("class")).toContain("ws-hidden");

      await page.locator('input[type="file"]').setInputFiles({
        name: "browser-note.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("hello from modular browser"),
      });
      await page.waitForSelector(".ws-attach-chip .ws-attach-remove");
      expect(await page.locator(".ws-attach-chip").textContent()).toContain("browser-note.txt");
      await page.waitForFunction(() => !(document.querySelector("button.ws-send") as HTMLButtonElement | null)?.disabled);
      await page.locator(".ws-composer textarea").fill("Please read the attached note.");
      await page.locator("button.ws-send").click();
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll(".ws-log .ws-msg.assistant .body")].some((el) =>
            el.textContent?.includes("ATTACHMENT:hello from modular browser"),
          ),
        undefined,
        { timeout: 20_000 },
      );
      expect(await page.locator(".ws-attach-chip").count()).toBe(0);
      await waitForNoStagingDirs();
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 40_000);

  maybe("legacy workspace: attach → upload chip → send → runtime reads file → cleanup", async () => {
    const { browser, page, errors } = await freshContextPage();
    try {
      await page.goto(`${baseUrl}/legacy`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#attachBtn");
      await page.waitForFunction(() => document.querySelector("#pnameLabel")?.textContent?.includes("Browser Team"));
      await page.locator("#attachInput").setInputFiles({
        name: "legacy-note.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("hello from legacy browser"),
      });
      await page.waitForSelector("#composerAttachments .attachChip .rm");
      expect(await page.locator("#composerAttachments").textContent()).toContain("legacy-note.txt");
      await page.waitForFunction(() => !(document.querySelector("#send") as HTMLButtonElement | null)?.disabled);
      await page.locator("#message").fill("Please read the attached note.");
      await page.locator("#send").click();
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll("#log .msg.assistant")].some((el) =>
            el.textContent?.includes("ATTACHMENT:hello from legacy browser"),
          ),
        undefined,
        { timeout: 20_000 },
      );
      expect(await page.locator("#composerAttachments .attachChip").count()).toBe(0);
      await waitForNoStagingDirs();
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 40_000);
});
