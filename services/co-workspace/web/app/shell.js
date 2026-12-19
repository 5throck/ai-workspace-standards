// Atlas app shell — the ADMINISTRATOR's team index and hub-and-spoke Explore (2026-12-19
// co-workspace UI design, §"Admin-only access" + §"Atlas hub and spoke navigation").
// Mounted ONLY from the admin entry point (/admin/atlas); the server gates every request
// before this code runs, and this client adds the client-side half of the contract:
//   - every read goes through the shared request client (CSRF marker, structured errors,
//     auth-expiry detection);
//   - reads are guarded by view-generation scopes — a delayed response for Team A cannot
//     paint Team B, and obsolete reads are aborted;
//   - a uniform 403 (revoked admin, stale entitlement version) or a 401 clears selections,
//     scoped caches and retained deep links, notifies other tabs via BroadcastChannel
//     (storage-event fallback), and RETURNS TO THE WORKSPACE — the design's client-side
//     revocation behavior;
//   - the entitlement version from each response is tracked; a change invalidates cursors
//     and cached data before the next render.
// Chat stays in the workspace destinations; the path between them is explicit.

import { apiFetch, RequestError } from "./request.js";
import { createAbortRegistry, createPollManager, createViewScope } from "./scope.js";
import { applyTheme, clearPrivate, getPref, initialTheme, setPref } from "./prefs.js";
import { downloadAsFile } from "./downloads.js";
import { teamsView, teamView, teamUnavailableView, exploreView, usersView, userLensView, delegationView } from "./views.js";
import {
  detectLocale,
  fillLanguageSelect,
  formatDateTime,
  makeT,
  normalizeLocale,
  readLocale,
  setDocumentLocale,
  writeLocale,
} from "./i18n.js";

const ATLAS_API = "/admin/atlas";
const TEAM_RE = /^#\/team\/([A-Za-z0-9._-]+)(\/explore)?$/;
const WORKSPACE_URL = "/";

