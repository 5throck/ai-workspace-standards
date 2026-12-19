// Atlas view builders (2026-12-19 co-workspace UI design, §User experience + §Atlas hub
// and spoke navigation). Two layers:
//
//   pure models (no DOM — unit-tested in Bun): teamsModel, exploreAlerts,
//   assetEvidenceRows, chip mappers — every string the UI will show is decided here;
//   DOM builders (browser-only): consume the models and return elements — textContent
//   only, never innerHTML with interpolated data.
//
// The interactive wiring lives in shell.js. Shared pure helpers are reused from the
// legacy helpers module (design: "Keep app-helpers.js as the initial home for pure
// shared functions").

import { recencyGroupLabel } from "./app-helpers.js";
import { layoutTopology, edgePath } from "./topology-layout.js";
import { formatDateTime } from "./i18n.js";
import { makeT } from "./i18n.js";

// Default translator = English (source locale) so every pure model stays callable
// standalone in tests; the shell passes the page locale's translator down.
const EN_TR = makeT("en");

// ── DOM primitive (browser-only; models below are the unit-tested surface) ──

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = String(v);
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, String(v));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

// ── Pure: chip models (text ALWAYS carries the meaning; color reinforces) ──

/** A status chip: {status, label}. The token sheet keys color off data-status; the text
 * label is the accessible meaning. */
export function chipModel(status, label) {
  return { status, label: label ?? status };
}

/** Map a gateway team status to its chip model. */
export function teamChipModel(t, tr = EN_TR) {
  if (t.status === "provisioning") return chipModel("provisioning", tr("switcher.chipProvisioning"));
  if (t.status === "failed") return chipModel("failed", tr("switcher.chipFailed"));
  return chipModel("ready", tr("switcher.chipReady"));
}

/** Map a hub lifecycle to its chip model (design: the expired-lease → UNAVAILABLE
 * downgrade is server-computed; the UI only presents). */
export function lifecycleChipModel(lc, tr = EN_TR) {
  if (lc.source === "unavailable") return chipModel("unavailable", tr("atlas.chipStateUnavailable"));
  if (lc.source === "absent" || lc.operationalState === null) return chipModel("not-attested", tr("atlas.chipNotAttested"));
  const s = lc.operationalState;
  if (s === "AVAILABLE") return chipModel("available", tr("atlas.chipAvailable"));
  if (s === "DEGRADED") return chipModel("degraded", tr("atlas.chipDegraded"));
  if (s === "RECOVERY") return chipModel("degraded", tr("atlas.chipRecovery"));
  return chipModel("unavailable", tr("atlas.chipUnavailable"));
}

// ── Pure: Atlas teams model ─────────────────────────────────────────────────

export const TEAMS_EMPTY_ACCOUNT_TEXT = "No teams yet — create one to start.";

/**
 * Teams model. Empty results distinguish an EMPTY ACCOUNT from a FILTER with no matches
 * (design table row: Atlas and team picker). Grouped by variant (catalog-stable order =
 * alphabetical here), recency inside; the shared badge rides each row (design).
 */
export function teamsModel({ teams, filter = "", tr = EN_TR }) {
  const needle = filter.trim().toLowerCase();
  const matches = needle
    ? teams.filter((t) => (t.name ?? "").toLowerCase().includes(needle) || t.variant.toLowerCase().includes(needle))
    : teams;
  if (teams.length === 0) {
    return { groups: [], emptyState: { kind: "info", text: tr("teams.emptyAccount") } };
  }
  if (matches.length === 0) {
    return { groups: [], emptyState: { kind: "info", text: tr("teams.noMatches", { query: filter.trim() }) } };
  }
  const groupsMap = new Map();
  for (const t of matches) {
    (groupsMap.get(t.variant) ?? groupsMap.set(t.variant, []).get(t.variant)).push(t);
  }
  const groups = [...groupsMap.keys()].sort().map((variant) => ({
    variant,
    rows: groupsMap.get(variant).map((t) => ({
      name: t.name || (t.status === "failed" ? tr("teams.failedTeam") : tr("teams.newTeam")),
      shared: t.teamKind === "shared",
      chip: t.status === "provisioning" || t.status === "failed" ? teamChipModel(t, tr) : null,
      meta: `${tr(`recency.${recencyGroupLabel(t.createdAt)}`)} · ${tr("teams.turns", { count: t.sessions ?? 0 })}`,
      team: t,
    })),
  }));
  return { groups, emptyState: null };
}

