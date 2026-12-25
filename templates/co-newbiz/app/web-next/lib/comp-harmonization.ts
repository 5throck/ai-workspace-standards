// @version 2.0.0
/**
 * comp-harmonization — ADR-0027 upward-bias floor for the comp-parity surface
 * (`POST /api/projects/[id]/comp-parity`, hr-integration-agent, B9).
 *
 * 2.0.0 (2026-12-12, design `2026-12-12-comp-parity-cost-direction-design`): the
 * cost is a FULL-POPULATION figure and takes per-side headcounts. The single
 * `headcount` parameter of 1.0.0 is retired — see "why the break" below.
 *
 * Two DIFFERENT questions share one `comp_benchmark` row and must not be
 * confused:
 *
 * 1. `gapPct` — a signed, informational comparison of the two medians
 *    (positive = the acquirer pays more). It is a metric, not money, and it
 *    may be negative.
 * 2. `annualCostDelta` — a COST, never a saving. It answers "what does
 *    harmonizing this job family/grade cost per year, for both populations, at
 *    the post-integration floor?" Korean labor law (근로기준법 §94,
 *    unfavorable-change-to-employment-rules restrictions) prevents lowering
 *    compensation after integration regardless of direction, so ADR-0027 fixes
 *    the floor at `max(targetMedian, acquirerMedian)` — whichever side is
 *    higher — in BOTH comparison directions, and the skill states the same rule
 *    (`skills/compensation-harmonization-analysis` step 5: "a scenario where
 *    harmonization nets to a cost decrease indicates a modeling error").
 *
 * The delta is the day-one annual uplift over BOTH sides' current run-rates at
 * that floor:
 *
 *     delta = (floor − acquirer_median) × acquirerHeadcount
 *           + (floor − target_median)  × targetHeadcount
 *
 * Both terms are individually ≥ 0 by construction (the floor is ≥ each median),
 * so no clamp is needed — the 1.0.0 clamp existed only to mask the wrong-side
 * multiplication described below. Because `floor = max(target, acquirer)`,
 * exactly one term is non-zero and the formula reduces to
 * `(floor − lower median) × the lower-paid side's headcount`.
 *
 * The acquiree-only reading `max(acquirer − target, 0) × targetHeadcount` is the
 * special case `acquirerHeadcount = 0`: a row that models only the acquiree
 * population. It is the documented interpretation of the older single-headcount
 * intent (and the interpretation migration 0207 applied to legacy rows), not the
 * default.
 *
 * Why the break (1.0.0 was wrong, not merely narrow): 1.0.0 computed
 * `max(0, max(target, acquirer) − acquirer) × headcount`, whose `× headcount`
 * silently assumed the acquirer's population because that is the side it
 * multiplied. With `acquirer > target` — the classic M&A harmonization case —
 * the expression is identically 0, so ADR-0027's verification rule ("both a
 * target-higher and an acquirer-higher input case each raise the modeled labor
 * cost") is UNSATISFIABLE in that shape: half the input space can never pass,
 * and no test can catch the defect from inside it. The shape itself was the
 * defect; hence a breaking signature rather than a third scalar argument.
 *
 * Period basis (D9, hr-integration-agent ruling 2026-12-12): the median inputs
 * are ANNUAL SALARY (연봉, KRW/yr), never monthly. `annual_cost_delta` and
 * `harmonizedAnnualLaborCost` are annual figures by construction of their
 * inputs — a monthly-sourced median understates the harmonization cost 12×.
 *
 * `harmonizedAnnualLaborCost()` exposes the floor cost itself, which is the
 * quantity ADR-0027's verification rule speaks about: in either direction the
 * harmonized cost sits at or above both sides' current run-rates and strictly
 * above the naive-average model whenever the medians differ.
 */

/** ADR-0027 post-integration floor: whichever side pays more, per job family/grade. */
export function harmonizationFloor(targetMedian: number, acquirerMedian: number): number {
  return Math.max(targetMedian, acquirerMedian);
}

/**
 * Modeled annual labor cost at the harmonization floor for the FULL population:
 * `floor × (acquirerHeadcount + targetHeadcount)`.
 */
export function harmonizedAnnualLaborCost(
  targetMedian: number,
  acquirerMedian: number,
  acquirerHeadcount: number,
  targetHeadcount: number,
): number {
  return Math.round(harmonizationFloor(targetMedian, acquirerMedian) * (acquirerHeadcount + targetHeadcount));
}

/**
 * Per-side annual uplift at the ADR-0027 floor. Exactly one side is non-zero
 * whenever the medians differ (the lower-paid side is raised to the floor; the
 * higher-paid side already sits there). Exposed so a UI can show which
 * population the cost belongs to.
 */
export function harmonizationUpliftBySide(
  targetMedian: number,
  acquirerMedian: number,
  acquirerHeadcount: number,
  targetHeadcount: number,
): { acquirerUplift: number; targetUplift: number } {
  const floor = harmonizationFloor(targetMedian, acquirerMedian);
  return {
    acquirerUplift: Math.round((floor - acquirerMedian) * acquirerHeadcount),
    targetUplift: Math.round((floor - targetMedian) * targetHeadcount),
  };
}

/**
 * Annual harmonization cost for the full population, above both sides' current
 * run-rates at the ADR-0027 floor. Never negative and never a saving: both
 * terms are ≥ 0 by construction of the floor, so there is nothing to clamp.
 *
 * Identity pinned by the tests:
 *   delta = harmonizedAnnualLaborCost(...)
 *         − (acquirerMedian × acquirerHeadcount + targetMedian × targetHeadcount)
 */
export function harmonizationAnnualCostDelta(
  targetMedian: number,
  acquirerMedian: number,
  acquirerHeadcount: number,
  targetHeadcount: number,
): number {
  const { acquirerUplift, targetUplift } = harmonizationUpliftBySide(
    targetMedian,
    acquirerMedian,
    acquirerHeadcount,
    targetHeadcount,
  );
  return acquirerUplift + targetUplift;
}

/**
 * Signed median gap in percentage points (2 decimals), positive when the
 * acquirer pays more. Comparison metric only — see the header on the two
 * questions; never feed this into the cost line.
 */
export function compMedianGapPct(targetMedian: number, acquirerMedian: number): number {
  if (!(acquirerMedian > 0)) return 0;
  return Math.round(((acquirerMedian - targetMedian) / acquirerMedian) * 10_000) / 100;
}
