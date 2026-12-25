import { expect, test } from "bun:test";

import {
  buildSourcedRegionalMatrix,
  sourcedRegionalModelSchema,
} from "../../app/web-next/lib/market-sourced-regional-model.ts";
import {
  checkMatrixConsistencyDetailed,
  checkSegmentAxis,
  type SizingMatrix,
} from "../../app/web-next/lib/market-sizing.ts";

const context = {
  industryLabel: "industrial sensor",
  chainGrade: { grade: "C", statisticalHops: 0 },
  chainDirection: { position: "mid", relatedIndustries: [] },
  qualitative: { opportunityFactors: [], riskFactors: [] },
} as unknown as SizingMatrix;

const TOTAL = 100;
const NORMALIZATION_YEAR = 2031;
const PERIODS = 5;
const WORLD_FORECAST = TOTAL * 1.1 ** PERIODS;
const NORTH_BASE = 40;
const NORTH_RATE = 0.12;
const NORTH_FORECAST = NORTH_BASE * (1 + NORTH_RATE) ** PERIODS;
const SOUTH_BASE = 30;
const SOUTH_RATE = 0.08;
const SOUTH_FORECAST = SOUTH_BASE * (1 + SOUTH_RATE) ** PERIODS;
const REST_BASE = TOTAL - NORTH_BASE - SOUTH_BASE;
const REST_FORECAST = WORLD_FORECAST - NORTH_FORECAST - SOUTH_FORECAST;

const source = (key: string, disposition: "adopted" | "comparison" | "excluded", amount?: number) => ({
  key,
  label: key,
  url: `https://example.com/${key}`,
  disposition,
  scope: "Worldwide industrial sensor market revenue",
  reason: "Selection rationale",
  ...(amount === undefined ? {} : { estimate_usd_b: amount, estimate_year: 2026 }),
});
const term = (source_key: string, usd_b: number, year: number, operation: "add" | "subtract" = "add") => ({
  source_key,
  year,
  usd_b,
  operation,
});
const region = (
  code: string,
  base: number,
  end: number,
  opts: Partial<{
    allocation: "fixed" | "relative";
    residual: boolean;
    omitTerms: boolean;
    forecastYear: number;
  }> = {},
) => ({
  code,
  label: code,
  allocation: opts.allocation ?? "relative",
  ...(opts.residual ? { residual: true } : {}),
  ...(opts.omitTerms
    ? {}
    : {
        base_terms: [term(code, base, 2026)],
        forecast_terms: [term(code, end, opts.forecastYear ?? NORMALIZATION_YEAR)],
        forecast_year: opts.forecastYear ?? NORMALIZATION_YEAR,
      }),
  rationale: "Published endpoints",
});

function fixture() {
  return {
    base_version_no: 14,
    anchor_source_key: "world",
    global_cagr: 0.1,
    world_forecast_usd_b: undefined as number | undefined,
    normalization_year: NORMALIZATION_YEAR,
    segment_forecast_basis: undefined as
      | { kind: "sourced_proxy"; source_keys: string[]; rationale: string }
      | undefined,
    geographic_observations: [] as unknown[],
    sources: [
      source("world", "adopted", TOTAL),
      ...["north", "south", "rest", "detail"].map((key) => source(key, "comparison")),
      source("excluded_source", "excluded"),
    ],
    segments: [
      { code: "gen", label: "Generation", share_pct: 60, forecast_cagr: 0.1 },
      { code: "mfg", label: "Manufacturing", share_pct: 40, forecast_cagr: 0.1 },
    ],
    regions: [
      region("north", NORTH_BASE, NORTH_FORECAST, { allocation: "fixed" }),
      region("south", SOUTH_BASE, SOUTH_FORECAST, { allocation: "fixed" }),
      region("rest", REST_BASE, REST_FORECAST, { allocation: "relative", residual: true }),
    ],
  };
}

