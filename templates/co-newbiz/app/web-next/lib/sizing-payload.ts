// Shared tolerant readers for a market_sizing_version payload (ADR-0180
// slice 1). The sizing pipeline writes {methodology, matrix: {anchor, regions,
// segments, scope?…}, stepSummaries} (lib/market-sizing-pipeline.ts), while
// the ADR-0179 readers were built against the top-level {anchor, regions,
// scope} shape — so on every real payload the anchor/scope/regions reads came
// back null and the whole entry-market flow was inert (verified 2026-10-17:
// 12/12 live rows carry the nested shape, 0 carry a top-level anchor). These
// readers accept BOTH shapes — top-level first (the shape the tests and any
// future top-level writer use), then the nested matrix shape — and every
// ADR-0179 reader delegates here. Payloads are never rewritten; stored rows
// stay byte-identical.
//
// Every function is tolerant by contract: unparsable JSON or a missing/
// malformed field yields null ([]) rather than a throw, mirroring the
// defensive reads this module replaces.

import { SEGMENTS } from "./market-sizing.ts";

export interface SizingRegion {
  code: string;
  label: string;
  weight: number;
  mix?: Record<string, number>;
}

export interface SizingDeclaredScope {
  regions: string[];
  segments: string[];
  unit_basis: string | null;
}

function parsePayload(payload: string | null | undefined): Record<string, unknown> | null {
  if (payload == null || payload === "") return null;
  try {
    const data = JSON.parse(payload) as unknown;
    if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
    return data as Record<string, unknown>;
  } catch {
    return null;
  }
}

function matrixOf(payload: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!payload) return null;
  const matrix = payload.matrix;
  if (typeof matrix !== "object" || matrix === null || Array.isArray(matrix)) return null;
  return matrix as Record<string, unknown>;
}

/** The year-1 anchor total: `anchor.total` at the top level, then
 *  `matrix.anchor.total` (the pipeline's shape). A positive finite number
 *  only; null otherwise. */
export function readSizingAnchorTotal(payload: string | null | undefined): number | null {
  const root = parsePayload(payload);
  if (!root) return null;
  for (const holder of [root, matrixOf(root)]) {
    const anchor = holder?.anchor;
    if (typeof anchor !== "object" || anchor === null) continue;
    const total = (anchor as Record<string, unknown>).total;
    if (typeof total === "number" && Number.isFinite(total) && total > 0) return total;
  }
  return null;
}

/** The declared scope (ADR-0179 §5.1 version-payload `scope` object):
 *  top-level, then `matrix.scope` (where a future scoped sizing is expected to
 *  carry it). Preserves the strict shape rules of extractSizingVersionScope —
 *  a scope without non-empty string regions is not a scope. */
export function readSizingDeclaredScope(payload: string | null | undefined): SizingDeclaredScope | null {
  const root = parsePayload(payload);
  if (!root) return null;
  for (const holder of [root, matrixOf(root)]) {
    const scope = holder?.scope;
    if (typeof scope !== "object" || scope === null) continue;
    const s = scope as Record<string, unknown>;
    if (
      !Array.isArray(s.regions) ||
      s.regions.length === 0 ||
      !s.regions.every((r) => typeof r === "string" && r.length > 0)
    ) {
      continue;
    }
    const segments = Array.isArray(s.segments) ? s.segments.filter((x): x is string => typeof x === "string") : [];
    return {
      regions: s.regions as string[],
      segments,
      unit_basis: typeof s.unit_basis === "string" ? s.unit_basis : null,
    };
  }
  return null;
}

/** The matrix region weights (`regions[]` with code/label/weight and the
 *  optional segment `mix`): top-level, then `matrix.regions`. Malformed rows
 *  are dropped, never a throw. */
