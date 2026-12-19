#!/usr/bin/env bun
// @version 1.0.0
// v1.0.0 (2026-12-19, work/skill-graph-dashboard-implementation): exploratory
//          graph analytics for the dashboard (design §"Temporal graph analysis",
//          subset: direction-specific PageRank + in/out-degree baselines).
//          Every response carries its full method metadata (orientation, damping,
//          iterations, convergence, relation family, node universe, coverage) and
//          the EXPLORATORY label — scores are signals for human review, never
//          rankings of record. SVD and eigenvector centrality are NOT implemented
//          here (reported as unmet acceptance criteria).
//
// Definition (design "Release contracts — Pilot feasibility and analytical
// validity"): PageRank is a damped walk on the selected edge direction with
// fixed baseline damping 0.85; uniform teleportation; dangling nodes distribute
// uniformly. Forward = walk from→to (user→dependency edges emphasize
// dependencies); reversed = walk to→from (emphasizes dependents). Deterministic
// given a pinned snapshot.

import { capabilityOf } from "./skill-graph-compat.ts";
import type { DashboardSnapshot } from "./skill-graph-dashboard-models.ts";

export const CENTRALITY_MAX_EDGES = 20000;
export const CENTRALITY_DEFAULT_TOLERANCE = 1e-9;
export const CENTRALITY_MAX_ITERATIONS = 200;

export interface CentralityParams {
  relationTypes?: string[];
  direction?: "forward" | "reversed";
  damping?: number;
  nodeType?: "skill" | "agent";
  tolerance?: number;
  maxIterations?: number;
}

export interface CentralityEntry {
  id: string;
  capability: string | null;
  score: number;
  inDegree: number;
  outDegree: number;
}

export interface CentralityResult {
  method: "pagerank";
  exploratory: true;
  label: "exploratory signal for human review — not a ranking of record";
  orientation: "forward" | "reversed";
  orientationNote: string;
  damping: number;
  teleportation: "uniform";
  danglingPolicy: "uniform-redistribution";
  relationTypes: string[];
  nodeUniverse: { type: string | null; count: number; basis: string };
  edgesConsidered: number;
  iterations: number;
  converged: boolean;
  residual: number;
  baselines: {
    note: string;
    topByInDegree: Array<{ id: string; degree: number }>;
    topByOutDegree: Array<{ id: string; degree: number }>;
  };
  scores: CentralityEntry[];
  unavailableReason: string | null;
}

