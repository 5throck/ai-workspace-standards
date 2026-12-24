import { z } from "zod";

import type { SizingMatrix } from "./market-sizing.ts";

const key = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,63}$/)
  .refine((value) => value !== "constructor" && value !== "prototype");
const label = z.string().trim().min(1).max(300);
const note = z.string().trim().min(1).max(2000);
const usd = z.number().finite().positive().max(1e9);
const cagr = z.number().finite().gt(-1).lte(3);
const year = z.number().int().min(1900).max(2100);

const sourceSchema = z
  .strictObject({
    key,
    label,
    url: z
      .string()
      .trim()
      .max(2048)
      .url()
      .regex(/^https?:\/\//i),
    disposition: z.enum(["adopted", "comparison", "excluded"]),
    scope: note,
    reason: note,
    estimate_usd_b: usd.optional(),
    estimate_year: year.optional(),
    supporting_source_id: z.string().trim().min(1).max(120).optional(),
  })
  .refine((s) => (s.estimate_usd_b === undefined) === (s.estimate_year === undefined), {
    message: "A stated estimate and its year must be entered together.",
  });

const term = z.strictObject({ source_key: key, year, usd_b: usd, operation: z.enum(["add", "subtract"]) });

const mixPrior = z.strictObject({
  segment_code: key,
  share_pct: z.number().finite().positive().lt(100),
  source_key: key,
  year: z.literal(2026),
  basis: z.enum(["reported", "derived"]).optional(),
  rationale: note,
});

const forecastMixPrior = z.strictObject({
  segment_code: key,
  share_pct: z.number().finite().positive().lt(100),
  source_key: key,
  year: year.gt(2026),
  basis: z.enum(["reported", "derived"]).optional(),
  rationale: note,
});

const geographicObservation = z
  .strictObject({
    id: key,
    source_key: key,
    geography: label,
    market_scope: note,
    basis: z.enum(["reported", "calculated"]),
    currency: z.literal("USD").optional(),
    market_definition: label.optional(),
    segment_code: key.optional(),
    base_year: year,
    base_usd_b: usd,
    reported_base_share_pct: z.number().finite().min(0).max(100).optional(),
    forecast_year: year.optional(),
    forecast_usd_b: usd.optional(),
    reported_cagr: cagr.optional(),
    cagr_period_start: year.optional(),
    cagr_period_end: year.optional(),
    conflict_group: key.optional(),
    model_region_code: key.optional(),
    note: note.optional(),
  })
  .superRefine((value, ctx) => {
    if (
      (value.forecast_year === undefined) !== (value.forecast_usd_b === undefined) ||
      (value.forecast_year !== undefined && value.forecast_year <= value.base_year)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["forecast_year"],
        message: "Forecast amount requires a year after the base year.",
      });
    }
    if (
      (value.cagr_period_start === undefined) !== (value.cagr_period_end === undefined) ||
      (value.cagr_period_start !== undefined &&
        (value.reported_cagr === undefined ||
          value.cagr_period_end === undefined ||
          value.cagr_period_end <= value.cagr_period_start))
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["cagr_period_end"],
        message: "A stated CAGR period requires both years in ascending order and the stated rate.",
      });
    }
    if (value.basis === "calculated" && !value.note) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "A calculated observation needs its calculation." });
    }
    if (value.segment_code !== undefined && value.model_region_code === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["segment_code"],
        message: "A segment-level observation must also identify its model_region_code.",
      });
    }
  });

export const sourcedRegionalModelSchema = z.strictObject({
  // 0 = first-version publication from a pending default-evidence review whose
  // base matrix was captured by the pipeline (ADR-0235); the stored review row
  // is the server-side source of that base matrix.
  base_version_no: z.number().int().nonnegative(),
  publisher_evidence_run_id: z
    .string()
    .regex(/^[0-9A-HJKMNP-TV-Z]{26}$/)
    .optional(),
  anchor_source_key: key,
  global_cagr: cagr,
  /** Optional explicit world forecast SSOT at normalization_year; validated against global_cagr. */
  world_forecast_usd_b: usd.optional(),
  normalization_year: year.gt(2026).optional(),
  segment_forecast_basis: z
    .strictObject({
      kind: z.literal("sourced_proxy"),
      source_keys: z.array(key).min(1).max(30),
      rationale: note,
    })
    .optional(),
  sources: z.array(sourceSchema).min(1).max(100),
  geographic_observations: z.array(geographicObservation).min(1).max(250).optional(),
  segments: z
    .array(
      z.strictObject({
        code: key,
        label,
        share_pct: z.number().finite().positive().max(100),
        forecast_cagr: cagr,
      }),
    )
    .min(2)
    .max(30),
  regions: z
    .array(
      z.strictObject({
        code: key,
        label,
        allocation: z.enum(["fixed", "relative"]),
        residual: z.boolean().optional(),
        scope_countries: z
          .array(
            z
              .string()
              .trim()
              .regex(/^[A-Z]{2}$/),
          )
          .min(1)
          .max(250)
          .optional(),
        base_terms: z.array(term).min(1).max(30).optional(),
        forecast_terms: z.array(term).min(1).max(30).optional(),
        forecast_year: year.gt(2026).optional(),
        mix_priors: z.array(mixPrior).min(1).max(30).optional(),
        forecast_mix_priors: z.array(forecastMixPrior).min(1).max(30).optional(),
        rationale: note,
      }),
    )
    .min(2)
    .max(30),
});

export type SourcedRegionalModel = z.infer<typeof sourcedRegionalModelSchema>;
export type MarketSourceDecision = z.infer<typeof sourceSchema>;
export type GeographicObservation = NonNullable<SourcedRegionalModel["geographic_observations"]>[number];

export type ValueProvenanceKind =
  | "direct_observation"
  | "converted_observation"
  | "calculated_evidence"
  | "source_terms"
  | "residual_estimate"
  | "proxy"
  | "ras_estimate"
  | "model_estimate";

export interface ValueProvenance {
  kind: ValueProvenanceKind;
  observation_ids?: string[];
  source_keys?: string[];
  note?: string;
}

export interface ReconciliationAdjustment {
  kind: "proxy_segment_normalization" | "tolerance_adjustment" | "residual_allocation";
  detail: string;
  before?: number;
  after?: number;
  adjusted: boolean;
  reason: string;
}

export interface SourcedRegionalReconciliation {
  normalization_year: number;
  periods: number;
  tolerance: { relative: number; absolute_usd_b: number };
  world: {
    base_usd_b: number;
    forecast_usd_b: number;
    cagr: number;
    source_key: string;
    base_provenance: ValueProvenance;
    forecast_provenance: ValueProvenance;
  };
  regions: {
    base_sum_usd_b: number;
    forecast_sum_usd_b: number;
    base_delta_usd_b: number;
    forecast_delta_usd_b: number;
    matched: boolean;
    entries: Array<{
      code: string;
      label: string;
      base_usd_b: number;
      forecast_usd_b: number;
      growth_cagr: number;
      base_provenance: ValueProvenance;
      forecast_provenance: ValueProvenance;
      growth_provenance: ValueProvenance;
    }>;
  };
  segments: {
    base_sum_usd_b: number;
    forecast_sum_usd_b: number;
    base_delta_usd_b: number;
    forecast_delta_usd_b: number;
    matched: boolean;
    entries: Array<{
      code: string;
      label: string;
      share_pct: number;
      base_usd_b: number;
      forecast_usd_b: number;
      forecast_cagr: number;
      base_provenance: ValueProvenance;
      forecast_provenance: ValueProvenance;
      growth_provenance: ValueProvenance;
    }>;
  };
  cells: Array<{
    region_code: string;
    segment_code: string;
    base_usd_b: number;
    forecast_usd_b: number;
    cagr: number;
    fixed: boolean;
    provenance: ValueProvenance;
  }>;
  adjustments: ReconciliationAdjustment[];
}

