"use client";

// Split from components/stages/MarketAnalysisStage.tsx (Wave U-3 decomposition); behavior unchanged.
// 2026-12-15 geography/value-chain revision: modal step machine, deferred candidate
// fetch, linked queueing for both new and rerun modes; rerun always confirms geography
// (stored preselected, scope change requires a reason).
import { useState, useCallback, useRef } from "react";
import { api } from "../../../lib/api.ts";
import type { useMarketData } from "./useMarketData.ts";
import { useTranslations } from "next-intl";
import {
  canProceedFromRerunGeographyStep,
  canToggleQueueSelection,
  buildLinkedQueuePayloads,
  initialLinkModalStep,
  resolveRerunEvidenceModeRequest,
  resolveRerunGeographyRequest,
  type MarketGeographyValue,
} from "../../../lib/link-analysis-queue.ts";
import {
  emptyLegacyRefAction,
  fetchActiveExternalReference,
  legacyAlertState,
  legacyReferenceDetailsFromError,
  resolveIndustryIdForAnalysis,
  type LegacyRefActionState,
  type LegacyReferenceField,
  type LegacyReferenceClientView,
  type LegacyRerunTarget,
} from "./legacy-reference.ts";

import {
  emptyLinkModal,
  fetchCandidates as fetchCandidatesForModal,
  rerunProxyAnalysisForModal,
  type LinkModalState,
} from "./link-candidates-client.ts";

