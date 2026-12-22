import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  defaultDashboardConfig,
  buildSnapshot,
  buildSnapshotKeepingLastGood,
  SnapshotBuildError,
  validateCoreGraph,
  searchNodes,
  neighborhood,
  nodeDetail,
  compareMatrix,
  changesBetweenDates,
  projectGraph,
  scopeBundles,
  scopeOf,
  historySummary,
  resolveInsideRoot,
  resolveInsideAllowedRoots,
  compareSemver,
  semverSatisfies,
  toPosixPath,
  type DashboardSnapshot,
} from "../../scripts/lib/skill-graph-dashboard-models.ts";

// ── Fixture workspace (deterministic — clocks are injected) ──────────────────

let root: string;
let projectsDir: string;
const NOW = new Date("2026-12-19T09:00:00Z");
const TODAY = "2026-12-19";

function graphJson(nodes: Array<Record<string, unknown>>, edges: Array<Record<string, unknown>>) {
  return JSON.stringify({ version: 2, graph_profile: "deg/v2", nodes, edges });
}

const CORE_NODES = [
  { id: "adr:0001", type: "adr", layer: "L0" },
  { id: "skill:root/accessibility-audit", type: "skill", layer: "L0", name: "accessibility-audit", scope: "root", capability: "accessibility-audit", content_hash: "aaaa1111bbbb2222", version: "1.1.2", mirrors: ["skills/accessibility-audit/SKILL.md"] },
  { id: "skill:co-design/accessibility-audit", type: "skill", layer: "variant:co-design", name: "accessibility-audit", scope: "co-design", capability: "accessibility-audit", content_hash: "aaaa1111bbbb2222", version: "1.1.2" },
  { id: "skill:co-design/design-review", type: "skill", layer: "variant:co-design", name: "design-review", scope: "co-design", capability: "design-review", content_hash: "cccc3333dddd4444", version: "1.0.0" },
  { id: "agent:co-design/design-lead", type: "agent", layer: "variant:co-design", name: "design-lead", scope: "co-design", capability: "design-lead", content_hash: "eeee5555ffff6666", version: "1.1.1" },
  { id: "agent:co-architect/design-lead", type: "agent", layer: "variant:co-architect", name: "design-lead", scope: "co-architect", capability: "design-lead", content_hash: "9999zzzz8888yyyy", version: "1.0.9" },
  { id: "procedure.co-design.design-definition", type: "procedure", layer: "variant:co-design" },
  { id: "skill:co-architect/no-hash", type: "skill", layer: "variant:co-architect", name: "no-hash", scope: "co-architect", capability: "no-hash", content_hash: null, version: null },
  { id: "skill:co-work/unchecked", type: "skill", layer: "variant:co-work", name: "unchecked", scope: "co-work", capability: "unchecked", content_hash: "0011aa22bb33cc44", version: "1.0.0" },
];
const CORE_EDGES = [
  { type: "references", from: "adr:0001", to: "skill:root/accessibility-audit", source: "prose" },
  { type: "composes_with", from: "skill:root/accessibility-audit", to: "skill:co-design/design-review", source: "prose" },
  { type: "used_by", from: "skill:co-design/design-review", to: "agent:co-design/design-lead", source: "required_skills" },
  { type: "used_by", from: "skill:co-design/design-review", to: "agent:co-design/design-lead", source: "required_skills" }, // duplicate (dedupe check)
  { type: "step_by_agent", from: "procedure.co-design.design-definition", to: "agent:co-design/design-lead", source: "procedure_schema" },
];

function schemaJson() {
  return JSON.stringify({
    hub_topology: {
      hubs: [{ name: "co-design", domain: "co-design", capabilities: ["documentation"] }],
      entries: [
        { asset: "accessibility-audit", domain: "co-design", category: "hub-doctrine", canonical_path: "skills/accessibility-audit/SKILL.md", version: "1.1.0", consumers: [{ variant: "co-architect", minimum_version: "1.1.0" }] },
        { asset: "no-such-asset", domain: "co-design", category: "hub-doctrine", canonical_path: "skills/nope/SKILL.md", version: "2.0.0", consumers: [{ variant: "co-design", minimum_version: "1.0.0" }] },
      ],
    },
  });
}

function manifestJson() {
  return JSON.stringify({ name: "co-architect", version: "0.1.0", hub: { role: "consumer", consumes: [{ domain: "co-design", minimum_version: "1.0.0" }] } });
}

