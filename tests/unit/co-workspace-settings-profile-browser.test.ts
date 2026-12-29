/**
 * Settings and profile — browser acceptance (design
 * docs/designs/2026-12-27-co-workspace-settings-profile-design.md). Real Chromium via
 * Playwright over an in-process gateway with synthetic disposable accounts and the LOCAL
 * mail outbox only (no live data, no real account mutations, no deployment; skips without
 * a browser).
 *
 * Scenarios (design "Synthetic acceptance"):
 *   A. discoverable labeled entry, identity, three scope groups, keyboard open/Escape;
 *   B. browser preferences (theme / typography / voice) survive reload in one browser,
 *      the second browser keeps its own; composer reflects voice; the team retention
 *      setting's EDIT control is visible only to the authorized role (owner / password-set
 *      admin) and read-only with an explanation for a shared-team member;
 *   C. password change: invalid submissions route focus + field errors, one request per
 *      submit, success clears the credential inputs, the current session stays signed in
 *      and the other session is signed out (verified against the service), reopen is empty;
 *   D. email change with the local outbox: pending → wrong-key error (no claim) → confirmed
 *      with the mailed key, displayed email state refreshed from the service, key cleared;
 *   E. sessions: revoke other (current keeps working), sign-out everywhere requires inline
 *      confirmation and invalidates every session;
 *   F. Korean at 375 and 1280 CSS px with the 140% text setting: keyboard-only open,
 *      submit error, close; narrow dialog scrollable, no horizontal overflow.
 *   G. direct scope navigation (all scopes): labeled tablist + three tabs, roving
 *      tabindex, arrow/Home/End activation, pointer selection, one panel at a time, focus
 *      kept on the selected tab, panel scroll reset, read-only panel tab stop, keyboard
 *      targets reachable from the Account tab, focus return after Escape/Close;
 *   H. scope tab labels + tablist accessible name translated in all four locales;
 *   I. layout at 375 × 667 and 1280 × 800 with default and 140% text: Account facts and
 *      all three scope labels visible immediately without scroll or horizontal overflow,
 *      header + tabs + Close stay visible while the panel scrolls;
 *   J. scoped persistence + cross-scope feedback: locale/theme survive reload at the
 *      browser scope, retention state survives reopen at the team scope, reopening starts
 *      on Account, a locale switch keeps the active tab and focus, and an action settling
 *      in an inactive panel updates its own feedback without moving focus across scopes;
 *   K. modal focus trap walks the ACTUAL sequential stops: reverse wrap from a selected
 *      Browser/Team tab reaches Close, forward wrap returns to the selected tab (never an
 *      inactive roving tab), and the read-only Current team panel is a real stop both ways.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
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

let root = "";
let dataDir = "";
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";

const PASSWORD = `sp-${crypto.randomUUID()}`;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "gw-settings-browser-"));
  dataDir = join(root, "data");
  mkdirSync(join(root, "ws"), { recursive: true });
  mkdirSync(join(root, "seed"), { recursive: true });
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
      CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "200000",
    }),
  );
  const mkUser = (local: string, name: string, role: "user" | "admin" = "user") =>
    state!.users.createUser({ email: `${local}@settings.test`, name, password: PASSWORD, role })!;
  const user = mkUser("sp-user", "SP User");
  const member = mkUser("sp-member", "SP Member");
  const admin = mkUser("sp-admin", "SP Admin", "admin");
  mkUser("sp-pw", "SP PW");
  mkUser("sp-mail", "SP Mail");
  mkUser("sp-sess", "SP Sess");
  mkUser("sp-kr", "SP KR");
  state.users.createGroup({ groupId: "sp-group", name: "SP Group" });
  state.users.addMembers("sp-group", [member.principal]);
  const seedTeam = (tenantId: string, ownerPrincipal: string, name: string, extra: Record<string, unknown> = {}) => {
    // Shared teams map the group principal to the production `storage/shared` segment
    // (registry-db createTenant); a raw `group:<id>` directory is invalid on Windows.
    const storagePrincipal = ownerPrincipal.startsWith("group:") ? "shared" : ownerPrincipal;
    const folder = join(dataDir, "storage", storagePrincipal, tenantId);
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
      ownerPrincipal,
      name,
      ...extra,
    });
  };
  seedTeam("sp-mine", user.principal, "Mine Team");
  seedTeam("sp-shared", "group:sp-group", "Shared Team", { teamKind: "shared", ownerGroup: "sp-group" });
  void admin;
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
  if (root) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const maybe = test.skipIf(!chromium);

async function loginCookie(loginId: string, password = PASSWORD): Promise<string> {
  // Fixture-only: the in-process gateway's per-IP login limiter is reset between logins.
  (state as unknown as { loginLimiter?: { reset?: () => void } }).loginLimiter?.reset?.();
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId, password }),
    redirect: "manual",
  });
  expect(res.status).toBe(200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

async function freshPage(
  viewport: { width: number; height: number },
  loginId: string,
  opts: { locale?: string; textSize?: string } = {},
): Promise<{
  browser: import("playwright").Browser;
  ctx: import("playwright").BrowserContext;
  page: import("playwright").Page;
  errors: string[];
}> {
  const cookie = await loginCookie(loginId);
  const browser = await chromium!.launch(browserLaunchOpts!);
  const ctxLocale = opts.locale === "ko" ? "ko-KR" : opts.locale === "ja" ? "ja-JP" : opts.locale === "es" ? "es-ES" : "en-US";
  const ctx = await browser.newContext({ viewport, locale: ctxLocale });
  if (opts.locale || opts.textSize) {
    await ctx.addInitScript(
      ({ locale, textSize }: { locale?: string; textSize?: string }) => {
        try {
          if (locale) localStorage.setItem("gw-locale", locale);
          if (textSize) localStorage.setItem("gwa.text-size", textSize);
        } catch {
          /* storage unavailable */
        }
      },
      { locale: opts.locale, textSize: opts.textSize },
    );
  }
  await ctx.addCookies([{ name: "gw_session", value: cookie.slice("gw_session=".length), domain: "127.0.0.1", path: "/" }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return { browser, ctx, page, errors };
}

async function bootWorkspace(page: import("playwright").Page): Promise<void> {
  await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".ws-account-settings", { timeout: 15_000 });
  await page.waitForSelector(".ws-composer textarea", { timeout: 15_000 });
  // Teams finished loading (rows for team owners, or the parked hint for accounts
  // without teams) before any interaction.
  await page.waitForFunction(
    () => (document.querySelectorAll(".ws-list li").length > 0 || (document.querySelector(".ws-header .pname")?.textContent ?? "").trim().length > 0 || document.querySelector(".ws-composer textarea")?.disabled === true),
    undefined,
    { timeout: 15_000 },
  );
}

