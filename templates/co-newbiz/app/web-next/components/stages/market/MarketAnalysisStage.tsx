"use client";

// S1 시장분석 본문 — ADR-0120 Wave 2 Phase C 추출(/market 페이지와
// /deals/[id]/s1 탭이 동일 컴포넌트를 소비한다).
// 예외(공통 규칙 #6 완화): StageFrame 안내 배너에 가치사슬 관계도 버튼 등
// 컴포넌트 상태에 묶인 UI가 있어 StageFrame을 컴포넌트가 직접 렌더링한다 —
// 호출자는 main 셸만 제공한다.
//
// 선택 모드: 독립 페이지(기본)는 URL ?industry= 로 선택을 운반하고, embedded
// 모드(deals 탭)는 내부 상태로 선택한다 — router를 건드리지 않는다.
// 신규 산업 분석의 단일 진입점은 목록 헤더의 "＋ 신규 산업 분석" 버튼
// (IndustryListSection)이다 — 화면 상단에 독립 primary 버튼을 두지 않는다
// (design 2026-11-06-s1-primary-action-placement; Wave U: one filled primary
// button per screen).
// industryId prop으로 특정 산업을 고정 딥링크할 수 있다.
// Split from components/stages/MarketAnalysisStage.tsx (Wave U-3 decomposition); behavior unchanged.
import { useEffect, useRef, useState } from "react";
import { StageFrame, StageRail } from "../../StageFrame.tsx";
import { PrimaryAction } from "../../ui.tsx";
import { Breadcrumb } from "../../Breadcrumb.tsx";
import { DealBreadcrumb } from "../../DealBreadcrumb.tsx";
import { ListBackButton } from "../../ListBackButton.tsx";
import { useMarketData } from "./useMarketData.ts";
import { useMarketLinking } from "./useMarketLinking.ts";
import { useDealIndustryLink } from "./useDealIndustryLink.ts";
import { useMarketList } from "./useMarketList.ts";
import { IndustryListSection } from "./IndustryListSection.tsx";
import { LinkCandidatesModal } from "./LinkCandidatesModal.tsx";
import { LegacyReferenceAlertDialog } from "./LegacyReferenceAlertDialog.tsx";
import { LinkToDealModal, type LinkToDealModalState } from "./LinkToDealModal.tsx";
import { MarketReport } from "./MarketReport.tsx";
import { IndustryChainGraph } from "./IndustryChainGraph.tsx";
import { useTranslations } from "next-intl";

/**
 * `dealId` — the deal carrier when rendered as the /deals/{id}/s1 tab (drives the
 * breadcrumb and the "next: S2" link). `startNew` — land with the new-industry
 * form open and focused (board "새 검토 시작", /market?new=1).
 */
