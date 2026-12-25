// Market-sizing derivation — the ONE implementation of the arithmetic that
// turns a matrix's INPUTS (anchor total, region weights, segment mix, per-cell
// CAGR) into every number the matrix stores (design 2026-12-12-s1-consistency
// §5.1, 결정 4).
//
// Why this module exists: the derivation used to be inline inside
// `runSizingPipeline` (normalization + cell derivation + the k/residual
// reconciliation + the step-5 rollup). The correction path (§5.2) has to
// reproduce exactly the same numbers from the same inputs, and "two
// implementations of the same quantity" is the defect class this design
// removes. So both callers call these functions — pure, deterministic, no LLM,
// no I/O, no randomness, no clock.
//
// Contract notes:
//  - Cells are derived from the EXACT unrounded normalized weight/mix
//    (Σŵ = 1, Σ_j m̂_ij = 1), so the pre-rounding cell sum is exactly the
//    anchor; the stored weights/mixes are the 3dp-folded percent values that
//    the allocation table shows. The gate's REGION_SHARE tolerance accounts
//    for the difference between the two (market-sizing.ts regionShareTolerancePct).
//  - The stored weights/mixes are left untouched when the raw sum is exactly
//    100 (the pipeline's long-standing rule) and 3dp-rounded otherwise. The
//    folded table then gets the same residual pass the cells get, so the
//    STORED percent table sums to exactly 100.000 on the 3dp grid
//    (`reconcileExactPercentSum`, design 2026-12-12-s1-consistency §10.7): a
//    per-value round3 leaves up to ±n×0.0005 of residue, and a stored 100.001
//    is a number a person reads off the allocation table.
//  - `deriveMatrix` ends with the same two-pass anchor reconciliation the
//    pipeline always ran (k pass then the 0.001B grid residual pass), so the
//    caller stores exactly what the pipeline would have stored.

import { cagrLegs, type CagrLegSeries, type CagrPeriodPoint } from "./cagr-legs.ts";

export const CAGR_FALLBACK = 0.05;
export const CAGR_MIN = 0;
export const CAGR_MAX = 0.25;

/** The matrix stores weights, mixes and cells folded to 3 decimal places. */
export const round3 = (v: number): number => Math.round(v * 1000) / 1000;

/** A CAGR fraction as the stored percent with 1 decimal (bottomUpCagr, ourCagrPct). */
export const toCagrPct = (fraction: number): number => Math.round(fraction * 1000) / 10;

/**
 * 잔여 패스 — 3자리 격자 위에서 벡터 합을 정확히 `totalPercent`로 맞춘다
 * (design 2026-12-12-s1-consistency §10.7). 셀 쪽 `reconcileDerivedCells`의 잔여
 * 패스와 같은 규율이다: 정수 격자(0.001) 단위로만 움직이고, 부호 있는 잔여를
 * **가장 큰 값들부터 한 칸씩** 얹는다(동률이면 앞 인덱스), 뺄 때 0인 칸은 후보에서
 * 뺀다 — 음수 금지. 한 값에 잔여를 몰아넣지 않고 후보마다 한 칸씩 나누므로, 저장
 * 값 하나가 정확한 정규화값에서 벗어나는 양은 반올림 0.0005 + 한 칸 0.001뿐이다.
 * 값 하나씩 round3하면 합이 ±n×0.0005만큼 어긋날 수 있고, 권역 가중치 4~5개에서
 * 실제로 100.001이 나온다(반올림이 전부 위로 간 경우).
 *
 * 셀 패스와 다른 점 하나: 셀은 같은 값을 가진 칸을 한 묶음으로 움직여야 퇴화
 * 판정과 어긋나지 않지만(그래서 그 함수는 묶음 규칙을 따로 갖는다), 가중치·믹스
 * 표는 값이 서로 같아도 함께 움직일 이유가 없다 — 한 칸씩 가장 큰 값들에 나눠
 * 주는 쪽이 정확한 정규화값에서 벗어나는 폭을 최소로 유지한다.
 *
 * 멱등: 이미 격자 위에서 합이 맞으면 정수를 그대로 되돌리므로 두 번째 실행은
 * 아무것도 바꾸지 않는다. 유한하지 않은 값이 하나라도 있으면 손대지 않고 그대로
 * 돌려준다(0으로 나눈 구조를 잔여로 덮지 않는다).
 */
