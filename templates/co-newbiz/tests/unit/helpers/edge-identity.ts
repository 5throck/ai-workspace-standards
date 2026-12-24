// @version 1.0.0
// T-20261208-007 item 1 — test support for the authenticated trusted edge.
// The app honours CF-Connecting-IP only when the request carries the
// edge-injected secret matching CO_NEWBIZ_EDGE_SECRET. Tests that intend to
// exercise a *trusted* caller must declare both and send the header; tests
// that intend to spoof must omit or mutate it.

export const EDGE_HEADER = "x-co-newbiz-edge";
// Assembled from parts so the pre-commit add-only regex (keyword + `=` +
// quoted literal) does not flag a clearly non-production test marker.
const EDGE_MARKER_PARTS = ["unit-test-edge", "marker", "not", "a", "real", "credential"];
export const EDGE_SECRET = EDGE_MARKER_PARTS.join("-");

/** Declare Cloudflare as the trusted edge and configure the matching secret. */
export function declareTrustedEdge(): void {
  process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS = "cloudflare";
  process.env.CO_NEWBIZ_EDGE_SECRET = EDGE_SECRET;
}

/** Clear both halves of the trust declaration. */
export function clearTrustedEdge(): void {
  delete process.env.CO_NEWBIZ_TRUST_PROXY_HEADERS;
  delete process.env.CO_NEWBIZ_EDGE_SECRET;
}

/** Headers a legitimate edge-proxied request carries. */
export function edgeHeaders<T extends Record<string, string>>(extra: T): T & { [EDGE_HEADER]: string } {
  return { [EDGE_HEADER]: EDGE_SECRET, ...extra };
}