export function readSizingRegions(payload: string | null | undefined): SizingRegion[] {
  const root = parsePayload(payload);
  if (!root) return [];
  for (const holder of [root, matrixOf(root)]) {
    const regions = holder?.regions;
    if (!Array.isArray(regions)) continue;
    const out: SizingRegion[] = [];
    for (const r of regions) {
      if (typeof r !== "object" || r === null) continue;
      const row = r as Record<string, unknown>;
      if (typeof row.code !== "string" || typeof row.label !== "string" || typeof row.weight !== "number") continue;
      const region: SizingRegion = { code: row.code, label: row.label, weight: row.weight };
      if (typeof row.mix === "object" && row.mix !== null && !Array.isArray(row.mix)) {
        const mix: Record<string, number> = {};
        for (const [k, v] of Object.entries(row.mix as Record<string, unknown>)) {
          if (typeof v === "number") mix[k] = v;
        }
        region.mix = mix;
      }
      out.push(region);
    }
    if (out.length > 0) return out;
  }
  return [];
}

/** The matrix's segment labels (`segments[]` with code/label when present). */
export function readSizingSegments(payload: string | null | undefined): Array<{ code: string; label: string }> {
  const root = parsePayload(payload);
  if (!root) return [];
  for (const holder of [root, matrixOf(root)]) {
    const segments = holder?.segments;
    if (!Array.isArray(segments)) continue;
    const out: Array<{ code: string; label: string }> = [];
    for (const s of segments) {
      if (typeof s !== "object" || s === null) continue;
      const row = s as Record<string, unknown>;
      if (typeof row.code === "string" && typeof row.label === "string") out.push({ code: row.code, label: row.label });
    }
    if (out.length > 0) return out;
  }
  return [];
}

/** Where a pinned version's segment axis came from. "unknown" means the axis
 *  cannot be resolved (no payload, no matrix, or a declared-but-empty axis) —
 *  a caller MUST NOT reject anything against an unknown axis, because it would
 *  be rejecting against an axis nobody can state. */
export type SizingSegmentAxisSource = "matrix" | "legacy-constant" | "unknown";

export interface SizingSegmentAxis {
  codes: string[];
  source: SizingSegmentAxisSource;
}

/** The pinned version's SEGMENT AXIS — the code set a stored segment reference
 *  must belong to (design 2026-12-12-s1-consistency §6.4, §9.2 item 1).
 *
 *  Distinction from `readSizingSegments`: that one is the UI pick list and
 *  requires a label on every row; THIS one answers "which codes does this
 *  version define?" — a row with a code but no label still defines the code, so
 *  the axis keeps it. A payload with no `segments` field at all is a LEGACY
 *  heavy-industry matrix, whose axis is the constant SEGMENTS
 *  (`segmentsOf`/`checkSegmentAxis`'s `?? SEGMENTS`), so the axis resolves to
 *  those codes rather than to nothing.
 *
 *  Read-only: S1 is frozen and no payload is ever rewritten. */
export function readSizingSegmentAxis(payload: string | null | undefined): SizingSegmentAxis {
  const root = parsePayload(payload);
  if (!root) return { codes: [], source: "unknown" };
  const holders = [root, matrixOf(root)];
  for (const holder of holders) {
    if (!holder || !Array.isArray(holder.segments)) continue;
    const codes = new Set<string>();
    for (const s of holder.segments as unknown[]) {
      if (typeof s !== "object" || s === null) continue;
      const code = (s as Record<string, unknown>).code;
      if (typeof code === "string" && code.trim() !== "") codes.add(code.trim());
    }
    // A declared `segments` array wins: empty/garbage here means the version
    // declares an axis we cannot read — never fall through to the legacy
    // constant for it (that would invent an axis this payload does not have).
    return { codes: [...codes], source: codes.size > 0 ? "matrix" : "unknown" };
  }
  const looksLikeMatrix = (holder: Record<string, unknown> | null): boolean =>
    holder != null &&
    (Array.isArray(holder.regions) ||
      (typeof holder.baseline2026 === "object" && holder.baseline2026 !== null && !Array.isArray(holder.baseline2026)));
  if (looksLikeMatrix(root) || looksLikeMatrix(matrixOf(root))) {
    return { codes: SEGMENTS.map((s) => s.code), source: "legacy-constant" };
  }
  return { codes: [], source: "unknown" };
}