// ── Pure: Explore model ──────────────────────────────────────────────────────

export const EXPLORE_TOGGLE_LABELS = ["List view", "2D view"];
export const EVIDENCE_DOWNLOAD_LABEL = "Save evidence (JSON)";
export const ASSET_DIRECTION_SUFFIX = "· hub provides →";

/** Missing-data alerts for the Explore view — every distinct absence gets its own text
 * (design: absent ≠ unavailable, each presented distinctly). */
export function exploreAlerts(support, tr = EN_TR) {
  const alerts = [];
  if (support.topology.status !== "ok") {
    alerts.push({
      kind: "error",
      text: tr("atlas.alertTopologyUnavailable", {
        error: support.topology.error ?? tr("atlas.alertTopologyFallback"),
      }),
    });
  }
  if (support.spoke.manifestStatus !== "ok") {
    alerts.push({ kind: "info", text: tr("atlas.alertManifestUnavailable") });
  }
  if (support.hubs.length === 0 && support.assets.length === 0) {
    alerts.push({
      kind: "info",
      text: support.topology.status === "ok" ? tr("atlas.alertNoProviders") : tr("atlas.alertNoRowsUnavailable"),
    });
  } else if (support.hubs.length > 0 && support.assets.length === 0) {
    alerts.push({ kind: "info", text: tr("atlas.alertHubsNoAssets") });
  }
  return alerts;
}

/** The evidence rows (dt/dd pairs) for one selected asset — provenance, both declared
 * minimums kept separate, observation states with their distinct meanings. */
export function assetEvidenceRows(asset, topologySource, tr = EN_TR) {
  const d = asset.declared;
  const rows = [];
  rows.push([tr("atlas.ev.idDomain"), asset.hubVariant ?? asset.domain]);
  rows.push([tr("atlas.ev.direction"), tr("atlas.ev.directionValue", { domain: asset.domain })]);
  rows.push([tr("atlas.ev.category"), asset.category ?? tr("atlas.chipUnavailable")]);
  rows.push([tr("atlas.ev.registryMin"), d.registryMinimum ?? tr("atlas.ev.missing")]);
  rows.push([tr("atlas.ev.manifestMin"), d.manifestMinimum ?? tr("atlas.ev.missing")]);
  if (d.disagree) {
    rows.push([tr("atlas.ev.conflict"), tr("atlas.ev.conflictValue", { registry: d.registryMinimum, manifest: d.manifestMinimum })]);
  }
  const versionLabel = asset.observed.version ?? tr("atlas.chipUnavailable");
  rows.push([
    tr("atlas.ev.canonical"),
    asset.observed.canonical === "present"
      ? tr("atlas.ev.canonicalPresent", { version: versionLabel })
      : asset.observed.canonical === "absent"
        ? tr("atlas.ev.canonicalAbsent")
        : tr("atlas.ev.canonicalUnavailable"),
  ]);
  rows.push([
    tr("atlas.ev.spokeCopy"),
    asset.observed.consumerCopy === "present"
      ? tr("atlas.ev.spokePresent")
      : asset.observed.consumerCopy === "not-present"
        ? tr("atlas.ev.spokeNotPresent")
        : tr("atlas.ev.spokeUnavailable"),
  ]);
  rows.push([
    tr("atlas.ev.registrySource"),
    topologySource
      ? tr("atlas.ev.registrySourceValue", {
          path: topologySource.path,
          revision: new Date(topologySource.revisionMs).toISOString(),
          read: new Date(topologySource.fetchedAtMs).toISOString(),
        })
      : tr("atlas.ev.spokeUnavailable"),
  ]);
  rows.push([tr("atlas.ev.manifestSource"), asset.evidence.manifestSource ?? tr("atlas.ev.spokeUnavailable")]);
  return rows;
}

// ── DOM builders (consume the models) ────────────────────────────────────────

function statusChip(model) {
  return el("span", { class: "atlas-chip", "data-status": model.status, text: model.label });
}

const sharedChip = (tr = EN_TR) => statusChip(chipModel("shared", tr("teams.shared")));

/**
 * Teams view (Atlas). Empty results distinguish an empty account from a filter with no
 * matches (design table row: Atlas and team picker).
 */