/** Directional PageRank over the pinned snapshot with full method metadata. */
export function centralityAnalysis(snapshot: DashboardSnapshot, params: CentralityParams = {}): CentralityResult {
  const damping = params.damping ?? 0.85;
  const direction = params.direction ?? "forward";
  const tolerance = params.tolerance ?? CENTRALITY_DEFAULT_TOLERANCE;
  const maxIterations = params.maxIterations ?? CENTRALITY_MAX_ITERATIONS;
  const relationTypes = params.relationTypes ?? null;
  const nodeType = params.nodeType ?? null;

  const universe = snapshot.graph.nodes.filter((n) => nodeType === null || n.type === nodeType);
  const inUniverse = new Set(universe.map((n) => n.id));
  if (universe.length === 0) {
    throw new Error("empty node universe for the requested nodeType");
  }

  // Collect edges within the universe, optionally filtered by relation type.
  const edgeList: Array<[number, number]> = [];
  const indexById = new Map<string, number>();
  universe.forEach((n, i) => indexById.set(n.id, i));
  let edgesConsidered = 0;
  for (const e of snapshot.graph.edges) {
    if (relationTypes && !relationTypes.includes(e.type)) continue;
    if (!inUniverse.has(e.from) || !inUniverse.has(e.to)) continue;
    edgesConsidered++;
    if (edgesConsidered > CENTRALITY_MAX_EDGES) {
      throw new Error(`edge count exceeds the ${CENTRALITY_MAX_EDGES} analysis cap`);
    }
    // forward: weight flows from→to (user→dependency); reversed: to→from.
    const [src, dst] = direction === "forward" ? [e.from, e.to] : [e.to, e.from];
    edgeList.push([indexById.get(src)!, indexById.get(dst)!]);
  }
  if (edgeList.length === 0) {
    throw new Error("no edges match the requested relation family");
  }

  // Weight rows: uniform split of each node's out-weight; dangling mass is
  // redistributed uniformly (documented policy above).
  const N = universe.length;
  const outWeight = new Float64Array(N);
  for (const [, dst] of edgeList) outWeight[dst]! += 1;
  // transition: for edge src->dst (in walk direction), row src distributes to dst.
  const transition: Array<Array<[number, number]>> = Array.from({ length: N }, () => []);
  for (const [src, dst] of edgeList) transition[src]!.push([dst, 1]);

  let ranks = new Float64Array(N).fill(1 / N);
  let iterations = 0;
  let residual = Number.POSITIVE_INFINITY;
  let converged = false;
  for (; iterations < maxIterations; iterations++) {
    const next = new Float64Array(N).fill((1 - damping) / N);
    let dangling = 0;
    for (let i = 0; i < N; i++) {
      const outs = transition[i]!;
      if (outs.length === 0) {
        dangling += ranks[i]!;
        continue;
      }
      const share = (ranks[i]! * damping) / outs.length;
      for (const [dst] of outs) next[dst]! += share;
    }
    const danglingShare = (dangling * damping) / N;
    for (let i = 0; i < N; i++) next[i]! += danglingShare;
    residual = 0;
    for (let i = 0; i < N; i++) residual += Math.abs(next[i]! - ranks[i]!);
    ranks = next;
    if (residual < tolerance) {
      converged = true;
      iterations++;
      break;
    }
  }

  const scores: CentralityEntry[] = universe
    .map((n, i) => ({
      id: n.id,
      capability: n.type === "skill" || n.type === "agent" ? capabilityOf(n) : null,
      score: ranks[i]!,
      inDegree: (snapshot.inEdges.get(n.id) ?? []).filter((e) => !relationTypes || relationTypes.includes(e.type))
        .length,
      outDegree: (snapshot.outEdges.get(n.id) ?? []).filter((e) => !relationTypes || relationTypes.includes(e.type))
        .length,
    }))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));

  const topByInDegree = [...scores]
    .sort((a, b) => b.inDegree - a.inDegree || (a.id < b.id ? -1 : 1))
    .slice(0, 10)
    .map((s) => ({ id: s.id, degree: s.inDegree }));
  const topByOutDegree = [...scores]
    .sort((a, b) => b.outDegree - a.outDegree || (a.id < b.id ? -1 : 1))
    .slice(0, 10)
    .map((s) => ({ id: s.id, degree: s.outDegree }));

  return {
    method: "pagerank",
    exploratory: true,
    label: "exploratory signal for human review — not a ranking of record",
    orientation: direction,
    orientationNote:
      direction === "forward"
        ? "damped walk along from→to edges: for user→dependency relations this emphasizes dependencies"
        : "edges reversed (to→from walk): emphasizes dependents of the selected relation family",
    damping,
    teleportation: "uniform",
    danglingPolicy: "uniform-redistribution",
    relationTypes: relationTypes ?? ["(all)"],
    nodeUniverse: {
      type: nodeType,
      count: N,
      basis: nodeType ? `all ${nodeType} nodes in the pinned snapshot` : "all nodes in the pinned snapshot",
    },
    edgesConsidered,
    iterations,
    converged,
    residual,
    baselines: {
      note: "in/out-degree baselines on the same relation family, for comparing PageRank against simple connectivity",
      topByInDegree,
      topByOutDegree,
    },
    scores: scores.slice(0, 200),
    unavailableReason: null,
  };
}

// ── Direction-specific eigenvector centrality (design §Temporal graph analysis) ─
//
// Incoming-weight eigenvector centrality on the same orientation as PageRank,
// with NO damping (design: "There is no damping in the eigenvector method").
// Perron-Frobenius applies only to irreducible non-negative matrices, so a
// graph with more than one strongly connected component (or an isolated node)
// has a non-unique solution and is REFUSED with an explicit reason instead of
// publishing an arbitrary ranking (design: "do not publish an eigenvector
// ranking when the solution is non-unique, fails convergence...").
// Shifted power iteration (T + I) converges for irreducible non-negative
// matrices even when periodic; the shift does not change the eigenvector.

