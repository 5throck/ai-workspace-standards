"use client";

// Split from components/stages/MarketAnalysisStage.tsx (Wave U-3 decomposition); behavior unchanged.
import { useState, useEffect } from "react";
import { api } from "../../../lib/api.ts";
import { useAuth } from "../../../lib/auth-client.tsx";
import { canWriteBusiness } from "../../../lib/project-write-access.ts";
import { isCompleteSizingMatrix, type SizingMatrix } from "../../../lib/market-sizing.ts";
import { LocaleFallbackBadge } from "../../LocaleFallbackBadge.tsx";
import { LocalizationRequestControl, type LocalizationRequestLike } from "../../LocalizationRequestControl.tsx";
import { LegacyProseNotice } from "./LegacyProseNotice.tsx";
import { detectLegacyProse } from "../../../lib/localization/legacy-prose.ts";
import { parseStoredProseRef, proseT } from "../../../lib/localization/prose.ts";
import { renderProseMarkers } from "../../../lib/localization/prose-ui.ts";
import { renderMarkers } from "../../../lib/markers.ts";
import { StepSensitivityChart } from "./SizingCharts.tsx";
import { SizingReport } from "./SizingReport.tsx";
import { UniformFallbackNotice } from "./UniformFallbackNotice.tsx";
import { PropagationPanel } from "./PropagationPanel.tsx";
import { PropagationBatchPanel } from "./PropagationBatchPanel.tsx";
import { CorrectionHistory } from "./CorrectionHistory.tsx";
import { GeographyBadge } from "./PinningViews.tsx";
import { DataSourceRequiredNotice } from "./DataSourceRequiredNotice.tsx";
import { sourceEligibilityBlockingCode } from "../../../lib/s1-grounding.ts";
import type { IndustryDetail, AnalysisDetail, VersionInfo } from "./types.ts";
import { useTranslations } from "next-intl";

/* ── 산업 리포트: 버전 페이로드의 매트릭스를 렌더링한다 (ADR-0112 — 모든 분석 동일 경로) ── */

import { PublisherSeriesReview } from "./PublisherSeriesReview.tsx";