export function teamsView({ teams, filter = "", onOpen, onFilter, onNewTeam, tr = EN_TR }) {
  const wrap = el("section", { class: "atlas-view", "aria-label": tr("atlas.teamsHeading") });
  wrap.append(el("h2", { text: tr("atlas.teamsHeading"), style: "margin-top:0;" }));
  const filterInput = el("input", {
    type: "search",
    placeholder: tr("atlas.filterPlaceholder"),
    value: filter,
    "aria-label": tr("atlas.filterAria"),
    oninput: (e) => onFilter?.(e.target.value),
  });
  wrap.append(
    el("div", { style: "display:flex; gap:8px; align-items:center; margin-bottom:12px;" }, filterInput,
      onNewTeam ? el("button", { class: "atlas-btn", type: "button", text: tr("workspace.newTeam"), onclick: onNewTeam }) : null),
  );
  const model = teamsModel({ teams, filter, tr });
  if (model.emptyState) {
    wrap.append(el("div", { class: "atlas-alert", "data-kind": model.emptyState.kind, text: model.emptyState.text }));
    return wrap;
  }
  for (const group of model.groups) {
    const groupEl = el("li", { class: "atlas-group" });
    groupEl.append(el("div", { class: "grouphead", text: group.variant }));
    const list = el("ul", { class: "atlas-list", role: "list" });
    for (const row of group.rows) {
      const rowBtn = el("button", {
        class: "atlas-row-btn",
        type: "button",
        onclick: () => onOpen?.(row.team),
      },
        el("span", {},
          el("span", { class: "nm", text: row.name }),
          row.shared ? sharedChip(tr) : null,
          row.chip ? statusChip(row.chip) : null,
        ),
        el("span", { class: "meta", text: row.meta }),
      );
      list.append(el("li", {}, rowBtn));
    }
    groupEl.append(list);
    wrap.append(el("ul", { class: "atlas-list", style: "list-style:none;" }, groupEl));
  }
  return wrap;
}

// ── Team overview ──

/** Team overview: identity, status, deep links (Explore), and the provisioning states. */
export function teamView({ team, onExplore, supportAvailable = true, tr = EN_TR, fmtDate = null }) {
  const wrap = el("section", { class: "atlas-view", "aria-label": tr("atlas.navTeams") });
  const name = team.name || (team.status === "failed" ? tr("teams.failedTeam") : tr("teams.newTeam"));
  wrap.append(
    el("h2", { style: "margin-top:0;" }, tr("atlas.teamHeading", { name })),
    el("p", {},
      statusChip(teamChipModel(team, tr)), " ",
      el("span", {
        class: "meta",
        text: tr("atlas.teamMeta", {
          variant: team.variant,
          turns: team.sessions ?? 0,
          date: fmtDate ? fmtDate(team.createdAt) : String(team.createdAt ?? "").slice(0, 10),
        }),
      }),
    ),
  );
  if (team.teamKind === "shared") {
    wrap.append(el("p", {}, sharedChip(tr), el("span", { class: "meta", text: tr("atlas.sharedNote") })));
  }
  if (team.status === "provisioning") {
    wrap.append(el("div", { class: "atlas-alert", "data-kind": "info", text: tr("atlas.provisioningNote") }));
  } else if (team.status === "failed") {
    wrap.append(el("div", {
      class: "atlas-alert",
      "data-kind": "error",
      text: tr("atlas.failedNote", { hint: team.error ? tr("atlas.failedHint", { error: team.error }) : "" }),
    }));
  }
  if (supportAvailable && onExplore) {
    wrap.append(el("p", {}, el("button", { class: "atlas-btn", type: "button", text: tr("atlas.exploreBtn"), onclick: onExplore })));
  }
  return wrap;
}

/** The opaque missing/deep-link-failed state (design: a missing or denied target returns
 * the same presentation — never which one it was). */
export function teamUnavailableView(tenantId, tr = EN_TR) {
  const wrap = el("section", { class: "atlas-view", "aria-label": tr("atlas.unavailableTitle") });
  wrap.append(
    el("h2", { style: "margin-top:0;", text: tr("atlas.unavailableTitle") }),
    el("div", {
      class: "atlas-alert",
      "data-kind": "error",
      text: tr("atlas.unavailableBody", { id: tenantId }),
    }),
    el("p", {}, el("a", { href: "#/teams", text: tr("atlas.backToTeams") })),
  );
  return wrap;
}

// ── Explore: scoped hub-and-spoke support topology (read-only) ──

/** Asset chip model from the server-computed row status. */
export function assetChipModel(asset, tr = EN_TR) {
  if (asset.status === "observed") return chipModel("observed", tr("atlas.chipObserved"));
  if (asset.status === "declared") return chipModel("declared", tr("atlas.chipDeclared"));
  return chipModel("unavailable", tr("atlas.chipUnavailable"));
}

