// Atlas compact 2D topology layout (2026-12-19 co-workspace UI design, §Atlas hub and
// spoke navigation: "Start with a list and a compact 2D relationship view").
//
// Deterministic radial layout: the spoke (the inspected team's variant) sits at the
// center; hub domains ring it in stable alphabetical order; asset edges connect the
// spoke to each hub it consumes. Declared-only evidence renders dashed, observed solid —
// but the GRAPH and the LIST derive from the same rows, so 2D/list parity is structural:
// a node or edge exists iff the list row exists, and selection is one shared state.
// Pure — unit-tested by tests/unit/co-workspace-ui-shell.test.ts.

import { collatorFor } from "./i18n.js";

/**
 * @param {Array<{domain: string, hub: string, lifecycle: {operationalState: string|null}}>} hubs
 * @param {Array<{asset: string, domain: string, status: string, declared: {registryMinimum: string|null, manifestMinimum: string|null}}>} assets
 * @param {{width?: number, height?: number, radius?: number}} opts
 * @returns {{width: number, height: number, spoke: {x:number,y:number,label:string},
 *            hubs: Array<{domain:string, x:number, y:number, state:string|null}>,
 *            edges: Array<{domain:string, asset:string, kind:"declared"|"observed"}>}}
 */
export function layoutTopology(hubs, assets, opts = {}) {
  const width = opts.width ?? 460;
  const height = opts.height ?? 260;
  const cx = width / 2;
  const cy = height / 2;
  const radius = opts.radius ?? Math.min(cx, cy) - 48;
  // Sorted by domain for a stable ring — the same order the list renders in.
  const collator = collatorFor(opts.locale ?? "en");
  const sorted = [...hubs].sort((a, b) => collator.compare(a.domain, b.domain));
  const hubNodes = sorted.map((h, i) => {
    const angle = (-Math.PI / 2) + (sorted.length === 1 ? 0 : (2 * Math.PI * i) / sorted.length);
    return {
      domain: h.domain,
      state: h.lifecycle?.operationalState ?? null,
      x: Math.round(cx + radius * Math.cos(angle)),
      y: Math.round(cy + radius * Math.sin(angle)),
    };
  });
  const hubByDomain = new Map(hubNodes.map((n) => [n.domain, n]));
  // One edge per asset row, from spoke to that row's hub. An asset whose hub is missing
  // from the hub list cannot draw (parity keeps them consistent: both come from the same
  // response, so this only fires on malformed data — skipped defensively).
  const edges = [];
  for (const a of assets) {
    const node = hubByDomain.get(a.domain);
    if (!node) continue;
    const observed = a.status === "observed";
    edges.push({
      domain: a.domain,
      asset: a.asset,
      kind: observed ? "observed" : "declared",
      // A slight perpendicular offset per asset so multiple edges to one hub fan out.
      offset: edgeOffset(edges.filter((e) => e.domain === a.domain).length),
    });
  }
  return {
    width,
    height,
    spoke: { x: cx, y: cy, label: "spoke" },
    hubs: hubNodes,
    edges,
  };
}

function edgeOffset(index) {
  return index === 0 ? 0 : (index % 2 === 1 ? 1 : -1) * Math.ceil(index / 2) * 6;
}

/** SVG path for an edge from the spoke to a hub node, with the given perpendicular offset. */
export function edgePath(spoke, hub, offset = 0) {
  const mx = (spoke.x + hub.x) / 2;
  const my = (spoke.y + hub.y) / 2;
  const dx = hub.x - spoke.x;
  const dy = hub.y - spoke.y;
  const len = Math.hypot(dx, dy) || 1;
  // Perpendicular unit vector * offset — the fan-out that separates parallel edges.
  const ox = (-dy / len) * offset;
  const oy = (dx / len) * offset;
  return `M ${spoke.x} ${spoke.y} Q ${mx + ox} ${my + oy} ${hub.x} ${hub.y}`;
}
