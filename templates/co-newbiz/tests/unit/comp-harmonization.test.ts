// comp-harmonization (ADR-0027 upward-bias floor, T-20261209-002; design
// 2026-12-12-comp-parity-cost-direction-design) — the two-direction sign test
// the ADR makes mandatory, now expressible: the cost is a FULL-POPULATION
// figure over per-side headcounts, so a target-higher case and an acquirer-higher
// case must EACH raise the modeled cost. The 1.0.0 shape could not do this — with
// one scalar headcount its delta was identically 0 whenever the acquirer paid
// more — so the pins below replace the old inverted ones.
// DB path (POST comp-parity) is covered in s9-depth-routes.test.ts.
import { describe, expect, test } from "bun:test";
import {
  compMedianGapPct,
  harmonizationAnnualCostDelta,
  harmonizationFloor,
  harmonizationUpliftBySide,
  harmonizedAnnualLaborCost,
} from "../../app/web-next/lib/comp-harmonization.ts";

const M = 1_000_000;

describe("ADR-0027 floor — whichever side is higher", () => {
  test("target higher, acquirer higher, and equal medians all resolve to max()", () => {
    expect(harmonizationFloor(85 * M, 78 * M)).toBe(85 * M);
    expect(harmonizationFloor(70 * M, 78 * M)).toBe(78 * M);
    expect(harmonizationFloor(80 * M, 80 * M)).toBe(80 * M);
  });
});

describe("harmonizationAnnualCostDelta — full population, cost never a saving", () => {
  test("target-higher: the acquirer population is raised to the target floor", () => {
    // 85M target vs 78M acquirer, 12 acquirer heads + 8 target heads.
    // (85 − 78) × 12 = 84M on the acquirer side; the target side is at the floor.
    expect(harmonizationAnnualCostDelta(85 * M, 78 * M, 12, 8)).toBe(84 * M);
  });

  test("acquirer-higher: the target population is raised to the acquirer floor (64M shape)", () => {
    // 78M target vs 70M acquirer is the classic M&A case: the acquirer pays more,
    // so the acquiree's under-paid employees are the ones brought to parity.
    // 0 on the acquirer side + (78 − 70) × 8 = 64M on the target side.
    // The landed 1.0.0 code reported 0 here — this is the direction it got
    // backwards, and the reason for the 2.0.0 break.
    expect(harmonizationAnnualCostDelta(70 * M, 78 * M, 12, 8)).toBe(64 * M);
    expect(harmonizationAnnualCostDelta(70 * M, 78 * M, 12, 8)).toBeGreaterThan(0);
  });

  test("equal medians: no harmonization cost", () => {
    expect(harmonizationAnnualCostDelta(80 * M, 80 * M, 25, 30)).toBe(0);
  });

  test("an acquiree-only row (acquirerHeadcount = 0) is the documented special case", () => {
    // Legacy backfilled rows model one population: delta = (floor − target) × target heads.
    expect(harmonizationAnnualCostDelta(70 * M, 78 * M, 0, 8)).toBe(64 * M);
    expect(harmonizationAnnualCostDelta(85 * M, 78 * M, 0, 8)).toBe(0);
  });

  test("monotone in the median gap — widening it in either direction raises the cost", () => {
    const heads = [12, 8] as const;
    // Target below the acquirer: lowering the target widens the gap and raises the
    // cost (the target population is raised further).
    const targetBelow = [70, 65, 60].map((t) => harmonizationAnnualCostDelta(t * M, 78 * M, ...heads));
    expect(targetBelow).toEqual([64 * M, 104 * M, 144 * M]);
    for (let i = 1; i < targetBelow.length; i++) expect(targetBelow[i]).toBeGreaterThan(targetBelow[i - 1]);
    // Target above the acquirer: raising the target widens the gap the other way.
    const targetAbove = [85, 90, 95].map((t) => harmonizationAnnualCostDelta(t * M, 78 * M, ...heads));
    expect(targetAbove).toEqual([84 * M, 144 * M, 204 * M]);
    for (let i = 1; i < targetAbove.length; i++) expect(targetAbove[i]).toBeGreaterThan(targetAbove[i - 1]);
    // Closing the gap in either direction lowers the cost, and equal medians cost 0.
    const closing = [60, 66, 72, 78].map((t) => harmonizationAnnualCostDelta(t * M, 78 * M, ...heads));
    expect(closing).toEqual([144 * M, 96 * M, 48 * M, 0]);
    for (let i = 1; i < closing.length; i++) expect(closing[i]).toBeLessThan(closing[i - 1]);
    // A higher-paying side never contributes: only the lower-paid side's population
    // is costed, which is why the cost falls to 0 at the crossing and stays there.
    // The side already at or above the floor never contributes: with the medians
    // equal the cost is 0, and it is entirely carried by the lower-paid side.
    const acquirerRises = [78, 80, 85, 95].map((a) => harmonizationAnnualCostDelta(78 * M, a * M, ...heads));
    expect(acquirerRises).toEqual([0, 16 * M, 56 * M, 136 * M]);
    expect(harmonizationAnnualCostDelta(78 * M, 95 * M, 5_000, 8)).toBe(136 * M);
    for (const t of [60, 70, 78, 85, 95]) {
      for (const a of [60, 70, 78, 85, 95]) {
        expect(harmonizationAnnualCostDelta(t * M, a * M, ...heads)).toBeGreaterThanOrEqual(0);
        if (t !== a) expect(harmonizationAnnualCostDelta(t * M, a * M, ...heads)).toBeGreaterThan(0);
      }
    }
  });

  test("monotone in each headcount — more people on either side never lowers the cost", () => {
    const targetHigher = [1, 5, 12, 40].map((h) => harmonizationAnnualCostDelta(85 * M, 78 * M, h, 8));
    expect(targetHigher).toEqual([7 * M, 35 * M, 84 * M, 280 * M]);
    const acquirerHigher = [1, 5, 8, 40].map((h) => harmonizationAnnualCostDelta(70 * M, 78 * M, 12, h));
    expect(acquirerHigher).toEqual([8 * M, 40 * M, 64 * M, 320 * M]);
    // A side that already sits at the floor contributes 0 however large it is.
    expect(harmonizationAnnualCostDelta(70 * M, 78 * M, 5_000, 8)).toBe(64 * M);
  });

  test("additive over the two populations (each side is costed independently)", () => {
    expect(harmonizationAnnualCostDelta(85 * M, 78 * M, 12, 8)).toBe(
      harmonizationAnnualCostDelta(85 * M, 78 * M, 12, 0) + harmonizationAnnualCostDelta(85 * M, 78 * M, 0, 8),
    );
  });
});

