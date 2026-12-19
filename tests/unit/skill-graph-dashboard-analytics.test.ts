import { test, expect, describe } from "bun:test";
import { centralityAnalysis, CENTRALITY_MAX_EDGES } from "../../scripts/lib/skill-graph-analytics.ts";
import type { DashboardSnapshot } from "../../scripts/lib/skill-graph-dashboard-models.ts";
import type { SkillGraphEdgeV2, SkillGraphNodeV2 } from "../../scripts/lib/skill-graph-compat.ts";

// Minimal DashboardSnapshot-shaped input for the pure analytics functions.
function snapshotOf(nodes: Array<Record<string, unknown>>, edges: Array<Record<string, unknown>>): DashboardSnapshot {
  const graph = {
    version: 2 as const,
    graph_profile: "deg/v2",
    nodes: nodes as unknown as SkillGraphNodeV2[],
    edges: edges as unknown as SkillGraphEdgeV2[],
  };
  const byId = new Map(graph.nodes.map((n) => [n.id, n] as const));
  const outEdges = new Map<string, SkillGraphEdgeV2[]>();
  const inEdges = new Map<string, SkillGraphEdgeV2[]>();
  for (const e of graph.edges) {
    if (!outEdges.has(e.from)) outEdges.set(e.from, []);
    outEdges.get(e.from)!.push(e);
    if (!inEdges.has(e.to)) inEdges.set(e.to, []);
    inEdges.get(e.to)!.push(e);
  }
  return { graph, byId, outEdges, inEdges } as unknown as DashboardSnapshot;
}

// Known-direction fixture (design §Temporal graph analysis pilot):
// hub H is pointed to by four spokes; spokes point to nothing else.
// Forward PageRank (walk along from→to) must rank H above every spoke;
// reversed orientation must not (spokes receive the walk instead).
const NODES = [
  { id: "skill:root/hub", type: "skill", layer: "L0", scope: "root", capability: "hub", name: "hub", content_hash: "h", version: "1.0.0" },
  ...["a", "b", "c", "d"].map((s) => ({
    id: `skill:root/spoke-${s}`,
    type: "skill",
    layer: "L0",
    scope: "root",
    capability: `spoke-${s}`,
    name: `spoke-${s}`,
    content_hash: s,
    version: "1.0.0",
  })),
];
const EDGES = ["a", "b", "c", "d"].map((s) => ({ type: "composes_with", from: `skill:root/spoke-${s}`, to: "skill:root/hub" }));