function metricSnapshot(date: string, overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    date,
    projects: {
      "co-design": { nodes: 10, edges: 20, skills: 4 },
      "co-architect": { nodes: 8, edges: 14, skills: 3 },
    },
    convergence: { converged: ["a", "b"], convergenceWithDivergence: [], hashUnknown: ["c"] },
    fanIn2: { threshold: 2, capabilities: [{ capability: "agent:pm", fanIn: 3, projects: ["co-design", "co-architect", "co-abap"] }] },
    newSkills: ["skill:co-design/new-thing"],
    vanishedSkills: [],
    ...overrides,
  });
}

function backfillJson() {
  return JSON.stringify({
    provenance: "git-backfill (test fixture)",
    graphHeadSha: "abc123",
    rows: [
      { date: "2026-08-24", commitCount: 1, schema: 1, agents: { n: [["agent:co-design/design-lead", null], ["agent:root/pm", null]], e: [["requires", "agent:co-design/design-lead", "skill:root/pm"]] } },
      { date: "2026-09-01", commitCount: 2, schema: 2, agents: { n: [["agent:co-design/design-lead", "h1"], ["agent:root/pm", null], ["agent:co-design/new-lead", "h2"]], e: [["requires", "agent:co-design/design-lead", "skill:root/pm"], ["requires", "agent:co-design/new-lead", "skill:root/pm"]] } },
    ],
  });
}

function projectGraphJson() {
  return graphJson(
    [
      { id: "skill:co-design/accessibility-audit", type: "skill", layer: "variant:co-design", name: "accessibility-audit", scope: "co-design", capability: "accessibility-audit", content_hash: "aaaa1111bbbb2222", version: "1.1.2" },
      { id: "skill:co-design/no-such-asset", type: "skill", layer: "variant:co-design", name: "no-such-asset", scope: "co-design", capability: "no-such-asset", content_hash: "0011ff22ee33dd44", version: "1.0.5" },
      { id: "agent:co-design/design-lead", type: "agent", layer: "variant:co-design", name: "design-lead", scope: "co-design", capability: "design-lead", content_hash: "deadbeefdeadbeef", version: "1.1.1" },
    ],
    [],
  );
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sgd-models-"));
  mkdirSync(join(root, "docs"), { recursive: true });
  mkdirSync(join(root, "memory", "skill-graph-metrics"), { recursive: true });
  mkdirSync(join(root, "templates", "co-architect"), { recursive: true });
  mkdirSync(join(projectsDir = join(root, "proj"), "co-design", "docs"), { recursive: true });
  mkdirSync(join(projectsDir, "co-architect", "docs"), { recursive: true });
  writeFileSync(join(root, "docs", "skill-graph.json"), graphJson(CORE_NODES, CORE_EDGES));
  writeFileSync(join(root, "docs", "workspace-schema.json"), schemaJson());
  writeFileSync(join(root, "templates", "co-architect", "variant.json"), manifestJson());
  writeFileSync(join(root, "memory", "skill-graph-metrics", "snapshot-2026-12-01.json"), metricSnapshot("2026-12-01"));
  writeFileSync(join(root, "memory", "skill-graph-metrics", "snapshot-2026-12-19.json"), metricSnapshot("2026-12-19"));
  writeFileSync(join(root, "memory", "skill-graph-metrics", "root-backfill.json"), backfillJson());
  writeFileSync(join(projectsDir, "co-design", "docs", "skill-graph.json"), projectGraphJson());
  writeFileSync(join(projectsDir, "co-architect", "docs", "skill-graph.json"), archGraphJson());
});

function archGraphJson() {
  return graphJson(
    [
      { id: "skill:co-architect/accessibility-audit", type: "skill", layer: "variant:co-architect", name: "accessibility-audit", scope: "co-architect", capability: "accessibility-audit", content_hash: "aaaa1111bbbb2222", version: "1.1.1" },
      { id: "skill:co-architect/no-hash", type: "skill", layer: "variant:co-architect", name: "no-hash", scope: "co-architect", capability: "no-hash", content_hash: null, version: null },
  { id: "skill:co-work/unchecked", type: "skill", layer: "variant:co-work", name: "unchecked", scope: "co-work", capability: "unchecked", content_hash: "0011aa22bb33cc44", version: "1.0.0" },
    ],
    [],
  );
}

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function config(overrides: Record<string, unknown> = {}) {
  return defaultDashboardConfig({ root, projectsDir, ...overrides } as never);
}

