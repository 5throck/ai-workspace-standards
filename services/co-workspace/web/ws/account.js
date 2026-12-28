// Settings and profile slice (docs/designs/2026-12-27-co-workspace-settings-profile-design.md):
// a discoverable, labeled "Account settings" action beside the signed-in identity opens a
// dialog grouped by SCOPE — Account (profile, sign-in and security, sessions), This browser
// (interface language, theme, typography, voice — the same stored preferences as the topbar
// and composer voice control) and Current team (name, audience, the team's question
// retention setting under the existing owner / password-set-admin permissions).
//
// Direct scope navigation: three scope tabs beneath the settings title open on Account,
// one panel visible at a time. The tablist is labeled; Left/Right/Home/End move and
// activate tabs, Enter/Space/pointer select; focus stays on the selected tab when scopes
// change; the panel scroll position resets on activation; panels with only explanatory
// text are keyboard-focusable. Scope selection lasts only for the open dialog (reopen
// starts on Account) and never touches stored settings or the active team. A settled
// action updates its own panel's feedback without moving focus across scopes, and a
// retention request is pinned to the team it was made for.
//
// Every editable field has a persistent visible label, associated guidance and errors, and
// per-change pending / saved / failed feedback (one request per settle; repeat submits are
// blocked while pending). Credential inputs are cleared after a successful change and when
// the dialog closes. Session-effect copy matches the backend: a password change signs out
// the OTHER sessions and keeps this one; "sign out everywhere" asks for an inline
// confirmation, names this browser, then redirects to sign-in. Keyboard: focus moves into
// the dialog on open, Tab stays inside, Escape closes and returns focus to the opener;
// validation failures route focus to the invalid field. Scrollable at narrow widths.

import { el } from "./dom.js";
import { actionIcon } from "./icons.js";
import { VOICE_LANGUAGES } from "../app-helpers.js";
import { formatDateTime, fillLanguageSelect } from "../i18n.js";
import { FONT_STACKS, TEXT_SIZES } from "./appearance.js";

const SENSITIVE_IDS = ["ws-ac-cur", "ws-ac-new", "ws-ac-new2", "ws-ac-email", "ws-ac-verify-key"];

// Direct scope navigation: the three scope tabs beneath the settings title. Order is fixed
// — Account first (settings open on Account), then This browser, then Current team.
const SCOPES = ["account", "browser", "team"];
const SCOPE_LABEL_KEYS = { account: "workspace.scopeAccount", browser: "workspace.scopeBrowser", team: "workspace.scopeTeam" };
const tabId = (scope) => `ws-scope-tab-${scope}`;
const panelId = (scope) => `ws-scope-panel-${scope}`;