export interface SizingRegionTrend {
  region: string;
  segments: Array<{ code: string; baseline: number | null; cagr: number | null }>;
}

/** Per-region segment baseline (baseline2026) and CAGR (cagrBase, FRACTION —
 *  the pipeline stores ratios, lib/market-sizing.ts) for the given region
 *  codes — the raw material of the 진입시장 동향 card and the AI growth
 *  proposal (ADR-0181 slice 2). Case-insensitive region match (matrix region
 *  key casing varies across sizings); missing regions are simply absent.
 *  S1 is FROZEN — this only READS the payload. */
export function readSizingRegionTrends(
  payload: string | null | undefined,
  regions: readonly string[],
): SizingRegionTrend[] {
  const root = parsePayload(payload);
  if (!root) return [];
  const matrix = matrixOf(root);
  if (!matrix) return [];
  // baseline2026/cagrBase are TWO-level maps (region → segment → value);
  // keys are lower-cased for case-insensitive region/segment matching.
  const pickTwoLevel = (v: unknown): Record<string, Record<string, number>> | null => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
    const out: Record<string, Record<string, number>> = {};
    for (const [region, segVal] of Object.entries(v as Record<string, unknown>)) {
      if (typeof segVal !== "object" || segVal === null || Array.isArray(segVal)) continue;
      const segs: Record<string, number> = {};
      for (const [seg, n] of Object.entries(segVal as Record<string, unknown>)) {
        if (typeof n === "number") segs[seg.toLowerCase()] = n;
      }
      if (Object.keys(segs).length > 0) out[region.toLowerCase()] = segs;
    }
    return Object.keys(out).length > 0 ? out : null;
  };
  const baseline = pickTwoLevel(matrix.baseline2026);
  const cagr = pickTwoLevel(matrix.cagrBase);
  if (!baseline && !cagr) return [];
  const lower = regions.map((r) => r.toLowerCase());
  const out: SizingRegionTrend[] = [];
  for (const region of lower) {
    // baseline2026/cagrBase are TWO-level maps (region → segment → value);
    // the region lookup yields the segment record, not a number.
    const segBaseline: Record<string, number> | null = baseline?.[region] ?? null;
    const segCagr: Record<string, number> | null = cagr?.[region] ?? null;
    if (!segBaseline && !segCagr) continue;
    const codes = new Set([...(segBaseline ? Object.keys(segBaseline) : []), ...(segCagr ? Object.keys(segCagr) : [])]);
    out.push({
      region,
      segments: [...codes].map((code) => ({
        code,
        baseline: segBaseline?.[code] ?? null,
        cagr: segCagr?.[code] ?? null,
      })),
    });
  }
  return out;
}

export interface SizingEffectiveScope {
  regions: string[];
  segments: string[];
  unit_basis: string | null;
  /** "declared" = explicit scope in the payload; "convention" = the pipeline's
   *  own $B convention applied when a systematic-market-sizing payload carries
   *  no declaration. */
  source: "declared" | "convention";
}

/** The EFFECTIVE declared scope of a sizing version: the explicit payload
 *  scope first; a systematic-market-sizing payload WITHOUT a declaration
 *  falls back to its own matrix coverage (regions with weight > 0, segments)
 *  and the pipeline's USD-billion convention (ADR-0181 amendment — S8's
 *  범위 미확인 fix and the unit resolution need no person retro-declaration).
 *  S1 is FROZEN — read-only. */
export function readSizingEffectiveScope(payload: string | null | undefined): SizingEffectiveScope | null {
  const explicit = readSizingDeclaredScope(payload);
  if (explicit)
    return {
      regions: explicit.regions,
      segments: explicit.segments,
      unit_basis: explicit.unit_basis,
      source: "declared",
    };
  const root = parsePayload(payload);
  if (!root) return null;
  const methodology = typeof root.methodology === "string" ? root.methodology : "";
  if (!methodology.includes("systematic-market-sizing")) return null;
  const regions = readSizingRegions(payload);
  if (regions.length === 0) return null;
  return {
    regions: regions.map((r) => r.code),
    segments: readSizingSegments(payload).map((s) => s.code),
    unit_basis: "usd_b_year",
    source: "convention",
  };
}