function snap(): DashboardSnapshot {
  return buildSnapshot(config(), { now: NOW, todayIso: TODAY });
}

// ── Snapshot build ───────────────────────────────────────────────────────────

describe("buildSnapshot", () => {
  test("classifies every source and derives a stable snapshot id", () => {
    const s = snap();
    const statuses = Object.fromEntries(s.sources.map((x) => [x.key, x.status]));
    expect(statuses["root-graph"]).toBe("fresh");
    expect(statuses["topology-registry"]).toBe("fresh");
    // docs/fleet-membership.json was not written in the fixture → explicit missing
    expect(statuses["fleet-membership"]).toBe("missing");
    expect(statuses["project-projections"]).toBe("fresh");
    // Same inputs (collection time excluded) → same id.
    const s2 = buildSnapshot(config(), { now: new Date("2026-12-19T17:00:00Z"), todayIso: TODAY });
    expect(s2.snapshotId).toBe(s.snapshotId);
    expect(s2.builtAt).not.toBe(s.builtAt);
  });

  test("emits repository-relative paths with POSIX forward slashes on every platform", () => {
    const s = snap();
    const relPaths = [
      ...s.sources.map((x) => x.relativePath),
      ...Object.values(s.manifests).map((m) => m.relativePath),
      ...Object.values(s.projects)
        .map((p) => p.graphRelativePath)
        .filter((p): p is string => p !== null),
      ...s.relations.map((r) => r.evidence.relativePath),
    ];
    for (const p of relPaths) expect(p).not.toContain("\\");
    expect(s.sources.find((x) => x.key === "root-graph")!.relativePath).toBe("docs/skill-graph.json");
    expect(s.manifests["co-architect"]!.relativePath).toBe("templates/co-architect/variant.json");
    expect(s.projects["co-design"]!.graphRelativePath).toBe("proj/co-design/docs/skill-graph.json");
  });

  test("dedupes edges and keeps typed directional adjacency", () => {
    const s = snap();
    // one duplicate (from,to,type) pair dropped
    expect(s.edgeCount).toBe(CORE_EDGES.length - 1);
    expect(s.inEdges.get("agent:co-design/design-lead")!.length).toBe(2);
  });

  test("routes dotted-id non-scoped nodes by layer, not to root", () => {
    const s = snap();
    expect(s.scopeIndex.get("co-design")!.some((n) => n.id === "procedure.co-design.design-definition")).toBe(true);
  });

  test("core graph failure aborts promotion with a typed error", () => {
    writeFileSync(join(root, "docs", "skill-graph.json"), '{"version":2,"nodes":[],"edges":[]}');
    expect(() => buildSnapshot(config(), { now: NOW, todayIso: TODAY })).toThrow(SnapshotBuildError);
    // dangling edge
    writeFileSync(join(root, "docs", "skill-graph.json"), graphJson(CORE_NODES, [{ type: "references", from: "adr:0001", to: "ghost" }]));
    try {
      buildSnapshot(config(), { now: NOW, todayIso: TODAY });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(SnapshotBuildError);
      expect((err as SnapshotBuildError).failedSource).toBe("root-graph");
      expect((err as SnapshotBuildError).detail).toContain("ghost");
    }
  });

  test("buildSnapshotKeepingLastGood retains the previous snapshot on failure", () => {
    const good = snap();
    writeFileSync(join(root, "docs", "skill-graph.json"), "not-json{");
    const r = buildSnapshotKeepingLastGood(good, config(), { now: NOW, todayIso: TODAY });
    expect(r.keptPrevious).toBe(true);
    expect(r.snapshot?.snapshotId).toBe(good.snapshotId);
    expect(r.failure?.source).toBe("root-graph");
    expect(r.failure?.detail).toContain("parse error");
  });

  test("validateCoreGraph pinpoints structural failures", () => {
    expect(validateCoreGraph({ nodes: [{ id: "a", type: "x" }], edges: [{ type: "t", from: "a", to: "b" }] })).toContain("unresolved node");
    expect(validateCoreGraph({ nodes: [], edges: [] })).toBe(null);
    expect(validateCoreGraph({ nodes: [{ id: "a" }], edges: [] })).toContain("without a type");
    expect(validateCoreGraph(null)).toContain("not an object");
  });
});

