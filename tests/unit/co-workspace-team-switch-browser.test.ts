/**
 * Team-switch async-ownership browser E2E (design
 * docs/designs/2026-12-27-co-workspace-web-ownership-design.md).
 *
 * Ordinary user interaction with DELAYED/HELD requests: real Chromium via Playwright over
 * an in-process gateway (mkdtemp fixtures, fake Hermes). Playwright route interception
 * delays, fails or HOLDS specific gateway responses the way a slow network does, so stale
 * completions land while the user is already on another team. No exploit tests, no live
 * data. Skips (does not fail) when no Chromium/Chrome binary is available.
 *
 * Fixture rule (reliability review): every scenario seeds its OWN user with its own
 * teams — no test mutates another test's fixture. The empty-list scenario therefore
 * deletes the ONLY team of its own user (deleting team A while B exists can never
 * produce an empty list), and the hold scenario genuinely holds team A's completion
 * (route-held dispatch response) while B is active — at desktop (1280) and 375 px.
 *
 * Covered: mid-turn empty team list parks the view and cannot be repopulated; a stale
 * upload failure and a stale cancel failure never paint the new team's status line; a
 * held-then-released stale turn completion leaves the new team's composer, busy chip and
 * log intact, and returning to team A (A-B-A) shows the completed turn without
 * re-owning anything.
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

const ROOTS: string[] = [];
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";
let userSeq = 0;

/** One fresh, independent fixture user per scenario: login + N owned teams. Tenant ids
 * are uniquified per user — the registry is keyed by tenantId, so a shared id across
 * scenarios would silently merge two users into one team (and share its turns). */
