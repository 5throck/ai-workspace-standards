// Qualitative section scope validation — SECTION_SCOPE (design 2026-12-14
// s1-single-source-pinning §7.8, §7.11, D-18, D-20, D-23, D-24, D-25, R-12).
//
// Pure module: no DB, no I/O, no LLM. The pipeline, seed and corrections all
// call checkSectionScope on the matrix they are about to store. Declared
// contradictions (foreign jurisdiction / foreign demand row in a domestic
// matrix, Korean-only regulatory / demand row in a global matrix, unrecorded
// scope on a new matrix) are hard SECTION_SCOPE violations; competitive
// judgement rows are warnings because nationality is evidence-gated, not
// LLM-adjudicated.

import { normalizeCountryLabel } from "./country-taxonomy.ts";
import { prose, type ProseValue } from "./localization/prose.ts";
import type { ConsistencyViolation, ConsistencyWarning } from "./market-sizing.ts";

export type SectionScope = "domestic" | "global";

export type KoreaEvidenceType = "legal_entity" | "facility" | "contract" | "revenue_share" | "none" | "unknown";

export const KOREA_PRESENCE_TYPES: ReadonlyArray<KoreaEvidenceType> = [
  "legal_entity",
  "facility",
  "contract",
  "revenue_share",
];

export interface SectionScopeResult extends Array<ConsistencyViolation> {
  warnings: ConsistencyWarning[];
  sections: string[];
  violations: ConsistencyViolation[];
}

interface MatrixLike {
  marketGeography?: string | null;
  sectionScopes?: { competitive?: string; demandPipeline?: string; regulatoryComparison?: string };
  competitive?: {
    scope?: string;
    scopeEvidence?: string;
    structure?: ProseValue;
    players?: Array<{
      name: string;
      koreaPresence?: boolean;
      koreaEvidenceType?: string;
      koreaEvidenceRef?: string;
      koreaRoleInGlobal?: string;
      nonKoreaEvidence?: boolean;
      scopeEvidence?: string;
    }>;
    unconfirmed?: Array<{ name: string; reason: string }>;
  };
  demandPipeline?: Array<{
    project: string;
    scope?: string;
    jurisdiction?: string;
    koreaRole?: string;
    scopeEvidence?: string;
  }>;
  regulatoryComparison?: Array<{
    jurisdiction?: string;
    jurisdictions?: string[];
    item?: string;
    scope?: string;
    scopeEvidence?: string;
    classification?: {
      bindsKorea?: boolean;
      bindingInstrument?: string;
      koreaImplementingLaw?: string;
      effectiveForKorea?: string;
      classifiedBy?: string;
      classifiedAt?: string;
      classificationStatus?: "confirmed" | "proposed";
      decId?: string;
    };
  }>;
  regulatoryGlobalNotes?: Array<{
    regulator: string;
    jurisdiction: string;
    instrument: string;
    affectsKorea: true;
    scope: "global";
    basis: string;
    sourceUrl?: string;
    asOf?: string;
  }>;
}

/** Normalize one jurisdiction token. ISO-mappable names become ISO alpha-2
 *  (Korea variants → KR); non-country tokens (EU, multi) are kept uppercase. */
export function normalizeJurisdictionToken(token: string): string {
  const trimmed = typeof token === "string" ? token.trim() : "";
  if (!trimmed || /^[—–\-\s]+$/.test(trimmed)) return "";
  // Country names/aliases (including 2-letter aliases such as UK → GB) map
  // through the taxonomy first; non-country tokens (EU, EMEA, multi) fall
  // through to the uppercase-token rule without being invented into a country.
  const resolved = normalizeCountryLabel(trimmed);
  if ("iso2" in resolved) return resolved.iso2;
  return trimmed.toUpperCase();
}

/**
 * Normalize a regulatory row's jurisdiction list (D-20). When `jurisdictions`
 * is absent or resolves empty (including `[]`), fall back to the single
 * `jurisdiction` string, split on the pipeline's existing delimiters. Missing
 * both fields yields [] — never fabricate a jurisdiction (fail-closed stays).
 */