export function useMarketLinking(prev: ReturnType<typeof useMarketData>) {
  const t = useTranslations("stages.s1.useMarketLinking");
  const ts = useTranslations("market.sizing");
  const tc = useTranslations("common");
  const {
    setError,
    newCode,
    setNewName,
    setNewCode,
    setNewGeography,
    setKsicResults,
    setShowNewForm,
    refreshOverview,
    setLinkNotice,
    urlSync,
    router,
    setLocalIndustry,
    setDetail,
  } = prev;

  // ── 가치사슬 연계 후보 모달 (S1 분석·재분석 범위 선택) ──
  const [linkModal, setLinkModal] = useState<LinkModalState>(emptyLinkModal);
  const epochRef = useRef(0);
  // ── 레거시 미완성 외부 참조 폐기 (design 2026-12-15, DEC-20261215-03 D-7) ──
  const [legacyRefAction, setLegacyRefAction] = useState<LegacyRefActionState>(emptyLegacyRefAction);
  const legacyRetireBusyRef = useRef(false);

  function fetchCandidates(primaryName: string, epoch: number) {
    return fetchCandidatesForModal({ epochRef, setLinkModal }, primaryName, epoch);
  }

  function resetLinkModal() {
    epochRef.current += 1;
    setLinkModal(emptyLinkModal());
  }

  function closeLinkModal() {
    if (linkModal.running) return;
    resetLinkModal();
  }

  async function openLinkModal(
    primaryName: string,
    rerunAnalysisId: string | null = null,
    opts?: {
      marketGeography?: MarketGeographyValue;
      propagationItemId?: string | null;
      extraQueries?: string[] | null;
    },
  ) {
    const epoch = ++epochRef.current;
    if (rerunAnalysisId === null) {
      const geography = opts?.marketGeography;
      if (!geography) {
        setError(ts("geography.required"));
        return;
      }
      setLinkModal({
        ...emptyLinkModal(),
        open: true,
        primaryName,
        rerunAnalysisId: null,
        step: initialLinkModalStep(null, null),
        candidatesLoaded: true,
        storedGeography: null,
        propagationItemId: null,
        extraQueries: null,
        loading: true,
        marketGeography: geography,
      });
      await fetchCandidates(primaryName, epoch);
      return;
    }

    // 재분석: 목록 lookup으로 저장 범위와 industry_id를 확인한다. 조회 실패는
    // fail-safe로 레거시 NULL과 동일하게 지리 확인 단계를 노출한다.
    let storedGeography: MarketGeographyValue | null = null;
    let industryId: string | null = null;
    try {
      const r = await api.get<{
        analyses: Array<{ id: string; market_geography?: string | null; industry_id?: string | null }>;
      }>("/api/market-overview/analyses");
      const row = r.data.analyses.find((a) => a.id === rerunAnalysisId);
      if (row?.market_geography === "domestic" || row?.market_geography === "global") {
        storedGeography = row.market_geography;
      }
      if (typeof row?.industry_id === "string" && row.industry_id) industryId = row.industry_id;
    } catch {
      storedGeography = null;
    }
    if (epochRef.current !== epoch) return;

    // 레거시 미완성 활성 참조 사전 확인(D-7 진입점 1): 있으면 모달을 열지 않고
    // 경고 대화상자로 수렴한다. 사전 조회 실패는 fail-safe로 기존 모달 흐름 유지.
    if (industryId) {
      try {
        const refRes = await api.get<{ reference: LegacyReferenceClientView | null }>(
          `/api/market-overview/industry/${encodeURIComponent(industryId)}/external-reference`,
        );
        if (epochRef.current !== epoch) return;
        const reference = refRes.data.reference;
        if (reference?.legacy_incomplete) {
          setLegacyRefAction(
            legacyAlertState(
              {
                referenceId: reference.id,
                referenceLabel: reference.source_label,
                missingFields: reference.missing_fields ?? [],
              },
              {
                primaryName,
                analysisId: rerunAnalysisId,
                industryId,
                propagationItemId: opts?.propagationItemId ?? null,
              },
            ),
          );
          return;
        }
      } catch {
        // fail-safe: proceed to open modal; 409/pipeline failure converges downstream
      }
    }

    const step = initialLinkModalStep(rerunAnalysisId, storedGeography);
    // 재분석은 항상 1단계(지리 확인)로 열고 저장 범위를 미리 선택한다. 후보 조회는
    // 1단계 `다음` 이후까지 미룬다(D-3/D-6). 조회 실패는 storedGeography null fail-safe.
    setLinkModal({
      ...emptyLinkModal(),
      open: true,
      primaryName,
      rerunAnalysisId,
      industryId,
      step,
      candidatesLoaded: false,
      storedGeography,
      propagationItemId: opts?.propagationItemId ?? null,
      extraQueries: opts?.extraQueries ?? null,
      loading: false,
      marketGeography: storedGeography ?? "",
    });
  }

  function setGeographyReason(reason: string) {
    setLinkModal((prevState) => ({ ...prevState, geographyReason: reason }));
  }

  function nextFromGeographyStep() {
    if (
      !canProceedFromRerunGeographyStep(linkModal.marketGeography, linkModal.storedGeography, linkModal.geographyReason)
    )
      return;
    if (linkModal.running) return;
    const shouldFetch = !linkModal.candidatesLoaded;
    setLinkModal((prevState) => ({
      ...prevState,
      step: "candidates",
      ...(shouldFetch ? { candidatesLoaded: true, loading: true } : {}),
    }));
    if (shouldFetch) void fetchCandidates(linkModal.primaryName, epochRef.current);
  }

  function backToGeographyStep() {
    if (linkModal.running) return;
    if (linkModal.rerunAnalysisId === null) return;
    setLinkModal((prevState) => ({ ...prevState, step: "geography" }));
  }

  // 1차 가치사슬 연계 산업 분석 재실행 — 모달 안에서 수동으로 다시 돌릴 수 있다.
  function rerunProxyAnalysis() {
    return rerunProxyAnalysisForModal({ epochRef, setLinkModal }, linkModal);
  }

  // 레드팀 가드레일 — 대기 큐 상한: 무제한 큐는 비용·시간 폭탄이 된다.
  // 잠금 후보·primary·비허용 관계는 상한에서 제외한다(Q-3, D-5).
  function toggleCandidate(name: string, locked: boolean) {
    if (locked) return; // 등록된 연계 후보는 재분석에 자동 반영되어 해제할 수 없다.
    setLinkModal((prev) => {
      const selected = new Set(prev.selected);
      if (selected.has(name)) selected.delete(name);
      else {
        if (!canToggleQueueSelection(selected, prev.candidates, prev.primaryName, name)) return prev;
        selected.add(name);
      }
      return { ...prev, selected };
    });
  }

  async function runWithSelections() {
    if (linkModal.running) return;
    let rerunRequest: ReturnType<typeof resolveRerunGeographyRequest> | null = null;
    let evidenceRequest: ReturnType<typeof resolveRerunEvidenceModeRequest> | null = null;
    if (linkModal.rerunAnalysisId) {
      rerunRequest = resolveRerunGeographyRequest({
        chosen: linkModal.marketGeography,
        stored: linkModal.storedGeography,
        reason: linkModal.geographyReason,
      });
      if (!rerunRequest.ok) {
        setError(rerunRequest.reason === "reason_required" ? t("scopeChangeReasonRequired") : ts("geography.required"));
        return;
      }
      evidenceRequest = resolveRerunEvidenceModeRequest({
        mode: linkModal.evidenceMode,
        reason: linkModal.evidenceModeReason,
      });
      if (!evidenceRequest.ok) {
        setError(t("evidenceModeReasonRequired"));
        return;
      }
    }
    const chosenGeography = linkModal.marketGeography;
    if (!chosenGeography) {
      setError(ts("geography.required"));
      return;
    }
    const geography: MarketGeographyValue = chosenGeography;
    setLinkModal((prev) => ({ ...prev, running: true }));
    setError(null);
    try {
      let anchorId: string;
      let effectiveGeography: MarketGeographyValue = geography;
      if (linkModal.rerunAnalysisId && rerunRequest?.ok) {
        // 재분석: 상속(chosen===stored) / 레거시 명시 선언 / 저장 범위 변경(사유 필수) — D-7
        const rerunRes = await api.post<{
          analysis_id: string;
          status: string;
          reused?: boolean;
          market_geography?: string | null;
        }>(`/api/market-overview/analyses/${encodeURIComponent(linkModal.rerunAnalysisId)}/rerun`, {
          ...rerunRequest.payload,
          ...(evidenceRequest?.ok ? evidenceRequest.payload : {}),
          ...(linkModal.propagationItemId ? { propagation_item_id: linkModal.propagationItemId } : {}),
          ...(linkModal.extraQueries && linkModal.extraQueries.length > 0
            ? { extra_queries: linkModal.extraQueries }
            : {}),
        });
        anchorId = rerunRes.data.analysis_id;
        effectiveGeography =
          rerunRes.data.market_geography === "domestic" || rerunRes.data.market_geography === "global"
            ? rerunRes.data.market_geography
            : (linkModal.marketGeography as MarketGeographyValue);
      } else {
        const res = await api.post<{ analysis_id: string; reused?: boolean; market_geography?: string }>(
          "/api/market-overview/analyses",
          {
            name_ko: linkModal.primaryName,
            ksic_code: newCode.trim() || undefined,
            market_geography: geography,
          },
        );
        // D-10: 대상 생성/재사용 성공 시 신규 폼 초기화
        setNewName("");
        setNewCode("");
        setNewGeography("");
        setKsicResults(null);
        setShowNewForm(false);
        anchorId = res.data.analysis_id;
        // reused:true여도 연계를 모두 큐잉한다(Q-1, D-18).
      }
      const payloads = buildLinkedQueuePayloads({
        primaryName: linkModal.primaryName,
        anchorAnalysisId: anchorId,
        marketGeography: effectiveGeography,
        candidates: linkModal.candidates,
        selected: linkModal.selected,
      });
      let extraCount = 0;
      for (const payload of payloads) {
        try {
          await api.post("/api/market-overview/analyses", payload);
          extraCount++; // 신규 생성(202/201)과 대상 산업 재사용(200 reused) 모두 성공으로 센다
        } catch (err) {
          await refreshOverview();
          resetLinkModal();
          if (extraCount > 0) {
            setLinkNotice(t("p1LinkedIndustryIesQueued", { count: extraCount, primary: linkModal.primaryName }));
          }
          setError(
            t("linkedQueuePartialFailure", {
              count: extraCount,
              industry: payload.name_ko,
              error: err instanceof Error ? err.message : tc("analysisStartFailed"),
            }),
          );
          return;
        }
      }
      await refreshOverview();
      resetLinkModal();
      if (extraCount > 0) {
        setLinkNotice(t("p1LinkedIndustryIesQueued", { count: extraCount, primary: linkModal.primaryName }));
      }
    } catch (err) {
      // 409 reference_legacy_incomplete (D-7) — 같은 폐기 경고 경로로 수렴시킨다.
      const legacyDetails = linkModal.rerunAnalysisId ? legacyReferenceDetailsFromError(err) : null;
      if (legacyDetails && linkModal.rerunAnalysisId) {
        const target: LegacyRerunTarget = {
          primaryName: linkModal.primaryName,
          analysisId: linkModal.rerunAnalysisId,
          industryId: linkModal.industryId ?? null,
          propagationItemId: linkModal.propagationItemId,
        };
        resetLinkModal();
        setError(null);
        setLegacyRefAction(legacyAlertState(legacyDetails, target));
        return;
      }
      // 대상 POST 실패 — 범위 불일치 409(active_analysis_geography_mismatch)·400
      // (scope_change_requires_confirmation) 포함. 모달 유지(2단계), running=false.
      // 모든 재분석은 "이전"으로 1단계 복귀 가능.
      setError(err instanceof Error ? err.message : tc("analysisStartFailed"));
      setLinkModal((prev) => ({ ...prev, running: false }));
    }
  }

  // 레거시 참조 폐기 → 성공 알림·목록 새로고침 → 기존 재분석 흐름 계속(모달/지리 확인 유지).
  async function runLegacyRetire(
    target: LegacyRerunTarget,
    meta: { referenceId: string | null; referenceLabel: string; missingFields: LegacyReferenceField[] },
    openDialog: boolean,
  ) {
    if (legacyRetireBusyRef.current) return;
    legacyRetireBusyRef.current = true;
    setError(null);
    setLegacyRefAction({ phase: "superseding", open: openDialog, ...meta, target, busy: true, error: null });
    try {
      let industryId = target.industryId;
      if (!industryId) {
        industryId = await resolveIndustryIdForAnalysis(target.analysisId);
        if (!industryId) throw new Error(tc("analysisStartFailed"));
      }
      const active = await fetchActiveExternalReference(industryId);
      let label = meta.referenceLabel || active?.source_label || "";
      if (active?.legacy_incomplete) {
        await api.delete(`/api/market-overview/industry/${encodeURIComponent(industryId)}/external-reference`, {
          id: active.id,
        });
        label = active.source_label || label;
      } else if (active?.source_label) {
        label = active.source_label;
      }
      setLinkNotice(t("legacyReferenceRetiredNotice", { reference: label }));
      await refreshOverview();
    } catch (err) {
      legacyRetireBusyRef.current = false;
      setLegacyRefAction((prev) => ({
        ...prev,
        phase: "error",
        busy: false,
        error: t("legacyReferenceRetireFailed", {
          error: err instanceof Error ? err.message : tc("analysisStartFailed"),
        }),
      }));
      return;
    }
    legacyRetireBusyRef.current = false;
    setLegacyRefAction(emptyLegacyRefAction());
    await openLinkModal(target.primaryName, target.analysisId, {
      ...(target.propagationItemId ? { propagationItemId: target.propagationItemId } : {}),
    });
  }

  /** Explicit click: retire (re-check GET first, skip DELETE if already gone/complete) then rerun. */
  async function retireLegacyReferenceAndRerun(params?: {
    primaryName: string;
    analysisId: string;
    industryId: string | null;
    referenceLabel?: string;
    missingFields?: LegacyReferenceField[];
  }) {
    if (legacyRetireBusyRef.current) return;
    if (params) {
      await runLegacyRetire(
        {
          primaryName: params.primaryName,
          analysisId: params.analysisId,
          industryId: params.industryId,
          propagationItemId: null,
        },
        {
          referenceId: null,
          referenceLabel: params.referenceLabel ?? "",
          missingFields: params.missingFields ?? [],
        },
        false,
      );
      return;
    }
    const action = legacyRefAction;
    if (!action.open || !action.target) return;
    await runLegacyRetire(action.target, action, true);
  }

  function cancelLegacyReferenceRetire() {
    if (legacyRetireBusyRef.current || legacyRefAction.busy) return;
    setLegacyRefAction(emptyLegacyRefAction());
  }

  const backToList = useCallback(() => {
    if (urlSync) router.replace("/market");
    else setLocalIndustry(null);
    setDetail(null);
  }, [urlSync, router, setLocalIndustry, setDetail]);

  // 재분석: 실패 재시작 또는 분석일 경과에 따른 데이터 갱신. 새 버전으로 쌓임.
  const STALE_DAYS = 90;
  const relDate = (d: string | null) => {
    if (!d) return null;
    const days = Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
    if (days <= 0) return t("today");
    if (days < 30) return t("p1DAgo", { days: days });
    if (days < 365) return t("p1MoAgo", { months: Math.floor(days / 30) });
    return t("p1YrAgo", { years: Math.floor(days / 365) });
  };
  async function rerunAnalysis(analysisId: string, industryName: string) {
    // 재분석도 연관 산업 선택 모달을 거친다 — 저장 범위 보유/레거시 분기는 openLinkModal이 판정한다.
    await openLinkModal(industryName, analysisId);
  }
  return {
    backToList,
    STALE_DAYS,
    openLinkModal,
    relDate,
    rerunAnalysis,
    linkModal,
    setLinkModal,
    closeLinkModal,
    setGeographyReason,
    nextFromGeographyStep,
    backToGeographyStep,
    toggleCandidate,
    rerunProxyAnalysis,
    runWithSelections,
    legacyRefAction,
    retireLegacyReferenceAndRerun,
    cancelLegacyReferenceRetire,
  };
}
