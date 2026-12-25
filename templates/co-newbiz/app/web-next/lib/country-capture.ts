// Country-level market observation capture (design 2026-12-14
// s1-single-source-pinning §6.2–6.5, §7.5, D-P9, D-12, F-12; migration
// 0217_country_market_observations.sql).
//
// Values a source publishes per country are preserved as queryable rows keyed
// to md_country(iso_code) and md_unit(code), with provenance and a
// stated/derived distinction. Unmapped labels are never guessed: the raw value
// lands in market_country_label_unresolved AND in the existing operating queue
// staging_unmapped (attempted_master_table = 'md_country'). The matrix payload
// only carries a countryCapture summary.
import type { Database } from "bun:sqlite";
import { ulid } from "../../../db/lib/ulid.ts";
import { COUNTRY_TAXONOMY_VERSION, normalizeCountryLabel } from "./country-taxonomy.ts";
import {
  checkCountryReconciliation,
  type CountryObservationLike,
  type CountryReconciliationResult,
  type MarketGeography,
} from "./market-pinning.ts";

export const CAPTURE_UNIT_CODES = ["usd", "usd_m", "usd_b", "krw", "krw_m", "krw_b", "pct"] as const;
export type CaptureUnitCode = (typeof CAPTURE_UNIT_CODES)[number];

export interface CountryFigureInput {
  countryLabel: string;
  metric: "size" | "share" | "cagr";
  value: number;
  unit: string;
  year: number;
  basis?: string;
  valueStatus: "stated" | "derived";
  derivation?: string | null;
  /** Optional recomputation result for a derived row (checked at 1e-6). */
  recomputedValue?: number | null;
  regionCode?: string | null;
}

export interface NormalizedCountryRow extends CountryObservationLike {
  isoCode: string;
  rawCountryLabel: string;
  labelMap: string;
  metric: "size" | "share" | "cagr";
  value: number;
  unitCode: CaptureUnitCode;
  basis: string;
  year: number;
  marketGeography: MarketGeography;
  valueStatus: "stated" | "derived";
  derivation: string | null;
  regionCode: string | null;
  recomputedValue: number | null;
}

export interface UnresolvedCountryLabel {
  rawCountryLabel: string;
  reason: string;
  payload: Record<string, unknown>;
}

export interface CountryCaptureSummary {
  status: "captured" | "not_applicable" | "failed";
  capturedRows: number;
  mappedLabels: number;
  unresolvedLabels: number;
  reconciliation: "pass" | "fail" | "not_applicable";
  capturedVersionId?: string;
  capturedAt?: string;
}

export interface WriteCountryCaptureInput {
  industryId: string;
  analysisId: string;
  matrixVersionId: string;
  sourceLabel: string;
  sourceUrl?: string | null;
  capturedFrom: "user" | "web_research" | "llm_prior";
  sourceType?: string | null;
  sourceYear?: number | null;
  marketGeography: MarketGeography;
  rows: ReadonlyArray<CountryFigureInput>;
  totalSizeB?: number | null;
  regionTotals?: Record<string, number> | null;
  /** When true (active waiver), reconciliation failure is recorded but rows are written. */
  ignoreReconciliation?: boolean;
  batchId?: string;
  now?: string;
  declaredShareSplit?: boolean;
}

export interface WriteCountryCaptureResult {
  ok: boolean;
  summary: CountryCaptureSummary;
  reconciliation: CountryReconciliationResult;
  rows: NormalizedCountryRow[];
  unresolved: UnresolvedCountryLabel[];
  droppedOutOfScope: number;
  batchId: string;
  /** Violations message list for the caller's failure detail. */
  violations: Array<{ code: string; detail: string }>;
}

