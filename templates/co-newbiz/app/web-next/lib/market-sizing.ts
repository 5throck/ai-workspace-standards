// Market-sizing matrix schema.
//
// `SizingMatrix` is THE contract between the systematic-market-sizing
// pipeline (which generates a matrix for a new industry via LLM + persisted
// data) and the /market report UI (which renders any matrix with the same
// rich charts). The historical hydraulic-breaker research matrix is not a
// code constant — it is persisted as a regular analysis version
// (ADR-0112).

import { hasGroundedEqualShare, type PriorRegionCode, type RegionPrior } from "./region-prior.ts";
import type { MarketGeography } from "./market-pinning.ts";
import type { KoreaEvidenceType, SectionScope } from "./section-scope.ts";
import { formatPct, pctPoints } from "./format.ts";
import type {
  MarketSourceDecision,
  SourcedRegionalModel,
  SourcedRegionalReconciliation,
} from "./market-sourced-regional-model.ts";
import type { CorrectionScope } from "./sizing-correction.ts";
import type { EvidenceAcquisitionMetadata } from "./s1-evidence-acquisition.ts";
import { catalogText, prose, type ProseValue } from "./localization/prose.ts";

function ms(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.marketSizing.${suffix}`, params);
}
import type { SegmentAxis } from "./segment-axis.ts";
import type { SourceLineage } from "./s1-citation-extract.ts";

export type { MarketGeography, KoreaEvidenceType, SectionScope };
export { HOME_MARKET_ISO } from "./market-pinning.ts";

export const SEGMENTS = [
  { code: "construction", label: catalogText("ko", "components.marketSizing.segment.construction") },
  { code: "mining", label: catalogText("ko", "components.marketSizing.segment.mining") },
  { code: "other", label: catalogText("ko", "components.marketSizing.segment.other") },
] as const;
/**
 * Industry-agnostic fallback segments (Wave C-3, pilot-009 D-7). Used by the
 * pipeline when the LLM did not define industry segments (offline / failed).
 * The heavy-industry SEGMENTS above stay only for legacy matrices that carry
 * no `segments` of their own.
 */
export const GENERIC_SEGMENTS = [
  { code: "primary_demand", label: catalogText("ko", "components.marketSizing.segment.primary_demand") },
  { code: "secondary_demand", label: catalogText("ko", "components.marketSizing.segment.secondary_demand") },
  { code: "other_demand", label: catalogText("ko", "components.marketSizing.segment.other_demand") },
] as const;
export type SegmentCode = (typeof SEGMENTS)[number]["code"];

export interface AnchorSource {
  label: string;
  estimate: number;
  status: "consensus" | "excluded";
  /** New writes store ProseRef parts + optional LLM model note string; legacy rows hold a string. */
  note: ProseValue[];
  /** 추정 방법론 (선택) — 톱다운/바텀업/프록시 등, 있으면 앵커 신뢰도 판단에 사용 */
  methodology?: ProseValue;
  /** 소스 원문 URL (선택) */
  sourceUrl?: string;
  /** 소스 기준 시점 (선택, ISO 날짜) */
  asOf?: string;
  /** 증거 등급 (선택, 추가형) — design 2026-12-11-anchor-source-dedup 개정
   *  2026-12-14 §2 / DEC-20261214-08. `verified` = 파이프라인이 인용을 실제로
   *  가져온 항목(웹 접지 풀: URL이 발췌 검증을 통과했다). `recollection` = 모델
   *  기억(URL이 있어도 파이프라인이 가져온 적이 없으면 주장이지 근거가 아니다).
   *  부재 = 규칙 이전 버전 — 이전 항목은 URL 유무로만 읽는다. */
  evidenceClass?: "verified" | "recollection";
  // ── 권역 분해 증거 (선택 6개) — design 2026-12-14-region-share-benchmark-prior
  // §4.1 D1/D2/D13. 앵커를 구성한 그 출처가 함께 말한 지리다. 새 데이터셋도, 산업
  // 프로파일 필드도 아니다 — 앵커 추출 호출 1회의 스키마가 더 읽는 선택 필드이고,
  // 필드 부재는 "그 출처가 분해를 주지 않았다"는 사실 그대로다(규칙 이전 버전은
  // 이 필드가 없고, prior 없음은 `anchor.regionPrior.state: "none"`으로 구분된다).
  /** 공표 유형 (선택) — R4 공표 계층. company_filing | trade_association |
   *  commissioned_research | trade_press | generic_web | llm_prior */
  sourceType?: string;
  /** 분해의 기준 연도 (선택) — H3 시점 거리·R2의 입력 */
  year?: number;
  /** 6권역 점유율(%, 공표값 그대로 — 정규화하지 않는다) (선택) */
  regionSplit?: Record<string, number>;
  /** 분해의 기준 (선택) — `revenue`만 자격(H1). 물량·대수 기반은 다른 양이다. */
  regionSplitBasis?: string;
  /** 원문 라벨 → 6권역 코드 해석의 기록 (선택, 예: `NA=북미, EMEA=중동·아프리카`)
   *  — 해석이 기록되지 않은 분해는 자격을 통과하지 못한다(§3.3-3, R1 리스크). */
  regionSplitMap?: string;
  /** 자체 정합 판정 결과 (선택) — `passed` | `sum_only` | `rejected:<사유>`.
   *  `sum_only`는 지역 총액이 없어 자체 총액 대조가 **불가능**했다는 뜻이다. */
  regionSplitCheck?: string;
  /** Self-reported CAGR (fraction) for single-source pinning (선택). */
  cagr?: number;
  /** Revenue/size hard fields (선택 — defaults revenue/size/USD/nominal). */
  basis?: string;
  sizeMetric?: string;
  currency?: string;
  nominal?: boolean;
  /** Per-value market geography evidence (선택 — D-21). */
  marketGeographyEvidence?: string;
  marketGeographyDeclared?: string;
  /** Segment split + CAGRs published by this source (선택 — fallback segment source). */
  segmentSplit?: {
    shares: Record<string, number>;
    cagrs?: Record<string, number>;
    labels?: Record<string, string>;
    taxonomyVersion?: string;
  };
  /** Country-level figures published by this source (선택 — §6.2). */
  countryFigures?: Array<Record<string, unknown>>;
  /** Future published sizes S_P(T) (선택). */
  futureSizes?: Array<{ year: number; sizeB: number }>;
  // ── Phase 2 source-acquisition metadata (additive; design D-5/D-7/D-8/D-10) ──
  /** Short verbatim quote (<= 500 chars) verified against the fetched source text. */
  quote?: string;
  /** Extraction path that produced this source: snippet | full_text | pdf | table. */
  extractionSource?: "snippet" | "full_text" | "pdf" | "table";
  /** Actual document URL the quote was extracted from (alias of sourceUrl metadata). */
  extractedFrom?: string;
  reportTitle?: string;
  publisher?: string;
  author?: string;
  publishedAt?: string;
  fetchedAt?: string;
  credibilityTier?: number;
  sourceCategory?: string;
  reportUrl?: string;
  /** Unit/currency conversion metadata (original value kept beside normalized USD billions). */
  fxRate?: number;
  fxDate?: string;
  originalValue?: number;
  originalUnit?: string;
  /** Citation snowballing provenance (kind cited_reference, depth, citing URL, verification). */
  lineage?: SourceLineage;
}

// ── 지리 축 (design 2026-12-14-s1-geographic-splits) ─────────────────────────
// 수요 파이프라인(4-B)과 규제 환경(5-B)은 평평한 목록으로 저장된다. 사용자는 그
// 목록을 국내 / 해외(권역별) / 미분류로 나눠 읽는다. 분해는 **표시 축**이며 저장
// 스키마의 필수 항목이 아니다 — 두 필드 모두 선택이고, 없으면 미분류다(규칙
// 이전 버전은 이 필드 자체가 없고 그대로 렌더된다). 그래서 이 축은 "국내"가
// 무엇인지를 6권역 코드에 끼워 넣지 않는다: 국내(한국)는 6권역 **밖**의 값이고,
// 해외 항목만 6권역 코드 하나를 갖는다.
/** 지리 범위 — 국내(한국) 또는 해외. */
export const GEOGRAPHY_SCOPES = ["domestic", "overseas"] as const;
export type GeographyScope = (typeof GEOGRAPHY_SCOPES)[number];

/** 4-B·5-B 항목이 함께 지는 지리 표식. 둘 다 선택 — 미확정이면 필드가 없다. */
export type GeographyTagScope = GeographyScope | SectionScope;

export interface GeographyTags {
  /** 국내/해외 구분 (선택). 없으면 미분류. `global`은 `overseas`로 읽는다. */
  scope?: GeographyTagScope;
  /** 해외일 때의 6권역 코드 (선택). 국내에는 없다 — 국내는 6권역 밖이다. */
  region?: PriorRegionCode;
}

/** 수요 파이프라인 항목 — 향후 착공/발주가 예정된 개별 프로젝트 (S1 근거 강화용, 선택). */
export interface DemandPipelineEntry extends GeographyTags {
  /** 1(확정) ~ 4(초기 검토) 등 신뢰도 티어 */
  tier: 1 | 2 | 3 | 4;
  project: string;
  status: ProseValue;
  /** 상업운전(가동) 목표 시점 (선택) */
  codTarget?: string;
  sourceUrl?: string;
  /** ADR-0129 — 큐레이션된 전방/전전방 수요 산업 중 이 프로젝트와 관련된 산업명 (선택, 매칭 불명확하면 생략) */
  relatedDemandIndustry?: string;
  /** ISO alpha-2 jurisdiction ("KR" for domestic rows). */
  jurisdiction?: string;
  /** Korea's role when a Korean project is part of a global programme. */
  koreaRole?: string;
  scopeEvidence?: string;
}

/** Regulatory carve-in classification — human-authored (R-12, D-25). */
export interface RegulatoryClassification {
  bindsKorea: boolean;
  bindingInstrument?: string;
  koreaImplementingLaw?: string;
  effectiveForKorea?: string;
  classifiedBy: string;
  classifiedAt: string;
  classificationStatus: "confirmed" | "proposed";
  decId?: string;
}

/** 규제 환경 비교 항목 — 국가/관할권별 규제 상태 (선택). */
export interface RegulatoryComparisonEntry extends GeographyTags {
  jurisdiction: string;
  item: string;
  status: ProseValue;
  /** 1차 소스로 직접 확인했는지 여부 — false면 추정/간접 확인 */
  confirmedDirectly: boolean;
  sourceUrl?: string;
  asOf?: string;
  /** Canonical jurisdiction list (ISO alpha-2 / multi); legacy `jurisdiction` kept. */
  jurisdictions?: string[];
  classification?: RegulatoryClassification;
  scopeEvidence?: string;
}

/** Foreign regulator affecting Korean persons — separate global-only collection
 *  (R-12 exemption from the regulatoryComparison section-scope check). */
export interface RegulatoryGlobalNote {
  regulator: string;
  jurisdiction: string;
  instrument: string;
  affectsKorea: true;
  scope: "global";
  basis: string;
  sourceUrl?: string;
  asOf?: string;
}

/** 섹션별 신뢰도 등급 (선택) — 리포트 섹션 단위로 근거 품질을 표기한다. */
export interface SectionConfidenceEntry {
  section: ProseValue;
  grade: "A" | "B" | "B-" | "C" | "C-" | "D";
  note?: ProseValue;
}

/** Kill criteria 제안 — 분석가가 검토할 조기 중단/보류 기준 후보 (선택). */
export interface KillCriteriaProposal {
  name: string;
  thresholdText: string;
  rationale: string;
  severity: "low" | "medium" | "high";
}

/** 검증 원장 항목 — 개별 주장에 대한 확인/미확인/판단필요 상태 (선택). */
export interface VerificationEntry {
  claim: ProseValue;
  status: "confirmed" | "could_not_verify" | "needs_judgement";
  note?: ProseValue;
}
export interface MatrixRegion {
  code: string;
  label: string;
  weight: number; // regional weight, %
  mix: Record<string, number>; // segment mix, % (keyed by matrix segment code)
  adjustment: ProseValue;
  /** 이 권역의 셀 하나라도 폴백(균일 기준선·0.05 CAGR)으로 채워졌는지 (선택) —
   *  design 2026-12-11-region-degeneracy-detection. "llm"은 모든 셀이 LLM 응답에서
   *  왔을 때만(보수적 판정 — 부분 추정 권역이 온전히 추정된 것처럼 보이지 않게 한다).
   *  "user"는 사람이 그 권역의 실제 수치(가중치·믹스·CAGR)를 넣었다는 뜻으로, 더는
   *  폴백이 아니다(design 2026-12-12-s1-consistency §5.6) — 화면은 "user"에 폴백
   *  칩을 보이지 않는다. */
  valueOrigin?: "llm" | "fallback" | "user";
  /** baseline+CAGR 시그니처가 정확히 동일한 다른 권역 코드들 (선택, 퇴화 그룹) —
   *  이번 런이 감지했을 때만 존재한다(런 단위 기록, ADR-0005 run attribution). */
  degenerateWith?: string[];
  // ── 권역 prior 편차 (선택 4개) — design 2026-12-14-region-share-benchmark-prior
  // §4.1 D10/D13. 편차는 **파이프라인이 계산**하고 모델에게 묻지 않는다(모델이 자기
  // 편차를 적으면 산술 오류가 검증 없이 통과한다). 필드 **부재**는 규칙 이전 버전
  // (주장 없음)이고, `weightBasis: "ungrounded"`는 규칙 이후 근거 없음이다.
  /** 채택된 prior 출처의 값(%p) (선택) — prior가 없으면 필드 자체가 없다. */
  priorWeight?: number;
  /** round3(model − prior), %p (선택) */
  weightDeviationPp?: number;
  /** 기계 판정 (선택) — prior(인용) | model | model_unexplained | ungrounded.
   *  모델에게 종류를 묻지 않는다(되읊기를 추정으로 보고할 인센티브가 있다). */
  weightBasis?: "prior" | "model" | "model_unexplained" | "ungrounded";
  /** 근거 필수 조건에서만 존재하는 조정 이유 (선택) */
  weightAdjustmentReason?: string;
}
export interface CrossValidationClaim {
  claim: ProseValue;
  status: "confirmed" | "directional" | "impossible";
  evidence: ProseValue;
}
export interface ChainGrade {
  grade: string;
  statisticalHops: number;
  note: ProseValue;
}

/**
 * 산업 사슬 방향 분석 — 산업이 가치사슬에서 어디에 위치하는지에 따라 분석
 * 방향이 갈린다. Downstream(완제품·수요처 쪽) 산업은 전방/전전방(수요처의
 * 수요처)을, Upstream(원자재·부품 쪽) 산업은 후방/후후방(공급처의 공급처)을
 * 분석해야 수요·공급 구조가 온전히 파악된다.
 */
export interface ChainDirection {
  position: "upstream" | "midstream" | "downstream";
  note: ProseValue;
  /** 분석 대상 인접 산업 (relation은 산업 위치에 따라 전방계 또는 후방계) */
  relatedIndustries: Array<{ relation: string; name: string; note?: ProseValue }>;
}
/**
 * 경쟁 구조 (S1 competitive-intelligence activity 산출) — 시장 집중도와
 * 주요 플레이어. LLM 추정이며 공시 대조 전 상태임을 note에 명시한다.
 */
export interface CompetitiveStructure {
  /** 시장 구조 요약 (독점/과점/독과점/경쟁 정도, 집중도 정성 코멘트) */
  structure: ProseValue;
  players: Array<{
    name: string;
    tier: "leader" | "challenger" | "niche";
    note: ProseValue;
    /** 기술 유형 (선택, 예: PWR/BWR/SMR 등 산업별 기술 분류) */
    techType?: string;
    /** 설비용량 MWe (선택) */
    capacityMWe?: number;
    /** 프로젝트/사업 진행 상태 (선택) */
    projectStatus?: string;
    /** 근거 참조 (선택) */
    evidenceRef?: string;
    /** 산업별 특성 속성 (동적 컬럼 — 예: 공정 노드, 상용화 단계, 주력 시장. ADR-0092 확장) */
    attributes?: Array<{ label: string; value: string }>;
    // D-24 evidence ladder (R-12) — domestic inclusion requires a presence type
    // AND koreaPresence=true; unknown goes to unconfirmed[] with a warning.
    koreaPresence?: boolean;
    koreaEvidenceType?: KoreaEvidenceType;
    koreaEvidenceRef?: string;
    koreaRoleInGlobal?: string;
    nonKoreaEvidence?: boolean;
    scopeEvidence?: string;
  }>;
  scope?: SectionScope;
  scopeEvidence?: string;
  /** D-24: players with unknown Korean presence evidence (warning, not excluded). */
  unconfirmed?: Array<{ name: string; reason: string }>;
}

export interface QualitativeFactors {
  /** 정성 분석 — 기회 요인 (수요 촉발, 규제, 기술 전환 등) */
  opportunityFactors: ProseValue[];
  /** 정성 분석 — 위험 요인 (공급 제약, 대체재, 가격 변동성, 지정학 등) */
  riskFactors: ProseValue[];
  /** 입수 출처 (글로벌 기관·증권사·통계·뉴스) — 출처 명기 필수 */
  sources?: Array<{ title: string; url: string; snippet?: string }>;
}

/**
 * 외부 미래 전망 대비 격차 분석 (step 5-B). 과거 데이터 기반 CAGR 외삽과
 * 입수된 외부 미래 추정치가 갈리는 경우, 어떤 요인(신규·강화 드라이버)이
 * 그 격차를 만드는지 기록한다. 외부 전망이 없으면 undefined — 기존 CAGR
 * 외삽 방식을 그대로 사용한다.
 */
export interface ExternalForecastGap {
  sourceLabel: string;
  targetYear: number;
  marketSize: number; // $B, external estimate at targetYear
  cagr?: number; // external implied/stated CAGR (fraction)
  note: ProseValue;
  /** Our base-scenario projection at targetYear, $B (computed, not asked). */
  ourMarketSize?: number;
  /** (external / ours - 1) × 100 at targetYear. */
  gapPct?: number;
  /** LLM analysis: which drivers explain the gap (incl. new drivers). */
  gapAnalysis?: ProseValue;
  newDrivers?: string[];
  /** ADR — 보정 루프: CAGR 기준 상대 격차(%)와 크기 기준 격차의 구분.
   *  cagrBasis=true면 gapPct가 아닌 cagrGapPct가 격차의 본 뜻이다. */
  cagrGapPct?: number;
  cagrBasis?: boolean;
  /** 웹 검색 접지 출처 URL (선택, v1.3.0) — 발췌에서 추출한 전망에만 실린다
   *  (LLM 선험·기록 참조 경로에는 없다 — provenance 솔직 표기). */
  sourceUrl?: string;
  /** D-26: growth gap is not computed across mismatched horizons. */
  gapStatus?: "computed" | "horizon_mismatch";
}

/**
 * 외부 참조 규모 일치 인용 (design 2026-11-06-s1-quantitative-web-grounding,
 * amendment 2026-11-12) — 기록된 외부 참조의 규모가 우리 기준선 외삽치(참조
 * target_year 기준)와 ±ANCHOR_CITATION_TOLERANCE_PCT 안에 들어오면 그 참조를
 * 앵커의 근거로 인용한다. 새 인용 저장소 없음 — 매트릭스 페이로드에만 실린다
 * (2026-11-06 설계의 R3/R9 인용 패턴과 동일한 원칙).
 */
export interface ExternalReferenceMatch {
  referenceId: string;
  sizeB: number;
  deviationPct: number;
  sourceUrl?: string | null;
}

/**
 * 사람 보정의 변경 기록 (design 2026-12-12-s1-consistency §5.4) — 매트릭스
 * 페이로드 안에 누적한다(새 테이블·마이그레이션 없음). 버전은 불변 스냅샷이고
 * (ADR-0005) 기록은 스냅샷과 같이 가야 하므로 페이로드가 저장소다. 감사는
 * `audit_log`에 따로 남는다(`market_sizing_analysis.correct`).
 */
export type MatrixCorrectionChangeKind = "anchor" | "weight" | "mix" | "cagr" | "band" | "band_remove";

/** 문서화된 더 넓은 밴드의 두 경계(성장률 소수) — design §4.7. */
export interface CagrBand {
  down: number;
  up: number;
}

export interface MatrixCorrectionChange {
  kind: MatrixCorrectionChangeKind;
  region?: string;
  segment?: string;
  /**
   * 바뀐 값의 앞뒤. `band`이면 `down` 경계다 — 두 경계는 `band`가 함께 진다
   * (한 숫자로는 밴드를 말할 수 없다). 다른 종류는 그 값 자체다.
   *
   * `band_remove`에는 `to`가 **없다**(design §10.8, DEC-20261214-02). 제거 뒤에
   * 남는 값은 모델이 유도한 밴드이고, 그것을 `to`로 적으면 "이 숫자로 바꿨다"는
   * 거짓이 된다 — 제거는 `removed: true`가 말한다.
   */
  from: number;
  to?: number;
  /** `band_remove`의 표식 — 오버라이드가 **없어졌다**(값이 바뀐 것이 아니다). */
  removed?: boolean;
  /**
   * `band` 종류의 전체 앞뒤 (§5.7 조각 2). `from`은 **유효했던** 밴드(오버라이드가
   * 없으면 기본 밴드 0.5c–1.55c)이고 `fromOverride`가 그 앞 상태가 문서화된
   * 오버라이드였는지 말한다 — "기본 → 오버라이드"와 "오버라이드 변경"을 구분한다.
   * `band_remove`는 `to: null`이다(뒤에 오버라이드가 없다 = 모델의 밴드, 미리보기
   * 셀의 `null`과 같은 뜻).
   */
  band?: { from: CagrBand; to: CagrBand | null; fromOverride: boolean };
  /** 비례 재정규화로 함께 움직인 값(조용한 재스케일 금지 — 전부 보인다). */
  renormalized?: Array<{ region: string; segment?: string; from: number; to: number }>;
}

export interface MatrixCorrectionRecord {
  /** 그 버전 안에서 1부터. */
  seq: number;
  /** 이 보정이 만든 버전 번호. */
  version_no: number;
  /** ISO 시각. */
  at: string;
  /** userId. */
  by: string;
  reason: string;
  changes: MatrixCorrectionChange[];
}

// ── 사람 보정 API 계약 (design 2026-12-12-s1-consistency §5.2·§5.5) ──────────
// 두 라우트(preview·저장)가 같은 본문을 받고, UI가 미리보기를 그리는 타입이다.
// 서버 계산 모듈(sizing-correction.ts)은 DB 그래프를 끌어오므로 클라이언트가
// import하지 않는다 — 계약 타입은 이 import 없는 스키마 모듈에 둔다.

export interface CorrectionRequestChange {
  kind: MatrixCorrectionChangeKind;
  region?: string;
  segment?: string;
  /** 새 값 — 가중치·믹스는 %, 앵커는 $B, CAGR은 소수(0–0.25). `band`·`band_remove`에는 없다. */
  to?: number;
  /** `band` 전용 — 새 밴드의 하한·상한(성장률 소수). §4.7 범위: 0 ≤ down ≤ c ≤ up ≤ 0.25. */
  down?: number;
  up?: number;
}

export interface CorrectionRequestBody {
  /** 낙관적 동시성 — 저장 직전 확인한 최신 버전 번호. */
  base_version_no: number;
  reason: string;
  changes: CorrectionRequestChange[];
  /** D-8 two modes: keep (default) or unpin (explicit confirm + reason). */
  mode?: "keep" | "unpin";
  confirm?: boolean;
}

/** 보정 정합 위반 — 수치 정합 5코드 + 축 위반(SEGMENT_AXIS)이 한 목록에 실린다. */
export interface CorrectionViolation {
  code: string;
  region?: string;
  segment?: string;
  detail: string;
}

export interface CorrectionPreviewRegion {
  code: string;
  label: string;
  weightFrom: number;
  weightTo: number;
  /** 비례 재정규화로 움직인 값(사람이 바꾼 값이 아니다) — 다른 표식으로 보인다. */
  renormalized: boolean;
  total2026From: number;
  total2026To: number;
  /** 셀에서 계산한 보정 후 점유율(%) — weightTo와 같은 수여야 한다. */
  shareTo: number;
}

export interface CorrectionPreviewCell {
  region: string;
  segment: string;
  from: number;
  to: number;
  cagr: number;
  /** CAGR 보정 전 값 — CAGR 칸이 "전 → 후"를 보일 수 있게(§5.7 조각 2). */
  cagrFrom?: number;
  proj2030From: number;
  proj2030To: number;
  /**
   * 문서화된 밴드 오버라이드의 앞뒤 (§4.7·§5.7 조각 2) — 어느 쪽이든 오버라이드가
   * 있는 셀에만 있다. `null`은 "오버라이드 없음"(기본 밴드 0.5c–1.55c)이라는 뜻이고,
   * 기본 밴드 수치는 여기 싣지 않는다(`bandFor`가 저장 값에서 계산한다).
   */
  band?: { from: CagrBand | null; to: CagrBand | null };
}

/** 확인 전 사람이 보는 것 (§5.5) — 앞뒤 비교. */
export interface CorrectionPreview {
  base_version_no: number;
  new_version_no: number;
  anchor: { from: number; to: number };
  regions: CorrectionPreviewRegion[];
  segments: Array<{ code: string; label: string }>;
  cells: CorrectionPreviewCell[];
  summary: {
    total2026From: number;
    total2026To: number;
    total2030From: number;
    total2030To: number;
    bottomUpCagrFrom: number;
    bottomUpCagrTo: number;
    /** Which rate each side is — `last_leg` means a reversed composite, shown with its legs. */
    bottomUpCagrFromBasis?: "single" | "last_leg";
    bottomUpCagrToBasis?: "single" | "last_leg";
    bottomUpCagrFromLegs?: SizingCagrLeg[];
    bottomUpCagrToLegs?: SizingCagrLeg[];
    externalGapFrom: number | null;
    externalGapTo: number | null;
    calibrationTriggeredFrom: boolean;
    calibrationTriggeredTo: boolean;
    /** 보정으로 보정 루프 상태가 바뀌었는가 — UI가 "미수렴 상태로 바뀝니다 …"를 보인다. */
    loopStateChanged: boolean;
  };
  changes: MatrixCorrectionChange[];
  /** 저장 전 정합 점검 결과(비어 있으면 정합). 저장 경로는 비어 있을 때만 쓴다. */
  consistency: CorrectionViolation[];
  /** Typed warnings (R-13). */
  warnings?: ConsistencyWarning[];
  /** Sections implicated by SECTION_SCOPE violations. */
  sections?: string[];
  remedy?: string;
}

/** One leg of a stored composite CAGR — its own years and rate (percent, 1dp). */
export interface SizingCagrLeg {
  fromPeriod: string;
  toPeriod: string;
  cagrPct: number | null;
}

// ── Single-source pinning payload types (design §3.5, R-3/R-6/R-8/R-11) ─────
export interface PrimarySourcePayload {
  label: string;
  url?: string | null;
  origin: "recorded_reference" | "pool";
  raw: { sizeB: number; year: number; cagr?: number; sourceType?: string };
  toAnchor2026: {
    anchorTotal: number;
    method: "same_year" | "projected";
    factor: number;
    backCast?: boolean;
  };
  rankKeys: {
    recordedReference: 0 | 1;
    consensusTier: 0 | 1 | 2;
    periodDistance: number;
    definitionFit: number | "unassessable_small_pool";
    publicationTier: number;
    identityOrder: number;
  };
  definitionFitMethod?: string;
  // Phase 2 additive source-acquisition metadata (D-5/D-7/D-8/D-10).
  quote?: string;
  extractionSource?: "snippet" | "full_text" | "pdf" | "table";
  extractedFrom?: string;
  reportTitle?: string;
  publisher?: string;
  author?: string;
  publishedAt?: string;
  fetchedAt?: string;
  credibilityTier?: number;
  sourceCategory?: string;
  reportUrl?: string;
  fxRate?: number;
  fxDate?: string;
  originalValue?: number;
  originalUnit?: string;
  lineage?: SourceLineage;
}

export interface SourcePinningSkipped {
  label: string;
  url?: string;
  reason: string;
  detail?: string;
  rankKeys?: Record<string, unknown>;
}

export interface SourcePinningPayload {
  state: "pinned" | "degraded" | "unpinned" | "failed";
  selected?: { label: string; url?: string | null; origin: "recorded_reference" | "pool" };
  skipped: SourcePinningSkipped[];
  regionAxis?: {
    source: "legacy_default" | "primary" | "fallback" | "domestic_kr";
    sourceLabel?: string | null;
    taxonomy: string;
    taxonomyVersion: string;
    labelMap?: Record<string, string>;
  };
  segmentAxis?: {
    source: "primary" | "fallback" | "national_uniform" | "legacy_fallback";
    sourceLabel?: string;
    taxonomy: string;
    taxonomyVersion: string;
    labelMap?: Record<string, string>;
  };
  segmentSource?: {
    label: string;
    url?: string | null;
    rankPosition: number;
    sharesRaw: Record<string, number>;
    sharesNormalized: Record<string, number>;
    cagrs: Record<string, number>;
    sumPct: number;
    taxonomyVersion?: string;
    map?: Record<string, string>;
  } | null;
  coherence?: {
    status: "pass" | "fail" | "not_applicable";
    checkYear?: number;
    alternateYears?: Array<{ year: number; gComp: number; gImplied?: number }>;
    primarySizeAtY?: number;
    projectedAtY?: number;
    gComp?: number;
    gImplied?: number;
    primaryCagr?: number;
    gapPpPerYear?: number;
    impliedGapPpPerYear?: number;
    tolerancePp?: number;
    levelBand?: { upperPct: number; lowerPct: number; clampedFloor?: boolean };
    basis?: "composition" | "cagr_only";
    compositionOrigin?: "primary" | "segment_source";
    reason?: string;
  };
  waiver?: {
    actor: string;
    reason: string;
    at: string;
    decId: string;
    scope: "source_coherence" | "reference_conflict" | "country_reconciliation";
    expiresAt?: string;
  } | null;
  waived?: boolean;
  degradation?: { code: string; detail: ProseValue };
  countryCapture?: {
    status: "captured" | "not_applicable" | "failed";
    capturedRows: number;
    mappedLabels: number;
    unresolvedLabels: number;
    reconciliation: "pass" | "fail" | "not_applicable";
    capturedVersionId?: string;
    capturedAt?: string;
  } | null;
  asOf: string;
}

export interface SizingMatrix {
  industryLabel: string;
  provenance: "frozen-research" | "llm-estimate";
  /** Market geography axis (D-17): absent/null = legacy global + explicit notice. */
  marketGeography?: MarketGeography | null;
  /** Domestic growth mode (D-26): segmented | national_uniform | none. */
  domesticGrowthMode?: "segmented" | "national_uniform" | "none";
  /** Pinned nearest primary source (D-P1). */
  primarySource?: PrimarySourcePayload;
  /** Single-source pinning record (D-P1–D-8, R-3). */
  sourcePinning?: SourcePinningPayload;
  /** Sourced-external cell provenance (F-4 CAGR_RANGE carve-out). */
  cagrSourceStatus?: Record<string, Record<string, "sourced_external" | "derived" | "llm">>;
  /** Wave C-3 (D-2): true when any pipeline step was filled by deterministic synthesis (LLM off/failed). Caps data confidence at C. */
  synthesized?: boolean;
  /** 외부 참조 규모 일치 (선택) — 위 ExternalReferenceMatch 계약. */
  anchor: {
    sources: AnchorSource[];
    total: number;
    sourceDecisions?: MarketSourceDecision[];
    /** 서로 다른 **검증된** 출처 수 (선택, 추가형) — design 2026-12-11-
     *  anchor-source-dedup 개정 2026-12-14 §3 / DEC-20261214-08. URL 정체성
     *  기준의 고유 개수이며, 모델 기억(evidenceClass: recollection)은 세지
     *  않는다. 0 = 외부 소스 없음(모델 추정), 1 = 실질 단일, 2 = 교차 확인 부족,
     *  3 이상 = 삼각검증. 필드 부재 = 규칙 이전 버전 — UI는 옛 문구로만
     *  폴백하고 삼각검증을 주장하지 않는다. */
    distinctVerified?: number;
    externalReferenceMatch?: ExternalReferenceMatch;
    /** 권역 prior 하강 기록 (선택) — design 2026-12-14-region-share-benchmark-prior
     *  §4.1. 채택 출처·건너뛴 후보·불일치·편차가 버전 스냅샷과 함께 간다(별도
     *  테이블이면 버전과 prior의 짝이 시간이 지나 어긋난다). 필드 부재 = 규칙
     *  이전 버전, `state: "none"` = 규칙 이후 근거 없음 — 이 둘을 구분하지 않으면
     *  UI가 과거 매트릭스에 거짓 라벨을 붙인다(D13). */
    regionPrior?: RegionPrior;
  };

  sourcedRegionalModel?: SourcedRegionalModel;
  /** Server-derived evidence acquisition tier/review metadata (ADR-0235). */
  evidenceAcquisition?: EvidenceAcquisitionMetadata;
  /** Additive provenance and margin reconciliation emitted by the sourced-model builder. */
  sourcedRegionalReconciliation?: SourcedRegionalReconciliation;
  publisherEvidenceReview?: {
    run_id: string;
    evidence_digest: string;
    draft_id: string;
    model_digest: string;
    decision_by: string;
    decision_at: string;
  };
  scope?: CorrectionScope;
  regions: MatrixRegion[];
  baseline2026: Record<string, Record<string, number>>; // $B
  cagrBase: Record<string, Record<string, number>>; // fraction
  /** Documented wider-band overrides, key = "region|segment" (down/up CAGR fractions). */
  bandOverrides?: Record<string, { down: number; up: number; reason?: ProseValue }>;
  chainGrade: ChainGrade;
  chainDirection: ChainDirection;
  qualitative: QualitativeFactors;
  /** 성장률 정합성 (step 5). v1.3.0 — 선택 `source`로 컨센서스 기원을 표기한다
   *  (R9): 사람 기록 참조=user, 웹 검색 추출=web_research, LLM 선험=llm_prior.
   *  값이 없으면(미입력) 생략한다. */
  consistency: {
    bottomUpCagr: number;
    /** Which rate `bottomUpCagr` is (design 2026-12-13-cagr-leg-segmentation §3.4.2).
     *  `single` = the whole composite path has one trend; `last_leg` = the path
     *  reverses and the number is the LAST leg's rate only — it may never be read
     *  as the whole-period CAGR, so a stored `last_leg` always carries the legs. */
    bottomUpCagrBasis?: "single" | "last_leg";
    /** The break the composite path turns at — present with `last_leg`. */
    bottomUpCagrBreakPeriod?: string;
    /** One entry per leg of the composite path, with its years (percent, 1dp).
     *  Additive: absent on matrices stored before this rule. */
    bottomUpCagrLegs?: SizingCagrLeg[];
    topDownCagr: number;
    tolerance: ProseValue;
    /** Which standard caveat `tolerance` stands for (ADR-0228 D-5). Present on
     *  versions stored from 2026-12-15; the UI renders the catalog caveat for it
     *  and shows the legacy `tolerance` text as-is when it is absent. */
    toleranceKind?: "same_source" | "unverified_extract" | "llm_prior" | "not_entered";
    /** Basis of `topDownCagr`: `stated` = the source's own CAGR; `implied` =
     *  derived from two sizes (shown as computed). Absent when not entered. */
    topDownCagrBasis?: "stated" | "implied";
    source?: { label: string; url?: string; origin: "user" | "web_research" | "llm_prior" };
    /** Typed consistency warnings (R-13). */
    warnings?: ConsistencyWarning[];
  };
  externalForecast?: ExternalForecastGap;
  crossValidation: CrossValidationClaim[];
  limitations: ProseValue[];
  /** 경쟁 구조 — 1단계에서 산업별로 도출 (구형 매트릭스에는 없음) */
  competitive?: CompetitiveStructure;
  /** 최종수요 세그먼트 정의 — 산업별로 달라질 수 있다. 없으면 기본 SEGMENTS(琦설/광산/기타) 사용. */
  segments?: Array<{ code: string; label: string }>;
  /** 세그먼트 축의 근거 (선택) — design 2026-12-14-segment-axis-source-first
   *  (DEC-20261214-07). 출처가 그 시장의 세그먼트 구분을 말했으면 `source`(그
   *  출처·링크·발췌 인덱스), 아니면 1단계 도출을 `research`로 라벨하고 근거 출처를
   *  함께 남긴다. 둘 다 없으면 `generic`(범용 기본값, 근거 없음). 필드 **부재** =
   *  규칙 이전 버전(`근거 미기록`) — 소급 라벨을 붙이지 않는다(가산 전용). */
  segmentAxis?: SegmentAxis;
  /** 수요 파이프라인 — 향후 예정 프로젝트 목록 (선택, S1 근거 강화용). */
  demandPipeline?: DemandPipelineEntry[];
  /** 규제 환경 비교 — 관할권×항목 (선택). */
  regulatoryComparison?: RegulatoryComparisonEntry[];
  /** Foreign regulators affecting Korean persons — global-only collection (R-12). */
  regulatoryGlobalNotes?: RegulatoryGlobalNote[];
  /** Section-scope summary for new runs (§7.8). */
  sectionScopes?: {
    competitive?: SectionScope;
    demandPipeline?: SectionScope;
    regulatoryComparison?: SectionScope;
  };
  /** 섹션별 신뢰도 등급 (선택). */
  sectionConfidence?: SectionConfidenceEntry[];
  /** Kill criteria 제안 목록 (선택, 분석가 검토용). */
  killCriteriaProposals?: KillCriteriaProposal[];
  /** 검증 원장 — 주장별 확인 상태 (선택). */
  verificationLedger?: VerificationEntry[];
  /** RAG 상한 권고 (선택) — 데이터 신뢰도가 캡핑하는 등급과 근거. */
  ragCapRecommendation?: { grade: "green" | "amber" | "red"; rationale: ProseValue };
  /** 성장율 격차 보정 루프 상태 (선택, v1.2.0) — 트리거·버전 간 격차 추이. */
  calibration?: {
    triggered: boolean;
    ourCagrPct: number;
    externalCagrPct: number | null;
    gapPct: number | null;
    previousGapPct: number | null;
    appliedDrivers: string[];
    /** 정직한 과잉 신호 (design 2026-11-14-driver-proposal-dedupe-overshoot
     *  D-C) — 수용 드라이버 impact 합이 앵커 필요 상향의 개연성 상한(2×)을
     *  초과했는지. 초과 시 실행 시작 스윕의 feasible_ratio가 0으로 붕괴한다.
     *  자동 제거 없음 — 표시와 사람의 제외 결정만 있다(경계 #2). CAGR 참조가
     *  있을 때만 존재하고 레거시 페이로드에는 없는 선택 필드다. 형상은
     *  calibration-sweep.ts의 OvershootSignal(규범형)과 구조적으로 동일 —
     *  이 스키마 모듈은 import 없이 유지된다. */
    overshoot?: {
      acceptedImpactSumPct: number;
      neededUpliftPct: number;
      plausibleCapPct: number;
      feasibleRatio: number | null;
      overshoot: boolean;
    };
  };
  /** 사람 보정 기록 (선택 — 보정된 버전에만 존재, design 2026-12-12-s1-consistency §5.4). */
  corrections?: MatrixCorrectionRecord[];
}

// ── helpers shared by UI + pipeline ──

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Structural guard for a persisted matrix payload (which is untrusted JSON).
 * Returns true only when every field the report UI dereferences is present, so
 * a legacy/partial matrix (e.g. `{ tam_krw_m, cagr }`) renders a warning
 * instead of crashing the report.
 */
function isProseRefShape(v: unknown): boolean {
  return (
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    typeof (v as { code?: unknown }).code === "string" &&
    Object.keys(v).every((k) => k === "code" || k === "params")
  );
}

export function isCompleteSizingMatrix(matrix: unknown): matrix is SizingMatrix {
  if (!isRec(matrix)) return false;
  const m = matrix;
  if (!Array.isArray(m.regions) || m.regions.length === 0) return false;
  if (!m.regions.every((r) => isRec(r) && typeof r.code === "string" && isRec(r.mix))) return false;
  if (
    m.segments !== undefined &&
    !(Array.isArray(m.segments) && m.segments.every((s) => isRec(s) && typeof s.code === "string"))
  )
    return false;
  if (!isRec(m.baseline2026) || !isRec(m.cagrBase)) return false;
  if (!isRec(m.anchor) || !Array.isArray(m.anchor.sources)) return false;
  if (!isRec(m.chainGrade)) return false;
  if (!isRec(m.chainDirection) || !Array.isArray(m.chainDirection.relatedIndustries)) return false;
  if (
    !isRec(m.qualitative) ||
    !Array.isArray(m.qualitative.opportunityFactors) ||
    !Array.isArray(m.qualitative.riskFactors)
  )
    return false;
  if (!isRec(m.consistency)) return false;
  if (!Array.isArray(m.crossValidation) || !Array.isArray(m.limitations)) return false;
  if (
    m.competitive !== undefined &&
    !(
      isRec(m.competitive) &&
      (typeof m.competitive.structure === "string" || isProseRefShape(m.competitive.structure)) &&
      Array.isArray(m.competitive.players)
    )
  )
    return false;
  return true;
}

export function bandFor(m: SizingMatrix, code: string, segment: string): { down: number; base: number; up: number } {
  const base = m.cagrBase[code]?.[segment] ?? 0.05;
  const o = m.bandOverrides?.[`${code}|${segment}`];
  if (o) return { down: o.down, base, up: o.up };
  return { down: base * 0.5, base, up: base * 1.55 };
}

// ── 밴드 오버라이드의 허용 범위 (design 2026-12-12-s1-consistency §4.7) ──────
// 그 셀의 기본 CAGR을 c라 하면 `0 ≤ down ≤ c ≤ up ≤ 0.25`. 상한 0.25는 셀 CAGR의
// 고정 상한이고, `down ≤ c ≤ up`은 "기본값이 밴드 안에 있다"는 밴드의 정의다.
// 판정은 한 식이다 — 파이프라인(step 4가 LLM 제안을 거부할 때)과 보정 경로(사람의
// 밴드 편집)가 **같은 식**을 본다. 범위 밖은 고정(clamp)하지 않고 거부한다:
// 고정은 제안되지 않은 숫자를 서버가 만들어 저장하는 일이다.

/** 밴드 상한 — 셀 CAGR의 고정 상한과 같다. */
export const BAND_UP_MAX = 0.25;

export function isBandInRange(down: number, up: number, base: number): boolean {
  return down >= 0 && down <= base && base <= up && up <= BAND_UP_MAX;
}

export type BandViolationCode = "BAND_RANGE" | "BAND_ORDER";

/**
 * 밴드 위반 하나 — `detail`은 **영어 개발자 문면**이다. 화면 문구는 구조화된
 * 필드(code·region·segment·down·up·base)에서 `errors.codes.band_override_rejected`
 * 와 `stages.s1.sizingCorrection.band*` 카탈로그 키가 만든다(정합 위반 문장과 달리
 * 여기서는 사람이 읽는 문장을 서버가 만들지 않는다 — i18n 규칙).
 */
export interface BandViolation {
  code: BandViolationCode;
  region: string;
  segment: string;
  down: number;
  up: number;
  base: number;
  detail: string;
}

const bandFmt = (v: number): string => String(Math.round(v * 1e6) / 1e6);

/** `0 ≤ down ≤ c ≤ up ≤ 0.25`를 네 조건으로 나눠 각 위반을 돌려준다(경계 포함). */
export function checkBandOverride(
  region: string,
  segment: string,
  down: number,
  up: number,
  base: number,
): BandViolation[] {
  const out: BandViolation[] = [];
  const at = (code: BandViolationCode, detail: string) =>
    out.push({ code, region, segment, down, up, base, detail: `${region}/${segment}: ${detail}` });
  if (!(down >= 0)) at("BAND_RANGE", `band down ${bandFmt(down)} < 0`);
  if (!(up <= BAND_UP_MAX)) at("BAND_RANGE", `band up ${bandFmt(up)} > ${BAND_UP_MAX}`);
  if (!(down <= base)) at("BAND_ORDER", `band down ${bandFmt(down)} > base CAGR ${bandFmt(base)}`);
  if (!(base <= up)) at("BAND_ORDER", `band up ${bandFmt(up)} < base CAGR ${bandFmt(base)}`);
  return out;
}

// ── 저장 전 정합 점검 (design 2026-12-12-s1-consistency 결정 3) ─────────────
// 파이프라인·보정·seed가 저장 직전에 함께 쓰는 순수 함수. 결정론적, 부작용 없음,
// 이 파일의 기존 규칙대로 import 없이 유지된다. 위반이 없으면 빈 배열.
// 허용 오차의 뜻은 "반올림·재정합이 남길 수 있는 최대 오차"이고 그보다 큰 차이는
// 반올림이 아니라 결함이다(design §4.2).

export type ConsistencyViolationCode =
  | "WEIGHT_SUM"
  | "MIX_SUM"
  | "CELL_SUM"
  | "REGION_SHARE"
  | "CAGR_RANGE"
  | "SOURCE_COHERENCE"
  | "COUNTRY_RECONCILIATION"
  | "SCOPE_COHERENCE"
  | "SECTION_SCOPE"
  | "PIN_ANCHOR_MISMATCH";

export interface ConsistencyViolation {
  code: ConsistencyViolationCode;
  region?: string;
  segment?: string;
  /** 숫자가 들어간 사람이 읽을 문장 (한국어 — 서버 저장·422 응답 공통 문구). */
  detail: string;
}

/** Typed non-blocking consistency warning (R-13, D-23). */
export interface ConsistencyWarning {
  code:
    | "cagr_range_sourced"
    | "korea_presence_unverified"
    | "global_competitor_unverified"
    | "scope_unrecorded_competitive"
    | "regulatory_global_note_out_of_scope"
    | "horizon_mismatch"
    | "forecast_incoherent"
    | "forecast_source_mismatch"
    | "cagr_single_year_period";
  detail: ProseValue;
  section?: string;
  row?: string;
}

/** 결정 3 점검의 허용 오차 — 파이프라인·seed 422 응답이 같은 값을 보여주기 위한 단일 출처.
 *  저장 가중치·믹스·셀은 모두 소수 3자리로 접히므로 반올림 오차는 칸당 최대 0.0005다. */
export interface ConsistencyTolerances {
  weightSum: number;
  mixSum: number;
  cellSum: number;
}

export function consistencyTolerances(regionCount: number, segmentCount: number): ConsistencyTolerances {
  return {
    weightSum: regionCount * 0.0005,
    mixSum: segmentCount * 0.0005,
    cellSum: regionCount * segmentCount * 0.0005,
  };
}

/** REGION_SHARE(셀 기준 점유율 vs 저장 가중치)의 허용치(%p).
 *  design §4.2 공식( s×0.0005/앵커×100 + 가중치 반올림 0.0005 )에 더해, 전체 n×s칸이
 *  같은 방향으로 반올림될 때 생기는 교차항( share_i × Σ오차 )과 잔여 분배 패스
 *  (design 2026-12-12-step3-4-reconciliation의 reconcileDerivedCells 2패스 — 저장 셀을
 *  격자 위에서 앵커에 맞추기 위해 칸을 옮긴다)의 드리프트를 허용치에 넣는다. 설계 본문의
 *  단일 반올림 공식을 그대로 쓰면 파이프라인의 정상 산출(실측: 앵커 $12B에서 0.03%p대)을
 *  위반으로 오표시한다 — 설계 의도("반올림이 남길 수 있는 최대 오차는 위반이 아니다",
 *  §4.4)가 우선한다. 1%p대의 구조적 어긋남(레거시 이중 추정)은 그 여유보다 수십 배 커서
 *  여전히 잡힌다.
 *
 *  가중치 항은 0.0015다(design 2026-12-12-s1-consistency §10.7): 저장 가중치는 정규화값을
 *  소수 3자리로 접은(±0.0005) 뒤 **잔여 패스를 한 번 더** 받으므로(reconcileExactPercentSum —
 *  합을 격자 위에서 정확히 100.000으로), 정확한 정규화값에서 벗어나는 양이 반올림 0.0005 +
 *  한 칸 0.001 = 최대 0.0015다. 이 항이 0.0005이던 시절에는 잔여 패스가 붙은 정상 산출이
 *  큰 앵커에서 위반으로 오표시됐다(실측: 1,920건 중 90건, 최대 초과 2.8배). */
export function regionShareTolerancePct(regionCount: number, segmentCount: number, anchorTotal: number): number {
  const gridShare = (segmentCount * 0.0005 * (1 + regionCount) * 100) / anchorTotal;
  return gridShare + 0.0015;
}

/** 레거시 저장 매트릭스 경고(design §4.5 — 차단 없는 경고)가 보는 점검 코드. 발화 1은
 *  점유율 정합에 관한 것이므로 CAGR_RANGE·유한성은 경고 대상에서 뺀다. */
export const LEGACY_CONSISTENCY_CODES: ReadonlyArray<ConsistencyViolationCode> = [
  "WEIGHT_SUM",
  "MIX_SUM",
  "CELL_SUM",
  "REGION_SHARE",
];

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const fmt = (v: number): string => String(Math.round(v * 1e6) / 1e6);

// ── 균등 prior 산출물 감지 (design 2026-12-12-s1-consistency Amendment 2026-12-14
// §11, DEC-20261214-04) ────────────────────────────────────────────────────────
// 이 설계 이전에 저장된 버전은 step 3 응답의 빈칸을 균등 prior로 채운 매트릭스를
// 담을 수 있다 — 권역 가중치 전부 같고(6권역이면 16.67/16.66) 세그먼트 믹스가
// 모든 권역에서 동일하다. 그런 버전은 모델 추정이 아니라 코드가 만든 구조이므로
// 읽을 때 표시해야 한다(저장 값은 바꾸지 않는다 — 백필·마이그레이션 없음).
//
// 서명(두 조건을 모두 만족해야 발화):
//  1. 권역 가중치가 반올림 안에서 모두 같다 — max−min ≤ 0.01%p. 저장 가중치는
//     3자리로 접힌 뒤 잔여 패스를 받으므로(합을 100.000으로) 균등 prior의 흔적은
//     16.666/16.667처럼 ±0.001 흩어진다. 0.01은 그 흩어짐을 덮고, 실제로 모델이
//     낸 근접 동률(예: 0.02%p 이상 차이)은 덮지 않는다.
//  2. 모든 권역의 믹스가 같다 — 같은 세그먼트 키 집합이고, 모든 (권역, 세그먼트)에서
//     첫 권역 값과 |차이| ≤ 0.001%p.
//
// 왜 두 조건을 함께 요구하는가: 하나만으로는 정상 산출을 오표시한다. 가중치만 보면
// 시장이 실제로 고르게 나뉜 산출이 걸리고, 믹스만 보면 세그먼트가 정말로 균등한
// 산출이 걸린다. 3권역 이상에서 "가중치 전부 동일 + 전 권역 믹스 동일(2세그먼트
// 이상)"이 정상 추정에서 나올 생성 경로는 없다 — 2권역은 반반 분할이 실제로 흔한
// 추정이라 제외하고(권역 ≥ 3), 1세그먼트는 믹스 비교가 정보를 갖지 않으므로
// 제외한다(세그먼트 ≥ 2).
export const UNIFORM_FALLBACK_WEIGHT_TOLERANCE_PCT = 0.01;
export const UNIFORM_FALLBACK_MIX_TOLERANCE_PCT = 0.001;
// 부동소수 보정 — 16.67 − 16.66 은 0.010000000000001563 이다. 허용치와 "같은" 차이를
// 넘는 차이로 읽으면 실제 프로덕션 페이로드(16.67/16.66)에서 발화하지 않는다.
const TOLERANCE_EPSILON = 1e-9;

export interface UniformFallbackFinding {
  code: "UNIFORM_FALLBACK_STRUCTURE";
  /** 권역들이 공유하는 가중치(퍼센트) — 표시용, 최솟값. */
  equalWeight: number;
  regions: string[];
  segments: string[];
}

/**
 * 저장 매트릭스가 균등 prior 산출물인지 판정한다(위 서명). 읽기 전용·순수 —
 * 저장 값을 고치지 않고, 형태가 깨진 입력은 null(모른다)로 귀결한다.
 *
 * **명명된 출처의 genuinely-equal 분해는 발화하지 않는다** (design
 * 2026-12-14-region-share-benchmark-prior §10 D15). 균등한 여섯 값이 코드가 만든
 * 값인지 시장이 정말 고른 것인지는 **숫자가 아니라 증거**가 가른다: `regionPrior`가
 * 명명된 출처 하나를 채택했고 그 출처의 여섯 값이 반올림 안에서 서로 같고, 모든
 * 권역이 그 값을 **인용**했다(`weightBasis: "prior"` + `priorWeight` 일치)면, 균등은
 * 그 출처의 주장이므로 폴백이 아니다. 증거가 없으면(필드 부재·state none·권역별
 * basis가 model/model_unexplained) 기존 서명 판정 그대로다 — 두 판정이 서로를
 * 덮어쓰지 않는다.
 */
export function detectUniformFallback(
  m:
    | (Pick<SizingMatrix, "regions" | "segments"> & {
        anchor?: Pick<SizingMatrix["anchor"], "regionPrior">;
      })
    | null
    | undefined,
): UniformFallbackFinding | null {
  const regions = Array.isArray(m?.regions) ? m.regions : [];
  const segments = Array.isArray(m?.segments) ? m.segments : [];
  if (regions.length < 3 || segments.length < 2) return null;
  const segmentCodes = segments.map((s) => s.code);
  const weights: number[] = [];
  for (const r of regions) {
    if (!isFiniteNumber(r?.weight)) return null;
    weights.push(r.weight);
  }
  const max = Math.max(...weights);
  const min = Math.min(...weights);
  if (max - min > UNIFORM_FALLBACK_WEIGHT_TOLERANCE_PCT + TOLERANCE_EPSILON) return null;
  const base = regions[0]?.mix ?? {};
  for (const seg of segmentCodes) {
    const ref = base[seg];
    if (!isFiniteNumber(ref)) return null;
    for (const r of regions) {
      const v = r.mix?.[seg];
      if (!isFiniteNumber(v)) return null;
      if (Math.abs(v - ref) > UNIFORM_FALLBACK_MIX_TOLERANCE_PCT + TOLERANCE_EPSILON) return null;
    }
  }
  // 증거 확인 — 명명 출처의 균등 분해를 모든 권역이 인용했으면 폴백이 아니다.
  if (hasGroundedEqualShare(m?.anchor?.regionPrior)) {
    const quoted = regions.every(
      (r) =>
        r.weightBasis === "prior" &&
        isFiniteNumber(r.priorWeight) &&
        Math.abs(r.weight - r.priorWeight) <= UNIFORM_FALLBACK_WEIGHT_TOLERANCE_PCT + TOLERANCE_EPSILON,
    );
    if (quoted) return null;
  }
  return {
    code: "UNIFORM_FALLBACK_STRUCTURE",
    equalWeight: min,
    regions: regions.map((r) => r.code),
    segments: segmentCodes,
  };
}

/**
 * 저장 직전의 수치 정합 점검 (결정 3). 대상은 "저장 값" — 파이프라인은 k·잔여 재정합이
 * 끝난 뒤 호출하고, seed·보정은 받은 매트릭스 그대로 검사한다.
 *  - WEIGHT_SUM: 권역 가중치 합 = 100 (±n×0.0005)
 *  - MIX_SUM: 각 권역의 믹스 합 = 100 (±s×0.0005, 권역별)
 *  - CELL_SUM: 전체 셀 합 = 앵커 (±n×s×0.0005); 앵커 ≤ 0·비유한이면 CELL_SUM 위반 하나로 대체
 *  - REGION_SHARE: 셀에서 계산한 권역 점유율 = 저장 가중치 (regionShareTolerancePct)
 *  - CAGR_RANGE: 모든 셀 0 ≤ cagr ≤ 0.25 (경계 포함) + 유한성
 * 유한하지 않은 셀(NaN·문자열)은 regionTotal이 NaN을 퍼뜪므로 결함이다 — 기준선 셀은
 * CELL_SUM, CAGR은 CAGR_RANGE로 보고하고 그 숫자 검사들은 생략한다(무의미한 합계 방지).
 */
type ConsistencyMatrixInput = Pick<SizingMatrix, "regions" | "baseline2026" | "cagrBase" | "anchor" | "segments"> & {
  cagrSourceStatus?: Record<string, Record<string, string>>;
  sourceStatus?: Record<string, Record<string, string>>;
  cellSourceStatus?: Record<string, Record<string, string>>;
};

function isSourcedExternalCagrCell(m: ConsistencyMatrixInput, region: string, segment: string): boolean {
  for (const table of [m.cagrSourceStatus, m.sourceStatus, m.cellSourceStatus]) {
    if (!table) continue;
    const v = table[region]?.[segment];
    if (v === "sourced_external") return true;
    if (v && typeof v === "object" && (v as { sourceStatus?: string }).sourceStatus === "sourced_external") return true;
  }
  return false;
}

export function checkMatrixConsistencyDetailed(
  m: ConsistencyMatrixInput,
  locale = "ko",
): {
  violations: ConsistencyViolation[];
  warnings: ConsistencyWarning[];
} {
  const loc = locale;
  const violations: ConsistencyViolation[] = [];
  const warnings: ConsistencyWarning[] = [];
  const regions = m.regions ?? [];
  const axis = (m.segments ?? SEGMENTS).map((s) => s.code);
  const tol = consistencyTolerances(regions.length, axis.length);

  // WEIGHT_SUM — 비유한 가중치도 같은 코드로 보고한다.
  let weightSum = 0;
  let weightFinite = true;
  for (const r of regions) {
    if (isFiniteNumber(r.weight)) weightSum += r.weight;
    else {
      weightFinite = false;
      violations.push({
        code: "WEIGHT_SUM",
        region: r.code,
        detail: ms(loc, "violation.nonfiniteWeight", { value: String(r.weight) }),
      });
    }
  }
  if (weightFinite && Math.abs(weightSum - 100) > tol.weightSum) {
    violations.push({
      code: "WEIGHT_SUM",
      detail: ms(loc, "violation.weightSum", { sum: fmt(weightSum), tol: fmt(tol.weightSum) }),
    });
  }

  // MIX_SUM — 권역별.
  for (const r of regions) {
    let mixSum = 0;
    let mixFinite = true;
    for (const seg of axis) {
      const v = r.mix?.[seg];
      if (isFiniteNumber(v)) mixSum += v;
      else if (v !== undefined) {
        mixFinite = false;
        violations.push({
          code: "MIX_SUM",
          region: r.code,
          segment: seg,
          detail: ms(loc, "violation.nonfiniteMix", { value: String(v) }),
        });
      }
    }
    if (mixFinite && Math.abs(mixSum - 100) > tol.mixSum) {
      violations.push({
        code: "MIX_SUM",
        region: r.code,
        detail: ms(loc, "violation.mixSum", { region: r.code, sum: fmt(mixSum), tol: fmt(tol.mixSum) }),
      });
    }
  }

  // 셀 유한성 — 비유한 셀이 있으면 숫자 검사(CELL_SUM·REGION_SHARE)는 생략한다.
  let cellTotal = 0;
  let cellsFinite = true;
  const regionCellSums = new Map<string, number>();
  for (const r of regions) {
    let sum = 0;
    for (const seg of axis) {
      const v = m.baseline2026?.[r.code]?.[seg];
      if (isFiniteNumber(v)) {
        cellTotal += v;
        sum += v;
      } else {
        cellsFinite = false;
        violations.push({
          code: "CELL_SUM",
          region: r.code,
          segment: seg,
          detail: ms(loc, "violation.nonfiniteBaseline", { value: String(v) }),
        });
      }
    }
    regionCellSums.set(r.code, sum);
  }

  // CAGR_RANGE + 유한성 — 범위 밖·비유한 모두 결함(파이프라인 고정 범위 [0, 0.25]).
  for (const r of regions) {
    for (const seg of axis) {
      const v = m.cagrBase?.[r.code]?.[seg];
      if (!isFiniteNumber(v)) {
        violations.push({
          code: "CAGR_RANGE",
          region: r.code,
          segment: seg,
          detail: ms(loc, "violation.nonfiniteCagr", { value: String(v) }),
        });
      } else if (v < 0 || v > 0.25) {
        // F-4 carve-out: an external segment source's published CAGR is never
        // blocked or silently widened — warn `cagr_range_sourced` instead. The
        // global range stays unchanged for derived/composed cells.
        if (isSourcedExternalCagrCell(m, r.code, seg)) {
          warnings.push({
            code: "cagr_range_sourced",
            detail: prose("payload.s1.warning.cagr_range_sourced", {
              region: r.code,
              segment: seg,
              value: fmt(v),
            }),
            row: `${r.code}/${seg}`,
          });
        } else {
          violations.push({
            code: "CAGR_RANGE",
            region: r.code,
            segment: seg,
            detail: `CAGR ${fmt(v)} ${v < 0 ? "< 0" : "> 0.25"}`,
          });
        }
      }
    }
  }

  // 앵커 무효 — 점유율이 정의되지 않는다: CELL_SUM 위반 하나로 대체(design §4.2).
  const anchorTotal = m.anchor?.total;
  const anchorValid = isFiniteNumber(anchorTotal) && anchorTotal > 0;
  if (!anchorValid) {
    violations.push({
      code: "CELL_SUM",
      detail: ms(loc, "violation.anchorInvalid", { value: String(anchorTotal) }),
    });
    return { violations, warnings };
  }
  if (!cellsFinite) return { violations, warnings };

  if (Math.abs(cellTotal - anchorTotal) > tol.cellSum) {
    violations.push({
      code: "CELL_SUM",
      detail: ms(loc, "violation.cellSum", { sum: fmt(cellTotal), anchor: fmt(anchorTotal), tol: fmt(tol.cellSum) }),
    });
  }
  const shareTol = regionShareTolerancePct(regions.length, axis.length, anchorTotal);
  for (const r of regions) {
    const stored = r.weight;
    if (!isFiniteNumber(stored)) continue; // WEIGHT_SUM에서 이미 보고했다
    const share = ((regionCellSums.get(r.code) ?? 0) / cellTotal) * 100;
    if (Math.abs(share - stored) > shareTol) {
      violations.push({
        code: "REGION_SHARE",
        region: r.code,
        detail: ms(loc, "violation.regionShare", {
          share: formatPct(share, { unit: "percent" }),
          stored: formatPct(stored, { unit: "percent" }),
          tol: pctPoints(shareTol, { unit: "percent" }),
        }),
      });
    }
  }
  return { violations, warnings };
}

export function checkMatrixConsistency(m: ConsistencyMatrixInput): ConsistencyViolation[] {
  return checkMatrixConsistencyDetailed(m).violations;
}

// ── 세그먼트 축 정합 (design §6.4 (가) — 결정 3 점검에 합쳐지는 일곱 번째 항목) ──
// 셀 키 ⊆ 축, 축의 모든 세그먼트가 모든 권역에 셀을 가짐. 집합 비교라 허용 오차 없다.
// 이 축 밖 참조의 "표시만" 형제 점검(checkSegmentReferences — S2 저장 코드 대조)은
// 읽을 때 판정하는 별도 항목으로, 이 함수는 저장 값의 내부 축만 본다.

export interface SegmentAxisViolation {
  region?: string;
  segment?: string;
  detail: string;
}

export function checkSegmentAxis(
  m: Pick<SizingMatrix, "regions" | "segments" | "baseline2026" | "cagrBase">,
  locale = "ko",
): SegmentAxisViolation[] {
  const violations: SegmentAxisViolation[] = [];
  const regionCodes = new Set((m.regions ?? []).map((r) => r.code));
  const axis = (m.segments ?? SEGMENTS).map((s) => s.code);
  const axisSet = new Set(axis);
  for (const table of ["baseline2026", "cagrBase"] as const) {
    const rows = m[table];
    if (typeof rows !== "object" || rows === null) continue;
    for (const [code, row] of Object.entries(rows)) {
      if (!regionCodes.has(code)) {
        violations.push({ region: code, detail: ms(locale, "violation.axisRegionKey", { table, region: code }) });
        continue;
      }
      for (const seg of Object.keys(row ?? {})) {
        if (!axisSet.has(seg)) {
          violations.push({
            region: code,
            segment: seg,
            detail: ms(locale, "violation.axisSegmentKey", { table, region: code, segment: seg }),
          });
        }
      }
    }
  }
  for (const r of m.regions ?? []) {
    for (const seg of axis) {
      const missing: string[] = [];
      if (typeof m.baseline2026?.[r.code]?.[seg] !== "number") missing.push("baseline2026");
      if (typeof m.cagrBase?.[r.code]?.[seg] !== "number") missing.push("cagrBase");
      if (missing.length > 0) {
        violations.push({
          region: r.code,
          segment: seg,
          detail: ms(locale, "violation.axisMissingCell", { segment: seg, region: r.code, missing: missing.join("·") }),
        });
      }
    }
  }
  return violations;
}

/** 매트릭스의 세그먼트 정의 — 산업 축을 따라 달라질 수 있다. */
export function segmentsOf(m: Pick<SizingMatrix, "segments">): ReadonlyArray<{ code: string; label: string }> {
  return m.segments ?? SEGMENTS;
}

// ── 외부 세그먼트 참조 정합 (design §6.4 (나) — 형제 점검) ──
// 저장된 코드 목록(S2 대상 범위·진입시장 segment_tags) ⊆ 고정 버전의 축.
// **저장을 막지 않는다** — 레거시 행과 자동 연결이 옮겨간 기회는 읽을 때 판정해
// 화면이 알린다(§6.5: 같은 비차단 경고 자리). 서버는 코드만 돌려주고 문구는
// 화면 카탈로그가 소유한다(i18n).
export interface SegmentReferenceViolation {
  code: string;
  /** 개발자용 영어 문면 — 사용자 문구는 카탈로그가 만든다. */
  detail: string;
}

export function checkSegmentReferences(
  stored: readonly string[],
  axis: ReadonlyArray<{ code: string; label: string }>,
): SegmentReferenceViolation[] {
  const known = new Set((axis ?? []).map((s) => s.code));
  const seen = new Set<string>();
  const violations: SegmentReferenceViolation[] = [];
  for (const code of stored ?? []) {
    if (typeof code !== "string") continue;
    const trimmed = code.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    if (!known.has(trimmed)) {
      violations.push({ code: trimmed, detail: `Stored segment code is not in the pinned version's axis: ${trimmed}` });
    }
  }
  return violations;
}