export function MarketReport({
  detail,
  analysisId,
  analysisDate,
  analysisRefreshKey,
  onAddLinked,
  onRequestRerun,
}: {
  detail: IndustryDetail;
  analysisId: string | null;
  analysisDate: string | null;
  /** Overview-derived revision token: re-fetches the analysis after a rerun starts/finishes. */
  analysisRefreshKey?: string;
  onAddLinked?: () => void;
  onRequestRerun?: (analysisId: string, opts?: { propagationItemId?: string; extraQueries?: string[] }) => void;
}) {
  const t = useTranslations("stages.s1.marketReport");
  const tc = useTranslations("common");
  const tp = useTranslations();
  const { me } = useAuth();
  const canCurate = canWriteBusiness(me?.role);
  const [analysis, setAnalysis] = useState<AnalysisDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: analysisRefreshKey intentionally refetches the same analysisId when the overview state changes (rerun start/finish)
  useEffect(() => {
    let cancelled = false;
    setError(null);
    if (analysisId)
      api
        .get<AnalysisDetail>(`/api/market-overview/analyses/${encodeURIComponent(analysisId)}`)
        .then((r) => {
          if (!cancelled) setAnalysis(r.data);
        })
        .catch((e) => {
          if (!cancelled) setError(e instanceof Error ? e.message : t("failedToLoadTheAnalysis"));
        });
    return () => {
      cancelled = true;
    };
  }, [analysisId, t, analysisRefreshKey]);

  const currentAnalysis = analysis?.id === analysisId ? analysis : null;
  // D-10 data_state contract with backward-compatible fallback for older servers:
  // required when status or error_message carries a source-eligibility blocking
  // code (data_source_required / primary|global|domestic_source_unavailable).
  const dataState = currentAnalysis?.data_state ?? null;
  const dataRequiredFallback = currentAnalysis
    ? sourceEligibilityBlockingCode(currentAnalysis.status, currentAnalysis.error_message) !== null
    : false;
  const dataRequired = dataState?.required ?? dataRequiredFallback;
  const hasGroundedVersions = dataState?.has_grounded_versions ?? (currentAnalysis?.versions.length ?? 0) > 0;
  const latestGroundedVersionNo =
    dataState?.latest_grounded_version_no ?? currentAnalysis?.versions[0]?.version_no ?? null;
  const dataSourceEmpty = Boolean(currentAnalysis) && dataRequired && !hasGroundedVersions;
  const dataSourceRetained = Boolean(currentAnalysis) && dataRequired && hasGroundedVersions;
  const rawMatrix: unknown = currentAnalysis?.versions[0]?.payload?.matrix ?? null;
  // 균등 폴백 배너 (Amendment 2026-12-14 §11) — 서버가 읽기 시점에 계산한 서명을
  // 그대로 그린다. 매트릭스가 불완전해 렌더되지 않는 경우에도 이 사실은 말해야 하므로
  // 매트릭스 분기 위에 둔다(불완전 매트릭스 안내와 같은 자리).
  const uniformFallback = currentAnalysis?.versions[0]?.uniformFallback ?? null;
  const matrix: SizingMatrix | null = isCompleteSizingMatrix(rawMatrix) ? rawMatrix : null;
  const matrixIncomplete = rawMatrix !== null && rawMatrix !== undefined && matrix === null;
  const stepSummaries = currentAnalysis?.versions[0]?.payload?.stepSummaries ?? null;
  const latestVersion = currentAnalysis?.versions[0] ?? null;
  const latestConfidenceGrade = latestVersion?.data_confidence_grade ?? null;
  const latestConfidenceBasis = latestVersion?.confidence_basis ?? null;
  const localization = latestVersion?.payload?._localization ?? null;
  const localizationRequest = (localization as { request?: LocalizationRequestLike | null } | null)?.request ?? null;
  const localizationFallbacks = localization?.fallbacks ?? [];
  const legacyProse =
    latestVersion?.legacyProse ??
    detectLegacyProse("market_sizing_version", latestVersion?.payload, {
      extraTexts: [latestVersion?.changelog, latestVersion?.confidence_basis],
    });
  const versionHistory = currentAnalysis?.versions?.length ? currentAnalysis.versions : detail.versions;
  const localizationMachineTranslated =
    localization?.provenance !== undefined &&
    Object.values(localization.provenance).some((value) => value === "machine_translated");
  const localizationServedLocale =
    localization && localizationFallbacks.length > 0
      ? (localization.served[localizationFallbacks[0] ?? ""] ?? null)
      : null;
  // provenance는 데이터가 스스로 말한다: 수동 연구 시드(frozen-research)인지 파이프라인 산출인지.
  const manualResearch = matrix?.provenance === "frozen-research";
  const hasStepSummaries = Boolean(stepSummaries?.length);
  const llmUsed = hasStepSummaries && (stepSummaries?.every((s) => s.source === "llm") ?? false);

  return (
    <div data-testid="s1-result-container" style={{ display: "contents" }}>
      <div className="sizing-report-header">
        <h1>
          <span data-i18n-exempt="user-data">{detail.industry.name_ko}</span> {t("marketAnalysisReport")}
          {detail.industry.ksic_code && <code className="dd-item-id ml-2">{detail.industry.ksic_code}</code>}
        </h1>
        <p className="text-[color:var(--muted-fg)] text-[length:var(--fs-caption)]">
          {t("methodologyV11")}
          {manualResearch ? t("manualAnalysisFromResearchDocuments") : t("producedByThePipeline")}
          {analysisDate && (
            <>
              {" "}
              {t("analysisDate")} <strong>{analysisDate}</strong>
            </>
          )}
        </p>
      </div>
      <VersionBar versions={versionHistory} />
      {/* 변경 이력 (design §5.4·§5.7 조각 2) — 읽기 전용. 페이로드의 `corrections`를
          그대로 그린다(새 저장소 없음). 보정이 없는 분석에서는 아무것도 그리지 않는다. */}
      <CorrectionHistory versions={currentAnalysis?.versions ?? []} />
      {currentAnalysis && analysisId && (
        <PublisherSeriesReview
          key={analysisId}
          analysisId={analysisId}
          industryId={detail.industry.id}
          canReview={canCurate}
          reviewedRunId={matrix?.publisherEvidenceReview?.run_id}
          evidenceReview={currentAnalysis.evidence_review ?? null}
          evidenceAcquisition={currentAnalysis.evidence_acquisition ?? latestVersion?.evidenceAcquisition ?? null}
          evidenceTier={currentAnalysis.evidence_acquisition?.tier ?? latestVersion?.evidenceAcquisition?.tier}
          onRequestRerun={onRequestRerun && analysisId ? () => onRequestRerun(analysisId) : undefined}
          onPublished={() => {
            if (typeof window !== "undefined") window.location.reload();
          }}
        />
      )}
      {/* 가치사슬 전파 (design §6.3 ②) — 원점 산업의 변경·앞뒤 값·관계·깊이와 두
          사람 행동(반영/사유 있는 무시). 매트릭스가 없어도 알림은 보여야 하므로
          매트릭스 분기 위에 둔다. */}
      <PropagationPanel
        analysisId={analysisId}
        items={currentAnalysis?.propagation ?? null}
        canAct={canCurate}
        onRequestRerun={onRequestRerun}
      />
      {/* 일괄 반영 (design §6.6) — 여러 산업의 재분석을 한 번에 제출하고 산업별 진행을
          본다. 작업 상태는 작업 큐가 소유하고, 이 패널은 읽기만 한다. */}
      <PropagationBatchPanel
        items={currentAnalysis?.propagation ?? null}
        batch={currentAnalysis?.propagation_batch ?? null}
        canAct={canCurate}
      />
      {error && (
        <p role="alert" className="text-[color:var(--red-fg)]">
          {error}
        </p>
      )}
      {!analysis && <p className="market-section">{t("loadingAnalysisResults")}</p>}
      {currentAnalysis && analysisId && dataSourceEmpty && (
        <DataSourceRequiredNotice
          analysisId={analysisId}
          industryId={detail.industry.id}
          status={currentAnalysis.status}
          hasGroundedVersions={false}
          latestGroundedVersionNo={null}
          geography={currentAnalysis.market_geography ?? null}
          mode="empty"
          onRerun={
            onRequestRerun
              ? (opts) =>
                  onRequestRerun(analysisId, opts?.extraQueries ? { extraQueries: opts.extraQueries } : undefined)
              : undefined
          }
          canCurate={canCurate}
          searchDiagnostics={currentAnalysis.search_diagnostics ?? null}
        />
      )}
      {currentAnalysis && analysisId && dataSourceRetained && (
        <DataSourceRequiredNotice
          analysisId={analysisId}
          industryId={detail.industry.id}
          status={currentAnalysis.status}
          hasGroundedVersions={true}
          latestGroundedVersionNo={latestGroundedVersionNo}
          geography={currentAnalysis.market_geography ?? null}
          mode="retained"
          onRerun={
            onRequestRerun
              ? (opts) =>
                  onRequestRerun(analysisId, opts?.extraQueries ? { extraQueries: opts.extraQueries } : undefined)
              : undefined
          }
          canCurate={canCurate}
          searchDiagnostics={currentAnalysis.search_diagnostics ?? null}
        />
      )}
      {analysis && !dataSourceEmpty && !matrix && !matrixIncomplete && (
        <section aria-label={t("noAnalysis")} className="market-section sizing-step">
          <p className="text-[color:var(--muted-fg)] italic">{t("noFormalAnalysisRecordVersion")}</p>
          <StepSensitivityChart stepNumber={1} sensitivities={detail.driver_sensitivities} />
        </section>
      )}
      {analysis && !dataSourceEmpty && matrixIncomplete && (
        <IncompleteMatrixNotice analysisId={analysisId} onRequestRerun={onRequestRerun} />
      )}
      {!dataSourceEmpty && uniformFallback && (
        <UniformFallbackNotice
          finding={uniformFallback}
          analysisId={analysisId}
          canRerun={canCurate}
          onRequestRerun={onRequestRerun}
        />
      )}
      {!dataSourceEmpty && matrix && (
        <>
          <GeographyBadge
            matrix={matrix}
            scopeNotice={matrix.marketGeography == null ? "legacy_default_global" : null}
          />
          {/* ADR-0131 — LLM이 미구성이거나 실패해 일부/전체 단계가 결정론 합성
              폴백으로 채워진 버전은 시장 규모·CAGR 등 핵심 수치가 자리표시자
              (0, 1 등)일 수 있다. 기존의 일반 "추정치" 안내와 별개로, 이 버전이
              실제로 그런 상태인지 명시적으로 경고한다(2026-09-13 휴머노이드
              로봇 리포트 사고 — 경고 없이 $1B/-10000%가 실제 값처럼 보였음). */}
          {stepSummaries && hasStepSummaries && !llmUsed && (
            <p
              className="market-section text-[length:var(--fs-caption)] text-[color:var(--red-fg)] font-semibold"
              role="alert"
              style={{
                border: "1px solid var(--red-border, currentColor)",
                borderRadius: "0.5rem",
                padding: "0.6rem 0.8rem",
              }}
            >
              {t("thisVersion")} {stepSummaries.every((s) => s.source !== "llm") ? tc("all") : t("partial")}{" "}
              {t("stepsWereFilledWithDeterministic")}
            </p>
          )}
          {matrix.provenance === "llm-estimate" && (
            <p
              className="market-section sizing-note-list text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]"
              role="note"
            >
              {t(matrix.sourcedRegionalModel ? "sourcedRegionalModelEstimate" : "thisMatrixIsAnEstimate")}
              {llmUsed && <> {t("usesTheFullAiSummary")}</>}
            </p>
          )}
          {/* Wave C-3 (D-2): the grade shown here IS the stored one (market_sizing_version.data_confidence_grade),
              the same value the S1 predicate and the RAG data_confidence cap read. */}
          {latestConfidenceGrade && (
            <p
              className="market-section text-[length:var(--fs-caption)]"
              role="note"
              data-testid="data-confidence-grade"
            >
              <strong>
                {t("dataConfidenceGrade")} {latestConfidenceGrade}
              </strong>{" "}
              {t("savedGradeTheRagCap")}
              {latestConfidenceBasis && <> · {renderMarkers(latestConfidenceBasis, tp)}</>}
            </p>
          )}
          {localization && (
            <div className="market-section flex flex-wrap items-center gap-2" data-testid="s1-localization-status">
              <LocaleFallbackBadge
                isFallback={localizationFallbacks.length > 0}
                requestedLocale={localization.requested}
                servedLocale={localizationServedLocale}
                status={localization.stale.length > 0 ? "stale" : "fresh"}
                provenance={localizationMachineTranslated ? "machine_translated" : "generated"}
              />
              <LocalizationRequestControl request={localizationRequest} />
            </div>
          )}
          <LegacyProseNotice
            analysisId={analysisId}
            legacyProse={legacyProse}
            onRequestRerun={onRequestRerun}
            canRerun={canCurate}
          />
          <SizingReport
            key={`${analysisId}-${currentAnalysis?.versions[0]?.version_no}`}
            versionNo={currentAnalysis?.versions[0]?.version_no ?? null}
            detail={detail}
            matrix={matrix}
            stepSummaries={stepSummaries}
            analysisId={analysisId}
            analysisMarketGeography={currentAnalysis?.market_geography ?? null}
            onAddLinked={onAddLinked}
            onRequestRerun={onRequestRerun}
          />
        </>
      )}
    </div>
  );
}