const MATCH_RELATIVE_TOLERANCE = 1e-3;
const OBSERVATION_RATE_TOLERANCE = 0.005;
const RAS_TOLERANCE = 1e-11;
const RAS_MAX_ITERATIONS = 2000;

function signedAmount(terms: NonNullable<SourcedRegionalModel["regions"][number]["base_terms"]>): number {
  return terms.reduce((sum, t) => sum + (t.operation === "add" ? t.usd_b : -t.usd_b), 0);
}

function ratioPower(forecast: number, base: number, years: number, periods: number) {
  return (forecast / base) ** (periods / years);
}

function distinct(values: string[]) {
  return new Set(values).size === values.length;
}

function normalizeText(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s+(?:\u{cd94}\u{c815}|\u{cd94}\uc815\uce58|estimate|estimated)$/u, "");
}

function matchTolerance(expected: number) {
  return Math.max(1e-4, Math.abs(expected) * MATCH_RELATIVE_TOLERANCE);
}

function withinMatchTolerance(actual: number, expected: number) {
  return Math.abs(actual - expected) <= matchTolerance(expected);
}

function mergeProvenance(...items: ValueProvenance[]): ValueProvenance {
  const kinds = items.map((item) => item.kind);
  const kind: ValueProvenanceKind = kinds.includes("converted_observation")
    ? "converted_observation"
    : kinds.includes("calculated_evidence")
      ? "calculated_evidence"
      : kinds.includes("direct_observation")
        ? "direct_observation"
        : kinds[0];
  const observation_ids = [...new Set(items.flatMap((item) => item.observation_ids ?? []))];
  const source_keys = [...new Set(items.flatMap((item) => item.source_keys ?? []))];
  const notes = [...new Set(items.flatMap((item) => (item.note ? [item.note] : [])))];
  return {
    kind,
    ...(observation_ids.length > 0 ? { observation_ids } : {}),
    ...(source_keys.length > 0 ? { source_keys } : {}),
    ...(notes.length > 0 ? { note: notes.join("; ") } : {}),
  };
}

function balanceMatrix(
  cells: number[][],
  rowTargets: number[],
  colTargets: number[],
  fixed: boolean[][],
): true | string {
  if (rowTargets.length === 0 || colTargets.length === 0) return "RAS balancing received an empty matrix.";
  if (cells.length !== rowTargets.length || cells.some((row) => row.length !== colTargets.length))
    return "RAS matrix dimensions do not match its margins.";
  const activeRows = rowTargets.map((target, row) => target > 0 || fixed[row].some((isFixed) => !isFixed));
  const activeCols = colTargets.map((target, col) => target > 0 || fixed.some((row) => !row[col]));
  const rowTotal = rowTargets.reduce((sum, value) => sum + value, 0);
  const colTotal = colTargets.reduce((sum, value) => sum + value, 0);
  if (!(rowTotal > 0) || !(colTotal > 0)) return "Structural zero margin: RAS requires positive row and column totals.";
  if (Math.abs(rowTotal - colTotal) > Math.max(1e-9, Math.abs(rowTotal) * 1e-9))
    return `RAS margins do not balance (rows ${rowTotal}, columns ${colTotal}).`;
  for (let row = 0; row < rowTargets.length; row++) {
    if (rowTargets[row] < 0) return "Structural zero or negative residual row margin.";
    for (let column = 0; column < colTargets.length; column++) {
      if (colTargets[column] < 0) return "Structural zero or negative residual column margin.";
      if (fixed[row][column]) continue;
      const value = cells[row][column];
      if (!Number.isFinite(value) || value <= 0)
        return "Structural zero cell: RAS requires positive starting values for every estimated cell.";
    }
  }
  for (let iteration = 0; iteration < RAS_MAX_ITERATIONS; iteration++) {
    for (let column = 0; column < colTargets.length; column++) {
      if (!activeCols[column] || colTargets[column] === 0) continue;
      let sum = 0;
      for (let row = 0; row < rowTargets.length; row++) if (!fixed[row][column]) sum += cells[row][column];
      if (!(sum > 0) || !Number.isFinite(sum)) return "RAS balancing failed on a zero column.";
      const scale = colTargets[column] / sum;
      for (let row = 0; row < rowTargets.length; row++) if (!fixed[row][column]) cells[row][column] *= scale;
    }
    for (let row = 0; row < rowTargets.length; row++) {
      if (!activeRows[row] || rowTargets[row] === 0) continue;
      let sum = 0;
      for (let column = 0; column < colTargets.length; column++) if (!fixed[row][column]) sum += cells[row][column];
      if (!(sum > 0) || !Number.isFinite(sum)) return "RAS balancing failed on a zero row.";
      const scale = rowTargets[row] / sum;
      for (let column = 0; column < colTargets.length; column++) if (!fixed[row][column]) cells[row][column] *= scale;
    }
    const rowsMatch = rowTargets.every((target, row) => {
      if (!activeRows[row] || target === 0) return true;
      let sum = 0;
      for (let column = 0; column < colTargets.length; column++) if (!fixed[row][column]) sum += cells[row][column];
      return Math.abs(sum / target - 1) < RAS_TOLERANCE;
    });
    if (!rowsMatch) continue;
    const columnsMatch = colTargets.every((target, column) => {
      if (!activeCols[column] || target === 0) return true;
      let sum = 0;
      for (let row = 0; row < rowTargets.length; row++) if (!fixed[row][column]) sum += cells[row][column];
      return Math.abs(sum / target - 1) < RAS_TOLERANCE;
    });
    if (columnsMatch) {
      for (let row = 0; row < rowTargets.length; row++) {
        for (let column = 0; column < colTargets.length; column++) {
          if (fixed[row][column]) continue;
          if (!Number.isFinite(cells[row][column]) || cells[row][column] <= 0)
            return "RAS balancing produced a non-positive cell.";
        }
      }
      return true;
    }
  }
  return "RAS balancing did not converge.";
}

interface ResolvedObservation {
  id: string;
  sourceKey: string;
  base2026: number;
  forecastNormalized: number;
  annualCagr: number;
  baseProvenance: ValueProvenance;
  forecastProvenance: ValueProvenance;
  growthProvenance: ValueProvenance;
}