describe("centralityAnalysis (directional PageRank)", () => {
  test("forward orientation emphasizes the dependency (hub)", () => {
    const r = centralityAnalysis(snapshotOf(NODES, EDGES), { direction: "forward" });
    expect(r.method).toBe("pagerank");
    expect(r.converged).toBe(true);
    expect(r.exploratory).toBe(true);
    expect(r.label).toContain("exploratory");
    expect(r.edgesConsidered).toBe(4);
    expect(r.nodeUniverse.count).toBe(5);
    const top = r.scores[0]!;
    expect(top.id).toBe("skill:root/hub");
    const hubScore = r.scores[0]!.score;
    const bestSpoke = r.scores.find((s) => s.id !== "skill:root/hub")!;
    expect(hubScore).toBeGreaterThan(bestSpoke.score * 2);
    // baselines agree with raw in/out degrees
    expect(r.baselines.topByInDegree[0]).toEqual({ id: "skill:root/hub", degree: 4 });
    expect(r.baselines.topByOutDegree[0]!.degree).toBe(1);
  });

  test("reversed orientation flips the emphasis toward dependents", () => {
    const r = centralityAnalysis(snapshotOf(NODES, EDGES), { direction: "reversed" });
    const top = r.scores[0]!;
    expect(top.id).not.toBe("skill:root/hub");
    expect(r.orientationNote).toContain("reversed");
    const hub = r.scores.find((s) => s.id === "skill:root/hub")!;
    expect(hub.score).toBeLessThan(top.score);
  });

  test("relation-family filter narrows the edge set; empty family is an explicit error", () => {
    const edges = [
      ...EDGES,
      { type: "references", from: "skill:root/spoke-a", to: "skill:root/spoke-b" },
    ];
    const r = centralityAnalysis(snapshotOf(NODES, edges), { relationTypes: ["references"], direction: "forward" });
    expect(r.edgesConsidered).toBe(1);
    expect(r.relationTypes).toEqual(["references"]);
    expect(() => centralityAnalysis(snapshotOf(NODES, edges), { relationTypes: ["not-a-type"] })).toThrow("no edges match");
  });

  test("custom damping changes scores but stays deterministic", () => {
    const snap = snapshotOf(NODES, EDGES);
    const r1 = centralityAnalysis(snap, { damping: 0.5 });
    const r2 = centralityAnalysis(snap, { damping: 0.5 });
    expect(r1.scores.map((s) => s.score)).toEqual(r2.scores.map((s) => s.score));
    const r3 = centralityAnalysis(snap, { damping: 0.99 });
    expect(r1.scores[0]!.score).not.toBe(r3.scores[0]!.score);
  });

  test("dangling nodes are redistributed uniformly (no rank mass loss)", () => {
    const r = centralityAnalysis(snapshotOf(NODES, EDGES), {});
    const sum = r.scores.reduce((a, s) => a + s.score, 0);
    // full universe sums to ~1 (uniform teleport + dangling redistribution)
    expect(sum).toBeGreaterThan(0.99);
    expect(sum).toBeLessThan(1.01);
  });

  test("analysis cap refuses oversized inputs with a typed error", () => {
    const big = snapshotOf(
      Array.from({ length: 3 }, (_, i) => ({ id: `n${i}`, type: "skill", layer: "L0" })),
      Array.from({ length: CENTRALITY_MAX_EDGES + 1 }, (_, i) => ({ type: "references", from: "n0", to: "n1" })).concat([{ type: "references", from: "n0", to: "n2" }]),
    );
    expect(() => centralityAnalysis(big, {})).toThrow("analysis cap");
  });
});

// ── Design §Temporal graph analysis: eigenvector + truncated SVD (D) ─────────

import { eigenvectorCentrality, svdAnalysis } from "../../scripts/lib/skill-graph-analytics.ts";

describe("eigenvectorCentrality (direction-specific, no damping)", () => {
  // Strongly connected asymmetric fixture: dependency P receives from U1,U2,U3;
  // P→U1, U1→U2, U2→U3, U3→U1 keeps the graph irreducible in both orientations.
  const NODES = [
    { id: "skill:root/p", type: "skill", layer: "L0", scope: "root", capability: "p", name: "p", content_hash: "p", version: "1.0.0" },
    { id: "skill:root/u1", type: "skill", layer: "L0", scope: "root", capability: "u1", name: "u1", content_hash: "u1", version: "1.0.0" },
    { id: "skill:root/u2", type: "skill", layer: "L0", scope: "root", capability: "u2", name: "u2", content_hash: "u2", version: "1.0.0" },
    { id: "skill:root/u3", type: "skill", layer: "L0", scope: "root", capability: "u3", name: "u3", content_hash: "u3", version: "1.0.0" },
  ];
  const EDGES = [
    { type: "composes_with", from: "skill:root/u1", to: "skill:root/p" },
    { type: "composes_with", from: "skill:root/u2", to: "skill:root/p" },
    { type: "composes_with", from: "skill:root/u3", to: "skill:root/p" },
    { type: "composes_with", from: "skill:root/p", to: "skill:root/u1" },
    { type: "composes_with", from: "skill:root/u1", to: "skill:root/u2" },
    { type: "composes_with", from: "skill:root/u2", to: "skill:root/u3" },
    { type: "composes_with", from: "skill:root/u3", to: "skill:root/u1" },
  ];

  test("forward orientation emphasizes the dependency; reversed emphasizes dependents", () => {
    const forward = eigenvectorCentrality(snapshotOf(NODES, EDGES), { direction: "forward" });
    expect(forward.method).toBe("eigenvector");
    expect(forward.converged).toBe(true);
    expect(forward.exploratory).toBe(true);
    expect(forward.label).toContain("exploratory");
    expect(forward.damping).toBeNull(); // no damping in the eigenvector method
    expect(forward.scores[0]!.id).toBe("skill:root/p");
    const reversed = eigenvectorCentrality(snapshotOf(NODES, EDGES), { direction: "reversed" });
    expect(reversed.scores[0]!.id).not.toBe("skill:root/p");
    const pRankF = forward.scores.findIndex((s) => s.id === "skill:root/p");
    const pRankR = reversed.scores.findIndex((s) => s.id === "skill:root/p");
    expect(pRankF).toBeLessThan(pRankR);
  });

  test("a reducible graph (multiple components or isolated nodes) is refused as non-unique", () => {
    const disconnected = [
      { type: "composes_with", from: "skill:root/p", to: "skill:root/u1" },
      { type: "composes_with", from: "skill:root/u1", to: "skill:root/p" },
    ];
    expect(() => eigenvectorCentrality(snapshotOf(NODES, disconnected), { direction: "forward" })).toThrow(/non-unique|reducible|component/i);
    // a one-way star is reducible for incoming-weight eigenvector (spokes have no incoming)
    const star = EDGES.slice(0, 3); // u1,u2,u3 -> p only
    expect(() => eigenvectorCentrality(snapshotOf(NODES, star), { direction: "forward" })).toThrow(/non-unique|reducible|component/i);
  });

  test("relation-family filter and empty family error", () => {
    const r = eigenvectorCentrality(snapshotOf(NODES, EDGES), { direction: "forward", relationTypes: ["composes_with"] });
    expect(r.relationTypes).toEqual(["composes_with"]);
    expect(() => eigenvectorCentrality(snapshotOf(NODES, EDGES), { relationTypes: ["nope"] })).toThrow(/no edges/i);
  });
});