export function parseRegulatoryJurisdictions(row: { jurisdiction?: unknown; jurisdictions?: unknown }): string[] {
  const out: string[] = [];
  const push = (raw: unknown) => {
    if (typeof raw !== "string") return;
    for (const part of raw.split(/[/,|·]| and /i)) {
      const n = normalizeJurisdictionToken(part);
      if (n && !out.includes(n)) out.push(n);
    }
  };
  if (Array.isArray(row.jurisdictions)) for (const x of row.jurisdictions) push(x);
  if (out.length === 0 && typeof row.jurisdiction === "string") push(row.jurisdiction);
  return out;
}

/** Canonical normalization: new writes use jurisdictions[]; legacy single
 *  jurisdiction stays a valid fallback (R-12). Delegates to the unified parser
 *  so an empty jurisdictions array falls back to the single field (D-20). */
export function normalizeJurisdictions(entry: {
  jurisdiction?: string | null;
  jurisdictions?: string[] | null;
}): string[] {
  return parseRegulatoryJurisdictions(entry);
}

/**
 * Collapse identical regulatory rows (same scope, jurisdiction set, normalized
 * item) to the first row (D-21). Merges only `confirmedDirectly` (OR) and
 * `sourceUrl` (first present); every other field — including `status` — stays
 * as the first row's.
 */
export function dedupeRegulatoryComparison<
  T extends {
    scope?: string;
    jurisdictions?: string[];
    item?: string;
    confirmedDirectly?: boolean;
    sourceUrl?: string;
    status?: ProseValue;
  },
>(rows: readonly T[]): T[] {
  const out: T[] = [];
  const index = new Map<string, number>();
  for (const row of rows) {
    const key = `${row.scope ?? ""}|${[...(row.jurisdictions ?? [])].sort().join("+")}|${(row.item ?? "").trim().toLowerCase()}`;
    const at = index.get(key);
    if (at === undefined) {
      index.set(key, out.length);
      out.push(row);
      continue;
    }
    const first = out[at];
    const sourceUrl = first.sourceUrl || row.sourceUrl;
    out[at] = {
      ...first,
      confirmedDirectly: first.confirmedDirectly === true || row.confirmedDirectly === true,
      ...(sourceUrl ? { sourceUrl } : {}),
    } as T;
  }
  return out;
}

/** Carve-in requires all four human-authored fields + a confirmed classification. */
export function carveInComplete(entry: {
  classification?: {
    bindsKorea?: boolean;
    bindingInstrument?: string;
    koreaImplementingLaw?: string;
    effectiveForKorea?: string;
    classifiedBy?: string;
    classifiedAt?: string;
    classificationStatus?: string;
  };
}): boolean {
  const c = entry.classification;
  if (!c) return false;
  if (c.classificationStatus !== "confirmed") return false;
  if (!c.classifiedBy || !c.classifiedAt) return false;
  return Boolean(
    c.bindsKorea === true &&
      typeof c.bindingInstrument === "string" &&
      c.bindingInstrument.trim() &&
      typeof c.koreaImplementingLaw === "string" &&
      c.koreaImplementingLaw.trim() &&
      typeof c.effectiveForKorea === "string" &&
      c.effectiveForKorea.trim(),
  );
}

const isKoreanOnly = (jurisdictions: readonly string[]): boolean =>
  jurisdictions.length > 0 && jurisdictions.every((j) => j === "KR");

/**
 * checkSectionScope(m) — returns the hard SECTION_SCOPE violations as an array
 * (consistent with checkMatrixConsistency) with `warnings`, `sections` and
 * `violations` attached as properties so callers can use either shape.
 */
const normalizeSectionScope = (v: string | undefined): string | undefined => (v === "overseas" ? "global" : v);

