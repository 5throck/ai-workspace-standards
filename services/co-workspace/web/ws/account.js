// Account slice: auth card + self-service password change, voice conversation
// preference (mirrors the composer orb), email change (verification-key flow) and
// session revocation.

import { el, esc } from "./dom.js";
import { VOICE_LANGUAGES } from "../app-helpers.js";
import { formatDateTime } from "../i18n.js";

export function mountAccount(app, container) {
  const tr = app.tr;
  const me = () => app.state.me;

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
    const edit = el("button", { class: "ws-btn icon", type: "button", text: "✎", "aria-label": tr("workspace.accountSettings"), title: tr("workspace.accountSettings"), onclick: () => renderAccountModal() });
    const out = el("button", { class: "ws-btn icon", type: "button", text: "⎋", "aria-label": tr("common.signOut"), title: tr("common.signOut") });
    out.addEventListener("click", () => {
      if (!confirm(tr("workspace.signOutConfirm"))) return;
      void app.signOut();
    });
    row.append(edit, out);
    container.append(row);
  }

  function renderAccountModal() {
    const user = me();
    const setPassword = user?.hasPassword === false;
    const opener = app.doc.activeElement;
    const wrap = app.showModal({
      title: tr("workspace.accountTitle", { id: user?.loginId ?? "" }),
      bodyHtml: `<h3 style="font-size:.85rem;margin:12px 0 6px;">${esc(setPassword ? tr("workspace.setPassword") : tr("workspace.changePassword"))}</h3>
${setPassword ? "" : `<div class="field"><input id="ws-ac-cur" type="password" placeholder="${esc(tr("workspace.currentPassword"))}" autocomplete="off"></div>`}
<div class="field"><input id="ws-ac-new" type="password" placeholder="${esc(tr("workspace.newPassword"))}" autocomplete="new-password"></div>
<div class="field"><input id="ws-ac-new2" type="password" placeholder="${esc(tr("workspace.repeatPassword"))}" autocomplete="new-password"></div>
<div class="row" style="justify-content:flex-start;"><button id="ws-ac-save" class="ws-btn" type="button">${esc(setPassword ? tr("workspace.setPassword") : tr("workspace.changePassword"))}</button></div>
<div class="ws-err" id="ws-ac-err" role="alert"></div>
<h3 style="font-size:.85rem;margin:14px 0 6px;">${esc(tr("workspace.voiceConversation"))}</h3>
<div class="row" style="justify-content:flex-start;gap:8px;">
  <button id="ws-ac-voice-toggle" class="ws-btn" type="button">${esc(tr("workspace.voiceConversation"))}</button>
  <select id="ws-ac-voice-lang" class="langSel" aria-label="${esc(tr("workspace.voiceLang"))}" title="${esc(tr("workspace.voiceLang"))}"></select>
</div>
<h3 style="font-size:.85rem;margin:14px 0 6px;">${esc(tr("workspace.changeEmail"))}</h3>
<div class="field"><input id="ws-ac-email" type="email" placeholder="${esc(tr("workspace.newEmailPlaceholder"))}" autocomplete="email"></div>
<div class="row" style="justify-content:flex-start;"><button id="ws-ac-email-send" class="ws-btn" type="button">${esc(tr("workspace.sendVerification"))}</button></div>
<div class="field ws-hidden" id="ws-ac-verify-row"><input id="ws-ac-verify-key" placeholder="${esc(tr("workspace.verifyKeyPlaceholder"))}" autocomplete="off"></div>
<div class="row ws-hidden" style="justify-content:flex-start;" id="ws-ac-verify-rowbtn"><button id="ws-ac-email-verify" class="ws-btn" type="button">${esc(tr("workspace.confirmEmail"))}</button></div>
<div class="ws-err" id="ws-ac-email-err" role="alert"></div>
<h3 style="font-size:.85rem;margin:14px 0 6px;">${esc(tr("workspace.sessionsHeading"))}</h3>
<div id="ws-ac-sessions" class="ws-note">…</div>
<div class="row" style="justify-content:flex-start;gap:8px;">
  <button id="ws-ac-revoke-others" class="ws-btn" type="button">${esc(tr("workspace.signOutOtherSessions"))}</button>
  <button id="ws-ac-revoke-all" class="ws-btn danger" type="button">${esc(tr("workspace.signOutEverywhere"))}</button>
</div>
<div class="ws-err" id="ws-ac-sess-err" role="alert"></div>
<div class="row"><span class="grow"></span><button id="ws-ac-close" class="ws-btn" type="button">${esc(tr("common.close"))}</button></div>`,
    });
    wrap.classList.add("ws-account-modal");
    const dialog = wrap.querySelector(".ws-modal");
    dialog.querySelectorAll("input[placeholder]").forEach((input) => input.setAttribute("aria-label", input.getAttribute("placeholder")));
    const observer = new MutationObserver(() => {
      if (!wrap.isConnected) { observer.disconnect(); if (opener?.isConnected) opener.focus(); }
    });
    observer.observe(app.doc.body, { childList: true });
    wrap.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); wrap.remove(); return; }
      if (event.key !== "Tab") return;
      const nodes = [...dialog.querySelectorAll("button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]")].filter((node) => node.getClientRects().length);
      if (!nodes.length) { event.preventDefault(); return; }
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (event.shiftKey && app.doc.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && app.doc.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    dialog.querySelector("input, button")?.focus();
    wrap.querySelector("#ws-ac-close").addEventListener("click", () => wrap.remove());
    const listEl = wrap.querySelector("#ws-ac-sessions");
    async function refreshSessions() {
      try {
        const body = await app.api("/auth/sessions");
        listEl.textContent = "";
        for (const x of body.sessions ?? []) {
          listEl.append(el("div", { text: `${x.current ? tr("workspace.thisSession") : tr("workspace.otherSession")} — ${tr("workspace.lastActive", { time: formatDateTime(app.locale(), x.lastActive, { dateStyle: "short", timeStyle: "short", timeZone: "UTC" }) })}` }));
        }
        if ((body.sessions ?? []).length === 0) listEl.textContent = tr("workspace.noSessions");
      } catch {
        listEl.textContent = tr("workspace.couldNotLoadSessions");
      }
    }
    void refreshSessions();
    wrap.querySelector("#ws-ac-save").addEventListener("click", async () => {
      const err = wrap.querySelector("#ws-ac-err");
      err.textContent = "";
      const cur = wrap.querySelector("#ws-ac-cur")?.value ?? "";
      const a = wrap.querySelector("#ws-ac-new").value;
      const b = wrap.querySelector("#ws-ac-new2").value;
      if (user?.hasPassword !== false && !cur) { err.textContent = tr("workspace.currentPasswordRequired"); return; }
      if (a.length < 8) { err.textContent = tr("workspace.newPasswordMin"); return; }
      if (a !== b) { err.textContent = tr("workspace.newPasswordsMismatch"); return; }
      try {
        const body = await app.api("/auth/me", { method: "PATCH", body: { ...(user?.hasPassword !== false ? { currentPassword: cur } : {}), password: a } });
        if (body.user) app.state.me = { ...user, ...body.user, mustChangePassword: false, hasPassword: true, passwordSetRequired: false };
        err.className = "ws-ok";
        err.textContent = tr("workspace.passwordChanged");
      } catch (e2) {
        err.textContent = `⚠ ${e2.message ?? tr("workspace.changeFailed", { status: e2.status ?? "?" })}`;
      }
    });
    // Voice conversation preference — same switch as the composer orb (gw-voice-enabled).
    const voiceToggle = wrap.querySelector("#ws-ac-voice-toggle");
    const voiceLangPick = wrap.querySelector("#ws-ac-voice-lang");
    for (const lang of VOICE_LANGUAGES) voiceLangPick.append(el("option", { value: lang, text: lang }));
    const paintVoice = () => {
      voiceToggle.textContent = app.voice?.enabled() ? tr("workspace.voiceEnabled") : tr("workspace.voiceDisabled");
      voiceLangPick.value = app.voice?.language?.() ?? voiceLangPick.value;
    };
    paintVoice();
    voiceToggle.addEventListener("click", () => {
      app.voice?.setEnabled(!app.voice.enabled());
      paintVoice();
    });
    voiceLangPick.addEventListener("change", () => {
      app.voice?.setLanguage(voiceLangPick.value);
      paintVoice();
    });
    // Email change: request a verification key, then confirm it.
    const emailErr = wrap.querySelector("#ws-ac-email-err");
    wrap.querySelector("#ws-ac-email-send").addEventListener("click", async () => {
      emailErr.className = "ws-err";
      emailErr.textContent = "";
      try {
        const body = await app.api("/auth/email/change", { method: "POST", body: { email: wrap.querySelector("#ws-ac-email").value } });
        wrap.querySelector("#ws-ac-verify-row").classList.remove("ws-hidden");
        wrap.querySelector("#ws-ac-verify-rowbtn").classList.remove("ws-hidden");
        emailErr.className = "ws-ok";
        emailErr.textContent = `✔ ${body.message ?? ""}`;
      } catch (e2) {
        emailErr.textContent = `⚠ ${e2.message ?? tr("common.requestFailed")}`;
      }
    });
    wrap.querySelector("#ws-ac-email-verify").addEventListener("click", async () => {
      emailErr.className = "ws-err";
      emailErr.textContent = "";
      try {
        await app.api("/auth/email/verify", { method: "POST", body: { token: wrap.querySelector("#ws-ac-verify-key").value.trim() } });
        emailErr.className = "ws-ok";
        emailErr.textContent = tr("workspace.emailUpdated");
      } catch (e2) {
        emailErr.textContent = `⚠ ${e2.message ?? tr("workspace.verificationFailed")}`;
      }
    });
    wrap.querySelector("#ws-ac-revoke-others").addEventListener("click", async () => {
      const err = wrap.querySelector("#ws-ac-sess-err");
      try {
        const body = await app.api("/auth/sessions/revoke-others", { method: "POST" });
        err.className = "ws-ok";
        err.textContent = `✔ ${body.message ?? ""}`;
        void refreshSessions();
      } catch (e2) {
        err.className = "ws-err";
        err.textContent = `⚠ ${e2.message ?? tr("workspace.revokeFailed")}`;
      }
    });
    wrap.querySelector("#ws-ac-revoke-all").addEventListener("click", async () => {
      try {
        await app.api("/auth/sessions/revoke-all", { method: "POST" });
        wrap.remove();
        app.doc.location.assign("/login");
      } catch {
        wrap.querySelector("#ws-ac-sess-err").textContent = `⚠ ${tr("workspace.revokeAllFailed")}`;
      }
    });
  }

  app.onRerender(paint);
  paint();
}
