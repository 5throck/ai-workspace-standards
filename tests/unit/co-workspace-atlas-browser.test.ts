/**
 * Deterministic browser test for the 2026-12-19 co-workspace UI work (fix round 1 items
 * 2, 9, 10). Replaces the /tmp-writing scratch smoke: an IN-PROCESS gateway (createServer,
 * OS-assigned port) over mkdtemp fixtures, real Chromium via Playwright, no screenshots,
 * everything cleaned up in afterAll. Skips (does not fail) when Chromium is unavailable —
 * install with `bunx playwright install chromium`.
 *
 * Covers:
 *   - Atlas (admin-only): the team index renders for an admin; a non-admin deep link
 *     redirects to the workspace (review item 2's page contract, browser-level);
 *   - the ≤5s self-close: a revoked admin's IDLE Atlas tab returns to the workspace
 *     within the bound, and a second tab follows via BroadcastChannel (item 2);
 *   - the team switcher: Ctrl+K palette, aria-selected on the role=option element,
 *     aria-activedescendant on the input, focus trap + restore (item 10);
 *   - 1280px and 320px rendering; the 320px workspace overflow question answered by
 *     measuring with and without the switcher button (only a switcher-introduced
 *     regression would be ours to fix — item 10).
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createServer, createState } from "../../services/co-workspace/src/server";
import type { GatewayState } from "../../services/co-workspace/src/state";

let chromium: typeof import("playwright")["chromium"] | null = null;
try {
  chromium = ((await import("playwright")) as typeof import("playwright")).chromium;
  // Prove the browser binary is actually launchable — otherwise the suite SKIPS rather
  // than failing on a machine without `bunx playwright install chromium`.
  const probe = await chromium.launch();
  await probe.close();
} catch {
  chromium = null;
}

const ROOTS: string[] = [];
let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";

beforeAll(async () => {
  if (!chromium) return;
  const root = mkdtempSync(join(tmpdir(), "gw-atlas-browser-"));
  ROOTS.push(root);
  const ws = join(root, "ws");
  mkdirSync(join(ws, "templates", "co-architect"), { recursive: true });
  mkdirSync(join(ws, "docs"), { recursive: true });
  mkdirSync(join(ws, "scripts"), { recursive: true });
  writeFileSync(join(ws, "templates", "co-architect", "variant.json"), JSON.stringify({ name: "co-architect", version: "0.1.0", status: "stable", hub: { role: "consumer", consumes: [{ domain: "co-design", minimum_version: "1.0.0" }] } }));
  writeFileSync(join(ws, "docs", "workspace-schema.json"), JSON.stringify({ hub_topology: { hubs: [{ name: "co-design", domain: "co-design" }], entries: [{ asset: "accessibility-audit", domain: "co-design", hub_variant: "co-design", category: "hub-doctrine", canonical_path: "templates/co-design/skills/accessibility-audit/SKILL.md", version: "1.1.0", consumers: [{ variant: "co-architect", minimum_version: "1.1.0" }] }] } }));
  writeFileSync(join(ws, "scripts", "new-project.ts"), "import { mkdirSync, writeFileSync } from \"node:fs\";\nconst name = process.argv[2];\nmkdirSync(`Projects/${name}`, { recursive: true });\nwriteFileSync(`Projects/${name}/AGENTS.md`, \"x\\n\");\n");
  // Fake hermes for the modular workspace chat slice (streams immediately; sleeps when
  // the prompt carries HOLD so the run-id Stop can land mid-turn).
  const hermesDir = join(root, "bin");
  mkdirSync(hermesDir, { recursive: true });
  const hermesBin = join(hermesDir, "fake-hermes.ts");
  writeFileSync(hermesBin, `const input = await Bun.stdin.text();
console.log('{"type":"system","subtype":"init","model":"fake-model","session_id":"sess-1","timestamp":1}')
console.log('{"type":"text","text":"Hello from fake hermes","timestamp":2}')
if (input.includes("HOLD")) await Bun.sleep(7000);
console.log('{"type":"result","session_id":"sess-1","exit_code":0,"text":"Hello from fake hermes","tokens":{"input":11,"output":7,"total":18},"duration_ms":5,"timestamp":3}')
`);
  chmodSync(hermesBin, 0o755);
  state = createState(loadConfig({
    CO_WORKSPACE_DATA_DIR: join(root, "data"),
    CO_WORKSPACE_WORKSPACE_DIR: ws,
    CO_WORKSPACE_VARIANTS: "co-architect",
    CO_WORKSPACE_LOGIN_REQUIRED: "true",
    CO_WORKSPACE_ATLAS_ENABLED: "true",
    CO_WORKSPACE_PORT: "0",
    CO_WORKSPACE_HOST: "127.0.0.1",
    HERMES_BIN: hermesBin,
    HERMES_BIN_PREFIX: "bun",
    CO_WORKSPACE_HERMES_SEED_HOME: join(root, "seed"),
    CO_WORKSPACE_TENANT_MAX_TURNS: "100",
    CO_WORKSPACE_TENANT_MAX_TOKENS: "100000",
    CO_WORKSPACE_PRINCIPAL_MAX_TOKENS: "200000",
  }));
  // Accounts + teams (direct rows — the smoke equivalent of the unit fixtures).
  // One admin PER TEST — the self-close test revokes its own admin without bleeding
  // into the other tests' sessions (entitlement versions are per principal).
  for (const id of ["root-a", "root-b", "root-c"]) {
    state.users.createUser({ email: `${id}@browser.test`, name: `Root ${id}`, password: "admin-password-1", role: "admin" })!;
  }
  const admin = state.users.createUser({ email: "root@browser.test", name: "Root Admin", password: "admin-password-1", role: "admin" })!;
  const member = state.users.createUser({ email: "alice@browser.test", name: "Alice Member", password: "member-password-1", role: "user" })!;
  state.users.createGroup({ groupId: "team-a", name: "Team A" });
  state.users.addMembers("team-a", [member.principal]);
  const now = new Date().toISOString();
  for (const d of ["p1", "h1", "p2", "h2"]) mkdirSync(join(root, d), { recursive: true });
  state.registry.upsert({ tenantId: "browser-tenant-1", variant: "co-architect", status: "ready", createdAt: now, projectDir: join(root, "p1"), hermesHome: join(root, "h1"), sessions: 3, inputTokens: 0, outputTokens: 0, ownerPrincipal: member.principal, name: "Architecture Team" });
  state.registry.upsert({ tenantId: "browser-shared-1", variant: "co-architect", status: "ready", createdAt: now, projectDir: join(root, "p2"), hermesHome: join(root, "h2"), sessions: 1, inputTokens: 0, outputTokens: 0, teamKind: "shared", ownerGroup: "team-a", ownerPrincipal: "group:team-a", name: "Shared Architecture" });
  (state as GatewayState & { __ids?: unknown }).__ids = { admin: admin.id, member: member.id };
  server = createServer(state);
  baseUrl = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server?.stop(true);
  for (const dir of ROOTS) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function cookieFor(loginId: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId, password }),
  });
  expect(res.status).toBe(200);
  const setCookie = res.headers.get("set-cookie") ?? "";
  const raw = setCookie.split(";")[0] ?? "";
  expect(raw).toContain("gw_session=");
  return raw;
}

const maybe = test.skipIf(!chromium);

/** bun:test has no expect.poll — a small deadline loop for URL assertions. */
async function pollUrl(page: import("playwright").Page, expectedPath: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (new URL(page.url()).pathname === expectedPath) return;
    if (Date.now() > deadline) throw new Error(`poll timed out: expected ${expectedPath}, at ${page.url()}`);
    await Bun.sleep(300);
  }
}

