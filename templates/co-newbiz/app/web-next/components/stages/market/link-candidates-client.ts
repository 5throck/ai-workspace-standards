"use client";

// Client-side candidate lookup/state helpers for the S1 link-candidates modal.
// Extracted from useMarketLinking.ts (Wave U-3 size cap) with behavior unchanged.
import type { Dispatch, SetStateAction } from "react";
import { api } from "../../../lib/api.ts";
import type { LinkModalStep, MarketGeographyValue, RerunEvidenceMode } from "../../../lib/link-analysis-queue.ts";

export interface RelatedCandidate {
  name_ko: string;
  industry_id: string | null;
  relation: string;
  note: string | null;
  source: "link" | "analysis" | "proxy";
  linkSource?: string;
  linkStatus?: string;
  // ADR-0129 — 이미 등록된 활성 proxy_link 행에서 온 후보인지. locked 후보는
  // 재분석 시 자동 반영되므로 해제할 수 없고(선택 해제 불가), 기본 선택됨.
  locked: boolean;
}

export interface LinkModalState {
  open: boolean;
  primaryName: string; // 이번에 분석(또는 재분석)할 대상
  rerunAnalysisId: string | null; // 재분석 모드일 때 대상 분석 id
  industryId: string | null; // 목록 lookup에서 얻은 산업 id (레거시 참조 사전 확인·폐기용)
  step: LinkModalStep;
  candidatesLoaded: boolean; // 후보 조회 시작 여부(1회만 조회)
  storedGeography: MarketGeographyValue | null; // 재분석 저장 범위. null = 레거시 NULL·조회 실패·신규
  propagationItemId: string | null;
  /** Phase 3 assisted-search keywords forwarded to the rerun body (max 3, each <=120 chars). */
  extraQueries: string[] | null;
  candidates: RelatedCandidate[];
  industryKnown: boolean; // 대상이 산업 마스터에 등록되어 있는지
  selected: Set<string>;
  loading: boolean;
  running: boolean;
  // 방법론 패널 P0 — 대체/보완 관계는 사슬 후보에서 분리해 "대체 위협"으로 표출한다.
  substitutes: Array<{ name_ko: string; relation: string; note: string | null }>;
  /** 확정된/입력 중인 시장 범위. 신규: 폼에서 전달된 값. 재분석: 1단계 select 값(저장 범위 미리 선택). */
  marketGeography: "" | MarketGeographyValue;
  /** 재분석 1단계에서 저장 범위와 다른 범위를 고를 때 입력하는 변경 사유. */
  geographyReason: string;
  /** Evidence acquisition mode for reruns (ADR-0235) — standard by default. */
  evidenceMode: RerunEvidenceMode;
  /** Required reason when lightweight is explicitly selected. */
  evidenceModeReason: string;
}

export const emptyLinkModal = (): LinkModalState => ({
  open: false,
  primaryName: "",
  rerunAnalysisId: null,
  industryId: null,
  step: "candidates",
  candidatesLoaded: false,
  storedGeography: null,
  propagationItemId: null,
  extraQueries: null,
  candidates: [],
  industryKnown: false,
  selected: new Set(),
  loading: false,
  running: false,
  substitutes: [],
  marketGeography: "",
  geographyReason: "",
  evidenceMode: "standard",
  evidenceModeReason: "",
});

// ADR-0129 — 서버가 붙여준 linkSource/linkStatus로 "이미 등록된 활성 연계"
// 여부를 판정하고, locked 후보는 기본 선택 상태로 미리 채운다.
export function markLocked(candidates: RelatedCandidate[]): RelatedCandidate[] {
  return candidates.map((c) => ({ ...c, locked: c.linkSource !== undefined && c.linkStatus === "active" }));
}
export function preselectLocked(candidates: RelatedCandidate[]): Set<string> {
  return new Set(candidates.filter((c) => c.locked).map((c) => c.name_ko));
}

export interface LinkCandidatesClientDeps {
  epochRef: { current: number };
  setLinkModal: Dispatch<SetStateAction<LinkModalState>>;
}

export async function fetchCandidates(deps: LinkCandidatesClientDeps, primaryName: string, epoch: number) {
  const { epochRef, setLinkModal } = deps;
  try {
    const r = await api.get<{
      industry: { id: string } | null;
      candidates: RelatedCandidate[];
      substitutes?: Array<{ name_ko: string; relation: string; note: string | null }>;
    }>(`/api/market-overview/related-candidates?name=${encodeURIComponent(primaryName)}`);
    if (epochRef.current !== epoch) return;
    if (r.data.candidates.length > 0 || (r.data.substitutes?.length ?? 0) > 0) {
      const candidates = markLocked(r.data.candidates);
      setLinkModal((p) => ({
        ...p,
        loading: false,
        candidatesLoaded: true,
        industryKnown: r.data.industry !== null,
        candidates,
        selected: preselectLocked(candidates),
        substitutes: r.data.substitutes ?? [],
      }));
      return;
    }
    // 저장된 후보(연계 링크·과거 분석)가 없으면 1차 가치사슬 연계 산업 분석을
    // 자동 실행해 관련 산업과 연관성을 먼저 보여준다 (사용자 결정 사항).
    setLinkModal((p) => ({ ...p, loading: true, industryKnown: r.data.industry !== null }));
    const p = await api.post<{
      industry: { id: string } | null;
      candidates: RelatedCandidate[];
      substitutes?: Array<{ name_ko: string; relation: string; note: string | null }>;
    }>("/api/market-overview/related-candidates", { name: primaryName });
    if (epochRef.current !== epoch) return;
    const candidates = markLocked(p.data.candidates);
    setLinkModal((prevState) => ({
      ...prevState,
      loading: false,
      candidatesLoaded: true,
      industryKnown: p.data.industry !== null,
      candidates,
      selected: preselectLocked(candidates),
      substitutes: p.data.substitutes ?? [],
    }));
  } catch {
    if (epochRef.current !== epoch) return;
    setLinkModal((p) => ({ ...p, loading: false }));
  }
}

/** Re-run the first-pass value-chain candidate analysis from inside the modal. */
export async function rerunProxyAnalysisForModal(deps: LinkCandidatesClientDeps, linkModal: LinkModalState) {
  const { epochRef, setLinkModal } = deps;
  if (linkModal.loading || linkModal.running) return;
  const epoch = epochRef.current;
  setLinkModal((prev) => ({ ...prev, loading: true }));
  try {
    const p = await api.post<{
      industry: { id: string } | null;
      candidates: RelatedCandidate[];
      substitutes?: Array<{ name_ko: string; relation: string; note: string | null }>;
    }>("/api/market-overview/related-candidates", { name: linkModal.primaryName });
    if (epochRef.current !== epoch) return;
    const candidates = markLocked(p.data.candidates);
    setLinkModal((prev) => ({
      ...prev,
      loading: false,
      candidatesLoaded: true,
      industryKnown: p.data.industry !== null,
      candidates,
      substitutes: p.data.substitutes ?? [],
      // 재실행으로 새로 온 locked 후보도 선택 목록에 포함시키되, 사용자가
      // 이미 직접 고른(비-locked) 선택은 유지한다.
      selected: new Set([...prev.selected, ...preselectLocked(candidates)]),
    }));
  } catch {
    if (epochRef.current !== epoch) return;
    setLinkModal((prev) => ({ ...prev, loading: false }));
  }
}