/** Region total in year `yearIndex` (0 = baseline 2026), compounding per-cell CAGRs. */
export function regionTotal(
  m: SizingMatrix,
  code: string,
  yearIndex: number,
  scenario: "down" | "base" | "up" = "base",
): number {
  return segmentsOf(m).reduce((sum, seg) => {
    const cagr = bandFor(m, code, seg.code)[scenario];
    return sum + (m.baseline2026[code]?.[seg.code] ?? 0) * (1 + cagr) ** yearIndex;
  }, 0);
}

/**
 * 권역 퇴화 그룹 마킹 (design 2026-12-11-region-degeneracy-detection) —
 * baseline 행 ⊕ CAGR 행(세그먼트 순서) 시그니처가 **정확히** 동일한 권역끼리
 * 묶고, 2개 이상 그룹의 각 권역에 `degenerateWith`(나머지 멤버 코드)를 제자리
 * 기록한다. 비교는 저장 값의 정확 동등만 쓴다: 동일 JSON 리터럴은 동일 double로
 * 파싱되므로 join 문자열 비교가 정확하며, 앵커 정합의 라운딩 지터(±0.001)로
 * 근접한 값은 **절대 묶지 않는다** — 실제 데이터 오탐을 막기 위한 의도로, 정확히
 * 같은 값만 아티팩트로 플래그한다(설계 §Risks: 정밀도 over 리콜).
 *
 * 계약 — 결정론적이고 파이프라인 독립이며, `regions` 인자를 **제자리 변이**한다:
 * 각 항목의 기존 `degenerateWith`를 지운 뒤 해당하는 항목에 재기록하고(delete-then-set),
 * void를 반환한다. 순수 함수가 아니다 — 부수 효과는 전달받은 배열에 남는다
 * (ADR-0005 결정론; 파이프라인과 단위 테스트 양쪽에서 호출). 기존 마커를 먼저
 * 지우므로 재호출에 멱등이다. 판정 기준은 호출자가 정한다 — 파이프라인은 잔여 분배
 * 앞(정규화·k 패스 뒤)의 셀을 넘기고 저장 셀은 넘기지 않는다(design
 * 2026-12-12-step3-4-reconciliation: 잔여가 동률 묶음보다 작으면 앞쪽 셀만 움직여
 * 저장 값의 동등이 깨진다).
 *
 * 주의(직접 호출자용): 코드가 `baseline2026`/`cagrBase` 어디에도 없는 권역은
 * 전부 undefined인 시그니처가 되어, 그런 권역끼리 한 그룹으로 묶인다. 파이프라인에서는
 * 도달 불가(모든 권역이 항상 채워짐)지만 직접 호출 시 유의할 것.
 */
