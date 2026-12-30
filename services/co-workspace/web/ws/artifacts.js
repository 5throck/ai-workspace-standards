// Artifacts slice (Stage 2): Files / Preview / History beside chat. All reads are
// tenant-authorized gateway APIs; preview renders plain text (never HTML) and offers a
// safe Blob download; errors are recoverable messages, not silent failures.
//
// Reliability contract (same idiom as chat.js's viewGen ownership snapshot): every load
// captures (generation, tenantId, tab, cwd, file) BEFORE its first await, and a
// completion — success OR error — may act only while its generation is still current AND
// its tenant is still selected. A late response from an old team/tab/path (including the
// A-B-A re-select case and a null/empty tenant) is dropped, never painted, and a stale
// error never overwrites the live panel. Ownership is rechecked after EVERY response
// parse, including before mutating the accumulated history-excerpt rows — a stale
// completion never writes them. A team switch (or access loss) clears the old panel AND
// the mounted search state synchronously — before the new fetch starts — so no old files,
// preview + download anchor, query text, or excerpt rows linger. Preview paints carry the
// immutable file+content pair fetched together; the download anchor binds those captured
// values, never mutable module state. Tab-strip painting is routed through the
// controller's onTabChange callback so internal tab changes (openFile flipping to
// Preview) repaint the visual tabs. The controller is pure and injectable (api/tr/paint
// are parameters) so the regression suite drives it without a DOM.

import { el } from "./dom.js";
import { downloadTextFile } from "./downloads.js";
import { formatDateTime } from "../i18n.js";

/** Pure artifacts-panel controller. deps: api(path) JSON fetch, fetchRaw(path) raw
 * Response fetch (binary downloads), currentTenantId() live tenant accessor, tr()
 * translator, handleAuthError(err) shell hook, announce(message) global status line,
 * paint(view) render callback receiving {kind:"clear"|"note"|"files"|"preview"|"history"|"download", ...},
 * onTabChange() callback fired whenever the controller changes the active tab itself
 * (e.g. openFile) so the DOM layer repaints the visual tab strip. */
