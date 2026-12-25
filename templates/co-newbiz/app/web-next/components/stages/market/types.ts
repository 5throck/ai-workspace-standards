// Split from components/stages/MarketAnalysisStage.tsx (Wave U-3 decomposition); behavior unchanged.
import type { SizingMatrix, UniformFallbackFinding } from "../../../lib/market-sizing.ts";
import type { SearchDiagnosticsView, SearchDiagnosticsCandidate } from "../../../lib/s1-search-diagnostics.ts";
import type { ProseValue } from "../../../lib/localization/prose.ts";
import type { EvidenceAcquisitionMetadata } from "../../../lib/s1-evidence-acquisition.ts";
import type { EvidenceReviewView } from "../../../lib/s1-evidence-review-store.ts";

/** POST /api/market-overview/analyses/[id]/search-assist response (design §5.3, no DB write). */
export interface SearchAssistReferencePrefill {
  source_label?: string;
  source_url?: string;
  market_geography?: "domestic" | "global";
  base_year?: number;
  base_size_b?: number;
  target_year?: number;
  external_cagr_pct?: number;
  quote?: string;
  notes?: string;
}

export interface SearchAssistQuote {
  url: string;
  quote: string;
  verified: boolean;
}

export interface SearchAssistCandidate extends SearchDiagnosticsCandidate {
  quoteVerified?: boolean;
  skipReason?: string;
}

export interface SearchAssistResponse {
  candidates: SearchAssistCandidate[];
  reference_prefill: SearchAssistReferencePrefill | null;
  quotes: SearchAssistQuote[];
  warnings: string[];
}

/** 가치사슬 전파 항목 (design 2026-12-12-s1-consistency §6.3) — 서버 라우트가
 *  그대로 내려보내는 표시용 행. 데이터 계약을 .ts에 두어 .tsx 타입 import가
 *  타입체크 설정을 끌고 들어오지 않게 한다. */
export interface PropagationPairView {
  from: number | null;
  to: number | null;
}

export interface PropagationSummaryView {
  anchor: PropagationPairView;
  bottomUpCagr: PropagationPairView;
  weightedCagr: PropagationPairView;
  /** 앞뒤 값을 만든 산업 — 사슬(깊이 2) 항목에서는 중간 산업이다(원점과 다르다). */
  changedIndustryId?: string | null;
}

export interface PropagationItem {
  id: string;
  industry_id: string;
  industry_name: string | null;
  analysis_id: string;
  root_change_id: string;
  root_industry_id: string;
  root_industry_name: string | null;
  /** 앞뒤 값을 만든 산업(사슬 항목에서는 중간 산업) — 패널이 숫자 옆에 붙는 이름. */
  changed_industry_id: string | null;
  changed_industry_name: string | null;
  relation: string;
  kind: "action_needed" | "reference";
  depth: number;
  summary: PropagationSummaryView | null;
  state: "open" | "rerun_started" | "done" | "dismissed";
  dismissed_reason: string | null;
  last_error: string | null;
  created_at: string;
  settled_at: string | null;
}

export interface PropagationCounts {
  needs_action: number;
  reference: number;
  rerun_started: number;
  open: number;
  /** 도구 설명용 대표 항목(design §6.3 목록 칩: `A 산업 보정(깊이 1) — 앵커 … CAGR …`).
   *  없으면 칩은 일반 문구로 돌아간다 — 지어내지 않는다. */
  top?: PropagationTopItem | null;
}

export interface PropagationTopItem {
  origin_name: string | null;
  depth: number;
  anchor_from: number | null;
  anchor_to: number | null;
  cagr_from: number | null;
  cagr_to: number | null;
}

/** 일괄 반영 배치의 행 상태 — 작업 큐 상태(`execution_job.status`)를 사람의 네 단어로 접은 값. */
export type PropagationBatchRowState = "waiting" | "running" | "done" | "failed";

export interface PropagationBatchNotice {
  id: string;
  state: string;
  relation: string;
  depth: number;
  origin_industry_id: string;
  origin_industry_name: string | null;
  last_error: string | null;
}

export interface PropagationBatchRow {
  analysis_id: string;
  industry_id: string;
  industry_name: string | null;
  job_id: string;
  job_status: string | null;
  state: PropagationBatchRowState;
  attempt: number;
  items: PropagationBatchNotice[];
  last_error: string | null;
}

export interface PropagationBatch {
  id: string;
  created_by: string;
  created_at: string;
  industry_count: number;
  item_count: number;
  estimated_llm_calls: number;
  cost_cap_llm_calls: number;
  states: Record<PropagationBatchRowState, number>;
  rows: PropagationBatchRow[];
}

export interface AnalysisDataState {
  /** true when status or error_message carries a source-eligibility blocking code
   *  (data_source_required, primary/global/domestic_source_unavailable) */
  required: boolean;
  code:
    | "data_source_required"
    | "primary_source_unavailable"
    | "global_source_unavailable"
    | "domestic_source_unavailable"
    | null;
  has_grounded_versions: boolean;
  latest_grounded_version_no: number | null;
  required_materials: readonly string[];
  invalidated_versions?: number;
}

