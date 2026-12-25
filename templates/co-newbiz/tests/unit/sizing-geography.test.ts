// 지리 축의 순수 계층 (design 2026-12-14-s1-geographic-splits) — 세 가지를 고정한다:
//
//  1. `readGeographyTags`는 저장할 값을 **그대로** 옮긴다. 깨진 값은 없음(absent)이
//     되고, 다른 값이 되지 않는다(모르는 scope일 때 권역도 버린다 — 권역만 보고
//     해외라고 정하는 것이 곧 추측이다).
//  2. 그룹핑은 국내 → 해외(항목이 있는 권역만, 카탈로그 순서) → 미분류이고,
//     **개수의 합이 전체와 같다**(미분류는 어느 쪽에도 세지 않는다).
//  3. 규칙 이전 목록(지리 표식 없음)은 `hasGeography: false` — 화면이 그룹을
//     만들지 않고 평면 표를 그린다.
import { describe, expect, test } from "bun:test";
import type {
  DemandPipelineEntry,
  GeographyTags,
  RegulatoryComparisonEntry,
} from "../../app/web-next/lib/market-sizing.ts";
import {
  groupByGeography,
  placeOf,
  readGeographyTags,
  REGION_LABEL_KEYS,
} from "../../app/web-next/lib/sizing-geography.ts";
import {
  normalizeSectionGeography,
  resolveSectionMarketGeography,
} from "../../app/web-next/lib/s1-section-geography-display.ts";
import { PRIOR_REGION_CODES } from "../../app/web-next/lib/region-prior.ts";

const ko = (await import("../../app/web-next/locales/ko.json")).default as Record<string, unknown>;
const en = (await import("../../app/web-next/locales/en.json")).default as Record<string, unknown>;

const pipelineEntry = (project: string, tags: Partial<GeographyTags> = {}): DemandPipelineEntry => ({
  tier: 2,
  project,
  status: "검증 전",
  ...tags,
});

const regulationEntry = (jurisdiction: string, tags: Partial<GeographyTags> = {}): RegulatoryComparisonEntry => ({
  jurisdiction,
  item: "인허가",
  status: "현황 미확인",
  confirmedDirectly: false,
  ...tags,
});

describe("readGeographyTags — 충실한 이동, 깨진 값은 없음", () => {
  test("domestic / overseas+권역을 그대로 옮긴다", () => {
    expect(readGeographyTags({ scope: "domestic", region: "europe" })).toEqual({ scope: "domestic" });
    expect(readGeographyTags({ scope: "overseas", region: "north_america" })).toEqual({
      scope: "overseas",
      region: "north_america",
    });
  });

  test("모르는 scope는 두 필드 모두 버린다 — 권역만 보고 해외라고 정하지 않는다", () => {
    expect(readGeographyTags({ scope: "korea", region: "europe" })).toEqual({});
    expect(readGeographyTags({ scope: 1, region: "europe" })).toEqual({});
    expect(readGeographyTags({ scope: null, region: null })).toEqual({});
    expect(readGeographyTags({})).toEqual({});
  });

  test("해외인데 권역이 없거나 모르는 코드면 scope만 남는다 (미분류로 내려간다)", () => {
    expect(readGeographyTags({ scope: "overseas" })).toEqual({ scope: "overseas" });
    expect(readGeographyTags({ scope: "overseas", region: "japan" })).toEqual({ scope: "overseas" });
    expect(readGeographyTags({ scope: "overseas", region: "" })).toEqual({ scope: "overseas" });
    expect(readGeographyTags({ scope: "overseas", region: ["europe"] })).toEqual({ scope: "overseas" });
  });

  test("객체가 아닌 입력·배열은 빈 표식이다", () => {
    for (const raw of [undefined, null, "domestic", 42, ["domestic"]]) {
      expect(readGeographyTags(raw)).toEqual({});
    }
  });

  test("입력을 변이하지 않는다", () => {
    const raw = { scope: "domestic", region: "europe" };
    readGeographyTags(raw);
    expect(raw).toEqual({ scope: "domestic", region: "europe" });
  });
});

