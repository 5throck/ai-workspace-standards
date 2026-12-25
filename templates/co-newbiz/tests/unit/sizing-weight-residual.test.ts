/**
 * 저장 가중치·믹스 표의 잔여 패스 (design 2026-12-12-s1-consistency §10.7, DEC-20261214-01).
 *
 * 결함: 저장 가중치·믹스는 값 하나씩 3자리로 접히므로 합이 100.001이 될 수 있다
 * (권역 4~5개에서 관측: 반올림이 전부 위로 간 경우). 셀은 `reconcileDerivedCells`가
 * 0.001B 격자 잔여 패스로 앵커에 정확히 맞추는데, 가중치 표만 그 패스가 없었다.
 *
 * 고정하는 것:
 *  - n=4·n=5에서 실제로 100.001이 나오던 구성이 저장 표에서 정확히 100.000이 된다.
 *  - 믹스도 같은 노출이었다 — 같은 구성에서 100.001 → 100.000.
 *  - 멱등(이미 정확한 표의 두 번째 실행은 아무것도 바꾸지 않는다).
 *  - 잔여 수령자는 가장 큰 값이고, 0인 칸은 후보가 아니며, 어떤 값도 음수가 되지 않는다.
 *  - 원문 합이 정확히 100인 입력은 바이트 동일하게 유지된다(오래된 규칙).
 *  - 두 잔여 패스(가중치·셀)가 싸우지 않는다 — 셀은 여전히 앵커에 격자 위에서 정확하다.
 *  - 새로 유도한 표는 WEIGHT_SUM·MIX_SUM에 아무것도 남기지 않는다(허용치는 그대로).
 */
import { test, expect, describe } from "bun:test";

const { deriveMatrix, deriveStructure, reconcileExactPercentSum, round3 } = await import(
  "../../app/web-next/lib/market-sizing-derivation.ts"
);
const { checkMatrixConsistency, consistencyTolerances } = await import("../../app/web-next/lib/market-sizing.ts");

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);
/** 3자리 격자 위 값인가 — double 곱셈 오차를 피해 정수 격자로 판정한다. */
const onGrid = (v: number): boolean =>
  Number.isInteger(Math.round(v * 1e6) / 1e3) && Math.abs(Math.round(v * 1000) - v * 1000) < 1e-6;

/** 잔여 패스 **앞**의 접기 값 — 결함 재현용(값 하나씩 round3). */
const naiveFold = (raw: number[]): number[] => raw.map((w) => round3((w / sum(raw)) * 100));

/** 권역 목록 + 단일 세그먼트 믹스(100) — 가중치만 보는 구성. */
const regionsOf = (weights: number[]) => weights.map((weight, i) => ({ code: `r${i}`, weight, mix: { s0: 100 } }));

/** 유도 결과를 저장 매트릭스 모양으로 — 게이트에 그대로 넣는다. */
const asMatrix = (
  anchor: number,
  regionCodes: string[],
  segCodes: string[],
  derived: ReturnType<typeof deriveMatrix>,
) => ({
  segments: segCodes.map((code) => ({ code, label: code })),
  anchor: { total: anchor, sources: [] },
  regions: regionCodes.map((code) => ({
    code,
    label: code,
    weight: derived.structure.storedWeight[code],
    mix: derived.structure.storedMix[code],
  })),
  baseline2026: derived.baseline2026,
  cagrBase: derived.cagrBase,
});

describe("가중치 잔여 패스 — 100.001이던 구성이 100.000이 된다", () => {
  // [1,2,3,5] / 11 → 9.0909·18.1818·27.2727·45.4545 — 네 값이 모두 위로 반올림된다.
  const N4 = [1, 2, 3, 5];
  test("n=4 [1,2,3,5] — 접기 전 100.001, 저장 표는 정확히 100.000이고 잔여는 가장 큰 값에서 빠진다", () => {
    const before = naiveFold(N4);
    expect(before).toEqual([9.091, 18.182, 27.273, 45.455]);
    expect(sum(before)).toBeCloseTo(100.001, 9); // 결함 재현 — 이 값이 게이트를 통과해 저장됐다

    const d = deriveStructure(regionsOf(N4), ["s0"]);
    const after = N4.map((_, i) => d.storedWeight[`r${i}`]);
    expect(after).toEqual([9.091, 18.182, 27.273, 45.454]);
    expect(sum(after)).toBeCloseTo(100, 9);
    // 수령자는 가장 큰 가중치 하나 — 나머지 세 값은 접기 그대로다.
    expect(after.slice(0, 3)).toEqual(before.slice(0, 3));
    expect(after[3]).toBe(before[3] - 0.001);
  });

  // [1,2,3,4,11] / 21 → 4.7619·9.5238·14.2857·19.0476·52.3809 — 다섯 값이 모두 위로.
  const N5 = [1, 2, 3, 4, 11];
  test("n=5 [1,2,3,4,11] — 접기 전 100.001, 저장 표는 정확히 100.000", () => {
    const before = naiveFold(N5);
    expect(sum(before)).toBeCloseTo(100.001, 9);
    const d = deriveStructure(regionsOf(N5), ["s0"]);
    const after = N5.map((_, i) => d.storedWeight[`r${i}`]);
    expect(after).toEqual([4.762, 9.524, 14.286, 19.048, 52.38]);
    expect(sum(after)).toBeCloseTo(100, 9);
    expect(after[4]).toBe(before[4] - 0.001);
  });

  test("반대 방향 — [1,1,1]은 접기 전 99.999, 저장 표는 100.000(동률이면 앞 인덱스가 받는다)", () => {
    const before = naiveFold([1, 1, 1]);
    expect(before).toEqual([33.333, 33.333, 33.333]);
    expect(sum(before)).toBeCloseTo(99.999, 9);
    const d = deriveStructure(regionsOf([1, 1, 1]), ["s0"]);
    const after = [0, 1, 2].map((i) => d.storedWeight[`r${i}`]);
    expect(after).toEqual([33.334, 33.333, 33.333]);
    expect(sum(after)).toBeCloseTo(100, 9);
  });
});