async function openSettings(page: import("playwright").Page): Promise<void> {
  await page.waitForSelector(".ws-account-settings");
  await page.locator(".ws-account-settings").click();
  await page.waitForSelector(".ws-modal-wrap .ws-modal", { timeout: 5_000 });
  await page.waitForFunction(() => document.querySelector("#ws-ac-sessions .ws-sess") !== null, undefined, { timeout: 10_000 });
}

/** Navigate the settings dialog's scope tabs (direct scope navigation). */
async function openScope(page: import("playwright").Page, scope: "account" | "browser" | "team"): Promise<void> {
  await page.locator(`#ws-scope-tab-${scope}`).click();
  await page.waitForFunction((s) => document.querySelector(`#ws-scope-panel-${s}`)?.hasAttribute("hidden") === false, scope, { timeout: 5_000 });
}

async function selectTeam(page: import("playwright").Page, name: string): Promise<void> {
  await page.locator(".ws-list li").filter({ hasText: name }).locator("button.ws-row").click();
  await page.waitForFunction((n) => (document.querySelector(".ws-header .pname")?.textContent ?? "").includes(n as string), name, { timeout: 10_000 });
}

describe("settings/profile — browser acceptance (real Chromium; skips without a browser)", () => {
  maybe("A. discoverable labeled entry, identity, three scope groups, keyboard open + Escape", async () => {
    const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, "sp-user");
    try {
      await bootWorkspace(page);
      const entry = page.locator(".ws-account-settings");
      expect(await entry.count()).toBe(1);
      expect(await entry.textContent()).toBe("Account settings"); // visible LABEL, not icon-only
      expect(await entry.getAttribute("aria-label")).toContain("sp-user");

      // Keyboard open: focus lands on the Account tab (direct scope navigation).
      await entry.focus();
      await page.keyboard.press("Enter");
      await page.waitForSelector(".ws-modal-wrap .ws-modal");
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("ws-scope-tab-account");
      expect(await page.locator("#ws-scope-tab-account").getAttribute("aria-selected")).toBe("true");

      // Clear scope groups with headings + explanations.
      expect(await page.locator(".ws-modal h3").textContent()).toBe("Account — @sp-user");
      expect(await page.locator("#ws-set-h-account").textContent()).toBe("Account");
      expect(await page.locator("#ws-set-h-browser").textContent()).toBe("This browser");
      expect(await page.locator("#ws-set-h-team").textContent()).toBe("Current team");
      const scopes = await page.locator(".ws-set-scope").allTextContents();
      expect(scopes.join(" | ")).toContain("Applies to your account everywhere you sign in.");
      expect(scopes.join(" | ")).toContain("Saved in this browser only");
      expect(scopes.join(" | ")).toContain("Applies only to the selected team");

      // Identity facts (read-only text with labels): display name, sign-in ID, email state.
      const facts = await page.locator(".ws-facts").first().locator(".ws-fact").allTextContents();
      expect(facts[0]).toContain("Display name");
      expect(facts[0]).toContain("SP User");
      expect(facts[1]).toContain("Sign-in ID");
      expect(facts[1]).toContain("sp-user");
      expect(facts[2]).toContain("Email");
      expect(facts[2]).toContain("No email on file");

      // Current team: name + audience + owner-editable retention (saved state Off).
      const teamFacts = await page.locator(".ws-facts").nth(1).locator(".ws-fact").allTextContents();
      expect(teamFacts[0]).toContain("Team name");
      expect(teamFacts[0]).toContain("Mine Team");
      expect(teamFacts[1]).toContain("Personal — only you can see it.");
      expect(await page.locator(".ws-retention-state").textContent()).toBe("Off — questions are not saved for search.");
      expect(await page.locator("#ws-set-retention").count()).toBe(1);
      expect(await page.locator("#ws-set-retention-save").isDisabled()).toBe(true);

      // Focus trap + Escape returns focus to the opener.
      await page.locator("#ws-ac-close").focus();
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest(".ws-modal"))).toBe(true);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null, undefined, { timeout: 5_000 });
      expect(await page.evaluate(() => document.activeElement?.classList.contains("ws-account-settings"))).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 30_000);

  maybe("B. browser preferences persist per browser + composer sync; team setting editable only for the authorized role", async () => {
    // Browser 1 (sp-user): change theme, typography, voice in the dialog.
    const one = await freshPage({ width: 1280, height: 800 }, "sp-user");
    try {
      await bootWorkspace(one.page);
      await openSettings(one.page);
      // Browser preferences live in the This browser scope panel.
      await openScope(one.page, "browser");
      expect(await one.page.locator("#ws-set-theme").inputValue()).toBe("system");
      await one.page.selectOption("#ws-set-theme", "dark");
      await one.page.selectOption("#ws-set-font", "modern");
      await one.page.selectOption("#ws-set-size", "127");
      expect(await one.page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
      expect(await one.page.evaluate(() => document.documentElement.style.getPropertyValue("--font"))).toContain("Avenir Next");
      expect(await one.page.evaluate(() => document.documentElement.style.fontSize)).toBe("127%");
      // Voice: same switch as the composer (the composer orb appears + stays in sync).
      expect(await one.page.locator(".ws-voice-orb.ws-hidden").count()).toBe(1);
      await one.page.locator("#ws-ac-voice-toggle").click();
      expect(await one.page.locator("#ws-ac-voice-toggle").getAttribute("aria-pressed")).toBe("true");
      expect(await one.page.locator(".ws-voice-orb:not(.ws-hidden)").count()).toBe(1);
      expect(await one.page.locator("#ws-set-browser-status").textContent()).toBe("Saved in this browser.");
      await one.page.keyboard.press("Escape");
      await one.page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null);

      // Reload in the SAME browser: all three preferences + voice survive.
      await one.page.reload({ waitUntil: "domcontentloaded" });
      await one.page.waitForSelector(".ws-account-settings", { timeout: 15_000 });
      expect(await one.page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
      expect(await one.page.evaluate(() => document.documentElement.style.fontSize)).toBe("127%");
      await one.page.waitForSelector(".ws-voice-orb:not(.ws-hidden)", { timeout: 5_000 });
      await openSettings(one.page);
      await openScope(one.page, "browser"); // reopening starts on Account; navigate back to This browser
      expect(await one.page.locator("#ws-scope-tab-account").getAttribute("aria-selected")).toBe("false");
      expect(await one.page.locator("#ws-set-theme").inputValue()).toBe("dark");
      expect(await one.page.locator("#ws-set-font").inputValue()).toBe("modern");
      expect(await one.page.locator("#ws-set-size").inputValue()).toBe("127");
      expect(await one.page.locator("#ws-ac-voice-toggle").getAttribute("aria-pressed")).toBe("true");
    } finally {
      await one.browser.close();
    }

    // Browser 2 (same account, separate browser context): keeps its OWN settings.
    const two = await freshPage({ width: 1280, height: 800 }, "sp-user");
    try {
      await bootWorkspace(two.page);
      expect(await two.page.evaluate(() => document.documentElement.dataset.theme)).not.toBe("dark");
      expect(await two.page.evaluate(() => document.documentElement.style.fontSize)).not.toBe("127%");
      expect(await two.page.locator(".ws-voice-orb.ws-hidden").count()).toBe(1);
      await openSettings(two.page);
      expect(await two.page.locator("#ws-set-theme").inputValue()).toBe("system");
      expect(await two.page.locator("#ws-ac-voice-toggle").getAttribute("aria-pressed")).toBe("false");
    } finally {
      await two.browser.close();
    }

    // Shared-team MEMBER (not owner, not admin): retention is read-only with the explanation.
    const member = await freshPage({ width: 1280, height: 800 }, "sp-member");
    try {
      await bootWorkspace(member.page);
      expect(await page_pname(member.page)).toContain("Shared Team");
      await openSettings(member.page);
      expect(await member.page.locator("#ws-set-retention").count()).toBe(0);
      expect(await member.page.locator("#ws-set-retention-save").count()).toBe(0);
      expect(await member.page.locator(".ws-retention-state").textContent()).toBe("Off — questions are not saved for search.");
      const body = await member.page.locator(".ws-set-body").textContent();
      expect(body).toContain("Only the team owner or a password-set admin can change this setting.");
      expect(body).toContain("Changes to a shared team apply to every current and future member of its group.");
    } finally {
      await member.browser.close();
    }

    // Password-set ADMIN on the shared team: the edit control IS visible (shared approver note),
    // and a failed save (deployment not attested) never claims a change.
    const admin = await freshPage({ width: 1280, height: 800 }, "sp-admin");
    try {
      await bootWorkspace(admin.page);
      await selectTeam(admin.page, "Shared Team");
      await openSettings(admin.page);
      await openScope(admin.page, "team"); // retention lives in the Current team scope panel
      expect(await admin.page.locator("#ws-set-retention").count()).toBe(1);
      expect(await admin.page.locator("#ws-set-retention-save").isDisabled()).toBe(true);
      expect(await admin.page.locator(".ws-set-body").textContent()).toContain("For shared teams, a password-set admin is the authorized approver under current governance.");
      await admin.page.locator("#ws-set-retention").check();
      expect(await admin.page.locator("#ws-set-retention-save").isDisabled()).toBe(false);
      await admin.page.locator("#ws-set-retention-save").click();
      await admin.page.waitForFunction(() => (document.querySelector("#ws-set-retention-status")?.textContent ?? "").length > 0, undefined, { timeout: 10_000 });
      expect(await admin.page.locator("#ws-set-retention-status").textContent()).toContain("Question retention is not enabled on this deployment");
      // The saved state line still reports Off (no claimed change).
      expect(await admin.page.locator(".ws-retention-state").textContent()).toBe("Off — questions are not saved for search.");
    } finally {
      await admin.browser.close();
    }
  }, 30_000);

  maybe("C. password change: field validation + focus, one request per submit, cleared inputs, session effects verified", async () => {
    const one = await freshPage({ width: 1280, height: 800 }, "sp-pw");
    const two = await freshPage({ width: 1280, height: 800 }, "sp-pw");
    try {
      // Two signed-in sessions for the same account.
      expect((await two.ctx.request.get(`${baseUrl}/auth/me`)).status()).toBe(200);
      let patches = 0;
      await one.page.route("**/auth/me", async (route) => {
        if (route.request().method() === "PATCH") patches++;
        await route.continue();
      });
      await bootWorkspace(one.page);
      await one.page.locator(".ws-account-settings").focus();
      await one.page.keyboard.press("Enter");
      await one.page.waitForSelector("#ws-ac-cur");

      // Empty current password → field error + focus routed to that field.
      await one.page.locator("#ws-ac-cur").focus();
      await one.page.keyboard.press("Enter");
      await one.page.waitForFunction(() => (document.querySelector("#ws-ac-cur-err")?.textContent ?? "").length > 0);
      expect(await one.page.locator("#ws-ac-cur-err").textContent()).toBe("Enter your current password.");
      expect(await one.page.evaluate(() => document.activeElement?.id)).toBe("ws-ac-cur");

      // Wrong current password → 403 → associated field error, no success claim, one request.
      await one.page.keyboard.type("wrong-pass-1");
      await one.page.locator("#ws-ac-new").fill("new-password-123");
      await one.page.locator("#ws-ac-new2").fill("new-password-123");
      await one.page.locator("#ws-ac-save").click();
      await one.page.waitForFunction(() => (document.querySelector("#ws-ac-cur-err")?.textContent ?? "").includes("incorrect"), undefined, { timeout: 10_000 });
      expect(await one.page.locator("#ws-ac-cur-err").textContent()).toBe("Current password is incorrect.");
      expect(patches).toBe(1);

      // Correct current password → success: settled status, credentials cleared, sessions refreshed.
      await one.page.locator("#ws-ac-cur").fill(PASSWORD);
      const before = patches;
      await one.page.locator("#ws-ac-save").click();
      await one.page.waitForFunction(() => (document.querySelector("#ws-ac-err")?.textContent ?? "").includes("Password changed."), undefined, { timeout: 10_000 });
      expect(patches).toBe(before + 1); // exactly one submitted request for this change
      expect(await one.page.locator("#ws-ac-err").textContent()).toBe("Password changed. Your other sessions were signed out; this session stays signed in.");
      expect(await one.page.locator("#ws-ac-cur").inputValue()).toBe("");
      expect(await one.page.locator("#ws-ac-new").inputValue()).toBe("");
      expect(await one.page.locator("#ws-ac-new2").inputValue()).toBe("");
      // Sessions list refreshed from the service: only this session remains.
      await one.page.waitForFunction(() => document.querySelectorAll("#ws-ac-sessions .ws-sess").length === 1, undefined, { timeout: 10_000 });
      expect(await one.page.locator("#ws-ac-sessions .ws-sess-current").textContent()).toContain("This session");

      // Verified against the service: current session alive, other session signed out.
      expect(await one.page.evaluate(() => fetch("/auth/me").then((r) => r.status))).toBe(200);
      expect((await two.ctx.request.get(`${baseUrl}/auth/me`)).status()).toBe(401);

      // Typed credentials never survive leaving the dialog.
      await one.page.locator("#ws-ac-new").fill("typed-but-abandoned");
      await one.page.keyboard.press("Escape");
      await one.page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null);
      await openSettings(one.page);
      expect(await one.page.locator("#ws-ac-cur").inputValue()).toBe("");
      expect(await one.page.locator("#ws-ac-new").inputValue()).toBe("");
      expect(await one.page.locator("#ws-ac-new2").inputValue()).toBe("");
    } finally {
      await one.browser.close();
      await two.browser.close();
    }
  }, 40_000);

  maybe("D. email change via the local outbox: pending → wrong-key error → confirmed; state refreshed from service; key cleared", async () => {
    const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, "sp-mail");
    try {
      await bootWorkspace(page);
      await openSettings(page);
      const emailFact = () => page.locator(".ws-facts").first().locator(".ws-fact").nth(2).textContent();
      expect(await emailFact()).toContain("No email on file");

      // Request a verification key: pending state + key field revealed + focus routed there.
      await page.locator("#ws-ac-email").fill("sp-mail-new@settings.test");
      await page.locator("#ws-ac-email-send").click();
      await page.waitForFunction(() => (document.querySelector("#ws-ac-verify-result")?.textContent ?? "").includes("Pending"), undefined, { timeout: 10_000 });
      expect(await page.locator("#ws-ac-verify-result").textContent()).toContain("Pending — verification key requested.");
      expect(await page.locator("#ws-ac-verify-row.ws-hidden").count()).toBe(0);
      await page.waitForFunction(() => document.activeElement?.id === "ws-ac-verify-key", undefined, { timeout: 5_000 });
      expect(await emailFact()).toContain("Email change pending confirmation");

      // Wrong key: error, NO claim of a change, service state unchanged.
      await page.locator("#ws-ac-verify-key").fill("deadbeefdeadbeefdeadbeef");
      await page.locator("#ws-ac-email-verify").click();
      await page.waitForFunction(() => (document.querySelector("#ws-ac-verify-key-err")?.textContent ?? "").length > 0, undefined, { timeout: 10_000 });
      expect(await page.locator("#ws-ac-verify-key-err").textContent()).toBe("The email was not changed — the verification key is invalid or expired.");
      expect(await page.locator("#ws-ac-verify-result").textContent()).not.toContain("Email updated");
      expect(await emailFact()).toContain("Email change pending confirmation");

      // Read the synthetic key from the LOCAL mail outbox and confirm.
      const outbox = join(dataDir, "mail-outbox");
      const file = readdirSync(outbox).find((f) => f.includes("sp-mail-email-change") && f.endsWith(".txt"));
      expect(file).toBeTruthy();
      const mail = readFileSync(join(outbox, file!), "utf8");
      const key = /Enter this key in the app: ([a-f0-9]+)/.exec(mail)?.[1] ?? "";
      expect(key.length).toBeGreaterThan(16);
      await page.locator("#ws-ac-verify-key").fill(key);
      await page.locator("#ws-ac-email-verify").click();
      await page.waitForFunction(() => (document.querySelector("#ws-ac-verify-result")?.textContent ?? "").includes("Email updated"), undefined, { timeout: 10_000 });
      expect(await page.locator("#ws-ac-verify-result").textContent()).toBe("Email updated — the new address is confirmed on your account.");
      // Key + email input cleared; key block collapsed; displayed email state refreshed FROM THE SERVICE.
      expect(await page.locator("#ws-ac-verify-key").inputValue()).toBe("");
      expect(await page.locator("#ws-ac-email").inputValue()).toBe("");
      expect(await page.locator("#ws-ac-verify-row.ws-hidden").count()).toBe(1);
      await page.waitForFunction(() => (document.querySelector(".ws-facts .ws-fact:nth-child(3) dd")?.textContent ?? "").includes("Confirmed"), undefined, { timeout: 10_000 });
      expect(await emailFact()).toContain("Confirmed (stored as a verification hash — the address is not shown)");

      // Leaving and reopening: no credential residue; confirmed state persisted.
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null);
      await openSettings(page);
      expect(await page.locator("#ws-ac-verify-key").inputValue()).toBe("");
      expect(await page.locator("#ws-ac-email").inputValue()).toBe("");
      expect(await emailFact()).toContain("Confirmed (stored as a verification hash — the address is not shown)");
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 30_000);

  maybe("E. sessions: revoke other keeps this one; sign-out everywhere confirms inline and invalidates both", async () => {
    const one = await freshPage({ width: 1280, height: 800 }, "sp-sess");
    try {
      await bootWorkspace(one.page);
      // Second signed-in session for the same account.
      const cookie2 = await loginCookie("sp-sess");
      expect((await one.ctx.request.get(`${baseUrl}/auth/me`, { headers: { cookie: cookie2 } })).status()).toBe(200);
      await openSettings(one.page);
      // Two sessions listed; the current one is labeled and distinguished.
      expect(await one.page.locator("#ws-ac-sessions .ws-sess").count()).toBe(2);
      expect(await one.page.locator("#ws-ac-sessions .ws-sess-current").count()).toBe(1);
      expect(await one.page.locator("#ws-ac-sessions .ws-sess-current").textContent()).toContain("This session");
      expect(await one.page.locator("#ws-ac-sessions").textContent()).toContain("Other session");

      // Revoke others: settled status shows the count, this session stays signed in.
      await one.page.locator("#ws-ac-revoke-others").click();
      await one.page.waitForFunction(() => (document.querySelector("#ws-ac-sess-err")?.textContent ?? "").includes("Signed out"), undefined, { timeout: 10_000 });
      expect(await one.page.locator("#ws-ac-sess-err").textContent()).toBe("Signed out 1 other session(s). This session stays signed in.");
      await one.page.waitForFunction(() => document.querySelectorAll("#ws-ac-sessions .ws-sess").length === 1, undefined, { timeout: 10_000 });
      expect((await one.ctx.request.get(`${baseUrl}/auth/me`, { headers: { cookie: cookie2 } })).status()).toBe(401);
      expect(await one.page.evaluate(() => fetch("/auth/me").then((r) => r.status))).toBe(200);

      // Set up a second session again; "Sign out everywhere" needs the inline confirmation.
      const cookie3 = await loginCookie("sp-sess");
      expect((await one.ctx.request.get(`${baseUrl}/auth/me`, { headers: { cookie: cookie3 } })).status()).toBe(200);
      await one.page.keyboard.press("Escape");
      await one.page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null);
      await openSettings(one.page);
      expect(await one.page.locator("#ws-ac-sessions .ws-sess").count()).toBe(2);
      await one.page.locator("#ws-ac-revoke-all").click();
      expect(await one.page.locator("#ws-ac-sess-confirm.ws-hidden").count()).toBe(0);
      expect(await one.page.locator("#ws-ac-sess-confirm").textContent()).toContain("This signs out every session, including this browser. You will need to sign in again.");
      expect(await one.page.evaluate(() => document.activeElement?.id)).toBe("ws-ac-revoke-all-go");
      // Nothing revoked yet — the other session still works until the confirmation.
      expect((await one.ctx.request.get(`${baseUrl}/auth/me`, { headers: { cookie: cookie3 } })).status()).toBe(200);

      // Confirm: this browser lands on the sign-in page; both sessions now require sign-in.
      await one.page.locator("#ws-ac-revoke-all-go").click();
      await one.page.waitForURL("**/login", { timeout: 10_000 });
      expect((await one.ctx.request.get(`${baseUrl}/auth/me`, { headers: { cookie: cookie3 } })).status()).toBe(401);
    } finally {
      await one.browser.close();
    }
  }, 40_000);

  maybe("F. Korean at 375 and 1280 with the 140% text setting: keyboard-only open, error, close; no overflow", async () => {
    for (const viewport of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
      const { browser, page, errors } = await freshPage(viewport, "sp-kr", { locale: "ko", textSize: "140" });
      try {
        await bootWorkspace(page);
        expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe("140%");
        const entry = page.locator(".ws-account-settings");
        expect(await entry.textContent()).toBe("계정 설정"); // Korean locale applied

        // Keyboard-only open.
        await entry.focus();
        await page.keyboard.press("Enter");
        await page.waitForSelector(".ws-modal-wrap .ws-modal");
        await page.waitForFunction(() => document.querySelector("#ws-ac-sessions .ws-sess") !== null, undefined, { timeout: 10_000 });
        expect(await page.locator(".ws-modal h3").textContent()).toContain("계정 — @sp-kr");
        expect(await page.locator("#ws-set-h-account").textContent()).toBe("계정");
        expect(await page.locator("#ws-set-h-browser").textContent()).toBe("이 브라우저");
        expect(await page.locator("#ws-set-h-team").textContent()).toBe("현재 팀");
        expect(await page.locator('label[for="ws-ac-cur"]').textContent()).toBe("현재 비밀번호");

        // The dialog stays inside the viewport and its body scrolls (no horizontal overflow).
        const box = await page.locator(".ws-modal").boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
        expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
        expect(await page.evaluate(() => getComputedStyle(document.querySelector(".ws-set-body")!).overflowY)).toBe("auto");

        // Keyboard-only validation failure: focus routes to the invalid field, localized error.
        await page.locator("#ws-ac-cur").focus();
        await page.keyboard.type("wrong-current-1");
        await page.locator("#ws-ac-new").focus();
        await page.keyboard.type("short");
        await page.locator("#ws-ac-new2").focus();
        await page.keyboard.type("short");
        await page.locator("#ws-ac-save").focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => (document.querySelector("#ws-ac-new-err")?.textContent ?? "").length > 0, undefined, { timeout: 5_000 });
        expect(await page.locator("#ws-ac-new-err").textContent()).toBe("비밀번호는 8자 이상이어야 합니다.");
        expect(await page.evaluate(() => document.activeElement?.id)).toBe("ws-ac-new");

        // The footer is reachable by scrolling at narrow widths and closes with Enter.
        await page.locator("#ws-ac-close").scrollIntoViewIfNeeded();
        expect(await page.locator("#ws-ac-close").isVisible()).toBe(true);
        await page.locator("#ws-ac-close").focus();
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null, undefined, { timeout: 5_000 });
        expect(await page.evaluate(() => document.activeElement?.classList.contains("ws-account-settings"))).toBe(true);
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }
  }, 40_000);

  maybe("G. scope tabs: labeled tablist, roving tabindex, arrow/Home/End + pointer activation, one panel at a time, focus kept on tabs, scroll reset, read-only panel tab stop, focus return", async () => {
    const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, "sp-user");
    try {
      await bootWorkspace(page);
      await page.locator(".ws-account-settings").focus();
      await page.keyboard.press("Enter");
      await page.waitForSelector(".ws-modal-wrap .ws-modal");
      await page.waitForFunction(() => document.activeElement?.id === "ws-scope-tab-account", undefined, { timeout: 5_000 });

      // Labeled tablist + three tabs named by the scope translations (scoped to the
      // settings modal — the artifacts panel carries its own role=tab strip).
      expect(await page.locator('[role="tablist"].ws-set-tabs').getAttribute("aria-label")).toBe("Settings scopes");
      expect(await page.locator(".ws-account-modal [role='tab']").count()).toBe(3);
      expect(await page.locator("#ws-scope-tab-account").textContent()).toBe("Account");
      expect(await page.locator("#ws-scope-tab-browser").textContent()).toBe("This browser");
      expect(await page.locator("#ws-scope-tab-team").textContent()).toBe("Current team");
      // Panels are labeled by their tab; only the selected tab is in the Tab order.
      expect(await page.locator("#ws-scope-panel-account").getAttribute("aria-labelledby")).toBe("ws-scope-tab-account");
      expect(await page.locator("#ws-scope-tab-account").getAttribute("tabindex")).toBe("0");
      expect(await page.locator("#ws-scope-tab-browser").getAttribute("tabindex")).toBe("-1");
      expect(await page.locator("#ws-scope-tab-team").getAttribute("tabindex")).toBe("-1");

      // One panel at a time.
      expect(await page.locator("#ws-scope-panel-account").isVisible()).toBe(true);
      expect(await page.locator("#ws-scope-panel-browser").isVisible()).toBe(false);
      expect(await page.locator("#ws-scope-panel-team").isVisible()).toBe(false);

      // Tab from the Account tab lands on the first Account control.
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("ws-ac-cur");

      // Arrow Right focus + activates the adjacent tab; focus STAYS on the tab; Tab then
      // walks the active panel (interface language first, then theme).
      await page.locator("#ws-scope-tab-account").focus();
      await page.keyboard.press("ArrowRight");
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("ws-scope-tab-browser");
      expect(await page.locator("#ws-scope-tab-browser").getAttribute("aria-selected")).toBe("true");
      expect(await page.locator("#ws-scope-panel-browser").isVisible()).toBe(true);
      expect(await page.locator("#ws-scope-panel-account").isVisible()).toBe(false);
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("ws-set-lang");
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("ws-set-theme");

      // Home/End jump to the ends; Left/Right wrap around them.
      await page.locator("#ws-scope-tab-browser").focus();
      await page.keyboard.press("Home");
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("ws-scope-tab-account");
      await page.keyboard.press("ArrowLeft");
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("ws-scope-tab-team");
      expect(await page.locator("#ws-scope-panel-team").isVisible()).toBe(true);
      await page.keyboard.press("ArrowRight");
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("ws-scope-tab-account");

      // Pointer + Space activation select the focused/clicked tab.
      await page.locator("#ws-scope-tab-team").click();
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("ws-scope-tab-team");
      expect(await page.locator("#ws-scope-tab-team").getAttribute("aria-selected")).toBe("true");
      await page.keyboard.press(" ");
      expect(await page.locator("#ws-scope-tab-team").getAttribute("aria-selected")).toBe("true");

      // Team-scope keyboard target: End then Tab reaches the owner's retention control.
      await page.keyboard.press("End");
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("ws-set-retention");

      // The panel scroll position resets when a scope becomes active.
      await openScope(page, "account");
      await page.evaluate(() => {
        const b = document.querySelector(".ws-set-body");
        b.scrollTop = 400;
      });
      expect(await page.evaluate(() => document.querySelector(".ws-set-body").scrollTop)).toBeGreaterThan(0);
      await openScope(page, "team");
      expect(await page.evaluate(() => document.querySelector(".ws-set-body").scrollTop)).toBe(0);

      // Escape closes; focus returns to the Account settings opener.
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null, undefined, { timeout: 5_000 });
      expect(await page.evaluate(() => document.activeElement?.classList.contains("ws-account-settings"))).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }

    // Read-only Current team (shared-team member): the text-only panel is itself a tab stop.
    const member = await freshPage({ width: 1280, height: 800 }, "sp-member");
    try {
      await bootWorkspace(member.page);
      await openSettings(member.page);
      await member.page.locator("#ws-scope-tab-team").click();
      await member.page.waitForFunction(() => document.querySelector("#ws-scope-panel-team")?.hasAttribute("hidden") === false, undefined, { timeout: 5_000 });
      expect(await member.page.locator("#ws-scope-panel-team").getAttribute("tabindex")).toBe("0");
      await member.page.keyboard.press("Tab");
      expect(await member.page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("tabpanel");
    } finally {
      await member.browser.close();
    }
  }, 45_000);

  maybe("H. scope tab labels + tablist accessible name translated in all four locales (visual = accessible name)", async () => {
    const expected: Record<string, { tabs: string[]; tablist: string }> = {
      en: { tabs: ["Account", "This browser", "Current team"], tablist: "Settings scopes" },
      ko: { tabs: ["계정", "이 브라우저", "현재 팀"], tablist: "설정 범위" },
      ja: { tabs: ["アカウント", "このブラウザー", "現在のチーム"], tablist: "設定の範囲" },
      es: { tabs: ["Cuenta", "Este navegador", "Equipo actual"], tablist: "Ámbitos de configuración" },
    };
    for (const [locale, want] of Object.entries(expected)) {
      const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, "sp-user", { locale });
      try {
        await bootWorkspace(page);
        await openSettings(page);
        expect(await page.locator('[role="tablist"].ws-set-tabs').getAttribute("aria-label")).toBe(want.tablist);
        expect(await page.locator(".ws-account-modal [role='tab']").allTextContents()).toEqual(want.tabs);
        // The accessible name is the visible label (no overriding aria-label).
        for (const scope of ["account", "browser", "team"]) {
          expect(await page.locator(`#ws-scope-tab-${scope}`).getAttribute("aria-label")).toBeNull();
        }
        expect(errors).toEqual([]);
      } finally {
        await browser.close();
      }
    }
  }, 60_000);

  maybe("I. layout at 375 × 667 and 1280 × 800, default and 140% text: Account facts + all scope labels visible immediately, no horizontal overflow; header/tabs/Close stay visible while the panel scrolls", async () => {
    for (const viewport of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
      for (const textSize of ["100", "140"]) {
        const { browser, page, errors } = await freshPage(viewport, "sp-user", { textSize });
        try {
          await bootWorkspace(page);
          await openSettings(page);
          expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe(`${textSize}%`);
          // All three scope labels are visible immediately (in viewport, no scroll).
          for (const scope of ["account", "browser", "team"]) {
            const box = await page.locator(`#ws-scope-tab-${scope}`).boundingBox();
            expect(box).not.toBeNull();
            expect(box!.y).toBeGreaterThanOrEqual(0);
            expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1);
            expect(box!.x).toBeGreaterThanOrEqual(0);
            expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
          }
          // The Account profile facts are visible immediately too.
          const facts = page.locator("#ws-scope-panel-account .ws-facts");
          expect(await facts.isVisible()).toBe(true);
          const factsBox = await facts.boundingBox();
          expect(factsBox!.y + factsBox!.height).toBeLessThanOrEqual(viewport.height + 1);
          // No horizontal overflow at any size.
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
          // Header, tab strip and Close stay visible while the panel scrolls.
          await page.evaluate(() => {
            const b = document.querySelector(".ws-set-body");
            b.scrollTop = b.scrollHeight;
          });
          const h3Box = await page.locator(".ws-modal h3").boundingBox();
          expect(h3Box!.y).toBeGreaterThanOrEqual(0);
          const tabsBox = await page.locator(".ws-set-tabs").boundingBox();
          expect(tabsBox!.y).toBeGreaterThanOrEqual(0);
          const closeBox = await page.locator("#ws-ac-close").boundingBox();
          expect(closeBox!.y + closeBox!.height).toBeLessThanOrEqual(viewport.height + 1);
          expect(errors).toEqual([]);
        } finally {
          await browser.close();
        }
      }
    }
  }, 90_000);

  maybe("J. scoped persistence + cross-scope feedback: reopen starts on Account; locale/theme survive reload; retention survives reopen; locale switch keeps the active tab + focus; settled actions never move focus across scopes", async () => {
    const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, "sp-user");
    try {
      await bootWorkspace(page);
      await openSettings(page);
      expect(await page.locator("#ws-scope-tab-account").getAttribute("aria-selected")).toBe("true");

      // Browser scope: theme + text size persist across reload (stored browser prefs).
      await openScope(page, "browser");
      await page.selectOption("#ws-set-theme", "dark");
      await page.selectOption("#ws-set-size", "140");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector(".ws-account-settings", { timeout: 15_000 });
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
      expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe("140%");

      // A locale switch inside the dialog keeps the active tab and keyboard focus, and the
      // tablist name + labels re-translate in place.
      await openSettings(page);
      await openScope(page, "browser");
      await page.locator("#ws-set-lang").focus();
      await page.selectOption("#ws-set-lang", "ko");
      await page.waitForFunction(() => document.querySelector("#ws-scope-tab-browser")?.textContent === "이 브라우저", undefined, { timeout: 5_000 });
      expect(await page.locator("#ws-scope-tab-browser").getAttribute("aria-selected")).toBe("true");
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("ws-set-lang");
      expect(await page.locator('[role="tablist"].ws-set-tabs').getAttribute("aria-label")).toBe("설정 범위");
      // The locale choice itself survives reload at the browser scope.
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector(".ws-account-settings", { timeout: 15_000 });
      expect(await page.evaluate(() => document.querySelector(".ws-account-settings")?.textContent)).toBe("계정 설정");
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }

    // Team scope: a settled action in an inactive panel updates its own feedback without
    // moving focus across scopes, and the effective retention state survives reopen.
    const admin = await freshPage({ width: 1280, height: 800 }, "sp-admin");
    try {
      await bootWorkspace(admin.page);
      await selectTeam(admin.page, "Shared Team");
      // Hold the retention request in flight while the user switches back to Account.
      await admin.page.route("**/questions/retention*", async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        await route.continue();
      });
      await openSettings(admin.page);
      await openScope(admin.page, "team");
      await admin.page.locator("#ws-set-retention").check();
      await admin.page.locator("#ws-set-retention-save").click();
      await openScope(admin.page, "account"); // user views Account while the request settles
      await admin.page.waitForFunction(() => (document.querySelector("#ws-set-retention-status")?.textContent ?? "").length > 0, undefined, { timeout: 10_000 });
      // The feedback landed in the team panel; focus NEVER left the viewed scope.
      expect(await admin.page.evaluate(() => document.activeElement?.closest("#ws-scope-panel-team"))).toBeNull();
      expect(await admin.page.evaluate(() => document.activeElement?.id)).not.toBe("ws-set-retention");
      expect(await admin.page.locator("#ws-set-retention-status").textContent()).toContain("not enabled on this deployment");
      await admin.page.keyboard.press("Escape");
      await admin.page.waitForFunction(() => document.querySelector(".ws-modal-wrap") === null);
      await openSettings(admin.page);
      expect(await admin.page.locator("#ws-scope-tab-account").getAttribute("aria-selected")).toBe("true"); // reopen starts on Account
      await openScope(admin.page, "team");
      expect(await admin.page.locator(".ws-retention-state").textContent()).toBe("Off — questions are not saved for search.");
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 90_000);

  maybe("K. focus trap walks the ACTUAL sequential stops: reverse wrap on the selected Browser/Team tab, forward wrap to the selected tab, read-only panel traversal + wrap", async () => {
    const insideDialog = (p: import("playwright").Page) => p.evaluate(() => !!document.activeElement?.closest(".ws-modal"));
    const activeId = (p: import("playwright").Page) => p.evaluate(() => document.activeElement?.id ?? "");

    // Owner context: editable Current team panel (control stops after the selected tab).
    const { browser, page, errors } = await freshPage({ width: 1280, height: 800 }, "sp-user");
    try {
      await bootWorkspace(page);
      await openSettings(page);

      // Account selected: reverse wrap from the Account tab → Close; forward wrap → Account tab.
      expect(await activeId(page)).toBe("ws-scope-tab-account");
      await page.keyboard.press("Shift+Tab");
      expect(await activeId(page)).toBe("ws-ac-close");
      expect(await insideDialog(page)).toBe(true);
      await page.keyboard.press("Tab");
      expect(await activeId(page)).toBe("ws-scope-tab-account");

      // Browser selected: the selected tab is no longer first in DOM order — reverse wrap
      // from it must reach Close (never escape the dialog), and forward wrap from Close
      // returns to the SELECTED tab, never an inactive roving tab (tabindex="-1").
      await openScope(page, "browser");
      expect(await activeId(page)).toBe("ws-scope-tab-browser");
      await page.keyboard.press("Shift+Tab");
      expect(await activeId(page)).toBe("ws-ac-close");
      expect(await insideDialog(page)).toBe(true);
      await page.keyboard.press("Tab");
      expect(await activeId(page)).toBe("ws-scope-tab-browser");
      expect(await page.locator("#ws-scope-tab-browser").getAttribute("tabindex")).toBe("0");
      expect(await page.locator("#ws-scope-tab-account").getAttribute("tabindex")).toBe("-1");

      // Team selected (owner → editable panel): same reverse/forward wrap semantics.
      await openScope(page, "team");
      expect(await activeId(page)).toBe("ws-scope-tab-team");
      await page.keyboard.press("Shift+Tab");
      expect(await activeId(page)).toBe("ws-ac-close");
      expect(await insideDialog(page)).toBe(true);
      await page.keyboard.press("Tab");
      expect(await activeId(page)).toBe("ws-scope-tab-team");
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }

    // Read-only Current team (shared-team member): the focusable text-only panel
    // (tabindex="0") is a real stop inside the trap — Team tab → panel → Close wraps
    // forward back to the Team tab; Shift+Tab walks Close ← panel ← Team tab.
    const member = await freshPage({ width: 1280, height: 800 }, "sp-member");
    try {
      await bootWorkspace(member.page);
      await openSettings(member.page);
      await openScope(member.page, "team");
      expect(await activeId(member.page)).toBe("ws-scope-tab-team");
      // Forward: Team tab → the panel itself → Close → wrap to the Team tab.
      await member.page.keyboard.press("Tab");
      expect(await member.page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("tabpanel");
      expect(await insideDialog(member.page)).toBe(true);
      await member.page.keyboard.press("Tab");
      expect(await activeId(member.page)).toBe("ws-ac-close");
      await member.page.keyboard.press("Tab");
      expect(await activeId(member.page)).toBe("ws-scope-tab-team");
      // Reverse: Team tab → Close (wrap), Close → panel, panel → Team tab.
      await member.page.keyboard.press("Shift+Tab");
      expect(await activeId(member.page)).toBe("ws-ac-close");
      await member.page.keyboard.press("Shift+Tab");
      expect(await member.page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("tabpanel");
      await member.page.keyboard.press("Shift+Tab");
      expect(await activeId(member.page)).toBe("ws-scope-tab-team");
      expect(await member.page.evaluate(() => document.activeElement?.closest(".ws-modal"))).not.toBeNull();
      expect(errors).toEqual([]);
    } finally {
      await member.browser.close();
    }
  }, 45_000);
});

function page_pname(page: import("playwright").Page): Promise<string> {
  return page.evaluate(() => (document.querySelector(".ws-header .pname")?.textContent ?? "").trim());
}