export interface AnalysisInfo {
  id: string;
  status: "in_progress" | "completed" | "failed" | "pending" | "data_source_required" | "evidence_review_required";
  current_step: number;
  latest_version: number | null;
  created_at: string;
  completed_at: string | null;
  error_message?: string | null;
  data_state?: AnalysisDataState;
  after_analysis_id?: string | null;
  linked_relation?: string | null;
  // ADR-0131 — 완료된 분석의 재분석이 진행 중이면 status는 여전히 'completed'로
  // 이전 버전을 가리킨 채 이 플래그만 1이 된다(재분석 성공 시에만 status/
  // completed_at이 새 버전으로 "교체"된다 — 조용한 데이터 훼손 방지).
  rerun_in_progress?: number;
  // ADR-0131 후속 — 최신 완료 버전의 stepSummaries 소스를 서버가 미리 집계한
  // 값. all_synthesis: 전 단계 결정론 합성(수치 신뢰 불가) — partial_synthesis:
  // 일부 단계만 합성(대개 정성/규제 등 텍스트 섹션, 수치는 대부분 정상일 수
  // 있으나 확인 필요) — null: 완전히 LLM 산출이거나 완료 버전 없음.
  data_quality?: "all_synthesis" | "partial_synthesis" | null;
  // 가치사슬 전파 (design 2026-12-12-s1-consistency §6.3) — 이 분석에 열린 알림
  // 집계. needs_action = 원점이 이 산업의 고객 방향(재분석 권고), reference =
  // 공급자 방향(회색 안내). 없으면 null.
  propagation?: PropagationCounts | null;
  evidence_mode?: "standard" | "lightweight" | null;
  evidence_mode_reason?: string | null;
  evidence_review_state?: "pending" | "approved" | "rejected" | "published" | "cancelled" | null;
}
export interface IndustryRow {
  id: string;
  name_ko: string;
  name_en: string | null;
  ksic_code: string | null;
  driver_count: number;
  analysis: AnalysisInfo | null;
  pinned?: number;
}
export interface DriverRow {
  id: string;
  code: string;
  label_ko: string;
  description: string;
}
export interface IndustryLink {
  from_industry_id: string;
  to_industry_id: string;
  relation: string;
}
export interface MarketOverview {
  industries: IndustryRow[];
  drivers: DriverRow[];
  industryLinks?: IndustryLink[];
  stats: { value_chain_links: number; proxy_links: number; series_count: number; observation_count: number };
}
export interface DriverSensitivity {
  driver_label: string;
  /** null = 미측정 — 가중 평균을 낼 2026 기준선 셀이 없다. 0%와 반드시 구별한다. */
  sensitivity: number | null;
  lag_months: number | null;
  region_code: string | null;
  segment_code: string | null;
}
export interface AssumptionRow {
  assumption_key: string;
  kind: string;
  value: number;
  rationale: string | null;
  anchor_ref: string | null;
  as_of: string;
  ttl_days: number | null;
}
export interface LegacyProseView {
  legacy: boolean;
  fields: string[];
  language: string | null;
}

export interface VersionInfo {
  id?: string;
  version_no: number;
  changelog: string | null;
  created_by: string;
  created_at: string;
  legacyProse?: LegacyProseView | null;
}

