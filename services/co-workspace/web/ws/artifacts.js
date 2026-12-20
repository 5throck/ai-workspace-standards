// Artifacts slice (Stage 2): Files / Preview / History beside chat. All reads are
// tenant-authorized gateway APIs; preview renders plain text (never HTML) and offers a
// safe Blob download; errors are recoverable messages, not silent failures.

import { el, esc } from "./dom.js";
import { downloadTextFile } from "./downloads.js";
import { formatDateTime, formatNumber } from "../i18n.js";

export function mountArtifacts(app, container) {
  const tr = app.tr;
  let tab = "files";
  let cwd = "";
  let lastFile = "";
  const historyCache = new Map();
  let panelEl, tabsEl;

  container.textContent = "";
  tabsEl = el("div", { class: "ws-tabs", role: "tablist", "aria-label": tr("workspace.artifacts") });
  panelEl = el("div", { class: "ws-panel" });
  container.append(tabsEl, panelEl);

  app.hooks.teamSelected = ((prev) => (team) => {
    cwd = "";
    lastFile = "";
    prev?.(team);
    void loadTab();
  })(app.hooks.teamSelected);
  app.onRerender(() => paintTabs());

  function paintTabs() {
    tabsEl.textContent = "";
    for (const [id, labelKey] of [["files", "workspace.tabFiles"], ["preview", "workspace.tabPreview"], ["history", "workspace.tabHistory"]]) {
      const b = el("button", { type: "button", role: "tab", class: tab === id ? "active" : "", "aria-selected": String(tab === id), text: tr(labelKey) });
      b.addEventListener("click", () => { tab = id; paintTabs(); void loadTab(); });
      tabsEl.append(b);
    }
  }
  function showNote(text, isError = false) {
    panelEl.textContent = "";
    panelEl.append(el("div", { class: isError ? "ws-alert err" : "ws-note", text }));
  }

  async function loadTab() {
    const tenantId = app.state.currentTenantId;
    if (!tenantId) return showNote(tr("workspace.selectSessionHint"));
    try {
      if (tab === "files") await loadFiles(tenantId);
      else if (tab === "preview") await loadPreview(tenantId);
      else await loadHistory(tenantId);
    } catch (err) {
      if (app.handleAuthError(err)) return;
      showNote(`⚠ ${err.message ?? tr("common.requestFailed")}`, true);
    }
  }

  async function loadFiles(tenantId) {
    let entries;
    try {
      entries = (await app.api(`/tenants/${encodeURIComponent(tenantId)}/files/${cwd}`)).entries ?? [];
    } catch (err) {
      if (err.status === 404) return showNote(tr("workspace.noFiles"));
      throw err;
    }
    panelEl.textContent = "";
    if (cwd) {
      const up = el("div", { class: "ws-file dir", text: tr("workspace.up") });
      up.addEventListener("click", () => { cwd = cwd.split("/").slice(0, -1).join("/"); void loadTab(); });
      panelEl.append(up);
    }
    if (entries.length === 0) panelEl.append(el("div", { class: "ws-note", text: tr("workspace.noFiles") }));
    for (const e of entries) {
      const row = el("div", { class: `ws-file ${e.type}` });
      row.append(el("span", { class: "file-name", title: e.name, text: `${e.type === "dir" ? "📁" : "📄"} ${e.name}` }), el("span", { class: "size", text: e.type === "file" ? `${e.size ?? 0}B` : "" }));
      row.addEventListener("click", () => {
        const rel = cwd ? `${cwd}/${e.name}` : e.name;
        if (e.type === "dir") {
          cwd = rel;
          void loadTab();
        } else {
          lastFile = rel;
          tab = "preview";
          paintTabs();
          void loadTab();
        }
      });
      panelEl.append(row);
    }
  }

  async function loadPreview(tenantId) {
    if (!lastFile) return showNote(tr("workspace.clickFile"));
    let content;
    try {
      content = (await app.api(`/tenants/${encodeURIComponent(tenantId)}/file/${encodeURI(lastFile)}`)).content ?? "";
    } catch (err) {
      if (err.status === 413) return showNote(tr("workspace.fileTooLarge"));
      if (err.status === 404) return showNote(tr("workspace.fileUnavailable"));
      throw err;
    }
    panelEl.textContent = "";
    const head = el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;" });
    head.append(el("span", { class: "ws-note", text: lastFile }));
    const dl = el("button", { class: "ws-btn", type: "button", text: tr("workspace.download") });
    dl.addEventListener("click", () => {
      try {
        downloadTextFile({ name: lastFile.split("/").pop() || "download.txt", text: content });
      } catch {
        app.say(tr("common.requestFailed"));
      }
    });
    head.append(dl);
    panelEl.append(head, el("pre", { class: "ws-preview", text: content }));
  }

  async function loadHistory(tenantId) {
    const detail = await app.api(`/tenants/${encodeURIComponent(tenantId)}`);
    const cached = historyCache.get(tenantId);
    let turns;
    if (cached && cached.sessions === detail.sessions) {
      turns = cached.turns;
    } else {
      turns = (await app.api(`/tenants/${encodeURIComponent(tenantId)}/history`)).turns ?? [];
      historyCache.set(tenantId, { sessions: detail.sessions, turns });
    }
    panelEl.textContent = "";
    if (turns.length === 0) return showNote(tr("workspace.noTurns"));
    for (const t of turns) {
      panelEl.append(
        el("div", { class: "ws-turn" },
          el("div", { class: "ws-meta", text: `#${t.seq} · ${formatDateTime(app.locale(), t.at, { dateStyle: "short", timeStyle: "short", timeZone: "UTC" })} · exit ${t.exitCode} · ${formatNumber(app.locale(), Number(t.inputTokens ?? 0))}→${formatNumber(app.locale(), Number(t.outputTokens ?? 0))} tok · ${t.actingPrincipal ?? "legacy"}` }),
          el("div", { text: (t.finalText || "(empty)").slice(0, 220) }),
        ),
      );
    }
  }

  paintTabs();
  void loadTab();
}