describe("믹스도 같은 노출이었다 — 권역별 잔여 패스", () => {
  test("권역 하나의 믹스 [1,2,3,5] — 접기 전 100.001, 저장 믹스는 정확히 100.000", () => {
    const segs = ["s0", "s1", "s2", "s3"];
    const before = naiveFold([1, 2, 3, 5]);
    expect(sum(before)).toBeCloseTo(100.001, 9);

    const d = deriveStructure([{ code: "a", weight: 100, mix: { s0: 1, s1: 2, s2: 3, s3: 5 } }], segs);
    const after = segs.map((s) => d.storedMix.a[s]);
    expect(after).toEqual([9.091, 18.182, 27.273, 45.454]);
    expect(sum(after)).toBeCloseTo(100, 9);
    // 가중치는 원문 합이 100이므로 손대지 않는다.
    expect(d.storedWeight.a).toBe(100);
  });

  test("여러 권역이 각자 다른 잔여를 받는다 — 권역별로 독립", () => {
    const segs = ["s0", "s1", "s2", "s3"];
    const d = deriveStructure(
      [
        { code: "a", weight: 60, mix: { s0: 1, s1: 2, s2: 3, s3: 5 } }, // 위로 넘침
        { code: "b", weight: 40, mix: { s0: 1, s1: 1, s2: 1, s3: 0 } }, // 33.333×3 = 99.999
      ],
      segs,
    );
    for (const code of ["a", "b"]) {
      expect(sum(segs.map((s) => d.storedMix[code][s]))).toBeCloseTo(100, 9);
    }
    expect(segs.map((s) => d.storedMix.b[s])).toEqual([33.334, 33.333, 33.333, 0]);
  });
});

describe("잔여 패스의 규율 — 멱등·비음수·바이트 동일", () => {
  test("멱등 — 이미 격자 위에서 100인 표를 다시 통과시켜도 같은 값", () => {
    const exact = [9.091, 18.182, 27.273, 45.454];
    expect(reconcileExactPercentSum(exact)).toEqual(exact);
    // 유도 결과를 원문으로 되돌려 다시 유도해도 같은 표다(두 번째 실행이 아무것도 바꾸지 않는다).
    const once = deriveStructure(regionsOf([1, 2, 3, 5]), ["s0"]);
    const twice = deriveStructure(
      [0, 1, 2, 3].map((i) => ({ code: `r${i}`, weight: once.storedWeight[`r${i}`], mix: { s0: 100 } })),
      ["s0"],
    );
    expect([0, 1, 2, 3].map((i) => twice.storedWeight[`r${i}`])).toEqual([9.091, 18.182, 27.273, 45.454]);
    expect(twice.storedWeight).toEqual(once.storedWeight);
  });

  test("0 가중치 권역 — 후보가 아니고 음수가 되지 않는다", () => {
    // 합 100.001이 되는 n=4 구성에 0 가중치 권역을 하나 더 붙인다.
    const d = deriveStructure(regionsOf([1, 2, 3, 5, 0]), ["s0"]);
    const after = [0, 1, 2, 3, 4].map((i) => d.storedWeight[`r${i}`]);
    expect(after).toEqual([9.091, 18.182, 27.273, 45.454, 0]);
    expect(sum(after)).toBeCloseTo(100, 9);
    expect(after.every((v) => v >= 0)).toBe(true);
  });

  test("모든 저장 값이 3자리 격자 위에 있고 합은 정확히 100이다", () => {
    const d = deriveStructure(regionsOf([1, 2, 3, 4, 11]), ["s0"]);
    for (const v of Object.values(d.storedWeight)) {
      expect(onGrid(v)).toBe(true);
      expect(Math.abs(Math.round(v * 1000) - v * 1000)).toBeLessThan(1e-6);
    }
    expect(Math.round(sum(Object.values(d.storedWeight)) * 1000)).toBe(100000);
  });

  test("원문 합이 정확히 100이면 바이트 동일 — 소수 4자리 이상이어도 접지 않는다", () => {
    const raw = [33.33333333333333, 33.33333333333333, 33.33333333333334]; // 합 100 (double)
    const d = deriveStructure(regionsOf(raw), ["s0"]);
    expect([0, 1, 2].map((i) => d.storedWeight[`r${i}`])).toEqual(raw);
    // 믹스도 같은 규칙 — 원문 합 100이면 원값 그대로.
    const dm = deriveStructure([{ code: "a", weight: 100, mix: { s0: 33.5, s1: 33.5, s2: 33 } }], ["s0", "s1", "s2"]);
    expect(dm.storedMix.a).toEqual({ s0: 33.5, s1: 33.5, s2: 33 });
  });
});

