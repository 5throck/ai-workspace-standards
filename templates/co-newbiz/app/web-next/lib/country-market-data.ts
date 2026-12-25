// Country market data read seam (design 2026-12-14 s1-single-source-pinning
// §6.6 (b), D-16, F-5, R-17/R-18).
//
// Consumers (S2 draft, HTTP country-data route) call readCountryMarketData
// instead of touching fact_market_country_observation directly. State none
// returns empty rows and coverage null — rows are never invented. Internal ids
// and audit principals are redacted; source_url is http(s) only; unresolved
// payload_json is never returned.
import type { Database } from "bun:sqlite";
import { COUNTRY_TAXONOMY } from "./country-taxonomy.ts";
import { GEO_BRIDGE_REGISTRY_VERSION, resolveCountryRegion, resolveLegacyScopeCode } from "./geo-bridge.ts";
import { getCountryTaxonomyEntry } from "./country-taxonomy.ts";
import { readSizingRegions } from "./sizing-payload.ts";
import { TAU_COUNTRY_TOTAL } from "./market-pinning.ts";

export interface CountryDataRow {
  iso_code: string;
  metric: "size" | "share" | "cagr";
  value: number;
  unit: { code: string; currency: string | null; scale: number };
  basis: string;
  year: number;
  value_status: "stated" | "derived";
  derivation: string | null;
  provenance: {
    source_label: string;
    source_url: string | null;
    captured_from: string;
    source_type: string | null;
    source_year: number | null;
  };
  raw_country_label: string;
  label_map: string;
}

export interface CountryDataCoverage {
  rollup: "none" | "partial" | "complete";
  covered: string[];
  missing: string[];
  coverage_pct: number;
  coverage_basis: "registry_relative";
  registry_version: string;
}

export interface CountryDataResult {
  industry_id: string;
  sizing_version_id: string | null;
  market_geography: "domestic" | "global" | null;
  state: "available" | "none";
  rows: CountryDataRow[];
  unresolved: Array<{ raw_country_label: string; reason: string }>;
  mapping: Array<{ iso_code: string; s1_region_code: string; target_scope_region: string }>;
  coverage: CountryDataCoverage | null;
}

const safeUrl = (u: string | null | undefined): string | null => {
  if (typeof u !== "string") return null;
  const t = u.trim();
  return /^https?:\/\//i.test(t) ? t : null;
};

/** Registry ISO set covered by an S1 axis code (only exact/contained_in). */
export function registryCountriesForAxis(axisCode: string): string[] {
  const out: string[] = [];
  for (const entry of COUNTRY_TAXONOMY) {
    const res = resolveCountryRegion(entry.iso2, [axisCode]);
    if (res.ok) out.push(entry.iso2);
  }
  return out.sort();
}

export interface ComputeCoverageInput {
  storedIsoCodes: readonly string[];
  regionCode: string;
  axisCodes: readonly string[];
  /** Sum of the stored country size rows (in USD B) when comparing to the source total. */
  rollupSizeB?: number | null;
  /** Source-published region total ($B) when known. */
  publishedRegionTotalB?: number | null;
  allowPartialRollup?: boolean;
}

/**
 * F-5/D-16 coverage: coverage_pct is registry_relative; rollup "complete"
 * requires set coverage AND reconciliation of the rollup to the source's
 * published region total within tau_country_total; partial rollout is opt-in
 * (allowPartialRollup); otherwise "none".
 */
export function computeCoverage(input: ComputeCoverageInput): CountryDataCoverage {
  const registry = registryCountriesForAxis(input.regionCode);
  const stored = new Set(input.storedIsoCodes);
  const covered = registry.filter((iso) => stored.has(iso));
  const missing = registry.filter((iso) => !stored.has(iso));
  const pct = registry.length > 0 ? Math.round((covered.length / registry.length) * 1000) / 10 : 0;
  let rollup: CountryDataCoverage["rollup"] = "none";
  const setComplete = registry.length > 0 && missing.length === 0;
  const reconciled =
    typeof input.rollupSizeB === "number" &&
    input.rollupSizeB > 0 &&
    typeof input.publishedRegionTotalB === "number" &&
    input.publishedRegionTotalB > 0
      ? Math.abs(input.rollupSizeB - input.publishedRegionTotalB) / input.publishedRegionTotalB <=
        TAU_COUNTRY_TOTAL + 1e-9
      : false;
  if (setComplete && reconciled) rollup = "complete";
  else if (input.allowPartialRollup === true && covered.length > 0) rollup = "partial";
  else rollup = "none";
  return {
    rollup,
    covered,
    missing,
    coverage_pct: pct,
    coverage_basis: "registry_relative",
    registry_version: GEO_BRIDGE_REGISTRY_VERSION,
  };
}

