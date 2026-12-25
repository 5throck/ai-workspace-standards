// @version 1.0.0
/**
 * Overseas XBRL fact extraction (design §4.1–§4.4, §5.2, §10; OV-F-01/03/05/06/13).
 *
 * Input: SEC `companyfacts` (or companyconcept-shaped) JSON fixtures. Output:
 * normalized stated facts + derived facts (derivation_json with fact ids),
 * unmapped concepts for `staging_unmapped`, skipped facts with reason codes.
 * No LLM, no estimates, no truncation of non-integral values.
 */
import { createHash } from "node:crypto";
import { ulid } from "../../../db/lib/ulid.ts";
import type { FinancialSourceReasonCode } from "./financial-source-reason-codes.ts";
import {
  type AccountingStandard,
  deriveAccountingStandard,
  isAllowedFactTaxonomy,
  isMetadataTaxonomy,
  mapXbrlConceptToAccount,
} from "./financial-xbrl-mapping.ts";
import {
  type CanonicalPeriod,
  type FiscalPeriodCode,
  type PeriodKind,
  addDaysIso,
  buildCanonicalPeriod,
  computeDurationDays,
  deriveFiscalYear,
  isValidIsoDate,
  normalizeFiscalPeriod,
  normalizeFiscalYearEnd,
} from "./financial-statement-periods.ts";
import { buildFilingIndexUrl, normalizeAccession } from "./sec-edgar-client.ts";

export type UnitKind = "monetary" | "shares" | "per_share" | "ratio";
export type VerificationState = "verified" | "unverified" | "html_extracted" | "unparseable";
export type FilingKind =
  | "10-K"
  | "10-K/A"
  | "10-Q"
  | "10-Q/A"
  | "20-F"
  | "20-F/A"
  | "40-F"
  | "40-F/A"
  | "6-K"
  | "annual_report"
  | "interim_report"
  | "other";

export interface ExtractedFact {
  id: string;
  companyId: string;
  sourceId: string;
  accountKey: string;
  accountIfrsCode: string;
  conceptTag: string;
  dimensionsJson: string;
  dimensionsHash: string;
  dimensionScope: "consolidated" | "segment" | "parent_only" | "other" | "unknown";
  isConsolidated: boolean;
  periodId: string;
  periodStart: string;
  periodEnd: string;
  periodKind: PeriodKind;
  durationDays: number | null;
  fiscalYear: number;
  fiscalPeriod: FiscalPeriodCode | null;
  fiscalYearEnd: string | null;
  value: number;
  unitCode: string;
  unitKind: UnitKind;
  currency: string;
  decimals: number | null;
  accountingStandard: AccountingStandard;
  factOrigin: "stated" | "derived";
  derivationJson: string | null;
  derivationNote: string | null;
  reliabilityGrade: "A" | "B" | "C";
  verificationState: VerificationState;
  filingKind: FilingKind;
  filingId: string;
  filingUrl: string;
  filingDate: string;
  acceptedAt: string | null;
  isAmendment: boolean;
  amendsFilingId: string | null;
  supersededBy: string | null;
  filingSequence: number;
  isActive: boolean;
  revisionNo: number;
  fetchedAt: string;
  createdAt: string;
  rawPayload: string | null;
}

export interface SkippedFact {
  conceptTag: string;
  unit?: string;
  accession?: string;
  end?: string;
  reasonCode: FinancialSourceReasonCode;
  detail: string;
}

export interface UnmappedConceptRecord {
  rawValue: string;
  attemptedMasterTable: "md_account";
  reasonCode: FinancialSourceReasonCode;
  detail: string;
}

export interface ExtractionContext {
  companyId: string;
  cik: string;
  sourceId: string;
  sourceCode?: string;
  reliabilityGrade?: "A" | "B" | "C";
  verificationState?: VerificationState;
  fetchedAt?: string;
  now?: string;
  reportingCurrency?: string;
  fiscalYearEnd?: string | null;
}

export interface ExtractionResult {
  statedFacts: ExtractedFact[];
  derivedFacts: ExtractedFact[];
  unmapped: UnmappedConceptRecord[];
  skipped: SkippedFact[];
  reasonCounts: Partial<Record<FinancialSourceReasonCode, number>>;
  reportingCurrency: string | null;
}