/** Normalize a published unit token to an md_unit.code value. */
export function normalizeCaptureUnit(metric: string, rawUnit: string | null | undefined): CaptureUnitCode | null {
  const u = typeof rawUnit === "string" ? rawUnit.trim().toLowerCase().replace(/\s+/g, "_") : "";
  if (metric === "share" || metric === "cagr") {
    if (!u || u === "pct" || u === "percent" || u === "%" || u === "pp" || u === "share_pct") return "pct";
    return null;
  }
  const aliases: Record<string, CaptureUnitCode> = {
    usd: "usd",
    usd_m: "usd_m",
    usd_b: "usd_b",
    usd_million: "usd_m",
    usd_billion: "usd_b",
    usd_mn: "usd_m",
    usd_bn: "usd_b",
    krw: "krw",
    krw_m: "krw_m",
    krw_b: "krw_b",
    krw_million: "krw_m",
    krw_billion: "krw_b",
    pct: "pct",
  };
  if (!u) return "usd_b";
  return aliases[u] ?? null;
}

/**
 * Pure normalization + label mapping + in-batch dedup (R-18). Master ISO codes
 * gate `iso_not_in_master`; without the master set the taxonomy's full ISO set
 * is used.
 */
export function prepareCountryRows(input: {
  rows: ReadonlyArray<CountryFigureInput>;
  marketGeography: MarketGeography;
  masterIsoCodes?: ReadonlySet<string>;
}): { rows: NormalizedCountryRow[]; unresolved: UnresolvedCountryLabel[]; droppedOutOfScope: number } {
  const normalized: NormalizedCountryRow[] = [];
  const unresolved: UnresolvedCountryLabel[] = [];
  const unitExists = (unit: CaptureUnitCode) => (CAPTURE_UNIT_CODES as readonly string[]).includes(unit);
  for (const raw of input.rows ?? []) {
    const rawLabel = typeof raw.countryLabel === "string" ? raw.countryLabel : "";
    const metric = raw.metric;
    if (metric !== "size" && metric !== "share" && metric !== "cagr") {
      unresolved.push({
        rawCountryLabel: rawLabel,
        reason: "invalid_metric",
        payload: { ...raw },
      });
      continue;
    }
    const unitCode = normalizeCaptureUnit(metric, raw.unit);
    if (!unitCode || !unitExists(unitCode)) {
      unresolved.push({ rawCountryLabel: rawLabel, reason: "no_unit", payload: { ...raw } });
      continue;
    }
    // Missing capture obligations are never coerced to 0.
    if (typeof raw.value !== "number" || !Number.isFinite(raw.value)) {
      unresolved.push({ rawCountryLabel: rawLabel, reason: "invalid_value", payload: { ...raw } });
      continue;
    }
    if (typeof raw.year !== "number" || !Number.isFinite(raw.year)) {
      unresolved.push({ rawCountryLabel: rawLabel, reason: "no_year", payload: { ...raw } });
      continue;
    }
    if (raw.valueStatus === "derived" && !(typeof raw.derivation === "string" && raw.derivation.trim())) {
      unresolved.push({ rawCountryLabel: rawLabel, reason: "missing_derivation", payload: { ...raw } });
      continue;
    }
    const resolved = normalizeCountryLabel(rawLabel, input.masterIsoCodes);
    if (!("iso2" in resolved)) {
      unresolved.push({ rawCountryLabel: rawLabel, reason: resolved.reason, payload: { ...raw } });
      continue;
    }
    if (input.marketGeography === "domestic" && resolved.iso2 !== "KR") {
      // Domestic runs store KR only; never invent a KR row from a world total.
      continue;
    }
    normalized.push({
      isoCode: resolved.iso2,
      metric,
      value: raw.value,
      unitCode,
      basis: typeof raw.basis === "string" && raw.basis.trim() ? raw.basis.trim().toLowerCase() : "revenue",
      year: Math.round(raw.year),
      marketGeography: input.marketGeography,
      valueStatus: raw.valueStatus === "derived" ? "derived" : "stated",
      derivation: raw.valueStatus === "derived" ? (raw.derivation as string) : null,
      rawCountryLabel: rawLabel,
      labelMap: resolved.ruleId,
      regionCode: raw.regionCode ?? null,
      recomputedValue: raw.recomputedValue ?? null,
    });
  }

  // Collapse duplicates within one capture batch by (iso, metric, year, basis,
  // unit): prefer a stated row over a derived row; never create two rows.
  const byKey = new Map<string, NormalizedCountryRow>();
  const order: string[] = [];
  for (const row of normalized) {
    const key = `${row.isoCode}|${row.metric}|${row.year}|${row.basis}|${row.unitCode}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, row);
      order.push(key);
      continue;
    }
    if (prev.valueStatus === "derived" && row.valueStatus === "stated") {
      byKey.set(key, row);
    }
  }
  const deduped = order.map((k) => byKey.get(k) as NormalizedCountryRow);
  const droppedOutOfScope = (input.rows ?? []).length - normalized.length - unresolved.length;
  return { rows: deduped, unresolved, droppedOutOfScope: Math.max(0, droppedOutOfScope) };
}

export function buildCountryCaptureSummary(input: {
  capturedRows: number;
  unresolvedLabels: number;
  reconciliation: "pass" | "fail" | "not_applicable";
  capturedVersionId?: string;
  capturedAt?: string;
  failed?: boolean;
}): CountryCaptureSummary {
  const status: CountryCaptureSummary["status"] = input.failed
    ? "failed"
    : input.capturedRows === 0 && input.unresolvedLabels === 0
      ? "not_applicable"
      : "captured";
  return {
    status,
    capturedRows: input.capturedRows,
    mappedLabels: input.capturedRows,
    unresolvedLabels: input.unresolvedLabels,
    reconciliation: input.reconciliation,
    ...(input.capturedVersionId ? { capturedVersionId: input.capturedVersionId } : {}),
    ...(input.capturedAt ? { capturedAt: input.capturedAt } : {}),
  };
}

/**
 * Reconcile + persist a capture batch. Writes nothing when the reconciliation
 * gate fails (unless an active waiver is passed via ignoreReconciliation).
 * Callers run this inside the version-save transaction (or the version does
 * not exist — FK).
 */
export function writeCountryCapture(db: Database, input: WriteCountryCaptureInput): WriteCountryCaptureResult {
  const now = input.now ?? new Date().toISOString();
  const batchId = input.batchId ?? ulid();
  const masterRows = db.query("SELECT iso_code FROM md_country").all() as Array<{ iso_code: string }>;
  const masterSet = new Set(masterRows.map((r) => r.iso_code));
  const prepared = prepareCountryRows({
    rows: input.rows,
    marketGeography: input.marketGeography,
    masterIsoCodes: masterSet.size > 0 ? masterSet : undefined,
  });
  const reconciliation = checkCountryReconciliation({
    rows: prepared.rows,
    sourceTotal: input.totalSizeB ?? null,
    regionTotals: input.regionTotals ?? null,
    declaredShareSplit: input.declaredShareSplit ?? true,
  });
  const okReconcile = reconciliation.status !== "fail" || input.ignoreReconciliation === true;
  if (!okReconcile) {
    return {
      ok: false,
      summary: buildCountryCaptureSummary({
        capturedRows: 0,
        unresolvedLabels: prepared.unresolved.length,
        reconciliation: "fail",
        failed: true,
      }),
      reconciliation,
      rows: prepared.rows,
      unresolved: prepared.unresolved,
      droppedOutOfScope: prepared.droppedOutOfScope,
      batchId,
      violations: reconciliation.violations.map((v) => ({ code: v.code, detail: v.detail })),
    };
  }

  const unitSet = new Set((db.query("SELECT code FROM md_unit").all() as Array<{ code: string }>).map((r) => r.code));
  const labelsToInsert: UnresolvedCountryLabel[] = [];
  let inserted = 0;
  for (const row of prepared.rows) {
    if (!unitSet.has(row.unitCode)) {
      labelsToInsert.push({
        rawCountryLabel: row.rawCountryLabel,
        reason: "no_unit",
        payload: { ...row },
      });
      continue;
    }
    db.run(
      `INSERT INTO fact_market_country_observation
         (id, industry_id, analysis_id, matrix_version_id, iso_code, metric, value, unit_code, basis, year,
          market_geography, value_status, derivation, source_label, source_url, captured_from, source_type,
          source_year, raw_country_label, label_map, label_map_version, capture_batch, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        ulid(),
        input.industryId,
        input.analysisId,
        input.matrixVersionId,
        row.isoCode,
        row.metric,
        row.value,
        row.unitCode,
        row.basis,
        row.year,
        row.marketGeography,
        row.valueStatus,
        row.derivation,
        input.sourceLabel,
        input.sourceUrl ?? null,
        input.capturedFrom,
        input.sourceType ?? null,
        input.sourceYear ?? row.year,
        row.rawCountryLabel,
        row.labelMap,
        COUNTRY_TAXONOMY_VERSION,
        batchId,
        now,
      ],
    );
    inserted += 1;
  }

  const allUnresolved = [...prepared.unresolved, ...labelsToInsert];
  for (const u of allUnresolved) {
    db.run(
      `INSERT INTO market_country_label_unresolved
         (id, industry_id, analysis_id, matrix_version_id, source_label, raw_country_label, capture_batch, reason, payload_json, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        ulid(),
        input.industryId,
        input.analysisId,
        input.matrixVersionId,
        input.sourceLabel,
        u.rawCountryLabel,
        batchId,
        u.reason,
        JSON.stringify(u.payload),
        now,
      ],
    );
    // F-12 — also load the existing operating queue staging_unmapped.
    const exists = db
      .query(
        "SELECT 1 AS x FROM staging_unmapped WHERE attempted_master_table = 'md_country' AND raw_value = ? LIMIT 1",
      )
      .get(u.rawCountryLabel);
    if (!exists) {
      db.run("INSERT INTO staging_unmapped (id, raw_value, attempted_master_table, first_seen_at) VALUES (?,?,?,?)", [
        ulid(),
        u.rawCountryLabel,
        "md_country",
        now,
      ]);
    }
  }

  const statusReconcile =
    reconciliation.status === "not_applicable" || inserted === 0
      ? "not_applicable"
      : reconciliation.status === "fail"
        ? "fail"
        : "pass";
  const summary = buildCountryCaptureSummary({
    capturedRows: inserted,
    unresolvedLabels: allUnresolved.length,
    reconciliation: statusReconcile,
    capturedVersionId: input.matrixVersionId,
    capturedAt: now,
  });
  return {
    ok: true,
    summary,
    reconciliation,
    rows: prepared.rows,
    unresolved: allUnresolved,
    droppedOutOfScope: prepared.droppedOutOfScope,
    batchId,
    violations: [],
  };
}

/**
 * Domestic capture row (D-P16): KR total = anchor A. Stated when the primary
 * published the 2026 KR size; derived (with its derivation string) when the
 * primary's own CAGR projected another year to 2026. A world total × Korea
 * share is NEVER used to make this row.
 */
export function buildDomesticKrRow(input: {
  label: string;
  anchorTotal: number;
  primaryYear: number;
  primaryCagr?: number | null;
  primarySizeB: number;
  marketYear?: number | null;
  currencyUnit?: "krw_b" | "usd_b";
}): CountryFigureInput[] {
  const stated = input.primaryYear === 2026;
  return [
    {
      countryLabel: input.marketYear != null ? input.label : "South Korea",
      metric: "size",
      value: input.anchorTotal,
      unit: input.currencyUnit ?? "usd_b",
      year: 2026,
      basis: "revenue",
      valueStatus: stated ? "stated" : "derived",
      derivation: stated
        ? null
        : `S_P ${input.primarySizeB}$B @${input.primaryYear} × (1 + c_P ${input.primaryCagr ?? 0})^(2026 − ${input.primaryYear}) = ${input.anchorTotal}$B`,
    },
  ];
}