export function mountAccount(app, container) {
  const tr = app.tr;
  const me = () => app.state.me;
  const currentTeam = () => (app.state.teams ?? []).find((t) => t.tenantId === app.state.currentTenantId) ?? null;

  function paint() {
    container.textContent = "";
    const user = me();
    if (!user) {
      container.append(el("div", { text: tr("workspace.notSignedIn") }), el("a", { href: "/login", style: "color:var(--accent);", text: tr("workspace.goSignIn") }));
      return;
    }
    const row = el("div", { style: "display:flex;align-items:center;gap:8px;" });
    row.append(
      el("span", { class: "status-chip ready", text: String((user.loginId ?? "?")[0]).toUpperCase() }),
      el("span", { style: "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;", text: user.name }),
      el("span", { class: "ws-meta", text: user.role === "admin" ? "admin" : user.loginId }),
    );
    container.append(row);
    // The design's discoverable entry: a VISIBLE labeled action beside the identity (not
    // an icon-only affordance).
    const actions = el("div", { class: "ws-auth-actions" });
    const settings = el("button", {
      class: "ws-btn ws-account-settings",
      type: "button",
      text: tr("workspace.accountSettings"),
      "aria-label": `${tr("workspace.accountSettings")} — ${user.loginId}`,
    });
    settings.addEventListener("click", () => renderAccountModal(settings));
    // Sign out: visible localized text (+ sign-out pictogram); the visible text IS the
    // accessible name (the artwork is aria-hidden).
    const out = el("button", { class: "ws-btn ws-sign-out", type: "button", title: tr("common.signOut") });
    out.append(actionIcon("logout"), el("span", { text: tr("common.signOut") }));
    out.addEventListener("click", () => {
      if (!confirm(tr("workspace.signOutConfirm"))) return;
      void app.signOut();
    });
    actions.append(settings, out);
    container.append(actions);
  }

  function emailStateText() {
    const e = me()?.email;
    if (e && e.changePending === true) return tr("workspace.emailStatePending");
    if (e && e.configured === true) return tr("workspace.emailStateConfigured");
    if (e) return tr("workspace.emailStateUnset");
    return tr("workspace.emailStateUnavailable");
  }

  async function refreshMe() {
    try {
      const body = await app.api("/auth/me");
      if (body?.user) app.state.me = { ...(app.state.me ?? {}), ...body.user };
      return true;
    } catch {
      return false;
    }
  }

  function renderAccountModal(opener) {
    const wrap = app.showModal({ title: tr("workspace.accountTitle", { id: me()?.loginId ?? "" }), bodyHtml: "" });
    wrap.classList.add("ws-account-modal");
    const dialog = wrap.querySelector(".ws-modal");
    dialog.setAttribute("tabindex", "-1");

    // Per-dialog state: pending flags (one request per change), settled feedback by region,
    // email-key staging, sessions snapshot, the unsaved retention draft, and the active
    // scope tab. Scope selection lasts only for the open dialog (a reopened dialog always
    // starts on Account) and is never stored or applied to any setting.
    const st = {
      pending: { password: false, emailSend: false, emailVerify: false, revokeOthers: false, revokeAll: false, retention: false },
      emailKeySent: false,
      confirmSignOutAll: false,
      sessions: null, // null = loading / pending refresh
      sessionsFailed: false,
      retentionDraft: null, // boolean while changed from the team's saved value
      results: { password: null, verify: null, sessions: null, browser: null, retention: null }, // { kind: "ok"|"err", text }
      groups: [],
      activeScope: "account", // reopen starts on Account (design: direct scope navigation)
    };
    let refs = null;

    function clearSensitive() {
      for (const id of SENSITIVE_IDS) {
        const n = dialog.querySelector(`#${id}`);
        if (n) n.value = "";
      }
    }
    function close() {
      clearSensitive(); // credentials / verification key never survive leaving the dialog
      wrap.remove();
    }

    // A control disabled while its request is in flight blur-focuses to <body> in
    // Chromium — and a dialog without focus cannot see Escape or trap Tab. After each
    // pending action settles, put focus back on the initiating control (or the dialog).
    // The optional scope guards cross-scope steals: an action that settles in an inactive
    // panel updates its own feedback but never pulls focus away from the scope the user is
    // viewing — focus recovers into the dialog instead.
    function keepFocusInside(fallback, scope = null) {
      if (!wrap.isConnected) return;
      const active = app.doc.activeElement;
      if (active && active !== app.doc.body && dialog.contains(active)) return;
      const allowed = !scope || st.activeScope === scope;
      const target = allowed && fallback && dialog.contains(fallback) && !fallback.disabled ? fallback : dialog;
      target.focus();
    }

    // ── scope tabs (direct scope navigation) ─────────────────────────────────
    // Activate a scope: repaint the roving tabindex, toggle panel visibility, reset the
    // panel scroll position, and (by default) keep focus on the selected tab.
    function activateScope(scope, opts = {}) {
      st.activeScope = scope;
      if (!refs) return;
      for (const s of SCOPES) {
        const active = s === scope;
        const tab = refs.tabs[s];
        const panel = refs.panels[s];
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tab.tabIndex = active ? 0 : -1; // only the selected tab stays in the Tab order
        if (active) panel.removeAttribute("hidden");
        else panel.setAttribute("hidden", ""); // inactive panels leave the a11y tree + Tab order
        // A panel with only explanatory text (Current team without editable controls)
        // becomes a single keyboard stop itself.
        panel.tabIndex = panel.querySelector("button, input, select, textarea, a[href]") ? -1 : 0;
      }
      refs.bodyEl.scrollTop = 0; // reset the panel scroll position when a scope becomes active
      if (opts.focusTab) refs.tabs[scope].focus();
    }

    // Tablist keyboard model: Left/Right focus + activate the adjacent tab (wrapping at the
    // ends), Home/End the first/last. Enter/Space/pointer selection is the native button
    // behavior; the panels are local, so arrow navigation responds immediately.
    function onTablistKeydown(event) {
      const tab = event.target;
      if (!tab || tab.getAttribute("role") !== "tab") return;
      const current = SCOPES.indexOf(tab.dataset.scope);
      let next = -1;
      if (event.key === "ArrowRight") next = (current + 1) % SCOPES.length;
      else if (event.key === "ArrowLeft") next = (current - 1 + SCOPES.length) % SCOPES.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = SCOPES.length - 1;
      else return;
      event.preventDefault();
      activateScope(SCOPES[next], { focusTab: true });
    }

    function isPasswordSetAdmin() {
      const u = me();
      return u?.role === "admin" && u?.hasPassword === true;
    }
    function teamEditable(team) {
      const u = me();
      if (!team || !u) return false;
      const isOwner = typeof team.ownerPrincipal === "string" && u.loginId === team.ownerPrincipal;
      return isOwner || isPasswordSetAdmin();
    }

    function resultEl(elRef, key) {
      const r = st.results[key];
      elRef.className = `ws-set-result ${r ? (r.kind === "ok" ? "ws-ok" : "ws-err") : ""}`;
      elRef.textContent = r ? r.text : "";
    }

    // ── dynamic painters (called after build and whenever state settles) ─────
    function paintDynamic() {
      if (!refs) return;
      const user = me();
      const team = currentTeam();
      // Profile facts
      refs.facts.nameVal.textContent = user?.name ?? "";
      refs.facts.idVal.textContent = user?.loginId ?? "";
      refs.facts.emailVal.textContent = emailStateText();
      // Password form
      const needCur = user?.hasPassword !== false;
      if (refs.pw.cur) refs.pw.cur.disabled = st.pending.password;
      refs.pw.newIn.disabled = st.pending.password;
      refs.pw.new2.disabled = st.pending.password;
      refs.pw.saveBtn.disabled = st.pending.password;
      refs.pw.saveBtn.textContent = st.pending.password ? tr("workspace.saving") : tr(needCur ? "workspace.changePassword" : "workspace.setPassword");
      resultEl(refs.pw.result, "password");
      // Email change
      refs.em.email.disabled = st.pending.emailSend || st.pending.emailVerify;
      refs.em.sendBtn.disabled = st.pending.emailSend || st.pending.emailVerify;
      refs.em.sendBtn.textContent = st.pending.emailSend ? tr("workspace.saving") : tr("workspace.sendVerification");
      refs.em.verifyBlock.classList.toggle("ws-hidden", !st.emailKeySent);
      refs.em.keyKey.disabled = st.pending.emailVerify;
      refs.em.verifyBtn.disabled = st.pending.emailVerify;
      refs.em.verifyBtn.textContent = st.pending.emailVerify ? tr("workspace.saving") : tr("workspace.confirmEmail");
      resultEl(refs.em.verifyResult, "verify");
      // Sessions
      refs.sess.othersBtn.disabled = st.pending.revokeOthers || st.pending.revokeAll;
      refs.sess.othersBtn.textContent = st.pending.revokeOthers ? tr("workspace.saving") : tr("workspace.signOutOtherSessions");
      refs.sess.allBtn.disabled = st.pending.revokeOthers || st.pending.revokeAll;
      refs.sess.confirmBlock.classList.toggle("ws-hidden", !st.confirmSignOutAll);
      refs.sess.confirmGo.disabled = st.pending.revokeAll;
      refs.sess.confirmGo.textContent = st.pending.revokeAll ? tr("workspace.saving") : tr("workspace.signOutEverywhereGo");
      resultEl(refs.sess.result, "sessions");
      // Browser preferences (read the single owning modules)
      const look = app.appearance?.state?.() ?? { theme: "system", font: "default", size: "100" };
      if (refs.br.lang) refs.br.lang.value = app.locale();
      refs.br.theme.value = look.theme;
      refs.br.font.value = look.font;
      refs.br.size.value = look.size;
      refs.br.voiceBtn.setAttribute("aria-pressed", app.voice?.enabled?.() ? "true" : "false");
      refs.br.voiceBtn.textContent = app.voice?.enabled?.() ? tr("workspace.voiceEnabled") : tr("workspace.voiceDisabled");
      refs.br.voiceLang.value = app.voice?.language?.() ?? refs.br.voiceLang.value;
      refs.br.voiceLang.disabled = !app.voice?.enabled?.();
      resultEl(refs.br.status, "browser");
      // Current team
      if (refs.team.retention && team) {
        const editable = teamEditable(team);
        const saved = team.questionsOn === true;
        if (editable) {
          refs.team.retentionCheck.checked = st.retentionDraft === null ? saved : st.retentionDraft;
          refs.team.retentionCheck.disabled = st.pending.retention;
          refs.team.retentionSave.disabled = st.pending.retention || st.retentionDraft === null;
          refs.team.retentionSave.textContent = st.pending.retention ? tr("workspace.saving") : tr("workspace.retentionSave");
        }
        // The state line always reports the SAVED team state — a failed save or an
        // unsaved draft is represented by the checkbox only, never as a claimed change.
        refs.team.retentionState.textContent = saved ? tr("workspace.retentionStateOn") : tr("workspace.retentionStateOff");
        resultEl(refs.team.retentionResult, "retention");
      }
    }

    function paintSessions() {
      if (!refs) return;
      const list = refs.sess.list;
      list.textContent = "";
      if (st.sessionsFailed) {
        list.append(el("div", { class: "ws-note", text: tr("workspace.couldNotLoadSessions") }));
        return;
      }
      if (st.sessions === null) {
        list.append(el("div", { class: "ws-note", text: "…" }));
        return;
      }
      if (st.sessions.length === 0) {
        list.append(el("div", { class: "ws-note", text: tr("workspace.noSessions") }));
        return;
      }
      for (const x of st.sessions) {
        list.append(
          el(
            "div",
            { class: `ws-sess${x.current ? " ws-sess-current" : ""}`, role: "listitem" },
            el("span", { class: "ws-sess-badge", text: x.current ? tr("workspace.thisSessionLabel") : tr("workspace.otherSessionLabel") }),
            el("span", { class: "ws-sess-meta", text: tr("workspace.lastActive", { time: formatDateTime(app.locale(), x.lastActive, { dateStyle: "short", timeStyle: "short", timeZone: "UTC" }) }) }),
          ),
        );
      }
    }

    async function loadSessions() {
      try {
        const body = await app.api("/auth/sessions");
        if (!wrap.isConnected) return;
        st.sessions = body.sessions ?? [];
        st.sessionsFailed = false;
      } catch (e) {
        if (app.handleAuthError(e)) return;
        if (!wrap.isConnected) return;
        st.sessions = null;
        st.sessionsFailed = true;
      }
      paintSessions();
    }

    // ── change handlers (one request per settle) ─────────────────────────────
    async function submitPassword() {
      if (st.pending.password) return;
      const pw = refs.pw;
      const user = me();
      const needCur = user?.hasPassword !== false;
      const cur = pw.cur?.value ?? "";
      const a = pw.newIn.value;
      const b = pw.new2.value;
      pw.curErr.textContent = "";
      pw.newErr.textContent = "";
      pw.new2Err.textContent = "";
      pw.cur?.removeAttribute("aria-invalid");
      pw.newIn.removeAttribute("aria-invalid");
      pw.new2.removeAttribute("aria-invalid");
      st.results.password = null;
      if (needCur && !cur) {
        pw.curErr.textContent = tr("workspace.errCurrentRequired");
        pw.cur?.setAttribute("aria-invalid", "true");
        pw.cur?.focus();
        paintDynamic();
        return;
      }
      if (a.length < 8) {
        pw.newErr.textContent = tr("workspace.errPasswordMin");
        pw.newIn.setAttribute("aria-invalid", "true");
        pw.newIn.focus();
        paintDynamic();
        return;
      }
      if (a !== b) {
        pw.new2Err.textContent = tr("workspace.errPasswordMismatch");
        pw.new2.setAttribute("aria-invalid", "true");
        pw.new2.focus();
        paintDynamic();
        return;
      }
      st.pending.password = true;
      let focusAfter = null;
      paintDynamic();
      try {
        const body = await app.api("/auth/me", { method: "PATCH", body: { ...(needCur ? { currentPassword: cur } : {}), password: a } });
        if (body?.user) app.state.me = { ...user, ...body.user, mustChangePassword: false, hasPassword: true, passwordSetRequired: false };
        // Clear credential inputs after a successful change (success and reopen).
        if (pw.cur) pw.cur.value = "";
        pw.newIn.value = "";
        pw.new2.value = "";
        st.results.password = { kind: "ok", text: tr("workspace.passwordChangedSession") };
        await loadSessions(); // the service signed out the other sessions — refresh state
      } catch (e) {
        if (app.handleAuthError(e)) return;
        if (e?.status === 403) {
          pw.curErr.textContent = tr("workspace.errCurrentIncorrect");
          pw.cur?.setAttribute("aria-invalid", "true");
          focusAfter = pw.cur; // inputs are disabled while pending — focus once re-enabled
        } else {
          st.results.password = { kind: "err", text: `⚠ ${tr("workspace.changeFailed", { status: e?.status ?? "?" })}` };
        }
      } finally {
        st.pending.password = false;
        if (wrap.isConnected) {
          paintDynamic();
          if (focusAfter && st.activeScope === "account") focusAfter.focus();
          else keepFocusInside(refs.pw.saveBtn, "account");
        }
      }
    }

    async function sendEmailKey() {
      if (st.pending.emailSend || st.pending.emailVerify) return;
      const em = refs.em;
      em.emailErr.textContent = "";
      em.email.removeAttribute("aria-invalid");
      em.keyErr.textContent = "";
      st.results.verify = null;
      const email = em.email.value.trim();
      if (!email) {
        em.emailErr.textContent = tr("workspace.emailErrRequired");
        em.email.setAttribute("aria-invalid", "true");
        em.email.focus();
        paintDynamic();
        return;
      }
      st.pending.emailSend = true;
      let focusAfter = null;
      paintDynamic();
      try {
        await app.api("/auth/email/change", { method: "POST", body: { email } });
        st.emailKeySent = true;
        st.results.verify = { kind: "ok", text: tr("workspace.emailKeySent") };
        await refreshMe(); // service-backed pending state (Profile → Email)
      } catch (e) {
        if (app.handleAuthError(e)) return;
        const msg = String(e?.message ?? "");
        em.emailErr.textContent = /exists/.test(msg)
          ? tr("workspace.emailErrTaken")
          : /already the email/.test(msg)
            ? tr("workspace.emailErrUnchanged")
            : e?.status === 400
              ? tr("workspace.emailErrInvalid")
              : `${tr("workspace.emailSendFailed")} (${e?.status ?? "?"})`;
        em.email.setAttribute("aria-invalid", "true");
        focusAfter = em.email; // disabled while pending — focus once re-enabled
      } finally {
        st.pending.emailSend = false;
        if (wrap.isConnected) {
          paintDynamic();
          if (st.activeScope === "account" && st.emailKeySent) refs.em.keyKey?.focus(); // route focus to the next required field
          else if (st.activeScope === "account" && focusAfter) focusAfter.focus();
          else keepFocusInside(refs.em.sendBtn, "account");
        }
      }
    }

    async function verifyEmailKey() {
      if (st.pending.emailVerify) return;
      const em = refs.em;
      em.keyErr.textContent = "";
      em.keyKey.removeAttribute("aria-invalid");
      const token = em.keyKey.value.trim();
      if (!token) {
        em.keyErr.textContent = tr("workspace.verifyKeyRequired");
        em.keyKey.setAttribute("aria-invalid", "true");
        em.keyKey.focus();
        paintDynamic();
        return;
      }
      st.pending.emailVerify = true;
      let confirmed = false;
      let focusAfter = null;
      paintDynamic();
      try {
        await app.api("/auth/email/verify", { method: "POST", body: { token } });
        // Success: clear the one-time key and the email input; collapse the key block.
        em.keyKey.value = "";
        em.email.value = "";
        st.emailKeySent = false;
        confirmed = true;
        st.results.verify = { kind: "ok", text: tr("workspace.emailConfirmed") };
        await refreshMe(); // refresh the displayed email state FROM THE SERVICE
      } catch (e) {
        if (app.handleAuthError(e)) return;
        em.keyErr.textContent = e?.status === 409 ? tr("workspace.emailVerifyTaken") : tr("workspace.emailVerifyFailed");
        em.keyKey.setAttribute("aria-invalid", "true");
        focusAfter = em.keyKey; // disabled while pending — focus once re-enabled
      } finally {
        st.pending.emailVerify = false;
        if (wrap.isConnected) {
          paintDynamic();
          // The focused Confirm button lived inside the collapsed key block: keep keyboard
          // focus INSIDE the dialog (Escape/Tab trap depend on it) on the email field —
          // but only while the user still views the Account scope.
          if (st.activeScope === "account" && confirmed) refs.em.email?.focus();
          else if (st.activeScope === "account" && focusAfter) focusAfter.focus();
          else keepFocusInside(null);
        }
      }
    }

    async function revokeOthers() {
      if (st.pending.revokeOthers || st.pending.revokeAll) return;
      st.pending.revokeOthers = true;
      st.results.sessions = null;
      paintDynamic();
      try {
        const body = await app.api("/auth/sessions/revoke-others", { method: "POST" });
        st.results.sessions = { kind: "ok", text: tr("workspace.revokedOthers", { count: body?.revoked ?? 0 }) };
        await loadSessions();
      } catch (e) {
        if (app.handleAuthError(e)) return;
        st.results.sessions = { kind: "err", text: `⚠ ${tr("workspace.revokeFailed")}` };
      } finally {
        st.pending.revokeOthers = false;
        if (wrap.isConnected) {
          paintDynamic();
          keepFocusInside(refs.sess.othersBtn, "account");
        }
      }
    }

    function openSignOutAllConfirm() {
      st.confirmSignOutAll = true;
      paintDynamic();
      refs.sess.confirmGo?.focus();
    }
    function cancelSignOutAll() {
      st.confirmSignOutAll = false;
      paintDynamic();
      refs.sess.allBtn?.focus();
    }
    async function revokeAll() {
      if (st.pending.revokeAll) return;
      st.pending.revokeAll = true;
      st.results.sessions = null;
      paintDynamic();
      try {
        await app.api("/auth/sessions/revoke-all", { method: "POST" });
        st.pending.revokeAll = false;
        clearSensitive();
        wrap.remove();
        app.doc.location.assign("/login");
      } catch (e) {
        if (app.handleAuthError(e)) return;
        st.pending.revokeAll = false;
        st.results.sessions = { kind: "err", text: `⚠ ${tr("workspace.revokeAllFailed")}` };
        if (wrap.isConnected) {
          paintDynamic();
          keepFocusInside(refs.sess.confirmGo, "account");
        }
      }
    }

    async function saveRetention() {
      const team = currentTeam();
      if (!team || st.pending.retention || st.retentionDraft === null) return;
      const tenantId = team.tenantId; // a request is pinned to the team it was made for
      const want = st.retentionDraft;
      st.pending.retention = true;
      st.results.retention = null;
      paintDynamic();
      try {
        const body = await app.api(`/tenants/${encodeURIComponent(tenantId)}/questions/retention`, { method: "POST", body: { enabled: want } });
        // A request for one team must never update another team's visible settings: the
        // settled state lands on the requested team only, and the draft is cleared plus
        // the feedback shown only while that team is still the one selected.
        const settled = (app.state.teams ?? []).find((t) => t.tenantId === tenantId) ?? team;
        settled.questionsOn = body?.questionsOn === true;
        if (currentTeam()?.tenantId === tenantId) {
          st.retentionDraft = null;
          st.results.retention = { kind: "ok", text: tr("workspace.retentionSaved") };
        }
        app.hooks.teamsRefreshed?.(settled); // composer audience hint reflects the saved state
      } catch (e) {
        if (app.handleAuthError(e)) return;
        st.results.retention = {
          kind: "err",
          text: `⚠ ${e?.code === "retention_not_attested" ? tr("workspace.retentionNotAttested") : tr("workspace.retentionSaveFailed")}`,
        };
      } finally {
        st.pending.retention = false;
        if (wrap.isConnected) {
          paintDynamic();
          keepFocusInside(refs.team.retentionCheck ?? refs.team.retentionSave, "team");
        }
      }
    }

    function browserPrefSaved() {
      st.results.browser = { kind: "ok", text: tr("workspace.browserPrefSaved") };
      paintDynamic();
    }

    // ── content builder (rebuildable for a live locale switch) ───────────────
    function build() {
      const user = me();
      const team = currentTeam();
      const needCur = user?.hasPassword !== false;
      // Direct scope navigation: the labeled tablist sits directly beneath the settings
      // title (outside the scrolling body, so the tabs, header and Close stay visible
      // while the panel scrolls). One panel is displayed at a time; all three are built
      // locally so arrow navigation responds immediately.
      const tabs = el("div", { class: "ws-set-tabs", role: "tablist", "aria-label": tr("workspace.settingsScopes") });
      tabs.addEventListener("keydown", onTablistKeydown);
      const mkTab = (scope) => {
        const active = st.activeScope === scope;
        const tab = el("button", {
          id: tabId(scope),
          class: "ws-set-tab",
          type: "button",
          role: "tab",
          "aria-selected": active ? "true" : "false",
          "aria-controls": panelId(scope),
          "data-scope": scope,
          tabindex: active ? "0" : "-1",
          text: tr(SCOPE_LABEL_KEYS[scope]),
        });
        tab.addEventListener("click", () => activateScope(scope, { focusTab: true }));
        return tab;
      };
      tabs.append(mkTab("account"), mkTab("browser"), mkTab("team"));
      const body = el("div", { class: "ws-set-body" });
      const foot = el("div", { class: "ws-set-foot" });

      // ── ACCOUNT ────────────────────────────────────────────────────────────
      const profile = el("section", {
        id: panelId("account"),
        class: "ws-set-section ws-set-panel",
        role: "tabpanel",
        "aria-labelledby": tabId("account"),
      });
      profile.append(
        el("h4", { id: "ws-set-h-account", text: tr("workspace.scopeAccount") }),
        el("p", { class: "ws-set-scope", text: tr("workspace.scopeAccountHint") }),
        el("h5", { text: tr("workspace.profileHeading") }),
      );
      const facts = el("dl", { class: "ws-facts" });
      const nameVal = el("dd");
      const idVal = el("dd");
      const emailVal = el("dd");
      facts.append(
        el("div", { class: "ws-fact" }, el("dt", { text: tr("workspace.fieldDisplayName") }), nameVal),
        el("div", { class: "ws-fact" }, el("dt", { text: tr("workspace.fieldSignInId") }), idVal),
        el("div", { class: "ws-fact" }, el("dt", { text: tr("workspace.fieldEmail") }), emailVal),
      );
      profile.append(facts);

      // Sign-in and security
      profile.append(el("h5", { text: tr("workspace.securityHeading") }), el("h6", { text: tr(needCur ? "workspace.changePasswordHeading" : "workspace.setPasswordHeading") }));
      const pwForm = el("form", { novalidate: "true" });
      const pw = {};
      if (needCur) {
        pw.cur = el("input", { id: "ws-ac-cur", type: "password", autocomplete: "current-password", "aria-describedby": "ws-ac-cur-err" });
        pw.curErr = el("div", { id: "ws-ac-cur-err", class: "ws-field-err", role: "alert" });
        pwForm.append(el("div", { class: "ws-set-field" }, el("label", { for: "ws-ac-cur", text: tr("workspace.currentPassword") }), pw.cur, pw.curErr));
      }
      pw.newIn = el("input", { id: "ws-ac-new", type: "password", autocomplete: "new-password", "aria-describedby": "ws-ac-new-help ws-ac-new-err" });
      pw.newErr = el("div", { id: "ws-ac-new-err", class: "ws-field-err", role: "alert" });
      pw.new2 = el("input", { id: "ws-ac-new2", type: "password", autocomplete: "new-password", "aria-describedby": "ws-ac-new2-err" });
      pw.new2Err = el("div", { id: "ws-ac-new2-err", class: "ws-field-err", role: "alert" });
      pwForm.append(
        el(
          "div",
          { class: "ws-set-field" },
          el("label", { for: "ws-ac-new", text: tr("workspace.newPassword") }),
          pw.newIn,
          el("div", { id: "ws-ac-new-help", class: "ws-field-help", text: tr("workspace.newPasswordHelp") }),
          pw.newErr,
        ),
        el("div", { class: "ws-set-field" }, el("label", { for: "ws-ac-new2", text: tr("workspace.confirmPassword") }), pw.new2, pw.new2Err),
      );
      pw.saveBtn = el("button", { id: "ws-ac-save", class: "ws-btn", type: "submit" });
      pw.result = el("div", { id: "ws-ac-err", class: "ws-set-result", role: "status" });
      pwForm.append(
        el("div", { class: "ws-set-actions" }, pw.saveBtn),
        el("p", { class: "ws-set-copy", text: tr("workspace.passwordEffect") }),
        pw.result,
      );
      pwForm.addEventListener("submit", (e) => {
        e.preventDefault();
        void submitPassword();
      });
      profile.append(pwForm);

      // Change email
      profile.append(el("h6", { text: tr("workspace.changeEmailHeading") }));
      const emForm = el("form", { novalidate: "true" });
      const em = {};
      em.email = el("input", { id: "ws-ac-email", type: "email", autocomplete: "email", "aria-describedby": "ws-ac-email-help ws-ac-email-err" });
      em.emailErr = el("div", { id: "ws-ac-email-err", class: "ws-field-err", role: "alert" });
      em.sendBtn = el("button", { id: "ws-ac-email-send", class: "ws-btn", type: "submit" });
      em.keyKey = el("input", { id: "ws-ac-verify-key", type: "text", autocomplete: "off", "aria-describedby": "ws-ac-verify-key-err" });
      em.keyErr = el("div", { id: "ws-ac-verify-key-err", class: "ws-field-err", role: "alert" });
      em.verifyBtn = el("button", { id: "ws-ac-email-verify", class: "ws-btn", type: "button" });
      em.verifyBlock = el(
        "div",
        { id: "ws-ac-verify-row", class: "ws-set-field ws-hidden" },
        el("label", { for: "ws-ac-verify-key", text: tr("workspace.verificationKeyLabel") }),
        em.keyKey,
        em.keyErr,
        el("div", { class: "ws-set-actions" }, em.verifyBtn),
      );
      em.verifyResult = el("div", { id: "ws-ac-verify-result", class: "ws-set-result", role: "status" });
      emForm.append(
        el(
          "div",
          { class: "ws-set-field" },
          el("label", { for: "ws-ac-email", text: tr("workspace.newEmailLabel") }),
          em.email,
          el("div", { id: "ws-ac-email-help", class: "ws-field-help", text: tr("workspace.emailPendingHelp") }),
          em.emailErr,
        ),
        el("div", { class: "ws-set-actions" }, em.sendBtn),
        em.verifyBlock,
        em.verifyResult,
      );
      emForm.addEventListener("submit", (e) => {
        e.preventDefault();
        void sendEmailKey();
      });
      em.verifyBtn.addEventListener("click", () => void verifyEmailKey());
      profile.append(emForm);

      // Sessions
      profile.append(el("h5", { text: tr("workspace.sessionsHeading") }), el("p", { class: "ws-set-copy", text: tr("workspace.sessionsIntro") }));
      const sess = {};
      sess.list = el("div", { id: "ws-ac-sessions", class: "ws-sessions", role: "list", "aria-live": "polite" });
      sess.othersBtn = el("button", { id: "ws-ac-revoke-others", class: "ws-btn", type: "button" });
      sess.allBtn = el("button", { id: "ws-ac-revoke-all", class: "ws-btn danger", type: "button", text: tr("workspace.signOutEverywhere") });
      sess.confirmBlock = el(
        "div",
        { id: "ws-ac-sess-confirm", class: "ws-set-confirm ws-hidden" },
        el("p", { class: "ws-set-copy", text: tr("workspace.signOutEverywhereConfirm") }),
        el(
          "div",
          { class: "ws-set-actions" },
          (sess.confirmGo = el("button", { id: "ws-ac-revoke-all-go", class: "ws-btn danger", type: "button" })),
          (sess.confirmCancel = el("button", { id: "ws-ac-sess-cancel", class: "ws-btn", type: "button", text: tr("common.cancel") })),
        ),
      );
      sess.result = el("div", { id: "ws-ac-sess-err", class: "ws-set-result", role: "status" });
      sess.othersBtn.addEventListener("click", () => void revokeOthers());
      sess.allBtn.addEventListener("click", () => openSignOutAllConfirm());
      sess.confirmGo.addEventListener("click", () => void revokeAll());
      sess.confirmCancel.addEventListener("click", () => cancelSignOutAll());
      profile.append(
        sess.list,
        el("p", { class: "ws-set-copy", text: tr("workspace.signOutOthersEffect") }),
        el("div", { class: "ws-set-actions" }, sess.othersBtn, sess.allBtn),
        sess.confirmBlock,
        sess.result,
      );

      // ── THIS BROWSER ────────────────────────────────────────────────────────
      const browser = el("section", {
        id: panelId("browser"),
        class: "ws-set-section ws-set-panel",
        role: "tabpanel",
        "aria-labelledby": tabId("browser"),
      });
      browser.append(
        el("h4", { id: "ws-set-h-browser", text: tr("workspace.scopeBrowser") }),
        el("p", { class: "ws-set-scope", text: tr("workspace.scopeBrowserHint") }),
        el("h5", { text: tr("workspace.preferencesHeading") }),
      );
      const br = {};
      br.lang = el("select", { id: "ws-set-lang", "aria-describedby": "ws-set-browser-status" });
      fillLanguageSelect(br.lang, app.locale(), app.doc);
      br.lang.addEventListener("change", () => {
        app.setLocale(br.lang.value); // rebuilds this dialog in place (onRerender)
        st.results.browser = { kind: "ok", text: tr("workspace.browserPrefSaved") };
        paintDynamic();
      });
      br.theme = el("select", { id: "ws-set-theme" });
      for (const name of ["system", "light", "dark"]) {
        br.theme.append(el("option", { value: name, text: tr(`appearance.theme${name[0].toUpperCase()}${name.slice(1)}`) }));
      }
      br.theme.addEventListener("change", () => {
        app.appearance?.setTheme(br.theme.value);
        browserPrefSaved();
      });
      br.font = el("select", { id: "ws-set-font" });
      for (const name of Object.keys(FONT_STACKS)) br.font.append(el("option", { value: name, text: tr(`appearance.${name}`) }));
      br.font.addEventListener("change", () => {
        app.appearance?.setFont(br.font.value);
        browserPrefSaved();
      });
      br.size = el("select", { id: "ws-set-size" });
      for (const size of TEXT_SIZES) br.size.append(el("option", { value: size, text: `${size}%` }));
      br.size.addEventListener("change", () => {
        app.appearance?.setSize(br.size.value);
        browserPrefSaved();
      });
      br.voiceBtn = el("button", { id: "ws-ac-voice-toggle", class: "ws-btn", type: "button", "aria-pressed": "false", "aria-describedby": "ws-ac-voice-help" });
      br.voiceBtn.addEventListener("click", () => {
        app.voice?.setEnabled(!app.voice.enabled());
        browserPrefSaved();
      });
      br.voiceLang = el("select", { id: "ws-ac-voice-lang", "aria-describedby": "ws-ac-voice-help" });
      for (const lang of VOICE_LANGUAGES) br.voiceLang.append(el("option", { value: lang, text: lang }));
      br.voiceLang.addEventListener("change", () => {
        app.voice?.setLanguage(br.voiceLang.value);
        browserPrefSaved();
      });
      br.status = el("div", { id: "ws-set-browser-status", class: "ws-set-result", role: "status" });
      browser.append(
        el("div", { class: "ws-set-field" }, el("label", { for: "ws-set-lang", text: tr("workspace.interfaceLanguage") }), br.lang),
        el("div", { class: "ws-set-field" }, el("label", { for: "ws-set-theme", text: tr("appearance.theme") }), br.theme),
        el("div", { class: "ws-set-field" }, el("label", { for: "ws-set-font", text: tr("appearance.font") }), br.font),
        el("div", { class: "ws-set-field" }, el("label", { for: "ws-set-size", text: tr("appearance.size") }), br.size),
        el("div", { class: "ws-set-field" }, el("label", { for: "ws-ac-voice-toggle", text: tr("workspace.voiceConversation") }), br.voiceBtn, el("div", { id: "ws-ac-voice-help", class: "ws-field-help", text: tr("workspace.voiceHelp") })),
        el("div", { class: "ws-set-field" }, el("label", { for: "ws-ac-voice-lang", text: tr("workspace.voiceLang") }), br.voiceLang),
        app.voice?.supported === false ? el("p", { class: "ws-note", text: tr("workspace.voiceUnsupported") }) : null,
        br.status,
      );

      // ── CURRENT TEAM ────────────────────────────────────────────────────────
      const teamSec = el("section", {
        id: panelId("team"),
        class: "ws-set-section ws-set-panel",
        role: "tabpanel",
        "aria-labelledby": tabId("team"),
      });
      teamSec.append(
        el("h4", { id: "ws-set-h-team", text: tr("workspace.scopeTeam") }),
        el("p", { class: "ws-set-scope", text: tr("workspace.scopeTeamHint") }),
      );
      const tm = {};
      if (!team) {
        teamSec.append(el("p", { class: "ws-note", text: tr("workspace.teamNoneSelected") }));
      } else {
        teamSec.append(el("h5", { text: tr("workspace.teamSettingsHeading") }));
        const teamFacts = el("dl", { class: "ws-facts" });
        const kindText = team.teamKind === "shared"
          ? tr("workspace.teamKindShared", { group: st.groups.find((g) => g.groupId === team.ownerGroup)?.name ?? (team.ownerGroup ?? "") })
          : tr("workspace.teamKindPersonal");
        teamFacts.append(
          el("div", { class: "ws-fact" }, el("dt", { text: tr("workspace.teamNameLabel") }), el("dd", { text: team.name ?? team.tenantId })),
          el("div", { class: "ws-fact" }, el("dt", { text: tr("workspace.teamTypeLabel") }), el("dd", { text: kindText })),
        );
        teamSec.append(teamFacts);
        if (team.teamKind === "shared") teamSec.append(el("p", { class: "ws-set-copy", text: tr("workspace.teamSharedScope") }));

        tm.retentionState = el("p", { class: "ws-set-copy ws-retention-state", "aria-live": "polite" });
        tm.retentionResult = el("div", { id: "ws-set-retention-status", class: "ws-set-result", role: "status" });
        tm.retention = el("div", { class: "ws-set-subsection" });
        tm.retention.append(tm.retentionState);
        if (teamEditable(team)) {
          tm.retentionCheck = el("input", { id: "ws-set-retention", type: "checkbox", "aria-describedby": "ws-set-retention-help" });
          tm.retentionCheck.addEventListener("change", () => {
            tm.retentionCheck && (st.retentionDraft = tm.retentionCheck.checked);
            st.results.retention = null;
            paintDynamic();
          });
          tm.retentionSave = el("button", { id: "ws-set-retention-save", class: "ws-btn", type: "button" });
          tm.retentionSave.addEventListener("click", () => void saveRetention());
          tm.retention.append(
            el("div", { class: "ws-set-field" }, el("label", { for: "ws-set-retention", class: "ws-check" }, tm.retentionCheck, el("span", { text: tr("workspace.retentionLabel") }))),
            el("div", { id: "ws-set-retention-help", class: "ws-field-help", text: tr("workspace.retentionHelp") }),
          );
          if (team.teamKind === "shared") tm.retention.append(el("p", { class: "ws-set-copy", text: tr("workspace.retentionSharedApprover") }));
          tm.retention.append(el("div", { class: "ws-set-actions" }, tm.retentionSave), tm.retentionResult);
        } else {
          tm.retention.append(el("p", { class: "ws-set-copy", text: tr("workspace.retentionReadOnly") }), tm.retentionResult);
        }
        teamSec.append(tm.retention);
      }

      body.append(profile, browser, teamSec);
      const closeBtn = el("button", { id: "ws-ac-close", class: "ws-btn", type: "button", text: tr("common.close") });
      closeBtn.addEventListener("click", () => close());
      foot.append(closeBtn);

      refs = {
        tabs: Object.fromEntries(SCOPES.map((s) => [s, tabs.querySelector(`#${tabId(s)}`)])),
        panels: Object.fromEntries(SCOPES.map((s) => [s, body.querySelector(`#${panelId(s)}`)])),
        bodyEl: body,
        facts: { nameVal, idVal, emailVal },
        pw,
        em,
        sess,
        br,
        team: tm,
        closeBtn,
      };
      return { tabs, body, foot };
    }

    function rebuild(preserveFocus) {
      const activeId = preserveFocus ? (app.doc.activeElement?.id ?? "") : "";
      const values = {};
      for (const id of SENSITIVE_IDS) {
        const n = dialog.querySelector(`#${id}`);
        if (n) values[id] = n.value;
      }
      dialog.querySelectorAll(".ws-set-tabs, .ws-set-body, .ws-set-foot").forEach((n) => n.remove());
      const built = build();
      dialog.append(built.tabs, built.body, built.foot);
      activateScope(st.activeScope); // re-apply the tab strip + panel visibility after rebuild
      for (const [id, v] of Object.entries(values)) {
        const n = dialog.querySelector(`#${id}`);
        if (n) n.value = v;
      }
      paintDynamic();
      paintSessions();
      if (activeId) dialog.querySelector(`#${activeId}`)?.focus();
    }

    // Initial build + fresh account state from the service.
    const built = build();
    dialog.append(built.tabs, built.body, built.foot);
    activateScope(st.activeScope);
    paintDynamic();
    paintSessions();
    void loadSessions();
    void refreshMe().then(() => { if (wrap.isConnected) paintDynamic(); });
    void app.api("/auth/me/groups").then((b) => { st.groups = b.groups ?? []; }).catch(() => {});

    // Live locale switch (or any shell rerender) while the dialog is open rebuilds the
    // localized copy in place, keeping typed values and keyboard focus.
    const offRerender = app.onRerender(() => {
      if (!wrap.isConnected) {
        offRerender();
        return;
      }
      rebuild(true);
    });

    const observer = new MutationObserver(() => {
      if (!wrap.isConnected) {
        observer.disconnect();
        offRerender();
        clearSensitive();
        if (opener?.isConnected) opener.focus();
      }
    });
    observer.observe(app.doc.body, { childList: true });
    wrap.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      // Sequential stops only: visible + enabled + sequentially focusable across the ENTIRE
      // union. Inactive roving tabs carry tabindex="-1" and are excluded per selector
      // branch (button/input/select/a must not pick them up independently of the tabindex
      // branch) AND by the programmatic tabIndex >= 0 guard; the focusable read-only
      // Current team panel (tabindex="0") is included as a single stop when its scope is
      // active. With a scope active, the first stop is therefore the SELECTED tab —
      // forward wrap returns to the tab the user is on, and reverse wrap from any selected
      // tab reaches the Close button instead of escaping the dialog.
      const nodes = [
        ...dialog.querySelectorAll(
          "button:not([disabled]):not([tabindex='-1']), input:not([disabled]):not([tabindex='-1']), select:not([disabled]):not([tabindex='-1']), a[href]:not([tabindex='-1']), [tabindex]:not([tabindex='-1'])",
        ),
      ].filter((node) => node.getClientRects().length && node.tabIndex >= 0);
      if (!nodes.length) {
        event.preventDefault();
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && (app.doc.activeElement === first || app.doc.activeElement === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && app.doc.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    // Focus the Account tab on open (direct scope navigation: settings open on Account
    // with profile facts at the top; Tab then walks the tab strip / active panel).
    refs.tabs[st.activeScope].focus();
  }

  app.onRerender(paint);
  paint();
}