export function MarketAnalysisStage(props0: {
  industryId?: string;
  embedded?: boolean;
  dealId?: string;
  startNew?: boolean;
}) {
  const t = useTranslations("stages.s1.marketAnalysisStage");
  const tc = useTranslations("common");
  const { dealId, startNew } = props0;
  const h0 = useMarketData(props0);
  const h1 = useMarketLinking({ ...h0 });
  const h3 = useDealIndustryLink(dealId);
  const h2 = useMarketList({ ...h0, ...h1, ...h3 });
  const ctx = { ...h0, ...h1, ...h3, ...h2 };
  const {
    confirmDialog,
    linkNotice,
    chainGraph,
    setChainGraphOpen,
    error,
    chainGraphOpen,
    detail,
    selectedIndustry,
    overview,
    openLinkModal,
    canCurate,
    showNewForm,
    backToList,
    linkModal,
    legacyRefAction,
    retireLegacyReferenceAndRerun,
    cancelLegacyReferenceRetire,
  } = ctx;
  const { linkedIds, projectId: linkProjectId, loading: linkLoading, reload: reloadLink } = ctx;
  // "이 안건에 연결" CTA modal state (detail view, unlinked industries only).
  const [linkToDeal, setLinkToDeal] = useState<LinkToDealModalState>({ open: false, industry: null });
  const openLinkToDeal = (s: LinkToDealModalState) => setLinkToDeal(s);

  // ADR-0197 — the board intake modal lands here with &intake=<id> on the
  // market exemption path; the carrier must survive the S1→S2 hop, so the
  // non-deal "다음: S2" hand-off appends it for the S2 funnel to attach to
  // its register POST. Parsed once on mount (client-only, same pattern as
  // OpportunityFunnelStage's deep-link parse).
  const [intakeId, setIntakeId] = useState<string | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("intake");
    if (id) setIntakeId(id);
  }, []);

  // Known entry (R2-A item 7): scroll the open new-analysis form into view and
  // focus its first field, once, as soon as it is rendered.
  const focusedRef = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: one-shot focus pass — extra overview-identity re-runs are harmless (focusedRef + early returns guard them); dropping the dep changes when the scroll/focus pass may fire.
  useEffect(() => {
    if (!startNew || focusedRef.current || !canCurate || !showNewForm || detail) return;
    const el = document.getElementById("market-new-name");
    if (!el) return;
    focusedRef.current = true;
    el.scrollIntoView({ block: "center" });
    el.focus();
  }, [startNew, canCurate, showNewForm, detail, overview]);

  // ── Detail view ──
  // Deal-context breadcrumb decision (2026-10-16 결정자 승인): an industry
  // LINKED to this deal keeps the deal path (검토/안건 보드 › 안건 › S1 › 산업)
  // and the "다음: S2" link. An UNLINKED industry renders a NEUTRAL
  // "시장 분석 › <산업명>" path — no deal tail, no S2 hand-off — plus the
  // "이 안건에 연결" CTA (analyst+, mandatory-rationale binding). While the
  // linkage fetch is in flight we keep today's deal breadcrumb (no flicker).
  if (detail && selectedIndustry) {
    const row = overview?.industries.find((i) => i.id === selectedIndustry);
    const analysisId = row?.analysis?.id ?? null;
    const analysisDate = row?.analysis ? (row.analysis.completed_at ?? row.analysis.created_at).slice(0, 10) : null;
    // Re-fetch the detail when the overview state of this analysis changes (e.g. rerun
    // started from the notice clears error_message / flips status to in_progress).
    const analysisRefreshKey = row?.analysis
      ? [
          row.analysis.status,
          row.analysis.current_step,
          row.analysis.rerun_in_progress ?? 0,
          row.analysis.latest_version ?? "",
          row.analysis.evidence_review_state ?? "",
        ].join("|")
      : "";
    const isLinkedInDeal = dealId ? (linkLoading ? true : (linkedIds?.has(detail.industry.id) ?? true)) : true;
    const inDealContext = !!dealId && isLinkedInDeal;
    // biome-ignore lint/style/noNonNullAssertion: inDealContext guards this branch — dealId is a string here
    const dealPath = `/deals/${encodeURIComponent(dealId!)}/s2`;
    const nextHref = inDealContext
      ? dealPath
      : intakeId
        ? `/opportunities?intake=${encodeURIComponent(intakeId)}`
        : "/opportunities";
    return (
      <>
        {inDealContext ? (
          // biome-ignore lint/style/noNonNullAssertion: same inDealContext guard
          <DealBreadcrumb dealId={dealId!} stageId="S1" tail={[{ label: detail.industry.name_ko }]} />
        ) : (
          <Breadcrumb
            items={
              dealId
                ? [{ label: t("marketAnalysis"), href: "/market" }, { label: detail.industry.name_ko }]
                : [
                    { label: t("reviewDealBoard"), href: "/deals" },
                    { label: t("s1MarketAnalysis"), href: "/market" },
                    { label: detail.industry.name_ko },
                  ]
            }
          />
        )}
        <StageRail current={["S1"]} />
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <ListBackButton onClick={backToList} label={t("toTheIndustryList")} />
          <div className="flex flex-wrap items-center gap-2">
            {(inDealContext || (!dealId && intakeId)) && (
              <PrimaryAction readOnly inline href={nextHref} label={t("nextS2OpportunityDiscovery")} />
            )}
            {!inDealContext && dealId && canCurate && (
              <button
                type="button"
                className="btn-ghost"
                onClick={() =>
                  openLinkToDeal({ open: true, industry: { id: detail.industry.id, name_ko: detail.industry.name_ko } })
                }
                title={t("linksThisIndustryAnalysisAs")}
              >
                {tc("linkToThisDeal")}
              </button>
            )}
          </div>
        </div>
        <MarketReport
          detail={detail}
          analysisId={analysisId}
          analysisDate={analysisDate}
          analysisRefreshKey={analysisRefreshKey}
          onAddLinked={analysisId ? () => void openLinkModal(detail.industry.name_ko, analysisId) : undefined}
          onRequestRerun={(rid, opts) =>
            void openLinkModal(detail.industry.name_ko, rid, {
              propagationItemId: opts?.propagationItemId,
              extraQueries: opts?.extraQueries,
            })
          }
        />
        {linkNotice && (
          <p role="status" className="text-[color:var(--green-fg)] text-[length:var(--fs-body)] mb-2">
            {linkNotice}
          </p>
        )}
        {error && !linkModal.open && (
          <p role="alert" className="text-[color:var(--red-fg)]">
            {error}
          </p>
        )}
        {/* The linked-industry modal must also mount in the detail view: the report
            CTAs (incomplete matrix, uniform fallback, growth tab, propagation panel)
            open it through openLinkModal / onRequestRerun (D-17). */}
        <LinkCandidatesModal ctx={ctx} />
        <LegacyReferenceAlertDialog
          open={legacyRefAction.open}
          referenceLabel={legacyRefAction.referenceLabel}
          missingFields={legacyRefAction.missingFields}
          busy={legacyRefAction.busy}
          error={legacyRefAction.error}
          onConfirm={() => void retireLegacyReferenceAndRerun()}
          onCancel={cancelLegacyReferenceRetire}
        />
        <LinkToDealModal
          state={linkToDeal}
          projectId={linkProjectId}
          onClose={() => setLinkToDeal({ open: false, industry: null })}
          onLinked={() => {
            reloadLink();
          }}
        />
      </>
    );
  }
  return (
    <>
      {confirmDialog}
      {linkNotice && (
        <p role="status" className="text-[color:var(--green-fg)] text-[length:var(--fs-body)] mb-2">
          {linkNotice}
        </p>
      )}
      {dealId && <DealBreadcrumb dealId={dealId} stageId="S1" />}
      <StageFrame stageId="S1">
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span>{t("selectingAnIndustryShowsThe")}</span>
          {/* 산업 간 가치사슬 관계도 — 인라인 배치는 목록 화면 공간을 너무 많이
              차지해 버튼 + 모달로 뺐다. 큐레이션된 수요 산업 연계가 하나도
              없으면(신규 워크스페이스) 버튼 자체를 숨긴다. */}
          {chainGraph && chainGraph.nodes.length > 0 && (
            <button
              type="button"
              className="btn-ghost btn-sm whitespace-nowrap"
              onClick={() => setChainGraphOpen(true)}
            >
              <span aria-hidden="true">🔗</span> {t("viewTheValueChainMap")}
              {chainGraph.nodes.length}
              {t("industries")}
            </button>
          )}
        </span>
      </StageFrame>

      {error && !linkModal.open && (
        <p role="alert" className="text-[color:var(--red-fg)]">
          {error}
        </p>
      )}

      {/* ── 분석 대상 산업 (테이블) ── */}
      <IndustryListSection ctx={ctx} />

      {/* ── 가치사슬 연계 후보 모달 (분석·재분석 범위 선택, ADR-0126 확장) ── */}
      <LinkCandidatesModal ctx={ctx} />
      <LegacyReferenceAlertDialog
        open={legacyRefAction.open}
        referenceLabel={legacyRefAction.referenceLabel}
        missingFields={legacyRefAction.missingFields}
        busy={legacyRefAction.busy}
        error={legacyRefAction.error}
        onConfirm={() => void retireLegacyReferenceAndRerun()}
        onCancel={cancelLegacyReferenceRetire}
      />

      {/* ── 산업 간 가치사슬 관계도 모달 ── */}
      {chainGraphOpen && chainGraph && (
        // biome-ignore lint/a11y/noStaticElementInteractions: modal-backdrop pattern shared with crud.tsx
        // biome-ignore lint/a11y/useKeyWithClickEvents: click only closes; the panel is informational
        <div className="modal-backdrop" onClick={() => setChainGraphOpen(false)}>
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: click only stops propagation to the backdrop */}
          <div
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-label={tc("industryValueChainMap")}
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: "min(90vw, var(--content-modal))" }}
          >
            <h2 className=" mb-1">{tc("industryValueChainMap")}</h2>
            <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
              {t("showsOnlyDownstreamDownstreamUpstream")}
            </p>
            <IndustryChainGraph nodes={chainGraph.nodes} edges={chainGraph.edges} />
            <div className="flex justify-end mt-3">
              <button type="button" className="btn-ghost btn-sm" onClick={() => setChainGraphOpen(false)}>
                {tc("close")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