function resolveObservation(
  observation: GeographicObservation,
  normalizationYear: number,
  periods: number,
): { value: ResolvedObservation } | { error: string } {
  const pairYears =
    observation.forecast_year !== undefined && observation.forecast_usd_b !== undefined
      ? observation.forecast_year - observation.base_year
      : undefined;
  const pairCagr =
    pairYears !== undefined && observation.forecast_usd_b !== undefined
      ? (observation.forecast_usd_b / observation.base_usd_b) ** (1 / pairYears) - 1
      : undefined;
  if (
    pairCagr !== undefined &&
    observation.reported_cagr !== undefined &&
    Math.abs(pairCagr - observation.reported_cagr) > OBSERVATION_RATE_TOLERANCE
  ) {
    return {
      error: `Observation ${observation.id} reported CAGR (${(observation.reported_cagr * 100).toFixed(2)}%) disagrees with its endpoint pair (${(pairCagr * 100).toFixed(2)}%).`,
    };
  }
  const annualCagr = pairCagr ?? observation.reported_cagr;
  if (annualCagr === undefined) {
    return {
      error: `Observation ${observation.id} cannot be used as a regional margin without a forecast endpoint pair or reported CAGR.`,
    };
  }
  const baseConverted = observation.base_year !== 2026;
  const base2026 = baseConverted
    ? observation.base_usd_b * (1 + annualCagr) ** (2026 - observation.base_year)
    : observation.base_usd_b;
  if (!Number.isFinite(base2026) || base2026 <= 0) {
    return { error: `Observation ${observation.id} could not be converted to a positive 2026 base value.` };
  }
  const forecastConverted = observation.forecast_year !== undefined && observation.forecast_year !== normalizationYear;
  const forecastFromRate = observation.forecast_usd_b === undefined;
  let forecastNormalized: number;
  if (!forecastConverted && !forecastFromRate && observation.forecast_usd_b !== undefined) {
    forecastNormalized = observation.forecast_usd_b;
  } else {
    forecastNormalized = base2026 * (1 + annualCagr) ** periods;
  }
  if (!Number.isFinite(forecastNormalized) || forecastNormalized <= 0) {
    return { error: `Observation ${observation.id} could not be converted to a positive forecast value.` };
  }
  const baseKind: ValueProvenanceKind = baseConverted
    ? "converted_observation"
    : observation.basis === "calculated"
      ? "calculated_evidence"
      : "direct_observation";
  const forecastKind: ValueProvenanceKind =
    forecastConverted || baseConverted
      ? observation.basis === "calculated"
        ? "calculated_evidence"
        : "converted_observation"
      : forecastFromRate
        ? "calculated_evidence"
        : observation.basis === "calculated"
          ? "calculated_evidence"
          : "direct_observation";
  const baseProvenance: ValueProvenance = {
    kind: baseKind,
    observation_ids: [observation.id],
    source_keys: [observation.source_key],
    ...(baseConverted ? { note: `Converted from base year ${observation.base_year} to 2026.` } : {}),
  };
  const forecastProvenance: ValueProvenance = {
    kind: forecastKind,
    observation_ids: [observation.id],
    source_keys: [observation.source_key],
    ...(forecastConverted
      ? { note: `Converted from forecast year ${observation.forecast_year} to ${normalizationYear}.` }
      : forecastFromRate
        ? { note: `Derived from reported CAGR ${(annualCagr * 100).toFixed(2)}%.` }
        : {}),
  };
  const growthProvenance: ValueProvenance = {
    kind:
      pairCagr !== undefined
        ? baseConverted
          ? "converted_observation"
          : observation.basis === "calculated"
            ? "calculated_evidence"
            : "direct_observation"
        : "calculated_evidence",
    observation_ids: [observation.id],
    source_keys: [observation.source_key],
    note:
      pairCagr !== undefined
        ? `Endpoint CAGR ${(pairCagr * 100).toFixed(2)}% over ${pairYears ?? 0} years.`
        : `Reported CAGR ${(annualCagr * 100).toFixed(2)}%.`,
  };
  return {
    value: {
      id: observation.id,
      sourceKey: observation.source_key,
      base2026,
      forecastNormalized,
      annualCagr,
      baseProvenance,
      forecastProvenance,
      growthProvenance,
    },
  };
}

function valuesEquivalent(a: ResolvedObservation, b: ResolvedObservation) {
  return (
    Math.abs(a.base2026 - b.base2026) <= Math.max(1e-6, a.base2026 * 1e-6) &&
    Math.abs(a.forecastNormalized - b.forecastNormalized) <= Math.max(1e-6, a.forecastNormalized * 1e-6)
  );
}

function mergeResolvedObservations(observations: ResolvedObservation[]): ResolvedObservation {
  return {
    id: observations[0].id,
    sourceKey: observations[0].sourceKey,
    base2026: observations[0].base2026,
    forecastNormalized: observations[0].forecastNormalized,
    annualCagr: observations[0].annualCagr,
    baseProvenance: mergeProvenance(...observations.map((item) => item.baseProvenance)),
    forecastProvenance: mergeProvenance(...observations.map((item) => item.forecastProvenance)),
    growthProvenance: mergeProvenance(...observations.map((item) => item.growthProvenance)),
  };
}

function computePriorShares(
  priors:
    | NonNullable<SourcedRegionalModel["regions"][number]["mix_priors"]>
    | NonNullable<SourcedRegionalModel["regions"][number]["forecast_mix_priors"]>,
  segments: SourcedRegionalModel["segments"],
  fallbackShares: number[],
): number[] | null {
  const supplied = new Map(priors.map((prior) => [prior.segment_code, prior.share_pct / 100]));
  const suppliedTotal = priors.reduce((sum, prior) => sum + prior.share_pct / 100, 0);
  const fallbackShare = segments.reduce(
    (sum, segment, index) => sum + (supplied.has(segment.code) ? 0 : fallbackShares[index]),
    0,
  );
  if ((fallbackShare > 0 && suppliedTotal >= 1) || (fallbackShare === 0 && Math.abs(suppliedTotal - 1) > 1e-5))
    return null;
  return segments.map(
    (segment, index) =>
      supplied.get(segment.code) ??
      (fallbackShare > 0 ? (fallbackShares[index] * (1 - suppliedTotal)) / fallbackShare : 0),
  );
}