describe("fix round 1 — Atlas + switcher in a real browser (deterministic, self-cleaning)", () => {
  maybe("admin sees the team index; a non-admin deep link lands on the workspace", { timeout: 20_000 }, async () => {
    const browser = await chromium!.launch();
    try {
      const adminCookie = await cookieFor("root-a", "admin-password-1");
      // Deterministic locale: the console copy (team index, shared badge) is asserted in
      // English regardless of the host browser's system locale.
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
      await ctx.addCookies([{ name: "gw_session", value: adminCookie.split("=")[1]!, domain: "127.0.0.1", path: "/" }]);
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/admin/atlas`);
      await page.waitForSelector(".atlas-view", { timeout: 5000 });
      const text = await page.textContent("main");
      expect(text).toContain("Architecture Team");
      expect(text).toContain("shared");
      // The user bundle must carry no console link (fix round 1 item 10).
      const workspacePage = await ctx.newPage();
      await workspacePage.goto(`${baseUrl}/`);
      await workspacePage.waitForLoadState("networkidle");
      expect(await workspacePage.locator("#adminMenu").count()).toBe(0);

      // Non-admin deep link → the workspace.
      const memberCookie = await cookieFor("alice", "member-password-1");
      const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await ctx2.addCookies([{ name: "gw_session", value: memberCookie.split("=")[1]!, domain: "127.0.0.1", path: "/" }]);
      const memberPage = await ctx2.newPage();
      await memberPage.goto(`${baseUrl}/admin/atlas`);
      await pollUrl(memberPage, "/", 5000);
      await ctx.close();
      await ctx2.close();
    } finally {
      await browser.close();
    }
  });

  maybe("a revoked admin's IDLE Atlas tab self-closes within ≤5s; the second tab follows", async () => {
    const browser = await chromium!.launch();
    try {
      const adminCookie = await cookieFor("root-b", "admin-password-1");
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await ctx.addCookies([{ name: "gw_session", value: adminCookie.split("=")[1]!, domain: "127.0.0.1", path: "/" }]);
      const tabA = await ctx.newPage();
      await tabA.goto(`${baseUrl}/admin/atlas`);
      await tabA.waitForSelector(".atlas-view", { timeout: 5000 });
      const tabB = await ctx.newPage(); // second tab, same session
      await tabB.goto(`${baseUrl}/admin/atlas`);
      await tabB.waitForSelector(".atlas-view", { timeout: 5000 });

      // Revoke while both tabs sit idle — no fetches, no broadcasts from them.
      const admin = state!.users.findByPrincipal("root-b")!;
      state!.users.setRole([admin.id], "user");
      // Both tabs must reach the workspace within the ≤5s poll (+ BrowserPoll margin).
      await pollUrl(tabA, "/", 9000);
      await pollUrl(tabB, "/", 9000);
      await ctx.close();
    } finally {
      await browser.close();
    }
  }, 20_000);

  maybe("the team switcher: keyboard palette, ARIA on the option element, focus trap + restore", { timeout: 20_000 }, async () => {
    const browser = await chromium!.launch();
    try {
      const memberCookie = await cookieFor("alice", "member-password-1");
      // Deterministic locale: the palette copy ("shared" / "ready" chips) is asserted in
      // English regardless of the host browser's system locale.
      const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, locale: "en-US" });
      await ctx.addCookies([{ name: "gw_session", value: memberCookie.split("=")[1]!, domain: "127.0.0.1", path: "/" }]);
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/`);
      await page.waitForLoadState("networkidle");
      await page.keyboard.press("Control+k");
      await page.waitForSelector(".tsw-overlay.open", { timeout: 3000 });
      // aria-selected lives on the role=option element (fix round 1 item 10):
      const options = page.locator('[role="option"]');
      expect(await options.count()).toBeGreaterThan(0);
      expect(await options.first().getAttribute("aria-selected")).toBe("true");
      // aria-activedescendant points at the selected option:
      const descendant = await page.getAttribute(".tsw-input", "aria-activedescendant");
      expect(descendant).toBe(await options.first().getAttribute("id"));
      // The shared marker and status chips render:
      const palette = await page.textContent(".tsw-list");
      expect(palette).toContain("Architecture Team");
      expect(palette).toContain("shared");
      expect(palette).toContain("ready");
      // Focus trap: Tab cycles inside the dialog (does not escape to the page).
      for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.closest(".tsw-overlay") !== null)).toBe(true);
      // And Shift+Tab backwards cycles too:
      for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+Tab");
      expect(await page.evaluate(() => document.activeElement?.closest(".tsw-overlay") !== null)).toBe(true);
      // Escape closes and restores focus into the page (opener or body — never lost):
      await page.keyboard.press("Escape");
      await page.waitForSelector(".tsw-overlay:not(.open)", { state: "attached", timeout: 3000 });
      expect(await page.evaluate(() => document.activeElement !== null)).toBe(true);

      // 1280px: same palette works (viewport verification for item 10).
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.keyboard.press("Control+k");
      await page.waitForSelector(".tsw-overlay.open", { timeout: 3000 });
      expect(await page.locator('[role="option"]').count()).toBeGreaterThan(0);
      await page.keyboard.press("Escape");
      await ctx.close();
    } finally {
      await browser.close();
    }
  });

  maybe("320px overflow: the switcher button introduces NO overflow beyond the pre-existing legacy layout", { timeout: 20_000 }, async () => {
    const browser = await chromium!.launch();
    try {
      const memberCookie = await cookieFor("alice", "member-password-1");
      const ctx = await browser.newContext({ viewport: { width: 320, height: 640 } });
      await ctx.addCookies([{ name: "gw_session", value: memberCookie.split("=")[1]!, domain: "127.0.0.1", path: "/" }]);
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/`);
      await page.waitForLoadState("networkidle");
      // Narrow workspace responsive layout (Stage 5): the single-column ≤860px CSS removes
      // the legacy fixed-width horizontal overflow — the page fits 320px with the switcher.
      const withButton = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(withButton).toBeLessThanOrEqual(320);
      const withoutButton = await page.evaluate(() => {
        document.getElementById("switcherBtn")?.remove();
        return document.documentElement.scrollWidth;
      });
      expect(withoutButton).toBeLessThanOrEqual(320);
      // The Atlas shell itself stays clean at 320px (single-column, no horizontal overflow)
      // — needs the ADMIN cookie; Atlas is admin-only and would redirect a non-admin.
      const adminCookie2 = await cookieFor("root-c", "admin-password-1");
      await ctx.addCookies([{ name: "gw_session", value: adminCookie2.split("=")[1]!, domain: "127.0.0.1", path: "/" }]);
      await page.goto(`${baseUrl}/admin/atlas`);
      await page.waitForSelector(".atlas-view", { timeout: 8000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      await ctx.close();
    } finally {
      await browser.close();
    }
  });

  maybe("i18n (다국어 지원): Korean renders from the browser locale, the picker switches live and persists", { timeout: 20_000 }, async () => {
    const browser = await chromium!.launch();
    try {
      // Browser locale ko-KR → detectLocale picks ko with NO stored preference.
      const memberCookie = await cookieFor("alice", "member-password-1");
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "ko-KR" });
      await ctx.addCookies([{ name: "gw_session", value: memberCookie.split("=")[1]!, domain: "127.0.0.1", path: "/" }]);
      const page = await ctx.newPage();

      // Login page in Korean (lang attribute + translated heading/labels).
      await page.goto(`${baseUrl}/login`);
      await page.waitForSelector("#langSel option", { state: "attached" });
      expect(await page.evaluate(() => document.documentElement.lang)).toBe("ko");
      expect(await page.textContent("h1")).toContain("로그인");
      expect(await page.textContent("label")).toContain("로그인 ID");
      expect(await page.inputValue("#langSel")).toBe("ko");

      // Workspace page in Korean.
      await page.goto(`${baseUrl}/`);
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => document.documentElement.lang)).toBe("ko");
      const workspaceText = await page.textContent("body");
      expect(workspaceText).toContain("\uFF0B 새 팀");
      expect(workspaceText).toContain("세션");
      expect(await page.getAttribute("#message", "placeholder")).toBe("팀에게 질문하세요…");
      expect(await page.textContent("#send")).toBe("전송");

      // Switch to English live via the picker — static + dynamic chrome flip + persist.
      await page.selectOption("#langSel", "en");
      await page.waitForFunction(() => document.getElementById("send")?.textContent === "Send", null, { timeout: 3000 });
      expect(await page.evaluate(() => document.documentElement.lang)).toBe("en");
      expect(await page.getAttribute("#message", "placeholder")).toBe("Ask the team…");
      expect(await page.textContent("body")).toContain("\uFF0B New team");
      await page.reload();
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => document.documentElement.lang)).toBe("en"); // persisted
      expect(await page.inputValue("#langSel")).toBe("en");

      // Japanese from settings to full screens: picker options include ja/es, live switch,
      // every static + dynamic chrome string, and persistence across reload.
      expect(await page.$$eval("#langSel option", (els) => els.map((e) => (e as HTMLOptionElement).value))).toEqual(["en", "ko", "ja", "es"]);
      await page.selectOption("#langSel", "ja");
      await page.waitForFunction(() => document.getElementById("send")?.textContent === "送信", null, { timeout: 3000 });
      expect(await page.evaluate(() => document.documentElement.lang)).toBe("ja");
      expect(await page.getAttribute("#message", "placeholder")).toBe("チームに聞く…");
      expect(await page.textContent("body")).toContain("\uFF0B 新しいチーム");
      expect(await page.textContent("body")).toContain("セッション");
      await page.reload();
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => document.documentElement.lang)).toBe("ja");
      expect(await page.inputValue("#langSel")).toBe("ja");
      await page.goto(`${baseUrl}/login`);
      await page.waitForSelector("#langSel option", { state: "attached" });
      expect(await page.evaluate(() => document.documentElement.lang)).toBe("ja");
      expect(await page.textContent("h1")).toContain("サインイン");
      expect(await page.textContent("label")).toContain("ログイン ID");
      expect(await page.inputValue("#langSel")).toBe("ja");

      // Spanish from settings to full screens (login + workspace) and persistence.
      await page.goto(`${baseUrl}/`);
      await page.waitForLoadState("networkidle");
      await page.selectOption("#langSel", "es");
      await page.waitForFunction(() => document.getElementById("send")?.textContent === "Enviar", null, { timeout: 3000 });
      expect(await page.evaluate(() => document.documentElement.lang)).toBe("es");
      expect(await page.getAttribute("#message", "placeholder")).toBe("Pregunta al equipo…");
      expect(await page.textContent("body")).toContain("\uFF0B Nuevo equipo");
      expect(await page.textContent("body")).toContain("SESIONES");
      await page.reload();
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => document.documentElement.lang)).toBe("es");
      expect(await page.inputValue("#langSel")).toBe("es");
      await page.goto(`${baseUrl}/login`);
      await page.waitForSelector("#langSel option", { state: "attached" });
      expect(await page.evaluate(() => document.documentElement.lang)).toBe("es");
      expect(await page.textContent("h1")).toContain("iniciar sesión");
      expect(await page.textContent("label")).toContain("ID de inicio de sesión");
      expect(await page.inputValue("#langSel")).toBe("es");

      // Atlas (admin) in Korean when the stored preference is ko.
      const adminCookie = await cookieFor("root-c", "admin-password-1");
      const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "ko-KR" });
      await ctx2.addCookies([{ name: "gw_session", value: adminCookie.split("=")[1]!, domain: "127.0.0.1", path: "/" }]);
      const atlas = await ctx2.newPage();
      await atlas.goto(`${baseUrl}/admin/atlas`);
      await atlas.waitForSelector(".atlas-view", { timeout: 8000 });
      expect(await atlas.evaluate(() => document.documentElement.lang)).toBe("ko");
      const atlasText = await atlas.textContent("body");
      expect(atlasText).toContain("Atlas — 팀");
      expect(atlasText).toContain("운영 콘솔");
      expect(await atlas.evaluate(() => document.querySelectorAll("select.atlas-lang").length)).toBe(1);
      await ctx2.close();
      await ctx.close();
    } finally {
      await browser.close();
    }
  });

  maybe("stage 3-4 views: Atlas users → per-user lens, delegation projection, console work queue + why-access link, accessible names", { timeout: 30_000 }, async () => {
    const browser = await chromium!.launch();
    try {
      const adminCookie = await cookieFor("root-a", "admin-password-1");
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
      await ctx.addCookies([{ name: "gw_session", value: adminCookie.split("=")[1]!, domain: "127.0.0.1", path: "/" }]);
      const page = await ctx.newPage();

      // Atlas users list (server-paginated; display name + role only).
      await page.goto(`${baseUrl}/admin/atlas#/users`);
      await page.waitForSelector(".atlas-view", { timeout: 8000 });
      await page.waitForFunction(() => document.body.textContent?.includes("Alice Member") ?? false, null, { timeout: 8000 });
      expect(await page.textContent("main")).toContain("Atlas — users");
      expect(await page.locator('[role="list"] button.atlas-row-btn').count()).toBeGreaterThan(0);

      // Open the per-user lens ("why does this user have access?").
      await page.click('button.atlas-row-btn:has-text("Alice Member")');
      await page.waitForFunction(() => document.body.textContent?.includes("Access for Alice Member") ?? false, null, { timeout: 8000 });
      const lensText = await page.textContent("main");
      expect(lensText).toContain("Architecture Team");
      expect(lensText).toContain("ownership");
      expect(lensText).toContain("Admin capability: no");

      // Delegation projection (empty store in the fixture → explicit empty state, no leak).
      await page.goto(`${baseUrl}/admin/atlas#/delegation`);
      await page.waitForFunction(() => document.body.textContent?.includes("Delegation — history projection") ?? false, null, { timeout: 8000 });
      expect(await page.textContent("main")).toContain("No delegation tickets");

      // Accessible names on the Atlas surface (buttons/links/inputs).
      const unnamed = await page.evaluate(() => {
        const bad: string[] = [];
        for (const el of document.querySelectorAll("button, a[href], input, select")) {
          const name = (el.textContent ?? "").trim() || el.getAttribute("aria-label") || el.getAttribute("title") || "";
          if (!name) bad.push(`${el.tagName}:${el.className}`);
        }
        return bad;
      });
      expect(unnamed).toEqual([]);

      // Admin console: work queue on the dashboard + the lens link in the user drawer.
      await page.goto(`${baseUrl}/admin`);
      await page.waitForFunction(() => document.body.textContent?.includes("Work queue") ?? false, null, { timeout: 8000 });
      const dash = await page.textContent("#view");
      expect(dash).toContain("Provisioning failures");
      expect(dash).toContain("Tenant loop export");
      await page.goto(`${baseUrl}/admin#/users`);
      await page.waitForSelector("tr[data-open]", { timeout: 8000 });
      await page.click("tr[data-open]");
      await page.waitForSelector('#drawer a[href^="/admin/atlas#/users/"]', { timeout: 8000 });
      expect(await page.textContent('#drawer a[href^="/admin/atlas#/users/"]')).toContain("Why does this user have access?");
      await ctx.close();
    } finally {
      await browser.close();
    }
  });

  maybe("Stage 2 modular workspace shell (/app): teams, create/provisioning, chat stream, run-id Stop, history replay via deep link, artifacts, Korean locale, 200% zoom", { timeout: 40_000 }, async () => {
    const browser = await chromium!.launch();
    try {
      const memberCookie = await cookieFor("alice", "member-password-1");
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
      await ctx.addCookies([{ name: "gw_session", value: memberCookie.split("=")[1]!, domain: "127.0.0.1", path: "/" }]);
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/app`);
      await page.waitForSelector(".ws-sidebar .ws-row", { timeout: 8000 });
      const sidebarText = await page.textContent(".ws-sidebar");
      expect(sidebarText).toContain("Architecture Team");
      expect(sidebarText).toContain("Shared Architecture");
      // The modular shell uses the same authorized switcher as the legacy UI — selected
      // semantically by accessible name (the first topbar button is no longer positional:
      // the workspace header carries the home-search action before the switcher).
      await page.getByRole("button", { name: "Switch team (Ctrl+K)" }).click();
      await page.waitForSelector(".tsw-overlay.open [role=option]");
      expect(await page.locator(".tsw-overlay").innerText()).toContain("Architecture Team");
      await page.keyboard.press("Escape");
      expect(await page.locator(".tsw-overlay").isVisible()).toBe(false);
      await page.locator(".ws-appearance summary").click();
      await page.locator('[data-setting="font"]').selectOption("readable");
      await page.locator('[data-setting="size"]').selectOption("140");
      expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe("140%");
      await page.reload();
      await page.waitForSelector(".ws-appearance");
      expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe("140%");
      await page.locator(".ws-appearance summary").click();
      await page.locator(".ws-appearance button").click();
      expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe("100%");
      await page.waitForSelector(".ws-sidebar .ws-row");
      await page.keyboard.press("Control+k");
      expect(await page.locator(".tsw-overlay").isVisible()).toBe(true);
      await page.keyboard.press("Escape");
      // No Atlas/console entry in the user shell.
      expect(await page.locator('a[href^="/admin"], a[href*="atlas"]').count()).toBe(0);

      // Select the team → header + composer enabled.
      await page.click('.ws-sidebar .ws-row:has-text("Architecture Team")');
      await page.waitForFunction(() => !(document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null)?.disabled, null, { timeout: 8000 });
      expect(await page.textContent(".ws-header .pname")).toContain("Architecture Team");

      // Chat dispatch + SSE stream: the reply renders and completes.
      await page.fill(".ws-composer textarea", "hello modular");
      await page.click(".ws-send");
      await page.waitForFunction(() => document.body.textContent?.includes("Hello from fake hermes") ?? false, null, { timeout: 10_000 });
      expect(await page.locator(".ws-msg.assistant").count()).toBeGreaterThan(0);
      await page.waitForFunction(() => !document.querySelector(".ws-msg.pending"), null, { timeout: 10_000 });

      // Artifacts: history tab lists the turn.
      await page.click('.ws-tabs button:has-text("History")');
      await page.waitForSelector(".ws-turn", { timeout: 8000 });
      expect(await page.textContent(".ws-artifacts")).toContain("Hello from fake hermes");

      // Stop via the server-issued run ID (only appears once x-run-id arrives).
      await page.fill(".ws-composer textarea", "HOLD please");
      await page.click(".ws-send");
      await page.waitForSelector(".ws-stop:not(.ws-hidden)", { timeout: 8000 });
      await page.click(".ws-stop");
      await page.waitForFunction(() => document.body.textContent?.includes("Stopped") ?? false, null, { timeout: 8000 });

      // Deep link on a fresh tab: history replays BEFORE the composer is re-enabled.
      const deep = await ctx.newPage();
      await deep.goto(`${baseUrl}/app#/team/browser-tenant-1`);
      await deep.waitForFunction(() => (document.body.textContent ?? "").includes("[#1"), null, { timeout: 8000 });
      await deep.waitForFunction(() => !(document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null)?.disabled, null, { timeout: 8000 });
      await deep.close();
      await page.bringToFront();

      // Create-team modal → provisioning poll → ready row (single timer per tenant).
      await page.click('.ws-btn.primary:has-text("New team")');
      await page.waitForSelector(".ws-opt", { timeout: 8000 });
      await page.click('.ws-opt:has-text("co-architect")');
      await page.waitForFunction(() => (document.querySelector(".ws-sidebar")?.textContent ?? "").includes("New team"), null, { timeout: 10_000 });
      await page.waitForFunction(() => !document.querySelector(".ws-sidebar .status-chip.provisioning"), null, { timeout: 10_000 });

      // Korean locale live switch on the modular shell (the brand lives in the TOPBAR of
      // the modular shell — the sidebar hosts teams/artifacts/auth regions only).
      await page.selectOption(".langSel", "ko");
      await page.waitForFunction(() => (document.querySelector(".ws-topbar .brand")?.textContent ?? "").includes("팀"), null, { timeout: 5000 });
      await page.selectOption(".langSel", "en");

      // 200% zoom equivalent (1280×800 → 640×400 CSS px): no horizontal overflow.
      await page.setViewportSize({ width: 640, height: 400 });
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(640);
      await ctx.close();
    } finally {
      await browser.close();
    }
  });

  maybe("Stage 2 remainder modular shell voice loop (fake Web Speech) + email change fields", { timeout: 30_000 }, async () => {
    const browser = await chromium!.launch();
    try {
      // Session minted directly (prior tests already consumed alice's login rate-limit budget).
      const memberToken = state!.users.createSession((state as unknown as { __ids: { member: string } }).__ids.member);
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
      await ctx.addCookies([{ name: "gw_session", value: memberToken, domain: "127.0.0.1", path: "/" }]);
      // Deterministic Web Speech doubles: the FIRST recognition emits one final transcript
      // ("voice hello"); re-armed recognitions stay silent (no transcript loop); TTS
      // records each spoken string and ends after 10 ms.
      await ctx.addInitScript(() => {
        const w = window as unknown as Record<string, unknown>;
        w.SpeechRecognition = class {
          onresult: ((e: unknown) => void) | null = null;
          onend: (() => void) | null = null;
          onerror: ((e: unknown) => void) | null = null;
          lang = "";
          interimResults = false;
          continuous = false;
          start() {
            const n = ((w.__recStarts as number) || 0) + 1;
            w.__recStarts = n;
            if (n === 1) {
              setTimeout(() => {
                const result: unknown[] & { isFinal?: boolean } = [{ transcript: "voice hello" }];
                result.isFinal = true;
                this.onresult?.({ results: [result] });
              }, 20);
            }
          }
          stop() {}
        };
        w.SpeechSynthesisUtterance = class {
          text: string;
          lang = "";
          onend: (() => void) | null = null;
          onerror: (() => void) | null = null;
          constructor(text: string) {
            this.text = text;
          }
        };
        const synth = {
          speak(u: { text: string; onend?: () => void }) {
            ((w.__spoken as string[]) ||= []).push(u.text);
            setTimeout(() => u.onend?.(), 10);
          },
          cancel() {
            w.__cancelled = ((w.__cancelled as number) || 0) + 1;
          },
          resume() {},
        };
        Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
      });
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/app`);
      await page.waitForSelector(".ws-sidebar .ws-row", { timeout: 8000 });
      await page.click('.ws-sidebar .ws-row:has-text("Architecture Team")');
      await page.waitForFunction(() => !(document.querySelector(".ws-composer textarea") as HTMLTextAreaElement | null)?.disabled, null, { timeout: 8000 });

      // Voice controls exist but stay hidden until enabled in the account modal.
      expect(await page.locator(".ws-voice-orb").count()).toBe(1);
      expect(await page.locator(".ws-voice-orb.ws-hidden").count()).toBe(1);
      await page.click(".ws-auth .ws-account-settings"); // settings/profile: visible labeled entry
      await page.waitForSelector("#ws-scope-tab-account", { timeout: 5000 }); // dialog opens on Account
      // Email change fields present with a persistent visible label; verification-key
      // row hidden before requesting. (Account scope, open by default.)
      expect(await page.locator("#ws-ac-email").count()).toBe(1);
      expect(await page.locator('label[for="ws-ac-email"]').textContent()).toBeTruthy();
      await page.locator("#ws-ac-close").focus();
      await page.keyboard.press("Tab");
      expect(await page.locator(".ws-account-modal .ws-modal").evaluate((el) => el.contains(document.activeElement))).toBe(true);
      expect(await page.locator("#ws-ac-verify-row.ws-hidden").count()).toBe(1);
      // Voice availability lives in the This browser scope (direct scope navigation).
      await page.click("#ws-scope-tab-browser");
      await page.waitForSelector("#ws-scope-panel-browser:not([hidden])", { timeout: 5000 });
      expect(await page.textContent("#ws-ac-voice-toggle")).toContain("disabled");
      await page.click("#ws-ac-voice-toggle");
      expect(await page.textContent("#ws-ac-voice-toggle")).toContain("enabled");
      await page.click("#ws-ac-close");
      await page.waitForSelector(".ws-voice-orb:not(.ws-hidden)", { timeout: 5000 });

      // Orb → fake transcript auto-sends → reply spoken as <=200-char summary → full answer
      // revealed after speech → listening re-armed (voice-first hands-free loop).
      await page.click(".ws-voice-orb");
      await page.waitForFunction(() => ((window as any).__spoken?.length ?? 0) > 0, null, { timeout: 10_000 });
      const spoken = await page.evaluate(() => (window as any).__spoken as string[]);
      expect(spoken[0]).toContain("Hello from fake hermes");
      expect(spoken[0]!.length).toBeLessThanOrEqual(201);
      expect(await page.locator(".ws-msg.user").last().textContent()).toBe("voice hello");
      await page.waitForFunction(() => (document.querySelector(".ws-msg.assistant .body")?.textContent ?? "").includes("Hello from fake hermes"), null, { timeout: 8000 });
      await page.waitForFunction(() => ((window as any).__recStarts ?? 0) >= 2, null, { timeout: 8000 });
      expect(await page.getAttribute(".ws-voice-orb", "aria-pressed")).toBe("true");
      // Orb off stands the loop down.
      await page.click(".ws-voice-orb");
      await page.waitForFunction(() => document.querySelector(".ws-voice-orb")?.getAttribute("aria-pressed") === "false", null, { timeout: 5000 });
      await ctx.close();
    } finally {
      await browser.close();
    }
  });
});