export function createArtifactsController({ api, fetchRaw, currentTenantId, tr, handleAuthError = () => false, announce = () => {}, paint, onTabChange = () => {} }) {
  let tab = "files";
  let cwd = "";
  let lastFile = "";
  let seq = 0; // load-generation token: every loadTab bumps it; older completions are stale
  // History search state (conversation-resume slice 1): view-scoped, reset on every team
  // selection — the query text lives only here and in the request BODY (never in URLs or
  // persistent storage), rows accumulate descending, and the cursor is a position inside
  // THIS team's retained rows (it grants no access).
  let historyQuery = "";
  let historyRows = [];
  let historyNext = null;
  const HISTORY_PAGE = 20; // server clamps to 50; the UI uses the design default

  const isCurrent = (gen, snapshot) => gen === seq && snapshot.tenantId === currentTenantId();

  async function loadTab() {
    const gen = ++seq;
    const snapshot = { tenantId: currentTenantId(), tab, cwd, file: lastFile };
    if (!snapshot.tenantId) return paint({ kind: "note", text: tr("workspace.selectSessionHint") });
    try {
      if (snapshot.tab === "files") await loadFiles(snapshot, gen);
      else if (snapshot.tab === "preview") await loadPreview(snapshot, gen);
      else await loadHistoryPage(snapshot, gen, { append: false });
    } catch (err) {
      if (handleAuthError(err)) return; // 401 acts on the shell regardless of staleness
      if (!isCurrent(gen, snapshot)) return; // stale error: never overwrite the live panel
      paint({ kind: "note", text: `⚠ ${err.message ?? tr("common.requestFailed")}`, isError: true });
    }
  }

  async function loadFiles(snapshot, gen) {
    let entries;
    try {
      entries = (await api(`/tenants/${encodeURIComponent(snapshot.tenantId)}/files/${snapshot.cwd}`)).entries ?? [];
    } catch (err) {
      if (err.status === 404) {
        if (isCurrent(gen, snapshot)) paint({ kind: "note", text: tr("workspace.noFiles") });
        return;
      }
      throw err;
    }
    if (!isCurrent(gen, snapshot)) return;
    paint({ kind: "files", cwd: snapshot.cwd, entries });
  }

  async function loadPreview(snapshot, gen) {
    if (!snapshot.file) {
      if (isCurrent(gen, snapshot)) paint({ kind: "note", text: tr("workspace.clickFile") });
      return;
    }
    let content;
    try {
      content = (await api(`/tenants/${encodeURIComponent(snapshot.tenantId)}/file/${encodeURI(snapshot.file)}`)).content ?? "";
    } catch (err) {
      if (err.status === 413) {
        if (isCurrent(gen, snapshot)) paint({ kind: "note", text: tr("workspace.fileTooLarge") });
        return;
      }
      if (err.status === 404) {
        if (isCurrent(gen, snapshot)) paint({ kind: "note", text: tr("workspace.fileUnavailable") });
        return;
      }
      throw err;
    }
    if (!isCurrent(gen, snapshot)) return;
    // Immutable binding: this paint carries the exact file whose content was fetched;
    // the download anchor later binds both captured values, never module state.
    paint({ kind: "preview", file: snapshot.file, content });
  }

  /** One bounded page of the authorized team's retained answer excerpts (slice 1).
   * The query travels in the request BODY; a stale completion — success OR error — is
   * dropped before it can mutate the accumulated rows or paint (incl. A-B-A). */
  async function loadHistoryPage(snapshot, gen, { append = false, beforeSeq = null } = {}) {
    let page;
    try {
      page = await api(`/tenants/${encodeURIComponent(snapshot.tenantId)}/history/query`, {
        method: "POST",
        body: { query: historyQuery, beforeSeq, pageSize: HISTORY_PAGE },
      });
    } catch (err) {
      if (handleAuthError(err)) return;
      if (!isCurrent(gen, snapshot)) return; // stale error: never overwrites the live view
      paint({
        kind: "history",
        status: err?.status === 409 ? "sealed" : "unavailable",
        rows: historyRows,
        query: historyQuery,
        exhausted: false,
        append: false,
      });
      return;
    }
    if (!isCurrent(gen, snapshot)) return; // ownership recheck BEFORE mutating shared state
    historyRows = append ? historyRows.concat(page.results) : page.results;
    historyNext = page.nextBeforeSeq ?? null;
    paint({
      kind: "history",
      status: historyRows.length === 0 ? "empty" : "ready",
      rows: historyRows,
      query: historyQuery,
      exhausted: historyNext === null,
      append,
    });
  }

  return {
    tab: () => tab,
    /** Team switched (may be a re-select of the same team — A-B-A still invalidates).
     * Clears the old team's panel AND the mounted search state synchronously — before the
     * new fetch starts — so no stale files, preview + download anchor, query text, or
     * excerpt rows linger during the flight (access loss included). */
    teamSelected() {
      cwd = "";
      lastFile = "";
      historyQuery = "";
      historyRows = [];
      historyNext = null;
      paint({ kind: "clear" });
      return loadTab();
    },
    /** Same-team literal search over retained answer excerpts. Resets the cursor (design:
     * "Reset the cursor whenever the user changes the query or team"). */
    searchHistory(text) {
      historyQuery = String(text ?? "").trim().slice(0, 200);
      historyRows = [];
      historyNext = null;
      return loadTab();
    },
    /** Next (older) page for the CURRENT view; appends under the ownership recheck.
     * Exhausted views (cursor null) issue no request at all. */
    loadOlderHistory() {
      if (historyNext === null) return; // exhausted — nothing older to fetch
      const gen = ++seq;
      const snapshot = { tenantId: currentTenantId(), tab, cwd, file: lastFile };
      if (!snapshot.tenantId) return paint({ kind: "note", text: tr("workspace.selectSessionHint") });
      return loadHistoryPage(snapshot, gen, { append: true, beforeSeq: historyNext });
    },
    /** Owned binary download (file-workflow design): the tenant and path are captured on
     * click; the response is used only while the SAME tenant is still selected — a team
     * switch, access loss (empty tenant) or sign-out suppresses it untouched. Errors are
     * announced on the global status line, never painted over the listing. The DOM layer
     * owns the Blob → object-URL handoff and revocation. */
    downloadFile(rel, button) {
      const tenantId = currentTenantId();
      if (!tenantId) return;
      if (button) button.disabled = true;
      const settled = () => {
        if (button && button.isConnected) button.disabled = false;
      };
      void (async () => {
        let res;
        try {
          res = await fetchRaw(`/tenants/${encodeURIComponent(tenantId)}/download/${rel.split("/").map(encodeURIComponent).join("/")}`);
        } catch {
          if (tenantId === currentTenantId()) announce(`⚠ ${tr("common.requestFailed")}`);
          settled();
          return;
        }
        if (res.status === 401) {
          handleAuthError(Object.assign(new Error("auth"), { authExpired: true, status: 401 }));
          settled();
          return;
        }
        if (tenantId !== currentTenantId()) {
          settled();
          return; // stale: the view that asked for this file is gone
        }
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          announce(`⚠ ${data.error ?? tr("workspace.fileUnavailable")}`);
          settled();
          return;
        }
        const name = rel.split("/").pop() || "download.txt";
        announce(tr("workspace.downloadReady", { name }));
        paint({ kind: "download", blob: await res.blob(), name });
        settled();
      })();
    },
    setTab(next) {
      tab = next;
      onTabChange();
      return loadTab();
    },
    openDir(rel) {
      cwd = rel;
      return loadTab();
    },
    goUp() {
      cwd = cwd.split("/").slice(0, -1).join("/");
      return loadTab();
    },
    openFile(rel) {
      lastFile = rel;
      tab = "preview";
      onTabChange();
      return loadTab();
    },
    /** Reload the current view at the current generation (mount, external refresh). */
    refresh() {
      return loadTab();
    },
    /** Home search "open exact turn": jump the History view to the bounded page that
     * contains turnSeq (beforeSeq = seq + 1 → the saved turn is the page's first row,
     * even when it falls outside the first history page). Same generation ownership as
     * every load — a team switch mid-flight supersedes it. */
    presentTurn(turnSeq) {
      historyQuery = "";
      historyRows = [];
      historyNext = null;
      tab = "history";
      onTabChange();
      const gen = ++seq;
      const snapshot = { tenantId: currentTenantId(), tab, cwd, file: lastFile };
      if (!snapshot.tenantId) return Promise.resolve();
      return loadHistoryPage(snapshot, gen, { append: false, beforeSeq: turnSeq + 1 });
    },
  };
}