export function buildSourcedRegionalMatrix(
  input: SourcedRegionalModel,
  base: SizingMatrix,
): { matrix: SizingMatrix } | { error: string } {
  const { sources, segments, regions } = input;
  const anchor = sources.find((s) => s.key === input.anchor_source_key);
  if (
    anchor?.disposition !== "adopted" ||
    anchor.estimate_year !== 2026 ||
    anchor.estimate_usd_b === undefined ||
    sources.filter((s) => s.disposition === "adopted").length !== 1
  )
    return { error: "Provide exactly one adopted world anchor with its 2026 USD billion estimate." };

  if (
    !distinct(sources.map(({ key }) => key)) ||
    !distinct(segments.map(({ code }) => code)) ||
    !distinct(regions.map(({ code }) => code))
  ) {
    return { error: "Source keys, segment codes and region codes must be unique within each list." };
  }
  if (regions.some(({ code }) => code === "worldwide"))
    return { error: "The regional model cannot include a worldwide allocation row." };
  if (
    regions.filter(({ residual, allocation }) => residual && allocation === "relative").length !== 1 ||
    regions.some(({ residual, allocation }) => residual && allocation === "fixed")
  ) {
    return { error: "Provide exactly one relative residual region for explicitly unallocated geography." };
  }
  const declaredCountries = regions.flatMap(({ scope_countries }) => scope_countries ?? []);
  if (!distinct(declaredCountries)) return { error: "Regional scopes overlap or repeat a declared country." };
  if (regions.some((r) => r.residual && r.scope_countries)) {
    return { error: "The unallocated residual must not claim named countries." };
  }
  const shareTotal = segments.reduce((sum, s) => sum + s.share_pct, 0);
  if (Math.abs(shareTotal - 100) > 0.001) return { error: "Published world segment shares must sum to 100 percent." };

  if (
    regions.some(
      (r) =>
        r.base_terms?.some((t) => t.year !== 2026) ||
        (r.forecast_terms !== undefined &&
          (r.forecast_year === undefined || r.forecast_terms.some((t) => t.year !== r.forecast_year))),
    )
  ) {
    return { error: "Regional source terms must match their base or forecast year." };
  }

  const sourceByKey = new Map(sources.map((s) => [s.key, s]));
  if (
    regions.some((r) =>
      [...(r.base_terms ?? []), ...(r.forecast_terms ?? [])].some(
        (t) => !sourceByKey.has(t.source_key) || sourceByKey.get(t.source_key)?.disposition === "excluded",
      ),
    )
  )
    return { error: "Regional terms must reference known sources that were not excluded." };

  const segmentCodes = new Set(segments.map((segment) => segment.code));
  const regionCodes = new Set(regions.map((region) => region.code));
  const observations = input.geographic_observations ?? [];

  const globalShares = segments.map((segment) => segment.share_pct / shareTotal);
  const initialShares: number[][] = [];
  for (const region of regions) {
    const priors = region.mix_priors ?? [];
    if (
      !distinct(priors.map((prior) => prior.segment_code)) ||
      priors.some(
        (prior) =>
          !segmentCodes.has(prior.segment_code) ||
          !sourceByKey.has(prior.source_key) ||
          sourceByKey.get(prior.source_key)?.disposition === "excluded",
      )
    ) {
      return { error: "Regional mix priors must name distinct known segments and sources that were not excluded." };
    }
    const shares = computePriorShares(priors, segments, globalShares);
    if (!shares)
      return { error: "Regional mix priors must name distinct known segments and sources that were not excluded." };
    initialShares.push(shares);
  }

  if (
    !distinct(observations.map((observation) => observation.id)) ||
    observations.some(
      (observation) =>
        !sourceByKey.has(observation.source_key) ||
        (observation.model_region_code !== undefined && !regionCodes.has(observation.model_region_code)) ||
        (observation.segment_code !== undefined && !segmentCodes.has(observation.segment_code)),
    )
  ) {
    return { error: "Geographic observations need unique IDs and known source and region links." };
  }

  const normalizationYear = input.normalization_year ?? 2030;
  const periods = normalizationYear - 2026;
  const worldBase = anchor.estimate_usd_b;
  const worldForecastFromCagr = worldBase * (1 + input.global_cagr) ** periods;
  if (
    input.world_forecast_usd_b !== undefined &&
    !withinMatchTolerance(input.world_forecast_usd_b, worldForecastFromCagr)
  ) {
    return {
      error: `World forecast total ${input.world_forecast_usd_b} USD B does not match global_cagr ${input.global_cagr} at ${normalizationYear} (${worldForecastFromCagr.toFixed(4)} USD B).`,
    };
  }
  const worldForecast = input.world_forecast_usd_b ?? worldForecastFromCagr;
  const adjustments: ReconciliationAdjustment[] = [];

  // Validate linked observations for comparability before they influence any margin.
  for (const observation of observations) {
    if (observation.model_region_code === undefined) continue;
    const source = sourceByKey.get(observation.source_key);
    if (!source || source.disposition === "excluded") {
      return {
        error: `Observation ${observation.id} is linked to a region but references an excluded or unknown source.`,
      };
    }
    if (observation.conflict_group !== undefined) {
      return {
        error: `Observation ${observation.id} is linked to region ${observation.model_region_code} but belongs to conflict group ${observation.conflict_group}; resolve the conflict before building the model.`,
      };
    }
    const normalized = normalizeText(observation.market_definition ?? observation.market_scope);
    if (normalizeText(source.scope) !== normalized && normalizeText(anchor.scope) !== normalized) {
      return {
        error: `Observation ${observation.id} market_definition/market_scope is not comparable to the linked source scope.`,
      };
    }
    if (observation.currency !== undefined && observation.currency !== "USD") {
      return { error: `Observation ${observation.id} uses an unsupported currency.` };
    }
  }

  // Resolve regional observations and build region source margins.
  interface RegionState {
    region: SourcedRegionalModel["regions"][number];
    termsBase?: number;
    termsEnd?: number;
    baseExact: boolean;
    baseValue?: number;
    baseWeight: number;
    baseProvenance: ValueProvenance;
    forecastFactor?: number;
    forecastProvenance?: ValueProvenance;
    growthProvenance?: ValueProvenance;
    base: number;
    forecast: number;
    finalBaseProvenance: ValueProvenance;
    finalForecastProvenance: ValueProvenance;
    finalGrowthProvenance: ValueProvenance;
  }

  const regionStates: RegionState[] = [];
  for (const region of regions) {
    const linked: ResolvedObservation[] = [];
    for (const sourceObservation of observations.filter(
      (observation) => observation.model_region_code === region.code && observation.segment_code === undefined,
    )) {
      const result = resolveObservation(sourceObservation, normalizationYear, periods);
      if ("error" in result) return result;
      linked.push(result.value);
    }
    let observation: ResolvedObservation | undefined;
    if (linked.length > 0) {
      for (const item of linked.slice(1)) {
        if (!valuesEquivalent(linked[0], item)) {
          return {
            error: `Region ${region.code} has conflicting linked observations: ${linked.map((entry) => entry.id).join(", ")}.`,
          };
        }
      }
      observation = mergeResolvedObservations(linked);
    }
    const termsBase = region.base_terms ? signedAmount(region.base_terms) : undefined;
    const termsEnd = region.forecast_terms ? signedAmount(region.forecast_terms) : undefined;
    if (termsBase !== undefined && termsBase <= 0)
      return { error: `Region ${region.code} base terms must sum to a positive amount.` };
    if (termsEnd !== undefined && termsEnd <= 0)
      return { error: `Region ${region.code} forecast terms must sum to a positive amount.` };
    if (termsEnd !== undefined && region.forecast_year === undefined)
      return { error: `Region ${region.code} forecast terms need forecast_year.` };

    const baseExact = observation !== undefined || region.allocation === "fixed";
    const baseValue = observation?.base2026 ?? (baseExact ? termsBase : undefined);
    if (baseExact && (baseValue === undefined || baseValue <= 0)) {
      return {
        error: `Region ${region.code} needs base terms or a linked observation for its fixed base amount.`,
      };
    }
    const baseProvenance: ValueProvenance = observation
      ? observation.baseProvenance
      : termsBase !== undefined
        ? { kind: "source_terms", source_keys: [...new Set((region.base_terms ?? []).map((term) => term.source_key))] }
        : { kind: "model_estimate", note: "Relative region weight without base terms." };
    const forecastFactor =
      observation !== undefined
        ? observation.forecastNormalized / observation.base2026
        : termsBase !== undefined && termsEnd !== undefined && region.forecast_year !== undefined
          ? ratioPower(termsEnd, termsBase, region.forecast_year - 2026, periods)
          : undefined;
    const forecastProvenance =
      observation !== undefined
        ? observation.forecastProvenance
        : forecastFactor !== undefined
          ? {
              kind: "source_terms" as const,
              source_keys: [
                ...new Set([
                  ...(region.base_terms ?? []).map((term) => term.source_key),
                  ...(region.forecast_terms ?? []).map((term) => term.source_key),
                ]),
              ],
            }
          : undefined;
    const growthProvenance =
      observation !== undefined
        ? observation.growthProvenance
        : forecastFactor !== undefined
          ? {
              kind: "source_terms" as const,
              source_keys: [...new Set([...(region.forecast_terms ?? []).map((term) => term.source_key)])],
            }
          : undefined;
    regionStates.push({
      region,
      termsBase,
      termsEnd,
      baseExact,
      baseValue,
      baseWeight: termsBase !== undefined && termsBase > 0 ? termsBase : 1,
      baseProvenance,
      forecastFactor,
      forecastProvenance,
      growthProvenance,
      base: 0,
      forecast: 0,
      finalBaseProvenance: baseProvenance,
      finalForecastProvenance: forecastProvenance ?? { kind: "model_estimate" },
      finalGrowthProvenance: growthProvenance ?? { kind: "model_estimate" },
    });
  }

  // Base margins: source-observed and fixed regions are exact; relative regions fill the remainder.
  const exactBaseRows = regionStates.filter((state) => state.baseExact);
  const freeBaseRows = regionStates.filter((state) => !state.baseExact);
  for (const state of exactBaseRows) {
    state.base = state.baseValue ?? 0;
    state.finalBaseProvenance = state.baseProvenance;
    if (state.base <= 0) return { error: `Region ${state.region.code} base must be positive.` };
  }
  const exactBaseSum = exactBaseRows.reduce((sum, state) => sum + state.base, 0);
  if (exactBaseSum > worldBase && !withinMatchTolerance(exactBaseSum, worldBase)) {
    return {
      error: `Regional base amounts sum to ${exactBaseSum.toFixed(4)} USD B, exceeding the world base total ${worldBase} USD B.`,
    };
  }
  if (freeBaseRows.length > 0) {
    const remaining = worldBase - exactBaseSum;
    if (!(remaining > 0)) {
      return { error: "Fixed and observed regional base amounts leave no positive remainder for relative regions." };
    }
    const weightSum = freeBaseRows.reduce((sum, state) => sum + state.baseWeight, 0);
    for (const state of freeBaseRows) {
      state.base = (remaining * state.baseWeight) / weightSum;
      state.finalBaseProvenance = state.region.residual
        ? {
            kind: "residual_estimate",
            note: `Allocated the remaining ${remaining.toFixed(4)} USD B to the residual region.`,
          }
        : state.termsBase !== undefined
          ? {
              ...state.baseProvenance,
              note: "Proportionally allocated the world remainder using source terms as weights.",
            }
          : {
              kind: "model_estimate",
              note: "Allocated the world remainder proportionally among regions without source margins.",
            };
    }
    adjustments.push({
      kind: "residual_allocation",
      detail: `Allocated ${remaining.toFixed(4)} USD B of the world base remainder to ${freeBaseRows.map((state) => state.region.code).join(", ")}.`,
      before: exactBaseSum,
      after: worldBase,
      adjusted: true,
      reason: "Relative regions without a fixed external base amount fill the positive remainder of the world total.",
    });
  } else {
    const delta = worldBase - exactBaseSum;
    if (!withinMatchTolerance(exactBaseSum, worldBase)) {
      return {
        error: `Regional base amounts sum to ${exactBaseSum.toFixed(4)} USD B but the world base total is ${worldBase} USD B.`,
      };
    }
    const residual = regionStates.find((state) => state.region.residual);
    if (residual) {
      if (Math.abs(delta) > 0) {
        residual.base += delta;
        residual.finalBaseProvenance = {
          ...residual.finalBaseProvenance,
          note: `${residual.finalBaseProvenance.note ?? ""}${residual.finalBaseProvenance.note ? " " : ""}Adjusted by ${delta.toFixed(6)} USD B within tolerance to match the world base SSOT.`.trim(),
        };
        adjustments.push({
          kind: "tolerance_adjustment",
          detail: `Adjusted residual region ${residual.region.code} base by ${delta.toFixed(6)} USD B.`,
          before: exactBaseSum,
          after: worldBase,
          adjusted: true,
          reason: "Regional base sum differed from the world base SSOT within tolerance.",
        });
      }
    } else {
      return { error: "Regional base amounts must include a residual region to reconcile the world total." };
    }
  }
  // Forecast margins: source-observed/factor regions are fixed; unknown regions absorb the remainder.
  for (const state of regionStates) {
    if (state.forecastFactor !== undefined) {
      state.forecast = state.base * state.forecastFactor;
      state.finalForecastProvenance = state.forecastProvenance ?? { kind: "source_terms" };
      state.finalGrowthProvenance = state.growthProvenance ?? state.finalForecastProvenance;
    }
  }
  const unknownForecastRows = regionStates.filter((state) => state.forecastFactor === undefined);
  if (unknownForecastRows.length > 0) {
    const knownSum = regionStates
      .filter((state) => state.forecastFactor !== undefined)
      .reduce((sum, state) => sum + state.forecast, 0);
    const remaining = worldForecast - knownSum;
    if (!(remaining > 0)) {
      return {
        error: `Known regional forecasts exceed the world forecast total ${worldForecast.toFixed(4)} USD B (${knownSum.toFixed(4)} USD B).`,
      };
    }
    const baseSum = unknownForecastRows.reduce((sum, state) => sum + state.base, 0);
    for (const state of unknownForecastRows) {
      state.forecast = (remaining * state.base) / baseSum;
      state.finalForecastProvenance = state.region.residual
        ? {
            kind: "residual_estimate",
            note: `Allocated the remaining ${remaining.toFixed(4)} USD B world forecast to the residual region.`,
          }
        : {
            kind: "model_estimate",
            note: "Estimated the remaining world forecast proportionally to regional base margins.",
          };
      state.finalGrowthProvenance = state.finalForecastProvenance;
    }
    adjustments.push({
      kind: "residual_allocation",
      detail: `Allocated ${remaining.toFixed(4)} USD B of world forecast to ${unknownForecastRows.map((state) => state.region.code).join(", ")}.`,
      before: knownSum,
      after: worldForecast,
      adjusted: true,
      reason: "Regions without external growth evidence use a model estimate of the remaining world forecast.",
    });
  } else {
    const knownSum = regionStates.reduce((sum, state) => sum + state.forecast, 0);
    if (!withinMatchTolerance(knownSum, worldForecast)) {
      return {
        error: `Regional forecasts at ${normalizationYear} sum to ${knownSum.toFixed(4)} USD B but the world forecast total is ${worldForecast.toFixed(4)} USD B.`,
      };
    }
    const delta = worldForecast - knownSum;
    const residual = regionStates.find((state) => state.region.residual);
    if (residual && Math.abs(delta) > 0) {
      residual.forecast += delta;
      residual.finalForecastProvenance = {
        ...residual.finalForecastProvenance,
        note: `${residual.finalForecastProvenance.note ?? ""}${residual.finalForecastProvenance.note ? " " : ""}Adjusted by ${delta.toFixed(6)} USD B within tolerance to match the world forecast SSOT.`.trim(),
      };
      adjustments.push({
        kind: "tolerance_adjustment",
        detail: `Adjusted residual region ${residual.region.code} forecast by ${delta.toFixed(6)} USD B.`,
        before: knownSum,
        after: worldForecast,
        adjusted: true,
        reason: "Regional forecast sum differed from the world forecast SSOT within tolerance.",
      });
    }
  }
  for (const state of regionStates) {
    if (!Number.isFinite(state.base) || state.base <= 0 || !Number.isFinite(state.forecast) || state.forecast <= 0) {
      return { error: `Region ${state.region.code} margins must be positive finite values.` };
    }
  }
  const regionBaseSum = regionStates.reduce((sum, state) => sum + state.base, 0);
  const regionForecastSum = regionStates.reduce((sum, state) => sum + state.forecast, 0);
  if (!withinMatchTolerance(regionBaseSum, worldBase) || !withinMatchTolerance(regionForecastSum, worldForecast)) {
    return {
      error: `Regional totals (base ${regionBaseSum.toFixed(4)}, forecast ${regionForecastSum.toFixed(4)}) do not match the world SSOT (base ${worldBase}, forecast ${worldForecast.toFixed(4)}).`,
    };
  }

  // Segment margins: world base/forecast are the SSOT; proxy segment forecasts may be normalized.
  const segmentBaseTargets = globalShares.map((share) => worldBase * share);
  const rawSegmentForecastTargets = segments.map(
    (segment, index) => segmentBaseTargets[index] * (1 + segment.forecast_cagr) ** periods,
  );
  const rawSegmentForecastSum = rawSegmentForecastTargets.reduce((sum, value) => sum + value, 0);
  let segmentForecastTargets = rawSegmentForecastTargets;
  if (!withinMatchTolerance(rawSegmentForecastSum, worldForecast)) {
    if (!input.segment_forecast_basis) {
      return {
        error: `Segment forecasts at ${normalizationYear} sum to ${rawSegmentForecastSum.toFixed(4)} USD B but the world forecast total is ${worldForecast.toFixed(4)} USD B.`,
      };
    }
    const scale = worldForecast / rawSegmentForecastSum;
    segmentForecastTargets = rawSegmentForecastTargets.map((value) => value * scale);
    adjustments.push({
      kind: "proxy_segment_normalization",
      detail: "Normalized proxy segment forecast targets to the world forecast SSOT.",
      before: rawSegmentForecastSum,
      after: worldForecast,
      adjusted: true,
      reason: input.segment_forecast_basis.rationale,
    });
  } else if (Math.abs(rawSegmentForecastSum - worldForecast) > 0) {
    const scale = worldForecast / rawSegmentForecastSum;
    segmentForecastTargets = rawSegmentForecastTargets.map((value) => value * scale);
    adjustments.push({
      kind: "tolerance_adjustment",
      detail: "Normalized segment forecast targets to the world forecast SSOT within tolerance.",
      before: rawSegmentForecastSum,
      after: worldForecast,
      adjusted: true,
      reason: "The segment forecast sum differed from the world forecast SSOT within tolerance.",
    });
  }
  const segmentBaseSum = segmentBaseTargets.reduce((sum, value) => sum + value, 0);
  const segmentForecastSum = segmentForecastTargets.reduce((sum, value) => sum + value, 0);
  const segmentBaseProvenance: ValueProvenance = { kind: "source_terms", source_keys: [anchor.key] };
  const segmentForecastProvenance: ValueProvenance = input.segment_forecast_basis
    ? {
        kind: "proxy",
        source_keys: input.segment_forecast_basis.source_keys,
        note: input.segment_forecast_basis.rationale,
      }
    : { kind: "source_terms", source_keys: [anchor.key] };

  // Resolve direct cross-cell observations. They are fixed in the matrix and excluded from RAS.
  interface FixedCell {
    row: number;
    col: number;
    base: number;
    forecast: number;
    provenance: ValueProvenance;
    baseProvenance: ValueProvenance;
    forecastProvenance: ValueProvenance;
  }
  const fixedCellMap = new Map<string, FixedCell>();
  const cellObservations = observations.filter((observation) => observation.segment_code !== undefined);
  const cellGroups = new Map<string, GeographicObservation[]>();
  for (const observation of cellObservations) {
    if (observation.model_region_code === undefined || observation.segment_code === undefined) continue;
    const groupKey = `${observation.model_region_code}|${observation.segment_code}`;
    const list = cellGroups.get(groupKey) ?? [];
    list.push(observation);
    cellGroups.set(groupKey, list);
  }
  for (const [groupKey, list] of cellGroups) {
    const resolved: ResolvedObservation[] = [];
    for (const observation of list) {
      const result = resolveObservation(observation, normalizationYear, periods);
      if ("error" in result) return result;
      resolved.push(result.value);
    }
    for (const item of resolved.slice(1)) {
      if (!valuesEquivalent(resolved[0], item)) {
        return {
          error: `Cross-cell region/segment ${groupKey} has conflicting linked observations: ${resolved.map((entry) => entry.id).join(", ")}.`,
        };
      }
    }
    const merged = mergeResolvedObservations(resolved);
    const [regionCode, segmentCode] = groupKey.split("|");
    const row = regionStates.findIndex((state) => state.region.code === regionCode);
    const col = segments.findIndex((segment) => segment.code === segmentCode);
    const baseProvenance = merged.baseProvenance;
    const forecastProvenance = merged.forecastProvenance;
    const provenance = mergeProvenance(baseProvenance, forecastProvenance);
    fixedCellMap.set(groupKey, {
      row,
      col,
      base: merged.base2026,
      forecast: merged.forecastNormalized,
      provenance,
      baseProvenance,
      forecastProvenance,
    });
  }

  const fixedBaseRows = regionStates.map(() => 0);
  const fixedBaseCols = segments.map(() => 0);
  const fixedForecastRows = regionStates.map(() => 0);
  const fixedForecastCols = segments.map(() => 0);
  for (const fixed of fixedCellMap.values()) {
    fixedBaseRows[fixed.row] += fixed.base;
    fixedBaseCols[fixed.col] += fixed.base;
    fixedForecastRows[fixed.row] += fixed.forecast;
    fixedForecastCols[fixed.col] += fixed.forecast;
  }

  const freeBaseRowTargets: number[] = [];
  const freeBaseColTargets: number[] = [];
  const freeForecastRowTargets: number[] = [];
  const freeForecastColTargets: number[] = [];
  for (const [row, state] of regionStates.entries()) {
    const baseResidual = state.base - fixedBaseRows[row];
    const forecastResidual = state.forecast - fixedForecastRows[row];
    if (baseResidual < -matchTolerance(state.base)) {
      return {
        error: `Negative residual margin: fixed cells in region ${state.region.code} exceed its base margin.`,
      };
    }
    if (forecastResidual < -matchTolerance(state.forecast)) {
      return {
        error: `Negative residual margin: fixed cells in region ${state.region.code} exceed its forecast margin.`,
      };
    }
    const hasFreeCell = segments.some((_, col) => !fixedCellMap.has(`${state.region.code}|${segments[col].code}`));
    if (hasFreeCell && baseResidual <= matchTolerance(state.base)) {
      return {
        error: `Structural zero margin: region ${state.region.code} has no positive free base margin for estimated cells.`,
      };
    }
    if (hasFreeCell && forecastResidual <= matchTolerance(state.forecast)) {
      return {
        error: `Structural zero margin: region ${state.region.code} has no positive free forecast margin for estimated cells.`,
      };
    }
    if (
      !hasFreeCell &&
      (Math.abs(baseResidual) > matchTolerance(state.base) ||
        Math.abs(forecastResidual) > matchTolerance(state.forecast))
    ) {
      return {
        error: `Fixed cells in region ${state.region.code} do not match its regional margins.`,
      };
    }
    freeBaseRowTargets.push(baseResidual);
    freeForecastRowTargets.push(forecastResidual);
  }
  for (const [col, segment] of segments.entries()) {
    const baseResidual = segmentBaseTargets[col] - fixedBaseCols[col];
    const forecastResidual = segmentForecastTargets[col] - fixedForecastCols[col];
    if (baseResidual < -matchTolerance(segmentBaseTargets[col])) {
      return {
        error: `Negative residual margin: fixed cells in segment ${segment.code} exceed its base margin.`,
      };
    }
    if (forecastResidual < -matchTolerance(segmentForecastTargets[col])) {
      return {
        error: `Negative residual margin: fixed cells in segment ${segment.code} exceed its forecast margin.`,
      };
    }
    const hasFreeCell = regionStates.some((state) => !fixedCellMap.has(`${state.region.code}|${segment.code}`));
    if (hasFreeCell && baseResidual <= matchTolerance(segmentBaseTargets[col])) {
      return {
        error: `Structural zero margin: segment ${segment.code} has no positive free base margin for estimated cells.`,
      };
    }
    if (hasFreeCell && forecastResidual <= matchTolerance(segmentForecastTargets[col])) {
      return {
        error: `Structural zero margin: segment ${segment.code} has no positive free forecast margin for estimated cells.`,
      };
    }
    if (
      !hasFreeCell &&
      (Math.abs(baseResidual) > matchTolerance(segmentBaseTargets[col]) ||
        Math.abs(forecastResidual) > matchTolerance(segmentForecastTargets[col]))
    ) {
      return {
        error: `Fixed cells in segment ${segment.code} do not match its segment margins.`,
      };
    }
    freeBaseColTargets.push(baseResidual);
    freeForecastColTargets.push(forecastResidual);
  }

  // Build free-cell matrices and balance them without changing the fixed cells.
  const fixedMask = regionStates.map((state) =>
    segments.map((segment) => fixedCellMap.has(`${state.region.code}|${segment.code}`)),
  );
  const freeBaseCells = regionStates.map((_state, row) => {
    const shares = initialShares[row];
    const freeColIndices = segments.map((_, col) => col).filter((col) => !fixedMask[row][col]);
    const shareSum = freeColIndices.reduce((sum, col) => sum + shares[col], 0);
    return segments.map((_, col) => {
      if (fixedMask[row][col]) return 0;
      const share = shareSum > 0 ? shares[col] / shareSum : 1 / freeColIndices.length;
      return freeBaseRowTargets[row] * share;
    });
  });
  const worldForecastShares = segmentForecastTargets.map((value) => value / segmentForecastSum);
  const freeForecastCells: number[][] = [];
  for (const [row, state] of regionStates.entries()) {
    const freeColIndices = segments.map((_, col) => col).filter((col) => !fixedMask[row][col]);
    let shares: number[] | null = null;
    if (state.region.forecast_mix_priors?.length) {
      const priors = state.region.forecast_mix_priors;
      if (
        !distinct(priors.map((prior) => prior.segment_code)) ||
        priors.some(
          (prior) =>
            !segmentCodes.has(prior.segment_code) ||
            !sourceByKey.has(prior.source_key) ||
            sourceByKey.get(prior.source_key)?.disposition === "excluded" ||
            prior.year !== normalizationYear,
        )
      ) {
        return {
          error: "Forecast mix priors must name distinct known segments and sources at the normalization year.",
        };
      }
      shares = computePriorShares(priors, segments, worldForecastShares);
      if (!shares) {
        return {
          error: "Forecast mix priors must name distinct known segments and sources at the normalization year.",
        };
      }
    }
    const shareSum = shares ? freeColIndices.reduce((sum, col) => sum + (shares?.[col] ?? 0), 0) : 0;
    const baseFreeSum = freeColIndices.reduce((sum, col) => sum + freeBaseCells[row][col], 0);
    freeForecastCells.push(
      segments.map((_, col) => {
        if (fixedMask[row][col]) return 0;
        if (shares && shareSum > 0) return freeForecastRowTargets[row] * ((shares[col] ?? 0) / shareSum);
        return baseFreeSum > 0
          ? freeForecastRowTargets[row] * (freeBaseCells[row][col] / baseFreeSum)
          : freeForecastRowTargets[row] / freeColIndices.length;
      }),
    );
  }
  const baseBalanced = balanceMatrix(freeBaseCells, freeBaseRowTargets, freeBaseColTargets, fixedMask);
  if (baseBalanced !== true) return { error: baseBalanced };
  const forecastBalanced = balanceMatrix(freeForecastCells, freeForecastRowTargets, freeForecastColTargets, fixedMask);
  if (forecastBalanced !== true) return { error: forecastBalanced };

  const baseMatrix = regionStates.map((state, row) =>
    segments.map((segment, col) => {
      if (!fixedMask[row][col]) return freeBaseCells[row][col];
      return fixedCellMap.get(`${state.region.code}|${segment.code}`)?.base ?? 0;
    }),
  );
  const forecastMatrix = regionStates.map((state, row) =>
    segments.map((segment, col) => {
      if (!fixedMask[row][col]) return freeForecastCells[row][col];
      return fixedCellMap.get(`${state.region.code}|${segment.code}`)?.forecast ?? 0;
    }),
  );

  const baseline2026: SizingMatrix["baseline2026"] = {};
  const cagrBase: SizingMatrix["cagrBase"] = {};
  const cagrSourceStatus: NonNullable<SizingMatrix["cagrSourceStatus"]> = {};
  const cells: SourcedRegionalReconciliation["cells"] = [];
  let world2030 = 0;
  for (const [row, state] of regionStates.entries()) {
    baseline2026[state.region.code] = {};
    cagrBase[state.region.code] = {};
    cagrSourceStatus[state.region.code] = {};
    for (const [col, segment] of segments.entries()) {
      const baseValue = baseMatrix[row][col];
      const forecastValue = forecastMatrix[row][col];
      if (!(baseValue > 0) || !(forecastValue > 0)) {
        return {
          error: `Structural zero or non-positive cell at ${state.region.code}/${segment.code}; CAGR is undefined.`,
        };
      }
      const rate = (forecastValue / baseValue) ** (1 / periods) - 1;
      if (!Number.isFinite(rate) || rate <= -1) {
        return { error: `CAGR is undefined for ${state.region.code}/${segment.code}.` };
      }
      baseline2026[state.region.code][segment.code] = baseValue;
      cagrBase[state.region.code][segment.code] = rate;
      world2030 += baseValue * (1 + rate) ** 4;
      const fixed = fixedCellMap.get(`${state.region.code}|${segment.code}`);
      const rowEstimated =
        state.finalBaseProvenance.kind === "model_estimate" ||
        state.finalBaseProvenance.kind === "residual_estimate" ||
        state.finalForecastProvenance.kind === "model_estimate" ||
        state.finalForecastProvenance.kind === "residual_estimate";
      const freeCellKind: ValueProvenanceKind =
        state.finalBaseProvenance.kind === "model_estimate" || state.finalForecastProvenance.kind === "model_estimate"
          ? "model_estimate"
          : state.finalBaseProvenance.kind === "residual_estimate" ||
              state.finalForecastProvenance.kind === "residual_estimate"
            ? "residual_estimate"
            : !rowEstimated && segmentForecastProvenance.kind === "proxy"
              ? "proxy"
              : "ras_estimate";
      const provenance: ValueProvenance = fixed
        ? fixed.provenance
        : {
            kind: freeCellKind,
            note: "RAS estimate preserving regional and segment margins.",
          };
      cagrSourceStatus[state.region.code][segment.code] = fixed ? "sourced_external" : "derived";
      cells.push({
        region_code: state.region.code,
        segment_code: segment.code,
        base_usd_b: baseValue,
        forecast_usd_b: forecastValue,
        cagr: rate,
        fixed: Boolean(fixed),
        provenance,
      });
    }
  }

  const matrixRegions = regionStates.map((state) => ({
    code: state.region.code,
    label: state.region.label,
    weight: (state.base / worldBase) * 100,
    mix: Object.fromEntries(
      segments.map((segment, col) => [segment.code, (baseMatrix[regionStates.indexOf(state)][col] / state.base) * 100]),
    ),
    adjustment: state.region.rationale,
  }));
  const matrixSegments = segments.map(({ code, label: segmentLabel }) => ({ code, label: segmentLabel }));

  const reconciliation: SourcedRegionalReconciliation = {
    normalization_year: normalizationYear,
    periods,
    tolerance: { relative: MATCH_RELATIVE_TOLERANCE, absolute_usd_b: 1e-4 },
    world: {
      base_usd_b: worldBase,
      forecast_usd_b: worldForecast,
      cagr: input.global_cagr,
      source_key: anchor.key,
      base_provenance: { kind: "source_terms", source_keys: [anchor.key] },
      forecast_provenance:
        input.world_forecast_usd_b !== undefined
          ? { kind: "source_terms", source_keys: [anchor.key], note: "Explicit world_forecast_usd_b." }
          : {
              kind: "source_terms",
              source_keys: [anchor.key],
              note: "Derived from global_cagr at normalization_year.",
            },
    },
    regions: {
      base_sum_usd_b: regionBaseSum,
      forecast_sum_usd_b: regionForecastSum,
      base_delta_usd_b: regionBaseSum - worldBase,
      forecast_delta_usd_b: regionForecastSum - worldForecast,
      matched: true,
      entries: regionStates.map((state) => ({
        code: state.region.code,
        label: state.region.label,
        base_usd_b: state.base,
        forecast_usd_b: state.forecast,
        growth_cagr: (state.forecast / state.base) ** (1 / periods) - 1,
        base_provenance: state.finalBaseProvenance,
        forecast_provenance: state.finalForecastProvenance,
        growth_provenance: state.finalGrowthProvenance,
      })),
    },
    segments: {
      base_sum_usd_b: segmentBaseSum,
      forecast_sum_usd_b: segmentForecastSum,
      base_delta_usd_b: segmentBaseSum - worldBase,
      forecast_delta_usd_b: segmentForecastSum - worldForecast,
      matched: true,
      entries: segments.map((segment, index) => ({
        code: segment.code,
        label: segment.label,
        share_pct: (segmentBaseTargets[index] / worldBase) * 100,
        base_usd_b: segmentBaseTargets[index],
        forecast_usd_b: segmentForecastTargets[index],
        forecast_cagr: (segmentForecastTargets[index] / segmentBaseTargets[index]) ** (1 / periods) - 1,
        base_provenance: segmentBaseProvenance,
        forecast_provenance: segmentForecastProvenance,
        growth_provenance: segmentForecastProvenance,
      })),
    },
    cells,
    adjustments,
  };

  const regionModelCount = regionStates.filter(
    (state) =>
      state.finalBaseProvenance.kind === "model_estimate" || state.finalForecastProvenance.kind === "model_estimate",
  ).length;
  const limitations = [
    regionModelCount > 0
      ? `Regional market sizes and growth rates come from linked observations or source terms where available; ${regionModelCount} region(s) use model estimates.`
      : "Regional market sizes and growth rates come from linked observations or source terms and are preserved in the reconciled matrix.",
    "Segment cells are balanced by iterative proportional fitting between preserved regional and global segment margins; only cells without direct cross-cell evidence are estimated.",
    "The balanced regional segment cells conserve both regional and global totals; see sourcedRegionalReconciliation for value-level provenance.",
    ...(input.segment_forecast_basis ? [input.segment_forecast_basis.rationale] : []),
    "Competitive, value-chain, regulatory and demand context is carried over from the specified analysis version.",
  ];

  return {
    matrix: {
      industryLabel: base.industryLabel,
      provenance: "llm-estimate",
      marketGeography: "global",
      anchor: {
        total: worldBase,
        sources: [
          {
            label: anchor.label,
            estimate: worldBase,
            year: 2026,
            sourceUrl: anchor.url,
            status: "consensus",
            note: [anchor.reason],
          },
        ],
        sourceDecisions: sources,
      },
      sourcedRegionalModel: input,
      sourcedRegionalReconciliation: reconciliation,
      segments: matrixSegments,
      segmentAxis: {
        basis: "research",
        derivation: "curated",
        researchSources: sources
          .filter(
            (source) => source.key === anchor.key || input.segment_forecast_basis?.source_keys.includes(source.key),
          )
          .map((source) => ({ label: source.label, url: source.url, kind: "web_research" })),
      },
      regions: matrixRegions,
      baseline2026,
      cagrBase,
      cagrSourceStatus,
      chainGrade: base.chainGrade,
      chainDirection: base.chainDirection,
      competitive: base.competitive,
      qualitative: base.qualitative,
      demandPipeline: base.demandPipeline,
      regulatoryComparison: base.regulatoryComparison,
      sectionScopes: base.sectionScopes,
      crossValidation: [],
      consistency: {
        bottomUpCagr: ((world2030 / worldBase) ** 0.25 - 1) * 100,
        topDownCagr: input.global_cagr * 100,
        bottomUpCagrBasis: "single",
        topDownCagrBasis: "stated",
        ...(input.segment_forecast_basis ? {} : { toleranceKind: "same_source" as const }),
        tolerance: input.segment_forecast_basis
          ? input.segment_forecast_basis.rationale
          : "World, regional and segment margins are reconciled; see sourcedRegionalReconciliation.",
        source: { label: anchor.label, url: anchor.url, origin: "web_research" },
      },
      limitations,
      scope: {
        regions: matrixRegions.map(({ code }) => code),
        segments: matrixSegments.map(({ code }) => code),
        unit_basis: "usd_b_year",
      },
    },
  };
}