describe("svdAnalysis (project × capability, truncated SVD)", () => {
  // Two disjoint capability blocks across four projects: P1,P2 have A1,A2;
  // P3,P4 have B1,B2 → a rank-1 centered matrix; component 1 explains ~100%.
  const NODES = [
    ...["p1", "p2"].flatMap((p) => ["a1", "a2"].map((c) => ({ id: `skill:co-${p}/${c}`, type: "skill", layer: `variant:co-${p}`, scope: `co-${p}`, capability: c, name: c }))),
    ...["p3", "p4"].flatMap((p) => ["b1", "b2"].map((c) => ({ id: `skill:co-${p}/${c}`, type: "skill", layer: `variant:co-${p}`, scope: `co-${p}`, capability: c, name: c }))),
    // a zero-variance capability present in every project → dropped, reported
    ...["p1", "p2", "p3", "p4"].map((p) => ({ id: `skill:co-${p}/common`, type: "skill", layer: `variant:co-${p}`, scope: `co-${p}`, capability: "common", name: "common" })),
  ];

  test("exposes explained variance, strongest loadings and project scores with documented controls", () => {
    const r = svdAnalysis(snapshotOf(NODES, []), { k: 2 });
    expect(r.method).toBe("truncated-svd");
    expect(r.exploratory).toBe(true);
    expect(r.metric).toBe("capability-presence");
    expect(r.scaling).toContain("mean-centered");
    expect(r.dimensions.droppedZeroVariance).toBe(1); // 'common' is all-1 → dropped
    expect(r.components.length).toBeGreaterThanOrEqual(1);
    const c1 = r.components[0]!;
    expect(c1.explainedVariance).toBeGreaterThan(0.95); // rank-1 block structure
    expect(c1.topLoadings.length).toBe(4);
    const caps = c1.topLoadings.map((l) => l.capability).sort();
    expect(caps).toEqual(["a1", "a2", "b1", "b2"]);
    // project scores separate the two blocks with opposite signs
    const scores = Object.fromEntries(c1.projectScores.map((s) => [s.project, s.score]));
    expect(Math.sign(scores["co-p1"]!)).toBe(-Math.sign(scores["co-p3"]!));
    // weak components flagged
    if (r.components.length > 1) expect(r.components[1]!.weak).toBe(true);
    expect(r.cumulativeExplainedVariance).toBeGreaterThan(0.95);
  });

  test("unavailable when the matrix is too small", () => {
    const oneProject = NODES.filter((n) => n.scope === "co-p1");
    expect(() => svdAnalysis(snapshotOf(oneProject, []), { k: 2 })).toThrow(/too small|fewer than 2/i);
  });
});