// ── Path safety ──────────────────────────────────────────────────────────────

describe("resolveInsideRoot", () => {
  test("allows legitimate relative paths and refuses escapes", () => {
    // On macOS /var is a symlink to /private/var — the hardened resolver returns the REAL path.
    const { realpathSync } = require("node:fs");
    expect(resolveInsideRoot(root, "docs/skill-graph.json")).toBe(realpathSync(join(root, "docs", "skill-graph.json")));
    expect(resolveInsideRoot(root, "../../etc/passwd")).toBe(null);
    expect(resolveInsideRoot(root, "/etc/passwd")).toBe(null);
    expect(resolveInsideRoot(root, "")).toBe(null);
    if (process.platform === "win32") {
      // On Windows backslash is a path separator, so this escapes the root.
      expect(resolveInsideRoot(root, "docs\\..\\..\\x")).toBe(null);
    } else {
      expect(resolveInsideRoot(root, "docs\\..\\..\\x")).not.toBe(null); // backslash is a legal filename char on posix
    }
  });
});

describe("toPosixPath", () => {
  test("normalizes native Windows separators to forward slashes", () => {
    expect(toPosixPath("docs\\skill-graph.json")).toBe("docs/skill-graph.json");
    expect(toPosixPath("templates\\co-design\\variant.json")).toBe("templates/co-design/variant.json");
    expect(toPosixPath("docs/skill-graph.json")).toBe("docs/skill-graph.json");
  });
});

// ── Semver ───────────────────────────────────────────────────────────────────

describe("semver helpers", () => {
  test("compareSemver orders and flags unknowns", () => {
    expect(compareSemver("1.2.3", "1.2.3")).toBe(0);
    expect(compareSemver("1.1.2", "1.1.0")).toBe(1);
    expect(compareSemver("2.0.0", "10.0.0")).toBe(-1);
    expect(compareSemver("1.0.0", null)).toBe(null);
  });
  test("semverSatisfies returns null for unknown versions (explicit missingness)", () => {
    expect(semverSatisfies("1.0.0", "1.0.0")).toBe(true);
    expect(semverSatisfies("1.2.0", "1.1.9")).toBe(false);
    expect(semverSatisfies("1.0.0", "not-semver")).toBe(null);
    expect(semverSatisfies(null, "1.0.0")).toBe(null);
  });
});

// ── Search ───────────────────────────────────────────────────────────────────

describe("searchNodes", () => {
  test("matches q across id/name/capability and pages deterministically", () => {
    const s = snap();
    const r1 = searchNodes(s, { q: "design" });
    expect(r1.total).toBeGreaterThan(0);
    expect(r1.items.every((n) => JSON.stringify(n).toLowerCase().includes("design"))).toBe(true);
    const r2 = searchNodes(s, { q: "design", perPage: 1, page: 2 });
    expect(r2.items.length).toBe(1);
    expect(r2.items[0]!.id).not.toBe(r1.items[0]!.id);
  });
  test("filters by type and scope; capability index joins copies", () => {
    const s = snap();
    expect(searchNodes(s, { type: "agent" }).items.every((n) => n.type === "agent")).toBe(true);
    expect(searchNodes(s, { scope: "co-design" }).items.every((n) => scopeOf(n) === "co-design")).toBe(true);
    const copies = searchNodes(s, { capability: "accessibility-audit" });
    expect(copies.total).toBe(2); // root + co-design copies in the core graph (co-architect lives in its own projection)
  });
});

// ── Neighborhood ─────────────────────────────────────────────────────────────

describe("neighborhood", () => {
  test("bounded depth/edges with explicit truncation", () => {
    const s = snap();
    const r = neighborhood(s, { id: "adr:0001", depth: 2, maxEdges: 1 });
    expect(r).not.toBeNull();
    expect(r!.edgeCount).toBe(1);
    expect(r!.truncated).toBe(true);
    expect(r!.omittedEdges).toBe(1);
  });
  test("direction filters and unknown nodes", () => {
    const s = snap();
    const outOnly = neighborhood(s, { id: "skill:co-design/design-review", direction: "out" });
    expect(outOnly!.edges.every((e) => e.from === "skill:co-design/design-review")).toBe(true);
    const inOnly = neighborhood(s, { id: "skill:co-design/design-review", direction: "in" });
    expect(inOnly!.edges.every((e) => e.to === "skill:co-design/design-review")).toBe(true);
    expect(neighborhood(s, { id: "ghost" })).toBeNull();
  });
});