export interface ReadCountryMarketDataInput {
  industryId: string;
  sizingVersionId: string | null | undefined;
  isoCode?: string | null;
  metric?: string | null;
  year?: number | null;
  region?: string | null;
  allowPartialRollup?: boolean;
}

export function readCountryMarketData(db: Database, input: ReadCountryMarketDataInput): CountryDataResult {
  if (!input.sizingVersionId) {
    return {
      industry_id: input.industryId,
      sizing_version_id: null,
      market_geography: null,
      state: "none",
      rows: [],
      unresolved: [],
      mapping: [],
      coverage: null,
    };
  }
  const version = db
    .query(
      `SELECT v.id, v.payload, a.market_geography AS analysis_geography
       FROM market_sizing_version v
       JOIN market_sizing_analysis a ON a.id = v.analysis_id
       WHERE v.id = ?`,
    )
    .get(input.sizingVersionId) as { id: string; payload: string; analysis_geography: string | null } | null;
  let marketGeography: "domestic" | "global" | null = null;
  let axisCodes: string[] = [];
  if (version) {
    try {
      const parsed = JSON.parse(version.payload) as {
        matrix?: { marketGeography?: string | null; regions?: Array<{ code: string }> };
      };
      const mg = parsed.matrix?.marketGeography ?? version.analysis_geography;
      marketGeography = mg === "domestic" || mg === "global" ? mg : null;
      axisCodes = (parsed.matrix?.regions ?? []).map((r) => r.code).filter((c) => typeof c === "string");
    } catch {
      marketGeography =
        version.analysis_geography === "domestic" || version.analysis_geography === "global"
          ? version.analysis_geography
          : null;
    }
  }
  const base: CountryDataResult = {
    industry_id: input.industryId,
    sizing_version_id: input.sizingVersionId,
    market_geography: marketGeography,
    state: "none",
    rows: [],
    unresolved: [],
    mapping: [],
    coverage: null,
  };
  if (!version) return base;

  const where: string[] = ["o.matrix_version_id = ?", "o.industry_id = ?"];
  const params: Array<string | number> = [input.sizingVersionId, input.industryId];
  if (marketGeography) {
    where.push("o.market_geography = ?");
    params.push(marketGeography);
  }
  if (input.isoCode) {
    where.push("o.iso_code = ?");
    params.push(String(input.isoCode).trim().toUpperCase());
  }
  if (input.metric) {
    where.push("o.metric = ?");
    params.push(String(input.metric));
  }
  if (typeof input.year === "number" && Number.isFinite(input.year)) {
    where.push("o.year = ?");
    params.push(Math.round(input.year));
  }
  const rawRows = db
    .query(
      `SELECT o.iso_code, o.metric, o.value, o.unit_code, o.basis, o.year, o.value_status, o.derivation,
              o.source_label, o.source_url, o.captured_from, o.source_type, o.source_year,
              o.raw_country_label, o.label_map,
              u.currency AS unit_currency, u.scale AS unit_scale
       FROM fact_market_country_observation o
       LEFT JOIN md_unit u ON u.code = o.unit_code
       WHERE ${where.join(" AND ")}
       ORDER BY o.iso_code, o.metric, o.year`,
    )
    .all(...params) as Array<Record<string, unknown>>;

  if (rawRows.length === 0) {
    const unresolved = db
      .query(
        "SELECT raw_country_label, reason FROM market_country_label_unresolved WHERE matrix_version_id = ? AND industry_id = ? ORDER BY created_at DESC",
      )
      .all(input.sizingVersionId, input.industryId) as Array<{ raw_country_label: string; reason: string }>;
    return { ...base, unresolved };
  }

  const rows: CountryDataRow[] = rawRows.map((r) => ({
    iso_code: r.iso_code as string,
    metric: r.metric as CountryDataRow["metric"],
    value: r.value as number,
    unit: {
      code: r.unit_code as string,
      currency: (r.unit_currency as string | null) ?? null,
      scale: typeof r.unit_scale === "number" ? (r.unit_scale as number) : 1,
    },
    basis: r.basis as string,
    year: r.year as number,
    value_status: r.value_status as "stated" | "derived",
    derivation: (r.derivation as string | null) ?? null,
    provenance: {
      source_label: r.source_label as string,
      source_url: safeUrl(r.source_url as string | null),
      captured_from: r.captured_from as string,
      source_type: (r.source_type as string | null) ?? null,
      source_year: typeof r.source_year === "number" ? (r.source_year as number) : null,
    },
    raw_country_label: r.raw_country_label as string,
    label_map: r.label_map as string,
  }));

  const unresolved = db
    .query(
      "SELECT raw_country_label, reason FROM market_country_label_unresolved WHERE matrix_version_id = ? AND industry_id = ? ORDER BY created_at DESC",
    )
    .all(input.sizingVersionId, input.industryId) as Array<{ raw_country_label: string; reason: string }>;

  const isoSet = [...new Set(rows.map((r) => r.iso_code))].sort();
  const mapping: CountryDataResult["mapping"] = [];
  for (const iso of isoSet) {
    const res = resolveCountryRegion(iso, axisCodes);
    if (res.ok) {
      mapping.push({ iso_code: iso, s1_region_code: res.axisCode, target_scope_region: res.axisCode });
    }
  }

  let coverage: CountryDataCoverage | null = null;
  if (input.region) {
    const sizeRows = rows.filter((r) => r.metric === "size" && r.basis === "revenue");
    const rollupSizeB = sizeRows.reduce((a, r) => a + r.value, 0);
    // Resolve legacy region code to the axis code when possible; read the
    // published region total from matrix.baseline2026[region][*] for the
    // complete reconciliation condition (D-16/F-5).
    const regionAxis = resolveCountryRegionForRegion(String(input.region), axisCodes);
    let publishedRegionTotalB: number | null = null;
    if (version) {
      try {
        const parsed = JSON.parse(version.payload) as {
          matrix?: { baseline2026?: Record<string, Record<string, number>> };
        };
        const base = parsed.matrix?.baseline2026?.[regionAxis];
        if (base && typeof base === "object") {
          let sum = 0;
          let any = false;
          for (const v of Object.values(base)) {
            if (typeof v === "number" && Number.isFinite(v)) {
              sum += v;
              any = true;
            }
          }
          if (any) publishedRegionTotalB = sum;
        }
      } catch {
        publishedRegionTotalB = null;
      }
    }
    coverage = computeCoverage({
      storedIsoCodes: isoSet,
      regionCode: regionAxis,
      axisCodes,
      rollupSizeB,
      publishedRegionTotalB,
      allowPartialRollup: input.allowPartialRollup === true,
    });
  }

  return {
    industry_id: input.industryId,
    sizing_version_id: input.sizingVersionId,
    market_geography: marketGeography,
    state: "available",
    rows,
    unresolved,
    mapping,
    coverage,
  };
}

