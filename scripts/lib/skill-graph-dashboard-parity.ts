#!/usr/bin/env bun
// @version 1.0.0
// v1.0.0 (2026-12-19, work/skill-graph-dashboard-implementation): legacy report
//          parity helpers (design §Implementation phases item 5: "Compare
//          representative results with both HTML reports before switching the
//          default entry point"). Parses the JSON data islands embedded in the
//          fleet reporter's static exports — docs/skill-graph-structure.html
//          (#structure-data) and docs/skill-graph-history.html (#report-data) —
//          and compares them with the dashboard's snapshot projection at the
//          same cutoff. Pure over injected HTML + snapshot; no I/O.

import type { DashboardSnapshot } from "./skill-graph-dashboard-models.ts";

export interface LegacyStructure {
  labels: string[];
  edgeTypes: string[];
  /** [fromIdx, toIdx, typeIdx] — legacy island layout (verified against the
   * real docs/skill-graph-structure.html: third element indexes edgeTypes). */
  adj: Array<[number, number, number]>;
}

export function parseLegacyStructureHtml(html: string): LegacyStructure | null {
  const m = /<script id="structure-data" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) return null;
  try {
    const data = JSON.parse(m[1]!) as Record<string, unknown>;
    if (!Array.isArray(data.labels) || !Array.isArray(data.edgeTypes) || !Array.isArray(data.adj)) return null;
    return {
      labels: data.labels as string[],
      edgeTypes: data.edgeTypes as string[],
      adj: data.adj as Array<[number, number, number]>,
    };
  } catch {
    return null;
  }
}

export interface LegacyHistory {
  dates: string[];
  series: Array<{ date: string; projects: Record<string, { nodes: number; edges: number; skills: number }> | null }>;
  gaps: Array<{ from: string; to: string; days: number }>;
  fleetCount: number | null;
}

export function parseLegacyHistoryHtml(html: string): LegacyHistory | null {
  const m = /<script id="report-data" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) return null;
  try {
    const data = JSON.parse(m[1]!) as Record<string, unknown>;
    if (!Array.isArray(data.series)) return null;
    const series = (data.series as Array<Record<string, unknown>>).map((r) => {
      // Normalize to the dashboard's projection: {nodes, edges, skills} per
      // project (the legacy island also carries agentGraph blocks, which are
      // not part of the aggregate totals being compared).
      const rawProjects = r.projects as Record<string, Record<string, unknown>> | null | undefined;
      const projects = rawProjects
        ? Object.fromEntries(
            Object.entries(rawProjects)
              .filter(([, v]) => v && typeof v.nodes === "number")
              .map(([k, v]) => [
                k,
                { nodes: Number(v.nodes), edges: Number(v.edges ?? 0), skills: Number(v.skills ?? 0) },
              ]),
          )
        : null;
      return { date: String(r.date), projects };
    });
    const gaps = Array.isArray(data.gaps)
      ? (data.gaps as Array<Record<string, unknown>>).map((g) => ({
          from: String(g.from),
          to: String(g.to),
          days: Number(g.days),
        }))
      : [];
    const fleet = data.fleet as Record<string, unknown> | undefined;
    return {
      dates: series.map((r) => r.date),
      series,
      gaps,
      fleetCount: typeof fleet?.count === "number" ? fleet.count : null,
    };
  } catch {
    return null;
  }
}

export interface ParityResult {
  ok: boolean;
  checked: string[];
  diffs: string[];
}

function sorted(a: string[]): string[] {
  return [...a].sort();
}

function sample(items: string[], n = 3): string {
  return items.slice(0, n).join(", ") + (items.length > n ? `, … (+${items.length - n})` : "");
}

export interface StructureParityOptions {
  /**
   * The legacy structure HTML report is emitted by the periodic (daily) fleet
   * reporter, so the live graph can legitimately contain nodes/edges added
   * after the report's cutoff. With this option, additions on the dashboard
   * side are allowed; legacy-side-only nodes/edges and per-type count
   * regressions still fail.
   */
  allowDashboardAdditions?: boolean;
}