describe("placeOf — 항목 하나의 자리", () => {
  test("국내·해외·미분류 세 갈래", () => {
    expect(placeOf({ scope: "domestic" })).toEqual({ group: "domestic" });
    expect(placeOf({ scope: "overseas", region: "europe" })).toEqual({ group: "overseas", region: "europe" });
    expect(placeOf({})).toEqual({ group: "unclassified" });
    expect(placeOf({ scope: "overseas" })).toEqual({ group: "unclassified" });
    expect(placeOf(null)).toEqual({ group: "unclassified" });
    // 손으로 만든(파서를 거치지 않은) 저장 값도 같은 규칙으로 판정한다.
    expect(placeOf({ scope: "domestic", region: "europe" })).toEqual({ group: "domestic" });
  });
});

describe("groupByGeography — 국내 → 해외(권역별) → 미분류", () => {
  test("세 그룹으로 나누고 개수의 합이 전체와 같다", () => {
    const entries = [
      pipelineEntry("한국 A", { scope: "domestic" }),
      pipelineEntry("독일 B", { scope: "overseas", region: "europe" }),
      pipelineEntry("미국 C", { scope: "overseas", region: "north_america" }),
      pipelineEntry("일본 D", { scope: "overseas" }),
      pipelineEntry("불명 E"),
    ];
    const g = groupByGeography(entries);
    expect(g.hasGeography).toBe(true);
    expect(g.domestic.map((e) => e.project)).toEqual(["한국 A"]);
    expect(g.overseas.map((o) => o.region)).toEqual(["north_america", "europe"]); // 카탈로그 순서
    expect(g.overseasCount).toBe(2);
    expect(g.unclassified.map((e) => e.project)).toEqual(["일본 D", "불명 E"]);
    expect(g.domestic.length + g.overseasCount + g.unclassified.length).toBe(entries.length);
  });

  test("항목이 없는 권역은 블록을 만들지 않는다", () => {
    const g = groupByGeography([pipelineEntry("중국 프로젝트", { scope: "overseas", region: "china" })]);
    expect(g.overseas.map((o) => o.region)).toEqual(["china"]);
  });

  test("그룹 안에서 입력 순서를 보존한다 (파이프라인의 tier 정렬을 흔들지 않는다)", () => {
    const entries = [
      pipelineEntry("국내 1", { scope: "domestic" }),
      pipelineEntry("국내 2", { scope: "domestic" }),
      pipelineEntry("국내 3", { scope: "domestic" }),
    ];
    expect(groupByGeography(entries).domestic.map((e) => e.project)).toEqual(["국내 1", "국내 2", "국내 3"]);
  });

  test("규제 비교도 같은 그룹핑을 쓴다 (관할권 문자열로 추측하지 않는다)", () => {
    const g = groupByGeography([
      regulationEntry("대한민국", { scope: "domestic" }),
      regulationEntry("한국"), // scope 없음 → 문자열이 한국어여도 국내가 아니다
      regulationEntry("EU", { scope: "overseas", region: "europe" }),
    ]);
    expect(g.domestic.map((e) => e.jurisdiction)).toEqual(["대한민국"]);
    expect(g.overseas.map((o) => o.region)).toEqual(["europe"]);
    expect(g.unclassified.map((e) => e.jurisdiction)).toEqual(["한국"]);
  });

  test("레거시 목록(지리 표식 없음)은 hasGeography=false — 그룹을 만들지 않는다", () => {
    const g = groupByGeography([pipelineEntry("옛 A"), pipelineEntry("옛 B")]);
    expect(g.hasGeography).toBe(false);
    expect(g.domestic).toEqual([]);
    expect(g.overseas).toEqual([]);
    expect(g.unclassified.length).toBe(2);
  });

  test("빈·비배열 입력은 빈 결과다", () => {
    for (const input of [[], null, undefined]) {
      const g = groupByGeography(input as never);
      expect(g.hasGeography).toBe(false);
      expect(g.unclassified).toEqual([]);
    }
  });

  test("입력 배열을 변이하지 않는다", () => {
    const entries = [pipelineEntry("A", { scope: "domestic" }), pipelineEntry("B")];
    const snapshot = JSON.stringify(entries);
    groupByGeography(entries);
    expect(JSON.stringify(entries)).toBe(snapshot);
  });
});

describe("resolveSectionMarketGeography — 매트릭스 우선, 레거시는 분석 축으로 폴백", () => {
  test("매트릭스 값이 있으면 그것을 쓰고, 없으면 분석 값을 쓴다", () => {
    expect(resolveSectionMarketGeography("global", null)).toBe("global");
    expect(resolveSectionMarketGeography("domestic", "global")).toBe("domestic");
    expect(resolveSectionMarketGeography(null, "global")).toBe("global");
    expect(resolveSectionMarketGeography(undefined, "domestic")).toBe("domestic");
    expect(resolveSectionMarketGeography(null, null)).toBeNull();
    expect(resolveSectionMarketGeography(undefined, undefined)).toBeNull();
  });
});