export function reconcileExactPercentSum(values: ReadonlyArray<number>, totalPercent = 100): number[] {
  const units = values.map((v) => Math.round(v * 1000));
  if (!units.every((u) => Number.isFinite(u)) || !Number.isFinite(totalPercent)) return [...values];
  const target = Math.round(totalPercent * 1000);
  let residual = target - units.reduce((a, b) => a + b, 0);
  while (residual !== 0) {
    const step = Math.sign(residual);
    // 매 라운드 후보를 다시 정렬한다 — 한 칸 올린 값은 다음 라운드에 다시 후보가
    // 되므로 잔여가 크면 큰 값들이 번갈아 움직인다(가장 큰 값이 여럿이면 앞
    // 인덱스부터). 뺄 때 0인 칸은 후보가 아니다.
    const order = units
      .map((u, i) => ({ u, i }))
      .filter(({ u }) => step > 0 || u > 0)
      .sort((a, b) => b.u - a.u || a.i - b.i);
    if (!order.length) break;
    const take = Math.min(order.length, Math.abs(residual));
    for (const { i } of order.slice(0, take)) units[i] += step;
    residual -= step * take;
  }
  return units.map((u) => u / 1000);
}

export interface DerivationRegionInput {
  code: string;
  /** Raw region weight in percent (LLM output or a person's correction). */
  weight: number;
  /** Raw segment mix in percent, keyed by segment code. */
  mix: Record<string, number>;
}

export interface DerivedStructure {
  /** Sum of the raw weights — the normalization divisor. */
  rawWeightSum: number;
  /** Exact normalized weight (fraction of 1) — the cell-derivation input. */
  normalizedWeight: Record<string, number>;
  /** Exact normalized mix per region (fractions of 1). */
  normalizedMix: Record<string, Record<string, number>>;
  /** Stored region weight in percent (unchanged when the raw sum is 100, else round3 + residual pass). */
  storedWeight: Record<string, number>;
  /** Stored segment mix in percent per region (same fold + residual pass per region). */
  storedMix: Record<string, Record<string, number>>;
}

/**
 * Normalize region weights and segment mixes (design 2026-12-12-s1-consistency
 * §5.1 step 1). Extracted verbatim from the pipeline's step-3 block: the exact
 * normalized values feed the cell derivation, the folded percent values are what
 * gets stored and shown — and the folded table then goes through the residual
 * pass so the stored table sums to exactly 100.000 (design §10.7).
 */
export function deriveStructure(
  regions: ReadonlyArray<DerivationRegionInput>,
  segmentCodes: ReadonlyArray<string>,
): DerivedStructure {
  const rawWeightSum = regions.reduce((a, r) => a + r.weight, 0);
  const out: DerivedStructure = {
    rawWeightSum,
    normalizedWeight: {},
    normalizedMix: {},
    storedWeight: {},
    storedMix: {},
  };
  for (const r of regions) {
    const w = r.weight / rawWeightSum;
    const mSum = segmentCodes.reduce((a, seg) => a + (r.mix[seg] ?? 0), 0);
    const m: Record<string, number> = {};
    for (const seg of segmentCodes) m[seg] = (r.mix[seg] ?? 0) / mSum;
    out.normalizedWeight[r.code] = w;
    out.normalizedMix[r.code] = m;
    out.storedWeight[r.code] = rawWeightSum === 100 ? r.weight : round3(w * 100);
    // 믹스도 같은 접기·같은 노출이다 — 권역 하나의 믹스 값들도 각자 3자리로
    // 접히므로 합이 100.001이 될 수 있다(가중치와 동일한 결함 클래스).
    const foldedMix = segmentCodes.map((seg) => (mSum === 100 ? (r.mix[seg] ?? 0) : round3(m[seg] * 100)));
    const reconciledMix = mSum === 100 ? foldedMix : reconcileExactPercentSum(foldedMix);
    out.storedMix[r.code] = {};
    for (const [i, seg] of segmentCodes.entries()) out.storedMix[r.code][seg] = reconciledMix[i];
  }
  // 저장 가중치의 잔여 패스 — 저장 표의 합을 3자리 격자 위에서 정확히 100.000으로
  // 맞춘다. 원문 합이 정확히 100인 입력은 위에서 원값 그대로 저장됐고(오래된 규칙),
  // 그 합은 이미 100이라 이 패스가 할 일이 없다 — 바이트 동일 출력이 유지된다.
  if (rawWeightSum !== 100) {
    const codes = regions.map((r) => r.code);
    const folded = reconcileExactPercentSum(codes.map((code) => out.storedWeight[code]));
    for (const [i, code] of codes.entries()) out.storedWeight[code] = folded[i];
  }
  return out;
}