const observation = (overrides: Record<string, unknown> = {}) => ({
  id: "north_obs",
  source_key: "north",
  geography: "North America",
  market_scope: "North America industrial sensor market revenue",
  market_definition: "Worldwide industrial sensor market revenue",
  currency: "USD",
  basis: "reported",
  base_year: 2026,
  base_usd_b: NORTH_BASE,
  forecast_year: NORMALIZATION_YEAR,
  forecast_usd_b: NORTH_FORECAST,
  reported_cagr: NORTH_RATE,
  model_region_code: "north",
  ...overrides,
});

function build(raw: unknown) {
  const copy = { ...(raw as Record<string, unknown>) };
  if (Array.isArray(copy.geographic_observations) && copy.geographic_observations.length === 0) {
    delete copy.geographic_observations;
  }
  const input = sourcedRegionalModelSchema.parse(copy);
  return buildSourcedRegionalMatrix(input, context);
}

function expectNoError(result: ReturnType<typeof build>) {
  if ("error" in result) throw new Error(result.error);
  return result.matrix;
}

test("source-based S1 sizing preserves world, regional and segment margins with provenance", () => {
  const fixtureCopy = { ...fixture() } as Record<string, unknown>;
  delete fixtureCopy.geographic_observations;
  const input = sourcedRegionalModelSchema.parse(fixtureCopy);
  const matrix = expectNoError(build(fixture()));

  expect(checkMatrixConsistencyDetailed(matrix).violations).toEqual([]);
  expect(checkSegmentAxis(matrix)).toEqual([]);
  expect(matrix.anchor.total).toBe(TOTAL);
  expect(matrix.anchor.sourceDecisions).toEqual(input.sources);
  expect(matrix.sourcedRegionalModel).toEqual(input);
  const reconciliation = matrix.sourcedRegionalReconciliation;
  expect(reconciliation).toBeDefined();
  if (!reconciliation) throw new Error("Missing reconciliation");

  expect(reconciliation.world.base_usd_b).toBe(TOTAL);
  expect(reconciliation.world.forecast_usd_b).toBeCloseTo(WORLD_FORECAST, 10);
  expect(reconciliation.regions.base_sum_usd_b).toBeCloseTo(TOTAL, 10);
  expect(reconciliation.regions.forecast_sum_usd_b).toBeCloseTo(WORLD_FORECAST, 10);
  expect(reconciliation.segments.base_sum_usd_b).toBeCloseTo(TOTAL, 10);
  expect(reconciliation.segments.forecast_sum_usd_b).toBeCloseTo(WORLD_FORECAST, 10);
  expect(reconciliation.regions.matched).toBe(true);
  expect(reconciliation.segments.matched).toBe(true);

  const regionEntry = (code: string) => reconciliation.regions.entries.find((entry) => entry.code === code);
  expect(regionEntry("north")?.base_usd_b).toBeCloseTo(NORTH_BASE, 10);
  expect(regionEntry("north")?.forecast_usd_b).toBeCloseTo(NORTH_FORECAST, 10);
  expect(regionEntry("north")?.growth_cagr).toBeCloseTo(NORTH_RATE, 10);
  expect(regionEntry("south")?.growth_cagr).toBeCloseTo(SOUTH_RATE, 10);
  expect(regionEntry("rest")?.base_usd_b).toBeCloseTo(REST_BASE, 10);
  expect(regionEntry("rest")?.forecast_usd_b).toBeCloseTo(REST_FORECAST, 10);

  for (const segment of input.segments) {
    const entry = reconciliation.segments.entries.find((item) => item.code === segment.code);
    expect(entry?.base_usd_b).toBeCloseTo((TOTAL * segment.share_pct) / 100, 10);
    expect(entry?.forecast_usd_b).toBeCloseTo(
      ((TOTAL * segment.share_pct) / 100) * (1 + segment.forecast_cagr) ** PERIODS,
      10,
    );
    expect(entry?.forecast_cagr).toBeCloseTo(segment.forecast_cagr, 10);
  }

  for (const state of reconciliation.regions.entries) {
    const rowBase = Object.values(matrix.baseline2026[state.code]).reduce((sum, value) => sum + value, 0);
    const rowForecast = Object.entries(matrix.baseline2026[state.code]).reduce(
      (sum, [segment, value]) => sum + value * (1 + matrix.cagrBase[state.code][segment]) ** PERIODS,
      0,
    );
    expect(rowBase).toBeCloseTo(state.base_usd_b, 9);
    expect(rowForecast).toBeCloseTo(state.forecast_usd_b, 9);
    for (const cell of reconciliation.cells.filter((item) => item.region_code === state.code)) {
      expect(cell.provenance.kind).toBe(state.code === "rest" ? "residual_estimate" : "ras_estimate");
      expect(cell.fixed).toBe(false);
    }
  }
  for (const segment of input.segments) {
    const colBase = input.regions.reduce((sum, item) => sum + matrix.baseline2026[item.code][segment.code], 0);
    const colForecast = input.regions.reduce(
      (sum, item) =>
        sum + matrix.baseline2026[item.code][segment.code] * (1 + matrix.cagrBase[item.code][segment.code]) ** PERIODS,
      0,
    );
    expect(colBase).toBeCloseTo((TOTAL * segment.share_pct) / 100, 9);
    expect(colForecast).toBeCloseTo(((TOTAL * segment.share_pct) / 100) * (1 + segment.forecast_cagr) ** PERIODS, 9);
  }
});