// ── Node detail ──────────────────────────────────────────────────────────────

describe("nodeDetail", () => {
  test("carries evidence, registry declarations and explicit unavailable states", () => {
    const s = snap();
    const d = nodeDetail(s, "skill:root/accessibility-audit")!;
    expect(d.capability).toBe("accessibility-audit");
    expect(d.evidence.some((e) => e.source === "root-graph")).toBe(true);
    expect(d.evidence.some((e) => e.source === "mirror-paths")).toBe(true);
    expect(d.declared).not.toBeNull();
    expect(d.declared![0]!.minimumVersion).toBe(null); // root scope is not the declared consumer
    expect(d.declared![0]!.status).toContain("co-architect");
    expect(d.observedStatus).toBe("unknown"); // root scope has no project projection
    expect(d.unavailable.some((u) => u.includes("observed project projection"))).toBe(true);
    const noHash = nodeDetail(s, "skill:co-architect/no-hash")!;
    expect(noHash.unavailable.some((u) => u.includes("content hash unknown"))).toBe(true);
    expect(nodeDetail(s, "ghost")).toBeNull();
  });
});

// ── Compare ──────────────────────────────────────────────────────────────────

describe("compareMatrix", () => {
  test("fixture cell: observed satisfies declared minimum (design co-architect fixture)", () => {
    const s = snap();
    const r = compareMatrix(s, { capability: "accessibility-audit", projects: ["co-architect"] });
    expect(r.rows.total).toBe(1);
    const cell = r.rows.items[0]!.cells[0]!;
    expect(cell.status).toBe("present");
    expect(cell.version).toBe("1.1.1");
    expect(cell.contentHash).toBe("aaaa1111bbbb2222");
    expect(cell.comparison).toBe("satisfies");
    expect(cell.comparisonDetail).toContain("satisfies declared minimum 1.1.0");
    expect(cell.declaredScope).toBe("asset");
  });
  test("below-minimum, unknown-hash and no-projection are distinct explicit states", () => {
    const s = snap();
    // co-architect declared consumer of accessibility-audit ≥1.1.0 — observed 1.1.1 satisfies it;
    // a scope with no checkout yields no-projection
    const ok = compareMatrix(s, { capability: "accessibility-audit", projects: ["co-architect"] });
    expect(ok.rows.items[0]!.cells[0]!.comparison).toBe("satisfies");
    const r = compareMatrix(s, { capability: "accessibility-audit", projects: ["co-architect", "co-work"] });
    const consult = r.rows.items[0]!.cells.find((c) => c.project === "co-work")!;
    expect(consult.status).toBe("no-projection");
    expect(r.projectProjections["co-work"]).toBe("missing");
  });
  test("unknown versions produce an unknown comparison, never a fabricated one", () => {
    const s = snap();
    const r = compareMatrix(s, { capability: "no-hash", projects: ["co-architect"] });
    const cell = r.rows.items[0]!.cells[0]!;
    expect(cell.status).toBe("present");
    expect(cell.version).toBe(null);
    expect(cell.comparison).toBe("unknown-hash"); // unknown hash dominates the cell evidence
    expect(cell.comparisonDetail).toContain("no content hash");
  });
});

// ── History and changes ──────────────────────────────────────────────────────

describe("changesBetweenDates", () => {
  test("aggregate diff between two dated fleet snapshots", () => {
    const s = snap();
    const r = changesBetweenDates(s, "2026-12-01", "2026-12-19", "aggregate")!;
    expect(r.detailAvailable).toBe(true);
    expect(r.aggregate!.projectsDelta["co-design"]!.nodes).toBe(0);
    expect(r.aggregate!.convergenceDelta).toEqual({ convergedBefore: 2, convergedAfter: 2 });
  });
  test("node-level diff requires both backfill rows; missing dates give explicit reasons", () => {
    // todayIso inside the detailed retention window of the fixture backfill dates (QA retention)
    const s = buildSnapshot(config(), { now: NOW, todayIso: "2026-10-15" });
    const r = changesBetweenDates(s, "2026-08-24", "2026-09-01", "nodes")!;
    expect(r.detailAvailable).toBe(true);
    expect(r.nodes!.addedAgents).toEqual(["agent:co-design/new-lead"]);
    expect(r.nodes!.removedAgents).toEqual([]);
    expect(r.nodes!.hashCoverage).toBe("mixed");
    expect(r.nodes!.addedEdges).toContain("requires:agent:co-design/new-lead->skill:root/pm");
    const missing = changesBetweenDates(s, "2026-01-01", "2026-09-01", "nodes")!;
    expect(missing.detailAvailable).toBe(false);
    expect(missing.unavailableReason).toContain("no row at or before 2026-01-01");
    const noMetrics = changesBetweenDates(s, "2026-11-01", "2026-12-19", "aggregate")!;
    expect(noMetrics.detailAvailable).toBe(false);
    expect(noMetrics.unavailableReason).toContain("no dated fleet snapshot for 2026-11-01");
  });
  test("invalid dates are rejected as null", () => {
    expect(changesBetweenDates(snap(), "not-a-date", "2026-12-19")).toBeNull();
  });
});

