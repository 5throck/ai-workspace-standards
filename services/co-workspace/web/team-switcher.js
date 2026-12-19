// Team switcher (2026-12-19 co-workspace UI design, §User experience "Team switcher"):
// a Cmd/Ctrl-K command palette for the WORKSPACE entry point — ordinary users and
// shared-team members. It carries NO Atlas or console entry (the user bundle must contain
// no Atlas routes — design §"Browser architecture").
//
// Contract (design + fix round 1 review item 10):
//   - lists ONLY the teams the user can access (the caller passes the already-authorized
//     list; server-side ?q= search narrows when typing);
//   - PINNED TEAMS ARE PER PRINCIPAL — the pin key carries an opaque principal id, never
//     an email, so pins never leak across accounts on a shared browser;
//   - ordering: pinned teams first then most recent (default), or a plain "recent" order
//     via the palette's order toggle;
//   - large lists are WINDOWED: at most WINDOW_SIZE rows render per frame with a count
//     footer — typing narrows via server-backed search instead of rendering thousands;
//   - opens as a Cmd/Ctrl-K command palette with full keyboard navigation (↑↓ move,
//     Enter select, Esc close, Ctrl/Cmd-K toggles) and a FOCUS TRAP that restores focus
//     to the opener on close;
//   - ARIA combobox: the input is role=combobox with aria-activedescendant pointing at the
//     selected role=option element (aria-selected lives ON the option, not a nested button);
//   - switch is OPTIMISTIC: the shell updates at once (onSelect), data renders only after
//     the authorized response for that team arrives (the caller's own load path);
//   - empty results distinguish an EMPTY ACCOUNT from a SEARCH with no matches;
//   - status chips (provisioning / ready / failed) ride every row.
// Pure pieces (filter/sort/window/avatar/labels) are exported for unit tests; the DOM
// wiring is browser-only. Served at /team-switcher.js.

import { collatorFor, makeT } from "./i18n.js";

const PIN_KEY_BASE = "gw-pinned-teams";
export const WINDOW_SIZE = 100;

// ── Pure helpers (unit-tested) ───────────────────────────────────────────────

/** The per-principal pin key: opaque principal id — never an email. */
export function pinKeyFor(principal) {
  return `${PIN_KEY_BASE}:${String(principal ?? "anonymous")}`;
}