/* 불완전한 매트릭스 — 크래시 대신 경고 + 재분석. 모든 재분석은 공유 모달(지리 단계 포함)을 경유한다. */
function IncompleteMatrixNotice({
  analysisId,
  onRequestRerun,
}: {
  analysisId: string | null;
  onRequestRerun?: (analysisId: string, opts?: { propagationItemId?: string; extraQueries?: string[] }) => void;
}) {
  const t = useTranslations("stages.s1.marketReport");
  const tc = useTranslations("common");
  const { me } = useAuth();
  const canCurate = canWriteBusiness(me?.role);
  return (
    <section aria-label={t("matrixIncomplete")} className="market-section sizing-step" data-testid="incomplete-matrix">
      <p role="alert" className="font-semibold text-[color:var(--amber-fg)]">
        {t("theMatrixIsIncompleteNeeded")}
      </p>
      {canCurate && onRequestRerun ? (
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            if (analysisId) onRequestRerun(analysisId);
          }}
        >
          {tc("reanalyze")}
        </button>
      ) : null}
    </section>
  );
}

/* ── 버전 관리 바 ── */
export function VersionBar({ versions }: { versions: VersionInfo[] }) {
  const t = useTranslations("stages.s1.marketReport");
  const tc = useTranslations("common");
  const tp = useTranslations();
  if (!versions || versions.length === 0) return null;
  return (
    <details className="market-section">
      <summary className="cursor-pointer text-[length:var(--fs-caption)]">
        {t("versionHistory")}
        {versions.length}
        {t("versionsLatestV")}
        {versions[0].version_no}
      </summary>
      {/* biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable */}
      <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
        <table className="data-table mt-2" aria-label={t("analysisVersionHistory")}>
          <caption className="sr-only">{t("analysisVersionHistory2")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("version")}</th>
              <th scope="col">{t("whatChanged")}</th>
              <th scope="col">{t("draft")}</th>
              <th scope="col">{tc("timestamp")}</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.version_no}>
                <td className="font-semibold tabular-nums">v{v.version_no}</td>
                <td className="text-[length:var(--fs-caption)]">
                  {renderProseMarkers(parseStoredProseRef(v.changelog) ?? v.changelog ?? "—", proseT(tp), tp)}
                </td>
                <td className="text-[length:var(--fs-caption)]">{v.created_by}</td>
                <td className="text-[length:var(--fs-caption)] tabular-nums">{v.created_at.slice(0, 10)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/* ═══════════════ 8단계 리포트 ═══════════════ */

export function StepSection({
  n,
  id,
  title,
  children,
}: {
  n: number;
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("stages.s1.marketReport");
  return (
    <section id={id} aria-label={t("stepP1P2", { step: n, title: title })} className="market-section sizing-step">
      <h3 className="sizing-step-title text-[length:var(--fs-body)]">
        <span className="sizing-step-badge">{n}</span> {title}
      </h3>
      {children}
    </section>
  );
}