// ── S1 pinning / market-geography metadata readers (design 2026-12-14) ──────
// These read the optional fields added by the S1 pipeline without requiring a
// schema change on market-sizing.ts; every reader is tolerant (missing field
// yields null/empty, never a throw).

export type SizingMarketGeography = "domestic" | "global";

export interface SizingSourcePinningSummary {
  state?: string;
  primarySource?: {
    label?: string;
    url?: string | null;
    size?: number;
    year?: number;
    cagr?: number;
    toAnchor2026?: { anchorTotal?: number; method?: string; backCast?: boolean };
  };
  regionAxis?: {
    source?: string;
    sourceLabel?: string | null;
    taxonomy?: string;
    taxonomyVersion?: string;
    labelMap?: Record<string, string>;
  };
  segmentAxis?: { source?: string; taxonomy?: string; taxonomyVersion?: string };
  segmentSource?: { label?: string; fallback?: boolean; taxonomyVersion?: string };
  degradation?: { code?: string; label?: string };
  coherence?: {
    status?: "pass" | "fail" | "not_applicable";
    basis?: string;
    reason?: string;
    gComp?: number;
    cP?: number;
    gImplied?: number;
    compositionYear?: number;
    gapPpPerYear?: number;
    tolerancePp?: number;
    levelBand?: { upperPct?: number; lowerPct?: number };
  };
  waiver?: {
    actor?: string;
    reason?: string;
    at?: string;
    decId?: string;
    scope?: string;
    expiresAt?: string;
  };
  waived?: boolean;
  countryCapture?: {
    status?: string;
    capturedRows?: number;
    mappedLabels?: number;
    unresolvedLabels?: number;
    reconciliation?: string;
  };
}

export interface SizingSectionScopes {
  competitive?: "domestic" | "global";
  demandPipeline?: "domestic" | "global";
  regulatoryComparison?: "domestic" | "global";
}

export interface SizingConsistencyWarningView {
  code: string;
  detail: string;
  section?: string;
  row?: string;
}