/** One asset row in the selectable list (keyboard: native buttons — tab focus + Enter;
 * selection is a toggle shared with the graph state). */
export function assetRow(asset, selected, onSelect, tr = EN_TR) {
  const rowBtn = el("button", {
    class: "atlas-row-btn",
    type: "button",
    "aria-pressed": selected ? "true" : "false",
    onclick: () => onSelect?.(asset),
  },
    el("span", {},
      `${asset.asset} `,
      statusChip(assetChipModel(asset, tr)),
      asset.declared.disagree ? statusChip(chipModel("unavailable", tr("atlas.chipMinimumsDisagree"))) : null,
    ),
    el("span", { class: "meta", text: tr("atlas.assetRowMeta", { domain: asset.domain }) }),
  );
  return el("li", {}, rowBtn);
}

/** Evidence panel for one selected asset (aria-live region; source time + provenance). */
export function evidencePanel(asset, topologySource, tr = EN_TR) {
  const panel = el("div", { class: "atlas-evidence", "aria-live": "polite", "aria-label": tr("atlas.evidenceAria", { asset: asset.asset }) });
  panel.append(el("h3", { text: tr("atlas.evidenceHeading", { asset: asset.asset }) }));
  const dl = el("dl", {});
  for (const [dt, dd] of assetEvidenceRows(asset, topologySource, tr)) {
    dl.append(el("dt", { text: dt }), el("dd", { text: dd }));
  }
  panel.append(dl);
  return panel;
}

/**
 * Explore view: hub list + asset list + compact 2D graph + evidence panel, built from the
 * pure model (alerts) so the semantics are testable without a DOM.
 */
export function exploreView({ support, teamId, selectedAsset, onSelectAsset, onDownload, graphVisible = false, onToggleGraph, tr = EN_TR, locale = "en" }) {
  const wrap = el("section", { class: "atlas-view", "aria-label": tr("atlas.exploreHeading", { variant: support.spoke.variant }) });
  wrap.append(el("h2", { style: "margin-top:0;" }, tr("atlas.exploreHeading", { variant: support.spoke.variant })));
  wrap.append(el("p", { class: "meta", text: tr("atlas.exploreMeta", { teamId }) }));

  for (const alert of exploreAlerts(support, tr)) {
    wrap.append(el("div", { class: "atlas-alert", "data-kind": alert.kind, text: alert.text }));
  }
  if (support.hubs.length === 0 && support.assets.length === 0) {
    return wrap; // alerts already carry the full missing-data story
  }

  // Explicit toggle: list ↔ compact 2D (design: "an explicit toggle for routing and
  // operational activity"; both views render from the same data — parity by construction).
  wrap.append(
    el("div", { style: "display:flex; gap:8px; margin-bottom:12px;" },
      el("button", { class: "atlas-btn", type: "button", "aria-pressed": String(!graphVisible), text: tr("atlas.listView"), onclick: () => onToggleGraph?.(false) }),
      el("button", { class: "atlas-btn", type: "button", "aria-pressed": String(graphVisible), text: tr("atlas.graphView"), onclick: () => onToggleGraph?.(true) }),
    ),
  );

  if (graphVisible) {
    wrap.append(graphContainer(support, locale));
  } else {
    const hubsList = el("ul", { class: "atlas-list", role: "list", "aria-label": tr("atlas.hubsAria") });
    for (const h of support.hubs) {
      const lc = h.lifecycle;
      const leaseTime = lc.leaseExpiresAt ? String(lc.leaseExpiresAt).slice(0, 16).replace("T", " ") : "";
      const leaseInfo = lc.leaseExpiresAt
        ? ` · ${tr(lc.leaseValid ? "atlas.leaseUntil" : "atlas.leaseExpired", { time: leaseTime })}`
        : "";
      hubsList.append(el("li", {}, el("button", { class: "atlas-row-btn", type: "button", disabled: "true" },
        el("span", {}, `${tr("atlas.hubPrefix", { hub: h.hub })} `, statusChip(lifecycleChipModel(lc, tr)), h.registered ? null : statusChip(chipModel("unavailable", tr("atlas.chipUnregistered")))),
        el("span", { class: "meta", text: `${h.domain}${leaseInfo}` }),
      )));
    }
    wrap.append(hubsList);
    const assetsList = el("ul", { class: "atlas-list", role: "list", "aria-label": tr("atlas.assetsAria") });
    for (const a of support.assets) {
      assetsList.append(assetRow(a, selectedAsset?.asset === a.asset && selectedAsset?.domain === a.domain, onSelectAsset, tr));
    }
    wrap.append(assetsList);
  }

  if (selectedAsset) {
    wrap.append(evidencePanel(selectedAsset, support.topology.source, tr));
  } else {
    wrap.append(el("div", { class: "meta", text: tr("atlas.selectAsset") }));
  }
  if (onDownload) {
    wrap.append(el("p", {}, el("button", { class: "atlas-btn", type: "button", text: tr("atlas.saveEvidence"), onclick: onDownload })));
  }
  return wrap;
}

