// Modular workspace shell (2026-12-19 UI design, Stage 2 vertical slices): layout, locale,
// theme, shared state, view scopes and the boot pipeline. Feature modules (teams, chat,
// artifacts, account) own their DOM listeners and async lifetime. The user bundle carries
// NO Atlas/console entry. Legacy parity: unknown/deep-link targets resolve against fresh
// authorization (teams-loaded list); expired sessions route to /login.

import { apiFetch, RequestError } from "./request.js";
import { createAbortRegistry, createPollManager, createViewScope } from "./scope.js";
import { applyTheme, clearPrivate, getPref, initialTheme, setPref } from "./prefs.js";
import { detectLocale, fillLanguageSelect, makeT, normalizeLocale, readLocale, setDocumentLocale, writeLocale } from "../i18n.js";
import { el, showModal } from "./dom.js";
import { mountTeams } from "./teams.js";
import { mountChat } from "./chat.js";
import { mountArtifacts } from "./artifacts.js";
import { mountAccount } from "./account.js";
import { mountTeamSwitcher } from "../team-switcher.js";
import { mountAppearance } from "./appearance.js";
import { actionIcon } from "./icons.js";
import { mountHomeSearch } from "./home-search.js";

const TEAM_HASH_RE = /^#\/team\/([A-Za-z0-9._-]+)$/;