describe("ADR-0027 verification rule — both directions raise the modeled cost", () => {
  // The rule the single-headcount shape made unsatisfiable: for each direction the
  // harmonized cost must sit at or above BOTH sides' current run-rates, strictly
  // above it when the medians differ, and strictly above the naive-average model.
  for (const [label, target, acquirer, acqHc, tgtHc] of [
    ["target-higher", 85 * M, 78 * M, 12, 8],
    ["acquirer-higher", 70 * M, 78 * M, 12, 8],
  ] as const) {
    test(`${label}: floor cost covers both run-rates and the delta bridges the gap`, () => {
      const floorCost = harmonizedAnnualLaborCost(target, acquirer, acqHc, tgtHc);
      const runRate = acquirer * acqHc + target * tgtHc;
      expect(floorCost).toBeGreaterThan(acquirer * acqHc);
      expect(floorCost).toBeGreaterThan(target * tgtHc);
      expect(floorCost).toBeGreaterThan(runRate);
      expect(floorCost).toBeGreaterThan(((acquirer + target) / 2) * (acqHc + tgtHc));
      // Identity pinned by the design (§6): delta = harmonized cost − both run-rates.
      expect(harmonizationAnnualCostDelta(target, acquirer, acqHc, tgtHc)).toBe(floorCost - runRate);
      expect(harmonizationAnnualCostDelta(target, acquirer, acqHc, tgtHc)).toBeGreaterThan(0);
    });
  }

  test("the identity holds with no harmonization needed (equal medians)", () => {
    const floorCost = harmonizedAnnualLaborCost(80 * M, 80 * M, 25, 30);
    expect(floorCost).toBe(80 * M * 55);
    expect(harmonizationAnnualCostDelta(80 * M, 80 * M, 25, 30)).toBe(floorCost - (80 * M * 25 + 80 * M * 30));
  });
});

describe("harmonizationUpliftBySide — exactly one side is non-zero", () => {
  test("target-higher: the whole uplift lands on the acquirer population", () => {
    expect(harmonizationUpliftBySide(85 * M, 78 * M, 12, 8)).toEqual({ acquirerUplift: 84 * M, targetUplift: 0 });
  });

  test("acquirer-higher: the whole uplift lands on the target population", () => {
    expect(harmonizationUpliftBySide(70 * M, 78 * M, 12, 8)).toEqual({ acquirerUplift: 0, targetUplift: 64 * M });
  });

  test("both sides zero when the medians match, and the sum is the cost delta", () => {
    expect(harmonizationUpliftBySide(80 * M, 80 * M, 25, 30)).toEqual({ acquirerUplift: 0, targetUplift: 0 });
    const sides = harmonizationUpliftBySide(70 * M, 78 * M, 12, 8);
    expect(sides.acquirerUplift + sides.targetUplift).toBe(harmonizationAnnualCostDelta(70 * M, 78 * M, 12, 8));
  });
});

describe("compMedianGapPct — signed comparison metric, in percentage points", () => {
  test("acquirer higher is positive, target higher is negative, two decimals", () => {
    expect(compMedianGapPct(85 * M, 78 * M)).toBe(-8.97);
    expect(compMedianGapPct(70 * M, 78 * M)).toBe(10.26);
    expect(compMedianGapPct(78 * M, 78 * M)).toBe(0);
  });

  test("a non-positive acquirer median yields zero rather than dividing by zero", () => {
    expect(compMedianGapPct(85 * M, 0)).toBe(0);
  });

  test("the gap is informational only — it never changes the cost line's sign", () => {
    // Positive gap (acquirer pays more) and negative gap both model a positive cost.
    expect(harmonizationAnnualCostDelta(70 * M, 78 * M, 12, 8)).toBeGreaterThan(0); // gap = +10.26
    expect(harmonizationAnnualCostDelta(85 * M, 78 * M, 12, 8)).toBeGreaterThan(0); // gap = −8.97
  });
});