/** Cross-currency comparisons need a recorded rate (R-17); otherwise 422. */
export function currenciesComparable(currencies: readonly (string | null | undefined)[]): boolean {
  const set = new Set(currencies.filter((c): c is string => typeof c === "string" && c.trim() !== ""));
  return set.size <= 1;
}

// ── S2 consumption helpers (design §6.6 (b)/(c), D-P11) ─────────────────────

function resolveCountryRegionForRegion(region: string, axisCodes: readonly string[]): string {
  if (axisCodes.length === 0) return region;
  if (axisCodes.includes(region)) return region;
  const mapped = resolveLegacyScopeCode(region, axisCodes);
  return mapped.ok ? mapped.axisCode : region;
}

/** Distinct ISO codes that have stored country rows for the linked version
 *  (target-scope validation's countryInfo.backed). */
export function readBackedCountryIsoCodes(
  db: Database,
  input: { industryId: string; sizingVersionId: string | null | undefined },
): string[] {
  if (!input.sizingVersionId) return [];
  try {
    const rows = db
      .query(
        `SELECT DISTINCT iso_code FROM fact_market_country_observation
         WHERE industry_id = ? AND matrix_version_id = ? AND basis = 'revenue'
           AND metric IN ('size','share','cagr') ORDER BY iso_code`,
      )
      .all(input.industryId, input.sizingVersionId) as Array<{ iso_code: string }>;
    return rows.map((r) => r.iso_code);
  } catch {
    return [];
  }
}