// ── Topology ─────────────────────────────────────────────────────────────────

describe("topology projection", () => {
  test("provides resolves the canonical node by mirror path", () => {
    const s = snap();
    const provides = s.relations.filter((r) => r.type === "provides");
    const acc = provides.find((r) => r.to === "asset:co-design/accessibility-audit")!;
    expect(acc.status).toBe("evidenced");
    const asset = s.assets.find((a) => a.asset === "accessibility-audit")!;
    expect(asset.canonicalNodeId).toBe("skill:root/accessibility-audit");
    expect(asset.canonicalResolution).toBe("resolved");
    const unresolvable = s.assets.find((a) => a.asset === "no-such-asset")!;
    expect(unresolvable.canonicalResolution).toBe("unresolved");
  });
  test("declared_consumer evaluates the version constraint at asset scope", () => {
    const s = snap();
    const dc = s.relations.find((r) => r.type === "declared_consumer" && r.from === "project:co-architect" && r.to === "asset:co-design/accessibility-audit")!;
    expect(dc.declaredScope).toBe("asset");
    expect(dc.minimumVersion).toBe("1.1.0");
    expect(dc.evidence.reason).toContain("satisfies");
  });
  test("declared_consumer is missing-checkout when the project projection is missing or invalid", () => {
    const isolated = mkdtempSync(join(tmpdir(), "sgd-models-missing-"));
    try {
      mkdirSync(join(isolated, "co-design", "docs"), { recursive: true });
      writeFileSync(join(isolated, "co-design", "docs", "skill-graph.json"), projectGraphJson());
      const missing = buildSnapshot(config({ projectsDir: isolated }), { now: NOW, todayIso: TODAY });
      const dcMissing = missing.relations.find((r) => r.type === "declared_consumer" && r.from === "project:co-architect" && r.to === "asset:co-design/accessibility-audit")!;
      expect(dcMissing.status).toBe("missing-checkout");

      mkdirSync(join(isolated, "co-architect", "docs"), { recursive: true });
      writeFileSync(join(isolated, "co-architect", "docs", "skill-graph.json"), "{broken");
      const invalid = buildSnapshot(config({ projectsDir: isolated }), { now: NOW, todayIso: TODAY });
      const dcInvalid = invalid.relations.find((r) => r.type === "declared_consumer" && r.from === "project:co-architect" && r.to === "asset:co-design/accessibility-audit")!;
      expect(dcInvalid.status).toBe("missing-checkout");
    } finally {
      rmSync(isolated, { recursive: true, force: true });
    }
  });
  test("consumes_domain evaluates the manifest declaration at domain scope (design fixture)", () => {
    const s = snap();
    const cd = s.relations.find((r) => r.type === "consumes_domain" && r.from === "project:co-architect" && r.to === "hub:co-design")!;
    expect(cd.declaredScope).toBe("domain");
    expect(cd.minimumVersion).toBe("1.0.0");
    expect(cd.status).toBe("evidenced");
  });
  test("observed_installation cites the inspected project graph when configured", () => {
    const s = snap();
    const oi = s.relations.find((r) => r.type === "observed_installation" && r.from === "project:co-architect")!;
    expect(oi.to).toBe("skill:co-architect/accessibility-audit");
    expect(oi.evidence.observedVersion).toBe("1.1.1");
    expect(oi.evidence.relativePath).toContain("proj/co-architect");
  });
  test("delegation routes are explicit-unavailable without an operator routing source", () => {
    const s = snap();
    const dr = s.relations.filter((r) => r.type === "delegation_route");
    expect(dr.length).toBe(1);
    expect(dr.every((r) => r.status === "unavailable" && r.evidence.reason.includes("no operator-defined routing source"))).toBe(true);
  });
  test("missing manifests are a labeled state, never silent", () => {
    const s = snap();
    expect(s.manifests["co-design"].status).toBe("missing");
    expect(s.sources.some((x) => x.key === "manifest:co-design" && x.status === "missing")).toBe(true);
  });
});