test("linked regional observations override model terms and residual regions absorb the remainder", () => {
  const raw = fixture();
  raw.regions[0] = {
    ...raw.regions[0],
    forecast_terms: [term("north", 999, NORMALIZATION_YEAR)],
  } as (typeof raw.regions)[number];
  raw.regions[2] = region("rest", REST_BASE, REST_FORECAST, {
    allocation: "relative",
    residual: true,
    omitTerms: true,
  }) as (typeof raw.regions)[number];
  raw.geographic_observations = [observation()] as never;
  const matrix = expectNoError(build(raw));
  const reconciliation = matrix.sourcedRegionalReconciliation;
  if (!reconciliation) throw new Error("Missing reconciliation");
  const north = reconciliation.regions.entries.find((entry) => entry.code === "north");
  expect(north?.base_usd_b).toBeCloseTo(NORTH_BASE, 10);
  expect(north?.forecast_usd_b).toBeCloseTo(NORTH_FORECAST, 10);
  expect(north?.growth_cagr).toBeCloseTo(NORTH_RATE, 10);
  expect(north?.base_provenance.kind).toBe("direct_observation");
  expect(north?.forecast_provenance.kind).toBe("direct_observation");
  expect(north?.base_provenance.observation_ids).toEqual(["north_obs"]);
  const rest = reconciliation.regions.entries.find((entry) => entry.code === "rest");
  expect(rest?.forecast_provenance.kind).toBe("residual_estimate");
  expect(reconciliation.adjustments.some((item) => item.kind === "residual_allocation")).toBe(true);
  expect(
    reconciliation.cells.some((cell) => cell.region_code === "rest" && cell.provenance.kind === "residual_estimate"),
  ).toBe(true);
  expect(checkMatrixConsistencyDetailed(matrix).violations).toEqual([]);
});

test("observations from non-2026 years are converted with recorded provenance", () => {
  const raw = fixture();
  raw.regions[0] = {
    ...raw.regions[0],
    forecast_terms: [term("north", 999, NORMALIZATION_YEAR)],
  } as (typeof raw.regions)[number];
  raw.geographic_observations = [
    observation({
      base_year: 2025,
      base_usd_b: NORTH_BASE / (1 + NORTH_RATE),
      forecast_year: 2030,
      forecast_usd_b: NORTH_BASE * (1 + NORTH_RATE) ** 4,
    }),
  ] as never;
  // Make the observed region relative so the residual absorbs a small base difference from rounding.
  raw.regions[2] = region("rest", REST_BASE, REST_FORECAST, {
    allocation: "relative",
    residual: true,
  }) as (typeof raw.regions)[number];
  const matrix = expectNoError(build(raw));
  const reconciliation = matrix.sourcedRegionalReconciliation;
  if (!reconciliation) throw new Error("Missing reconciliation");
  const north = reconciliation.regions.entries.find((entry) => entry.code === "north");
  expect(north?.base_usd_b).toBeCloseTo(NORTH_BASE, 8);
  expect(north?.forecast_usd_b).toBeCloseTo(NORTH_FORECAST, 8);
  expect(north?.base_provenance.kind).toBe("converted_observation");
  expect(north?.forecast_provenance.kind).toBe("converted_observation");
  expect(north?.base_provenance.note).toContain("2025");
});