function graphContainer(support, locale = "en") {
  // The compact 2D relationship view (design: "Start with a list and a compact 2D
  // relationship view"). Deterministic layout from topology-layout.js; text alternatives
  // stay in the list view — the SVG is aria-hidden because it duplicates the list.
  const layout = layoutTopology(support.hubs, support.assets, { locale });
  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("viewBox", `0 0 ${layout.width} ${layout.height}`);
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", layout.height);
  svg.setAttribute("class", "atlas-graph");
  svg.setAttribute("aria-hidden", "true");
  const mk = (tag, attrs = {}) => {
    const n = document.createElementNS(svgNs, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };
  for (const edge of layout.edges) {
    const hub = layout.hubs.find((h) => h.domain === edge.domain);
    if (!hub) continue;
    svg.append(mk("path", {
      d: edgePath(layout.spoke, hub, edge.offset),
      class: edge.kind === "observed" ? "edge-observed" : "edge-declared",
      "stroke-width": "1.5",
    }));
  }
  for (const hub of layout.hubs) {
    const g = mk("g", { transform: `translate(${hub.x} ${hub.y})` });
    g.append(mk("circle", { r: 7, fill: hub.state === "AVAILABLE" ? "var(--ok)" : hub.state === "UNAVAILABLE" ? "var(--danger)" : "var(--warn)" }));
    const label = mk("text", { x: 10, y: 4 });
    label.textContent = hub.domain;
    g.append(label);
    svg.append(g);
  }
  svg.append(mk("circle", { cx: layout.spoke.x, cy: layout.spoke.y, r: 9, fill: "var(--accent)" }));
  const spokeText = mk("text", { x: layout.spoke.x, y: layout.spoke.y + 24, "text-anchor": "middle" });
  spokeText.textContent = support.spoke.variant;
  svg.append(spokeText);
  return el("div", { class: "atlas-graph-holder" }, svg);
}


// ── Atlas: users / per-user lens / delegation projection (stage 3-4 user awareness) ──

/** Users list view (search box + paging). Users are display-name + role only (the server
 * never sends email/principal here); a row opens the per-user lens. */
export function usersView({ users, q = "", nextCursor = null, asOf = "", onSearch, onMore, onOpen, tr = EN_TR }) {
  const wrap = el("section", { class: "atlas-view", "aria-label": tr("atlas.usersHeading") });
  wrap.append(el("h2", { style: "margin-top:0;", text: tr("atlas.usersHeading") }));
  const input = el("input", {
    type: "search",
    placeholder: tr("atlas.usersFilterPlaceholder"),
    value: q,
    "aria-label": tr("atlas.usersFilterAria"),
    oninput: (e) => onSearch?.(e.target.value),
  });
  wrap.append(el("div", { style: "display:flex; gap:8px; align-items:center; margin-bottom:12px;" }, input));
  if (asOf) wrap.append(el("div", { class: "meta", text: tr("atlas.usersAsOf", { asOf: String(asOf).slice(0, 19).replace("T", " ") }) }));
  if (users.length === 0) {
    wrap.append(el("div", { class: "atlas-alert", "data-kind": "info", text: q.trim() ? tr("atlas.usersNoMatch") : tr("atlas.usersEmpty") }));
    return wrap;
  }
  const list = el("ul", { class: "atlas-list", role: "list" });
  for (const u of users) {
    const roleText = tr(u.role === "admin" ? "atlas.roleAdmin" : "atlas.roleUser");
    list.append(el("li", {}, el("button", { class: "atlas-row-btn", type: "button", onclick: () => onOpen?.(u) },
      el("span", {}, el("span", { class: "nm", text: u.name }),
        statusChip(chipModel(u.role === "admin" ? "declared" : "observed", roleText)),
        u.disabled ? statusChip(chipModel("unavailable", tr("atlas.userDisabled"))) : null),
      el("span", { class: "meta", text: u.id }),
    )));
  }
  wrap.append(list);
  wrap.append(el("div", { class: "meta", style: "margin-top:8px;", text: tr("atlas.usersShowing", { shown: users.length }) }));
  if (nextCursor && onMore) {
    wrap.append(el("p", {}, el("button", { class: "atlas-btn", type: "button", text: tr("atlas.usersLoadMore"), onclick: onMore })));
  }
  return wrap;
}

/** Per-user lens — what one user can access and WHY (grant source per team), plus the
 * admin capability. Read-only; grants/revocations go through Users/Groups/Policies. */
export function userLensView({ lens, tr = EN_TR }) {
  const wrap = el("section", { class: "atlas-view", "aria-label": tr("atlas.lensHeading", { name: lens.subject.name }) });
  const roleText = tr(lens.subject.role === "admin" ? "atlas.roleAdmin" : "atlas.roleUser");
  wrap.append(
    el("h2", { style: "margin-top:0;", text: tr("atlas.lensHeading", { name: lens.subject.name }) }),
    el("p", { class: "meta", text: tr("atlas.lensMeta", { role: roleText, asOf: String(lens.asOf ?? "").slice(0, 19).replace("T", " ") }) }),
  );
  if (lens.subject.disabled) wrap.append(el("div", { class: "atlas-alert", "data-kind": "info", text: tr("atlas.userDisabled") }));
  wrap.append(el("h3", { text: tr("atlas.lensTeamsHeading") }));
  if (lens.teams.length === 0) {
    wrap.append(el("div", { class: "meta", text: tr("atlas.lensNoTeams") }));
  } else {
    const list = el("ul", { class: "atlas-list", role: "list" });
    for (const t of lens.teams) {
      list.append(el("li", { class: "atlas-row-btn" },
        el("span", {}, `${t.name ?? t.tenantId} `, statusChip(chipModel("observed", t.variant))),
        el("span", { class: "meta", text: t.source }),
      ));
    }
    wrap.append(list);
  }
  wrap.append(el("h3", { text: tr("atlas.lensGroupsHeading") }));
  wrap.append(el("div", { class: "meta", text: lens.groups.length ? lens.groups.map((g) => g.name).join(" · ") : tr("atlas.lensNoGroups") }));
  wrap.append(el("p", { class: "meta", text: tr("atlas.lensAdminCapability", { value: tr(lens.adminCapability ? "atlas.lensYes" : "atlas.lensNo") }) }));
  wrap.append(el("p", {}, el("a", { href: "#/users", text: tr("atlas.backToUsers") })));
  return wrap;
}

/** Delegation history projection — allowlisted ticket metadata ONLY (the server sends no
 * titles/bodies/pointers; the UI renders just the columns it receives). */
export function delegationView({ data, tr = EN_TR, locale = "en" }) {
  const wrap = el("section", { class: "atlas-view", "aria-label": tr("atlas.delegationHeading") });
  wrap.append(
    el("h2", { style: "margin-top:0;", text: tr("atlas.delegationHeading") }),
    el("p", { class: "meta", text: tr("atlas.delegationMeta") }),
    el("p", { class: "meta", text: tr("atlas.delegationAsOf", { asOf: formatDateTime(locale, data.asOf ?? "", { dateStyle: "short", timeStyle: "medium", timeZone: "UTC" }), source: data.source }) }),
  );
  if (data.skipped > 0) wrap.append(el("div", { class: "atlas-alert", "data-kind": "info", text: tr("atlas.delegationSkipped", { count: data.skipped }) }));
  if (data.rows.length === 0) {
    wrap.append(el("div", { class: "meta", text: tr("atlas.delegationEmpty") }));
    return wrap;
  }
  const ul = el("ul", { class: "atlas-list", role: "list" });
  for (const r of data.rows) {
    ul.append(el("li", { class: "atlas-row-btn" },
      el("span", {}, el("span", { class: "nm", text: r.ref }),
        r.status ? statusChip(chipModel(r.status === "done" || r.status === "active" ? "observed" : "declared", r.status)) : null,
        r.priority ? statusChip(chipModel("declared", r.priority)) : null),
      el("span", { class: "meta", text: `${r.kind ?? "ticket"} · ${r.createdAt ? formatDateTime(locale, r.createdAt, { dateStyle: "medium", timeZone: "UTC" }) : "—"} · ${r.source}` }),
    ));
  }
  wrap.append(ul);
  return wrap;
}