export function mountArtifacts(app, container) {
  const tr = app.tr;

  container.textContent = "";
  const tabsEl = el("div", { class: "ws-tabs", role: "tablist", "aria-label": tr("workspace.artifacts") });
  const panelEl = el("div", { class: "ws-panel" });
  container.append(tabsEl, panelEl);

  function showNote(text, isError = false) {
    panelEl.textContent = "";
    panelEl.append(el("div", { class: isError ? "ws-alert err" : "ws-note", text }));
  }

  const ctl = createArtifactsController({
    api: app.api,
    fetchRaw: app.fetchRaw,
    currentTenantId: () => app.state.currentTenantId,
    tr,
    handleAuthError: app.handleAuthError,
    announce: (message) => app.say(message),
    onTabChange: () => paintTabs(), // controller-driven repaints: openFile flips to Preview
    paint(view) {
      if (view.kind === "download") {
        // Blob handoff (file-workflow design): temporary object URL → anchor click →
        // revoke. The bytes stay binary end to end, and the listing is untouched.
        const url = URL.createObjectURL(view.blob);
        const a = el("a", { href: url, download: view.name });
        document.body.append(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
        return;
      }
      panelEl.textContent = "";
      if (view.kind === "note") {
        showNote(view.text, view.isError === true);
      } else if (view.kind === "clear") {
        // Panel stays empty until the new team's load completes (see teamSelected).
      } else if (view.kind === "files") {
        if (view.cwd) {
          const up = el("div", { class: "ws-file dir", text: tr("workspace.up") });
          up.addEventListener("click", () => void ctl.goUp());
          panelEl.append(up);
        }
        if (view.entries.length === 0) panelEl.append(el("div", { class: "ws-note", text: tr("workspace.noFiles") }));
        for (const e of view.entries) {
          const rel = view.cwd ? `${view.cwd}/${e.name}` : e.name;
          const row = el("div", { class: `ws-file ${e.type}` });
          // Rows are keyboard-operable (file-workflow acceptance): the name is a real
          // button that opens a directory or the text preview; Download is a second,
          // independent button — offered for EVERY file, including binaries over the
          // text-preview cap.
          const open = el("button", { type: "button", class: "file-open", "aria-label": tr("workspace.openEntry", { name: e.name }) });
          open.append(el("span", { class: "file-name", title: e.name, text: `${e.type === "dir" ? "📁" : "📄"} ${e.name}` }), el("span", { class: "size", text: e.type === "file" ? `${e.size ?? 0}B` : "" }));
          open.addEventListener("click", () => {
            if (e.type === "dir") void ctl.openDir(rel);
            else void ctl.openFile(rel);
          });
          row.append(open);
          if (e.type === "file") {
            const dl = el("button", { type: "button", class: "ws-btn ws-file-dl", "aria-label": tr("workspace.downloadAria", { name: e.name }), text: tr("workspace.download") });
            dl.addEventListener("click", () => void ctl.downloadFile(rel, dl));
            row.append(dl);
          }
          panelEl.append(row);
        }
      } else if (view.kind === "preview") {
        // Immutable file/content download binding: name and bytes are captured from
        // this paint together — a later click can never read mutated module state.
        const file = view.file;
        const content = view.content;
        const head = el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;" });
        head.append(el("span", { class: "ws-note", text: file }));
        const dl = el("button", { class: "ws-btn", type: "button", text: tr("workspace.download") });
        dl.addEventListener("click", () => {
          try {
            downloadTextFile({ name: file.split("/").pop() || "download.txt", text: content });
          } catch {
            app.say(tr("common.requestFailed"));
          }
        });
        head.append(dl);
        panelEl.append(head, el("pre", { class: "ws-preview", text: content }));
      } else {
        paintHistory(view);
      }
    },
  });

  // ── History tab (conversation-resume slice 1): same-team literal search over retained
  // answer excerpts + bounded "load older" paging. Accessibility: named search field,
  // keyboard-operable result buttons and pagination, live status announcement; typed
  // query text and keyboard focus survive the settle repaint. Appends do not wipe the
  // list (only rows not already rendered are added — duplicates included) and restore
  // scroll position. Clicking a result returns to the existing composer (focusComposer
  // hook) — the runtime conversation and chat lock are untouched.
  let historyListEl = null;
  const historyRendered = new Set();
  function paintHistory(view) {
    const searchField = panelEl.querySelector("#ws-hist-q");
    const focusSearch = Boolean(searchField && (app.doc?.activeElement ?? null) === searchField);
    const append = view.append === true && historyListEl && panelEl.contains(historyListEl);
    if (!append) {
      // Full repaints wipe; appends never touch existing nodes, so the panel's own
      // scroll position (.ws-panel is the scroll container) is preserved untouched.
      panelEl.textContent = "";
      historyRendered.clear();
    }

    if (view.status === "sealed") {
      showNote(tr("workspace.historySealed"), true);
      return;
    }
    if (view.status === "unavailable") {
      showNote(tr("workspace.historyUnavailable"), true);
      return;
    }

    if (!append) {
      const form = el("form", { class: "ws-hist-search", role: "search" });
      const label = el("label", { for: "ws-hist-q", text: tr("workspace.historySearchLabel") });
      const input = el("input", { type: "search", id: "ws-hist-q", placeholder: tr("workspace.historySearchLabel"), maxlength: "200" });
      input.value = view.query ?? "";
      const btn = el("button", { class: "ws-btn", type: "submit", text: tr("workspace.historySearchButton") });
      form.append(label, input, btn);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        // Fetching is announced WITHOUT a repaint: the typed query and keyboard focus
        // stay exactly where they are until results settle.
        const s = panelEl.querySelector(".ws-hist-status");
        if (s) s.textContent = "…";
        void ctl.searchHistory(input.value);
      });
      panelEl.append(form);
      historyListEl = el("div", { class: "ws-hist-list" });
      panelEl.append(historyListEl);
    }
    const statusText = view.status === "empty" ? tr("workspace.historyEmpty") : tr("workspace.historyExcerptHeading");
    let statusEl = panelEl.querySelector(".ws-hist-status");
    if (!statusEl) {
      statusEl = el("div", { class: "ws-hist-status", role: "status" });
      panelEl.insertBefore(statusEl, historyListEl);
    }
    statusEl.textContent = statusText;

    const MATCH_KEYS = { question: "workspace.matchQuestion", answer: "workspace.matchAnswer", both: "workspace.matchBoth" };
    for (const t of view.rows) {
      if (historyRendered.has(t.seq)) continue; // unique rows only (append dedupe included)
      historyRendered.add(t.seq);
      const item = el("button", { type: "button", class: "ws-turn ws-hist-hit" });
      let meta = `#${t.seq} · ${formatDateTime(app.locale(), t.at, { dateStyle: "short", timeStyle: "short", timeZone: "UTC" })}`;
      const matchKey = t.match && MATCH_KEYS[t.match] ? MATCH_KEYS[t.match] : null;
      if (matchKey) meta += ` · ${tr(matchKey)}`;
      item.append(el("div", { class: "ws-meta", text: meta }));
      // Slice 2: the saved question when available; legacy rows show it as unavailable.
      // Purged answers render as ABSENT (no excerpt line) instead of "(empty)".
      if (t.question !== undefined) {
        item.append(el("div", { class: "ws-hist-question", text: t.question ? `❓ ${t.question}` : tr("workspace.questionUnavailable") }));
      }
      if (t.finalText) item.append(el("div", { class: "ws-hist-excerpt", text: t.finalText.slice(0, 220) }));
      item.addEventListener("click", () => app.hooks.focusComposer?.());
      historyListEl.append(item);
    }

    const olderBtn = panelEl.querySelector(".ws-hist-older");
    if (view.exhausted) {
      olderBtn?.remove();
      if (!panelEl.querySelector(".ws-hist-end")) {
        historyListEl.after(el("div", { class: "ws-note ws-hist-end", text: tr("workspace.historyEnd") }));
      }
    } else if (!olderBtn) {
      const btn = el("button", { class: "ws-btn ws-hist-older", type: "button", text: tr("workspace.historyLoadOlder") });
      btn.addEventListener("click", () => void ctl.loadOlderHistory());
      historyListEl.after(btn);
    }

    if (!append && focusSearch) panelEl.querySelector("#ws-hist-q")?.focus();
  }

  function paintTabs() {
    tabsEl.textContent = "";
    for (const [id, labelKey] of [["files", "workspace.tabFiles"], ["preview", "workspace.tabPreview"], ["history", "workspace.tabHistory"]]) {
      const b = el("button", { type: "button", role: "tab", class: ctl.tab() === id ? "active" : "", "aria-selected": String(ctl.tab() === id), text: tr(labelKey) });
      b.addEventListener("click", () => { void ctl.setTab(id); });
      tabsEl.append(b);
    }
  }

  // Home conversation search → open exact turn: select the team (caller), then jump
  // History to the saved turn's bounded page and hand focus back to the composer once
  // the destination is ready.
  app.hooks.openHistoryTurn = (turnSeq) => {
    void ctl.presentTurn(turnSeq).then(() => {
      app.hooks.focusComposer?.();
    });
  };

  // Shell event (current hook chain): team selection resets navigation state and
  // reloads under a fresh generation — the panel never keeps an old team's view.
  app.hooks.teamSelected = ((prev) => (team) => {
    prev?.(team);
    void ctl.teamSelected();
  })(app.hooks.teamSelected);
  app.onRerender(() => paintTabs());

  paintTabs();
  void ctl.refresh();
}