export function markDegenerateRegions(
  regions: MatrixRegion[],
  baseline2026: SizingMatrix["baseline2026"],
  cagrBase: SizingMatrix["cagrBase"],
  segmentCodes: readonly string[],
): void {
  for (const r of regions) delete r.degenerateWith;
  const groups = new Map<string, string[]>();
  for (const r of regions) {
    const signature =
      segmentCodes.map((seg) => baseline2026[r.code]?.[seg]).join("|") +
      "##" +
      segmentCodes.map((seg) => cagrBase[r.code]?.[seg]).join("|");
    const members = groups.get(signature);
    if (members) members.push(r.code);
    else groups.set(signature, [r.code]);
  }
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    for (const code of members) {
      const region = regions.find((r) => r.code === code);
      if (region) region.degenerateWith = members.filter((c) => c !== code);
    }
  }
}

export function global2026(m: SizingMatrix): Record<string, number> {
  const t: Record<string, number> = { total: 0 };
  for (const seg of segmentsOf(m)) t[seg.code] = 0;
  for (const r of m.regions) {
    for (const seg of segmentsOf(m)) {
      const v = m.baseline2026[r.code]?.[seg.code] ?? 0;
      t[seg.code] += v;
      t.total += v;
    }
  }
  return t;
}

/** 2030 base-scenario projection per region (4-year compound). */
export function projection2030(m: SizingMatrix): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const r of m.regions) {
    out[r.code] = {};
    for (const seg of segmentsOf(m)) {
      out[r.code][seg.code] =
        (m.baseline2026[r.code]?.[seg.code] ?? 0) * (1 + (m.cagrBase[r.code]?.[seg.code] ?? 0)) ** 4;
    }
  }
  return out;
}