export function mountShell({ root, storage = localStorage, doc = document } = {}) {
  // ── locale (다국어 지원): stored choice > browser language > en; page-level switch in
  // the nav re-renders the current view through this translator. ──
  const browserLangs = typeof navigator !== "undefined" ? navigator.languages ?? [navigator.language] : ["en"];
  let locale = detectLocale(browserLangs, readLocale(storage));
  const tr = (key, vars) => makeT(locale)(key, vars);
  setDocumentLocale(doc, locale);

  // ── shared state (scoped per design: keyed by principal where it caches data) ──
  let me = null;
  let entitlementVersion = null;
  let teams = [];
  let teamsLoaded = false;
  const scope = createViewScope();
  const aborts = createAbortRegistry();
  const polls = createPollManager();
  let lastPrincipal = null;
  let revoked = false;
  let bootEntitlementVersion = null;
  const REVOCATION_POLL_MS = 5000; // design: within 5 seconds of a revocation
  let revocationTimer = null;

  // ── theme (a UI preference — persists across sessions, not privileged) ──
  applyTheme(doc.documentElement, initialTheme(storage, false));

  // ── static chrome: nav + status region ──
  root.textContent = "";
  const statusRegion = doc.createElement("div");
  statusRegion.className = "atlas-status";
  statusRegion.setAttribute("role", "status");
  statusRegion.setAttribute("aria-live", "polite");
  const nav = buildNav();
  const main = doc.createElement("main");
  main.className = "atlas-main";
  root.classList.add("atlas-shell");
  root.append(nav, main, statusRegion);

  function say(message) {
    statusRegion.textContent = message;
  }

  // ── revocation contract (design §"Admin-only access" ¶5): close views, clear
  // selections/caches/deep links, notify other tabs, return to the workspace. ──
  function leaveForRevocation(reason) {
    if (revoked) return;
    revoked = true;
    if (revocationTimer) {
      clearInterval(revocationTimer);
      revocationTimer = null;
    }
    resetScopedState();
    try {
      localStorage.setItem("gwa.entitlement-lost", String(Date.now()));
      const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("atlas-entitlement") : null;
      channel?.postMessage({ type: "revoked", at: Date.now() });
      channel?.close();
    } catch {
      /* storage/broadcast unavailable — this tab still leaves */
    }
    say(reason);
    // The workspace is the destination for a revoked admin (design: "returns to the
    // workspace"); a signed-out session goes through sign-in instead.
    location.assign(WORKSPACE_URL);
  }

  // Other tabs follow the same path on a BroadcastChannel message or a storage fallback.
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel("atlas-entitlement");
      channel.onmessage = () => leaveForRevocation(tr("atlas.accessChangedOtherTab"));
    }
  } catch {
    /* no BroadcastChannel — the storage event fallback below */
  }
  doc.addEventListener("storage", (e) => {
    if (e.key === "gwa.entitlement-lost" && !revoked) {
      leaveForRevocation(tr("atlas.accessChangedOtherTab"));
    }
  });

  // ── ≤5s self-close poll (fix round 1, review item 2): an idle revoked admin's Atlas
  // tab clears content, selection and caches and returns to the workspace within 5
  // seconds — without waiting for its next data fetch or another tab's broadcast. ──
  function startRevocationPoll() {
    if (revocationTimer) return;
    revocationTimer = setInterval(() => {
      if (revoked) return;
      void (async () => {
        try {
          const body = await apiFetch("/auth/me", { fetchImpl: fetch });
          const user = body.user ?? null;
          const version = typeof body.entitlementVersion === "number" ? body.entitlementVersion : null;
          if (!user || user.role !== "admin") {
            leaveForRevocation(tr("atlas.revokedReturn"));
            return;
          }
          if (bootEntitlementVersion !== null && version !== null && version !== bootEntitlementVersion) {
            leaveForRevocation(tr("atlas.accessChangedReturn"));
            return;
          }
        } catch (err) {
          if (err instanceof RequestError && err.authExpired) {
            leaveForRevocation(tr("atlas.signedOutReturn"));
          }
          // A transient network error is not a revocation — keep polling.
        }
      })();
    }, REVOCATION_POLL_MS);
  }

  function buildNav() {
    const n = doc.createElement("nav");
    n.className = "atlas-nav";
    const brand = doc.createElement("div");
    brand.className = "brand";
    const teamsLink = doc.createElement("a");
    teamsLink.href = "#/teams";
    const usersLink = doc.createElement("a");
    usersLink.href = "#/users";
    const delegationLink = doc.createElement("a");
    delegationLink.href = "#/delegation";
    const consoleLink = doc.createElement("a");
    consoleLink.href = "/admin";
    const chatLink = doc.createElement("a");
    chatLink.href = "/";
    const themeBtn = doc.createElement("button");
    themeBtn.type = "button";
    themeBtn.className = "atlas-btn";
    themeBtn.addEventListener("click", () => {
      const next = doc.documentElement.dataset.theme === "light" ? "dark" : "light";
      applyTheme(doc.documentElement, next);
      setPref(storage, "theme", next);
    });
    // Language picker (다국어 지원): persists the browser preference and re-renders.
    const langSel = doc.createElement("select");
    langSel.className = "atlas-btn atlas-lang";
    langSel.setAttribute("aria-label", tr("common.language"));
    langSel.addEventListener("change", () => {
      locale = normalizeLocale(langSel.value) ?? "en";
      writeLocale(storage, locale);
      setDocumentLocale(doc, locale);
      paintNav();
      route();
    });
    const authBox = doc.createElement("div");
    authBox.className = "atlas-auth";
    n.append(brand, teamsLink, usersLink, delegationLink, consoleLink, chatLink, themeBtn, langSel, authBox);
    function paintNav() {
      n.setAttribute("aria-label", tr("atlas.navAria"));
      brand.textContent = tr("atlas.brand");
      teamsLink.textContent = tr("atlas.navTeams");
      usersLink.textContent = tr("atlas.navUsers");
      delegationLink.textContent = tr("atlas.navDelegation");
      consoleLink.textContent = tr("atlas.navConsole");
      chatLink.textContent = tr("atlas.navWorkspace");
      themeBtn.textContent = tr("atlas.theme");
      fillLanguageSelect(langSel, locale, doc);
    }
    n.refreshAuth = () => {
      authBox.textContent = "";
      if (me) {
        const who = doc.createElement("span");
        who.className = "meta";
        who.textContent = `${me.name} · ${tr("atlas.adminMode")}`;
        const out = doc.createElement("button");
        out.type = "button";
        out.className = "atlas-btn";
        out.textContent = tr("atlas.signOut");
        out.addEventListener("click", () => void signOut());
        authBox.append(who, out);
      }
    };
    n.repaint = paintNav;
    paintNav();
    n.refreshAuth();
    return n;
  }

  // ── data loads (all scoped + abortable) ──
  async function loadTeams() {
    const gen = scope.begin("teams");
    const ctl = aborts.acquire("teams");
    try {
      const body = await apiFetch(`${ATLAS_API}/teams`, { fetchImpl: fetch, signal: ctl.signal });
      if (!scope.isCurrent("teams", gen)) return; // superseded — never paint stale
      trackEntitlementVersion(body.entitlementVersion);
      teams = body.teams ?? [];
      teamsLoaded = true;
      route(); // re-render the current hash against fresh team data
    } catch (err) {
      if (err.name === "AbortError") return;
      if (!scope.isCurrent("teams", gen)) return;
      handleAuthFailure(err);
    }
  }

  function trackEntitlementVersion(v) {
    if (typeof v !== "number") return;
    if (entitlementVersion !== null && entitlementVersion !== v) {
      // The version changed under us: cursors and cached data are invalid (design §"Admin-
      // only access") — clear before the next render re-fetches.
      resetScopedState();
    }
    entitlementVersion = v;
  }

  async function loadSupport(tenantId) {
    const key = `explore:${tenantId}`;
    const gen = scope.begin(key);
    const ctl = aborts.acquire(key);
    try {
      const support = await apiFetch(`${ATLAS_API}/tenants/${encodeURIComponent(tenantId)}/support`, { fetchImpl: fetch, signal: ctl.signal });
      if (!scope.isCurrent(key, gen)) return null;
      return support;
    } catch (err) {
      if (err.name === "AbortError") return null;
      if (err instanceof RequestError && (err.authExpired || err.status === 403)) {
        leaveForRevocation(err.authExpired ? tr("atlas.signedOutReturn") : tr("atlas.revokedReturn"));
        return null;
      }
      if (!scope.isCurrent(key, gen)) return null;
      throw err;
    }
  }

  // ── provisioning poll: ONE timer per tenant ──
  function watchProvisioning(team) {
    if (team.status !== "provisioning") return;
    polls.start(team.tenantId, async () => {
      if (polls.activeKeys().length === 0) return;
      try {
        const body = await apiFetch(`${ATLAS_API}/teams`, { fetchImpl: fetch });
        const fresh = (body.teams ?? []).find((t) => t.tenantId === team.tenantId);
        if (fresh && fresh.status !== "provisioning") {
          polls.stop(team.tenantId);
          trackEntitlementVersion(body.entitlementVersion);
          say(fresh.status === "ready" ? `Team ready: ${fresh.name ?? fresh.tenantId}` : `Team provisioning failed: ${fresh.name ?? fresh.tenantId}`);
          void loadTeams();
        }
      } catch {
        /* transient — keep polling; the view is only navigation */
      }
    }, 1000);
  }

  // ── renderers ──
  function handleAuthFailure(err) {
    if (err instanceof RequestError && err.authExpired) {
      leaveForRevocation(tr("atlas.signedOutReturn"));
      return;
    }
    if (err instanceof RequestError && err.status === 403) {
      // Uniform 403: revoked admin or stale entitlement version — the workspace it is.
      leaveForRevocation(tr("atlas.revokedReturn"));
      return;
    }
    teams = [];
    teamsLoaded = true;
    renderError(err);
  }

  function renderError(err) {
    main.textContent = "";
    const alert = doc.createElement("div");
    alert.className = "atlas-alert";
    alert.dataset.kind = "error";
    alert.textContent = tr("atlas.errorPrefix", { error: err.message ?? tr("atlas.requestFailed") });
    main.append(alert);
  }

  function resetScopedState() {
    polls.stopAll();
    aborts.abortAll();
    scope.invalidateAll();
    clearPrivate(storage);
    teams = [];
    teamsLoaded = false;
  }

  async function signOut() {
    try {
      await apiFetch("/auth/logout", { method: "POST", fetchImpl: fetch });
    } catch {
      /* the local reset happens regardless — never leave this principal's state behind */
    }
    resetScopedState();
    location.assign("/login");
  }

  function renderTeams(filterValue = "") {
    main.textContent = "";
    const view = teamsView({
      teams,
      filter: filterValue,
      onOpen: teamsViewOpen,
      onFilter: (v) => renderTeams(v),
      tr,
    });
    main.append(view);
    // Rebuild keeps the filter input focused with its value (fast typing across renders).
    const input = main.querySelector("input[type=search]");
    if (input && filterValue) {
      input.value = filterValue;
      input.focus();
    }
    for (const t of teams) watchProvisioning(t);
  }

  function teamsViewOpen(t) {
    location.hash = `#/team/${encodeURIComponent(t.tenantId)}`;
    if (t.status === "provisioning") watchProvisioning(t);
  }

  function renderTeamDetail(tenantId) {
    main.textContent = "";
    const team = teams.find((t) => t.tenantId === tenantId);
    if (!team) {
      // Deep link against fresh authorization — unknown id renders the opaque state.
      main.append(teamUnavailableView(tenantId, tr));
      return;
    }
    main.append(
      teamView({
        team,
        onExplore: () => {
          location.hash = `#/team/${encodeURIComponent(tenantId)}/explore`;
        },
        tr,
        fmtDate: (d) => formatDateTime(locale, d, { dateStyle: "medium" }),
      }),
    );
    watchProvisioning(team);
  }

  async function renderExplore(tenantId) {
    main.textContent = "";
    const team = teams.find((t) => t.tenantId === tenantId);
    if (!team) {
      main.append(teamUnavailableView(tenantId, tr));
      return;
    }
    const loading = doc.createElement("div");
    loading.className = "meta";
    loading.textContent = tr("atlas.loadingSupport");
    main.append(loading);
    try {
      const support = await loadSupport(tenantId);
      if (!support) return; // superseded or revoked
      main.textContent = "";
      let selected = null;
      let graphVisible = false;
      const rerender = () => {
        main.textContent = "";
        main.append(exploreView({
          support,
          teamId: tenantId,
          selectedAsset: selected,
          graphVisible,
          onSelectAsset: (asset) => {
            selected = selected === asset ? null : asset;
            rerender();
          },
          onToggleGraph: (v) => {
            graphVisible = v;
            rerender();
          },
          tr,
          locale,
          onDownload: () => {
            void downloadAsFile({
              url: `${ATLAS_API}/tenants/${encodeURIComponent(tenantId)}/support`,
              name: `support-${support.spoke.variant}-${tenantId}.json`,
              fetchImpl: fetch,
            }).then(() => say(tr("atlas.evidenceSaved")), (err) => say(tr("atlas.downloadFailed", { error: err.message })));
          },
        }));
      };
      rerender();
    } catch (err) {
      if (err instanceof RequestError && err.status === 404) {
        // Administrators get the normal 404 for a target that stopped existing; the
        // deep link re-resolves against fresh authorization.
        main.textContent = "";
        main.append(teamUnavailableView(tenantId, tr));
        return;
      }
      main.textContent = "";
      main.append(teamUnavailableView(tenantId, tr));
      say(tr("atlas.supportViewFailed", { error: err.message }));
    }
  }

  // ── Users, per-user lens, delegation projection (design §"Admin user awareness") ──
  const usersState = { q: "", users: [], nextCursor: null, asOf: "" };
  let usersDebounce = null;
  let usersFocusInput = false;

  function usersAuthFailure(err) {
    if (err instanceof RequestError && (err.authExpired || err.status === 403)) {
      leaveForRevocation(err.authExpired ? tr("atlas.signedOutReturn") : tr("atlas.revokedReturn"));
      return true;
    }
    return false;
  }

  async function fetchUsersPage(q, cursor, replace) {
    const key = replace ? "users:search" : "users:more";
    const gen = scope.begin(key);
    const ctl = aborts.acquire(key);
    try {
      const url =
        `${ATLAS_API}/users?limit=50` +
        (q.trim() ? `&q=${encodeURIComponent(q.trim())}` : "") +
        (cursor ? `&cursor=${encodeURIComponent(cursor)}` : "");
      const body = await apiFetch(url, { fetchImpl: fetch, signal: ctl.signal });
      if (!scope.isCurrent(key, gen)) return;
      trackEntitlementVersion(body.entitlementVersion);
      usersState.users = replace ? (body.users ?? []) : [...usersState.users, ...(body.users ?? [])];
      usersState.nextCursor = body.nextCursor ?? null;
      usersState.asOf = body.asOf ?? "";
      usersState.q = q;
      paintUsers();
    } catch (err) {
      if (err.name === "AbortError") return;
      if (!scope.isCurrent(key, gen)) return;
      if (usersAuthFailure(err)) return;
      renderError(err);
    }
  }

  function paintUsers() {
    main.textContent = "";
    const view = usersView({
      users: usersState.users,
      q: usersState.q,
      nextCursor: usersState.nextCursor,
      asOf: usersState.asOf,
      tr,
      onSearch: (v) => {
        usersState.q = v;
        usersFocusInput = true;
        if (usersDebounce) clearTimeout(usersDebounce);
        usersDebounce = setTimeout(() => void fetchUsersPage(usersState.q, null, true), 250);
      },
      onMore: () => void fetchUsersPage(usersState.q, usersState.nextCursor, false),
      onOpen: (u) => {
        location.hash = `#/users/${encodeURIComponent(u.id)}`;
      },
    });
    main.append(view);
    const input = main.querySelector("input[type=search]");
    if (input) {
      input.value = usersState.q;
      if (usersFocusInput) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
    usersFocusInput = false;
  }

  async function renderUserLens(userId) {
    main.textContent = "";
    const loading = doc.createElement("div");
    loading.className = "meta";
    loading.textContent = tr("atlas.loadingSupport");
    main.append(loading);
    try {
      const lens = await apiFetch(`${ATLAS_API}/users/${encodeURIComponent(userId)}/lens`, { fetchImpl: fetch });
      main.textContent = "";
      main.append(userLensView({ lens, tr }));
    } catch (err) {
      if (usersAuthFailure(err)) return;
      main.textContent = "";
      if (err instanceof RequestError && err.status === 404) {
        const wrap = doc.createElement("section");
        wrap.className = "atlas-view";
        const h = doc.createElement("h2");
        h.textContent = tr("atlas.unavailableTitle");
        const alert = doc.createElement("div");
        alert.className = "atlas-alert";
        alert.dataset.kind = "error";
        alert.textContent = err.message || tr("atlas.requestFailed");
        const back = doc.createElement("p");
        const a = doc.createElement("a");
        a.href = "#/users";
        a.textContent = tr("atlas.backToUsers");
        back.append(a);
        wrap.append(h, alert, back);
        main.append(wrap);
        return;
      }
      renderError(err);
    }
  }

  async function renderDelegation() {
    main.textContent = "";
    const loading = doc.createElement("div");
    loading.className = "meta";
    loading.textContent = tr("atlas.loadingSupport");
    main.append(loading);
    try {
      const data = await apiFetch(`${ATLAS_API}/delegation`, { fetchImpl: fetch });
      main.textContent = "";
      main.append(delegationView({ data, tr, locale }));
    } catch (err) {
      if (usersAuthFailure(err)) return;
      renderError(err);
    }
  }

  // ── router ──
  function route() {
    const hash = location.hash || "#/teams";
    // Stage 3-4 views (user awareness + delegation projection) — independent of team data.
    if (hash === "#/users") {
      void fetchUsersPage(usersState.q, null, true);
      return;
    }
    const userMatch = /^#\/users\/([^/]+)$/.exec(hash);
    if (userMatch) {
      void renderUserLens(decodeURIComponent(userMatch[1]));
      return;
    }
    if (hash === "#/delegation") {
      void renderDelegation();
      return;
    }
    const m = TEAM_RE.exec(hash);
    if (m) {
      // Deep links resolve against fresh authorization: before the team list is loaded,
      // an unknown-target judgment cannot be made — load first, re-route on completion.
      if (!teamsLoaded) {
        void loadTeams();
        return;
      }
      const tenantId = decodeURIComponent(m[1]);
      if (m[2]) void renderExplore(tenantId);
      else renderTeamDetail(tenantId);
      return;
    }
    if (!teamsLoaded) {
      void loadTeams();
      return;
    }
    renderTeams();
  }

  // ── boot: this page is admin-only — the server redirects non-admins, and this client
  // re-checks (defense in depth) before rendering anything. ──
  function boot() {
    addEventListener("hashchange", () => {
      polls.stopAll();
      route();
    });
    (async () => {
      try {
        const body = await apiFetch("/auth/me", { fetchImpl: fetch });
        me = body.user ?? null;
      } catch {
        me = null;
      }
      const principal = me?.loginId ?? null;
      if (principal !== lastPrincipal) {
        // Principal change invalidates every scoped cache and retained deep link —
        // re-resolution happens against fresh authorization (design contract).
        resetScopedState();
        lastPrincipal = principal;
      }
      nav.refreshAuth();
      if (!me || me.role !== "admin") {
        // Not an admin (or signed out): leave for the workspace without painting anything.
        location.replace(WORKSPACE_URL);
        return;
      }
      try {
        const body = await apiFetch("/auth/me", { fetchImpl: fetch });
        bootEntitlementVersion = typeof body.entitlementVersion === "number" ? body.entitlementVersion : null;
      } catch {
        bootEntitlementVersion = null; // version polling degrades to the role check
      }
      startRevocationPoll();
      await loadTeams();
    })();
  }

  boot();

  const api = {
    /** Test/telemetry seam. */
    debug: () => ({ teams, teamsLoaded, me, polls: polls.activeKeys(), entitlementVersion, revoked, pollArmed: revocationTimer !== null }),
  };
  return api;
}
