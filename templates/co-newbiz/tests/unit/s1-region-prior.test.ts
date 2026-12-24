// Region-share prior — the descent to ONE named source, or an explicit absence
// (design 2026-12-14-region-share-benchmark-prior, user decision 2026-12-14).
//
// What this suite pins (design §8 T1–T13 plus the read-time detector interaction):
//   - a source's split is read as published: sum within ±3.0%p, own-total check when
//     the source published regional money (`sum_only` — never a fabricated pass),
//     and an unrecorded label interpretation is a rejection (R1 risk);
//   - H1–H6 each remove a source from consideration (eligibility, never a penalty);
//   - R1–R5 order the admissible set lexicographically and the descent STOPS at the
//     first qualifying source, recording every skipped candidate with its keys;
//   - a same-tier disagreement above the conflict threshold stores BOTH splits and
//     keeps the ranked winner — no average anywhere;
//   - no qualifying source stores `state: "none"` with the pool, the keys and the
//     skipped candidates, and the prompt says so in words;
//   - the deviation is computed by the pipeline, classified mechanically, and a
//     threshold-exceeding deviation without a substantive reason is labelled — the
//     value is never snapped to the prior;
//   - a genuinely equal split from a NAMED source is legitimate and is not flagged
//     by `detectUniformFallback`, while the manufactured signature still is;
//   - the stored payload alone reconstructs the prior (design §7).

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { detectUniformFallback, type SizingMatrix } from "../../app/web-next/lib/market-sizing.ts";
import {
  applyRegionPrior,
  buildReasonReaskNote,
  buildRegionPriorPromptBlock,
  hasGroundedEqualShare,
  isSubstantiveJustification,
  PRIOR_REGION_CODES,
  readRegionSplit,
  REGION_PRIOR_CONFLICT_PP,
  REGION_PRIOR_DEFINITION_GAP_PCT,
  REGION_PRIOR_PERIOD_YEARS,
  REGION_PRIOR_PER_REGION_PP,
  REGION_PRIOR_SUM_TOLERANCE_PP,
  REGION_PRIOR_TOTAL_VARIATION_PP,
  regionPriorLimitation,
  regionPriorSummaryLine,
  selectRegionPrior,
  type RegionPrior,
  type RegionPriorCandidate,
} from "../../app/web-next/lib/region-prior.ts";

const EQUAL_SPLIT = {
  china: 16.67,
  apac_ex_china: 16.67,
  north_america: 16.67,
  europe: 16.67,
  mea: 16.66,
  latam_row: 16.66,
};
const SKEWED_SPLIT = { china: 24, apac_ex_china: 18, north_america: 31, europe: 17, mea: 6, latam_row: 4 };
const MAP = "NA=북미, Greater China=중국, EMEA=중동·아프리카, APAC ex-China=아시아(중국 제외), LatAm/RoW=중남미/기타";

const candidate = (over: Partial<RegionPriorCandidate> = {}): RegionPriorCandidate => ({
  label: "SIA 2026",
  url: "https://example.com/sia",
  estimate: 100,
  regionSplitBasis: "revenue",
  sourceType: "trade_association",
  origin: "pool",
  capturedFrom: "web_research",
  evidenceClass: "verified",
  year: 2026,
  regionSplit: { ...SKEWED_SPLIT },
  regionSplitMap: MAP,
  consensusTier: 0,
  web: true,
  poolIndex: 0,
  ...over,
});

const anchorTotal = 100;
const selectOf = (pool: RegionPriorCandidate[], total = anchorTotal) =>
  selectRegionPrior({ pool, anchorTotal: total, anchorYear: 2026, asOf: "2026-12-14" });

