// Home conversation search (home-conversation-search design): a workspace-level dialog
// opened from the home header "Search conversations" action. Five-action path: open →
// type a phrase → select a result → type a follow-up → submit. Searches SAVED questions
// across the user's teams via POST /search/conversations (bounded server-side scan; no
// new storage), validates and opens the exact retained turn in the destination team's
// History panel, and hands focus to the composer. Stale responses are ignored
// (generation + dismissal); opening validates current access BEFORE anything switches —
// an expired result leaves the current team and draft untouched.

import { el } from "./dom.js";
import { formatDateTime } from "../i18n.js";

export function mountHomeSearch(app, searchBtn) {
  const tr = app.tr;
  let gen = 0;
  let dialog = null;

  function paintButton() {
    searchBtn.textContent = tr("workspace.searchConversations");
    searchBtn.setAttribute("aria-label", tr("workspace.searchConversations"));
    searchBtn.title = tr("workspace.searchConversations");
  }
  app.onRerender(() => paintButton());
  paintButton();
  searchBtn.addEventListener("click", () => open());

  function close(restoreFocus = true) {
    if (dialog) {
      dialog.dismissed = true;
      gen++;
      // Disconnect the per-dialog dismissal observer BEFORE removing the overlay — a
      // closed dialog must not leave an observer on document.body.
      dialog.observer?.disconnect();
      dialog.wrap.remove();
      dialog = null;
    }
    if (restoreFocus) searchBtn.focus();
  }

  const isLive = (myGen) => dialog !== null && !dialog.dismissed && myGen === gen;

  function open() {
    if (dialog) {
      dialog.field.focus();
      return;
    }
    const myGen = ++gen;
    const wrap = app.showModal({ title: tr("workspace.searchConversations"), bodyHtml: "" });
    const modal = wrap.querySelector(".ws-modal");
    const label = el("label", { for: "ws-cs-q", class: "ws-cs-label", text: tr("workspace.searchPromptField") });
    const field = el("input", { type: "search", id: "ws-cs-q", class: "ws-cs-field", placeholder: tr("workspace.searchPromptField"), maxlength: "200", autocomplete: "off" });
    const status = el("div", { class: "ws-cs-status ws-note", role: "status" });
    const results = el("div", { class: "ws-cs-results" });
    const more = el("button", { type: "button", class: "ws-btn ws-cs-more ws-hidden", text: tr("workspace.searchMore") });
    modal.append(label, field, status, results, more);
    // searchSeq: per-search generation (debounced searches AND "More" appends).
    // resultsSeq: the generation of the results currently painted on screen — input/new
    // searches bump searchSeq, which immediately disarms the old hits and "More" tab.
    // openSeq: per-selection generation for the hit → History validation; bumped by a new
    // selection, a query edit and a new search so a slow earlier validation can never
    // switch teams after the user moved on.
    // morePending: serializes "More" pagination — one append in flight at a time, so the
    // same cursor can never be appended twice.
    dialog = { wrap, dismissed: false, field, status, results, more, query: "", continuation: null, searchSeq: 0, resultsSeq: 0, openSeq: 0, morePending: false, observer: null };

    // Escape closes and restores focus to the search action (design a11y).
    wrap.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    });
    // External dismissal (backdrop click / element removal) marks the dialog dismissed so
    // in-flight responses can never repaint it.
    const observer = new MutationObserver(() => {
      if (!document.body.contains(wrap) && dialog && dialog.wrap === wrap) {
        observer.disconnect();
        dialog.dismissed = true;
        gen++;
        dialog = null;
      }
    });
    dialog.observer = observer;
    observer.observe(document.body, { childList: true });

    let timer = null;
    field.addEventListener("input", () => {
      // Invalidate IMMEDIATELY (review fix): the debounced search starts 300 ms later,
      // but an in-flight search from the previous text, a pending hit validation and the
      // previous result rows must already be stale the moment the query changes.
      if (dialog && !dialog.dismissed) {
        dialog.searchSeq++;
        dialog.openSeq++;
        dialog.morePending = false; // the old cursor belongs to the superseded query
        // Previous clickable hits are inert NOW (replaced when the debounced search
        // settles); the paintHit event-generation guard also rejects queued/synthetic
        // clicks, because searchSeq no longer matches the hits' generation.
        for (const b of dialog.results.querySelectorAll(".ws-cs-hit")) b.disabled = true;
        dialog.more.disabled = true;
      }
      clearTimeout(timer);
      timer = setTimeout(() => void runSearch(field.value, myGen, false), 300); // debounced
    });
    field.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        clearTimeout(timer);
        void runSearch(field.value, myGen, false);
      }
    });
    more.addEventListener("click", () => {
      if (!dialog || dialog.dismissed || dialog.morePending) return;
      if (dialog.searchSeq !== dialog.resultsSeq) return; // results belong to a superseded query
      void runSearch(dialog.query, myGen, true);
    });
    status.textContent = tr("workspace.searchInstructions");
    field.focus();
  }

  async function runSearch(text, myGen, append) {
    const q = String(text ?? "").trim().slice(0, 200);
    if (!isLive(myGen)) return;
    if (append) {
      // Serialize "More" pagination: one append in flight per results generation, and
      // only for the results the user is still looking at (a cursor from a superseded
      // query must never be followed).
      if (dialog.morePending) return;
      if (dialog.searchSeq !== dialog.resultsSeq || !dialog.continuation) return;
    }
    // Per-search sequence: a newer query supersedes in-flight searches; "More" appends
    // ride the CURRENT search generation and are discarded if the query changes.
    const mySeq = append ? dialog.searchSeq : ++dialog.searchSeq;
    const appendCont = append ? dialog.continuation : null; // captured at call time
    if (!append) {
      dialog.openSeq++; // a new search supersedes a pending hit validation
      dialog.morePending = false; // ...and any pending append
      dialog.more.disabled = true;
      dialog.query = q;
      dialog.continuation = null;
      dialog.resultsSeq = 0; // old rows on screen belong to the superseded query
    } else {
      dialog.morePending = true;
      dialog.more.disabled = true;
    }
    let res;
    try {
      res = await app.api("/search/conversations", {
        method: "POST",
        body: { query: q, ...(append && appendCont ? { continuation: appendCont } : {}) },
      });
    } catch (err) {
      if (app.handleAuthError(err)) return;
      if (!isLive(myGen) || dialog.searchSeq !== mySeq) return;
      if (append) dialog.morePending = false;
      dialog.more.disabled = false;
      dialog.status.textContent = `⚠ ${err?.message ?? tr("common.requestFailed")}`;
      return;
    }
    if (!isLive(myGen) || dialog.searchSeq !== mySeq) return; // stale: a newer search or dismissal won
    if (append) dialog.morePending = false;
    if (res.unavailable) {
      dialog.status.textContent = tr("workspace.searchUnavailable");
      dialog.results.textContent = "";
      dialog.continuation = null;
      dialog.resultsSeq = mySeq;
      dialog.more.classList.add("ws-hidden");
      dialog.more.disabled = false;
      return;
    }
    if (res.instructions) {
      dialog.status.textContent = tr("workspace.searchInstructions");
      dialog.results.textContent = "";
      dialog.continuation = null;
      dialog.resultsSeq = mySeq;
      dialog.more.classList.add("ws-hidden");
      dialog.more.disabled = false;
      return;
    }
    if (!append) dialog.results.textContent = "";
    for (const r of res.results ?? []) dialog.results.append(paintHit(r, myGen, mySeq));
    dialog.continuation = res.continuation ?? null;
    dialog.resultsSeq = mySeq;
    dialog.more.disabled = false;
    const total = dialog.results.querySelectorAll(".ws-cs-hit").length;
    if (total === 0) {
      dialog.status.textContent = res.moreResults ? tr("workspace.searchMoreTeams") : tr("workspace.searchNoMatches");
    } else {
      const count = tr("workspace.searchCount", { count: total });
      dialog.status.textContent = res.moreResults ? `${count} · ${tr("workspace.searchMoreTeams")}` : count;
    }
    dialog.more.classList.toggle("ws-hidden", !res.moreResults);
  }

  function paintHit(r, myGen, hitsSeq) {
    const btn = el("button", { type: "button", class: "ws-cs-hit", "aria-label": tr("workspace.searchHitAria", { team: r.teamName }) });
    btn.append(
      el("strong", { class: "ws-cs-q", text: r.question }),
      el("span", { class: "ws-cs-meta", text: `${r.teamName} · #${r.seq} · ${formatDateTime(app.locale(), r.at, { dateStyle: "short", timeStyle: "short", timeZone: "UTC" })}` }),
    );
    btn.addEventListener("click", () => {
      // Event-generation guard: a hit from a superseded query is inert even if the click
      // was queued before the input handler disabled the buttons or dispatched
      // synthetically (disabled buttons still deliver dispatched events to listeners).
      if (!isLive(myGen) || dialog.searchSeq !== hitsSeq) return;
      void openHit(r, myGen, hitsSeq);
    });
    return btn;
  }

  async function openHit(r, myGen, hitsSeq) {
    if (!isLive(myGen) || dialog.searchSeq !== hitsSeq) return; // stale hit → never validate or switch
    // Selecting a hit supersedes any earlier pending selection: only the LATEST chosen
    // hit may switch teams. A pending validation is also stale when the query changes
    // (input bumps openSeq) or a new search starts.
    const myOpen = ++dialog.openSeq;
    const isCurrent = () => isLive(myGen) && dialog.openSeq === myOpen;
    // Validate against CURRENT state BEFORE switching: the exact retained turn must come
    // back from the destination team's bounded query page (same access/seal/retention
    // rules). Expired/unavailable → keep the current team and draft, show the notice.
    let rows;
    try {
      const page = await app.api(`/tenants/${encodeURIComponent(r.teamId)}/history/query`, {
        method: "POST",
        body: { query: "", beforeSeq: r.seq + 1, pageSize: 20 },
      });
      rows = page.results ?? [];
    } catch (err) {
      if (app.handleAuthError(err)) return;
      if (!isCurrent()) return; // stale: input changed, another hit was chosen, or closed
      dialog.status.textContent = tr("workspace.searchOpenFailed");
      return;
    }
    if (!isCurrent()) return; // stale: never switch teams for a superseded selection
    if (!rows.some((x) => x.seq === r.seq)) {
      dialog.status.textContent = tr("workspace.searchOpenFailed");
      return;
    }
    const team = (app.state.teams ?? []).find((t) => t.tenantId === r.teamId) ?? { tenantId: r.teamId, name: r.teamName };
    close(false);
    app.selectTeam(team);
    app.hooks.openHistoryTurn?.(r.seq); // artifacts jumps History to the saved turn's page
  }
}