export interface DerivedCells {
  /** Derived baseline cells ($B), 3dp-rounded, BEFORE the anchor reconciliation pass. */
  baseline2026: Record<string, Record<string, number>>;
  cagrBase: Record<string, Record<string, number>>;
  /** Regions whose valueOrigin must read "fallback" (structure fallback OR a missing CAGR cell). */
  cagrFallbackRegions: string[];
}

/**
 * Derive the baseline cells and the CAGR table from the exact normalized
 * structure (§5.1 step 1). `b̂_ij = anchor × ŵ_i × m̂_ij`; a CAGR cell absent
 * from `cagrInput` falls back to 0.05 and is clamped to [0, 0.25] otherwise
 * (design §4.6 — a malformed cell is treated as missing by the reader, so it
 * arrives here as absent).
 */
export function deriveCells(input: {
  anchorTotal: number;
  structure: DerivedStructure;
  segmentCodes: ReadonlyArray<string>;
  cagrInput?: Record<string, Record<string, number>>;
}): DerivedCells {
  const { anchorTotal, structure, segmentCodes } = input;
  const cagrInput = input.cagrInput ?? {};
  const baseline2026: Record<string, Record<string, number>> = {};
  const cagrBase: Record<string, Record<string, number>> = {};
  const cagrFallbackRegions: string[] = [];
  for (const code of Object.keys(structure.normalizedWeight)) {
    const m = structure.normalizedMix[code] ?? {};
    baseline2026[code] = {};
    cagrBase[code] = {};
    let fellBack = false;
    for (const seg of segmentCodes) {
      baseline2026[code][seg] = round3(anchorTotal * (structure.normalizedWeight[code] ?? 0) * (m[seg] ?? 0));
      const raw = cagrInput[code]?.[seg];
      if (raw === undefined) fellBack = true;
      cagrBase[code][seg] = Math.min(CAGR_MAX, Math.max(CAGR_MIN, raw ?? CAGR_FALLBACK));
    }
    if (fellBack) cagrFallbackRegions.push(code);
  }
  return { baseline2026, cagrBase, cagrFallbackRegions };
}

/** 유도 기준선 셀(dollars, B)의 최종 앵커 정합 결과 — 저장 노트가 그대로 말하는 기계적 사실. */
export interface DerivedCellReconcile {
  /** 라운딩 재정합 배율(anchorTotal / 라운딩 전 합). 합이 0이면 실행되지 않아 null. */
  k: number | null;
  /** k 패스 뒤 0.001B 격자 단위로 옮긴 칸 수(잔여 분배량). */
  residualUnits: number;
  /** 저장 합계가 0.001B 격자 위에서 앵커와 같은가(격자 밖 앵커·합 0이면 false — 앵커를
   *  가장 가까운 격자점으로 반올림해 맞춘 경우는 정합으로 세지 않는다). */
  exact: boolean;
  /** 최종 저장 합계(B). */
  storedTotal: number;
  /** 잔여 패스 **앞**(k 패스 뒤)의 셀 값 — 저장 셀과 같은 권역·세그먼트 키를 가진다.
   *  퇴화 판정(markDegenerateRegions)의 입력: 정규화와 k 패스 뒤 같았던 권역은 잔여
   *  분배로 저장 값이 갈려도 퇴화로 읽혀야 한다. 두 패스 미실행(합 0)이면 null. */
  preResidualBaseline: Record<string, Record<string, number>> | null;
}