/** 셀 가중 성장률 계산 결과 — 값만으로는 "몇 개 셀이 실렸는가"를 검증할 수 없다. */
export interface CellWeightedGrowth {
  /** Σ w·g / Σ w — 채택된 셀이 없으면 null. */
  value: number | null;
  /** 채택된 셀 수. */
  cells: number;
  /** 채택된 셀 가운데 CAGR ≤ 0 인 수 — 프롬프트의 정직 문장이 이 값을 쓴다. */
  shrinkingCells: number;
  /** Σ w ($B) — 0 이면 value 는 null. */
  weightTotal: number;
}

/** 지역×세그먼트 2단 표인가 — 한 단계 평평한 맵·배열·문자열은 표가 아니다. */
const isCellTable = (v: unknown): v is Record<string, Record<string, unknown>> =>
  isRec(v) && Object.values(v).every((row) => isRec(row));

/**
 * 2026 셀 규모 가중 평균 CAGR (design 2026-12-13-forward-demand-growth-weighted-mean,
 * DEC-20261212-09 방향 + DEC-20261213-04 승인).
 *
 * 한 산업이 다른 산업에 넘기는 전방 수요 성장률은 **셀 크기로 가중한 평균**이다 —
 * 무가중 평균은 매출의 90%를 가진 셀과 0.5%짜리 셀에 같은 무게를 준다. 가중치는
 * 같은 매트릭스의 같은 권역×세그먼트 `baseline2026` 셀 값($B)이며, 두 표의 키
 * 교집합만 센다. 없는 가중치를 앵커나 행 합계로 역산하지 않는다 — 그건 값을
 * 만드는 일이다(조용한 재스케일·날조 금지).
 *
 * **부호 필터는 없다**(사용자 판정 2026-12-13): 축소하는 세그먼트는 잡음이 아니라
 * 정보이고, 빼면 질량이 큰 축소 시장이 사라져 평균이 위로 편향된다. 파이프라인이
 * 도출 CAGR을 [0, 0.25]로 클램프하므로 음수 셀은 레거시·게이트 이전 seed 매트릭스에만
 * 있고, 0 셀은 "전망 없음"이지 0% 전망이 아니지만 둘 다 항에 들어간다. 그래서
 * `shrinkingCells`를 함께 돌려준다 — 호출자가 혼합 부호 평균을 성장률로 오독하지
 * 않도록 사실을 문장으로 밝히는 재료다.
 *
 * 채택 조건: `g`가 유한한 수이고 `w`가 유한한 수이며 `w > 0`. 가중치 0·누락 셀은
 * 항에서 빠지고(0 가중치 항과 합이 같다), `Σw = 0`이면 `value`는 null — 무가중
 * 평균으로 되돌아가지 않는다(방법을 바꾸고 라벨을 두면 거짓이 된다). 계산은
 * 전정밀이고 표시 반올림은 호출자가 한다.
 */
