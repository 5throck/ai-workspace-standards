// S1 4-B(수요 파이프라인)·5-B(규제 환경)의 **읽기 시점 표시 정규화** — design
// 2026-12-14-s1-geographic-splits를 전역(global) 시장으로 확장한 표시 계층.
//
// 저장된 페이로드는 절대 바꾸지 않는다(백필·마이그레이션 없음). 이 모듈은 화면이
// 읽기 직전에 만든 **복사본**에만 다음을 적용한다:
//
//  1. 전역(global) 분석에서는 국내(한국) 전용 행을 숨긴다 — 4-B는 `scope:
//     domestic` 또는 한국 관할권(단, `scope: global`인 글로벌 프로그램 행은
//     남긴다), 5-B는 `scope: domestic` 또는 한국만 나온 관할권 행(한국 + 다른
//     관할권이 함께 있으면 다관할권 행으로 남긴다).
//  2. 지리 표식이 없는 레거시 행에는 **보수적인** 결정적 키워드/라벨 매핑으로
//     표시용 `scope: "overseas"` + `region`을 붙인다. 여러 권역이 동시에 걸리면
//     추측하지 않고 미분류로 둔다.
//  3. 국내/미지의(legacy) 맥락은 기존 동작 그대로다 — 입력을 건드리지 않는다.
//
// 순수 함수: 입력 배열·객체를 변이하지 않는다.

import { COUNTRY_GEO_BUCKETS } from "./geo-bridge.ts";
import type { MarketGeography } from "./market-pinning.ts";
import type { DemandPipelineEntry, RegulatoryComparisonEntry } from "./market-sizing.ts";
import { PRIOR_REGION_CODES, type PriorRegionCode } from "./region-prior.ts";
import keywords from "./s1-section-geography-keywords.json";
import { isPriorRegionCode, readGeographyTags } from "./sizing-geography.ts";

export type SizingSectionKind = "demandPipeline" | "regulatoryComparison";
export type SizingGeographyEntry = DemandPipelineEntry | RegulatoryComparisonEntry;

export interface NormalizedSectionGeography<T extends SizingGeographyEntry> {
  /** 표시용(복사본 포함) 항목 목록. 입력은 변이되지 않는다. */
  entries: T[];
  /** 전역 분석에서 한국 전용으로 제외한 행 수. */
  excludedCount: number;
  /** 레거시 행에 표시용 권역을 추론해 붙인 수. */
  inferredCount: number;
  marketGeography: MarketGeography | null;
  /**
   * 전역 맥락에서 항목이 남아 있으면 그룹을 강제한다 — 전부 미분류여도
   * 레거시 평면 표로 되돌아가지 않고 미분류 그룹만 그린다.
   */
  forceGrouped: boolean;
}

/** 매트릭스의 지리 축이 우선이고, 없으면(레거시 버전) 분석의 지리 축을 쓴다. */
export function resolveSectionMarketGeography(
  matrixMarketGeography?: MarketGeography | null,
  analysisMarketGeography?: MarketGeography | null,
): MarketGeography | null {
  if (matrixMarketGeography === "global" || matrixMarketGeography === "domestic") return matrixMarketGeography;
  if (analysisMarketGeography === "global" || analysisMarketGeography === "domestic") return analysisMarketGeography;
  return null;
}

type KeywordRules = Record<PriorRegionCode, readonly string[]>;