/** Compare the dashboard snapshot against the legacy structure report. */
export function compareStructureParity(
  snapshot: DashboardSnapshot,
  legacy: LegacyStructure,
  options: StructureParityOptions = {},
): ParityResult {
  const checked: string[] = [];
  const diffs: string[] = [];
  const allowAdditions = options.allowDashboardAdditions === true;

  // node ids
  checked.push("node ids");
  const legacyIds = new Set(legacy.labels);
  const graphIds = new Set(snapshot.graph.nodes.map((n) => n.id));
  const onlyLegacy = [...legacyIds].filter((id) => !graphIds.has(id));
  const onlyGraph = [...graphIds].filter((id) => !legacyIds.has(id));
  if (allowAdditions) {
    if (onlyLegacy.length) {
      diffs.push(
        `node ids missing from dashboard: ${onlyLegacy.length} of ${legacyIds.size} legacy node(s) [${sample(sorted(onlyLegacy))}]`,
      );
    }
  } else if (onlyLegacy.length || onlyGraph.length) {
    diffs.push(
      `node ids differ: ${legacyIds.size} legacy vs ${graphIds.size} dashboard (only legacy: ${onlyLegacy.length} [${sample(sorted(onlyLegacy))}]; only dashboard: ${onlyGraph.length} [${sample(sorted(onlyGraph))}])`,
    );
  }

  // edge count
  checked.push("edge count");
  if (allowAdditions ? snapshot.edgeCount < legacy.adj.length : legacy.adj.length !== snapshot.edgeCount) {
    diffs.push(`edge count differs: ${legacy.adj.length} legacy vs ${snapshot.edgeCount} dashboard`);
  }

  // edge type counts
  checked.push("edge type counts");
  const legacyTypeCounts = new Map<string, number>();
  for (const e of legacy.adj) {
    const t = legacy.edgeTypes[e[2]] ?? "(unknown)";
    legacyTypeCounts.set(t, (legacyTypeCounts.get(t) ?? 0) + 1);
  }
  const graphTypeCounts = new Map<string, number>();
  for (const e of snapshot.graph.edges) {
    graphTypeCounts.set(e.type, (graphTypeCounts.get(e.type) ?? 0) + 1);
  }
  const allTypes = new Set([...legacyTypeCounts.keys(), ...graphTypeCounts.keys()]);
  for (const t of sorted([...allTypes])) {
    const l = legacyTypeCounts.get(t) ?? 0;
    const g = graphTypeCounts.get(t) ?? 0;
    if (allowAdditions ? g < l : l !== g) diffs.push(`edge type ${t}: ${l} legacy vs ${g} dashboard`);
  }

  // exact edge set (type, from, to)
  checked.push("edge set");
  const legacyEdges = new Set<string>();
  for (const e of legacy.adj) {
    const from = legacy.labels[e[0]];
    const to = legacy.labels[e[1]];
    const type = legacy.edgeTypes[e[2]];
    if (from && to && type) legacyEdges.add(`${type}\u0000${from}\u0000${to}`);
  }
  const graphEdges = new Set(snapshot.graph.edges.map((e) => `${e.type}\u0000${e.from}\u0000${e.to}`));
  const onlyLegacyEdges = [...legacyEdges].filter((k) => !graphEdges.has(k));
  const onlyGraphEdges = [...graphEdges].filter((k) => !legacyEdges.has(k));
  if (allowAdditions) {
    if (onlyLegacyEdges.length) {
      const fmt = (k: string) => k.replaceAll("\u0000", " ");
      diffs.push(
        `edge set missing from dashboard: ${onlyLegacyEdges.length} legacy edge(s) [${sample(sorted(onlyLegacyEdges).map(fmt))}]`,
      );
    }
  } else if (onlyLegacyEdges.length || onlyGraphEdges.length) {
    const fmt = (k: string) => k.replaceAll("\u0000", " ");
    diffs.push(
      `edge set differs: only legacy ${onlyLegacyEdges.length} [${sample(sorted(onlyLegacyEdges).map(fmt))}]; only dashboard ${onlyGraphEdges.length} [${sample(sorted(onlyGraphEdges).map(fmt))}]`,
    );
  }

  return { ok: diffs.length === 0, checked, diffs };
}

/** Compare the dashboard snapshot's history model against the legacy history report. */
export function compareHistoryParity(snapshot: DashboardSnapshot, legacy: LegacyHistory): ParityResult {
  const checked: string[] = [];
  const diffs: string[] = [];

  // series dates
  checked.push("series dates");
  const dashDates = snapshot.metrics.rows.map((r) => r.date);
  if (JSON.stringify(legacy.dates) !== JSON.stringify(dashDates)) {
    const onlyLegacy = legacy.dates.filter((d) => !dashDates.includes(d));
    const onlyDash = dashDates.filter((d) => !legacy.dates.includes(d));
    diffs.push(
      `series dates differ: ${legacy.dates.length} legacy vs ${dashDates.length} dashboard (only legacy: [${sample(onlyLegacy)}]; only dashboard: [${sample(onlyDash)}])`,
    );
  }

  // per-date project totals
  checked.push("per-date project totals");
  const rowByDate = new Map(snapshot.metrics.rows.map((r) => [r.date, r] as const));
  let mismatchedDates = 0;
  for (const row of legacy.series) {
    const dash = rowByDate.get(row.date);
    if (!dash) continue; // already reported in dates diff
    if (JSON.stringify(row.projects ?? null) !== JSON.stringify(dash.projects ?? null)) {
      mismatchedDates++;
      if (mismatchedDates <= 3) diffs.push(`per-date project totals differ on ${row.date}`);
    }
  }
  if (mismatchedDates > 3) diffs.push(`per-date project totals differ on ${mismatchedDates} dates in total`);

  // gaps
  checked.push("gaps");
  const dashGaps = snapshot.metrics.gaps.map((g) => ({ from: g.from, to: g.to, days: g.days }));
  const legacyGaps = legacy.gaps.map((g) => ({ from: g.from, to: g.to, days: g.days }));
  if (JSON.stringify(legacyGaps) !== JSON.stringify(dashGaps)) {
    diffs.push(`gaps differ: ${legacyGaps.length} legacy vs ${dashGaps.length} dashboard`);
  }

  // fleet membership count (only comparable when a Projects checkout is present)
  if (legacy.fleetCount !== null && snapshot.fleet.members.length > 0) {
    checked.push("fleet count");
    if (legacy.fleetCount !== snapshot.fleet.members.length) {
      diffs.push(`fleet count differs: ${legacy.fleetCount} legacy vs ${snapshot.fleet.members.length} dashboard`);
    }
  } else {
    checked.push("fleet count (skipped — no Projects checkout in this workspace)");
  }

  return { ok: diffs.length === 0, checked, diffs };
}
