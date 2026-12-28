/**
 * Settings and profile design (docs/designs/2026-12-27-co-workspace-settings-profile-design.md):
 * backend contract + static UI contract, on synthetic disposable fixtures only (no live
 * data, local mail outbox only).
 *
 * Proves:
 *   - `/auth/me` returns read-only email STATE (booleans only): unset → pending after a
 *     verification-key request → configured after confirming the key from the local outbox;
 *   - the public tenant payload carries `questionsOn` (the settings dialog and composer
 *     hint read the opt-in state);
 *   - password change keeps the current session and invalidates the OTHER sessions
 *     (the session-effect copy matches the backend);
 *   - account.js structure pins: scope groups, visible labeled entry, persistent labels
 *     with associated errors, per-change pending guards, credential clearing on success
 *     and close, inline sign-out-everywhere confirmation, role-gated team retention.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createServer, createState } from "../../services/co-workspace/src/server";
import { publicTenant } from "../../services/co-workspace/src/tenant";
import type { GatewayState } from "../../services/co-workspace/src/state";

const WEB_WS = join(import.meta.dir, "../../services/co-workspace/web/ws");
const readWs = (name: string): string => readFileSync(join(WEB_WS, name), "utf8");

let state: GatewayState | null = null;
let server: ReturnType<typeof createServer> | null = null;
let baseUrl = "";
let dataDir = "";
let root = "";
let userA = "";
let userB = "";

async function login(loginId: string, password: string, cookie?: string): Promise<{ status: number; cookie: string }> {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-requested-with": "co-workspace" },
    body: JSON.stringify({ loginId, password }),
    redirect: "manual",
  });
  return { status: res.status, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "" };
}

const api = (path: string, cookie: string, init: { method?: string; body?: unknown } = {}): Promise<Response> =>
  fetch(`${baseUrl}${path}`, {
    method: init.method ?? "GET",
    headers: { "content-type": "application/json", cookie, "x-requested-with": "co-workspace" },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "gw-settings-"));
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
  state.users.createUser({ email: "sp-user@settings.test", name: "SP User", password: "sp-password-1", role: "user" });
  state.users.createUser({ email: "sp-other@settings.test", name: "SP Other", password: "sp-password-2", role: "user" });
  userA = "sp-user";
  userB = "sp-other";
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
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("settings/profile — server contract (synthetic accounts, local mail outbox)", () => {
  test("email state is booleans only: unset → pending → configured, confirmed with the local mail key", async () => {
    const cookie = (await login(userA, "sp-password-1")).cookie;
    const me0 = (await (await api("/auth/me", cookie)).json()) as { user: { email: { configured: boolean; changePending: boolean } } };
    expect(me0.user.email).toEqual({ configured: false, changePending: false });
    // Never exposes an address or hash.
    expect(JSON.stringify(me0)).not.toContain("@settings.test");

    const req = await api("/auth/email/change", cookie, { method: "POST", body: { email: "sp-user-new@settings.test" } });
    expect(req.status).toBe(200);
    const me1 = (await (await api("/auth/me", cookie)).json()) as { user: { email: { configured: boolean; changePending: boolean } } };
    expect(me1.user.email).toEqual({ configured: false, changePending: true });

    // Local outbox mail carries the synthetic key (fixtures only).
    const outbox = join(dataDir, "mail-outbox");
    const file = readdirSync(outbox).find((f) => f.includes(`${userA}-email-change`) && f.endsWith(".txt"));
    expect(file).toBeTruthy();
    const mail = readFileSync(join(outbox, file!), "utf8");
    const key = /Enter this key in the app: ([a-f0-9]+)/.exec(mail)?.[1] ?? "";
    expect(key.length).toBeGreaterThan(16);

    // Wrong key: error, state unchanged (no claim of a change).
    const bad = await api("/auth/email/verify", cookie, { method: "POST", body: { token: "deadbeef".repeat(4) } });
    expect(bad.status).toBe(400);
    const me2 = (await (await api("/auth/me", cookie)).json()) as { user: { email: { configured: boolean; changePending: boolean } } };
    expect(me2.user.email).toEqual({ configured: false, changePending: true });

    // Correct key from the local mail: confirmed; the service state reflects it.
    const ok = await api("/auth/email/verify", cookie, { method: "POST", body: { token: key } });
    expect(ok.status).toBe(200);
    const me3 = (await (await api("/auth/me", cookie)).json()) as { user: { email: { configured: boolean; changePending: boolean } } };
    expect(me3.user.email).toEqual({ configured: true, changePending: false });
  });

  test("session-effect copy matches the backend: password change keeps this session and revokes others", async () => {
    const a = (await login(userB, "sp-password-2")).cookie;
    const b = (await login(userB, "sp-password-2")).cookie;
    expect((await api("/auth/me", a)).status).toBe(200);
    expect((await api("/auth/me", b)).status).toBe(200);

    // Wrong current password is a 403 and changes nothing (both sessions survive).
    const wrong = await api("/auth/me", a, { method: "PATCH", body: { currentPassword: "nope-nope-nope", password: "sp-password-2-new" } });
    expect(wrong.status).toBe(403);
    expect((await api("/auth/me", a)).status).toBe(200);
    expect((await api("/auth/me", b)).status).toBe(200);

    const changed = await api("/auth/me", a, { method: "PATCH", body: { currentPassword: "sp-password-2", password: "sp-password-2-new" } });
    expect(changed.status).toBe(200);
    expect((await api("/auth/me", a)).status).toBe(200); // this session stays signed in
    expect((await api("/auth/me", b)).status).toBe(401); // other sessions signed out
    // The sessions list reflects it: only the current session remains.
    const list = (await (await api("/auth/sessions", a)).json()) as { sessions: Array<{ current: boolean }> };
    expect(list.sessions).toHaveLength(1);
    expect(list.sessions[0]!.current).toBe(true);
  });

  test("revoke-others keeps the current session; revoke-all invalidates every session", async () => {
    const a = (await login(userB, "sp-password-2-new")).cookie;
    const b = (await login(userB, "sp-password-2-new")).cookie;
    const others = await api("/auth/sessions/revoke-others", a, { method: "POST" });
    expect(others.status).toBe(200);
    expect((await api("/auth/me", a)).status).toBe(200);
    expect((await api("/auth/me", b)).status).toBe(401);
    const c = (await login(userB, "sp-password-2-new")).cookie;
    expect((await api("/auth/me", c)).status).toBe(200);
    const all = await api("/auth/sessions/revoke-all", a, { method: "POST" });
    expect(all.status).toBe(200);
    expect((await api("/auth/me", a)).status).toBe(401);
    expect((await api("/auth/me", c)).status).toBe(401);
  });

  test("publicTenant carries questionsOn (default false; true after the team opt-in flag)", () => {
    const base = state!.registry.create({ dataDir, variant: "co-architect" });
    const off = publicTenant(base) as Record<string, unknown>;
    expect(off.questionsOn).toBe(false);
    expect("questionsOn" in off).toBe(true);
    state!.registry.upsert({ ...base, questionsOn: true });
    const on = publicTenant(state!.registry.get(base.tenantId)!) as Record<string, unknown>;
    expect(on.questionsOn).toBe(true);
    // No internal paths / hashes leak in the public payload.
    expect("hermesHome" in on).toBe(false);
    expect("projectDir" in on).toBe(false);
  });
});

describe("settings/profile — static UI contract", () => {
  test("discoverable labeled entry beside the signed-in identity (not icon-only)", () => {
    const account = readWs("account.js");
    expect(account).toContain('class: "ws-btn ws-account-settings"');
    expect(account).toContain('text: tr("workspace.accountSettings")');
    expect(account).not.toContain('text: "✎"'); // old icon-only entry is gone
  });

  test("three scope groups with headings and scope explanations", () => {
    const account = readWs("account.js");
    for (const key of ["workspace.scopeAccount", "workspace.scopeAccountHint", "workspace.scopeBrowser", "workspace.scopeBrowserHint", "workspace.scopeTeam", "workspace.scopeTeamHint"]) {
      expect(account).toContain(key);
    }
    // Identity grouping: profile facts labeled, read-only text; editing only where the service supports it.
    for (const key of ["workspace.profileHeading", "workspace.fieldDisplayName", "workspace.fieldSignInId", "workspace.fieldEmail"]) expect(account).toContain(key);
    expect(account).toContain("emailStateText");
    expect(account).toContain("changePending");
  });

  test("persistent visible labels associated with inputs and guidance/errors", () => {
    const account = readWs("account.js");
    const labels: Array<[string, string]> = [
      ["ws-ac-cur", "workspace.currentPassword"],
      ["ws-ac-new", "workspace.newPassword"],
      ["ws-ac-new2", "workspace.confirmPassword"],
      ["ws-ac-email", "workspace.newEmailLabel"],
      ["ws-ac-verify-key", "workspace.verificationKeyLabel"],
      ["ws-set-lang", "workspace.interfaceLanguage"],
      ["ws-set-theme", "appearance.theme"],
      ["ws-set-font", "appearance.font"],
      ["ws-set-size", "appearance.size"],
      ["ws-ac-voice-toggle", "workspace.voiceConversation"],
      ["ws-ac-voice-lang", "workspace.voiceLang"],
      ["ws-set-retention", "workspace.retentionLabel"],
    ];
    for (const [id, key] of labels) {
      expect(account).toContain(`el("label", { for: "${id}"`);
      expect(account).toContain(key);
    }
    // No placeholder-only naming: the old placeholder aria-label shim is gone.
    expect(account).not.toContain("input[placeholder]");
    expect(account).not.toContain("placeholder");
    // Guidance/errors are wired with aria-describedby + role=alert on field errors.
    expect(account).toContain('"aria-describedby": "ws-ac-cur-err"');
    expect(account).toContain('"aria-describedby": "ws-ac-new-help ws-ac-new-err"');
    expect(account).toContain('"aria-describedby": "ws-ac-email-help ws-ac-email-err"');
    expect(account).toContain('class: "ws-field-err", role: "alert"');
    // Masked inputs + autofill semantics.
    expect(account).toContain('type: "password", autocomplete: "current-password"');
    expect(account).toContain('type: "password", autocomplete: "new-password"');
    expect(account).toContain('type: "email", autocomplete: "email"');
  });

  test("per-change pending guards, settled feedback, and credential clearing on success + close", () => {
    const account = readWs("account.js");
    // One request per settle: every submit handler returns while its pending flag is set
    // and disables the control while in flight.
    for (const guard of [
      "if (st.pending.password) return;",
      "if (st.pending.emailSend || st.pending.emailVerify) return;",
      "if (st.pending.emailVerify) return;",
      "if (st.pending.revokeOthers || st.pending.revokeAll) return;",
      "if (st.pending.revokeAll) return;",
      'if (!team || st.pending.retention || st.retentionDraft === null) return;',
    ]) {
      expect(account).toContain(guard);
    }
    // Settled feedback regions announce (role=status).
    expect(account).toContain('class: "ws-set-result", role: "status"');
    // Clear credential inputs after a successful password change + on leaving the dialog.
    expect(account).toContain("const SENSITIVE_IDS = [");
    for (const id of ["ws-ac-cur", "ws-ac-new", "ws-ac-new2", "ws-ac-email", "ws-ac-verify-key"]) expect(account).toContain(`"${id}"`);
    expect(account).toContain("function clearSensitive()");
    expect(account).toContain("clearSensitive(); // credentials / verification key never survive leaving the dialog");
    expect(account).toContain("// Clear credential inputs after a successful change (success and reopen).");
    // Email: key cleared on success and close; failure never claims a change; state
    // refreshed FROM THE SERVICE after confirmation.
    expect(account).toContain("em.keyKey.value = \"\";");
    expect(account).toContain("await refreshMe(); // refresh the displayed email state FROM THE SERVICE");
    expect(account).toContain("workspace.emailVerifyFailed");
    expect(account).toContain("workspace.emailKeySent");
  });

  test("session effects: verified copy, inline confirmation for sign-out-everywhere, current session distinguished", () => {
    const account = readWs("account.js");
    expect(account).toContain("workspace.passwordEffect");
    expect(account).toContain("workspace.passwordChangedSession");
    expect(account).toContain("workspace.signOutOthersEffect");
    expect(account).toContain("workspace.thisSessionLabel");
    expect(account).toContain("workspace.otherSessionLabel");
    // Sign-out-everywhere is NOT immediate: the first click only opens the inline confirm.
    expect(account).toContain('sess.allBtn.addEventListener("click", () => openSignOutAllConfirm());');
    expect(account).toContain("workspace.signOutEverywhereConfirm");
    expect(account).toContain('app.doc.location.assign("/login")');
    // Sessions list refreshed from the service after each action.
    expect(account).toContain("await loadSessions();");
  });

  test("keyboard + narrow layout: focus into dialog on the Account tab, Tab trap, Escape returns focus to opener, scroll body", () => {
    const account = readWs("account.js");
    expect(account).toContain("refs.tabs[st.activeScope].focus();");
    expect(account).toContain('if (event.key === "Escape")');
    expect(account).toContain("if (opener?.isConnected) opener.focus();");
    expect(account).toContain("last.focus();");
    expect(account).toContain("first.focus();");
    // The trap walks actual sequential stops: inactive roving tabs (tabindex="-1") are
    // excluded per selector branch AND by the tabIndex guard across the entire union; the
    // focusable read-only panel (tabindex="0") is included as a stop.
    expect(account).toContain("button:not([disabled]):not([tabindex='-1'])");
    expect(account).toContain("input:not([disabled]):not([tabindex='-1'])");
    expect(account).toContain("select:not([disabled]):not([tabindex='-1'])");
    expect(account).toContain("a[href]:not([tabindex='-1'])");
    expect(account).toContain("[tabindex]:not([tabindex='-1'])");
    expect(account).toContain("node.tabIndex >= 0");
    expect(account).toContain('class: "ws-set-body"');
    const html = readWs("workspace.html");
    expect(html).toContain(".ws-account-modal .ws-modal { width: min(560px, 96vw); max-height: 90vh; display: flex; flex-direction: column; overflow: hidden;");
    expect(html).toContain(".ws-set-body { overflow-y: auto;");
    expect(html).toContain("@media (max-width: 560px)");
  });

  test("direct scope navigation: labeled tablist, three tabs under the title, one panel at a time", () => {
    const account = readWs("account.js");
    // The tablist is labeled with a translated accessible name; the three scope tabs use
    // the existing scope-name translations; reopening starts on Account.
    expect(account).toContain('role: "tablist", "aria-label": tr("workspace.settingsScopes")');
    expect(account).toContain('const SCOPES = ["account", "browser", "team"];');
    expect(account).toContain('SCOPE_LABEL_KEYS = { account: "workspace.scopeAccount", browser: "workspace.scopeBrowser", team: "workspace.scopeTeam" }');
    expect(account).toContain('activeScope: "account"');
    // Tabs carry the tabs pattern (aria-selected, aria-controls, roving tabindex).
    expect(account).toContain('role: "tab",');
    expect(account).toContain('"aria-selected": active ? "true" : "false"');
    expect(account).toContain('tab.tabIndex = active ? 0 : -1; // only the selected tab stays in the Tab order');
    // One panel at a time: inactive panels are hidden (out of the a11y tree + Tab order);
    // panels are labeled by their tab; text-only panels stay keyboard-reachable.
    expect(account).toContain('else panel.setAttribute("hidden", ""); // inactive panels leave the a11y tree + Tab order');
    expect(account).toContain('role: "tabpanel",');
    expect(account).toContain('"aria-labelledby": tabId("account")');
    expect(account).toContain('"aria-labelledby": tabId("browser")');
    expect(account).toContain('"aria-labelledby": tabId("team")');
    expect(account).toContain('panel.tabIndex = panel.querySelector("button, input, select, textarea, a[href]") ? -1 : 0;');
    // Keyboard model: arrow/Home/End activation, focus kept on the tab, scroll reset.
    expect(account).toContain('if (event.key === "ArrowRight") next = (current + 1) % SCOPES.length;');
    expect(account).toContain('else if (event.key === "ArrowLeft") next = (current - 1 + SCOPES.length) % SCOPES.length;');
    expect(account).toContain('else if (event.key === "Home") next = 0;');
    expect(account).toContain('else if (event.key === "End") next = SCOPES.length - 1;');
    expect(account).toContain("refs.bodyEl.scrollTop = 0; // reset the panel scroll position when a scope becomes active");
    expect(account).toContain("if (opts.focusTab) refs.tabs[scope].focus();");
    // The tab strip is outside the scrolling body so tabs/header/Close stay visible while
    // the panel scrolls; rebuilds (locale switch) restore the active scope.
    expect(account).toContain('dialog.querySelectorAll(".ws-set-tabs, .ws-set-body, .ws-set-foot")');
    expect(account).toContain("dialog.append(built.tabs, built.body, built.foot);");
    expect(account).toContain("activateScope(st.activeScope); // re-apply the tab strip + panel visibility after rebuild");
    const html = readWs("workspace.html");
    expect(html).toContain(".ws-set-tabs { display: flex; flex-wrap: wrap; gap: 4px;");
    expect(html).toContain("white-space: normal; overflow-wrap: anywhere;");
    expect(html).toContain('.ws-set-tab[aria-selected="true"]');
    // The tablist accessible name is translated in all four locales.
    const i18n = readFileSync(join(WEB_WS, "../i18n.js"), "utf8");
    expect(i18n).toContain('"workspace.settingsScopes": "Settings scopes"');
    expect(i18n).toContain('"workspace.settingsScopes": "설정 범위"');
    expect(i18n).toContain('"workspace.settingsScopes": "設定の範囲"');
    expect(i18n).toContain('"workspace.settingsScopes": "Ámbitos de configuración"');
  });

  test("settled actions never steal focus across scopes; retention requests are pinned to their team", () => {
    const account = readWs("account.js");
    // Focus-after-settle is guarded by the owning scope.
    expect(account).toContain('if (focusAfter && st.activeScope === "account") focusAfter.focus();');
    expect(account).toContain('if (st.activeScope === "account" && st.emailKeySent) refs.em.keyKey?.focus();');
    expect(account).toContain('if (st.activeScope === "account" && confirmed) refs.em.email?.focus();');
    expect(account).toContain('keepFocusInside(refs.pw.saveBtn, "account");');
    expect(account).toContain('keepFocusInside(refs.sess.othersBtn, "account");');
    expect(account).toContain('keepFocusInside(refs.sess.confirmGo, "account");');
    expect(account).toContain('keepFocusInside(refs.team.retentionCheck ?? refs.team.retentionSave, "team");');
    // Retention save pinned to the requested team: the settled state lands on that team
    // only, and draft/feedback apply only while that team is still selected.
    expect(account).toContain("const tenantId = team.tenantId; // a request is pinned to the team it was made for");
    expect(account).toContain("`/tenants/${encodeURIComponent(tenantId)}/questions/retention`");
    expect(account).toContain("const settled = (app.state.teams ?? []).find((t) => t.tenantId === tenantId) ?? team;");
    expect(account).toContain("if (currentTeam()?.tenantId === tenantId) {");
  });

  test("browser preferences drive the SAME modules as the topbar and composer (single owner)", () => {
    const account = readWs("account.js");
    expect(account).toContain('import { FONT_STACKS, TEXT_SIZES } from "./appearance.js";');
    expect(account).toContain("app.appearance?.setTheme(br.theme.value)");
    expect(account).toContain("app.appearance?.setFont(br.font.value)");
    expect(account).toContain("app.appearance?.setSize(br.size.value)");
    expect(account).toContain("app.setLocale(br.lang.value)");
    expect(account).toContain("app.voice?.setEnabled(!app.voice.enabled())");
    expect(account).toContain("app.voice?.setLanguage(br.voiceLang.value)");
    const shell = readWs("shell.js");
    // One owner for browser preferences: the dialog drives the SAME appearance module the
    // topbar uses. The appearance module notifies the shell on EVERY effective theme
    // change (its own panel selector, OS prefers-color-scheme, setTheme) so the topbar
    // Theme button's sun/moon pictogram + aria-pressed never go stale.
    expect(shell).toContain("app.appearance = appearance;");
    expect(shell).toContain("mountAppearance({ doc, storage, tr: app.tr, onThemeChange: () => paintThemeBtn() })");
    const appearance = readWs("appearance.js");
    expect(appearance).toContain("setFont: (font) =>");
    expect(appearance).toContain("setSize: (size) =>");
    expect(appearance).toContain("state: () => ({ theme, font: values.font, size: values.size })");
  });

  test("current team section: name, audience, shared-member scope, role-gated retention using existing permissions", () => {
    const account = readWs("account.js");
    expect(account).toContain("workspace.teamNameLabel");
    expect(account).toContain("workspace.teamKindShared");
    expect(account).toContain("workspace.teamKindPersonal");
    expect(account).toContain("workspace.teamSharedScope");
    expect(account).toContain("function teamEditable(team)");
    expect(account).toContain("u.loginId === team.ownerPrincipal");
    expect(account).toContain('u?.role === "admin" && u?.hasPassword === true');
    // Uses the existing retention endpoint; failures never claim a save.
    expect(account).toContain("/questions/retention`, { method: \"POST\", body: { enabled: want } }");
    expect(account).toContain("workspace.retentionReadOnly");
    expect(account).toContain("workspace.retentionNotAttested");
    expect(account).toContain("workspace.retentionSaved");
    expect(account).toContain("app.hooks.teamsRefreshed?.(settled)");
    const chat = readWs("chat.js");
    expect(chat).toContain("paintQuestionsHint(); // settings dialog changed the team's question-retention opt-in");
  });
});