test("direct cross-cell observations are fixed and only the remaining matrix is balanced", () => {
  const raw = fixture();
  raw.geographic_observations = [
    observation({
      id: "north_gen_obs",
      segment_code: "gen",
      base_usd_b: 25,
      forecast_usd_b: 45,
      reported_cagr: undefined,
    }),
  ] as never;
  const matrix = expectNoError(build(raw));
  const reconciliation = matrix.sourcedRegionalReconciliation;
  if (!reconciliation) throw new Error("Missing reconciliation");
  const cell = reconciliation.cells.find((item) => item.region_code === "north" && item.segment_code === "gen");
  expect(cell?.fixed).toBe(true);
  expect(cell?.base_usd_b).toBeCloseTo(25, 10);
  expect(cell?.forecast_usd_b).toBeCloseTo(45, 10);
  expect(cell?.provenance.kind).toBe("direct_observation");
  expect(reconciliation.cells.filter((item) => item.fixed)).toHaveLength(1);
  expect(checkMatrixConsistencyDetailed(matrix).violations).toEqual([]);
  expect(reconciliation.regions.entries.find((entry) => entry.code === "north")?.base_usd_b).toBeCloseTo(NORTH_BASE, 9);
  expect(reconciliation.regions.entries.find((entry) => entry.code === "north")?.forecast_usd_b).toBeCloseTo(
    NORTH_FORECAST,
    9,
  );
});

test("conflicting or non-comparable linked observations fail with explicit errors", () => {
  const conflicting = fixture();
  conflicting.geographic_observations = [
    observation(),
    observation({ id: "north_obs_2", base_usd_b: 41, reported_cagr: undefined }),
  ] as never;
  const conflictResult = build(conflicting);
  expect("error" in conflictResult && conflictResult.error).toContain("conflicting linked observations");

  const badDefinition = fixture();
  badDefinition.geographic_observations = [observation({ market_definition: "Consumer electronics" })] as never;
  const definitionResult = build(badDefinition);
  expect("error" in definitionResult && definitionResult.error).toContain(
    "is not comparable to the linked source scope",
  );

  const missingDefinition = fixture();
  missingDefinition.geographic_observations = [observation({ market_definition: undefined })] as never;
  const missingResult = build(missingDefinition);
  expect("error" in missingResult && missingResult.error).toContain("market_definition");

  const excluded = fixture();
  excluded.geographic_observations = [observation({ source_key: "excluded_source" })] as never;
  const excludedResult = build(excluded);
  expect("error" in excludedResult && excludedResult.error).toContain("excluded");

  const conflictGroup = fixture();
  conflictGroup.geographic_observations = [observation({ conflict_group: "north_totals" })] as never;
  const groupResult = build(conflictGroup);
  expect("error" in groupResult && groupResult.error).toContain("conflict group");
});