export interface EigenvectorParams {
  relationTypes?: string[];
  direction?: "forward" | "reversed";
  nodeType?: "skill" | "agent";
  tolerance?: number;
  maxIterations?: number;
}

export interface EigenvectorResult {
  method: "eigenvector";
  exploratory: true;
  label: string;
  orientation: "forward" | "reversed";
  orientationNote: string;
  damping: null;
  normalization: "l2-unit-norm";
  relationTypes: string[];
  nodeUniverse: { type: string | null; count: number; basis: string };
  edgesConsidered: number;
  iterations: number;
  converged: boolean;
  residual: number;
  componentCount: number;
  baselines: {
    note: string;
    topByInDegree: Array<{ id: string; degree: number }>;
    topByOutDegree: Array<{ id: string; degree: number }>;
  };
  scores: CentralityEntry[];
}

function countStronglyConnectedComponents(adj: number[][]): number {
  // Iterative Kosaraju (no recursion depth risk on large universes).
  const n = adj.length;
  const radj: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) for (const j of adj[i]!) radj[j]!.push(i);
  const visited = new Uint8Array(n);
  const order: number[] = [];
  for (let s = 0; s < n; s++) {
    if (visited[s]) continue;
    const stack: Array<[number, number]> = [[s, 0]];
    visited[s] = 1;
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const node = top[0];
      if (top[1] < adj[node]!.length) {
        const next = adj[node]![top[1]++]!;
        if (!visited[next]) {
          visited[next] = 1;
          stack.push([next, 0]);
        }
      } else {
        order.push(node);
        stack.pop();
      }
    }
  }
  const comp = new Int32Array(n).fill(-1);
  let count = 0;
  for (let oi = n - 1; oi >= 0; oi--) {
    const s = order[oi]!;
    if (comp[s] !== -1) continue;
    const stack = [s];
    comp[s] = count;
    while (stack.length) {
      const node = stack.pop()!;
      for (const prev of radj[node]!) {
        if (comp[prev] === -1) {
          comp[prev] = count;
          stack.push(prev);
        }
      }
    }
    count++;
  }
  return count;
}