// S1 single-source pinning / section scope pure validators live in dedicated
// pure modules; re-exported here so pipeline, seed and corrections import one place.
export {
  checkPrimarySourceCoherence,
  checkCountryReconciliation,
  checkMatrixPinningGates,
  checkReferenceCoherence,
  compareCandidates,
  selectPrimarySource,
  resolveAnchor2026,
  compositionCagr as computeCompositionCagr,
} from "./market-pinning.ts";
export { checkSectionScope, normalizeJurisdictions, carveInComplete } from "./section-scope.ts";

export function weightedMeanCagrOfCells(
  matrix:
    | {
        baseline2026?: Record<string, Record<string, number>> | null;
        cagrBase?: Record<string, Record<string, number>> | null;
      }
    | null
    | undefined,
): CellWeightedGrowth {
  const none: CellWeightedGrowth = { value: null, cells: 0, shrinkingCells: 0, weightTotal: 0 };
  const cagrBase = matrix?.cagrBase;
  const baseline = matrix?.baseline2026;
  if (!isCellTable(cagrBase) || !isCellTable(baseline)) return none;
  let wSum = 0;
  let wgSum = 0;
  let cells = 0;
  let shrinkingCells = 0;
  for (const [region, segs] of Object.entries(cagrBase)) {
    for (const [seg, raw] of Object.entries(segs)) {
      if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
      const w = baseline[region]?.[seg];
      if (typeof w !== "number" || !Number.isFinite(w) || w <= 0) continue;
      wSum += w;
      wgSum += w * raw;
      cells += 1;
      if (raw <= 0) shrinkingCells += 1;
    }
  }
  if (cells === 0 || !(wSum > 0)) return { ...none, cells, shrinkingCells };
  return { value: wgSum / wSum, cells, shrinkingCells, weightTotal: wSum };
}