describe("readRegionSplit — the published numbers, as published", () => {
  test("정수·1dp 혼용 분해도 합 100이면 통과하고 값은 정규화되지 않는다(§3.3-1)", () => {
    const r = readRegionSplit({ raw: { ...SKEWED_SPLIT }, map: MAP, estimate: 100 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.share).toEqual(SKEWED_SPLIT);
    expect(r.check).toBe("sum_only");
    expect(r.sumPct).toBe(100);
    expect(r.ownTotalGapPct).toBeNull();
  });

  test("합이 3.0%p를 넘으면 분해를 폐기하고 사유를 남긴다(T2)", () => {
    const r = readRegionSplit({
      raw: { ...SKEWED_SPLIT, china: 28.5 },
      map: MAP,
      estimate: 100,
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe("sum_out_of_tolerance");
    expect(r.detail).toContain("합 104.50%");
    // 3.0까지는 통과한다 — 6 × 0.5%p(정수 %로 공표된 출처의 최악 반올림).
    const edge = readRegionSplit({ raw: { ...SKEWED_SPLIT, china: 27 }, map: MAP, estimate: 100 });
    expect(edge.ok).toBe(true);
    expect(REGION_PRIOR_SUM_TOLERANCE_PP).toBe(3.0);
  });

  test("자체 총액 대조 실패는 폐기하고, %만 준 출처는 `sum_only`로 남긴다(통과한 척 금지)", () => {
    const failed = readRegionSplit({
      raw: { ...SKEWED_SPLIT },
      map: MAP,
      estimate: 100,
      regionSplitB: { china: 30, apac_ex_china: 18, north_america: 31, europe: 17, mea: 6, latam_row: 4 },
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.code).toBe("own_total_mismatch");
    const passed = readRegionSplit({
      raw: { ...SKEWED_SPLIT },
      map: MAP,
      estimate: 100,
      regionSplitB: { china: 24, apac_ex_china: 18, north_america: 31, europe: 17, mea: 6, latam_row: 4 },
    });
    expect(passed.ok).toBe(true);
    if (!passed.ok) return;
    expect(passed.check).toBe("passed");
    expect(passed.ownTotalGapPct).toBe(0);
  });

  test("권역 누락·해석 미기록 분해는 폐기한다(부분 우주 — H2, R1 리스크)", () => {
    const partial = readRegionSplit({
      raw: { china: 40, north_america: 60 },
      map: MAP,
      estimate: 100,
    });
    expect(partial.ok).toBe(false);
    if (!partial.ok) {
      expect(partial.code).toBe("missing_regions");
      expect(partial.detail).toContain("apac_ex_china");
    }
    const unmapped = readRegionSplit({ raw: { ...SKEWED_SPLIT }, map: " ", estimate: 100 });
    expect(unmapped.ok).toBe(false);
    if (!unmapped.ok) expect(unmapped.code).toBe("unmapped_regions");
  });
});

describe("selectRegionPrior — hard exclusions H1–H6 remove a source (eligibility, not a penalty)", () => {
  const exclusion = (over: Partial<RegionPriorCandidate>, reason: string, total = anchorTotal) => {
    const prior = selectOf([candidate(over)], total);
    expect(prior.state).toBe("none");
    expect(prior.pool.withSplit).toBe(1);
    expect(prior.pool.admissible).toBe(0);
    expect(prior.skipped.find((s) => s.reason === reason)).toBeDefined();
    return prior;
  };

  test("H1 물량·대수 기준(또는 기준 미상)은 다른 양이므로 제외한다 (unit_mismatch)", () => {
    exclusion({ regionSplitBasis: "volume" }, "h_excluded:unit_mismatch");
    exclusion({ regionSplitBasis: null }, "h_excluded:unit_mismatch");
  });

  test("H2 6권역을 덮지 않는 분해는 부분 우주로 제외한다 (partial_universe)", () => {
    exclusion({ regionSplit: { china: 40, north_america: 60 } }, "h_excluded:partial_universe");
  });

  test("H3 시점 거리 2년 초과는 제외하고, 연도를 말하지 않은 분해도 통과시키지 않는다", () => {
    const far = exclusion({ year: 2022 }, "h_excluded:period_far");
    expect(far.skipped[0]?.year).toBe(2022);
    expect(REGION_PRIOR_PERIOD_YEARS).toBe(2);
    exclusion({ year: null }, "h_excluded:period_unknown");
  });

  test("H4 풀 밖 출처는 후보가 아니다 (outside_pool)", () => {
    exclusion({ inPool: false }, "h_excluded:outside_pool");
  });

  test("H5 자체 정합 실패(합)는 제외한다 (self_inconsistent)", () => {
    exclusion({ regionSplit: { ...SKEWED_SPLIT, china: 40 } }, "h_excluded:self_inconsistent");
  });

  test("H6 정의 거리 50% 초과는 제외하고, 그 거리를 후보별로 남긴다 (definition_far)", () => {
    const prior = exclusion({ estimate: 160 }, "h_excluded:definition_far", 100);
    const skipped = prior.skipped.find((s) => s.reason === "h_excluded:definition_far");
    expect(skipped?.definitionGapPct).toBeCloseTo(0.6, 4);
    expect(REGION_PRIOR_DEFINITION_GAP_PCT).toBe(0.5);
  });

  test('자격 통과 출처가 하나도 없으면 state:"none" + 풀 카운트 + 실패 키 + 후보 열거 (D9/T10)', () => {
    const prior = selectOf([
      candidate({ label: "물량 기준 보고서", regionSplitBasis: "volume" }),
      candidate({ label: "오래된 보고서", year: 2020, poolIndex: 1 }),
      candidate({ label: "분해 없음", regionSplit: null, poolIndex: 2 }),
    ]);
    expect(prior.state).toBe("none");
    expect(prior.reason).toBe("no_qualifying_source");
    expect(prior.pool).toEqual({ evidenceSources: 3, withSplit: 2, admissible: 0 });
    expect(prior.searchedKeys).toEqual(["region_split", "year", "source_type"]);
    expect(prior.skipped.map((s) => s.reason)).toEqual([
      "h_excluded:unit_mismatch",
      "h_excluded:period_far",
      "no_split",
    ]);
    expect(prior.thresholds).toEqual({
      perRegionPp: 10,
      totalVariationPp: 15,
      conflictPp: 15,
      periodYears: 2,
      definitionGapPct: 0.5,
    });
    // prior 없음은 평균도, 균등 폴백도 아니다 — 선택된 출처가 없다.
    expect(prior.selected).toBeUndefined();
    expect(prior.deviation).toBeUndefined();
  });
});

describe("selectRegionPrior — R1–R5 lexicographic descent", () => {
  test("D-4 순서: R2 시점 거리가 R1 합의 계층보다 앞선다(합의 계층은 정의 거리 뒤)", () => {
    const prior = selectOf([
      candidate({ label: "합의 출처", consensusTier: 0, year: 2024, poolIndex: 0 }),
      candidate({ label: "이상치 제외 출처", consensusTier: 2, year: 2026, poolIndex: 1 }),
    ]);
    expect(prior.state).toBe("selected");
    expect(prior.selected?.label).toBe("이상치 제외 출처");
  });

  test("R2 시점 거리 — 같은 합의 계층에서는 가까운 해가 이긴다", () => {
    const prior = selectOf([
      candidate({ label: "2024 보고서", year: 2024, poolIndex: 0 }),
      candidate({ label: "2026 보고서", year: 2026, poolIndex: 1 }),
    ]);
    expect(prior.selected?.label).toBe("2026 보고서");
    expect(prior.selected?.rankKeys.periodDistance).toBe(0);
  });

  test("R3 정의 거리 — 총액이 앵커에 가까운 출처가 이긴다", () => {
    const prior = selectOf([
      candidate({ label: "먼 총액", estimate: 145, poolIndex: 0 }),
      candidate({ label: "가까운 총액", estimate: 102, poolIndex: 1 }),
    ]);
    expect(prior.selected?.label).toBe("가까운 총액");
    expect(prior.selected?.rankKeys.definitionGapPct).toBeCloseTo(0.02, 4);
  });

  test("R4 공표 유형 — 1차 공시가 언론 요약·LLM 선험보다 앞선다", () => {
    const prior = selectOf([
      candidate({ label: "LLM 선험", sourceType: "llm_prior", web: false, poolIndex: 0 }),
      candidate({ label: "언론 요약", sourceType: "trade_press", poolIndex: 1 }),
      candidate({ label: "협회 통계", sourceType: "trade_association", poolIndex: 2 }),
    ]);
    expect(prior.selected?.label).toBe("협회 통계");
    expect(prior.selected?.rankKeys.publicationTier).toBe(1);
  });

  test("R5 동일성 순서 — 완전 동점은 웹 접지 → 앵커 배열 순서 → 라벨로 결정론적으로 끊는다", () => {
    const base = {
      estimate: 100,
      year: 2026,
      regionSplit: { ...SKEWED_SPLIT },
      regionSplitMap: MAP,
      consensusTier: 0 as const,
      sourceType: "generic_web" as const,
    };
    const webFirst = selectOf([
      candidate({ ...base, label: "LLM", web: false, poolIndex: 0 }),
      candidate({ ...base, label: "웹", web: true, poolIndex: 1 }),
    ]);
    expect(webFirst.selected?.label).toBe("웹");
    const arrayOrder = selectOf([
      candidate({ ...base, label: "먼저 온 항목", web: true, poolIndex: 0 }),
      candidate({ ...base, label: "나중 항목", web: true, poolIndex: 1 }),
    ]);
    expect(arrayOrder.selected?.label).toBe("먼저 온 항목");
    // 같은 poolIndex까지 겹치면 라벨이 마지막 결정자다(총 순서 보장).
    const byLabel = selectOf([
      candidate({ ...base, label: "B 보고서", web: true, poolIndex: 0 }),
      candidate({ ...base, label: "A 보고서", web: true, poolIndex: 0 }),
    ]);
    expect(byLabel.selected?.label).toBe("A 보고서");
  });

  test("하강은 첫 자격 후보에서 멈춘다 — 2순위의 분해가 더 그럴듯해도 1순위를 쓴다(D6/T7)", () => {
    const prior = selectOf([
      candidate({ label: "1순위", consensusTier: 0, poolIndex: 0 }),
      candidate({ label: "2순위", consensusTier: 0, estimate: 100, year: 2026, poolIndex: 1 }),
    ]);
    expect(prior.selected?.label).toBe("1순위");
    // 선택되지 않은 자격 후보는 outranked로 남고 그 키 값이 함께 저장된다.
    const outranked = prior.skipped.find((s) => s.label === "2순위");
    expect(outranked?.reason).toBe("outranked");
    expect(outranked?.rankKeys?.identityOrder).toBe(1); // 웹(0) × 1000 + 앵커 배열 1
  });

  test("동일 풀 → 동일 선택 (결정론, T8)", () => {
    const a = selectOf([candidate({ label: "가", poolIndex: 0 }), candidate({ label: "나", poolIndex: 1 })]);
    const b = selectOf([candidate({ label: "가", poolIndex: 0 }), candidate({ label: "나", poolIndex: 1 })]);
    expect(a.selected).toEqual(b.selected);
  });
});

describe("selectRegionPrior — same-tier conflict stores both splits and averages nothing (D8/T9)", () => {
  test("같은 R1 계층이 15%p 넘게 어긋나면 conflict + 양쪽 저장 + R2–R5 선택 유지", () => {
    // 북미 +16%p / 중국 −16%p (합 100 유지) — 같은 계층의 두 리포트가 지리에서 갈린다.
    const other = {
      china: 8,
      apac_ex_china: 18,
      north_america: 47,
      europe: 17,
      mea: 6,
      latam_row: 4,
    };
    const prior = selectOf([
      candidate({ label: "A 보고서", poolIndex: 0 }),
      candidate({ label: "B 보고서", regionSplit: other, poolIndex: 1 }),
    ]);
    expect(prior.state).toBe("conflict");
    expect(prior.selected?.label).toBe("A 보고서");
    expect(prior.selected?.share).toEqual(SKEWED_SPLIT);
    expect(prior.conflictWith?.map((c) => c.label)).toEqual(["B 보고서"]);
    expect(prior.conflictWith?.[0]?.share).toEqual(other);
    expect(prior.conflictWith?.[0]?.maxGapPp).toBe(16);
    expect(REGION_PRIOR_CONFLICT_PP).toBe(15);
    // 평균이 아니다 — 선택된 share는 한 출처의 원문값 그대로다.
    const midNorth = (31 + 47) / 2;
    expect(prior.selected?.share.north_america).not.toBe(midNorth);
    // 요약·한계·pendingInputs가 사람 판정 자리를 남긴다.
    expect(regionPriorSummaryLine(prior)).toContain("권역 prior 불일치");
    expect(regionPriorLimitation(prior)).toContain("사람 판정이 필요하다");
  });

  test("15%p 이내의 차이는 conflict가 아니다", () => {
    const near = { ...SKEWED_SPLIT, china: 14, north_america: 41 }; // 합 100, NA 10%p 차이
    const prior = selectOf([
      candidate({ label: "A", poolIndex: 0 }),
      candidate({ label: "B", regionSplit: near, poolIndex: 1 }),
    ]);
    expect(prior.state).toBe("selected");
    expect(prior.conflictWith).toBeUndefined();
  });
});

describe("prompt and reader wording", () => {
  test("선택된 prior는 출처명·연도·분해·금지 6문장으로 프롬프트에 실린다(T14)", () => {
    const prior = selectOf([candidate()]);
    const block = buildRegionPriorPromptBlock(prior);
    expect(block).toContain("[External region-share prior");
    expect(block).toContain("SIA 2026 (2026)");
    expect(block).toContain("China 24.00%");
    expect(block).toContain("North America 31.00%");
    expect(block).toContain("sum 100");
    expect(block).toContain("Do not average it with other sources");
    expect(block).toContain("do not invent a prior");
    expect(block).toContain("deviates from the prior by more than 10.00%p, that deviation needs a reason");
    expect(block).toContain("citation");
    // 발췌 배정 금지는 그대로 남는다(가짜 정밀도 방지).
    expect(block).toContain("Assigning weight or mix values from excerpts remains forbidden");
  });

  test("conflict는 두 번째 출처의 분해와 '평균하지 말 것' 문장을 병기한다", () => {
    const other = { ...SKEWED_SPLIT, china: 8, north_america: 47 };
    const prior = selectOf([
      candidate({ label: "A", poolIndex: 0 }),
      candidate({ label: "B", regionSplit: other, poolIndex: 1 }),
    ]);
    expect(prior.state).toBe("conflict");
    const block = buildRegionPriorPromptBlock(prior);
    expect(block).toContain("Second source at the same tier");
    expect(block).toContain("B (2026)");
    expect(block).toContain("Do not average them; choose one");
  });

  test("prior가 없으면 블록을 생략하지 않고 'prior 없음'을 문장으로 말한다(T15)", () => {
    const prior = selectOf([candidate({ regionSplit: null })]);
    expect(prior.state).toBe("none");
    const block = buildRegionPriorPromptBlock(prior);
    expect(block).toContain("[No region prior]");
    expect(block).toContain("Do not invent a prior");
    expect(block).toContain("the screen states this");
  });

  test("ko/en 로케일에 prior 열·라벨·인용 문구·none 문구가 모두 있다(T18/§6.2)", () => {
    const ko = JSON.parse(readFileSync("app/web-next/locales/ko.json", "utf8")).stages.s1.sizingCharts;
    const en = JSON.parse(readFileSync("app/web-next/locales/en.json", "utf8")).stages.s1.sizingCharts;
    for (const key of [
      "regionPriorSelectedHead",
      "regionPriorConflictHead",
      "regionPriorNoneHead",
      "regionPriorNoneBody",
      "regionPriorColumn",
      "modelEstimateColumn",
      "differenceColumn",
      "regionPriorCitationNotice",
      "unexplainedDeviationFlag",
      "ungroundedWeightFlag",
    ]) {
      expect(ko[key], `ko.${key}`).toBeTruthy();
      expect(en[key], `en.${key}`).toBeTruthy();
      expect(ko[key]).not.toBe(en[key]);
    }
    expect(ko.regionPriorNoneHead).toContain("찾지 못했습니다");
    expect(en.regionPriorNoneHead).toContain("No source carried a usable regional split");
    expect(ko.regionPriorCitationNotice).toContain("{prior}의 인용");
    expect(en.regionPriorCitationNotice).toContain("quoted from {prior}");
    expect(ko.regionPriorSelectedHead).toContain("앵커에 가장 가까운 출처");
    expect(en.regionPriorColumn).toContain("{prior}");
  });
});

describe("applyRegionPrior — the pipeline computes the deviation, the model never reports it (D10)", () => {
  const priorWith = (share = SKEWED_SPLIT): RegionPrior => selectOf([candidate({ regionSplit: share })]);

  test("Δ와 TV를 기계 계산하고, |Δ| ≤ 0.01은 인용(prior)으로 표기한다(T11)", () => {
    const prior = priorWith();
    const app = applyRegionPrior({
      regions: PRIOR_REGION_CODES.map((code) => ({ code, weight: prior.selected?.share[code] ?? 0, adjustment: "x" })),
      prior,
    });
    expect(app.regions.every((r) => r.weightBasis === "prior")).toBe(true);
    expect(app.deviation.maxPp).toBe(0);
    expect(app.deviation.totalVariationPp).toBe(0);
    expect(app.deviation.totalVariationUnexplained).toBe(false);
  });

  test("임계 초과 이탈에 실질 근거가 없으면 1회 재질의 문구를 만들고 값은 그대로 둔다(T12/D12)", () => {
    const prior = priorWith();
    const regions = PRIOR_REGION_CODES.map((code) => ({
      code,
      weight: (prior.selected?.share[code] ?? 0) + (code === "north_america" ? 13 : 0),
      adjustment: "스텁 배분", // 6자 — §5.4 하한 미달
    }));
    const app = applyRegionPrior({ regions, prior });
    expect(app.missingJustification).toContain("north_america");
    expect(app.regions.find((r) => r.code === "north_america")?.weightBasis).toBe("model_unexplained");
    expect(app.regions.find((r) => r.code === "north_america")?.weightDeviationPp).toBe(13);
    // TV = 13/2 = 6.5 ≤ 15 이므로 전체 근거는 요구되지 않는다.
    expect(app.deviation.totalVariationPp).toBe(6.5);
    expect(app.deviation.totalVariationUnexplained).toBe(false);
    const note = buildReasonReaskNote(app.missingJustification);
    expect(note).toContain("[Reason re-request]");
    expect(note).toContain("North America");
    expect(note).toContain("more than 10.00%p");
  });

  test("근거 하한은 길이·정지목록·크기/방향 3규칙이다(§5.4)", () => {
    expect(isSubstantiveJustification("짧음")).toBe(false);
    expect(isSubstantiveJustification("LLM 추정")).toBe(false);
    expect(isSubstantiveJustification("  근거 없음 ")).toBe(false);
    // 임계 이하 편차는 길이·정지목록만 본다.
    expect(isSubstantiveJustification("전방 산업의 지리 구조를 반영", 2)).toBe(true);
    // 임계 초과 편차는 크기나 방향 표지가 있어야 한다.
    expect(isSubstantiveJustification("전방 산업의 지리 구조를 반영했습니다", 12)).toBe(false);
    expect(isSubstantiveJustification("북미를 13%p 상향했습니다 — 전방 산업 지리", 12)).toBe(true);
    expect(REGION_PRIOR_PER_REGION_PP).toBe(10);
  });

  test("근거가 붙은 임계 초과 이탈은 model, 총 변동 15%p 초과는 전체 근거를 요구한다", () => {
    const prior = priorWith();
    const regions = PRIOR_REGION_CODES.map((code) => {
      const base = prior.selected?.share[code] ?? 0;
      const bump = code === "north_america" || code === "china" ? 12 : 0;
      return {
        code,
        weight: base + bump,
        adjustment: bump ? `${code}를 ${bump}%p 상향했습니다 — 전방 산업 지리` : "prior 인용",
      };
    });
    const app = applyRegionPrior({ regions, prior });
    expect(app.missingJustification).toEqual([]);
    expect(app.regions.filter((r) => r.weightBasis === "model")).toHaveLength(2);
    // TV = (12+12)/2 = 12 ≤ 15.
    expect(app.deviation.totalVariationPp).toBe(12);
    // 더 크게 벌리면 TV가 임계를 넘고, 그때는 가장 크게 움직인 권역의 근거가
    // 전체 근거로 인정된다(JSON 계약에 별도 필드가 없다 — §5.1).
    // 두 권역이 18%p씩 움직이면 TV = (18+18)/2 = 18 > 15.
    const wide = PRIOR_REGION_CODES.map((code) => ({
      code,
      weight: (prior.selected?.share[code] ?? 0) + (code === "north_america" ? 18 : code === "europe" ? 18 : 0),
      adjustment:
        code === "north_america"
          ? "북미를 18%p 상향했습니다 — 전방 산업 지리"
          : code === "europe"
            ? "유럽을 18%p 상향했습니다 — 전방 산업 지리"
            : "prior 인용",
    }));
    const wideApp = applyRegionPrior({ regions: wide, prior });
    expect(wideApp.deviation.totalVariationPp).toBe(18);
    expect(wideApp.deviation.totalVariationUnexplained).toBe(false);
    expect(wideApp.deviation.overallReason).toContain("18%p 상향");
    expect(REGION_PRIOR_TOTAL_VARIATION_PP).toBe(15);
  });

  test("prior가 없으면 모든 권역이 ungrounded이고 편차 필드는 아예 없다(D13)", () => {
    const prior = selectOf([candidate({ regionSplit: null })]);
    const app = applyRegionPrior({
      regions: PRIOR_REGION_CODES.map((code) => ({ code, weight: 16.67, adjustment: "스텁" })),
      prior,
    });
    expect(app.regions.every((r) => r.weightBasis === "ungrounded")).toBe(true);
    expect(app.regions.every((r) => r.priorWeight === undefined)).toBe(true);
    expect(app.deviation.totalVariationUnexplained).toBe(false);
  });
});

describe("a genuine equal split vs the manufactured uniform prior (D15)", () => {
  const segmentAxis = [
    { code: "seg_a", label: "A" },
    { code: "seg_b", label: "B" },
  ];
  const matrixWith = (over: Partial<SizingMatrix>, prior?: RegionPrior) =>
    ({
      anchor: { sources: [], total: 100, ...(prior ? { regionPrior: prior } : {}) },
      segments: segmentAxis,
      ...over,
    }) as unknown as Pick<SizingMatrix, "regions" | "segments"> & {
      anchor?: Pick<SizingMatrix["anchor"], "regionPrior">;
    };

  const equalRegions = (basis: "prior" | "ungrounded", priorWeight?: number) =>
    PRIOR_REGION_CODES.map((code) => ({
      code,
      label: code,
      weight: 16.67,
      mix: { seg_a: 21, seg_b: 79 },
      adjustment: "동일",
      weightBasis: basis,
      ...(priorWeight !== undefined ? { priorWeight } : {}),
    }));

  test("명명 출처의 genuinely-equal 분해는 저장·표시 가능하고 폴백 감지가 발화하지 않는다", () => {
    const prior = selectOf([candidate({ regionSplit: EQUAL_SPLIT })]);
    expect(prior.state).toBe("selected");
    expect(hasGroundedEqualShare(prior)).toBe(true);
    const grounded = matrixWith({ regions: equalRegions("prior", 16.67) }, prior);
    expect(detectUniformFallback(grounded)).toBeNull();
  });

  test("근거 없는 동일 서명은 그대로 발화한다(두 판정이 서로를 덮지 않는다)", () => {
    // (a) prior 자체가 없는 매트릭스 — 관측된 프로덕션 형태.
    expect(detectUniformFallback(matrixWith({ regions: equalRegions("ungrounded") }))).not.toBeNull();
    // (b) prior는 있으나 모델이 인용하지 않은 경우(근거가 균등을 설명하지 못한다).
    const prior = selectOf([candidate({ regionSplit: EQUAL_SPLIT })]);
    const modelOwn = equalRegions("ungrounded");
    expect(detectUniformFallback(matrixWith({ regions: modelOwn }, prior))).not.toBeNull();
    // (c) prior의 분해가 균등하지 않으면 균등 표는 폴백이다.
    const skewed = selectOf([candidate({ regionSplit: SKEWED_SPLIT })]);
    expect(hasGroundedEqualShare(skewed)).toBe(false);
    expect(detectUniformFallback(matrixWith({ regions: equalRegions("prior", 16.67) }, skewed))).not.toBeNull();
  });
});

describe("the stored payload reconstructs the prior (design §7)", () => {
  test("payload 하나로 선택 출처·이유·자격·편차를 재계산할 수 있다", () => {
    const prior = selectOf([
      candidate({ label: "SIA 2026", poolIndex: 0 }),
      candidate({ label: "WSTS 2022", year: 2022, poolIndex: 1 }),
    ]);
    const regions = PRIOR_REGION_CODES.map((code) => ({
      code,
      weight: (prior.selected?.share[code] ?? 0) + (code === "north_america" ? 2 : 0),
      adjustment: "북미를 2%p 상향했습니다 — 전방 산업 수요",
      priorWeight: prior.selected?.share[code],
      weightDeviationPp: code === "north_america" ? 2 : 0,
      weightBasis: "model" as const,
    }));
    const stored = {
      anchor: {
        sources: [candidate()].map((c) => ({ label: c.label, estimate: c.estimate })),
        total: 100,
        regionPrior: prior,
      },
      regions,
      segments: [
        { code: "seg_a", label: "A" },
        { code: "seg_b", label: "B" },
      ],
      baseline2026: {},
    };
    const payload = JSON.parse(JSON.stringify(stored)) as typeof stored;
    const p = payload.anchor.regionPrior;
    // 1. 어느 출처였나 — label·url·year·share가 앵커 출처를 가리킨다.
    expect(p.selected?.label).toBe("SIA 2026");
    expect(p.selected?.year).toBe(2026);
    expect(payload.anchor.sources.some((s) => s.label === p.selected?.label)).toBe(true);
    // 2. 왜 그 출처인가 — rankKeys로 R1–R5를 재계산하고 skipped와 대조한다.
    expect(p.selected?.rankKeys).toMatchObject({
      consensusTier: 0,
      periodDistance: 0,
      publicationTier: 1,
      identityOrder: 0,
    });
    const skipped = p.skipped.find((s) => s.label === "WSTS 2022");
    expect(skipped?.reason).toBe("h_excluded:period_far");
    // 3. 그 출처가 자격이 있었나.
    expect(p.selected?.checks).toMatchObject({
      sumOk: true,
      ownTotalOk: null,
      coverage: "global",
      splitCheck: "sum_only",
    });
    // 4. 평균이 섞이지 않았나 — share는 한 출처의 원문값이다.
    for (const code of PRIOR_REGION_CODES)
      expect(p.selected?.share[code]).toBe(SKEWED_SPLIT[code as keyof typeof SKEWED_SPLIT]);
    // 5. 편차가 맞나 — 저장 값에서 재계산한 Δ가 저장 Δ와 같다.
    for (const r of payload.regions) {
      expect(Math.round((r.weight - (r.priorWeight ?? 0)) * 1000) / 1000).toBe(r.weightDeviationPp);
    }
    const tv = payload.regions.reduce((a, r) => a + Math.abs(r.weightDeviationPp ?? 0), 0) / 2;
    expect(tv).toBe(1);
  });
});