export const EMPTY_DIMENSIONS_JSON = "[]";
export const EMPTY_DIMENSIONS_HASH = createHash("sha256").update(EMPTY_DIMENSIONS_JSON).digest("hex");

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

// ── Exact integer values (OV-F-06, O7) ──────────────────────────────────────

export type ExactIntegerResult = { ok: true; value: number } | { ok: false; detail: string };

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

/**
 * Parse a reported value as an exact integer. Decimal strings are parsed without
 * floating point; a non-zero fractional part is REJECTED (never truncated or
 * rounded). Out-of-64-bit values are rejected.
 */
export function parseExactInteger(raw: unknown): ExactIntegerResult {
  let s: string;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { ok: false, detail: "non_finite_value" };
    if (!Number.isInteger(raw)) {
      // Preserve the decimal representation — reject unless .0? Number.isInteger(1.0) true.
      return { ok: false, detail: "non_integral_value" };
    }
    if (Math.abs(raw) > Number.MAX_SAFE_INTEGER) {
      // A JSON number beyond safe integer precision is already lossy.
      return { ok: false, detail: "value_exceeds_exact_safe_range" };
    }
    s = String(raw);
  } else if (typeof raw === "string") {
    s = raw.trim();
  } else {
    return { ok: false, detail: "invalid_value_type" };
  }
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(s)) {
    return { ok: false, detail: "invalid_number_format" };
  }
  const negative = s.startsWith("-");
  const unsigned = s.replace(/^[+-]/, "");
  const [intPart, fracPart = ""] = unsigned.split(".");
  if (fracPart && /[1-9]/.test(fracPart)) {
    return { ok: false, detail: "non_integral_value" };
  }
  const normalizedInt = intPart.replace(/^0+(?=\d)/, "") || "0";
  let big = BigInt(normalizedInt);
  if (negative) big = -big;
  if (big < INT64_MIN || big > INT64_MAX) {
    return { ok: false, detail: "value_out_of_64bit_range" };
  }
  if (big > BigInt(Number.MAX_SAFE_INTEGER) || big < BigInt(Number.MIN_SAFE_INTEGER)) {
    return { ok: false, detail: "value_exceeds_exact_safe_range" };
  }
  return { ok: true, value: Number(big) };
}

// ── Units / dimensions / filing kinds ───────────────────────────────────────

export interface ResolvedXbrlUnit {
  unitCode: string;
  unitKind: UnitKind;
  currency: string;
  scale: number;
}

/**
 * XBRL units → md_unit.code / unit_kind / ISO currency. Values in SEC facts are
 * in base units, so the matched md_unit is the scale-1 base unit.
 */
export function resolveXbrlUnit(
  unitName: string,
  reportingCurrency: string,
): ResolvedXbrlUnit | { unsupported: true; detail: string } {
  const unit = unitName.trim();
  if (!unit) return { unsupported: true, detail: "empty_unit" };
  const perShare = /^([A-Za-z]{3})\/shares$/.exec(unit) ?? /^([A-Za-z]{3})\s+per\s+share$/i.exec(unit);
  if (perShare) {
    const cur = perShare[1].toUpperCase();
    return { unitCode: `per_share_${cur.toLowerCase()}`, unitKind: "per_share", currency: cur, scale: 1 };
  }
  if (/^[A-Za-z]{3}$/.test(unit)) {
    const cur = unit.toUpperCase();
    if (cur === "USD" || cur === "KRW" || cur === "EUR" || cur === "GBP" || cur === "JPY" || /^[A-Z]{3}$/.test(cur)) {
      // Every ISO currency has a base md_unit <cur> seeded by 0218.
      return { unitCode: cur.toLowerCase(), unitKind: "monetary", currency: cur, scale: 1 };
    }
  }
  if (unit.toLowerCase() === "shares") {
    return {
      unitCode: "shares",
      unitKind: "shares",
      currency: reportingCurrency,
      scale: 1,
    };
  }
  if (unit.toLowerCase() === "pure") {
    return { unitCode: "ratio", unitKind: "ratio", currency: reportingCurrency, scale: 1 };
  }
  return { unsupported: true, detail: `unsupported_unit:${unit}` };
}