/** Initials for the avatar: up to two characters from the display name. */
export function initialsOf(name) {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** Display name with the legacy untitled rule (never exposes raw tenant ids). */
export function switcherDisplayName(t, tr = makeT("en")) {
  return t.name || (t.status === "failed" ? tr("teams.failedTeam") : tr("teams.newTeam"));
}

/** Status chip label + severity for a team row (text always; color reinforces). */
export function switcherStatus(t, tr = makeT("en")) {
  if (t.status === "provisioning") return { label: tr("switcher.chipProvisioning"), kind: "warn" };
  if (t.status === "failed") return { label: tr("switcher.chipFailed"), kind: "danger" };
  return { label: tr("switcher.chipReady"), kind: "ok" };
}

/**
 * Ordering (fix round 1 review item 10): order="pinned-first" (default) pins first then
 * most recent; order="recent" is plain recency. Both end in tenantId for stability.
 */
export function sortSwitcherTeams(teams, pinnedIds, order = "pinned-first", locale = "en") {
  const pinned = new Set(pinnedIds);
  const collator = collatorFor(locale);
  return [...teams].sort((a, b) => {
    if (order === "pinned-first") {
      const pa = pinned.has(a.tenantId) ? 0 : 1;
      const pb = pinned.has(b.tenantId) ? 0 : 1;
      if (pa !== pb) return pa - pb;
    }
    const ta = Date.parse(a.createdAt ?? "") || 0;
    const tb = Date.parse(b.createdAt ?? "") || 0;
    return tb - ta || collator.compare(String(a.tenantId), String(b.tenantId));
  });
}

/** Windowing: one page of the (stably sorted) rows — rows[start .. start+WINDOW_SIZE).
 * The palette renders page 0 and narrows by typing; the start parameter is the seam for
 * scroll-paging larger lists without re-sorting (design: paginate/virtualize large lists). */
export function visibleWindow(rows, start = 0) {
  return rows.slice(Math.max(0, start), Math.max(0, start) + WINDOW_SIZE);
}

/** Empty-state text: empty account vs search with no matches (design requirement). */
export function switcherEmptyText(teamsCount, query, tr = makeT("en")) {
  if (teamsCount === 0) return tr("teams.emptyAccount");
  return tr("teams.noMatches", { query });
}

export function loadPins(storage, principal) {
  try {
    const raw = JSON.parse(storage.getItem(pinKeyFor(principal)) || "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function savePins(storage, principal, ids) {
  try {
    storage.setItem(pinKeyFor(principal), JSON.stringify([...new Set(ids)].slice(0, 20)));
  } catch {
    /* private mode — pins stay session-local */
  }
}

// ── DOM wiring ───────────────────────────────────────────────────────────────

/**
 * Mount the switcher. Options:
 *   principal  the signed-in principal's opaque id — scopes pinned teams (REQUIRED for
 *              per-principal pins; falls back to "anonymous" only in tests);
 *   getTeams   () => teams currently known to the app (already authorized);
 *   onSearch   (q) => Promise<teams> — server-backed search (the /tenants?q= contract);
 *   onSelect   (team) => void — OPTIMISTIC switch callback;
 *   storage    (default localStorage), doc (default document).
 * Returns { open, close, destroy }.
 */
export function mountTeamSwitcher({ principal, getTeams, onSearch, onSelect, tr: trOpt, getLocale = () => "en", storage = localStorage, doc = document } = {}) {
  // Translator (web/i18n.js); defaults to English so the module stays standalone.
  const tr = trOpt ?? makeT("en");
  let overlay = null;
  let input = null;
  let listEl = null;
  let footer = null;
  let orderBtn = null;
  let rows = [];
  let activeIndex = 0;
  let searchSeq = 0;
  let order = "pinned-first";
  let opener = null; // focus restore target (fix round 1 review item 10)

  function ensureOverlay() {
    if (overlay) return;
    overlay = doc.createElement("div");
    overlay.className = "tsw-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", tr("switcher.aria"));
    const box = doc.createElement("div");
    box.className = "tsw-box";
    const header = doc.createElement("div");
    header.className = "tsw-header";
    input = doc.createElement("input");
    input.type = "search";
    input.className = "tsw-input";
    input.placeholder = tr("switcher.placeholder");
    // ARIA combobox pattern (fix round 1 review item 10): aria-selected lives on the
    // role=option element; the input points at it via aria-activedescendant.
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-label", tr("switcher.searchAria"));
    orderBtn = doc.createElement("button");
    orderBtn.type = "button";
    orderBtn.className = "tsw-order";
    orderBtn.addEventListener("click", () => {
      order = order === "pinned-first" ? "recent" : "pinned-first";
      paintOrder();
      void refresh(input?.value ?? "");
    });
    header.append(input, orderBtn);
    listEl = doc.createElement("ul");
    listEl.className = "tsw-list";
    listEl.setAttribute("role", "listbox");
    listEl.id = "tsw-listbox";
    input.setAttribute("aria-controls", "tsw-listbox");
    footer = doc.createElement("div");
    footer.className = "tsw-hint";
    footer.textContent = tr("switcher.hint"); // translated once; the palette language is page-level
    box.append(header, listEl, footer);
    overlay.append(box);
    overlay.addEventListener("mousedown", (e) => {
      if (e.target === overlay) close();
    });
    doc.body.appendChild(overlay);
    input.addEventListener("input", () => void refresh(input.value));
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        move(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        move(-1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const row = rows[activeIndex];
        if (row) {
          close();
          onSelect?.(row.team);
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        const row = rows[activeIndex];
        if (row) togglePin(row.team.tenantId);
      } else if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    });
    // Focus trap (fix round 1 review item 10): Tab cycles inside the dialog.
    overlay.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      // Row buttons carry tabindex=-1 (roving selection via aria-activedescendant) — the
      // trap cycles only the intentionally-tabbable controls (input + order toggle).
      const focusables = [...overlay.querySelectorAll("input, button:not([disabled])")].filter(
        (el) => el.tabIndex >= 0,
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && doc.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && doc.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
  }

  function paintOrder() {
    orderBtn.textContent = order === "pinned-first" ? tr("switcher.orderPinned") : tr("switcher.orderRecent");
    orderBtn.setAttribute("aria-label", order === "pinned-first" ? tr("switcher.orderAriaPinned") : tr("switcher.orderAriaRecent"));
  }

  function pinnedIds() {
    return loadPins(storage, principal);
  }

  function togglePin(tenantId) {
    const pins = pinnedIds();
    const next = pins.includes(tenantId) ? pins.filter((p) => p !== tenantId) : [...pins, tenantId];
    savePins(storage, principal, next);
    void refresh(input?.value ?? "");
  }

  function chip(t) {
    const s = switcherStatus(t, tr);
    const chipEl = doc.createElement("span");
    chipEl.className = "tsw-chip";
    chipEl.dataset.kind = s.kind;
    chipEl.textContent = s.label;
    return chipEl;
  }

  function renderRows(teams, query) {
    listEl.textContent = "";
    rows = [];
    const ordered = sortSwitcherTeams(teams, pinnedIds(), order, getLocale());
    const shown = visibleWindow(ordered);
    if (ordered.length === 0) {
      const empty = doc.createElement("li");
      empty.className = "tsw-empty";
      empty.textContent = switcherEmptyText(getTeams?.().length ?? 0, query, tr);
      listEl.append(empty);
      syncActiveDescendant();
      return;
    }
    shown.forEach((t, i) => {
      const li = doc.createElement("li");
      li.className = "tsw-option";
      li.id = `tsw-opt-${i}`;
      li.setAttribute("role", "option"); // aria-selected lives HERE (the option itself)
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "tsw-row";
      btn.tabIndex = -1; // roving selection via aria-activedescendant, not tab stops
      const avatar = doc.createElement("span");
      avatar.className = "tsw-avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = initialsOf(switcherDisplayName(t, tr));
      const name = doc.createElement("span");
      name.className = "tsw-name";
      name.textContent = switcherDisplayName(t, tr);
      const meta = doc.createElement("span");
      meta.className = "tsw-meta";
      meta.textContent = `${pinnedIds().includes(t.tenantId) ? "📌 " : ""}${t.variant}${t.teamKind === "shared" ? ` · ${tr("teams.shared")}` : ""}`;
      btn.append(avatar, name, chip(t), meta);
      btn.addEventListener("click", () => {
        close();
        onSelect?.(t);
      });
      li.append(btn);
      listEl.append(li);
      rows.push({ team: t, el: li, btn });
    });
    if (ordered.length > shown.length) {
      const more = doc.createElement("li");
      more.className = "tsw-empty";
      more.textContent = tr("switcher.showing", { shown: shown.length, total: ordered.length });
      listEl.append(more);
    }
    activeIndex = 0;
    paintActive();
  }

  function syncActiveDescendant() {
    const current = rows[activeIndex];
    if (current) {
      input?.setAttribute("aria-activedescendant", current.el.id);
      input?.setAttribute("aria-expanded", "true");
    } else {
      input?.removeAttribute("aria-activedescendant");
    }
  }

  function paintActive() {
    rows.forEach((r, i) => {
      r.el.classList.toggle("active", i === activeIndex);
      r.el.setAttribute("aria-selected", i === activeIndex ? "true" : "false");
    });
    const current = rows[activeIndex];
    current?.btn.scrollIntoView({ block: "nearest" });
    syncActiveDescendant();
  }

  function move(delta) {
    if (rows.length === 0) return;
    activeIndex = (activeIndex + delta + rows.length) % rows.length;
    paintActive();
  }

  async function refresh(queryRaw) {
    const query = String(queryRaw ?? "").trim();
    const seq = ++searchSeq;
    let teams;
    if (query && onSearch) {
      try {
        teams = await onSearch(query);
      } catch {
        teams = [];
      }
    } else {
      teams = getTeams?.() ?? [];
    }
    if (seq !== searchSeq || !overlay) return; // superseded or closed
    renderRows(teams, query);
  }

  function open() {
    ensureOverlay();
    opener = doc.activeElement instanceof doc.defaultView.Element ? doc.activeElement : null;
    overlay.classList.add("open");
    paintOrder();
    void refresh("");
    input?.focus();
  }

  function close() {
    if (!overlay) return;
    overlay.classList.remove("open");
    searchSeq += 1; // in-flight searches must not paint a closed palette
    // Focus restore (fix round 1 review item 10): back to the opener.
    if (opener && doc.contains(opener)) opener.focus();
    opener = null;
  }

  function destroy() {
    overlay?.remove();
    overlay = null;
    doc.removeEventListener("keydown", onGlobalKey, true);
  }

  function onGlobalKey(e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
      e.preventDefault();
      if (overlay && overlay.classList.contains("open")) close();
      else open();
    }
  }

  doc.addEventListener("keydown", onGlobalKey, true);

  return { open, close, destroy };
}