function rootObject(input: unknown): Record<string, unknown> | null {
  let data: unknown = input;
  if (typeof input === "string") {
    if (input === "") return null;
    try {
      data = JSON.parse(input) as unknown;
    } catch {
      return null;
    }
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  return data as Record<string, unknown>;
}

function metadataHolders(input: unknown): Array<Record<string, unknown>> {
  const root = rootObject(input);
  if (!root) return [];
  const out: Array<Record<string, unknown>> = [root];
  const matrix = root.matrix;
  if (typeof matrix === "object" && matrix !== null && !Array.isArray(matrix)) {
    out.push(matrix as Record<string, unknown>);
  }
  return out;
}

/** The version's market geography (`marketGeography`, top-level or matrix). */
export function readSizingMarketGeography(
  input: string | Record<string, unknown> | null | undefined,
): SizingMarketGeography | null {
  for (const holder of metadataHolders(input)) {
    const g = holder.marketGeography ?? holder.market_geography;
    if (g === "domestic" || g === "global") return g;
  }
  return null;
}

/** The version's domestic growth-simplification mode (D-19/D-26). */
export function readSizingDomesticGrowthMode(
  input: string | Record<string, unknown> | null | undefined,
): "segmented" | "national_uniform" | "none" | null {
  for (const holder of metadataHolders(input)) {
    const m = holder.domesticGrowthMode ?? holder.domestic_growth_mode;
    if (m === "segmented" || m === "national_uniform" || m === "none") return m;
  }
  return null;
}

/** The source pinning summary (M4) — tolerant shape reader. */
export function readSizingSourcePinning(
  input: string | Record<string, unknown> | null | undefined,
): SizingSourcePinningSummary | null {
  for (const holder of metadataHolders(input)) {
    const sp = holder.sourcePinning ?? holder.source_pinning;
    if (typeof sp === "object" && sp !== null && !Array.isArray(sp)) return sp as SizingSourcePinningSummary;
  }
  return null;
}

/** The section-scope summary (`sectionScopes`, optional). */
export function readSizingSectionScopes(
  input: string | Record<string, unknown> | null | undefined,
): SizingSectionScopes | null {
  for (const holder of metadataHolders(input)) {
    const s = holder.sectionScopes ?? holder.section_scopes;
    if (typeof s === "object" && s !== null && !Array.isArray(s)) return s as SizingSectionScopes;
  }
  return null;
}

/** Consistency warnings added by the S1 consistency gates (optional). */
export function readSizingConsistencyWarnings(
  input: string | Record<string, unknown> | null | undefined,
): SizingConsistencyWarningView[] {
  for (const holder of metadataHolders(input)) {
    const consistency = holder.consistency;
    if (typeof consistency !== "object" || consistency === null || Array.isArray(consistency)) continue;
    const warnings = (consistency as Record<string, unknown>).warnings;
    if (!Array.isArray(warnings)) continue;
    const out: SizingConsistencyWarningView[] = [];
    for (const w of warnings) {
      if (typeof w !== "object" || w === null || Array.isArray(w)) continue;
      const row = w as Record<string, unknown>;
      if (typeof row.code !== "string") continue;
      out.push({
        code: row.code,
        detail: typeof row.detail === "string" ? row.detail : "",
        ...(typeof row.section === "string" ? { section: row.section } : {}),
        ...(typeof row.row === "string" ? { row: row.row } : {}),
      });
    }
    if (out.length > 0) return out;
  }
  return [];
}

/** Exact-key growth lookup from matrix.cagrBase[region][segment] (no case
 *  normalization) — callers resolve the region code through an explicit alias
 *  record first. Returns null when absent. */
export function readSizingGrowthCell(
  input: string | Record<string, unknown> | null | undefined,
  regionCode: string,
  segmentCode: string,
): { cagr: number | null; baseline: number | null } | null {
  for (const holder of metadataHolders(input)) {
    const cagrBase = holder.cagrBase;
    const baseline = holder.baseline2026;
    const regionCagr =
      typeof cagrBase === "object" && cagrBase !== null && !Array.isArray(cagrBase)
        ? (cagrBase as Record<string, unknown>)[regionCode]
        : undefined;
    const regionBase =
      typeof baseline === "object" && baseline !== null && !Array.isArray(baseline)
        ? (baseline as Record<string, unknown>)[regionCode]
        : undefined;
    if (regionCagr === undefined && regionBase === undefined) continue;
    const cagrVal =
      typeof regionCagr === "object" && regionCagr !== null && !Array.isArray(regionCagr)
        ? (regionCagr as Record<string, unknown>)[segmentCode]
        : undefined;
    const baseVal =
      typeof regionBase === "object" && regionBase !== null && !Array.isArray(regionBase)
        ? (regionBase as Record<string, unknown>)[segmentCode]
        : undefined;
    return {
      cagr: typeof cagrVal === "number" && Number.isFinite(cagrVal) ? cagrVal : null,
      baseline: typeof baseVal === "number" && Number.isFinite(baseVal) ? baseVal : null,
    };
  }
  return null;
}

/** Sum of matrix.baseline2026[regionCode][*] (the published region total for
 *  2026) or null when the region/keys are absent. Used by country coverage
 *  reconciliation (complete = coverage AND sum within tau_country_total). */
export function readSizingRegionBaseline2026Total(
  input: string | Record<string, unknown> | null | undefined,
  regionCode: string,
): number | null {
  for (const holder of metadataHolders(input)) {
    const baseline = holder.baseline2026;
    if (typeof baseline !== "object" || baseline === null || Array.isArray(baseline)) continue;
    const region = (baseline as Record<string, unknown>)[regionCode];
    if (typeof region !== "object" || region === null || Array.isArray(region)) continue;
    let sum = 0;
    let any = false;
    for (const v of Object.values(region as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v)) {
        sum += v;
        any = true;
      }
    }
    if (any) return sum;
  }
  return null;
}