export function normalizeDimensions(raw: unknown): {
  dimensionsJson: string;
  dimensionsHash: string;
  dimensionScope: ExtractedFact["dimensionScope"];
  isConsolidated: boolean;
} {
  const list: Array<{ axis: string; member: string }> = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === "object") {
        const axis = String((item as { axis?: unknown }).axis ?? "").trim();
        const member = String((item as { member?: unknown }).member ?? "").trim();
        if (axis && member) list.push({ axis, member });
      }
    }
  } else if (raw && typeof raw === "object") {
    for (const [axis, member] of Object.entries(raw as Record<string, unknown>)) {
      if (axis && typeof member === "string" && member) list.push({ axis: axis.trim(), member: member.trim() });
    }
  }
  if (list.length === 0) {
    return {
      dimensionsJson: EMPTY_DIMENSIONS_JSON,
      dimensionsHash: EMPTY_DIMENSIONS_HASH,
      dimensionScope: "consolidated",
      isConsolidated: true,
    };
  }
  list.sort((a, b) => (a.axis === b.axis ? a.member.localeCompare(b.member) : a.axis.localeCompare(b.axis)));
  const json = JSON.stringify(list);
  return {
    dimensionsJson: json,
    dimensionsHash: sha256Hex(json),
    dimensionScope: "segment",
    isConsolidated: false,
  };
}

export function normalizeFilingKind(form: string | null | undefined): FilingKind {
  const f = (form ?? "").trim().toUpperCase();
  if (f === "10-K" || f === "10-K/A" || f === "10-Q" || f === "10-Q/A") return f as FilingKind;
  if (f === "20-F" || f === "20-F/A" || f === "40-F" || f === "40-F/A") return f as FilingKind;
  if (f === "6-K") return "6-K";
  if (f === "ANNUAL REPORT" || f === "ANNUAL_REPORT") return "annual_report";
  if (f === "INTERIM REPORT" || f === "INTERIM_REPORT") return "interim_report";
  return "other";
}

export function isAmendmentForm(form: string | null | undefined): boolean {
  return typeof form === "string" && /\/A$/i.test(form.trim());
}

export function normalizeAcceptedAt(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const t = Date.parse(raw);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString();
}

function readDecimals(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isInteger(raw)) return raw;
  if (typeof raw === "string" && /^-?\d+$/.test(raw.trim())) return Number(raw.trim());
  return null;
}

/** Read dei:CurrentFiscalYearEndDate (`--MM-DD`) from a companyfacts payload. */
export function extractDeiFiscalYearEnd(payload: Record<string, unknown>): string | null {
  const facts = payload.facts as Record<string, Record<string, { units?: Record<string, unknown[]> }>> | undefined;
  const dei = facts?.dei;
  if (!dei || typeof dei !== "object") return null;
  const entry = dei.CurrentFiscalYearEndDate;
  if (!entry?.units) return null;
  for (const list of Object.values(entry.units)) {
    if (!Array.isArray(list)) continue;
    for (const f of list) {
      const val = (f as { val?: unknown }).val;
      if (typeof val === "string") {
        const norm = normalizeFiscalYearEnd(val);
        if (norm) return norm;
      }
    }
  }
  return null;
}

