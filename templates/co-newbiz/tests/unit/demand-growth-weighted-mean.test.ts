/**
 * 전방 수요 성장률의 2026 셀 규모 가중 평균 (design
 * 2026-12-13-forward-demand-growth-weighted-mean, DEC-20261212-09 방향 +
 * DEC-20261213-04 승인) — 순수 산술만 고정한다. DB·LLM 스텁 없음,
 * `market-sizing.ts`만 정적으로 임포트한다(이 파일은 llm.ts·db를 임포트하지 않는다).
 *
 * 이 테스트가 지고 있는 주장은 하나다: **무게가 값을 움직이고, 축소 세그먼트도
 * 센다.** 그래서 대부분의 케이스가 "가중 평균값"과 "무가중 평균값"을 함께 계산해
 * 둘이 다르다는 단언을 나른다 — 값 하나만 고정하면 우연히 그 값이 나오는 구현도
 * 통과한다.
 */
import { describe, expect, test } from "bun:test";
import { weightedMeanCagrOfCells } from "../../app/web-next/lib/market-sizing.ts";

/** 설계 §3.4 예시 1 — 비대칭 4셀(마지막 하나가 축소 세그먼트). */
const ASYMMETRIC = {
  baseline2026: {
    china: { construction: 9.0, mining: 0.5 },
    europe: { other: 0.5, mining: 1.0 },
  },
  cagrBase: {
    china: { construction: 0.04, mining: 0.2 },
    europe: { other: 0.02, mining: -0.04 },
  },
};

const simpleMean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;

/** 측정값 단언용 — null 이면 그 자체가 실패다(비단언 연산자 없이). */
const measured = (v: number | null): number => {
  if (v === null) throw new Error("expected a measured value, got null");
  return v;
};