export interface CountryValueView {
  value: number;
  unit: { code: string; currency: string | null; scale: number };
  year: number;
  basis: string;
  value_status: "stated" | "derived";
  derivation: string | null;
  provenance: {
    source_label: string;
    source_url: string | null;
    captured_from: string;
    source_type: string | null;
    source_year: number | null;
  };
}

export interface CountryOptionView {
  iso_code: string;
  label: string;
  label_ko: string;
  s1_region_code: string;
  has_size: boolean;
  has_cagr: boolean;
  has_share: boolean;
  size: CountryValueView | null;
  cagr: CountryValueView | null;
  share: CountryValueView | null;
}

/** Build S2 country options from stored rows: only countries with stored data
 *  AND an explicit mapping onto the linked version's axis. Never invents rows. */
export function buildCountryOptions(
  rows: readonly CountryDataRow[],
  axisCodes: readonly string[],
): CountryOptionView[] {
  const byIso = new Map<string, CountryDataRow[]>();
  for (const r of rows) {
    const list = byIso.get(r.iso_code) ?? [];
    list.push(r);
    byIso.set(r.iso_code, list);
  }
  const options: CountryOptionView[] = [];
  for (const [iso, list] of [...byIso.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const mapping = resolveCountryRegion(iso, axisCodes);
    if (!mapping.ok) continue;
    const pick = (metric: string): CountryDataRow | null => {
      const candidates = list.filter((r) => r.metric === metric);
      if (candidates.length === 0) return null;
      const revenue2026 = candidates.find((r) => r.basis === "revenue" && r.year === 2026);
      if (revenue2026) return revenue2026;
      const revenue = candidates.find((r) => r.basis === "revenue");
      if (revenue) return revenue;
      return [...candidates].sort((a, b) => b.year - a.year)[0] ?? null;
    };
    const size = pick("size");
    const cagr = pick("cagr");
    const share = pick("share");
    if (!size && !cagr && !share) continue;
    const tax = getCountryTaxonomyEntry(iso);
    const toValue = (r: CountryDataRow): CountryValueView => ({
      value: r.value,
      unit: r.unit,
      year: r.year,
      basis: r.basis,
      value_status: r.value_status,
      derivation: r.derivation,
      provenance: r.provenance,
    });
    options.push({
      iso_code: iso,
      label: tax?.nameEn ?? iso,
      label_ko: tax?.nameKo ?? iso,
      s1_region_code: mapping.axisCode,
      has_size: size !== null,
      has_cagr: cagr !== null,
      has_share: share !== null,
      size: size ? toValue(size) : null,
      cagr: cagr ? toValue(cagr) : null,
      share: share ? toValue(share) : null,
    });
  }
  return options;
}

/** Country options for a linked S1 version (used by target-scope GET and the
 *  S2 draft/GET routes). Degrades to [] when there is no stored country data. */
export function readCountryOptionsForVersion(
  db: Database,
  input: {
    industryId: string;
    sizingVersionId: string | null | undefined;
    marketGeography?: "domestic" | "global" | null;
  },
): { options: CountryOptionView[]; data: CountryDataResult } {
  const data = readCountryMarketData(db, {
    industryId: input.industryId,
    sizingVersionId: input.sizingVersionId,
  });
  if (data.state === "none" || !input.sizingVersionId) return { options: [], data };
  let axisCodes: string[] = [];
  try {
    const v = db.query("SELECT payload FROM market_sizing_version WHERE id = ?").get(input.sizingVersionId) as
      | { payload: string | null }
      | undefined;
    axisCodes = readSizingRegions(v?.payload ?? null).map((r) => r.code);
  } catch {
    axisCodes = [];
  }
  return { options: buildCountryOptions(data.rows, axisCodes), data };
}
