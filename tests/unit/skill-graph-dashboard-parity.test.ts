import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  defaultDashboardConfig,
  buildSnapshot,
  historySummary,
} from "../../scripts/lib/skill-graph-dashboard-models.ts";
import {
  parseLegacyStructureHtml,
  parseLegacyHistoryHtml,
  compareStructureParity,
  compareHistoryParity,
} from "../../scripts/lib/skill-graph-dashboard-parity.ts";

// ── QA round 5 follow-up: legacy report parity (B) ───────────────────────────

let root: string;
const NOW = new Date("2026-12-19T09:00:00Z");
const TODAY = "2026-12-19";

function graphJson() {
  return JSON.stringify({
    version: 2,
    graph_profile: "deg/v2",
    nodes: [
      { id: "adr:0001", type: "adr", layer: "L0" },
      { id: "skill:root/alpha", type: "skill", layer: "L0", name: "alpha", scope: "root", capability: "alpha", content_hash: "aaaa", version: "1.0.0" },
      { id: "skill:root/beta", type: "skill", layer: "L0", name: "beta", scope: "root", capability: "beta", content_hash: "bbbb", version: "1.0.0" },
    ],
    edges: [
      { type: "references", from: "adr:0001", to: "skill:root/alpha" },
      { type: "composes_with", from: "skill:root/alpha", to: "skill:root/beta" },
    ],
  });
}

function legacyStructureHtml(labels: string[], edgeTypes: string[], adj: number[][], extra = "") {
  return `<!doctype html><html><body><script id="structure-data" type="application/json">${JSON.stringify({ labels, edgeTypes, adj, meta: [], layers: [], types: [] })}</script>${extra}</body></html>`;
}

function legacyHistoryHtml(series: Array<{ date: string; projects: Record<string, { nodes: number; edges: number; skills: number }> }>, gaps: Array<{ from: string; to: string; days: number }>) {
  return `<!doctype html><html><body><script id="report-data" type="application/json">${JSON.stringify({ fleet: { count: 0, members: [] }, series, gaps })}</script></body></html>`;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sgd-parity-"));
  mkdirSync(join(root, "docs"), { recursive: true });
  mkdirSync(join(root, "memory", "skill-graph-metrics"), { recursive: true });
  writeFileSync(join(root, "docs", "skill-graph.json"), graphJson());
  writeFileSync(
    join(root, "memory", "skill-graph-metrics", "snapshot-2026-12-19.json"),
    JSON.stringify({ date: "2026-12-19", projects: { "co-a": { nodes: 3, edges: 2, skills: 1 } }, convergence: { converged: [] } }),
  );
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function snap() {
  return buildSnapshot(defaultDashboardConfig({ root }), { now: NOW, todayIso: TODAY });
}

describe("legacy structure report parity (B)", () => {
  test("parses the JSON island and matches a consistent snapshot", () => {
    const html = legacyStructureHtml(
      ["adr:0001", "skill:root/alpha", "skill:root/beta"],
      ["references", "composes_with"],
      [[0, 1, 0], [1, 2, 1]],
    );
    const legacy = parseLegacyStructureHtml(html)!;
    expect(legacy.labels.length).toBe(3);
    const result = compareStructureParity(snap(), legacy);
    expect(result.ok).toBe(true);
    expect(result.diffs).toEqual([]);
    expect(result.checked).toContain("node ids");
    expect(result.checked).toContain("edge type counts");
  });
  test("detects node and edge drift", () => {
    const html = legacyStructureHtml(
      ["adr:0001", "skill:root/alpha", "skill:root/gamma"], // gamma instead of beta
      ["references", "composes_with"],
      [[0, 1, 0], [1, 2, 1]],
    );
    const result = compareStructureParity(snap(), parseLegacyStructureHtml(html)!);
    expect(result.ok).toBe(false);
    expect(result.diffs.some((d) => d.includes("node ids"))).toBe(true);
  });
  test("allowDashboardAdditions tolerates graph growth since the periodic report cutoff", () => {
    // Legacy report predates the beta node/edge; additions are allowed, legacy-side-only is not.
    const subset = parseLegacyStructureHtml(
      legacyStructureHtml(["adr:0001", "skill:root/alpha"], ["references"], [[0, 1, 0]]),
    )!;
    expect(compareStructureParity(snap(), subset).ok).toBe(false);
    const grown = compareStructureParity(snap(), subset, { allowDashboardAdditions: true });
    expect(grown.ok).toBe(true);
    expect(grown.diffs).toEqual([]);
    const stale = parseLegacyStructureHtml(
      legacyStructureHtml(["adr:0001", "skill:root/alpha", "skill:root/gamma"], ["references"], [[0, 1, 0]]),
    )!;
    const staleResult = compareStructureParity(snap(), stale, { allowDashboardAdditions: true });
    expect(staleResult.ok).toBe(false);
    expect(staleResult.diffs.some((d) => d.includes("missing from dashboard"))).toBe(true);
  });
  test("returns null for malformed html (explicit missingness)", () => {
    expect(parseLegacyStructureHtml("<html>no island</html>")).toBeNull();
  });
});

describe("legacy history report parity (B)", () => {
  test("matches dates, per-date project totals and gaps", () => {
    const html = legacyHistoryHtml(
      [{ date: "2026-12-19", projects: { "co-a": { nodes: 3, edges: 2, skills: 1 } } }],
      [],
    );
    const legacy = parseLegacyHistoryHtml(html)!;
    const result = compareHistoryParity(snap(), legacy);
    expect(result.ok).toBe(true);
    expect(result.diffs).toEqual([]);
    expect(result.checked).toContain("series dates");
    expect(result.checked).toContain("per-date project totals");
  });
  test("detects date and total drift", () => {
    const html = legacyHistoryHtml(
      [{ date: "2026-12-19", projects: { "co-a": { nodes: 99, edges: 2, skills: 1 } } }],
      [],
    );
    const result = compareHistoryParity(snap(), parseLegacyHistoryHtml(html)!);
    expect(result.ok).toBe(false);
    expect(result.diffs.some((d) => d.includes("per-date project totals"))).toBe(true);
  });
});

describe("real repository parity (same cutoff)", () => {
  test("dashboard projection matches both legacy HTML reports", () => {
    const cwd = process.cwd();
    const structurePath = join(cwd, "docs", "skill-graph-structure.html");
    const historyPath = join(cwd, "docs", "skill-graph-history.html");
    if (!existsSync(structurePath) || !existsSync(historyPath)) {
      expect(true).toBe(true); // fixtures-only environment
      return;
    }
    const s = buildSnapshot(defaultDashboardConfig({ root: cwd }), { now: NOW, todayIso: TODAY });
    const structure = parseLegacyStructureHtml(readFileSync(structurePath, "utf-8"));
    expect(structure).not.toBeNull();
    // The legacy structure HTML is emitted by the periodic daily fleet report,
    // so the live graph may have nodes/edges added since that cutoff. The
    // dashboard must still contain every legacy node/edge with no regressions;
    // legacy-side-only items remain a failure.
    const sr = compareStructureParity(s, structure!, { allowDashboardAdditions: true });
    expect(sr.diffs).toEqual([]);
    expect(sr.ok).toBe(true);
    const history = parseLegacyHistoryHtml(readFileSync(historyPath, "utf-8"));
    expect(history).not.toBeNull();
    const hr = compareHistoryParity(s, history!);
    expect(hr.diffs).toEqual([]);
    expect(hr.ok).toBe(true);
  });
});