export function mountWorkspace({ root, storage = localStorage, doc = document, fetchImpl = fetch } = {}) {
  let locale = detectLocale(typeof navigator !== "undefined" ? navigator.languages ?? [navigator.language] : ["en"], readLocale(storage));
  setDocumentLocale(doc, locale);
  applyTheme(doc.documentElement, initialTheme(storage, false));

  const scope = createViewScope();
  const aborts = createAbortRegistry();
  const polls = createPollManager();
  const rerenders = new Set();

  const app = {
    doc,
    storage,
    scope,
    aborts,
    polls,
    state: { me: null, teams: [], teamsLoaded: false, currentTenantId: "", health: null },
    tr: (key, vars) => makeT(locale)(key, vars),
    locale: () => locale,
    setLocale(code) {
      locale = normalizeLocale(code) ?? "en";
      writeLocale(storage, locale);
      setDocumentLocale(doc, locale);
      paintChrome();
      for (const fn of rerenders) {
        try {
          fn();
        } catch {
          /* one feature render must not break the shell */
        }
      }
    },
    api: (path, opts = {}) => apiFetch(path, { fetchImpl, ...opts }),
    /** Raw fetch for SSE streams (no JSON parsing; CSRF header is added by the caller). */
    fetchRaw: (path, opts = {}) => fetchImpl(path, { credentials: "same-origin", ...opts }),
    showModal: (opts) => showModal(opts),
    /** Modules register a re-render callback (locale switch) and get an unsubscribe. */
    onRerender(fn) {
      rerenders.add(fn);
      return () => rerenders.delete(fn);
    },
    hooks: {},
    say(message) {
      statusEl.textContent = message;
    },
    /** Session expiry / signed-out transition: clear scoped client state, route to login. */
    handleAuthError(err) {
      if (err instanceof RequestError && (err.authExpired || err.status === 401)) {
        signOutLocal();
        doc.location.assign("/login");
        return true;
      }
      return false;
    },
  };

  // ── layout ────────────────────────────────────────────────────────────────
  root.textContent = "";
  root.style.display = "grid";
  const sidebar = el("aside", { class: "ws-sidebar", "aria-label": "Teams" });
  const main = el("section", { class: "ws-main" });
  const artifacts = el("aside", { class: "ws-artifacts", "aria-label": "Artifacts" });
  const statusEl = el("div", { class: "ws-note", role: "status", "aria-live": "polite", style: "position:fixed; left:14px; bottom:8px;" });
  // Stale-tab guard (legacy parity): a redeployed gateway bumps /health.webBuild;
  // an already-open modular tab offers reload instead of keeping old ES modules
  // (which may lack newly deployed composer/attachment controls) until a hard refresh.
  const updateChip = el("button", { class: "ws-update-chip ws-hidden", type: "button" });
  updateChip.addEventListener("click", () => doc.defaultView?.location.reload());
  doc.body?.append(updateChip);

  const brand = el("div", { class: "brand" }, el("span", { class: "accent" }));
  const teamsRegion = el("div", { class: "ws-region" });
  const authRegion = el("div", { class: "ws-auth" });
  sidebar.append(teamsRegion, authRegion);
  function addResize(panel, side) {
    const key = `panel-width-${side}`;
    const variable = side === "left" ? "--sidebar-w" : "--artifacts-w";
    const handle = el("div", { class: "ws-resize", role: "separator", tabindex: "0", "aria-orientation": "vertical", "aria-label": side === "left" ? "Resize teams sidebar" : "Resize artifacts sidebar", "aria-valuemin": "180", "aria-valuemax": "480" });
    function setWidth(value) {
      const max = Math.max(180, Math.min(480, Math.floor((doc.defaultView?.innerWidth ?? 1200) * 0.4)));
      const width = Math.max(180, Math.min(max, Math.round(value)));
      root.style.setProperty(variable, `${width}px`);
      handle.setAttribute("aria-valuenow", String(width));
      setPref(storage, key, String(width));
    }
    const saved = Number(getPref(storage, key, side === "left" ? "245" : "305"));
    setWidth(Number.isFinite(saved) && saved > 0 ? saved : (side === "left" ? 245 : 305));
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      const start = event.clientX, width = panel.getBoundingClientRect().width;
      const move = (e) => setWidth(width + (side === "left" ? 1 : -1) * (e.clientX - start));
      const finish = () => { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", finish); handle.removeEventListener("pointercancel", finish); };
      handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", finish); handle.addEventListener("pointercancel", finish);
    });
    handle.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const delta = event.key === "ArrowRight" ? 10 : -10;
      setWidth(panel.getBoundingClientRect().width + (side === "left" ? delta : -delta));
    });
    panel.append(handle);
  }
  addResize(sidebar, "left");
  addResize(artifacts, "right");

  const pnameEl = el("span", { class: "pname grow" });
  const collapseLeftBtn = el("button", { class: "ws-btn icon", type: "button", onclick: () => togglePanel(sidebar) });
  const langSel = el("select", { class: "langSel", "aria-label": "Language" });
  // Theme toggle: visible localized label + sun/moon pictogram; pressed = dark theme.
  const themeBtn = el("button", { class: "ws-btn ws-theme-btn", type: "button", onclick: () => toggleTheme() });
  const collapseRightBtn = el("button", { class: "ws-btn", type: "button", onclick: () => togglePanel(artifacts) });
  const switcherBtn = el("button", { class: "ws-btn", type: "button", "aria-keyshortcuts": "Control+K Meta+K" });
  // Home conversation search: a named action in the workspace header (home-conversation-
  // search design) — the discoverable entry for finding a saved question from home.
  const searchBtn = el("button", { class: "ws-btn ws-search-btn", type: "button" });
  // Settings-profile design: the account settings dialog reads/writes the SAME browser
  // preferences as the topbar controls (one module owns the storage keys). The topbar
  // Theme button's pictogram + aria-pressed is repainted by the appearance module's
  // onThemeChange notification — fired from apply() on EVERY effective theme change, so
  // the Appearance-panel selector and OS prefers-color-scheme changes are covered too
  // (not only app.appearance.setTheme).
  const appearance = mountAppearance({ doc, storage, tr: app.tr, onThemeChange: () => paintThemeBtn() });
  app.appearance = appearance;
  const topbar = el("header", { class: "ws-topbar" }, brand, searchBtn, switcherBtn, collapseLeftBtn, langSel, themeBtn, appearance.element, collapseRightBtn);
  const header = el("header", { class: "ws-header" }, pnameEl);

  const chatRegion = el("div", { class: "ws-region" });
  const artifactsRegion = el("div", { class: "ws-region" });
  main.append(header, chatRegion);
  artifacts.append(artifactsRegion);
  root.append(topbar, sidebar, main, artifacts, statusEl);

  function paintChrome() {
    const tr = app.tr;
    brand.textContent = "";
    brand.append(el("span", { text: tr("workspace.brand") }), " ", el("span", { class: "accent", text: tr("workspace.brandAccent") }));
    const gapView = sidebar.classList.contains("ws-collapsed");
    collapseLeftBtn.textContent = "☰";
    collapseLeftBtn.title = tr("workspace.collapseLeft");
    collapseLeftBtn.setAttribute("aria-label", tr("workspace.collapseLeft"));
    collapseLeftBtn.setAttribute("aria-expanded", String(!gapView));
    switcherBtn.textContent = tr("workspace.switcherButtonTitle");
    updateChip.textContent = tr("workspace.updateAvailable");
    appearance.paint(); // applies the resolved theme and notifies paintThemeBtn
    collapseRightBtn.textContent = tr("workspace.artifacts");
    langSel.setAttribute("aria-label", tr("common.language"));
    fillLanguageSelect(langSel, locale, doc);
    doc.title = tr("workspace.brand") + " · " + tr("workspace.brandAccent");
  }
  langSel.addEventListener("change", () => app.setLocale(langSel.value));

  function paintThemeBtn() {
    const tr = app.tr;
    const dark = doc.documentElement.dataset.theme === "dark";
    themeBtn.textContent = "";
    themeBtn.append(actionIcon(dark ? "moon" : "sun"), el("span", { class: "ws-theme-label", text: tr("workspace.themeLabel") }));
    // Accessible name = the visible localized text; state via aria-pressed (true = dark).
    themeBtn.setAttribute("aria-label", tr("workspace.themeLabel"));
    themeBtn.setAttribute("aria-pressed", dark ? "true" : "false");
    themeBtn.title = tr("workspace.themeTitle");
  }
  function toggleTheme() {
    const next = doc.documentElement.dataset.theme === "light" ? "dark" : "light";
    appearance.setTheme(next); // apply() → onThemeChange → paintThemeBtn
  }
  function togglePanel(panel) {
    const collapsed = panel.classList.toggle("ws-collapsed");
    const key = panel === sidebar ? "collapse-left" : "collapse-right";
    setPref(storage, key, collapsed ? "1" : "0");
  }
  if (getPref(storage, "collapse-left", "0") === "1") sidebar.classList.add("ws-collapsed");
  if (getPref(storage, "collapse-right", "0") === "1") artifacts.classList.add("ws-collapsed");

  // ── auth + team selection ─────────────────────────────────────────────────
  function signOutLocal() {
    app.voice?.stop?.();
    polls.stopAll();
    aborts.abortAll();
    scope.invalidateAll();
    clearPrivate(storage);
    app.state.teams = [];
    app.state.teamsLoaded = false;
    app.state.currentTenantId = "";
  }
  app.signOut = async () => {
    try {
      await app.api("/auth/logout", { method: "POST" });
    } catch {
      /* local reset regardless */
    }
    signOutLocal();
    doc.location.assign("/login");
  };
  app.selectTeam = (team) => {
    if (!team) {
      // Empty authorized list (or nothing resolvable): clear the stale selection instead
      // of ignoring it. The chat hook parks the view (transcript, composer controls);
      // the hash is replaced with the plain path — replaceState fires no hashchange, so
      // no repopulation loop, and late/superseded responses stay scope-guarded.
      app.state.currentTenantId = "";
      try {
        const loc = doc.defaultView.location;
        doc.defaultView.history.replaceState(null, "", loc.pathname + loc.search);
      } catch {
        /* history unavailable */
      }
      app.hooks.teamSelected?.(null);
      return;
    }
    app.state.currentTenantId = team.tenantId;
    try {
      doc.defaultView.history.replaceState(null, "", `#/team/${encodeURIComponent(team.tenantId)}`);
    } catch {
      /* history unavailable */
    }
    app.hooks.teamSelected?.(team);
  };
  app.teamById = (id) => app.state.teams.find((t) => t.tenantId === id) ?? null;
  app.teamResolved = (id) => {
    // Deep link against fresh authorization: unknown ids resolve to null (UI falls back
    // to the most recent accessible team without revealing whether the id exists).
    return app.teamById(id);
  };

  app.loadTeams = async () => {
    const gen = scope.begin("teams");
    const ctl = aborts.acquire("teams");
    try {
      const body = await app.api("/tenants?mine=1", { signal: ctl.signal });
      if (!scope.isCurrent("teams", gen)) return;
      app.state.teams = (body.tenants ?? []).slice().reverse();
      app.state.teamsLoaded = true;
      app.hooks.teamsLoaded?.();
      // Deep link first (resolved against the freshly authorized list), else most recent.
      const m = TEAM_HASH_RE.exec(doc.location.hash || "");
      const linked = m ? app.teamResolved(decodeURIComponent(m[1])) : null;
      if (!app.state.currentTenantId || !app.teamById(app.state.currentTenantId)) {
        app.selectTeam(linked ?? app.state.teams[0] ?? null);
      } else {
        // Data refresh only: do NOT replay teamSelected here — that rebuilds the chat log
        // from history and would wipe the live turn (e.g. a "Stopped" state) after every send.
        app.hooks.teamsRefreshed?.(app.teamById(app.state.currentTenantId));
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
      if (!scope.isCurrent("teams", gen)) return;
      if (app.handleAuthError(err)) return;
      app.say(app.tr("common.requestFailed"));
    }
  };

  doc.defaultView?.addEventListener("hashchange", () => {
    const m = TEAM_HASH_RE.exec(doc.location.hash || "");
    const team = m ? app.teamResolved(decodeURIComponent(m[1])) : null;
    if (team && team.tenantId !== app.state.currentTenantId) app.selectTeam(team);
  });

  // ── boot ──────────────────────────────────────────────────────────────────
  paintChrome();
  (async () => {
    try {
      app.state.health = await app.api("/health");
    } catch {
      app.state.health = {};
    }
    const bootWebBuild = Number(app.state.health?.webBuild ?? 0);
    if (bootWebBuild && doc.defaultView?.setInterval) {
      const timer = doc.defaultView.setInterval(async () => {
        try {
          const health = await app.api("/health");
          const build = Number(health?.webBuild ?? 0);
          if (build && build !== bootWebBuild) updateChip.classList.remove("ws-hidden");
        } catch {
          /* server briefly down — keep polling */
        }
      }, 60_000);
      if (typeof timer === "object" && timer && "unref" in timer) timer.unref?.();
    }
    try {
      const me = await app.api("/auth/me");
      app.state.me = me.user ?? null;
    } catch {
      app.state.me = null;
    }
    if (app.state.health?.loginRequired && !app.state.me) {
      const link = el("p", {}, el("a", { href: "/login", text: app.tr("workspace.goSignIn") }));
      main.append(el("div", { class: "ws-empty" }, el("b", { text: app.tr("workspace.notSignedIn") }), link));
      return;
    }
    if (app.state.me?.mustChangePassword || app.state.me?.passwordSetRequired) {
      // The forced-change dialog is part of the account slice; legacy handles the
      // rotation prompt equally — keep the reminder visible until the user rotates.
      app.say(app.tr("workspace.forcePasswordDefaultHint"));
    }
    mountTeams(app, teamsRegion);
    mountChat(app, chatRegion, pnameEl);
    mountArtifacts(app, artifactsRegion);
    mountAccount(app, authRegion);
    mountHomeSearch(app, searchBtn);
    await app.loadTeams();
    const switcher = mountTeamSwitcher({
      principal: app.state.me?.loginId ?? "anonymous",
      getTeams: () => app.state.teams,
      onSearch: async (query) => (await app.api(`/tenants?mine=1&q=${encodeURIComponent(query)}`)).tenants ?? [],
      onSelect: (team) => app.selectTeam(team),
      tr: app.tr,
      getLocale: app.locale,
      storage,
      doc,
    });
    switcherBtn.addEventListener("click", () => switcher.open());
  })();

  return {
    debug: () => ({ ...app.state, locale, polls: polls.activeKeys() }),
  };
}