// 유도 기준선의 최종 앵커 정합 (design 2026-12-12-step3-4-reconciliation). 두 패스다.
// 1) 라운딩 재정합 k — 3자리 라운딩이 저장 합계를 앵커에서 밀 때 그 비율로 한 번
//    곱한 뒤 다시 3자리로 접는다. 곱하고 접는 한 패스만으로는 합이 앵커와 같아지지
//    않는다(각 셀이 독자적으로 반올림되므로 잔여가 남는다) — k는 스케일 보정이
//    아니라 라운딩 드리프트의 상한일 뿐이다.
// 2) 잔여 패스 — 격자 단위(0.001B)로 residual = round(앵커×1000) − Σ셀을 세고,
//    가장 큰 셀부터 칸당 1격자씩 더하거나(빼거나) 하여 합이 격자 위에서 앵커와
//    같아질 때까지 맞춘다. 셀을 음수로 만들지 않는다. 동일한 값을 가진 셀들은 한
//    묶음으로 함께 움직인다(묶음 크기 ≤ |residual|인 가장 큰 묶음). 그런 묶음이
//    없으면(잔여가 모든 묶음 크기보다 작으면) 가장 작은 묶음의 앞쪽 셀만 움직인다
//    — 정수 격자에서 동등을 전부 보존할 수 없는 경우며, 옮긴 칸 수가 노트에
//    밝혀진다. 균등 가중치에서는 이쪽이 흔한 경우다(동률 묶음이 잔여보다 크다).
//    따라서 퇴화(권역 간 동등)는 저장 셀이 아니라 잔여 패스 앞의 값
//    (preResidualBaseline)으로 판정한다 — 저장 셀의 합은 앵커와 격자 위에서 같다.
// 합이 0이면(모든 셀이 격자 해상도 미만) 두 패스 모두 실행하지 않는다 — 만들어지지
// 않은 구조를 앵커로 끌어 맞추는 것은 날조다. 격자 위에서 표현할 수 없는 앵커는
// exact = false로 돌아가고, 노트는 정합을 주장하지 않는다.
//
// Moved here from market-sizing-pipeline.ts (design 2026-12-12-s1-consistency
// §5.1 step 2) unchanged; the pipeline re-exports it so existing importers and
// tests keep working.
export function reconcileDerivedCells(
  baseline: Record<string, Record<string, number>>,
  anchorTotal: number,
): DerivedCellReconcile {
  const rowCodes = Object.keys(baseline);
  const segCodesByRow = rowCodes.map((r) => Object.keys(baseline[r]));
  const preSum = rowCodes.reduce((a, r, i) => a + segCodesByRow[i].reduce((b, s) => b + baseline[r][s], 0), 0);
  if (!(preSum > 0)) return { k: null, residualUnits: 0, exact: false, storedTotal: 0, preResidualBaseline: null };
  const k = anchorTotal / preSum;
  const grid = rowCodes.map((r, i) => segCodesByRow[i].map((s) => Math.round(baseline[r][s] * k * 1000)));
  const target = Math.round(anchorTotal * 1000);
  const anchorOnGrid = Math.abs(anchorTotal * 1000 - target) < 1e-6;
  const kGrid = grid.map((row) => [...row]); // k 패스 직후 스냅샷 — 퇴화 판정 입력
  let residual = target - grid.reduce((a, row) => a + row.reduce((x, y) => x + y, 0), 0);
  let residualUnits = 0;
  while (residual !== 0) {
    const step = Math.sign(residual);
    const groups = new Map<number, Array<[number, number]>>();
    for (const [i, row] of grid.entries()) {
      for (const [j, g] of row.entries()) {
        const cells = groups.get(g);
        if (cells) cells.push([i, j]);
        else groups.set(g, [[i, j]]);
      }
    }
    const byValueDesc = [...groups.entries()]
      .filter(([value]) => step > 0 || value > 0) // 뺄 때는 0 셀을 후보에서 뺀다 — 음수 셀 금지
      .sort((a, b) => b[0] - a[0]);
    if (!byValueDesc.length) break;
    const smallest = [...byValueDesc].sort((a, b) => a[1].length - b[1].length)[0];
    const group = byValueDesc.find(([, cells]) => cells.length <= Math.abs(residual)) ?? smallest;
    const take = Math.min(group[1].length, Math.abs(residual));
    for (const [i, j] of group[1].slice(0, take)) grid[i][j] += step;
    residual -= step * take;
    residualUnits += take;
  }
  for (const [i, r] of rowCodes.entries()) {
    for (const [j, s] of segCodesByRow[i].entries()) baseline[r][s] = grid[i][j] / 1000;
  }
  const storedTotal = grid.reduce((a, row) => a + row.reduce((x, y) => x + y, 0), 0) / 1000;
  const preResidualBaseline: Record<string, Record<string, number>> = {};
  for (const [i, r] of rowCodes.entries()) {
    preResidualBaseline[r] = {};
    for (const [j, s] of segCodesByRow[i].entries()) preResidualBaseline[r][s] = kGrid[i][j] / 1000;
  }
  return { k, residualUnits, exact: anchorOnGrid && residual === 0, storedTotal, preResidualBaseline };
}

