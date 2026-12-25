// 수요 파이프라인(4-B)·규제 환경(5-B)의 지리 분해 — design
// 2026-12-14-s1-geographic-splits.
//
// 저장된 두 목록은 평평하다. 화면은 그 목록을 국내 → 해외(권역별) → 미분류로
// 나눠 읽는다. 이 모듈은 그 나눗셈만 한다(순수, 저장 값 불변). 세 가지 규칙이
// 전부다:
//
//  1. 국내 = 한국. 6권역 코드(중국/아시아·북미/유럽/중동·아프리카/중남미)는
//     **해외**의 좌표이고, 국내는 그 여섯 밖의 값이다. 그래서 국내 항목에
//     `region`을 붙이지 않는다 — 붙어 있으면 모순이므로 버린다.
//  2. 확정할 수 없으면 **미분류**다. 추측하지 않는다: 언어·회사명·관할권 문자열로
//     지리를 되짚지 않고, 해외인데 권역이 없거나 모르는 권역 코드면 미분류로
//     내려온다. 미분류는 국내/해외 어느 쪽에도 세지 않는다(합계가 부풀지 않는다).
//  3. 지리 표식이 하나도 없으면 분해하지 않는다 — 규칙 이전에 저장된 버전은
//     `hasGeography: false`로 돌아가고 화면은 오늘과 같은 평면 표를 그린다.

import type { DemandPipelineEntry, GeographyScope, GeographyTags, RegulatoryComparisonEntry } from "./market-sizing.ts";
import { PRIOR_REGION_CODES, type PriorRegionCode } from "./region-prior.ts";

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const isScope = (v: unknown): v is GeographyScope | "global" => v === "domestic" || v === "overseas" || v === "global";

export const isPriorRegionCode = (v: unknown): v is PriorRegionCode =>
  typeof v === "string" && (PRIOR_REGION_CODES as readonly string[]).includes(v);

/**
 * 모델 응답에서 지리 표식을 **충실히** 읽는다 (파이프라인 파서가 쓴다).
 *
 * 깨진 값은 없음(absent)이 되고, 다른 값으로 바뀌지 않는다: 모르는 scope는 두
 * 필드 모두 버리고, 국내인데 권역이 붙어 있으면 권역만 버리고, 해외인데 권역이
 * 모르는 코드면 권역만 버린다(scope는 남는다 — 해외라는 사실은 확정이다).
 * 반환은 항상 새 객체이고 입력을 변이하지 않는다.
 */
export function readGeographyTags(raw: unknown): GeographyTags {
  if (!isRec(raw)) return {};
  const rawScope = isScope(raw.scope) ? raw.scope : undefined;
  // scope가 없거나 모르는 값이면 권역도 의미가 없다 — 권역만 보고 해외라고
  // 정하면 그것이 곧 추측이다.
  if (!rawScope) return {};
  const scope: GeographyScope = rawScope === "domestic" ? "domestic" : "overseas";
  if (scope === "domestic") return { scope };
  return isPriorRegionCode(raw.region) ? { scope, region: raw.region } : { scope };
}

/** 한 항목이 화면에서 놓이는 자리. */
export type GeographyPlace =
  | { group: "domestic" }
  | { group: "overseas"; region: PriorRegionCode }
  | { group: "unclassified" };

/**
 * 항목 하나의 자리를 정한다. `readGeographyTags`를 거친 값이든(파이프라인 저장)
 * 손으로 만든 값이든 같은 규칙으로 판정한다 — 화면은 저장 경로를 믿지 않는다.
 */
export function placeOf(entry: GeographyTags | null | undefined): GeographyPlace {
  const { scope, region } = readGeographyTags(entry);
  if (scope === "domestic") return { group: "domestic" };
  if (scope === "overseas" && region) return { group: "overseas", region };
  return { group: "unclassified" };
}

export interface OverseasGroup<T> {
  region: PriorRegionCode;
  entries: T[];
}

export interface GeographyGroups<T> {
  /** 국내(한국) 항목. */
  domestic: T[];
  /** 해외 — 항목이 있는 권역만, 카탈로그 순서(`PRIOR_REGION_CODES`). */
  overseas: Array<OverseasGroup<T>>;
  /** 지리를 확정할 수 없는 항목 (scope 없음, 또는 해외인데 권역 미확정). */
  unclassified: T[];
  /** 해외 합계 = overseas[].entries 합. 미분류는 여기에 들어가지 않는다. */
  overseasCount: number;
  /**
   * 이 목록이 지리를 하나라도 말하는가. false면 분해하지 않는다 — 규칙 이전
   * 버전(레거시)이 그대로 평면 표로 렌더된다. 항목이 0개인 목록도 false다.
   */
  hasGeography: boolean;
}

/**
 * 목록을 화면의 세 그룹으로 나눈다. 입력 순서는 그룹 안에서 보존되고, 권역
 * 하위 블록은 카탈로그 순서를 쓴다(항목이 있는 권역만 남는다 — 빈 권역은
 * 그리지 않는다). 순수 함수 — 입력 배열·객체를 변이하지 않는다.
 */
export function groupByGeography<T extends GeographyTags>(
  entries: readonly T[] | null | undefined,
): GeographyGroups<T> {
  const list = Array.isArray(entries) ? entries : [];
  const domestic: T[] = [];
  const unclassified: T[] = [];
  const byRegion = new Map<PriorRegionCode, T[]>();
  let hasGeography = false;
  for (const entry of list) {
    const place = placeOf(entry);
    if (place.group === "domestic") {
      hasGeography = true;
      domestic.push(entry);
    } else if (place.group === "overseas") {
      hasGeography = true;
      const bucket = byRegion.get(place.region);
      if (bucket) bucket.push(entry);
      else byRegion.set(place.region, [entry]);
    } else unclassified.push(entry);
  }
  const overseas = PRIOR_REGION_CODES.filter((code) => byRegion.has(code)).map((code) => ({
    region: code,
    entries: byRegion.get(code) as T[],
  }));
  return {
    domestic,
    overseas,
    unclassified,
    overseasCount: overseas.reduce((n, g) => n + g.entries.length, 0),
    hasGeography,
  };
}

/** 두 목록 타입 모두 이 모듈이 다룬다 — 화면이 같은 그룹핑을 쓴다는 표식. */
export type GeographyEntry = DemandPipelineEntry | RegulatoryComparisonEntry;

/** 6권역 한국어 라벨의 SSOT는 `region-prior.ts`이고, 화면 문구는 카탈로그가 갖는다.
 *  화면은 이 키 이름으로 `stages.s1.sizingAnalysisTabs`의 값을 찾는다(리터럴
 *  문자열이 아니라 짧은 키 — 카탈로그 키는 `regionChina` 등). */
export const REGION_LABEL_KEYS: Record<PriorRegionCode, string> = {
  china: "regionChina",
  apac_ex_china: "regionApacExChina",
  north_america: "regionNorthAmerica",
  europe: "regionEurope",
  mea: "regionMea",
  latam_row: "regionLatamRow",
};