/** Infer reporting currency from the most frequent allowed-taxonomy monetary unit. */
export function inferReportingCurrency(payload: Record<string, unknown>): string | null {
  const facts = payload.facts as Record<string, Record<string, { units?: Record<string, unknown[]> }>> | undefined;
  if (!facts || typeof facts !== "object") return null;
  const counts = new Map<string, number>();
  for (const [taxonomy, concepts] of Object.entries(facts)) {
    if (!(taxonomy === "us-gaap" || taxonomy === "ifrs-full")) continue;
    if (!concepts || typeof concepts !== "object") continue;
    for (const entry of Object.values(concepts)) {
      const units = (entry as { units?: Record<string, unknown[]> } | null)?.units;
      if (!units) continue;
      for (const unitName of Object.keys(units)) {
        if (/^[A-Za-z]{3}$/.test(unitName)) {
          const cur = unitName.toUpperCase();
          counts.set(cur, (counts.get(cur) ?? 0) + 1);
        }
      }
    }
  }
  let best: string | null = null;
  let bestCount = -1;
  for (const [cur, count] of [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (count > bestCount) {
      best = cur;
      bestCount = count;
    }
  }
  return best;
}

// ── Extraction ──────────────────────────────────────────────────────────────

function bump(counts: Partial<Record<FinancialSourceReasonCode, number>>, code: FinancialSourceReasonCode): void {
  counts[code] = (counts[code] ?? 0) + 1;
}

export function extractCompanyFacts(payload: Record<string, unknown>, ctx: ExtractionContext): ExtractionResult {
  const factsRoot = (payload.facts ?? {}) as Record<
    string,
    Record<string, { units?: Record<string, Array<Record<string, unknown>>> }>
  >;
  const fetchedAt = ctx.fetchedAt ?? new Date().toISOString();
  const createdAt = ctx.now ?? fetchedAt;
  const grade = ctx.reliabilityGrade ?? "A";
  const verificationState: VerificationState = ctx.verificationState ?? (grade === "A" ? "verified" : "unverified");
  const reportingCurrency = (ctx.reportingCurrency ?? inferReportingCurrency(payload) ?? "USD").toUpperCase();
  const fiscalYearEnd = ctx.fiscalYearEnd ?? extractDeiFiscalYearEnd(payload);

  const statedFacts: ExtractedFact[] = [];
  const unmapped: UnmappedConceptRecord[] = [];
  const skipped: SkippedFact[] = [];
  const reasonCounts: Partial<Record<FinancialSourceReasonCode, number>> = {};

  for (const [taxonomy, concepts] of Object.entries(factsRoot)) {
    if (!concepts || typeof concepts !== "object") continue;
    const taxonomyKey = taxonomy.toLowerCase();
    if (!isAllowedFactTaxonomy(`${taxonomyKey}:X`)) {
      if (taxonomyKey === "dei" || isMetadataTaxonomy(`${taxonomyKey}:X`)) {
        // Metadata taxonomies (dei/srt/invest) are not fact values; allowed as metadata only.
        continue;
      }
      for (const tag of Object.keys(concepts)) {
        const conceptTag = `${taxonomyKey}:${tag}`;
        skipped.push({
          conceptTag,
          reasonCode: "UNSUPPORTED_TAXONOMY",
          detail: "namespace not in fact-value whitelist",
        });
        bump(reasonCounts, "UNSUPPORTED_TAXONOMY");
      }
      continue;
    }

    for (const [tag, entry] of Object.entries(concepts)) {
      if (!entry || typeof entry !== "object" || !entry.units) continue;
      const conceptTag = `${taxonomyKey}:${tag}`;
      const mapping = mapXbrlConceptToAccount(conceptTag);
      if (!mapping) {
        // Explicit mapping table only (O3): never auto-create an md_account.
        unmapped.push({
          rawValue: conceptTag,
          attemptedMasterTable: "md_account",
          reasonCode: "UNSUPPORTED_TAXONOMY",
          detail: "concept not in O3 v1 mapping table",
        });
        skipped.push({ conceptTag, reasonCode: "UNSUPPORTED_TAXONOMY", detail: "unmapped concept" });
        bump(reasonCounts, "UNSUPPORTED_TAXONOMY");
        continue;
      }
      const accountingStandard = deriveAccountingStandard(conceptTag);
      if (!accountingStandard) {
        skipped.push({ conceptTag, reasonCode: "UNSUPPORTED_TAXONOMY", detail: "standard not derivable" });
        bump(reasonCounts, "UNSUPPORTED_TAXONOMY");
        continue;
      }

      for (const [unitName, unitFacts] of Object.entries(entry.units)) {
        if (!Array.isArray(unitFacts)) continue;
        const unitResolution = resolveXbrlUnit(unitName, reportingCurrency);
        if ("unsupported" in unitResolution) {
          for (const f of unitFacts) {
            skipped.push({
              conceptTag,
              unit: unitName,
              accession: typeof f?.accn === "string" ? f.accn : undefined,
              end: typeof f?.end === "string" ? f.end : undefined,
              reasonCode: "UNPARSEABLE_FILING",
              detail: unitResolution.detail,
            });
            bump(reasonCounts, "UNPARSEABLE_FILING");
          }
          continue;
        }

        for (const rawFact of unitFacts) {
          const accnRaw = typeof rawFact.accn === "string" ? rawFact.accn : null;
          const endRaw = typeof rawFact.end === "string" ? rawFact.end : null;
          const skip = (reasonCode: FinancialSourceReasonCode, detail: string) => {
            skipped.push({
              conceptTag,
              unit: unitName,
              accession: accnRaw ?? undefined,
              end: endRaw ?? undefined,
              reasonCode,
              detail,
            });
            bump(reasonCounts, reasonCode);
          };
          if (!accnRaw || !endRaw || !isValidIsoDate(endRaw)) {
            skip("UNPARSEABLE_FILING", "missing accession or invalid end date");
            continue;
          }
          let filingId: string;
          let filingUrl: string;
          try {
            filingId = normalizeAccession(accnRaw);
            filingUrl = buildFilingIndexUrl(ctx.cik, filingId);
          } catch {
            skip("UNPARSEABLE_FILING", "invalid accession");
            continue;
          }
          const filingDateRaw = typeof rawFact.filed === "string" ? rawFact.filed.slice(0, 10) : "";
          if (!isValidIsoDate(filingDateRaw)) {
            skip("UNPARSEABLE_FILING", "missing/invalid filed date");
            continue;
          }
          const startRaw = typeof rawFact.start === "string" ? rawFact.start : null;
          const periodKind: PeriodKind = startRaw ? "duration" : "instant";
          const periodStart = startRaw ?? endRaw;
          if (!isValidIsoDate(periodStart)) {
            skip("UNPARSEABLE_FILING", "invalid period start/end");
            continue;
          }
          if (periodStart > endRaw) {
            skip("UNPARSEABLE_FILING", "period start after end");
            continue;
          }
          const durationDays = periodKind === "duration" ? computeDurationDays(periodStart, endRaw) : null;

          const exact = parseExactInteger(rawFact.val);
          if (!exact.ok) {
            skip("UNPARSEABLE_FILING", exact.detail);
            continue;
          }

          let canonical: CanonicalPeriod;
          try {
            canonical = buildCanonicalPeriod({
              periodKind,
              periodStart,
              periodEnd: endRaw,
              fiscalYear: deriveFiscalYear(endRaw, typeof rawFact.fy === "number" ? rawFact.fy : null),
              fiscalPeriod: normalizeFiscalPeriod(typeof rawFact.fp === "string" ? rawFact.fp : null),
              fiscalYearEnd,
              durationDays,
            });
          } catch (err) {
            skip("UNPARSEABLE_FILING", `period error: ${err instanceof Error ? err.message : "invalid"}`);
            continue;
          }

          const dims = normalizeDimensions(rawFact.dimensions ?? rawFact.dim ?? null);
          const form = typeof rawFact.form === "string" ? rawFact.form : "other";
          const filingKind = normalizeFilingKind(form);
          const acceptedAt = normalizeAcceptedAt(rawFact.accepted ?? rawFact.acceptanceDateTime ?? null);
          const fiscalPeriod = canonical.fiscalPeriod;
          const rawPayload = JSON.stringify({
            val: rawFact.val,
            decimals: rawFact.decimals ?? null,
            unit: unitName,
            accn: filingId,
            form,
            filed: filingDateRaw,
            fy: rawFact.fy ?? null,
            fp: rawFact.fp ?? null,
            frame: rawFact.frame ?? null,
            start: startRaw,
            end: endRaw,
            dimensions: dims.dimensionsJson === EMPTY_DIMENSIONS_JSON ? [] : JSON.parse(dims.dimensionsJson),
          });

          const fact: ExtractedFact & { conceptPriority?: number } = {
            id: ulid(),
            companyId: ctx.companyId,
            sourceId: ctx.sourceId,
            accountKey: mapping.accountKey,
            accountIfrsCode: mapping.accountIfrsCode,
            conceptTag,
            dimensionsJson: dims.dimensionsJson,
            dimensionsHash: dims.dimensionsHash,
            dimensionScope: dims.dimensionScope,
            isConsolidated: dims.isConsolidated,
            periodId: canonical.id,
            periodStart: canonical.startDate,
            periodEnd: canonical.endDate,
            periodKind,
            durationDays,
            fiscalYear: canonical.fiscalYear,
            fiscalPeriod,
            fiscalYearEnd: canonical.fiscalYearEnd,
            value: exact.value,
            unitCode: unitResolution.unitCode,
            unitKind: unitResolution.unitKind,
            currency: unitResolution.currency,
            decimals: readDecimals(rawFact.decimals),
            accountingStandard,
            factOrigin: "stated",
            derivationJson: null,
            derivationNote: null,
            reliabilityGrade: grade,
            verificationState,
            filingKind,
            filingId,
            filingUrl,
            filingDate: filingDateRaw,
            acceptedAt,
            isAmendment: isAmendmentForm(form),
            amendsFilingId: null,
            supersededBy: null,
            filingSequence: 1,
            isActive: true,
            revisionNo: 1,
            fetchedAt,
            createdAt,
            rawPayload,
            conceptPriority: mapping.conceptPriority,
          };
          statedFacts.push(fact);
        }
      }
    }
  }

  // Concept precedence for the SAME logical account-period-dimension-unit-currency:
  // keep only the highest-precedence mapped concept (lowest conceptPriority).
  const bestPriorityByLogical = new Map<string, number>();
  for (const f of statedFacts as Array<ExtractedFact & { conceptPriority?: number }>) {
    const key = logicalAccountGroupKey(f);
    const p = f.conceptPriority ?? 99;
    const cur = bestPriorityByLogical.get(key);
    if (cur === undefined || p < cur) bestPriorityByLogical.set(key, p);
  }
  const selectedStated = statedFacts.filter(
    (f) =>
      (f as ExtractedFact & { conceptPriority?: number }).conceptPriority ===
      bestPriorityByLogical.get(logicalAccountGroupKey(f)),
  );
  for (const f of selectedStated) delete (f as ExtractedFact & { conceptPriority?: number }).conceptPriority;

  const normalized = normalizeStatementRevisions(selectedStated);
  const derivedFacts = deriveQuarterFacts(normalized);

  return {
    statedFacts: normalized,
    derivedFacts,
    unmapped,
    skipped,
    reasonCounts,
    reportingCurrency,
  };
}

function logicalAccountGroupKey(f: ExtractedFact): string {
  return [
    f.companyId,
    f.periodStart,
    f.periodEnd,
    f.periodKind,
    f.accountIfrsCode,
    f.dimensionsHash,
    f.unitCode,
    f.currency,
  ].join("|");
}

function logicalRevisionGroupKey(f: ExtractedFact): string {
  return [
    f.companyId,
    f.periodStart,
    f.periodEnd,
    f.periodKind,
    f.accountIfrsCode,
    f.conceptTag,
    f.dimensionsHash,
    f.unitCode,
    f.currency,
  ].join("|");
}

function effectiveTimestamp(f: ExtractedFact): number {
  if (f.acceptedAt) {
    const t = Date.parse(f.acceptedAt);
    if (!Number.isNaN(t)) return t;
  }
  const t = Date.parse(f.filingDate);
  return Number.isNaN(t) ? 0 : t;
}

function shallWin(a: ExtractedFact, b: ExtractedFact): boolean {
  // ① amendment replaces original; ② later accepted_at wins; ③ higher filing_sequence.
  const aAmend = a.isAmendment ? 1 : 0;
  const bAmend = b.isAmendment ? 1 : 0;
  if (aAmend !== bAmend) return aAmend > bAmend;
  const ta = effectiveTimestamp(a);
  const tb = effectiveTimestamp(b);
  if (ta !== tb) return ta > tb;
  return a.filingSequence >= b.filingSequence;
}

/** Amendments/restatements precedence (§4.5, OV-F-05): originals preserved with is_active=0 + superseded_by. */
export function normalizeStatementRevisions(facts: ExtractedFact[]): ExtractedFact[] {
  const groups = new Map<string, ExtractedFact[]>();
  for (const f of facts) {
    const key = logicalRevisionGroupKey(f);
    const list = groups.get(key) ?? [];
    list.push(f);
    groups.set(key, list);
  }
  const out: ExtractedFact[] = [];
  for (const list of groups.values()) {
    // Chronological order = revision index.
    const ordered = [...list].sort((a, b) => {
      const ta = effectiveTimestamp(a);
      const tb = effectiveTimestamp(b);
      if (ta !== tb) return ta - tb;
      const aAmend = a.isAmendment ? 1 : 0;
      const bAmend = b.isAmendment ? 1 : 0;
      if (aAmend !== bAmend) return aAmend - bAmend;
      return a.filingId.localeCompare(b.filingId);
    });
    const winner = ordered.reduce((best, cur) => (shallWin(cur, best) ? cur : best), ordered[0]);
    let lastNonAmendmentFilingId: string | null = null;
    ordered.forEach((f, idx) => {
      f.revisionNo = idx + 1;
      f.filingSequence = idx + 1;
      f.isActive = f === winner;
      f.supersededBy = idx < ordered.length - 1 ? ordered[idx + 1].id : null;
      if (f.isAmendment) {
        f.amendsFilingId = lastNonAmendmentFilingId ?? (idx > 0 ? ordered[idx - 1].filingId : null);
      } else {
        f.amendsFilingId = null;
        lastNonAmendmentFilingId = f.filingId;
      }
      out.push(f);
    });
  }
  return out;
}

// ── Derived facts (annual − 9M YTD = Q4) ────────────────────────────────────

export interface DerivationJson {
  formula: string;
  op: "subtract";
  inputs: Array<{ fact_id: string; role: string }>;
  unit_code: string;
  currency: string;
}

export function deriveQuarterFacts(stated: ExtractedFact[]): ExtractedFact[] {
  const derived: ExtractedFact[] = [];
  const activeStated = stated.filter(
    (f) => f.isActive && f.periodKind === "duration" && f.dimensionsJson === EMPTY_DIMENSIONS_JSON,
  );
  const annuals = activeStated.filter((f) => (f.durationDays ?? 0) >= 350 && (f.durationDays ?? 0) <= 380);
  const ytd9m = activeStated.filter((f) => (f.durationDays ?? 0) >= 240 && (f.durationDays ?? 0) <= 300);

  for (const annual of annuals) {
    for (const ytd of ytd9m) {
      if (annual.companyId !== ytd.companyId) continue;
      if (annual.accountIfrsCode !== ytd.accountIfrsCode || annual.conceptTag !== ytd.conceptTag) continue;
      if (annual.unitCode !== ytd.unitCode || annual.currency !== ytd.currency) continue;
      if (annual.dimensionsHash !== ytd.dimensionsHash) continue;
      if (annual.fiscalYear !== ytd.fiscalYear) continue;
      if (ytd.periodStart !== annual.periodStart) continue;
      if (!(ytd.periodEnd < annual.periodEnd)) continue;
      const gapDays = Math.floor((Date.parse(annual.periodEnd) - Date.parse(ytd.periodEnd)) / 86_400_000) + 1;
      if (gapDays < 60 || gapDays > 120) continue;
      const q4Start = addDaysIso(ytd.periodEnd, 1);
      const q4End = annual.periodEnd;
      // If Q4 stated already exists, never replace/hide it.
      const hasStatedQ4 = activeStated.some(
        (f) =>
          f.companyId === annual.companyId &&
          f.accountIfrsCode === annual.accountIfrsCode &&
          f.conceptTag === annual.conceptTag &&
          f.unitCode === annual.unitCode &&
          f.currency === annual.currency &&
          f.dimensionsHash === annual.dimensionsHash &&
          f.periodEnd === q4End &&
          (f.durationDays ?? 0) >= 80 &&
          (f.durationDays ?? 0) <= 100,
      );
      if (hasStatedQ4) continue;
      const value = annual.value - ytd.value;
      if (!Number.isSafeInteger(value)) continue;
      const durationDays = computeDurationDays(q4Start, q4End);
      let canonical: CanonicalPeriod;
      try {
        canonical = buildCanonicalPeriod({
          periodKind: "duration",
          periodStart: q4Start,
          periodEnd: q4End,
          fiscalYear: annual.fiscalYear,
          fiscalPeriod: "Q4",
          fiscalYearEnd: annual.fiscalYearEnd,
          durationDays,
        });
      } catch {
        continue;
      }
      const derivation: DerivationJson = {
        formula: "annual - ytd_9m",
        op: "subtract",
        inputs: [
          { fact_id: annual.id, role: "annual" },
          { fact_id: ytd.id, role: "ytd_9m" },
        ],
        unit_code: annual.unitCode,
        currency: annual.currency,
      };
      derived.push({
        id: ulid(),
        companyId: annual.companyId,
        sourceId: annual.sourceId,
        accountKey: annual.accountKey,
        accountIfrsCode: annual.accountIfrsCode,
        conceptTag: annual.conceptTag,
        dimensionsJson: annual.dimensionsJson,
        dimensionsHash: annual.dimensionsHash,
        dimensionScope: annual.dimensionScope,
        isConsolidated: annual.isConsolidated,
        periodId: canonical.id,
        periodStart: canonical.startDate,
        periodEnd: canonical.endDate,
        periodKind: "duration",
        durationDays,
        fiscalYear: annual.fiscalYear,
        fiscalPeriod: "Q4",
        fiscalYearEnd: annual.fiscalYearEnd,
        value,
        unitCode: annual.unitCode,
        unitKind: annual.unitKind,
        currency: annual.currency,
        decimals: annual.decimals,
        accountingStandard: annual.accountingStandard,
        factOrigin: "derived",
        derivationJson: JSON.stringify(derivation),
        derivationNote: "Q4 = annual − 9M YTD (derived, not a stated value)",
        reliabilityGrade: annual.reliabilityGrade,
        verificationState: annual.verificationState,
        filingKind: annual.filingKind,
        filingId: annual.filingId,
        filingUrl: annual.filingUrl,
        filingDate: annual.filingDate,
        acceptedAt: annual.acceptedAt,
        isAmendment: false,
        amendsFilingId: null,
        supersededBy: null,
        filingSequence: 1,
        isActive: true,
        revisionNo: 1,
        fetchedAt: annual.fetchedAt,
        createdAt: annual.createdAt,
        rawPayload: null,
      });
    }
  }
  return derived;
}

export interface DerivationValidation {
  valid: boolean;
  detail: string | null;
}

/** Validate derivation_json at store time: inputs exist, same scope, recomputed == stored. */
export function validateDerivedFact(
  derived: ExtractedFact,
  inputsById: Map<string, ExtractedFact>,
): DerivationValidation {
  if (derived.factOrigin !== "derived") return { valid: false, detail: "not a derived fact" };
  if (!derived.derivationJson) return { valid: false, detail: "derivation_json required for derived fact" };
  let parsed: DerivationJson;
  try {
    parsed = JSON.parse(derived.derivationJson) as DerivationJson;
  } catch {
    return { valid: false, detail: "invalid derivation_json" };
  }
  if (parsed.op !== "subtract" || parsed.formula !== "annual - ytd_9m") {
    return { valid: false, detail: "unsupported derivation formula" };
  }
  if (parsed.unit_code !== derived.unitCode || parsed.currency !== derived.currency) {
    return { valid: false, detail: "derivation unit/currency mismatch" };
  }
  const roles = new Map(parsed.inputs.map((i) => [i.role, i.fact_id]));
  const annualId = roles.get("annual");
  const ytdId = roles.get("ytd_9m");
  if (!annualId || !ytdId) return { valid: false, detail: "missing derivation input role" };
  const annual = inputsById.get(annualId);
  const ytd = inputsById.get(ytdId);
  if (!annual || !ytd) return { valid: false, detail: "derivation input fact id not found" };
  if (annual.companyId !== derived.companyId || ytd.companyId !== derived.companyId) {
    return { valid: false, detail: "derivation input company mismatch" };
  }
  for (const input of [annual, ytd]) {
    if (input.currency !== derived.currency || input.unitCode !== derived.unitCode) {
      return { valid: false, detail: "derivation input currency/unit mismatch" };
    }
    if (input.dimensionsHash !== derived.dimensionsHash) {
      return { valid: false, detail: "derivation input dimension mismatch" };
    }
    if (input.accountIfrsCode !== derived.accountIfrsCode || input.conceptTag !== derived.conceptTag) {
      return { valid: false, detail: "derivation input account mismatch" };
    }
  }
  if (annual.factOrigin === "derived" || ytd.factOrigin === "derived") {
    return { valid: false, detail: "derivation inputs must be stated facts" };
  }
  if (annual.periodEnd !== derived.periodEnd) return { valid: false, detail: "annual input end mismatch" };
  if (addDaysIso(ytd.periodEnd, 1) !== derived.periodStart) {
    return { valid: false, detail: "derived period does not start after ytd_9m end" };
  }
  const recomputed = annual.value - ytd.value;
  if (recomputed !== derived.value) {
    return { valid: false, detail: "recomputed value does not match stored value" };
  }
  return { valid: true, detail: null };
}