export interface DerivedMatrix {
  structure: DerivedStructure;
  /** Stored baseline cells ($B) — derivation + both reconciliation passes. */
  baseline2026: Record<string, Record<string, number>>;
  cagrBase: Record<string, Record<string, number>>;
  cagrFallbackRegions: string[];
  reconcile: DerivedCellReconcile;
}

/**
 * The single derivation entry point (§5.1 steps 1–2): inputs in, matrix numbers
 * out. `runSizingPipeline` and the correction path both call this.
 */
export function deriveMatrix(input: {
  anchorTotal: number;
  regions: ReadonlyArray<DerivationRegionInput>;
  segmentCodes: ReadonlyArray<string>;
  cagrInput?: Record<string, Record<string, number>>;
}): DerivedMatrix {
  const structure = deriveStructure(input.regions, input.segmentCodes);
  const cells = deriveCells({
    anchorTotal: input.anchorTotal,
    structure,
    segmentCodes: input.segmentCodes,
    cagrInput: input.cagrInput,
  });
  const reconcile = reconcileDerivedCells(cells.baseline2026, input.anchorTotal);
  return {
    structure,
    baseline2026: cells.baseline2026,
    cagrBase: cells.cagrBase,
    cagrFallbackRegions: cells.cagrFallbackRegions,
    reconcile,
  };
}

/**
 * Σ_ij b_ij (1 + c_ij)^yearIndex — the matrix's own projection (§5.3a
 * `externalForecast.ourMarketSize` / `calibration.ourSize` arithmetic).
 * A missing cell contributes 0 instead of propagating NaN.
 */
export function projectedTotal(
  baseline2026: Record<string, Record<string, number>>,
  cagrBase: Record<string, Record<string, number>>,
  regionCodes: ReadonlyArray<string>,
  segmentCodes: ReadonlyArray<string>,
  yearIndex: number,
): number {
  return regionCodes.reduce(
    (a, r) =>
      a +
      segmentCodes.reduce((b, s) => b + (baseline2026[r]?.[s] ?? 0) * (1 + (cagrBase[r]?.[s] ?? 0)) ** yearIndex, 0),
    0,
  );
}

/**
 * The composite path as period-labelled points: the anchor is year 0 (the same
 * denominator `rollupCagr` has always used), each later year is `projectedTotal`.
 * Feeding this to `cagrLegs` is what makes the composite CAGR leg-aware
 * (design 2026-12-13-cagr-leg-segmentation §5.3.2): cells are clamped to
 * [0, 0.25] today so the path is monotone, but a cell table carrying a negative
 * rate (legacy or hand-entered) can reverse, and a single endpoint CAGR would
 * then average across the reversal.
 */
