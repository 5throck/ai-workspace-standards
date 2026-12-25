"use client";

// Split from components/stages/MarketAnalysisStage.tsx (Wave U-3 decomposition); behavior unchanged.
import { useEffect, useState } from "react";
import { useAuth } from "../../../lib/auth-client.tsx";
import { canWriteBusiness } from "../../../lib/project-write-access.ts";
import { api } from "../../../lib/api.ts";
import { regionTotal, type MarketGeography, type SizingMatrix } from "../../../lib/market-sizing.ts";
import type { IndustryDetail, ChainProposal } from "./types.ts";
import { currentProposalDetail as selectCurrentProposalDetail } from "./proposal-context.ts";
import { useTranslations } from "next-intl";
import type { ProseValue } from "../../../lib/localization/prose.ts";

export function useSizingReport({
  detail,
  matrix,
  stepSummaries,
  analysisId,
  versionNo,
  analysisMarketGeography,
  onAddLinked,
  onRequestRerun,
}: {
  detail: IndustryDetail;
  matrix: SizingMatrix;
  stepSummaries: Array<{
    step: number;
    summary: string;
    source: string;
    summaryCodes?: ProseValue[];
    pendingInputs: ProseValue[];
  }> | null;
  analysisId: string | null;
  versionNo: number | null;
  /** 레거시 버전(매트릭스에 marketGeography 없음)의 지리 폴백 — 4-B·5-B 표시 정규화용. */
  analysisMarketGeography?: MarketGeography | null;
  onAddLinked?: () => void;
  onRequestRerun?: (analysisId: string, opts?: { propagationItemId?: string }) => void;
}) {
  const t = useTranslations("stages.s1.useSizingReport");
  const tc = useTranslations("common");

  const [tab, setTab] = useState<
    | "overview"
    | "structure"
    | "competitive"
    | "size"
    | "allocation"
    | "external"
    | "growth"
    | "pipeline"
    | "qualitative"
    | "regulation"
    | "risk"
    | "validate"
  >("overview");
  const [rerunError, setRerunError] = useState<string | null>(null);
  // ADR-0126 — 가치사슬 연계 제안 승인 (analyst+). 승인 시 structural hop으로
  // 등록되고 산업 상세를 다시 불러와 링크 테이블·제안 목록을 갱신한다. 부모가
  // detail을 소유하므로 갱신 결과는 로컬 뷰(localDetail)로 겹쳐 쓴다.
  const { me } = useAuth();
  const canCurate = canWriteBusiness(me?.role);
  const [localDetail, setLocalDetail] = useState<IndustryDetail | null>(null);
  const [approving, setApproving] = useState<string | null>(null);
  const [chainLinkError, setChainLinkError] = useState<string | null>(null);
  const [manualLink, setManualLink] = useState({ industry_id: "", relation: tc("downstream"), evidence_ref: "" });
  const [linkSaving, setLinkSaving] = useState(false);
  const [linkSaved, setLinkSaved] = useState(false);
  const [retiringLinkId, setRetiringLinkId] = useState<string | null>(null);
  const [legacyRelation, setLegacyRelation] = useState<Record<string, string>>({});
  const [legacyAssigning, setLegacyAssigning] = useState<string | null>(null);
  const [proposalDetail, setProposalDetail] = useState<IndustryDetail | null>(null);
  const [proposalRevision, setProposalRevision] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision triggers a refresh after a link mutation.
  useEffect(() => {
    let cancelled = false;
    setProposalDetail(null);
    if (analysisId && versionNo !== null) {
      const params = new URLSearchParams({ analysisId, versionNo: String(versionNo) });
      api
        .get<IndustryDetail>(`/api/market-overview/industry/${encodeURIComponent(detail.industry.id)}?${params}`)
        .then((r) => {
          if (
            !cancelled &&
            r.data.proposalContext?.analysisId === analysisId &&
            r.data.proposalContext.versionNo === versionNo &&
            r.data.proposalContext.industryId === detail.industry.id
          )
            setProposalDetail(r.data);
        })
        .catch(() => {
          if (!cancelled) setProposalDetail(null);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [analysisId, versionNo, detail.industry.id, proposalRevision]);
  // Effects run after rendering: never expose the previous selection while its
  // cleanup and replacement request are still pending.
  const currentProposalDetail = selectCurrentProposalDetail(proposalDetail, detail.industry.id, analysisId, versionNo);
  const view = {
    ...(localDetail?.industry.id === detail.industry.id ? localDetail : detail),
    proposals: currentProposalDetail?.proposals ?? [],
    unmatchedProposals: currentProposalDetail?.unmatchedProposals ?? [],
  };

  async function reload() {
    const r = await api.get<IndustryDetail>(`/api/market-overview/industry/${encodeURIComponent(detail.industry.id)}`);
    setLocalDetail(r.data);
    setProposalDetail(null);
    setProposalRevision((v) => v + 1);
  }

  async function approveProposal(p: ChainProposal) {
    if (approving || !currentProposalDetail || !analysisId || versionNo === null) return;
    if (!currentProposalDetail.proposals?.some((candidate) => candidate === p)) return;
    setApproving(p.industry_id);
    setChainLinkError(null);
    try {
      await api.post(`/api/market-overview/industry/${encodeURIComponent(detail.industry.id)}/chain-links`, {
        relation: p.relation,
        industry_id: p.industry_id,
        evidence_ref: t("approvedS1MarketStructureDefinition", {
          relation: p.relation,
          name: p.name,
          note: p.note ? ` (${p.note})` : "",
        }),
        approved_proposal: true,
        analysisId,
        versionNo,
        candidateKey: p.key,
      });
      await reload();
    } catch (e) {
      setChainLinkError(e instanceof Error ? e.message : t("failedToRegisterTheLink"));
    } finally {
      setApproving(null);
    }
  }

  async function submitManualLink() {
    if (!detail || linkSaving || !manualLink.industry_id || !manualLink.evidence_ref.trim()) return;
    setLinkSaving(true);
    setChainLinkError(null);
    setLinkSaved(false);
    try {
      await api.post(`/api/market-overview/industry/${encodeURIComponent(detail.industry.id)}/chain-links`, {
        relation: manualLink.relation,
        industry_id: manualLink.industry_id,
        evidence_ref: manualLink.evidence_ref.trim(),
      });
      setManualLink({ industry_id: "", relation: manualLink.relation, evidence_ref: "" });
      setLinkSaved(true);
      await reload();
    } catch (e) {
      setChainLinkError(e instanceof Error ? e.message : t("failedToRegisterTheLink2"));
    } finally {
      setLinkSaving(false);
    }
  }

  async function retireLink(linkId: string) {
    if (!detail) return;
    const rationale = window.prompt(t("enterTheRecoveryRationale"));
    if (!rationale?.trim()) return;
    setRetiringLinkId(linkId);
    setChainLinkError(null);
    try {
      await api.patch(
        `/api/market-overview/industry/${encodeURIComponent(detail.industry.id)}/chain-links/${encodeURIComponent(linkId)}`,
        {
          status: "retired",
          rationale: rationale.trim(),
        },
      );
      await reload();
    } catch (e) {
      setChainLinkError(e instanceof Error ? e.message : t("recoveryFailed"));
    } finally {
      setRetiringLinkId(null);
    }
  }

  async function assignLegacyRelation(linkId: string) {
    if (!detail) return;
    const relation = legacyRelation[linkId] ?? tc("downstream");
    setLegacyAssigning(linkId);
    setChainLinkError(null);
    try {
      await api.patch(
        `/api/market-overview/industry/${encodeURIComponent(detail.industry.id)}/chain-links/${encodeURIComponent(linkId)}`,
        {
          relation,
        },
      );
      await reload();
    } catch (e) {
      setChainLinkError(e instanceof Error ? e.message : t("failedToSetTheRelation"));
    } finally {
      setLegacyAssigning(null);
    }
  }
  const proj2030Total = matrix.regions.reduce((sum, r) => sum + regionTotal(matrix, r.code, 4), 0);
  const TABS = [
    ["overview", tc("overview")],
    ["structure", t("marketStructure")],
    ["competitive", tc("competitiveStructure")],
    ["size", t("marketSize")],
    ["allocation", t("regionAndSegment")],
    ["growth", t("growth")],
    ["pipeline", t("demandPipeline")],
    ["qualitative", t("qualitativeAnalysis")],
    ["regulation", t("regulatoryEnvironment")],
    ["risk", t("confidenceAndRisk")],
    ["validate", t("verificationAndLimits")],
    ["external", t("externalData")],
  ] as const;
  return {
    TABS,
    tab,
    setTab,
    matrix,
    proj2030Total,
    canCurate,
    onAddLinked,
    onRequestRerun,
    view,
    retiringLinkId,
    retireLink,
    approving,
    approveProposal,
    chainLinkError,
    manualLink,
    setManualLink,
    linkSaving,
    submitManualLink,
    linkSaved,
    legacyRelation,
    setLegacyRelation,
    legacyAssigning,
    assignLegacyRelation,
    detail,
    analysisId,
    versionNo,
    analysisMarketGeography: analysisMarketGeography ?? null,
    setRerunError,
    rerunError,
    stepSummaries,
    reload,
  };
}

export type SizingReportState = ReturnType<typeof useSizingReport>;