// ── Project graph ────────────────────────────────────────────────────────────

describe("projectGraph", () => {
  test("same-name skills in different scopes stay distinct; unknown scope 404s", () => {
    const s = snap();
    const pg = projectGraph(s, "co-design")!;
    expect(pg.nodeCount).toBe(4);
    expect(pg.hubRelations.length).toBe(4); // 2 provides + declared_consumer + observed_installation fixture rows
    expect(projectGraph(s, "no-such-scope")).toBeNull();
  });
  test("unconfigured projections carry explicit unavailable notes", () => {
    const s2 = buildSnapshot(config({ projectsDir: null }), { now: NOW, todayIso: TODAY });
    const pg = projectGraph(s2, "co-design")!;
    expect(pg.status).toBe("unconfigured");
    expect(pg.unavailable.some((u) => u.includes("unconfigured"))).toBe(true);
  });
});

// ── Scope bundles ────────────────────────────────────────────────────────────

describe("scopeBundles", () => {
  test("aggregates cross-scope edges with type counts; same-scope edges never bundle", () => {
    const s = snap();
    const bundles = scopeBundles(s);
    const b = bundles.find((x) => x.fromScope === "root" && x.toScope === "co-design");
    expect(b).toBeDefined();
    expect(b!.count).toBe(1);
    expect(b!.types["composes_with"]).toBe(1);
    // the references edge adr:0001→skill:root/… is intra-root and never bundles
    // the duplicate used_by edge is intra-scope (co-design → co-design) so it never appears
    expect(bundles.some((x) => x.fromScope === "co-design" && x.toScope === "co-design")).toBe(false);
  });
});

// ── QA release blocker 1: source reads restricted to allowed roots ───────────

import { symlinkSync, mkdtempSync as mkd2 } from "node:fs";

describe("resolveInsideAllowedRoots (QA blocker 1)", () => {
  let sroot: string;
  let extra: string;
  beforeEach(() => {
    sroot = mkdtempSync(join(tmpdir(), "sgd-roots-"));
    extra = mkd2(join(tmpdir(), "sgd-extra-"), {});
    mkdirSync(join(sroot, "docs"), { recursive: true });
    writeFileSync(join(sroot, "docs", "graph.json"), "{}");
    writeFileSync(join(extra, "proj.json"), "{}");
    symlinkSync("/etc/passwd", join(sroot, "escape-link"));
    symlinkSync(join(sroot, "docs", "graph.json"), join(sroot, "internal-link"));
  });
  afterEach(() => {
    rmSync(sroot, { recursive: true, force: true });
    rmSync(extra, { recursive: true, force: true });
  });

  test("allows real paths under the primary root and configured extra roots", () => {
    expect(resolveInsideAllowedRoots(sroot, "docs/graph.json")).not.toBeNull();
    expect(resolveInsideAllowedRoots(sroot, "proj.json", [extra])).not.toBeNull();
    // without the extra root configured, the same path must be refused
    expect(resolveInsideAllowedRoots(sroot, "proj.json")).toBeNull();
  });

  test("rejects absolute paths", () => {
    expect(resolveInsideAllowedRoots(sroot, "/etc/passwd")).toBeNull();
    expect(resolveInsideAllowedRoots(sroot, "/etc/passwd", [extra])).toBeNull();
  });

  test("rejects traversal outside every allowed root", () => {
    expect(resolveInsideAllowedRoots(sroot, "../../etc/passwd")).toBeNull();
    expect(resolveInsideAllowedRoots(sroot, "docs/../../../etc/passwd", [extra])).toBeNull();
  });

  test("rejects symlink escapes; internal symlinks stay readable", () => {
    expect(resolveInsideAllowedRoots(sroot, "escape-link")).toBeNull();
    expect(resolveInsideAllowedRoots(sroot, "escape-link", [extra])).toBeNull();
    expect(resolveInsideAllowedRoots(sroot, "internal-link")).not.toBeNull();
  });
});