describe("weightedMeanCagrOfCells — 셀 규모 가중 평균", () => {
  test("T1 비대칭 4셀 — 가중 평균이 단순 평균과 다르고, 축소 세그먼트가 값을 아래로 당긴다", () => {
    const r = weightedMeanCagrOfCells(ASYMMETRIC);
    // (9.0·0.04 + 0.5·0.20 + 0.5·0.02 + 1.0·(−0.04)) / 11.0 = 0.43 / 11.0
    expect(r.value).toBeCloseTo(0.43 / 11, 15);
    expect(r.cells).toBe(4);
    expect(r.weightTotal).toBeCloseTo(11.0, 12);
    expect(r.shrinkingCells).toBe(1);
    // 전셀 단순 평균 5.5%도, 양수만 단순 평균 8.7%도 아니다 — 무게가 실제로 값을 움직였다.
    expect(r.value).not.toBeCloseTo(simpleMean([0.04, 0.2, 0.02, -0.04]), 12);
    expect(r.value).not.toBeCloseTo(simpleMean([0.04, 0.2, 0.02]), 12);
    // 축소 셀을 빼고 계산한 가중 평균(4.7%)보다 낮다 — 포함이 방향을 바꾼다는 증거.
    const signFiltered = (9.0 * 0.04 + 0.5 * 0.2 + 0.5 * 0.02) / 10.0;
    expect(r.value).toBeLessThan(signFiltered);
    expect(Number(signFiltered.toFixed(4))).toBeCloseTo(0.047, 4);
    // 표시 단위(소수 1자리 %)까지 고정한다 — 프롬프트가 인쇄하는 값은 이 문자열이다.
    expect((measured(r.value) * 100).toFixed(1)).toBe("3.9");
  });

  test("T2 가중치 0·누락 — 그 셀은 항에서 빠지고 나머지로만 계산한다", () => {
    const r = weightedMeanCagrOfCells({
      baseline2026: { china: { a: 9.0, b: 0 } }, // c 는 baseline2026 에 없다
      cagrBase: { china: { a: 0.04, b: 0.2, c: 0.2 } },
    });
    expect(r.value).toBeCloseTo(0.04, 15);
    expect(r.cells).toBe(1);
    expect(r.weightTotal).toBeCloseTo(9.0, 12);
    // 0 가중치 셀은 "포함된 축소 셀"이 아니다 — shrinkingCells 는 채택된 셀만 센다.
    expect(r.shrinkingCells).toBe(0);
  });

  test("T3 0 과 음수 CAGR 은 항에 포함된다 (부호 필터 없음 — 사용자 판정 2026-12-13)", () => {
    const r = weightedMeanCagrOfCells({
      baseline2026: { china: { a: 9.0, b: 9.0, c: 9.0 } },
      cagrBase: { china: { a: 0.04, b: 0, c: -0.03 } },
    });
    // (9·0.04 + 9·0 + 9·(−0.03)) / 27 = 0.09 / 27
    expect(r.value).toBeCloseTo(0.09 / 27, 15);
    expect(r.cells).toBe(3);
    expect(r.weightTotal).toBeCloseTo(27.0, 12);
    expect(r.shrinkingCells).toBe(2); // 0 과 −3%
    // 부호 필터를 걸었다면 0.04 가 나왔을 것이다 — 그 값이 아님을 명시한다.
    expect(r.value).not.toBeCloseTo(0.04, 6);
  });

  test("T4 모든 가중치가 0 — null(미측정), 단순 평균으로 폴백하지 않는다", () => {
    const r = weightedMeanCagrOfCells({
      baseline2026: { china: { a: 0, b: 0 } },
      cagrBase: { china: { a: 0.04, b: 0.2 } },
    });
    expect(r.value).toBeNull();
    expect(r.cells).toBe(0);
    expect(r.weightTotal).toBe(0);
    expect(r.shrinkingCells).toBe(0);
  });

  test("T5 레거시 형상 — 표가 아니면 미측정, 셀 하나가 이상하면 그 셀만 빠진다", () => {
    // (a) baseline2026 자체가 없음 → 모든 셀이 가중치 0 → null
    expect(weightedMeanCagrOfCells({ cagrBase: { china: { a: 0.04 } } }).value).toBeNull();
    // (b) 키 불일치 — 교집합만 쓴다(japan 은 cagrBase 에만 있다)
    const mismatch = weightedMeanCagrOfCells({
      baseline2026: { china: { a: 9.0, b: 1.0 } },
      cagrBase: { china: { a: 0.04 }, japan: { a: 0.2 } },
    });
    expect(mismatch.value).toBeCloseTo(0.04, 15);
    expect(mismatch.cells).toBe(1);
    // (c) 한 단계 평평한 맵(레거시 `{ tam, cagr }` 계열) → 표가 아니다 → null
    const flatMapShape = {
      china: 5 as unknown as Record<string, number>,
      cagrBase: { china: { a: 0.04 } },
      baseline2026: { china: 5 } as unknown as Record<string, Record<string, number>>,
    };
    expect(weightedMeanCagrOfCells(flatMapShape).value).toBeNull();
    expect(
      weightedMeanCagrOfCells({
        cagrBase: { china: { a: 0.04 } },
        baseline2026: { china: 5 } as unknown as Record<string, Record<string, number>>,
      }).value,
    ).toBeNull();
    // (d) 셀 값이 문자열·NaN·Infinity → 그 셀만 빠지고 나머지로 계산
    const dirty = weightedMeanCagrOfCells({
      baseline2026: { china: { a: 9.0, b: 1.0, c: 1.0 } },
      cagrBase: {
        china: {
          a: 0.04,
          b: "0.2" as unknown as number,
          c: Number.POSITIVE_INFINITY,
          d: Number.NaN,
        },
      },
    });
    expect(dirty.value).toBeCloseTo(0.04, 15);
    expect(dirty.cells).toBe(1);
    // 가중치 쪽 오염도 같은 규칙 — 비수치·비유한·0 이하 가중치는 항이 아니다.
    const dirtyWeight = weightedMeanCagrOfCells({
      baseline2026: { china: { a: 9.0, b: Number.NaN, c: -2.0 } },
      cagrBase: { china: { a: 0.04, b: 0.2, c: 0.3 } },
    });
    expect(dirtyWeight.value).toBeCloseTo(0.04, 15);
    expect(dirtyWeight.cells).toBe(1);
    // 매트릭스 자체가 없거나 null 이어도 던지지 않는다.
    expect(weightedMeanCagrOfCells(null).value).toBeNull();
    expect(weightedMeanCagrOfCells(undefined).value).toBeNull();
  });

  test("T6 볼록 결합 — 모든 g 가 같으면 g, 셀이 하나면 그 값, 항상 min g ≤ V ≤ max g", () => {
    const same = weightedMeanCagrOfCells({
      baseline2026: { china: { a: 1.0, b: 5.0 }, mea: { a: 3.0 } },
      cagrBase: { china: { a: 0.06, b: 0.06 }, mea: { a: 0.06 } },
    });
    expect(same.value).toBeCloseTo(0.06, 15);
    const single = weightedMeanCagrOfCells({ baseline2026: { china: { a: 2.0 } }, cagrBase: { china: { a: 0.117 } } });
    expect(single.value).toBeCloseTo(0.117, 15);
    const fixtures: Array<{
      baseline2026: Record<string, Record<string, number>>;
      cagrBase: Record<string, Record<string, number>>;
    }> = [
      ASYMMETRIC,
      { baseline2026: { china: { a: 9.0, b: 1.0 } }, cagrBase: { china: { a: 0.04, b: 0.2 } } },
      { baseline2026: { china: { a: 1.0, b: 1.0, c: 1.0 } }, cagrBase: { china: { a: -0.05, b: 0.1, c: 0.25 } } },
    ];
    for (const fixture of fixtures) {
      const r = weightedMeanCagrOfCells(fixture);
      const rates = Object.values(fixture.cagrBase).flatMap((row) => Object.values(row));
      expect(r.value).not.toBeNull();
      expect(measured(r.value)).toBeGreaterThanOrEqual(Math.min(...rates) - 1e-15);
      expect(measured(r.value)).toBeLessThanOrEqual(Math.max(...rates) + 1e-15);
    }
  });

  test("T7 지배 셀 경계 — 20%짜리 1B 셀은 4%짜리 9B 셀을 이기지 못한다", () => {
    const r = weightedMeanCagrOfCells({
      baseline2026: { china: { a: 9.0, b: 1.0 } },
      cagrBase: { china: { a: 0.04, b: 0.2 } },
    });
    expect(r.value).toBeCloseTo(0.056, 15);
    expect((measured(r.value) * 100).toFixed(1)).toBe("5.6");
    expect(r.cells).toBe(2);
    expect(r.shrinkingCells).toBe(0);
  });

  test("T8 cagrBase 에만 있는 셀·빈 표 — 값이 없으면 null 이지 0 이 아니다", () => {
    expect(weightedMeanCagrOfCells({ cagrBase: {}, baseline2026: {} }).value).toBeNull();
    expect(weightedMeanCagrOfCells({ cagrBase: null, baseline2026: null }).value).toBeNull();
    // 배열은 표가 아니다.
    expect(
      weightedMeanCagrOfCells({
        cagrBase: [{ a: 0.04 }] as unknown as Record<string, Record<string, number>>,
        baseline2026: { china: { a: 9.0 } },
      }).value,
    ).toBeNull();
  });
});