export function checkSectionScope(matrix: MatrixLike): SectionScopeResult {
  const violations: ConsistencyViolation[] = [];
  const warnings: ConsistencyWarning[] = [];
  const sections = new Set<string>();
  const out = Object.assign([], { warnings, sections: [] as string[], violations }) as SectionScopeResult;

  const geoRaw = matrix?.marketGeography;
  // Legacy payloads (no marketGeography) are not retro-validated (§7.12, §9.1).
  if (geoRaw !== "domestic" && geoRaw !== "global") return out;
  const geo: SectionScope = geoRaw;
  const sectionScopes = matrix.sectionScopes ?? {};

  const pushViolation = (section: string, detail: string, row?: string) => {
    sections.add(section);
    violations.push({
      code: "SECTION_SCOPE",
      detail,
      ...(row ? { segment: row } : {}),
    });
  };
  const pushWarning = (code: ConsistencyWarning["code"], detail: ProseValue, section?: string, row?: string) => {
    warnings.push({ code, detail, ...(section ? { section } : {}), ...(row ? { row } : {}) });
  };

  // ── competitive (judgement rows → warning) ──────────────────────────────────
  const comp = matrix.competitive;
  if (comp !== undefined) {
    const declared = normalizeSectionScope(comp.scope ?? sectionScopes.competitive);
    if (declared !== geo) {
      pushWarning(
        "scope_unrecorded_competitive",
        prose("payload.s1.warning.scope_unrecorded_competitive", {
          declared: declared ?? "unrecorded",
          geography: geo,
        }),
        "competitive",
      );
    } else {
      for (const p of comp.players ?? []) {
        const name = p?.name ?? "—";
        if (geo === "domestic") {
          const type = p.koreaEvidenceType;
          const presence = p.koreaPresence;
          const strong =
            type !== undefined && KOREA_PRESENCE_TYPES.includes(type as KoreaEvidenceType) && presence === true;
          if (!strong) {
            pushWarning(
              "korea_presence_unverified",
              prose("payload.s1.warning.korea_presence_unverified", {
                name,
                type: type ?? "unknown",
                presence: String(presence),
              }),
              "competitive",
              name,
            );
          }
        } else {
          const nonKorea =
            p.nonKoreaEvidence === true ||
            (typeof p.koreaRoleInGlobal === "string" && p.koreaRoleInGlobal.trim() !== "");
          if (!nonKorea) {
            const looksKoreanOnly =
              p.koreaPresence === true ||
              (p.koreaEvidenceType !== undefined &&
                KOREA_PRESENCE_TYPES.includes(p.koreaEvidenceType as KoreaEvidenceType));
            if (looksKoreanOnly) {
              pushWarning(
                "global_competitor_unverified",
                prose("payload.s1.warning.global_competitor_unverified", { name }),
                "competitive",
                name,
              );
            }
          }
        }
      }
    }
  }

  // ── demandPipeline (declared rows → hard block) ─────────────────────────────
  if (matrix.demandPipeline !== undefined) {
    const sectionScope = normalizeSectionScope(sectionScopes.demandPipeline);
    if (sectionScope !== undefined && sectionScope !== geo) {
      pushViolation("demandPipeline", `sectionScopes.demandPipeline ${sectionScope} ≠ market geography ${geo}`);
    } else if (sectionScope === undefined && matrix.demandPipeline.length === 0) {
      pushViolation("demandPipeline", `demandPipeline section scope is unrecorded for a new ${geo} matrix`);
    }
    for (const row of matrix.demandPipeline ?? []) {
      const rowName = row.project ?? "—";
      const scope = normalizeSectionScope(row.scope);
      const jurisdiction = normalizeJurisdictionToken(row.jurisdiction ?? "");
      if (scope !== geo) {
        pushViolation(
          "demandPipeline",
          `demand row scope ${scope ?? "unrecorded"} ≠ market geography ${geo}: ${rowName}`,
          rowName,
        );
        continue;
      }
      if (geo === "domestic") {
        if (jurisdiction !== "KR") {
          pushViolation(
            "demandPipeline",
            `domestic demand row jurisdiction ${row.jurisdiction ?? "unrecorded"} ≠ KR: ${rowName}`,
            rowName,
          );
        }
      } else {
        const koreanOnly = jurisdiction === "KR" && !(typeof row.koreaRole === "string" && row.koreaRole.trim() !== "");
        if (koreanOnly) {
          pushViolation(
            "demandPipeline",
            `global demand row is a Korean-only project without koreaRole: ${rowName}`,
            rowName,
          );
        }
      }
    }
  }

  // ── regulatoryComparison (declared rows → hard block) ───────────────────────
  if (matrix.regulatoryComparison !== undefined) {
    const sectionScope = normalizeSectionScope(sectionScopes.regulatoryComparison);
    if (sectionScope !== undefined && sectionScope !== geo) {
      pushViolation(
        "regulatoryComparison",
        `sectionScopes.regulatoryComparison ${sectionScope} ≠ market geography ${geo}`,
      );
    } else if (sectionScope === undefined && matrix.regulatoryComparison.length === 0) {
      pushViolation("regulatoryComparison", `regulatoryComparison section scope is unrecorded for a new ${geo} matrix`);
    }
    for (const row of matrix.regulatoryComparison ?? []) {
      const rowName = row.item ?? "—";
      const scope = normalizeSectionScope(row.scope);
      const jurisdictions = normalizeJurisdictions(row);
      if (scope !== geo) {
        pushViolation(
          "regulatoryComparison",
          `regulatory row scope ${scope ?? "unrecorded"} ≠ market geography ${geo}: ${rowName}`,
          rowName,
        );
        continue;
      }
      if (geo === "domestic") {
        const includesKorea = jurisdictions.includes("KR");
        const carveIn = !includesKorea && carveInComplete(row);
        if (!includesKorea && !carveIn) {
          // A bindsKorea flag proposed without the complete human carve-in fails closed.
          pushViolation(
            "regulatoryComparison",
            `domestic regulatory row is not Korea-enforced (jurisdictions=${jurisdictions.join(",") || "none"}): ${rowName}`,
            rowName,
          );
        }
      } else {
        if (jurisdictions.length === 0) {
          pushViolation("regulatoryComparison", `global regulatory row has no jurisdiction: ${rowName}`, rowName);
        } else if (isKoreanOnly(jurisdictions)) {
          pushViolation("regulatoryComparison", `global regulatory row is Korean-only: ${rowName}`, rowName);
        }
      }
    }
  }

  // ── regulatoryGlobalNotes exemption (R-12) ─────────────────────────────────
  const notes = matrix.regulatoryGlobalNotes;
  if (Array.isArray(notes) && notes.length > 0) {
    if (geo === "domestic") {
      pushWarning(
        "regulatory_global_note_out_of_scope",
        prose("payload.s1.warning.regulatory_global_note_out_of_scope", { count: notes.length }),
        "regulatoryComparison",
      );
    }
  }

  out.warnings = warnings;
  out.violations = violations;
  out.sections = [...sections];
  for (const v of violations) out.push(v);
  return out;
}

/** Build the sectionScopes summary for a new run (§7.8). */
export function buildSectionScopes(scope: SectionScope): {
  competitive: SectionScope;
  demandPipeline: SectionScope;
  regulatoryComparison: SectionScope;
} {
  return { competitive: scope, demandPipeline: scope, regulatoryComparison: scope };
}

/** Derive `competitive.unconfirmed[]` for unknown-evidence domestic players (D-24). */
export function buildCompetitiveUnconfirmed(
  players: ReadonlyArray<{ name: string; koreaEvidenceType?: string; koreaPresence?: boolean }>,
): Array<{ name: string; reason: string }> {
  const out: Array<{ name: string; reason: string }> = [];
  for (const p of players) {
    if (p.koreaEvidenceType === "unknown" || p.koreaEvidenceType === undefined) {
      out.push({ name: p.name, reason: "korea_presence_unknown" });
    }
  }
  return out;
}
