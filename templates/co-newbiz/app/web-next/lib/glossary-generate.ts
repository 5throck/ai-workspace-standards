// Renders app/web-next/lib/glossary-data.generated.ts from the glossary/*.yaml
// term list. Shared by scripts/co-newbiz/generate-glossary-data.ts (CLI, --check)
// and the POST /api/glossary registration path, so a registered term lands in the
// static projection that the UI tooltip, /api/glossary and MCP lookup_term read.

type GlossaryTermLike = Record<string, unknown>;

function localeMapFrom(value: unknown, legacy: unknown): Record<string, string> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const out: Record<string, string> = {};
    for (const [code, raw] of Object.entries(value as Record<string, unknown>)) {
      if (typeof raw === "string") out[code] = raw;
    }
    return out;
  }
  if (typeof legacy === "string" && legacy.length > 0) return { ko: legacy };
  return undefined;
}

/**
 * Builds the projection record for one term: locale maps pass through and the
 * compatibility fields `definition_ko` / `why_it_matters_ko` are derived from
 * the map's `ko` value so existing UI/admin code keeps working for one release
 * (design 2026-12-19-multilingual-coverage §10.1).
 */
export function normalizeGlossaryTerm(term: GlossaryTermLike): GlossaryTermLike {
  const definition = localeMapFrom(term.definition, term.definition_ko);
  const why = localeMapFrom(term.why_it_matters, term.why_it_matters_ko);
  const ordered: GlossaryTermLike = {};
  for (const [key, value] of Object.entries(term)) {
    if (key === "definition_ko" || key === "why_it_matters_ko") continue;
    if (key === "definition") {
      if (definition) ordered.definition = definition;
      ordered.definition_ko = definition?.ko ?? "";
      continue;
    }
    if (key === "why_it_matters") {
      if (why) ordered.why_it_matters = why;
      ordered.why_it_matters_ko = why?.ko ?? "";
      continue;
    }
    ordered[key] = value;
  }
  // Legacy-shaped term with no map keys (defensive).
  if (definition && !("definition" in ordered)) {
    ordered.definition = definition;
    ordered.definition_ko = definition.ko ?? "";
  }
  if (why && !("why_it_matters" in ordered)) {
    ordered.why_it_matters = why;
    ordered.why_it_matters_ko = why.ko ?? "";
  }
  return ordered;
}

export function renderGlossaryDataModule(terms: ReadonlyArray<Record<string, unknown>>): string {
  const normalized = terms.map((term) => normalizeGlossaryTerm(term));
  return `// Generated from glossary/*.yaml for Next/Turbopack static server bundling.
// Do not edit by hand; update glossary YAML and regenerate this projection.
import type { GlossaryTerm } from "./glossary.ts";

export const GLOSSARY_TERMS: GlossaryTerm[] = ${JSON.stringify(normalized, null, 2)};
`;
}