test("world and segment totals reconcile as SSOT and mismatches return explicit errors", () => {
  const worldMismatch = fixture();
  worldMismatch.world_forecast_usd_b = WORLD_FORECAST + 10;
  const worldResult = build(worldMismatch);
  expect("error" in worldResult && worldResult.error).toContain("World forecast total");

  const segmentMismatch = fixture();
  segmentMismatch.segments[1] = { ...segmentMismatch.segments[1], forecast_cagr: 0.2 };
  const segmentResult = build(segmentMismatch);
  expect("error" in segmentResult && segmentResult.error).toContain("Segment forecasts");

  const segmentProxy = fixture();
  segmentProxy.segments[1] = { ...segmentProxy.segments[1], forecast_cagr: 0.2 };
  segmentProxy.segment_forecast_basis = {
    kind: "sourced_proxy",
    source_keys: ["detail"],
    rationale: "Proxy sample.",
  };
  const proxyMatrix = expectNoError(build(segmentProxy));
  expect(
    proxyMatrix.sourcedRegionalReconciliation?.adjustments.some((item) => item.kind === "proxy_segment_normalization"),
  ).toBe(true);
  expect(proxyMatrix.sourcedRegionalReconciliation?.segments.forecast_sum_usd_b).toBeCloseTo(WORLD_FORECAST, 9);

  const regionMismatch = fixture();
  regionMismatch.regions[0] = {
    ...regionMismatch.regions[0],
    forecast_terms: [term("north", NORTH_FORECAST + 10, NORMALIZATION_YEAR)],
  } as (typeof regionMismatch.regions)[number];
  const regionResult = build(regionMismatch);
  expect("error" in regionResult && regionResult.error).toContain("Regional forecasts");
});

test("tolerance-level differences are recorded as explicit adjustments", () => {
  const raw = fixture();
  raw.regions[2] = {
    ...raw.regions[2],
    forecast_terms: [term("rest", REST_FORECAST + 0.05, NORMALIZATION_YEAR)],
  } as (typeof raw.regions)[number];
  const matrix = expectNoError(build(raw));
  const reconciliation = matrix.sourcedRegionalReconciliation;
  if (!reconciliation) throw new Error("Missing reconciliation");
  expect(reconciliation.adjustments.some((item) => item.kind === "tolerance_adjustment")).toBe(true);
  expect(reconciliation.segments.forecast_sum_usd_b).toBeCloseTo(WORLD_FORECAST, 9);
  expect(reconciliation.regions.forecast_sum_usd_b).toBeCloseTo(WORLD_FORECAST, 9);
});

test("negative residuals, structural zeros and invalid forecast mix priors are rejected", () => {
  const negativeRaw = fixture();
  negativeRaw.geographic_observations = [
    observation({
      id: "north_gen_obs",
      segment_code: "gen",
      base_usd_b: 41,
      forecast_usd_b: 45,
      reported_cagr: undefined,
    }),
  ] as never;
  const negative = build(negativeRaw);
  expect("error" in negative && negative.error).toContain("Negative residual margin");

  const zeroRaw = fixture();
  zeroRaw.geographic_observations = [
    observation({
      id: "north_gen_obs",
      segment_code: "gen",
      base_usd_b: NORTH_BASE,
      forecast_usd_b: NORTH_FORECAST,
      reported_cagr: undefined,
    }),
  ] as never;
  const zero = build(zeroRaw);
  expect("error" in zero && zero.error).toContain("Structural zero margin");

  const badPrior = fixture();
  badPrior.regions[0] = {
    ...badPrior.regions[0],
    forecast_mix_priors: [
      {
        segment_code: "gen",
        share_pct: 50,
        source_key: "north",
        year: 2030,
        rationale: "Wrong year.",
      },
    ],
  } as never;
  const prior = build(badPrior);
  expect("error" in prior && prior.error).toContain("Forecast mix priors");

  const goodPrior = fixture();
  goodPrior.regions[0] = {
    ...goodPrior.regions[0],
    forecast_mix_priors: [
      {
        segment_code: "gen",
        share_pct: 50,
        source_key: "north",
        year: NORMALIZATION_YEAR,
        basis: "derived",
        rationale: "Forecast segment prior.",
      },
    ],
  } as never;
  const priorMatrix = expectNoError(build(goodPrior));
  expect(
    priorMatrix.sourcedRegionalReconciliation?.regions.entries.find((entry) => entry.code === "north")?.forecast_usd_b,
  ).toBeCloseTo(NORTH_FORECAST, 9);
});
