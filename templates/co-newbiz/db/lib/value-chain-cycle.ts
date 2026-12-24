// @version 1.0.0
// Cycle detection for judged value-chain links (design 2026-12-09-link-write-path-protection D1).
// Pure: no database access. Edges are `from -> to`; `direction` is a label and is not read.

export interface CycleEdge {
  id: string;
  from_industry_id: string;
  to_industry_id: string;
}

export interface ClosingPath {
  /** [from, to, ..., from] — the closed path the new edge `from -> to` would create. */
  industryIds: string[];
  /** Ids of the existing links on `to -> ... -> from`, in order. */
  linkIds: string[];
}

/**
 * Breadth-first search from `to` towards `from` over `edges`. A hit means the new
 * edge `from -> to` would close a cycle; the result is a shortest path, and is
 * deterministic because neighbours are visited in link-id order. A visited set
 * keeps the walk terminating on graphs that already contain a cycle.
 */
export function findClosingPath(edges: readonly CycleEdge[], from: string, to: string): ClosingPath | null {
  const outgoing = new Map<string, CycleEdge[]>();
  for (const e of [...edges].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const list = outgoing.get(e.from_industry_id);
    if (list) list.push(e);
    else outgoing.set(e.from_industry_id, [e]);
  }
  if (to === from) return { industryIds: [from, from], linkIds: [] };
  const via = new Map<string, CycleEdge>(); // node -> edge used to reach it
  const visited = new Set<string>([to]);
  let frontier = [to];
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const node of frontier) {
      for (const e of outgoing.get(node) ?? []) {
        const target = e.to_industry_id;
        if (visited.has(target)) continue;
        visited.add(target);
        via.set(target, e);
        if (target === from) {
          const linkIds: string[] = [];
          const nodes: string[] = [from];
          for (let cur = from; cur !== to; ) {
            const edge = via.get(cur)!;
            linkIds.unshift(edge.id);
            nodes.unshift(edge.from_industry_id);
            cur = edge.from_industry_id;
          }
          return { industryIds: [from, ...nodes], linkIds };
        }
        next.push(target);
      }
    }
    frontier = next;
  }
  return null;
}
