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
import { RequestError } from "./request.js";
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
  // Download ownership epoch: changes on a team selection OR a directory change (not on a
  // same-directory refresh, so an in-flight download can settle across a manual refresh).
  // Combined with the captured tenant + cwd snapshot it rejects team/directory A-B-A too.
  let viewEpoch = 0;
  // Files workflow state (design 2026-12-30): the generation signal is neutral and says
  // only that the last verified completed turn's file production is unverified — never
  // that a manifest exists or that a file was produced. Discovery has distinct ready,
  // empty and failure states; download status is per selected file (pending/error/retry).
  let generationUnverified = false;
  let filesModel = null; // {status:"ready",cwd,entries} | {status:"error",cwd,reason,text}
  const downloads = new Map(); // rel -> {status:"pending"} | {status:"error",text}
  // History search state (conversation-resume slice 1): view-scoped, reset on every team
  // selection — the query text lives only here and in the request BODY (never in URLs or
  // persistent storage), rows accumulate descending, and the cursor is a position inside
  // THIS team's retained rows (it grants no access).
  let historyQuery = "";
  let historyRows = [];
  let historyNext = null;
  const HISTORY_PAGE = 20; // server clamps to 50; the UI uses the design default

  const isCurrent = (gen, snapshot) => gen === seq && snapshot.tenantId === currentTenantId() && snapshot.cwd === cwd;
  const isDownloadOwned = (snapshot) =>
    snapshot.tenantId === currentTenantId() && snapshot.cwd === cwd && snapshot.epoch === viewEpoch;
  const downloadName = (rel) => rel.split("/").pop() || "download.txt";

  function paintFiles() {
    if (!filesModel || tab !== "files") return;
    let view;
    if (filesModel.status === "loading") {
      view = { kind: "files-loading", cwd: filesModel.cwd };
    } else if (filesModel.status === "ready") {
      view = { kind: "files", cwd: filesModel.cwd, entries: filesModel.entries };
      if (filesModel.loading) view.loading = true;
    } else {
      view = { kind: "files-error", cwd: filesModel.cwd, reason: filesModel.reason, text: filesModel.text };
      if (filesModel.loading) view.loading = true;
    }
    if (generationUnverified) view.generationUnverified = true;
    if (downloads.size > 0 && filesModel.status !== "loading") view.downloads = Object.fromEntries(downloads);
    paint(view);
  }

  function setFilesError(snapshot, reason, text, silent = false) {
    filesModel = { status: "error", cwd: snapshot.cwd, reason, text };
    paintFiles();
    if (!silent) announce(`⚠ ${text}`);
  }

  // Deliberately discarding Files rows/download state on tab departure invalidates the
  // Files view epoch too, so a pending download from the departed view can never hand
  // off or repaint after re-entering the same folder (A-B-A).
  function leaveFilesForTab() {
    filesModel = null;
    downloads.clear();
    viewEpoch++;
    paint({ kind: "clear" });
  }

  async function loadTab({ directoryChange = false, silent = false } = {}) {
    const gen = ++seq;
    const snapshot = { tenantId: currentTenantId(), tab, cwd, file: lastFile };
    if (!snapshot.tenantId) {
      filesModel = null;
      return paint({ kind: "note", text: tr("workspace.selectSessionHint") });
    }
    try {
      if (snapshot.tab === "files") await loadFiles(snapshot, gen, { directoryChange, silent });
      else if (snapshot.tab === "preview") await loadPreview(snapshot, gen);
      else await loadHistoryPage(snapshot, gen, { append: false });
    } catch (err) {
      if (handleAuthError(err)) return; // 401 acts on the shell regardless of staleness
      if (!isCurrent(gen, snapshot)) return; // stale error: never overwrite the live panel
      paint({ kind: "note", text: `⚠ ${err.message ?? tr("common.requestFailed")}`, isError: true });
    }
  }

  async function loadFiles(snapshot, gen, { directoryChange = false, silent = false } = {}) {
    if (isCurrent(gen, snapshot)) {
      if (!silent) announce(tr("workspace.filesLoading"));
      // A directory change synchronously replaces the old folder's rows with a truthful
      // current-folder loading view (old rows become unavailable before the request
      // settles). A same-folder refresh keeps the current rows (or failure) visible with
      // a loading marker — no view hijack, no stale rows from another directory.
      if (directoryChange) {
        filesModel = { status: "loading", cwd: snapshot.cwd };
        paintFiles();
      } else if (filesModel && filesModel.cwd === snapshot.cwd) {
        filesModel = filesModel.status === "loading" ? { status: "loading", cwd: snapshot.cwd } : { ...filesModel, loading: true };
        paintFiles();
      }
    }
    let body;
    try {
      body = await api(`/tenants/${encodeURIComponent(snapshot.tenantId)}/files/${snapshot.cwd}`);
    } catch (err) {
      // Ownership before auth/DOM side effects: a delayed 401 from a previous team or
      // directory is dropped silently; a current 401 keeps the shell's sign-in behavior.
      if (!isCurrent(gen, snapshot)) return;
      if (handleAuthError(err)) return;
      if (err?.status === 404) setFilesError(snapshot, "unavailable", tr("workspace.filesUnavailable"), silent);
      else setFilesError(snapshot, "failed", tr("workspace.filesDiscoveryFailed"), silent);
      return;
    }
    if (!isCurrent(gen, snapshot)) return;
    const entries = body && typeof body === "object" && !Array.isArray(body) && Array.isArray(body.entries) ? body.entries : null;
    const valid = entries !== null && entries.every((e) => e && typeof e === "object" && typeof e.name === "string" && (e.type === "file" || e.type === "dir"));
    if (!valid) {
      setFilesError(snapshot, "invalid", tr("workspace.filesInvalidResponse"), silent);
      return;
    }
    filesModel = { status: "ready", cwd: snapshot.cwd, entries };
    paintFiles();
    if (!silent) announce(entries.length === 0 ? tr("workspace.noFilesInFolder") : tr("workspace.filesLoaded"));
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
      viewEpoch++;
      generationUnverified = false;
      filesModel = null;
      downloads.clear();
      historyQuery = "";
      historyRows = [];
      historyNext = null;
      paint({ kind: "clear" });
      return loadTab({ silent: true });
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
    /** Owned binary download (file-workflow design + 2026-12-30 status design): pending
     * feedback is shown for the selected file; request AND response-body failures become
     * a retryable row error without removing the listing; ready is announced only AFTER
     * the complete bytes are handed to the browser. Settlement is ownership-checked for
     * team + directory + async epoch AFTER headers and AFTER the body is read (including
     * an error body), so a delayed result can never repaint or trigger a download. */
    downloadFile(rel) {
      const snapshot = { tenantId: currentTenantId(), cwd, epoch: viewEpoch };
      if (!snapshot.tenantId || !rel) return;
      if (downloads.get(rel)?.status === "pending") return;
      const name = downloadName(rel);
      downloads.set(rel, { status: "pending" });
      paintFiles();
      announce(tr("workspace.downloadPending", { name }));
      void (async () => {
        const fail = (text) => {
          if (!isDownloadOwned(snapshot)) return;
          downloads.set(rel, { status: "error", text });
          paintFiles();
          announce(`⚠ ${text}`);
        };
        let res;
        try {
          res = await fetchRaw(`/tenants/${encodeURIComponent(snapshot.tenantId)}/download/${rel.split("/").map(encodeURIComponent).join("/")}`);
        } catch {
          fail(tr("workspace.downloadFailed", { name }));
          return;
        }
        if (!isDownloadOwned(snapshot)) return; // stale after headers — before any auth/DOM side effect
        if (res.status === 401) {
          // Use the shared RequestError type so the shell's handleAuthError recognizes the
          // current sign-in expiry (ownership was already checked above).
          handleAuthError(new RequestError(401, "auth", null, true));
          downloads.delete(rel);
          paintFiles();
          return;
        }
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          if (!isDownloadOwned(snapshot)) return; // stale after reading the error body
          const known = typeof data?.error === "string" && data.error.trim() ? data.error.trim() : null;
          fail(known ? tr("workspace.downloadFailedKnown", { name, error: known }) : tr("workspace.downloadFailed", { name }));
          return;
        }
        let blob;
        try {
          blob = await res.blob();
        } catch {
          fail(tr("workspace.downloadFailed", { name }));
          return;
        }
        if (!isDownloadOwned(snapshot)) return; // stale after reading the response body
        try {
          paint({ kind: "download", blob, name }); // complete bytes → browser handoff first
        } catch {
          fail(tr("workspace.downloadFailed", { name }));
          return;
        }
        downloads.delete(rel);
        paintFiles();
        announce(tr("workspace.downloadReady", { name }));
      })();
    },
    setTab(next) {
      const leavingFiles = tab === "files" && next !== "files";
      tab = next;
      onTabChange();
      // Leaving Files synchronously removes its rows and live status while the
      // destination tab loads; focus stays on the tab strip (see onTabChange).
      if (leavingFiles) leaveFilesForTab();
      return loadTab();
    },
    openDir(rel) {
      let changed = false;
      if (rel !== cwd) {
        cwd = rel;
        viewEpoch++;
        downloads.clear();
        changed = true;
      }
      return loadTab({ directoryChange: changed });
    },
    goUp() {
      const next = cwd.split("/").slice(0, -1).join("/");
      let changed = false;
      if (next !== cwd) {
        cwd = next;
        viewEpoch++;
        downloads.clear();
        changed = true;
      }
      return loadTab({ directoryChange: changed });
    },
    openFile(rel) {
      const leavingFiles = tab === "files";
      lastFile = rel;
      tab = "preview";
      onTabChange();
      if (leavingFiles) leaveFilesForTab();
      return loadTab();
    },
    /** Reload the current view at the current generation (mount, manual Refresh, retry). */
    refresh() {
      return loadTab();
    },
    /** Verified turn completion in the selected team view (called by chat only for a
     * terminal successful completion that still owns its view). Record the neutral
     * generation-unverified status; refresh the current directory ONCE only while Files
     * is active, preserving the tab, directory and (in the DOM layer) keyboard focus. */
    verifiedTurnCompleted(tenantId) {
      if (!tenantId || tenantId !== currentTenantId()) return;
      generationUnverified = true;
      if (tab !== "files") return;
      if (filesModel && filesModel.cwd === cwd) paintFiles(); // show the neutral status promptly
      return loadTab();
    },
    /** Home search "open exact turn": jump the History view to the bounded page that
     * contains turnSeq (beforeSeq = seq + 1 → the saved turn is the page's first row,
     * even when it falls outside the first history page). Same generation ownership as
     * every load — a team switch mid-flight supersedes it. */
    presentTurn(turnSeq) {
      const leavingFiles = tab === "files";
      historyQuery = "";
      historyRows = [];
      historyNext = null;
      tab = "history";
      onTabChange();
      if (leavingFiles) leaveFilesForTab();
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
  // Persistent independent Files status/live region: an always-exposed empty element
  // (zero visual footprint until it has text) mounted once, so the first live update is
  // not made while hidden. It survives list loading repaints (the global status line can
  // move on to its own loading/outcome messages without replacing this announcement),
  // is cleared whenever Files is not showing the status or ownership changes, is never
  // rendered inside answer bubbles, and the same text is not reassigned per repaint.
  const generationEl = el("div", { class: "ws-files-generation", role: "status", "aria-live": "polite" });
  // File discovery and download announcements must not replace chat recovery status.
  const filesStatusEl = el("div", { class: "ws-files-status", role: "status", "aria-live": "polite" });
  let generationText = "";
  function syncGenerationStatus(view) {
    const filesView = view.kind === "files" || view.kind === "files-loading" || view.kind === "files-error";
    if (filesView && view.generationUnverified === true && app.state.currentTenantId) {
      const text = tr("workspace.filesGenerationUnverified");
      if (generationText !== text) {
        generationEl.textContent = text;
        generationText = text;
      }
      return;
    }
    if (generationText !== "") {
      generationEl.textContent = "";
      generationText = "";
    }
  }
  const panelEl = el("div", { class: "ws-panel" });
  container.append(tabsEl, generationEl, filesStatusEl, panelEl);

  function showNote(text, isError = false) {
    panelEl.textContent = "";
    panelEl.append(el("div", { class: isError ? "ws-alert err" : "ws-note", text }));
  }

  function findFocusTarget(key) {
    for (const node of panelEl.querySelectorAll("[data-focus-key]")) {
      if (node.getAttribute("data-focus-key") === key) return node;
    }
    return null;
  }
  function restoreFocus(key) {
    if (!key) return;
    let target = findFocusTarget(key);
    if (!target && key.startsWith("open:")) target = findFocusTarget("files-up");
    if (!target) target = findFocusTarget("files-refresh");
    if (target && typeof target.focus === "function") target.focus();
  }
  function appendFilesChrome(view) {
    const loading = view.loading === true || view.kind === "files-loading";
    const bar = el("div", { class: "ws-files-toolbar" });
    const refresh = el("button", {
      type: "button",
      class: "ws-btn ws-files-refresh",
      "data-focus-key": "files-refresh",
      "aria-disabled": loading ? "true" : undefined,
      "aria-busy": loading ? "true" : undefined,
      text: tr("workspace.refreshFiles"),
    });
    refresh.addEventListener("click", () => {
      if (loading) return;
      void ctl.refresh();
    });
    bar.append(refresh);
    if (view.cwd) {
      const up = el("button", {
        type: "button",
        class: "ws-btn ws-files-up",
        "data-focus-key": "files-up",
        "aria-label": tr("workspace.filesParentFolder"),
        text: tr("workspace.up"),
      });
      up.addEventListener("click", () => void ctl.goUp());
      bar.append(up);
    }
    panelEl.append(bar);
  }

  const ctl = createArtifactsController({
    api: app.api,
    fetchRaw: app.fetchRaw,
    currentTenantId: () => app.state.currentTenantId,
    tr,
    handleAuthError: app.handleAuthError,
    announce: (message) => { filesStatusEl.textContent = message; },
    onTabChange: () => paintTabs(), // controller-driven repaints: openFile flips to Preview
    paint(view) {
      if (view.kind === "clear") filesStatusEl.textContent = "";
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
      syncGenerationStatus(view);
      // Keyboard focus retained across a settle repaint (Refresh / Download / Retry / row).
      const active = app.doc?.activeElement ?? null;
      const restoreKey = active && panelEl.contains(active) ? active.getAttribute("data-focus-key") ?? "" : "";
      panelEl.textContent = "";
      if (view.kind === "note") {
        showNote(view.text, view.isError === true);
      } else if (view.kind === "clear") {
        // Panel stays empty until the new team's load completes (see teamSelected).
      } else if (view.kind === "files-loading") {
        // Directory navigation: current-folder loading with no rows from the previous folder.
        appendFilesChrome(view);
        panelEl.append(el("div", { class: "ws-note ws-files-loading", text: tr("workspace.filesLoading") }));
      } else if (view.kind === "files") {
        appendFilesChrome(view);
        if (view.loading) panelEl.append(el("div", { class: "ws-note ws-files-loading", text: tr("workspace.refreshingFiles") }));
        if (view.entries.length === 0) panelEl.append(el("div", { class: "ws-note ws-files-empty", text: tr("workspace.noFilesInFolder") }));
        for (const e of view.entries) {
          const rel = view.cwd ? `${view.cwd}/${e.name}` : e.name;
          const row = el("div", { class: `ws-file ${e.type}` });
          const dlState = view.downloads?.[rel];
          if (dlState?.status === "pending") row.setAttribute("aria-busy", "true");
          // Rows are keyboard-operable (file-workflow acceptance): the name is a real
          // button that opens a directory or the text preview; Download is a second,
          // independent button — offered for EVERY file, including binaries over the
          // text-preview cap. Pending/error states stay on the selected row without
          // removing the listing; aria-disabled keeps the pending button focusable.
          const open = el("button", { type: "button", class: "file-open", "data-focus-key": `open:${rel}`, "aria-label": tr("workspace.openEntry", { name: e.name }) });
          open.append(el("span", { class: "file-name", title: e.name, text: `${e.type === "dir" ? "📁" : "📄"} ${e.name}` }), el("span", { class: "size", text: e.type === "file" ? `${e.size ?? 0}B` : "" }));
          open.addEventListener("click", () => {
            if (e.type === "dir") void ctl.openDir(rel);
            else void ctl.openFile(rel);
          });
          row.append(open);
          if (e.type === "file") {
            const pending = dlState?.status === "pending";
            const errored = dlState?.status === "error";
            const dl = el("button", {
              type: "button",
              class: `ws-btn ws-file-dl${errored ? " ws-file-dl-retry" : ""}`,
              "data-focus-key": `download:${rel}`,
              "aria-label": pending
                ? tr("workspace.downloadPendingAria", { name: e.name })
                : errored
                  ? tr("workspace.downloadRetryAria", { name: e.name })
                  : tr("workspace.downloadAria", { name: e.name }),
              "aria-disabled": pending ? "true" : undefined,
              "aria-busy": pending ? "true" : undefined,
              text: pending ? tr("workspace.downloadingShort") : errored ? tr("workspace.retry") : tr("workspace.download"),
            });
            dl.addEventListener("click", () => {
              if (pending) return;
              void ctl.downloadFile(rel);
            });
            row.append(dl);
            if (errored) {
              row.append(el("span", { class: "ws-file-dl-msg", text: dlState.text ?? tr("workspace.downloadFailed", { name: e.name }) }));
            }
          }
          panelEl.append(row);
        }
      } else if (view.kind === "files-error") {
        // Distinct discovery failure: keeps the current cwd, offers Refresh + Retry and
        // folder navigation (Up in the toolbar when inside a subfolder).
        appendFilesChrome(view);
        if (view.loading) panelEl.append(el("div", { class: "ws-note ws-files-loading", text: tr("workspace.refreshingFiles") }));
        const alert = el("div", { class: "ws-alert err ws-files-error" });
        alert.append(el("div", { text: `⚠ ${view.text}` }));
        const actions = el("div", { class: "ws-files-error-actions" });
        const retry = el("button", {
          type: "button",
          class: "ws-btn ws-files-retry",
          "data-focus-key": "files-retry",
          text: tr("workspace.retry"),
        });
        retry.addEventListener("click", () => void ctl.refresh());
        actions.append(retry);
        alert.append(actions);
        panelEl.append(alert);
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
      restoreFocus(restoreKey);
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
    if (ctl.tab() !== "files") filesStatusEl.textContent = "";
    const active = app.doc?.activeElement ?? null;
    const focusedTab = active && tabsEl.contains(active) ? active.getAttribute("data-tab") : null;
    const panelHadFocus = Boolean(active && panelEl.contains(active));
    tabsEl.textContent = "";
    for (const [id, labelKey] of [["files", "workspace.tabFiles"], ["preview", "workspace.tabPreview"], ["history", "workspace.tabHistory"]]) {
      const b = el("button", { type: "button", role: "tab", "data-tab": id, class: ctl.tab() === id ? "active" : "", "aria-selected": String(ctl.tab() === id), text: tr(labelKey) });
      b.addEventListener("click", () => { void ctl.setTab(id); });
      tabsEl.append(b);
    }
    // Preserve intended keyboard focus: a focused tab stays focused through the tab-strip
    // repaint; leaving Files from an in-panel row moves focus to the active destination tab.
    if (focusedTab) tabsEl.querySelector(`[data-tab="${focusedTab}"]`)?.focus();
    else if (panelHadFocus) tabsEl.querySelector(`[data-tab="${ctl.tab()}"]`)?.focus();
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
  // Chat reports ONLY verified turn completions that still own the selected team view.
  app.hooks.turnCompleted = ((prev) => (tenantId) => {
    prev?.(tenantId);
    void ctl.verifiedTurnCompleted(tenantId);
  })(app.hooks.turnCompleted);
  app.onRerender(() => paintTabs());

  paintTabs();
  void ctl.refresh();
}