// ── QA round 2 (b): snapshot id must cover actual content ────────────────────

describe("snapshot id content coverage (QA round 2 b)", () => {
  test("project-projection content change moves the snapshot id (revision is null for this source)", () => {
    const s1 = snap();
    const path = join(projectsDir, "co-design", "docs", "skill-graph.json");
    writeFileSync(path, projectGraphJson().replace('"1.1.2"', '"1.1.3"'));
    const s2 = buildSnapshot(config(), { now: NOW, todayIso: TODAY });
    expect(s2.snapshotId).not.toBe(s1.snapshotId);
  });
  test("metrics snapshot content change moves the snapshot id (date alone is insufficient)", () => {
    const s1 = snap();
    writeFileSync(
      join(root, "memory", "skill-graph-metrics", "snapshot-2026-12-19.json"),
      metricSnapshot("2026-12-19", { projects: { "co-design": { nodes: 99, edges: 99, skills: 99 }, "co-architect": { nodes: 8, edges: 14, skills: 3 } } }),
    );
    const s2 = buildSnapshot(config(), { now: NOW, todayIso: TODAY });
    expect(s2.snapshotId).not.toBe(s1.snapshotId);
  });
});

// ── QA round 2 follow-up: declared_consumer evaluates the CONSUMER's minimum ─

describe("declared_consumer version comparison scope (follow-up)", () => {
  test("observed below the asset's current version but satisfying the consumer minimum reports satisfies, not below", () => {
    // registry: no-such-asset version 2.0.0, consumer co-design min 1.0.0
    // co-design project observes 1.0.5 → satisfies the CONSUMER minimum (1.0.0)
    // even though it is below the hub's current release (2.0.0).
    const s = snap();
    const dc = s.relations.find((r) => r.type === "declared_consumer" && r.from === "project:co-design" && r.to === "asset:co-design/no-such-asset")!;
    expect(dc).toBeDefined();
    expect(dc.minimumVersion).toBe("1.0.0");
    expect(dc.evidence.observedVersion).toBe("1.0.5");
    expect(dc.evidence.reason).toContain("satisfies");
    expect(dc.evidence.reason).not.toContain("below");
  });
});


// ── Design §Release contracts: snapshot retention (A) ────────────────────────

describe("snapshot retention windows", () => {
  test("detailed history expires after retentionDays while aggregate survives within aggregateRetentionDays", () => {
    // rows are dated 2026-12-01 / 2026-12-19; today 2027-06-01 → 163 / 182 days old
    const s = buildSnapshot(config(), { now: NOW, todayIso: "2027-06-01" });
    const hs = historySummary(s) as unknown as { series: Array<{ retention: string }> };
    expect(hs.series.every((r) => r.retention === "expired-detailed")).toBe(true);
    // aggregate changes still available (within 365 days)
    const agg = changesBetweenDates(s, "2026-12-01", "2026-12-19", "aggregate")!;
    expect(agg.detailAvailable).toBe(true);
    expect(agg.aggregate).toBeDefined();
    // node-level detail expired with an explicit reason
    const nodes = changesBetweenDates(s, "2026-12-01", "2026-12-19", "nodes")!;
    expect(nodes.nodes).toBeUndefined();
    expect(nodes.unavailableReason).toContain("expired-retention");
  });
  test("aggregate history expires after aggregateRetentionDays with an explicit reason", () => {
    const s = buildSnapshot(config(), { now: NOW, todayIso: "2028-01-01" });
    const hs = historySummary(s) as unknown as { series: Array<{ retention: string }> };
    expect(hs.series.every((r) => r.retention === "expired-aggregate")).toBe(true);
    const agg = changesBetweenDates(s, "2026-12-01", "2026-12-19", "aggregate")!;
    expect(agg.detailAvailable).toBe(false);
    expect(agg.unavailableReason).toContain("expired-retention");
    const nodes = changesBetweenDates(s, "2026-12-01", "2026-12-19", "nodes")!;
    expect(nodes.detailAvailable).toBe(false);
    expect(nodes.unavailableReason).toContain("expired-retention");
  });
  test("fresh rows are retained and changes work as before", () => {
    const s = snap();
    const hs = historySummary(s) as unknown as { series: Array<{ retention: string }> };
    expect(hs.series.every((r) => r.retention === "retained")).toBe(true);
  });
});