// 매칭 토큰은 UI 문구가 아니라 결정적 키워드 사전이다 — 로케일 카탈로그가 아니라
// 이 기능 전용 JSON 사전에 둔다(i18n-lint는 TS 소스의 한국어 코드 리터럴을 본다).
const REGULATORY_REGION_TERMS: KeywordRules = keywords.regulatory;
const DEMAND_REGION_TERMS: KeywordRules = keywords.demand;
const KOREA_TERMS: readonly string[] = keywords.koreaTerms;

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** ASCII 토큰은 단어 경계로, 한국어/비ASCII는 부분 문자열로 찾는다. */
function containsTerm(haystackLower: string, term: string): boolean {
  const needle = term.toLowerCase();
  if (/^[a-z0-9 .]+$/.test(needle)) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(needle)}([^a-z0-9]|$)`);
    return re.test(haystackLower);
  }
  return haystackLower.includes(needle);
}

function containsKoreaMarker(text: string): boolean {
  const lower = text.toLowerCase();
  return KOREA_TERMS.some((term) => containsTerm(lower, term));
}

function isKoreaIdentifier(value: string): boolean {
  const s = value.trim();
  if (!s) return false;
  const upper = s.toUpperCase();
  if (upper === "KR" || upper === "KOR") return true;
  const lower = s.toLowerCase();
  return KOREA_TERMS.some((term) => containsTerm(lower, term));
}

function regionsFromText(text: string, rules: KeywordRules): Set<PriorRegionCode> {
  const lower = text.toLowerCase();
  const found = new Set<PriorRegionCode>();
  for (const code of PRIOR_REGION_CODES) {
    if (rules[code].some((term) => containsTerm(lower, term))) found.add(code);
  }
  return found;
}

/** ISO alpha-2 → 6권역 코드. 한국(KR)은 국내이므로 권역이 아니다. */
function regionFromIsoCode(value: string): PriorRegionCode | null {
  const upper = value.trim().toUpperCase();
  if (upper.length !== 2 || upper === "KR") return null;
  if (upper === "CN") return "china";
  if (upper === "TR") return "mea";
  const bucket = COUNTRY_GEO_BUCKETS[upper];
  switch (bucket) {
    case "north_america":
      return "north_america";
    case "latin_america":
      return "latam_row";
    case "europe":
      return "europe";
    case "middle_east":
    case "africa":
      return "mea";
    case "east_asia":
    case "south_asia":
    case "southeast_asia":
    case "oceania":
      return "apac_ex_china";
    default:
      return null;
  }
}

function uniqueRegion(regions: ReadonlySet<PriorRegionCode>): PriorRegionCode | null {
  if (regions.size !== 1) return null;
  const [only] = [...regions];
  return only ?? null;
}

function copyOverseas<T extends SizingGeographyEntry>(entry: T, region: PriorRegionCode): T {
  return { ...entry, scope: "overseas", region };
}

// ── 4-B 수요 파이프라인 ──────────────────────────────────────────────────────

function demandText(entry: DemandPipelineEntry): string {
  return [entry.project, entry.status, entry.relatedDemandIndustry ?? ""]
    .filter((s) => typeof s === "string" && s)
    .join(" ");
}

function demandRegions(entry: DemandPipelineEntry): Set<PriorRegionCode> {
  const found = new Set<PriorRegionCode>();
  const jurisdiction = typeof entry.jurisdiction === "string" ? entry.jurisdiction.trim() : "";
  if (jurisdiction) {
    const iso = regionFromIsoCode(jurisdiction);
    if (iso) found.add(iso);
    for (const code of regionsFromText(jurisdiction, DEMAND_REGION_TERMS)) found.add(code);
  }
  for (const code of regionsFromText(demandText(entry), DEMAND_REGION_TERMS)) found.add(code);
  return found;
}

function normalizeDemandEntries(entries: readonly DemandPipelineEntry[]) {
  const out: DemandPipelineEntry[] = [];
  let excludedCount = 0;
  let inferredCount = 0;
  for (const entry of entries) {
    const tags = readGeographyTags(entry);
    if (tags.scope === "domestic") {
      excludedCount++;
      continue;
    }
    if (tags.scope === "overseas" && tags.region && isPriorRegionCode(tags.region)) {
      out.push(entry);
      continue;
    }
    const explicitOverseas = tags.scope === "overseas";
    const regions = demandRegions(entry);
    if (explicitOverseas) {
      const region = uniqueRegion(regions);
      if (region) {
        out.push(copyOverseas(entry, region));
        inferredCount++;
      } else out.push(entry);
      continue;
    }
    // scope 없음 — 한국 관할권이면 전역 화면에서 제외한다.
    const jurisdiction = typeof entry.jurisdiction === "string" ? entry.jurisdiction : "";
    if (isKoreaIdentifier(jurisdiction)) {
      excludedCount++;
      continue;
    }
    if (regions.size === 1) {
      const region = uniqueRegion(regions);
      if (region) {
        out.push(copyOverseas(entry, region));
        inferredCount++;
        continue;
      }
    }
    if (regions.size > 1) {
      // 여러 권역이 걸리면 추측하지 않고 미분류로 둔다.
      out.push(entry);
      continue;
    }
    if (containsKoreaMarker(`${jurisdiction} ${demandText(entry)}`)) {
      excludedCount++;
      continue;
    }
    out.push(entry);
  }
  return { entries: out, excludedCount, inferredCount };
}

// ── 5-B 규제 환경 ────────────────────────────────────────────────────────────

function regulatoryLabels(entry: RegulatoryComparisonEntry): string[] {
  const labels: string[] = [];
  if (Array.isArray(entry.jurisdictions)) {
    for (const value of entry.jurisdictions) {
      if (typeof value === "string" && value.trim()) labels.push(value);
    }
  }
  if (typeof entry.jurisdiction === "string" && entry.jurisdiction.trim()) labels.push(entry.jurisdiction);
  return labels;
}

function isKoreaOnlyJurisdictionText(text: string): boolean {
  const segments = text
    .split(/[,/·;&]|\s+(?:and|\uBC0F)\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return false;
  if (!segments.some((seg) => containsKoreaMarker(seg) || isKoreaIdentifier(seg))) return false;
  return segments.every((seg) => isKoreaIdentifier(seg));
}

function isKoreaOnlyRegulatory(entry: RegulatoryComparisonEntry): boolean {
  const jurisdictions = Array.isArray(entry.jurisdictions)
    ? entry.jurisdictions.filter((j): j is string => typeof j === "string" && j.trim().length > 0)
    : [];
  if (jurisdictions.length > 0) return jurisdictions.every((j) => isKoreaIdentifier(j));
  return typeof entry.jurisdiction === "string" && isKoreaOnlyJurisdictionText(entry.jurisdiction);
}

function regulatoryRegions(entry: RegulatoryComparisonEntry): Set<PriorRegionCode> {
  const found = new Set<PriorRegionCode>();
  for (const label of regulatoryLabels(entry)) {
    const iso = regionFromIsoCode(label);
    if (iso) found.add(iso);
    for (const code of regionsFromText(label, REGULATORY_REGION_TERMS)) found.add(code);
  }
  return found;
}

function normalizeRegulatoryEntries(entries: readonly RegulatoryComparisonEntry[]) {
  const out: RegulatoryComparisonEntry[] = [];
  let excludedCount = 0;
  let inferredCount = 0;
  for (const entry of entries) {
    const tags = readGeographyTags(entry);
    if (tags.scope === "domestic") {
      excludedCount++;
      continue;
    }
    if (isKoreaOnlyRegulatory(entry)) {
      excludedCount++;
      continue;
    }
    if (tags.scope === "overseas" && tags.region && isPriorRegionCode(tags.region)) {
      out.push(entry);
      continue;
    }
    const explicitOverseas = tags.scope === "overseas";
    const region = uniqueRegion(regulatoryRegions(entry));
    if (explicitOverseas) {
      if (region) {
        out.push(copyOverseas(entry, region));
        inferredCount++;
      } else out.push(entry);
      continue;
    }
    if (region) {
      out.push(copyOverseas(entry, region));
      inferredCount++;
    } else out.push(entry);
  }
  return { entries: out, excludedCount, inferredCount };
}

// ── 공개 진입점 ──────────────────────────────────────────────────────────────

/**
 * 전역(global)일 때만 표시용 정규화한다. 국내·미지 맥락은 원본 항목 순서/값을
 * 그대로 돌려준다(기존 화면 동작 불변). 입력 배열·개체는 변이하지 않는다.
 */
export function normalizeSectionGeography<T extends SizingGeographyEntry>(
  entries: readonly T[] | null | undefined,
  options: { section: SizingSectionKind; marketGeography?: MarketGeography | null },
): NormalizedSectionGeography<T> {
  const list = Array.isArray(entries) ? entries : [];
  const market =
    options.marketGeography === "global" || options.marketGeography === "domestic" ? options.marketGeography : null;
  if (market !== "global") {
    return {
      entries: [...list],
      excludedCount: 0,
      inferredCount: 0,
      marketGeography: market,
      forceGrouped: false,
    };
  }
  const normalized =
    options.section === "demandPipeline"
      ? normalizeDemandEntries(list as readonly DemandPipelineEntry[])
      : normalizeRegulatoryEntries(list as readonly RegulatoryComparisonEntry[]);
  return {
    entries: normalized.entries as T[],
    excludedCount: normalized.excludedCount,
    inferredCount: normalized.inferredCount,
    marketGeography: market,
    forceGrouped: normalized.entries.length > 0,
  };
}