export function compositePathPoints(
  anchorTotal: number,
  baseline2026: Record<string, Record<string, number>>,
  cagrBase: Record<string, Record<string, number>>,
  regionCodes: ReadonlyArray<string>,
  segmentCodes: ReadonlyArray<string>,
  yearIndex = 4,
  baseYear = 2026,
): CagrPeriodPoint[] {
  const points: CagrPeriodPoint[] = [{ period: String(baseYear), value: anchorTotal }];
  for (let i = 1; i <= yearIndex; i++) {
    points.push({
      period: String(baseYear + i),
      value: projectedTotal(baseline2026, cagrBase, regionCodes, segmentCodes, i),
    });
  }
  return points;
}

/** The composite path's leg series — the evidence behind `rollupCagr`'s single number. */
export function rollupCagrLegs(
  anchorTotal: number,
  baseline2026: Record<string, Record<string, number>>,
  cagrBase: Record<string, Record<string, number>>,
  regionCodes: ReadonlyArray<string>,
  segmentCodes: ReadonlyArray<string>,
  yearIndex = 4,
): CagrLegSeries {
  return cagrLegs(compositePathPoints(anchorTotal, baseline2026, cagrBase, regionCodes, segmentCodes, yearIndex));
}

/**
 * Bottom-up CAGR (fraction) of the matrix's own projection against the anchor:
 * (projected / anchor)^(1/yearIndex) − 1 — the stored `consistency.bottomUpCagr`
 * input (§5.3a).
 *
 * Leg-aware (§5.3.2): the number comes from the composite path's legs. A
 * monotone path has one leg and this returns exactly the pre-change value. A
 * reversal yields `headline: null` (design D7 — no reversal-spanning average),
 * and because `SizingMatrix.consistency.bottomUpCagr` is a required number, the
 * honest single number in that slot is the LAST leg's rate — the same
 * last-leg rule §4.2 applies to the rubric. `rollupCagrLegs` carries the legs
 * themselves for any caller that wants to report both.
 */
export function cagrNumberFromLegs(legs: CagrLegSeries): number {
  if (legs.status === "single_trend") return legs.headline ?? Number.NaN;
  const lastComputable = [...legs.legs].reverse().find((leg) => leg.cagr !== null);
  return lastComputable?.cagr ?? Number.NaN;
}

export function rollupCagr(
  anchorTotal: number,
  baseline2026: Record<string, Record<string, number>>,
  cagrBase: Record<string, Record<string, number>>,
  regionCodes: ReadonlyArray<string>,
  segmentCodes: ReadonlyArray<string>,
  yearIndex = 4,
): number {
  return cagrNumberFromLegs(rollupCagrLegs(anchorTotal, baseline2026, cagrBase, regionCodes, segmentCodes, yearIndex));
}

/**
 * The additive stored fields that make a reversed composite self-describing
 * (design 2026-12-13-cagr-leg-segmentation §3.4.2): `bottomUpCagr` alone is one
 * leg of a broken path, so the basis, the break year and the legs are stored
 * beside it rather than left to be guessed.
 */
export function storedCagrFields(legs: CagrLegSeries): {
  bottomUpCagrBasis: "single" | "last_leg";
  bottomUpCagrBreakPeriod?: string;
  bottomUpCagrLegs?: Array<{ fromPeriod: string; toPeriod: string; cagrPct: number | null }>;
} {
  if (legs.status !== "one_break") return { bottomUpCagrBasis: "single" };
  return {
    bottomUpCagrBasis: "last_leg",
    ...(legs.breakPeriod ? { bottomUpCagrBreakPeriod: legs.breakPeriod } : {}),
    bottomUpCagrLegs: legs.legs.map((leg) => ({
      fromPeriod: leg.fromPeriod,
      toPeriod: leg.toPeriod,
      // Same 1dp percent the stored `bottomUpCagr` uses (toCagrPct).
      cagrPct: leg.cagr === null ? null : Math.round(leg.cagr * 1000) / 10,
    })),
  };
}

/**
 * `scope.regions` — the analysis's declared region scope is the positive-weight
 * filter (ADR-0179/ADR-0181; §5.3a lists it as weight-dependent).
 */
export function positiveWeightRegions(regions: ReadonlyArray<{ code: string; weight: number }>): string[] {
  return regions.filter((r) => (r.weight ?? 0) > 0).map((r) => r.code);
}
