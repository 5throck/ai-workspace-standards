// @version 1.0.0
/**
 * Value-chain topology resolver (ADR-0066 design, Phase A).
 *
 * Interprets a project's LIVE value_chain_link rows (ADR-0210) as a directed industry graph
 * (from_industry → to_industry) and returns upstream→end-market layers via
 * Kahn's-algorithm layering. Cycles are an error — a value chain with cyclic
 * dependency is malformed data, never something to silently untangle.
 */

import type { Database } from "bun:sqlite";
import { LIVE_LINK_PREDICATE } from "./value-chain-link-live.ts";

export interface ChainLinkRow {
  id: string;
  from_industry_id: string;
  to_industry_id: string;
  direction: "upstream" | "downstream";
  elasticity: number | null;
  pass_through_rate: number | null;
}

export interface ChainTopology {
  /** Industries grouped upstream→downstream; layer 0 = pure origin nodes. */
  layers: Array<{ layer: number; industryIds: string[] }>;
  links: ChainLinkRow[];
  nodeCount: number;
}

export function resolveChainTopology(db: Database, projectId: string): ChainTopology {
  const links = db
    .query(
      `SELECT id, from_industry_id, to_industry_id, direction, elasticity, pass_through_rate FROM value_chain_link WHERE project_id = ? AND ${LIVE_LINK_PREDICATE} ORDER BY id`,
    )
    .all(projectId) as unknown as ChainLinkRow[];

  const nodes = new Set<string>();
  for (const l of links) {
    nodes.add(l.from_industry_id);
    nodes.add(l.to_industry_id);
  }

  // Kahn layering over from→to edges (direction is not read; from→to is the edge).
  // In-degree counts edges INTO a node; duplicate edges are counted and consumed twice.
  const successors = new Map<string, string[]>([...nodes].map((n) => [n, []]));
  const inDeg = new Map<string, number>([...nodes].map((n) => [n, 0]));
  for (const l of links) {
    successors.get(l.from_industry_id)!.push(l.to_industry_id);
    inDeg.set(l.to_industry_id, (inDeg.get(l.to_industry_id) ?? 0) + 1);
  }

  // layerOf[node] = longest path length from any pure-origin node (in-degree 0).
  // `resolved` holds only nodes whose incoming edges were all consumed, so a
  // cycle fed by an acyclic predecessor is still detected.
  let frontier = [...nodes].filter((n) => (inDeg.get(n) ?? 0) === 0);
  const resolved = new Set<string>(frontier);
  const layerOf = new Map<string, number>(frontier.map((n) => [n, 0]));
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const u of frontier) {
      for (const v of successors.get(u)!) {
        const candidate = (layerOf.get(u) ?? 0) + 1;
        if ((layerOf.get(v) ?? -1) < candidate) layerOf.set(v, candidate);
        inDeg.set(v, (inDeg.get(v) ?? 1) - 1);
        if ((inDeg.get(v) ?? 0) === 0) {
          resolved.add(v);
          next.push(v);
        }
      }
    }
    frontier = next;
  }

  if (resolved.size !== nodes.size) {
    const stuck = [...nodes].filter((n) => !resolved.has(n));
    throw new Error(`value-chain topology: cycle detected among industries (${stuck.length} unresolved nodes) — fix value_chain_link rows.`);
  }

  const byLayer = new Map<number, string[]>();
  for (const [node, l] of layerOf) {
    if (!byLayer.has(l)) byLayer.set(l, []);
    byLayer.get(l)!.push(node);
  }

  return {
    layers: [...byLayer.entries()].sort((a, b) => a[0] - b[0]).map(([l, ids]) => ({ layer: l, industryIds: ids.sort() })),
    links,
    nodeCount: nodes.size,
  };
}