export const VALIDATION_STATUS_META: Record<string, { label: string; chip: string }> = {
  confirmed: { label: catalogText("ko", "components.marketSizing.validation.confirmed"), chip: "status-green" },
  directional: {
    label: catalogText("ko", "components.marketSizing.validation.directional"),
    chip: "status-in-progress",
  },
  impossible: { label: catalogText("ko", "components.marketSizing.validation.impossible"), chip: "status-red" },
};

const stepMeta = (id: string): { id: string; title: string; short: string } => ({
  id,
  title: catalogText("ko", `components.marketSizing.steps.${id}.title`),
  short: catalogText("ko", `components.marketSizing.steps.${id}.short`),
});
export const STEPS = [
  stepMeta("step-1"),
  stepMeta("step-2"),
  stepMeta("step-3"),
  stepMeta("step-4"),
  stepMeta("step-5"),
  stepMeta("step-6"),
  stepMeta("step-7"),
  stepMeta("step-8"),
];

/* ── Step-2 anchor notes for the frozen analysis (rendered as a list) ── */
export const REGISTRY = {
  runLabel: "hydraulic-breaker-matrix-seed",
  keyPrefix: "hb.",
  expectedRows: { baseline: 18, cagr: 54, total: 72 },
  ttlDays: 365,
  referenceImplementation: "skills/systematic-market-sizing",
};

export const AXES = [
  {
    axis: catalogText("ko", "components.marketSizing.axes.region.axis"),
    values: catalogText("ko", "components.marketSizing.axes.region.values"),
  },
  {
    axis: catalogText("ko", "components.marketSizing.axes.segment.axis"),
    values: catalogText("ko", "components.marketSizing.axes.segment.values"),
  },
  {
    axis: catalogText("ko", "components.marketSizing.axes.scenario.axis"),
    values: catalogText("ko", "components.marketSizing.axes.scenario.values"),
  },
];