/** ADR-0230 §7.5 read-overlay metadata attached to a localized payload. */
export interface LocalizationMetaView {
  requested: string;
  served: Record<string, string>;
  fallbacks: string[];
  stale: string[];
  provenance?: Record<string, string>;
}
export interface ChainLink {
  id: string;
  hop_type: "engineering" | "statistical" | "structural";
  coefficient: number | null;
  beta: number | null;
  r2: number | null;
  lag_months: number | null;
  evidence_ref: string;
  industry_id: string;
  name_ko: string;
  direction: "upstream" | "downstream";
  relation: string | null;
  hop_distance: number | null;
  source: string;
  status: string;
}
export interface ChainProposal {
  key: number;
  name: string;
  industry_id: string;
  name_ko: string;
  relation: string;
  note: string | null;
}
export interface LinkableIndustry {
  id: string;
  name_ko: string;
}
export interface IndustryDetail {
  industry: { id: string; name_ko: string; name_en: string | null; ksic_code: string | null };
  chain: {
    links: ChainLink[];
    legacyUntagged: ChainLink[];
    grade: { reliability_grade: string; grade_rationale: string } | null;
  };
  proposalContext?: { analysisId: string; versionNo: number; industryId: string } | null;
  proposals?: ChainProposal[];
  unmatchedProposals?: Array<{
    key: number;
    name: string;
    relation: string;
    note: string | null;
    reason: "unmatched" | "ambiguous" | "duplicate" | "invalid" | "conflict";
  }>;
  linkableIndustries?: LinkableIndustry[];
  driver_sensitivities: DriverSensitivity[];
  sizing: { run_id: string; run_label: string; assumptions: AssumptionRow[] } | null;
  versions: VersionInfo[];
}
export interface AnalysisDetail {
  id: string;
  status: "in_progress" | "completed" | "failed" | "pending" | "data_source_required" | "evidence_review_required";
  current_step: number;
  name_ko: string;
  market_geography?: "domestic" | "global" | null;
  error_message?: string | null;
  /** D-9/D-10 data_state contract — absent on older servers (UI falls back to status/error_message). */
  data_state?: AnalysisDataState | null;
  /** D-9/D-10 additive search diagnostics view (latest data_source_required failure); null when none. */
  search_diagnostics?: SearchDiagnosticsView | null;
  evidence_mode?: "standard" | "lightweight" | null;
  evidence_mode_reason?: string | null;
  evidence_review_state?: "pending" | "approved" | "rejected" | "published" | "cancelled" | null;
  evidence_review?: EvidenceReviewView | null;
  awaiting_evidence_review?: boolean;
  evidence_acquisition?: EvidenceAcquisitionMetadata | null;
  versions: Array<{
    id?: string;
    version_no: number;
    payload: {
      matrix?: SizingMatrix;
      stepSummaries?: Array<{
        step: number;
        summary: string;
        source: string;
        summaryCodes?: ProseValue[];
        pendingInputs: ProseValue[];
      }>;
      _localization?: LocalizationMetaView;
    } | null;
    changelog: string | null;
    created_by: string;
    created_at: string;
    data_confidence_grade?: string | null;
    confidence_basis?: string | null;
    /** Legacy prose verdict (design §8): pre-change versions keep stored Korean prose
     *  with a Korean badge and a re-run action instead of rewriting the version. */
    legacyProse?: LegacyProseView | null;
    /** 균등 폴백 산출물 표시 (Amendment 2026-12-14 §11) — 서버가 읽기 시점에 계산한
     *  서명. 있으면 이 버전의 권역 구조는 모델 추정이 아니다(배너가 말한다). */
    uniformFallback?: UniformFallbackFinding | null;
    evidenceAcquisition?: EvidenceAcquisitionMetadata;
  }>;
  // 가치사슬 전파 항목 (design §6.3 ②) — 리포트 패널이 그대로 렌더한다.
  propagation?: PropagationItem[];
  // 일괄 반영 배치(§6.6) — 이 분석이 마지막으로 참여한 배치의 산업별 진행. 행 상태는
  // 작업 큐의 상태에서 유도되므로(대기/진행/완료/실패) 사본을 저장하지 않는다.
  propagation_batch?: PropagationBatch | null;
}
export interface LlmStatus {
  configured: boolean;
  provider: string | null;
  model: string | null;
}
export interface KsicEntryView {
  code: string;
  name_ko: string;
  detail: string | null;
  profile: boolean;
  matched_by?: "alias" | "name";
  alias?: string;
}

// 산업 간 가치사슬 관계도 — 큐레이션된 수요 산업 연계(전방/전전방/후방/후후방,
// ADR-0129)를 SVG로 시각화한다. 레이어(서버가 Kahn 레이어링으로 계산)를
// 가로축, 같은 레이어 안에서는 세로로 노드를 배치하고 화살표로 방향을 그린다.
export interface ChainGraphNode {
  id: string;
  name_ko: string;
  analyzed: boolean;
  layer: number;
}
export interface ChainGraphEdge {
  from: string;
  to: string;
  relation: string;
  hopDistance: number | null;
}

// Calibration panel row payloads (design 2026-09-18-s1-growth-gap-calibration;
// GET /api/market-overview/industry/[id]/calibration). Moved out of
// CalibrationPanel.tsx (addendum 2026-11-12b) to keep the component under the
// 400-line decomposition cap.
export interface CalibrationProposalRow {
  id: string;
  driver: string;
  direction: "upside" | "downside";
  impact_pct: number;
  rationale: string;
  /** GET 라우트가 proposed_by 마커를 번역해 내려보내는 행 종류 플래그 —
   *  true면 드라이버 제외 제안(기각 확정 = 제외 확정, 수용 버튼 없음,
   *  amendment 2026-11-13b). */
  is_exclusion?: boolean;
}
export interface CalibrationAcceptedRow {
  id: string;
  driver: string;
  direction: "upside" | "downside";
  impact_pct: number;
}
export interface CalibrationTrendRow {
  version_no: number;
  created_at: string;
  gap_pct: number;
  our_cagr_pct: number | null;
  external_cagr_pct: number | null;
  triggered: boolean;
}
export interface CalibrationReferenceRow {
  id: string;
  superseded_at: string | null;
  superseded_by: string | null;
  source_label: string;
  source_url: string | null;
  target_year: number;
  /** Stated CAGR; null = not stated (ADR-0228). */
  external_cagr_pct: number | null;
  /** Usable CAGR + basis from the GET view; `implied` is derived from the sizes. */
  effective_cagr_pct?: number | null;
  cagr_basis?: "stated" | "implied" | "none";
  external_size_b: number | null;
  captured_from: string;
}
export interface CalibrationEscalationRow {
  id: string;
  base_our_cagr_pct: number;
  external_cagr_pct: number;
  scaled_cagr_pct: number;
  residual_gap_pct: number;
  rationale: string;
  decided_by: string;
  created_at: string;
}