type FixtureUser = { loginId: string; password: string; principal: string; tenantIds: string[] };
async function seedUser(teams: Array<[string, string]>): Promise<FixtureUser> {
  const n = ++userSeq;
  // Every fixture user logs in once from the SAME loopback IP; the login limiter
  // (10 / 15 min per IP) would 429 the file's later scenarios. Reset it per seed —
  // the bucket is per-process test state, not a production data path.
  state.loginLimiter.reset();
  const loginId = `switch-user-${n}`;
  const password = `browser-password-${n}`;
  const user = state.users.createUser({
    email: `${loginId}@switch-browser.test`,
    name: `Switch User ${n}`,
    password,
    role: "user",
  })!;
  const principal = user.principal;
  const tenantIds: string[] = [];
  for (const [base, name] of teams) {
    const tenantId = `${base}-u${n}`;
    // Real storage layout: tenantFolderOf() anchors on hermesHome's parent and the
    // delete guard requires the folder to live under <dataDir>/storage/<principal>/.
    const tenantFolder = join(dataDirOf(), "storage", principal, tenantId);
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

let dataDirCache = "";
function dataDirOf(): string {
  return dataDirCache;
}

beforeAll(async () => {
  if (!chromium) return;
  const root = mkdtempSync(join(tmpdir(), "gw-team-switch-browser-"));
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
// the user's message is everything after the last marker (later turns have no marker).
const marker = input.lastIndexOf("---");
const message = marker >= 0 ? input.slice(marker + 3).trim() : input.slice(0, 40);
console.log(JSON.stringify({ type: "system", subtype: "init", model: "fake", session_id: "sess-switch", timestamp: 1 }));
if (input.includes("SLOW")) await Bun.sleep(1500);
console.log(JSON.stringify({ type: "text", text: "echo: " + message, timestamp: 2 }));
console.log(JSON.stringify({ type: "result", session_id: "sess-switch", exit_code: 0, text: "echo: " + message, tokens: { input: 1, output: 1, total: 2 }, duration_ms: 5, timestamp: 3 }));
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
async function cookieFor(loginId: string, password: string): Promise<string> {
  // Login is rate-limited — one session per fixture user for the whole file.
  const cached = cookieCache.get(loginId);
  if (cached) return cached;
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId, password }),
    redirect: "manual",
  });
  expect(res.status).toBe(200);
  const raw = (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  expect(raw).toContain("gw_session=");
  cookieCache.set(loginId, raw);
  return raw;
}

const maybe = test.skipIf(!chromium);

type Viewport = { width: number; height: number };
const DESKTOP: Viewport = { width: 1280, height: 800 };
const MOBILE: Viewport = { width: 375, height: 812 };

async function freshContextPage(
  user: FixtureUser,
  viewport: Viewport = DESKTOP,
): Promise<{ browser: import("playwright").Browser; page: import("playwright").Page; errors: string[] }> {
  const browser = await chromium!.launch(browserLaunchOpts!);
  const ctx = await browser.newContext({ viewport, locale: "en-US" });
  const cookie = await cookieFor(user.loginId, user.password);
  await ctx.addCookies([{ name: "gw_session", value: cookie.slice("gw_session=".length), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return { browser, page, errors };
}

/** Status line is the mount-global announcement surface (`app.say`). */
const statusLine = (page: import("playwright").Page) => page.locator('div.ws-note[role="status"]');

/** Select a team by clicking its sidebar row — never rely on boot default order. */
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

async function composerParked(page: import("playwright").Page): Promise<void> {
  await page.waitForFunction(() => {
    const send = document.querySelector("button.ws-send") as HTMLButtonElement | null;
    const input = document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null;
    return Boolean(send?.disabled && input?.disabled);
  }, undefined, { timeout: 5_000 });
}

/** Point-in-time read (no waiting): are the composer controls disabled right now? */
async function composerBlockedNow(page: import("playwright").Page): Promise<boolean> {
  return page.evaluate(() => {
    const send = document.querySelector("button.ws-send") as HTMLButtonElement | null;
    const input = document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null;
    return Boolean(send?.disabled && input?.disabled);
  });
}

/** Point-in-time read (no waiting): is the Stop button visible AND enabled right now? */
async function stopEnabledNow(page: import("playwright").Page): Promise<boolean> {
  return page.evaluate(() => {
    const stop = document.querySelector("button.ws-stop") as HTMLButtonElement | null;
    return Boolean(stop && !stop.classList.contains("ws-hidden") && !stop.disabled);
  });
}

/** Point-in-time read (no waiting): are composer, input AND attach all disabled? */
async function composerFullyBlockedNow(page: import("playwright").Page): Promise<boolean> {
  return page.evaluate(() => {
    const send = document.querySelector("button.ws-send") as HTMLButtonElement | null;
    const input = document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null;
    const attach = document.querySelector("button.ws-attach") as HTMLButtonElement | null;
    return Boolean(send?.disabled && input?.disabled && attach?.disabled);
  });
}

async function waitForTurnRecorded(tenantId: string, min = 1): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if ((state!.turns.list(tenantId)?.length ?? 0) >= min) return;
    await Bun.sleep(50);
  }
  throw new Error(`turn for ${tenantId} was never recorded`);
}

describe("team-switch async ownership browser E2E (real Chromium; skips without a browser)", () => {
  maybe("mid-turn empty team list parks the view and no late response repopulates it", async () => {
    // Independent fixture: this user owns EXACTLY ONE team, so deleting it produces a
    // genuinely empty authorized list (deleting A while B exists cannot test this).
    const only = await seedUser([["own-solo-team", "Solo Team"]]);
    const { browser, page, errors } = await freshContextPage(only);
    try {
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Solo Team");
      await composerReady(page);

      // Start a slow turn so the empty-list transition has a live turn to detach.
      await page.locator(".ws-composer textarea").fill("SLOW turn one");
      await page.locator("button.ws-send").click();
      await page.waitForFunction(() => {
        const b = document.querySelector("button.ws-stop") as HTMLButtonElement | null;
        return Boolean(b && !b.classList.contains("ws-hidden"));
      }, undefined, { timeout: 15_000 });
      await page.waitForFunction(() => {
        const chip = document.querySelector(".ws-activity");
        return Boolean(chip && !chip.classList.contains("ws-hidden"));
      }, undefined, { timeout: 5_000 });

      // Ordinary interaction: delete the only team through its row button + confirm.
      page.on("dialog", (dialog) => void dialog.accept());
      await page.locator(".ws-list li").filter({ hasText: "Solo Team" }).locator("button.del").click();
      await page.waitForFunction(() => location.hash === "", undefined, { timeout: 10_000 });
      await page.waitForFunction(
        () => document.querySelector(".ws-header .pname")?.textContent === "",
        undefined,
        { timeout: 10_000 },
      );
      // Transcript cleared to the select hint; composer parked (disabled).
      await page.waitForFunction(
        () => document.querySelector(".ws-log")?.textContent?.includes("Select or start a session"),
        undefined,
        { timeout: 10_000 },
      );
      await composerParked(page);
      const chipHidden = await page.locator(".ws-activity.ws-hidden").count();
      expect(chipHidden).toBe(1);
      const stopHidden = await page.locator("button.ws-stop.ws-hidden").count();
      expect(stopHidden).toBe(1);
      // The list is GENUINELY empty — the sidebar shows the no-teams note.
      await page.waitForFunction(
        () => document.querySelector(".ws-scroll")?.textContent?.includes("No teams yet"),
        undefined,
        { timeout: 10_000 },
      );

      // No late response repopulates: the delete killed the tenant's active run AND
      // purged its turn rows (deleteTenantData), so there is nothing to wait for in the
      // turns store. Instead wait past the fake-hermes completion horizon — if any late
      // completion could repaint, it would have landed by now — and assert the view is
      // still parked and the list still empty.
      await Bun.sleep(2_500);
      expect(await page.locator(".ws-activity.ws-hidden").count()).toBe(1);
      expect(await composerStillParked(page)).toBe(true);
      expect(await page.locator(".ws-scroll .ws-list li").count()).toBe(0);
      expect(await page.locator(".ws-scroll").textContent()).toContain("No teams yet");
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);

  maybe("a stale upload failure never paints the new team's status line", async () => {
    const user = await seedUser([["own-upload-a", "Upload Team A"], ["own-upload-b", "Upload Team B"]]);
    const { browser, page, errors } = await freshContextPage(user);
    try {
      // The upload for the departed team fails after the user has already switched.
      await page.route(
        (url) => url.pathname.startsWith(`/tenants/own-upload-a/attachments`),
        async (route) => {
          await Bun.sleep(800);
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "delayed upload failure" }),
          });
        },
      );
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Upload Team A");
      await composerReady(page);

      await page.locator('input[type="file"]').setInputFiles({
        name: "stale-note.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("stale upload"),
      });
      await page.waitForSelector(".ws-attach-chip"); // chip shows while the upload is in flight
      // Switch away while the upload is still pending — B's composer must NOT stay
      // blocked by the departed team's in-flight upload (per-view upload count).
      await selectTeam(page, "Upload Team B");
      await composerReady(page);
      await Bun.sleep(1_400); // the delayed failure has landed by now

      expect(await statusLine(page).textContent()).toBe("");
      expect(await page.locator(".ws-attach-chip").count()).toBe(0); // the switch cleared them
      await composerReady(page); // busy state recomputed, composer usable on B
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);

  maybe("a stale cancel failure never paints the new team's status line", async () => {
    const user = await seedUser([["own-cancel-a", "Cancel Team A"], ["own-cancel-b", "Cancel Team B"]]);
    const { browser, page, errors } = await freshContextPage(user);
    try {
      await page.route(
        (url) => new RegExp(`/tenants/own-cancel-a/runs/[^/]+/cancel$`).test(url.pathname),
        async (route) => {
          await Bun.sleep(800);
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "delayed cancel failure" }),
          });
        },
      );
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Cancel Team A");
      await composerReady(page);

      await page.locator(".ws-composer textarea").fill("SLOW turn for stop");
      await page.locator("button.ws-send").click();
      await page.waitForFunction(() => {
        const b = document.querySelector("button.ws-stop") as HTMLButtonElement | null;
        return Boolean(b && !b.classList.contains("ws-hidden"));
      }, undefined, { timeout: 15_000 });
      await page.locator("button.ws-stop").click();
      // Switch away while the cancel POST is still in flight (it carries no abort).
      await selectTeam(page, "Cancel Team B");
      await composerReady(page);
      await Bun.sleep(1_400);

      expect(await statusLine(page).textContent()).toBe("");
      await composerReady(page);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);

  // The hold-completion scenario runs at BOTH verification widths (design: render the
  // primary task at 375 and 1280 CSS pixels).
  for (const [label, viewport] of [["desktop 1280px", DESKTOP], ["mobile 375px", MOBILE]] as const) {
    maybe(`a held team-A completion released while B is active leaves B intact at ${label} (and A-B-A does not re-own)`, async () => {
      const user = await seedUser([["own-hold-a", "Hold Team A"], ["own-hold-b", "Hold Team B"]]);
      const tenantA = user.tenantIds[0]!;
      const { browser, page, errors } = await freshContextPage(user, viewport);
      try {
        // HOLD team A's dispatch response: the request reaches the server (the turn
        // runs and completes there), but the client sees neither the x-run-id ack nor
        // any stream frame until the test releases the held route.
        let releaseA: (() => void) | null = null;
        const held = new Promise<void>((resolve) => {
          releaseA = resolve;
        });
        await page.route(`**/tenants/${tenantA}/chat`, async (route) => {
          try {
            const resp = await route.fetch(); // server executes the full SLOW turn
            await held;
            await route.fulfill({ response: resp });
          } catch {
            /* the client aborted at the team switch — the release lands nowhere */
          }
        });

        await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("button.ws-send");
        await selectTeam(page, "Hold Team A");
        await composerReady(page);

        // FAST prompt: the turn completes server-side (fast fake hermes) while the client
        // still sees nothing — the dispatch response stays HELD at the route. The hold is
        // released only after the user is active on B.
        await page.locator(".ws-composer textarea").fill("FAST held turn");
        await page.locator("button.ws-send").click();
        await page.waitForFunction(() => {
          const chip = document.querySelector(".ws-activity");
          return Boolean(chip && !chip.classList.contains("ws-hidden"));
        }, undefined, { timeout: 15_000 });
        await waitForTurnRecorded(tenantA); // server-side turn finished; response buffered, HELD
        await Bun.sleep(300);

        // Switch to B while A's completion is still held: B must be fully usable.
        await selectTeam(page, "Hold Team B");
        await composerReady(page);
        expect(await page.locator(".ws-activity:not(.ws-hidden)").count()).toBe(0);
        expect(await statusLine(page).textContent()).toBe("");

        // Release A's completion NOW — it lands while B is active (on an already
        // aborted fetch) and must repaint nothing on B.
        releaseA!();
        await Bun.sleep(800);
        expect(await page.locator(".ws-activity:not(.ws-hidden)").count()).toBe(0);
        await composerReady(page);
        expect(await statusLine(page).textContent()).toBe("");
        expect(errors).toEqual([]);

        // A-B-A: returning to A replays the completed turn from history and owns nothing
        // stale — composer usable, no busy chip, the answer visible exactly once.
        await selectTeam(page, "Hold Team A");
        await composerReady(page);
        expect(await page.locator(".ws-activity:not(.ws-hidden)").count()).toBe(0);
        await page.waitForFunction(
          () => document.querySelector(".ws-log")?.textContent?.includes("echo: FAST held turn"),
          undefined,
          { timeout: 10_000 },
        );
        const echoes = (await page.locator(".ws-log").textContent()).split("echo: FAST held turn").length - 1;
        expect(echoes).toBe(1);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 60_000);
  }
});

// ── stale teardown vs CURRENT controls (review round 2 behavioral proofs) ──────
// Terra review: a stale completion's finally must not recompute the CURRENT view's
// busy state (it re-enabled the composer mid-history-load and in the parked empty
// state), sequential uploads must re-check ownership per iteration, and the shared
// Stop button must be restored only by its own turn. Each proof makes the stale
// completion land deterministically via route-held responses.

describe("stale teardown cannot re-enable current controls (behavioral proofs)", () => {
  maybe("a stale upload settling cannot re-enable team B's composer while B's history is loading", async () => {
    const user = await seedUser([["own-guard-a", "Guard Team A"], ["own-guard-b", "Guard Team B"]]);
    const tenantA = user.tenantIds[0]!;
    const { browser, page, errors } = await freshContextPage(user);
    try {
      // Hold team A's attachment upload; delay team B's history so its load is still in
      // flight when the stale upload settles.
      let releaseUpload: (() => void) | null = null;
      const uploadHeld = new Promise<void>((resolve) => {
        releaseUpload = resolve;
      });
      await page.route(`**/tenants/${tenantA}/attachments*`, async (route) => {
        await uploadHeld;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ id: "att-stale", name: "stale.txt", size: 12 }),
        });
      });
      const tenantB = user.tenantIds[1]!;
      await page.route(`**/tenants/${tenantB}/history`, async (route) => {
        await Bun.sleep(1_500);
        await route.continue();
      });

      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Guard Team A");
      await composerReady(page);

      await page.locator('input[type="file"]').setInputFiles({
        name: "stale.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("stale upload"),
      });
      await page.waitForSelector(".ws-attach-chip"); // upload in flight, composer blocked

      // Switch to B: history load starts, composer disabled.
      await selectTeam(page, "Guard Team B");
      await composerParked(page);

      // Release the stale upload NOW — its finally fires while B's history is pending.
      releaseUpload!();
      await Bun.sleep(500); // the stale finally has fired by now

      // THE PROOF: the stale finally did not recompute B's busy state — the composer
      // is still disabled mid-history-load.
      expect(await composerBlockedNow(page)).toBe(true);

      // B's own history load recovers normally: composer usable once history lands.
      await composerReady(page);
      expect(await page.locator(".ws-attach-chip").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);

  maybe("a stale upload settling cannot re-enable the parked composer of an empty team list", async () => {
    const only = await seedUser([["own-park-solo", "Park Solo Team"]]);
    const tenantA = only.tenantIds[0]!;
    const { browser, page, errors } = await freshContextPage(only);
    try {
      let releaseUpload: (() => void) | null = null;
      const uploadHeld = new Promise<void>((resolve) => {
        releaseUpload = resolve;
      });
      await page.route(`**/tenants/${tenantA}/attachments*`, async (route) => {
        await uploadHeld;
        await route.fulfill({
          status: 500, // stale failure path: no status line, no busy recompute
          contentType: "application/json",
          body: JSON.stringify({ error: "delayed upload failure" }),
        });
      });

      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Park Solo Team");
      await composerReady(page);
      await page.locator('input[type="file"]').setInputFiles({
        name: "park.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("park upload"),
      });
      await page.waitForSelector(".ws-attach-chip");

      // Delete the only team while the upload is in flight: the view parks (composer
      // disabled, select hint).
      page.on("dialog", (dialog) => void dialog.accept());
      await page.locator(".ws-list li").filter({ hasText: "Park Solo Team" }).locator("button.del").click();
      await page.waitForFunction(() => location.hash === "", undefined, { timeout: 10_000 });
      await composerParked(page);

      // Release the stale upload: its failure path (guarded app.say) and finally
      // (guarded refreshBusy) fire against the parked view.
      releaseUpload!();
      await Bun.sleep(600);

      // THE PROOF: still parked — no re-enabled controls, no error note painted.
      expect(await composerBlockedNow(page)).toBe(true);
      expect(await statusLine(page).textContent()).toBe("");
      await page.waitForFunction(
        () => document.querySelector(".ws-log")?.textContent?.includes("Select or start a session"),
        undefined,
        { timeout: 10_000 },
      );
      // …and still parked past the completion horizon.
      await Bun.sleep(2_000);
      expect(await composerBlockedNow(page)).toBe(true);
      expect(await page.locator(".ws-scroll .ws-list li").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);

  maybe("file 2 of a batch whose view moved on is neither staged on B nor uploaded to A", async () => {
    const user = await seedUser([["own-batch-a", "Batch Team A"], ["own-batch-b", "Batch Team B"]]);
    const tenantA = user.tenantIds[0]!;
    const { browser, page, errors } = await freshContextPage(user);
    try {
      let uploadRequests = 0;
      let releaseFirst: (() => void) | null = null;
      const firstHeld = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      await page.route(`**/tenants/${tenantA}/attachments*`, async (route) => {
        uploadRequests++;
        if (uploadRequests === 1) {
          await firstHeld;
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ id: "att-1", name: "f1.txt", size: 5 }),
          });
          return;
        }
        await route.continue(); // a buggy second upload would land here
      });

      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Batch Team A");
      await composerReady(page);

      // Pick TWO files: f1 starts uploading (held), f2 waits for the sequential loop.
      await page.locator('input[type="file"]').setInputFiles([
        { name: "f1.txt", mimeType: "text/plain", buffer: Buffer.from("one") },
        { name: "f2.txt", mimeType: "text/plain", buffer: Buffer.from("two") },
      ]);
      await page.waitForSelector(".ws-attach-chip");

      // Switch to B while only f1's upload is in flight.
      await selectTeam(page, "Batch Team B");
      await composerReady(page);
      releaseFirst!();
      await Bun.sleep(600); // the loop's next iteration decision has happened by now

      // THE PROOF: exactly ONE upload request hit team A (f2 was never uploaded), and
      // team B staged nothing from the departed batch.
      expect(uploadRequests).toBe(1);
      expect(await page.locator(".ws-attach-chip").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);

  maybe("a stale cancel cannot re-enable the current turn's Stop; a new turn initializes it", async () => {
    const user = await seedUser([["own-stop-a", "Stop Team A"], ["own-stop-b", "Stop Team B"]]);
    const tenantA = user.tenantIds[0]!;
    const tenantB = user.tenantIds[1]!;
    const { browser, page, errors } = await freshContextPage(user);
    try {
      // Hold BOTH teams' run-cancel POSTs so each cancel's finally can be staged
      // deterministically.
      let releaseCancelA: (() => void) | null = null;
      const cancelAHeld = new Promise<void>((resolve) => {
        releaseCancelA = resolve;
      });
      await page.route(`**/tenants/${tenantA}/runs/*/cancel`, async (route) => {
        await cancelAHeld;
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "stale cancel failure" }) });
      });
      let releaseCancelB: (() => void) | null = null;
      const cancelBHeld = new Promise<void>((resolve) => {
        releaseCancelB = resolve;
      });
      await page.route(`**/tenants/${tenantB}/runs/*/cancel`, async (route) => {
        await cancelBHeld;
        await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
      });

      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("button.ws-send");
      await selectTeam(page, "Stop Team A");
      await composerReady(page);

      // Turn 1 on A: ack → Stop visible; click it (cancel POST held, button disabled).
      await sendSlowTurn(page, "SLOW stop one");
      await stopVisible(page);
      expect(await stopEnabledNow(page)).toBe(true);
      await page.locator("button.ws-stop").click();

      // Switch to B while A's cancel is still in flight.
      await selectTeam(page, "Stop Team B");
      await composerReady(page);

      // Turn 2 on B: ack → Stop visible again. THE INIT PROOF: a fresh turn arms an
      // ENABLED Stop even though A's cancel (and its disabled flag) never settled.
      await sendSlowTurn(page, "SLOW stop two");
      await stopVisible(page);
      expect(await stopEnabledNow(page)).toBe(true);

      // Click B's Stop: B's own cancel is now in flight (held) — the button is B's
      // cancel-in-flight indicator.
      await page.locator("button.ws-stop").click();
      await page.waitForFunction(() => {
        const stop = document.querySelector("button.ws-stop") as HTMLButtonElement | null;
        return Boolean(stop && stop.disabled);
      }, undefined, { timeout: 5_000 });

      // Release A's STALE cancel: neither its error path nor its finally may touch B.
      releaseCancelA!();
      await Bun.sleep(500);

      // THE PROOF: B's Stop is STILL disabled — the stale finally did not clear the
      // current turn's cancel indicator — and B's status line stays empty.
      expect(await page.evaluate(() => (document.querySelector("button.ws-stop") as HTMLButtonElement).disabled)).toBe(true);
      expect(await statusLine(page).textContent()).toBe("");

      // B's own cancel settles: the view ends in a sane state (Stopped painted, or the
      // turn already tore the stream down) and the composer recovers.
      releaseCancelB!();
      await page.waitForFunction(
        () => {
          const log = document.querySelector(".ws-log")?.textContent ?? "";
          const stop = document.querySelector("button.ws-stop") as HTMLButtonElement | null;
          return log.includes("Stopped") || !stop || stop.classList.contains("ws-hidden");
        },
        undefined,
        { timeout: 10_000 },
      );
      await composerReady(page);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  // ── final ownership review: same-tenant reselect + history-loading blocking ────
  describe("same-tenant reselect and history-loading state (final review proofs)", () => {
    maybe("same-tenant reselect is idempotent: an in-flight upload still refreshes the UI and recovers the composer", async () => {
      const user = await seedUser([["own-idem-a", "Idem Team A"], ["own-idem-b", "Idem Team B"]]);
      const tenantA = user.tenantIds[0]!;
      const { browser, page, errors } = await freshContextPage(user);
      try {
        let releaseUpload: (() => void) | null = null;
        const uploadHeld = new Promise<void>((resolve) => {
          releaseUpload = resolve;
        });
        await page.route(`**/tenants/${tenantA}/attachments*`, async (route) => {
          await uploadHeld;
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ id: "att-idem", name: "idem.txt", size: 9 }),
          });
        });

        await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("button.ws-send");
        await selectTeam(page, "Idem Team A");
        await composerReady(page);

        await page.locator('input[type="file"]').setInputFiles({
          name: "idem.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("idem upload"),
        });
        await page.waitForSelector(".ws-attach-chip"); // upload in flight (dots shown)

        // Re-click the OPEN team's row: the selection is unchanged.
        await selectTeam(page, "Idem Team A");
        releaseUpload!();
        await Bun.sleep(500);

        // THE FIX: the completion is still OWNED by this view — the chip re-rendered
        // (uploading dots replaced by the remove button) and the composer recovered.
        expect((await page.locator(".ws-attach-state").textContent())).toBe("Ready");
        expect(await page.locator(".ws-attach-remove").count()).toBe(1);
        await composerReady(page);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 60_000);

    maybe("same-tenant reselect keeps a live turn streaming — the stream is not detached", async () => {
      const user = await seedUser([["own-idem2-a", "Idem Team Two"], ["own-idem2-b", "Second Idem Team"]]);
      const tenantA = user.tenantIds[0]!;
      const { browser, page, errors } = await freshContextPage(user);
      try {
        await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("button.ws-send");
        await selectTeam(page, "Idem Team Two");
        await composerReady(page);

        await page.locator(".ws-composer textarea").fill("SLOW idem turn");
        await page.locator("button.ws-send").click();
        await page.waitForFunction(() => {
          const b = document.querySelector("button.ws-stop") as HTMLButtonElement | null;
          return Boolean(b && !b.classList.contains("ws-hidden"));
        }, undefined, { timeout: 15_000 });

        // Re-click the OPEN team mid-turn: the live stream must keep running.
        await selectTeam(page, "Idem Team Two");
        await Bun.sleep(500);

        // THE FIX: still owned — Stop visible, activity chip alive (no detach/abort).
        expect(await page.evaluate(() => {
          const stop = document.querySelector("button.ws-stop") as HTMLButtonElement | null;
          const chip = document.querySelector(".ws-activity");
          return Boolean(stop && !stop.classList.contains("ws-hidden") && chip && !chip.classList.contains("ws-hidden"));
        })).toBe(true);
        await waitForTurnRecorded(tenantA);
        await page.waitForFunction(
          () => document.querySelector(".ws-log")?.textContent?.includes("echo: SLOW idem turn"),
          undefined,
          { timeout: 10_000 },
        );
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 60_000);

    maybe("fresh-account zero-team boot parks the composer with the visible hint (null selection is never idempotent)", async () => {
      // A brand-new account owns NO teams: boot's loadTeams → selectTeam(null) fires
      // with currentTeam already null — the (fixed) null idempotence skip would leave
      // the composer ENABLED. The park must always apply.
      const fresh = await seedUser([]);
      const { browser, page, errors } = await freshContextPage(fresh);
      try {
        await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("button.ws-send");
        // The sidebar settled (genuinely empty) before asserting the parked state.
        await page.waitForFunction(
          () => document.querySelector(".ws-scroll")?.textContent?.includes("No teams yet"),
          undefined,
          { timeout: 10_000 },
        );
        // THE FIX: transcript shows the select hint; composer + attach fully parked.
        await page.waitForFunction(
          () => document.querySelector(".ws-log")?.textContent?.includes("Select or start a session"),
          undefined,
          { timeout: 10_000 },
        );
        expect(await composerFullyBlockedNow(page)).toBe(true);
        expect(await page.locator(".ws-list li").count()).toBe(0);
        // And it STAYS parked — no late response repopulates anything.
        await Bun.sleep(700);
        expect(await composerFullyBlockedNow(page)).toBe(true);
        expect((await page.locator(".ws-log").textContent()).includes("Select or start a session")).toBe(true);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 60_000);

    maybe("history loading keeps composer and attach disabled and prevents uploads until it settles", async () => {
      const user = await seedUser([["own-hist-a", "Hist Block A"], ["own-hist-b", "Hist Block B"]]);
      const tenantB = user.tenantIds[1]!;
      const { browser, page, errors } = await freshContextPage(user);
      try {
        // Delay team B's history replay so the loading state is observable.
        await page.route(`**/tenants/${tenantB}/history`, async (route) => {
          await Bun.sleep(1_500);
          await route.continue();
        });

        await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("button.ws-send");
        await selectTeam(page, "Hist Block A");
        await composerReady(page);

        // Positive control: uploads work on a settled view.
        await page.locator('input[type="file"]').setInputFiles({
          name: "ok.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("control upload"),
        });
        await page.waitForSelector(".ws-attach-chip");
        await page.waitForFunction(
          () => document.querySelector(".ws-attach-state")?.textContent === "Ready",
          undefined,
          { timeout: 10_000 },
        );
        await composerReady(page);

        // Switch to B: history replay pending — EVERYTHING stays closed.
        await selectTeam(page, "Hist Block B");
        await composerParked(page);
        expect(await composerFullyBlockedNow(page)).toBe(true); // send + input + attach

        // THE FIX: an upload attempt during pending history is REFUSED — no chip.
        await page.locator('input[type="file"]').setInputFiles({
          name: "too-early.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("must not stage"),
        });
        await Bun.sleep(400);
        expect(await page.locator(".ws-attach-chip").count()).toBe(0);

        // History settles: composer fully re-armed, uploads work again.
        await composerReady(page);
        await page.locator('input[type="file"]').setInputFiles({
          name: "after.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("after history"),
        });
        await page.waitForSelector(".ws-attach-chip", { timeout: 10_000 });
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }, 60_000);
  });
});

/** Fill the composer and dispatch; wait until the run is live enough for Stop. */
async function sendSlowTurn(page: import("playwright").Page, message: string): Promise<void> {
  await page.locator(".ws-composer textarea").fill(message);
  await page.locator("button.ws-send").click();
}

async function stopVisible(page: import("playwright").Page): Promise<void> {
  await page.waitForFunction(() => {
    const b = document.querySelector("button.ws-stop") as HTMLButtonElement | null;
    return Boolean(b && !b.classList.contains("ws-hidden"));
  }, undefined, { timeout: 15_000 });
}

async function composerStillParked(page: import("playwright").Page): Promise<boolean> {
  return page.evaluate(() => {
    const send = document.querySelector("button.ws-send") as HTMLButtonElement | null;
    const input = document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null;
    return Boolean(send?.disabled && input?.disabled);
  });
}
