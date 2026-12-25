// @version 1.2.0
// lookup_term — the same endpoint that backs the web UI's tooltip
// (mcp-integration.md §3, docs/architecture/ui-spec.md §1's glossary tooltip
// integration). The shared optional `locale` tool argument is forwarded as a
// query parameter by callTool/withLocale (ADR-0230 §4.1); the route resolves
// the term's locale maps and returns `_locale` resolution metadata (ADR-0236,
// design 2026-12-19-multilingual-coverage §10).

import type { RestPort, RestRequestOptions } from "../shared/rest-port.ts";

export async function lookupTerm(port: RestPort, term: string, opts?: RestRequestOptions) {
  return port.get(`/api/glossary/${encodeURIComponent(term)}`, opts);
}

/** The glossary index (key + names) — backs the glossary://index resource. */
export async function listGlossary(port: RestPort) {
  return port.get("/api/glossary");
}