export function eigenvectorCentrality(snapshot: DashboardSnapshot, params: EigenvectorParams = {}): EigenvectorResult {
  const direction = params.direction ?? "forward";
  const tolerance = params.tolerance ?? 1e-10;
  const maxIterations = params.maxIterations ?? 500;
  const relationTypes = params.relationTypes ?? null;
  const nodeType = params.nodeType ?? null;

  const universe = snapshot.graph.nodes.filter((n) => nodeType === null || n.type === nodeType);
  if (universe.length === 0) throw new Error("empty node universe for the requested nodeType");
  const indexById = new Map<string, number>();
  universe.forEach((n, i) => indexById.set(n.id, i));

  // Walk-direction adjacency (forward: weight flows from→to; reversed: to→from).
  const adj: number[][] = Array.from({ length: universe.length }, () => []);
  const edgeList: Array<[number, number]> = [];
  let edgesConsidered = 0;
  for (const e of snapshot.graph.edges) {
    if (relationTypes && !relationTypes.includes(e.type)) continue;
    if (!indexById.has(e.from) || !indexById.has(e.to)) continue;
    edgesConsidered++;
    if (edgesConsidered > CENTRALITY_MAX_EDGES)
      throw new Error(`edge count exceeds the ${CENTRALITY_MAX_EDGES} analysis cap`);
    const [src, dst] = direction === "forward" ? [e.from, e.to] : [e.to, e.from];
    const si = indexById.get(src)!;
    const di = indexById.get(dst)!;
    adj[si]!.push(di);
    edgeList.push([si, di]);
  }
  if (edgeList.length === 0) throw new Error("no edges match the requested relation family");

  const componentCount = countStronglyConnectedComponents(adj);
  if (componentCount !== 1) {
    throw new Error(
      `eigenvector centrality is non-unique — the ${direction} graph is reducible (${componentCount} strongly connected components); ` +
        "an eigenvector ranking is not published for fragmented or degenerate inputs",
    );
  }

  // Shifted power iteration on the incoming-weight operator: x_i = Σ_j W[j][i] x_j.
  // (T + I) preserves eigenvectors and converges for irreducible non-negative T.
  const n = universe.length;
  let x = new Float64Array(n).fill(1 / Math.sqrt(n));
  let iterations = 0;
  let residual = Number.POSITIVE_INFINITY;
  let converged = false;
  for (; iterations < maxIterations; iterations++) {
    const y = new Float64Array(n);
    for (let i = 0; i < n; i++) y[i]! += x[i]!; // + I shift
    for (const [src, dst] of edgeList) y[dst]! += x[src]!; // incoming weight
    let norm = 0;
    for (let i = 0; i < n; i++) norm += y[i]! * y[i]!;
    norm = Math.sqrt(norm);
    if (norm === 0) throw new Error("eigenvector centrality is degenerate (zero vector)");
    let diff = 0;
    for (let i = 0; i < n; i++) {
      const v = y[i]! / norm;
      diff += (v - x[i]!) * (v - x[i]!);
      y[i] = v;
    }
    residual = Math.sqrt(diff);
    x = y;
    if (residual < tolerance) {
      converged = true;
      iterations++;
      break;
    }
  }
  if (!converged) {
    throw new Error(
      `eigenvector centrality failed to converge after ${maxIterations} iterations (residual ${residual.toExponential(2)})`,
    );
  }

  const scores: CentralityEntry[] = universe
    .map((node, i) => ({
      id: node.id,
      capability: node.type === "skill" || node.type === "agent" ? capabilityOf(node) : null,
      score: x[i]!,
      inDegree: (snapshot.inEdges.get(node.id) ?? []).filter((e) => !relationTypes || relationTypes.includes(e.type))
        .length,
      outDegree: (snapshot.outEdges.get(node.id) ?? []).filter((e) => !relationTypes || relationTypes.includes(e.type))
        .length,
    }))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));

  const topByInDegree = [...scores]
    .sort((a, b) => b.inDegree - a.inDegree || (a.id < b.id ? -1 : 1))
    .slice(0, 10)
    .map((s) => ({ id: s.id, degree: s.inDegree }));
  const topByOutDegree = [...scores]
    .sort((a, b) => b.outDegree - a.outDegree || (a.id < b.id ? -1 : 1))
    .slice(0, 10)
    .map((s) => ({ id: s.id, degree: s.outDegree }));

  return {
    method: "eigenvector",
    exploratory: true,
    label: "exploratory signal for human review — not a ranking of record",
    orientation: direction,
    orientationNote:
      direction === "forward"
        ? "incoming-weight eigenvector along from→to edges: for user→dependency relations this emphasizes dependencies"
        : "edges reversed (to→from weights): emphasizes dependents of the selected relation family",
    damping: null,
    normalization: "l2-unit-norm",
    relationTypes: relationTypes ?? ["(all)"],
    nodeUniverse: {
      type: nodeType,
      count: n,
      basis: nodeType ? `all ${nodeType} nodes in the pinned snapshot` : "all nodes in the pinned snapshot",
    },
    edgesConsidered,
    iterations,
    converged,
    residual,
    componentCount,
    baselines: {
      note: "in/out-degree baselines on the same relation family, for comparing eigenvector centrality against simple connectivity",
      topByInDegree,
      topByOutDegree,
    },
    scores: scores.slice(0, 200),
  };
}

// ── Truncated SVD: project × capability presence matrix ─────────────────────

export const SVD_DEFAULT_K = 3;
export const SVD_MAX_K = 10;
export const SVD_WEAK_COMPONENT_THRESHOLD = 0.05;

export interface SvdParams {
  k?: number;
}

export interface SvdLoading {
  capability: string;
  loading: number;
}

export interface SvdProjectScore {
  project: string;
  score: number;
}

export interface SvdComponent {
  component: number;
  singularValue: number;
  explainedVariance: number;
  cumulativeExplainedVariance: number;
  weak: boolean;
  topLoadings: SvdLoading[];
  projectScores: SvdProjectScore[];
}