describe("normalizeSectionGeography — 전역 표시 정규화 (읽기 전용)", () => {
  test("레거시 4-B 행의 프로젝트/상태 키워드로 권역을 추론한다", () => {
    const entries: DemandPipelineEntry[] = [
      { tier: 2 as const, project: "Ontario rail signalling programme", status: "planned" },
      { tier: 2 as const, project: "Sydney metro upgrade", status: "approved" },
      { tier: 2 as const, project: "Toulouse line B extension", status: "tender" },
      { tier: 2 as const, project: "Chennai signalling contract", status: "planned" },
    ];
    const out = normalizeSectionGeography(entries, { section: "demandPipeline", marketGeography: "global" });
    expect(out.forceGrouped).toBe(true);
    expect(out.inferredCount).toBe(4);
    expect(out.entries.map((e) => [e.project, e.scope, e.region])).toEqual([
      ["Ontario rail signalling programme", "overseas", "north_america"],
      ["Sydney metro upgrade", "overseas", "apac_ex_china"],
      ["Toulouse line B extension", "overseas", "europe"],
      ["Chennai signalling contract", "overseas", "apac_ex_china"],
    ]);
    // 그룹핑도 정규화 결과로 동작한다 (원래 표식이 없어도 해외 권역 그룹이 생긴다).
    const grouped = groupByGeography(out.entries);
    expect(grouped.hasGeography).toBe(true);
    expect(grouped.overseas.map((g) => g.region)).toEqual(["apac_ex_china", "north_america", "europe"]);
    expect(grouped.domestic).toEqual([]);
  });

  test("전역 4-B — 국내 표식·한국 관할권·한국 전용 프로젝트는 제외, global 프로그램 행은 유지", () => {
    const entries = [
      pipelineEntry("한국 조선소 프로젝트", { scope: "domestic" }),
      { ...pipelineEntry("국내 미표식 프로젝트"), jurisdiction: "KR" },
      pipelineEntry("한국형 수처리 프로젝트"),
      { ...pipelineEntry("글로벌 프로그램 한국 지사"), scope: "global" as never, jurisdiction: "KR" },
      pipelineEntry("미국 공장 프로젝트", { scope: "overseas", region: "north_america" }),
      pipelineEntry("어느 곳인지 모를 프로젝트"),
    ];
    const out = normalizeSectionGeography(entries, { section: "demandPipeline", marketGeography: "global" });
    expect(out.excludedCount).toBe(3);
    expect(out.entries.map((e) => e.project)).toEqual([
      "글로벌 프로그램 한국 지사",
      "미국 공장 프로젝트",
      "어느 곳인지 모를 프로젝트",
    ]);
    expect(placeOf(out.entries[1])).toEqual({ group: "overseas", region: "north_america" });
    expect(placeOf(out.entries[2])).toEqual({ group: "unclassified" });
  });

  test("전역 4-B — scope: global인데 권역이 없는 행도 텍스트로 추론한다", () => {
    const entries = [
      { ...pipelineEntry("텍사스 교통 신호 프로젝트"), scope: "global" as never },
      { ...pipelineEntry("미확인 프로젝트"), scope: "global" as never },
    ];
    const out = normalizeSectionGeography(entries, { section: "demandPipeline", marketGeography: "global" });
    expect(out.entries.map((e) => e.region)).toEqual(["north_america", undefined]);
    expect(out.inferredCount).toBe(1);
    expect(placeOf(out.entries[1])).toEqual({ group: "unclassified" });
  });

  test("전역 5-B — 한국 전용 관할권은 제외하고 레거시 관할권 라벨로 권역을 추론한다", () => {
    const entries = [
      regulationEntry("한국"),
      regulationEntry("대한민국"),
      regulationEntry("KR"),
      regulationEntry("South Korea"),
      regulationEntry("한국", { scope: "domestic" }),
      regulationEntry("미국"),
      regulationEntry("EU"),
      regulationEntry("일본"),
      regulationEntry("중국"),
      regulationEntry("모르는 나라"),
    ];
    const out = normalizeSectionGeography(entries, { section: "regulatoryComparison", marketGeography: "global" });
    expect(out.excludedCount).toBe(5);
    expect(out.entries.map((e) => [e.jurisdiction, e.region])).toEqual([
      ["미국", "north_america"],
      ["EU", "europe"],
      ["일본", "apac_ex_china"],
      ["중국", "china"],
      ["모르는 나라", undefined],
    ]);
    const grouped = groupByGeography(out.entries);
    expect(grouped.domestic).toEqual([]);
    expect(grouped.overseas.map((g) => g.region)).toEqual(["china", "apac_ex_china", "north_america", "europe"]);
    expect(grouped.unclassified.map((e) => e.jurisdiction)).toEqual(["모르는 나라"]);
  });

  test("전역 5-B — 한국을 포함한 다관할권 행은 다른 관할권이 있으면 남긴다", () => {
    const entries = [
      regulationEntry("한국·미국"),
      { ...regulationEntry("한국, 미국"), jurisdictions: ["KR", "US"] },
      { ...regulationEntry("한국"), jurisdictions: ["KR"] },
      { ...regulationEntry("미국"), jurisdictions: ["US"] },
    ];
    const out = normalizeSectionGeography(entries, { section: "regulatoryComparison", marketGeography: "global" });
    expect(out.excludedCount).toBe(1);
    expect(out.entries.map((e) => [e.jurisdiction, e.region])).toEqual([
      ["한국·미국", "north_america"],
      ["한국, 미국", "north_america"],
      ["미국", "north_america"],
    ]);
  });

  test("명시적 global scope + 유효 권역은 그대로 두고, 이미 정규화된 결과는 멱등하다", () => {
    const entry = regulationEntry("EU", { scope: "global" as never, region: "europe" });
    const first = normalizeSectionGeography([entry], { section: "regulatoryComparison", marketGeography: "global" });
    expect(first.entries[0]).toEqual(entry);
    expect(first.inferredCount).toBe(0);
    const second = normalizeSectionGeography(first.entries, {
      section: "regulatoryComparison",
      marketGeography: "global",
    });
    expect(second.entries).toEqual(first.entries);
    expect(second.inferredCount).toBe(0);
    expect(second.excludedCount).toBe(0);
  });

  test("국내·미지 맥락은 기존 동작 그대로 — 추론·필터 없음", () => {
    for (const market of ["domestic", null] as const) {
      const entries = [
        pipelineEntry("한국 조선소 프로젝트"),
        pipelineEntry("Ontario rail programme"),
        pipelineEntry("명시적 해외", { scope: "overseas", region: "europe" }),
      ];
      const out = normalizeSectionGeography(entries, { section: "demandPipeline", marketGeography: market });
      expect(out.entries).toEqual(entries);
      expect(out.excludedCount).toBe(0);
      expect(out.inferredCount).toBe(0);
      expect(out.forceGrouped).toBe(false);
      expect(groupByGeography(out.entries).hasGeography).toBe(true); // 명시적 태그만으로 기존처럼 그룹
    }
  });

  test("입력 배열·개체를 변이하지 않는다 (저장 페이로드 불변)", () => {
    const entries = [
      pipelineEntry("Ontario rail programme"),
      pipelineEntry("한국 조선소 프로젝트", { scope: "domestic" }),
    ];
    const snapshot = JSON.stringify(entries);
    const out = normalizeSectionGeography(entries, { section: "demandPipeline", marketGeography: "global" });
    expect(JSON.stringify(entries)).toBe(snapshot);
    expect(out.entries[0]).not.toBe(entries[0]);
    expect(out.entries[0].region).toBe("north_america");
  });
});

describe("권역 라벨 — 카탈로그가 SSOT", () => {
  const flat = (cat: Record<string, unknown>) =>
    (cat.stages as Record<string, unknown>)?.s1 as Record<string, Record<string, string>>;
  test("여섯 권역 전부 ko·en 카탈로그에 비어 있지 않은 라벨을 갖는다", () => {
    for (const code of PRIOR_REGION_CODES) {
      const key = REGION_LABEL_KEYS[code];
      expect([code, typeof key]).toEqual([code, "string"]);
      expect([code, flat(ko).sizingAnalysisTabs[key]?.length > 0]).toEqual([code, true]);
      expect([code, flat(en).sizingAnalysisTabs[key]?.length > 0]).toEqual([code, true]);
    }
  });
});