describe("두 잔여 패스는 싸우지 않는다 — 가중치 잔여 뒤에도 셀은 앵커에 정확하다", () => {
  test("앵커 $12B · 가중치 [1,2,3,5] — 가중치도 셀도 잔여가 발생하고, 둘 다 격자 위에서 정확하다", () => {
    const segs = ["s0", "s1", "s2"];
    const weights = [1, 2, 3, 5];
    const regions = weights.map((w, i) => ({ code: `r${i}`, weight: w, mix: { s0: 1 + i, s1: 2, s2: 3 } }));
    const d = deriveMatrix({ anchorTotal: 12, regions, segmentCodes: segs });

    // 가중치 쪽 잔여 — 접기 100.001을 100.000으로.
    const stored = [0, 1, 2, 3].map((i) => d.structure.storedWeight[`r${i}`]);
    expect(sum(naiveFold(weights))).toBeCloseTo(100.001, 9);
    expect(sum(stored)).toBeCloseTo(100, 9);

    // 셀 쪽 잔여 — k 패스 뒤 격자 잔여가 실제로 칸을 옮겼고, 저장 셀 합은 앵커와 격자 위에서 같다.
    expect(d.reconcile.residualUnits).toBeGreaterThan(0);
    expect(d.reconcile.exact).toBe(true);
    expect(d.reconcile.storedTotal).toBe(12);

    // 하나가 다른 하나를 깨지 않는다 — 저장 표 그대로 게이트를 통과한다.
    expect(
      checkMatrixConsistency(
        asMatrix(
          12,
          [0, 1, 2, 3].map((i) => `r${i}`),
          segs,
          d,
        ) as never,
      ),
    ).toEqual([]);
  });

  test("셀 도출 입력(정확한 정규화 가중치)은 잔여 패스가 건드리지 않는다", () => {
    const d = deriveStructure(regionsOf([1, 2, 3, 5]), ["s0"]);
    const exact = [0, 1, 2, 3].map((i) => d.normalizedWeight[`r${i}`]);
    // 정확한 정규화값은 [1,2,3,5]/11 그대로 — 저장 표의 ±0.001과 무관하다.
    expect(exact[0]).toBeCloseTo(1 / 11, 12);
    expect(exact[3]).toBeCloseTo(5 / 11, 12);
    expect(sum(exact)).toBeCloseTo(1, 12);
  });
});

describe("게이트 허용치는 그대로 — 새로 유도한 표에는 WEIGHT_SUM·MIX_SUM이 할 일이 없다", () => {
  test("무작위 60건 × 권역 2~6 / 세그먼트 2~5 — 가중치·믹스 합이 정확히 100이고 위반 0건", () => {
    let seed = 20261213;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    let cases = 0;
    for (const n of [2, 3, 4, 5, 6]) {
      for (const s of [2, 3, 4, 5]) {
        for (const anchor of [0.5, 4, 12]) {
          const regionCodes = Array.from({ length: n }, (_, i) => `r${i}`);
          const segCodes = Array.from({ length: s }, (_, i) => `s${i}`);
          const regions = regionCodes.map((code) => {
            const raw = segCodes.map(() => 0.001 + rnd());
            const rawSum = sum(raw);
            const mix: Record<string, number> = {};
            segCodes.forEach((seg, i) => {
              mix[seg] = (raw[i] / rawSum) * 100;
            });
            return { code, weight: 0.01 + rnd() * 10, mix };
          });
          const d = deriveMatrix({ anchorTotal: anchor, regions, segmentCodes: segCodes });
          const m = asMatrix(anchor, regionCodes, segCodes, d);
          expect(Math.abs(sum(Object.values(d.structure.storedWeight)) - 100)).toBeLessThan(1e-9);
          for (const code of regionCodes) {
            expect(Math.abs(sum(segCodes.map((seg) => d.structure.storedMix[code][seg])) - 100)).toBeLessThan(1e-9);
          }
          expect(checkMatrixConsistency(m as never)).toEqual([]);
          cases++;
        }
      }
    }
    expect(cases).toBe(60);
    // 허용치는 손대지 않았다 — n=4·s=3이면 가중치 0.002 / 믹스 0.0015 그대로다.
    expect(consistencyTolerances(4, 3)).toEqual({ weightSum: 0.002, mixSum: 0.0015, cellSum: 0.006 });
  });
});