export interface SvdResult {
  method: "truncated-svd";
  exploratory: true;
  label: string;
  metric: "capability-presence";
  scaling: string;
  signConvention: string;
  k: number;
  dimensions: { projects: number; capabilities: number; droppedZeroVariance: number };
  projects: string[];
  capabilities: string[];
  components: SvdComponent[];
  cumulativeExplainedVariance: number;
  unavailableReason: null;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Truncated SVD of the project × capability presence matrix (design
 * §Temporal graph analysis). Controls documented in the response:
 *  - metric: binary capability presence in the project's own graph layer;
 *  - vocabulary: the snapshot's capability keys (skill/agent);
 *  - scaling: per-capability mean-centering, no variance scaling;
 *  - zero-variance columns (all 0 or all 1) are dropped and counted;
 *  - sign convention: the largest-|loading| entry of each component is positive;
 *  - components below SVD_WEAK_COMPONENT_THRESHOLD variance are flagged weak;
 *  - scores are exploratory signals for human review, not rankings of record. */
export function svdAnalysis(snapshot: DashboardSnapshot, params: SvdParams = {}): SvdResult {
  const projects = [
    ...new Set(snapshot.graph.nodes.filter((n) => n.type === "skill" || n.type === "agent").map((n) => scopeOfNode(n))),
  ]
    .filter((s) => s.startsWith("co-"))
    .sort();
  const capabilities = [
    ...new Set(
      snapshot.graph.nodes.filter((n) => n.type === "skill" || n.type === "agent").map((n) => capabilityOf(n)),
    ),
  ].sort();
  if (projects.length < 2 || capabilities.length < 2) {
    throw new Error(
      `capability matrix too small (${projects.length} projects × ${capabilities.length} capabilities — fewer than 2 in a dimension)`,
    );
  }
  const projectIndex = new Map(projects.map((p, i) => [p, i] as const));
  const capIndex = new Map(capabilities.map((c, j) => [c, j] as const));
  // Binary presence matrix.
  const raw: number[][] = Array.from({ length: projects.length }, () => new Array<number>(capabilities.length).fill(0));
  for (const n of snapshot.graph.nodes) {
    if (n.type !== "skill" && n.type !== "agent") continue;
    const pi = projectIndex.get(scopeOfNode(n));
    const ci = capIndex.get(capabilityOf(n));
    if (pi !== undefined && ci !== undefined) raw[pi]![ci] = 1;
  }
  // Drop zero-variance columns, mean-center the rest.
  const keptCols: number[] = [];
  let droppedZeroVariance = 0;
  for (let j = 0; j < capabilities.length; j++) {
    let sum = 0;
    for (let i = 0; i < projects.length; i++) sum += raw[i]![j]!;
    const mean = sum / projects.length;
    if (mean === 0 || mean === 1) {
      droppedZeroVariance++;
      continue;
    }
    for (let i = 0; i < projects.length; i++) raw[i]![j] = raw[i]![j]! - mean;
    keptCols.push(j);
  }
  if (keptCols.length === 0)
    throw new Error("no variance across capabilities after dropping constant columns — SVD unavailable");
  const m = projects.length;
  const n = keptCols.length;
  const A: number[][] = raw.map((row) => keptCols.map((j) => row[j]!));
  const keptCaps = keptCols.map((j) => capabilities[j]!);

  // B = A^T A (n × n)
  const B: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  let totalVariance = 0;
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      const aij = A[i]![j]!;
      if (aij === 0) continue;
      totalVariance += aij * aij;
      for (let l = 0; l < n; l++) B[j]![l]! += aij * A[i]![l]!;
    }
  }
  if (totalVariance === 0) throw new Error("matrix has zero variance — SVD unavailable");

  const k = Math.min(SVD_MAX_K, Math.max(1, Math.floor(params.k ?? SVD_DEFAULT_K)), m, n);
  const rand = mulberry32(0x5eed);
  const vectors: number[][] = [];
  const components: SvdComponent[] = [];
  let cumulative = 0;
  for (let comp = 0; comp < k; comp++) {
    // deterministic pseudo-random start, orthogonalized against previous vectors
    let v: number[] = Array.from({ length: n }, () => rand() * 2 - 1);
    for (const prev of vectors) v = subtractProjection(v, prev);
    v = normalize(v);
    let lambda = 0;
    for (let iter = 0; iter < 500; iter++) {
      let w = multiply(B, v);
      for (const prev of vectors) w = subtractProjection(w, prev);
      const normW = norm(w);
      if (normW === 0) break;
      const next = w.map((x) => x / normW);
      const delta = Math.sqrt(next.reduce((acc, x, idx) => acc + (x - v[idx]!) * (x - v[idx]!), 0));
      v = next;
      lambda = normW;
      if (delta < 1e-12) break;
    }
    // sigma = ||A v||, u = A v / sigma
    const Av = A.map((row) => row.reduce((acc, aij, j) => acc + aij * v[j]!, 0));
    let sigma = Math.sqrt(Av.reduce((acc, x) => acc + x * x, 0));
    if (sigma < 1e-12) {
      // no more signal — remaining components are weak/zero
      components.push({
        component: comp + 1,
        singularValue: 0,
        explainedVariance: 0,
        cumulativeExplainedVariance: cumulative,
        weak: true,
        topLoadings: [],
        projectScores: projects.map((p) => ({ project: p, score: 0 })),
      });
      continue;
    }
    let u = Av.map((x) => x / sigma);
    // sign convention: largest-|loading| entry positive
    let maxIdx = 0;
    for (let j = 1; j < n; j++) if (Math.abs(v[j]!) > Math.abs(v[maxIdx]!)) maxIdx = j;
    if (v[maxIdx]! < 0) {
      v = v.map((x) => -x);
      u = u.map((x) => -x);
    }
    const variance = sigma * sigma;
    const ratio = variance / totalVariance;
    cumulative += ratio;
    const weak = ratio < SVD_WEAK_COMPONENT_THRESHOLD;
    const topLoadings: SvdLoading[] = v
      .map((loading, j) => ({ capability: keptCaps[j]!, loading }))
      .sort((a, b) => Math.abs(b.loading) - Math.abs(a.loading) || (a.capability < b.capability ? -1 : 1))
      .slice(0, 10);
    const projectScores: SvdProjectScore[] = projects
      .map((p, i) => ({ project: p, score: u[i]! * sigma }))
      .sort((a, b) => Math.abs(b.score) - Math.abs(a.score) || (a.project < b.project ? -1 : 1));
    vectors.push(v);
    components.push({
      component: comp + 1,
      singularValue: sigma,
      explainedVariance: ratio,
      cumulativeExplainedVariance: cumulative,
      weak,
      topLoadings,
      projectScores,
    });
    void lambda;
  }

  return {
    method: "truncated-svd",
    exploratory: true,
    label: "exploratory signal for human review — co-adoption patterns, not a ranking of record",
    metric: "capability-presence",
    scaling: "mean-centered per capability, no variance scaling; zero-variance columns dropped",
    signConvention: "the largest-|loading| entry of each component is made positive",
    k,
    dimensions: { projects: m, capabilities: n, droppedZeroVariance },
    projects,
    capabilities: keptCaps,
    components,
    cumulativeExplainedVariance: cumulative,
    unavailableReason: null,
  };
}

function scopeOfNode(n: { scope?: string; layer?: string }): string {
  if (typeof n.scope === "string" && n.scope) return n.scope;
  if (typeof n.layer === "string" && n.layer.startsWith("variant:")) return n.layer.slice("variant:".length);
  return "root";
}

function subtractProjection(v: number[], unit: number[]): number[] {
  let dot = 0;
  for (let i = 0; i < v.length; i++) dot += v[i]! * unit[i]!;
  return v.map((x, i) => x - dot * unit[i]!);
}
function norm(v: number[]): number {
  return Math.sqrt(v.reduce((acc, x) => acc + x * x, 0));
}
function normalize(v: number[]): number[] {
  const nrm = norm(v);
  return nrm === 0 ? v.slice() : v.map((x) => x / nrm);
}
function multiply(M: number[][], v: number[]): number[] {
  return M.map((row) => row.reduce((acc, aij, j) => acc + aij * v[j]!, 0));
}
