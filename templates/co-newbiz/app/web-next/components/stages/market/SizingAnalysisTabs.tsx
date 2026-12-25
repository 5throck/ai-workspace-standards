"use client";

// Split from components/stages/MarketAnalysisStage.tsx (Wave U-3 decomposition); behavior unchanged.
import { VALIDATION_STATUS_META, type MarketGeography, REGISTRY } from "../../../lib/market-sizing.ts";
import { normalizeSectionGeography, resolveSectionMarketGeography } from "../../../lib/s1-section-geography-display.ts";
import { PipelineGeographyTables, RegulationGeographyTables } from "./GeographyTables.tsx";
import { StepSection } from "./MarketReport.tsx";
import { RegistryStatus } from "./RegistryStatus.tsx";
import type { SizingReportState } from "./useSizingReport.ts";
import { SectionScopeBadge } from "./PinningViews.tsx";
import { useTranslations } from "next-intl";
import { proseT } from "../../../lib/localization/prose.ts";
import {
  renderProseListMarkers,
  renderProseMarkers,
  renderSummaryMarkers,
} from "../../../lib/localization/prose-ui.ts";

const VALIDATION_STATUS_LABEL_KEYS: Record<string, string> = {
  confirmed: "validationStatus.confirmed",
  directional: "validationStatus.directional",
  impossible: "validationStatus.impossible",
};

const STEP_TITLE_KEYS = [
  "stepTitles.step1",
  "stepTitles.step2",
  "stepTitles.step3",
  "stepTitles.step4",
  "stepTitles.step5",
  "stepTitles.step6",
  "stepTitles.step7",
  "stepTitles.step8",
] as const;

function sectionMarketGeography(ctx: SizingReportState): MarketGeography | null {
  const extra = ctx as SizingReportState & { marketGeography?: MarketGeography | null };
  return resolveSectionMarketGeography(
    ctx.matrix.marketGeography,
    extra.analysisMarketGeography ?? extra.marketGeography ?? null,
  );
}

export function SizingPipelineTab({ ctx }: { ctx: SizingReportState }) {
  const t = useTranslations("stages.s1.sizingAnalysisTabs");
  const { tab, matrix } = ctx;
  const marketGeography = sectionMarketGeography(ctx);
  const rows = matrix.demandPipeline ? [...matrix.demandPipeline].sort((a, b) => a.tier - b.tier) : [];
  const displayRows = normalizeSectionGeography(rows, {
    section: "demandPipeline",
    marketGeography,
  }).entries;
  return (
    <>
      {tab === "pipeline" && (
        <section aria-label={t("demandPipeline")} className="market-section sizing-step sizing-step-deep">
          <h3 className="sizing-step-title text-[length:var(--fs-body)]">
            <span className="sizing-step-badge sizing-step-badge-deep">4-B</span> {t("demandPipelineConfidenceTierPer")}{" "}
            <SectionScopeBadge
              scope={matrix.demandPipeline?.[0]?.scope ?? matrix.sectionScopes?.demandPipeline}
              section="demandPipeline"
              warnings={matrix.consistency?.warnings}
            />
          </h3>
          <p className="mb-3 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">
            {t("classifiesIndividualProjectsWithPlanned")} <strong>Tier 1</strong>
            {t("fromGroundbreakingOrContractConfirmation")}
            <strong> Tier 4</strong>
            {t("mouInitialReviewTheLower")}
          </p>
          {rows.length > 0 && displayRows.length > 0 ? (
            // 4-B는 국내 → 해외(권역별) → 미분류로 읽힌다 (design 2026-12-14-s1-geographic-splits).
            // 전역 분석에서는 한국 전용 행을 숨기고, 지리 표식 없는 레거시 행에 표시용 권역 태그를 붙인다.
            <PipelineGeographyTables entries={rows} marketGeography={marketGeography} />
          ) : (
            <p className="text-[color:var(--muted-fg)] italic text-[length:var(--fs-body)]">
              {t("noDemandPipelineDataEvidence")}
            </p>
          )}
        </section>
      )}
    </>
  );
}

export function SizingRegulationTab({ ctx }: { ctx: SizingReportState }) {
  const t = useTranslations("stages.s1.sizingAnalysisTabs");
  const { tab, matrix } = ctx;
  const marketGeography = sectionMarketGeography(ctx);
  const regulatoryRows = matrix.regulatoryComparison ?? [];
  const displayRows = normalizeSectionGeography(regulatoryRows, {
    section: "regulatoryComparison",
    marketGeography,
  }).entries;
  return (
    <>
      {tab === "regulation" && (
        <section aria-label={t("regulatoryEnvironment")} className="market-section sizing-step sizing-step-deep">
          <h3 className="sizing-step-title text-[length:var(--fs-body)]">
            <span className="sizing-step-badge sizing-step-badge-deep">5-B</span>{" "}
            {t("regulatoryEnvironmentComparisonJurisdictionItem")}{" "}
            <SectionScopeBadge
              scope={matrix.regulatoryComparison?.[0]?.scope ?? matrix.sectionScopes?.regulatoryComparison}
              section="regulatoryComparison"
              warnings={matrix.consistency?.warnings}
            />
          </h3>
          <p className="mb-3 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">
            {t("comparesRegulatoryAndPermitStatus")} <strong>{t("directPrimarySourceCheck")}</strong>{" "}
            {t("isShownUnverifiedIndirectEstimate")}
          </p>
          {regulatoryRows.length > 0 && displayRows.length > 0 ? (
            // 5-B도 같은 축으로 읽힌다 — 국내 → 해외(권역별) → 미분류 (design 2026-12-14-s1-geographic-splits).
            // 전역 분석에서는 한국 전용 행을 숨기고, 레거시 관할권 라벨에 표시용 권역 태그를 붙인다.
            <RegulationGeographyTables entries={matrix.regulatoryComparison ?? []} marketGeography={marketGeography} />
          ) : (
            <p className="text-[color:var(--muted-fg)] italic text-[length:var(--fs-body)]">
              {t("noRegulationComparisonDataRegulatory")}
            </p>
          )}
        </section>
      )}
    </>
  );
}

export function SizingRiskTab({ ctx }: { ctx: SizingReportState }) {
  const t = useTranslations("stages.s1.sizingAnalysisTabs");
  const tc = useTranslations("common");
  const tp = useTranslations();
  const { tab, matrix } = ctx;
  return (
    <>
      {tab === "risk" && (
        <section aria-label={t("confidenceAndRisk")} className="market-section sizing-step sizing-step-deep">
          <h3 className="sizing-step-title text-[length:var(--fs-body)]">
            <span className="sizing-step-badge sizing-step-badge-deep">7-A</span> {t("confidenceAndRiskRagCap")}
          </h3>
          <p className="mb-3 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">
            {t("dataConfidenceCapsTheOverall")}
          </p>
          {matrix.ragCapRecommendation && (
            <div className="sizing-grade-card mt-3">
              <h4 className="text-[length:var(--fs-body)] mb-2">{t("ragCapRecommendation")}</h4>
              <span
                className={`status-chip ${matrix.ragCapRecommendation.grade === "green" ? "status-green" : matrix.ragCapRecommendation.grade === "amber" ? "status-amber" : "status-red"}`}
              >
                {t("upperBound")} {matrix.ragCapRecommendation.grade.toUpperCase()}
              </span>
              <p className="mt-2 mb-0 text-[length:var(--fs-body)]">
                {renderProseMarkers(matrix.ragCapRecommendation.rationale, proseT(tp), tp)}
              </p>
            </div>
          )}
          {matrix.killCriteriaProposals && matrix.killCriteriaProposals.length > 0 && (
            <div className="mt-3">
              <h4 className="text-[length:var(--fs-body)] text-[color:var(--muted-fg)] mb-2">
                {t("killCriteriaProposal")}
                {matrix.killCriteriaProposals.length}
                {t("itemSAnalystReviewNeeded")}
              </h4>
              <div className="grid gap-2">
                {matrix.killCriteriaProposals.map((k, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the same text can repeat (project / jurisdiction / claim), so a non-index key would collide; the list is render-only and never reordered in place
                  <div key={i} className="sizing-grade-card">
                    <div className="flex items-center gap-2">
                      <span
                        className={`status-chip ${k.severity === "high" ? "status-red" : k.severity === "medium" ? "status-amber" : "status-not-started"}`}
                      >
                        {k.severity === "high" ? t("critical") : k.severity === "medium" ? t("normal") : tc("low")}
                      </span>
                      <strong className="text-[length:var(--fs-body)]">
                        {renderProseMarkers(k.name, proseT(tp), tp)}
                      </strong>
                    </div>
                    <p className="mt-1 mb-0 text-[length:var(--fs-caption)]">
                      <strong>{t("basis")}</strong> {renderProseMarkers(k.thresholdText, proseT(tp), tp)}
                    </p>
                    <p className="mt-1 mb-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {renderProseMarkers(k.rationale, proseT(tp), tp)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
          {matrix.verificationLedger && matrix.verificationLedger.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-[length:var(--fs-body)] text-[color:var(--accent)]">
                {t("verificationLedger")}
                {matrix.verificationLedger.length}
                {t("itemSConfirmedCannotConfirm")}
              </summary>
              {/* biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region */}
              {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable */}
              <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
                <table className="data-table mt-2" aria-label={t("verificationLedger2")}>
                  <caption className="sr-only">{t("verificationStatusByClaim")}</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="w-[34%]">
                        {t("claim")}
                      </th>
                      <th scope="col">{tc("status")}</th>
                      <th scope="col">{tc("notes")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.verificationLedger.map((v, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: the same text can repeat (project / jurisdiction / claim), so a non-index key would collide; the list is render-only and never reordered in place
                      <tr key={i}>
                        <td className="font-semibold">{renderProseMarkers(v.claim, proseT(tp), tp)}</td>
                        <td className="sizing-verdict-cell">
                          <span
                            className={`status-chip ${v.status === "confirmed" ? "status-green" : v.status === "could_not_verify" ? "status-red" : "status-amber"}`}
                          >
                            {v.status === "confirmed"
                              ? tc("confirm")
                              : v.status === "could_not_verify"
                                ? t("cannotConfirm")
                                : t("judgementNeeded")}
                          </span>
                        </td>
                        <td className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                          {v.note ? renderProseMarkers(v.note, proseT(tp), tp) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          {!matrix.ragCapRecommendation && !matrix.killCriteriaProposals && !matrix.verificationLedger && (
            <p className="text-[color:var(--muted-fg)] italic text-[length:var(--fs-body)]">
              {t("noConfidenceRiskDataReflected")}
            </p>
          )}
        </section>
      )}
    </>
  );
}

export function SizingValidateTab({ ctx }: { ctx: SizingReportState }) {
  const t = useTranslations("stages.s1.sizingAnalysisTabs");
  const tc = useTranslations("common");
  const tp = useTranslations();
  const { tab, matrix, detail, stepSummaries } = ctx;
  return (
    <>
      {tab === "validate" && (
        <>
          <StepSection n={6} id="step-6" title={t("corporateFiling")}>
            <p className="mb-2 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">
              {t("listedCompaniesAnnualAndInterim")} <strong>{t("cannotVerify")}</strong>
              {t("statesItExplicitlyALimit")}
            </p>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable */}
            {/* biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088) */}
            <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
              <table className="data-table report-table" aria-label={t("corporateFilingResults")}>
                <caption className="sr-only">{t("corporateFilingResults2")}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="w-[34%]">
                      {t("matrixClaim")}
                    </th>
                    <th scope="col">{tc("judgement")}</th>
                    <th scope="col">{t("primarySourceEvidence")}</th>
                  </tr>
                </thead>
                <tbody>
                  {matrix.crossValidation.map((v, i) => {
                    const meta = VALIDATION_STATUS_META[v.status] ?? VALIDATION_STATUS_META.directional;
                    return (
                      // biome-ignore lint/suspicious/noArrayIndexKey: claim text can repeat; list is static per render
                      <tr key={i}>
                        <td className="font-semibold">{renderProseMarkers(v.claim, proseT(tp), tp)}</td>
                        <td className="sizing-verdict-cell">
                          <span className={`status-chip ${meta.chip}`}>
                            {VALIDATION_STATUS_LABEL_KEYS[v.status]
                              ? t(VALIDATION_STATUS_LABEL_KEYS[v.status] as never)
                              : v.status}
                          </span>
                        </td>
                        <td className="text-[length:var(--fs-caption)]">
                          {renderProseMarkers(v.evidence, proseT(tp), tp)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </StepSection>

          <StepSection n={7} id="step-7" title={t("analysisLimitationsList")}>
            <p className="mb-2 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">
              {t("judgementalCalibrationsSourceMismatchesAnd")}
            </p>
            <ol className="sizing-limitations">
              {matrix.limitations.map((l, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the same text can repeat (project / jurisdiction / claim), so a non-index key would collide; the list is render-only and never reordered in place
                <li key={i}>{renderProseMarkers(l, proseT(tp), tp)}</li>
              ))}
            </ol>
            {matrix.sectionConfidence && matrix.sectionConfidence.length > 0 && (
              <>
                <h4 className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-4 mb-1">
                  {t("dataConfidenceGradeBySection")}
                </h4>
                {/* biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region */}
                {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable */}
                <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
                  <table className="data-table" aria-label={tc("sectionConfidenceGrade")}>
                    <caption className="sr-only">{t("dataConfidenceGradeBySection2")}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{tc("section")}</th>
                        <th scope="col">{t("grade")}</th>
                        <th scope="col">{tc("notes")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {matrix.sectionConfidence.map((s, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: the same text can repeat (project / jurisdiction / claim), so a non-index key would collide; the list is render-only and never reordered in place
                        <tr key={i}>
                          <td className="font-semibold">{renderProseMarkers(s.section, proseT(tp), tp)}</td>
                          <td>
                            <span
                              className={`status-chip ${s.grade === "A" || s.grade === "B" ? "status-green" : s.grade === "B-" || s.grade === "C" ? "status-amber" : "status-red"}`}
                            >
                              {s.grade}
                            </span>
                          </td>
                          <td className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                            {s.note ? renderProseMarkers(s.note, proseT(tp), tp) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </StepSection>

          <StepSection n={8} id="step-8" title={t("registerInTheAssumptionRegistry")}>
            <p className="mb-2 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">
              {t("aFrozenMatrixRegistersOne")}
            </p>
            <RegistryStatus sizing={detail.sizing} referenceImplementation={REGISTRY.referenceImplementation} />
          </StepSection>

          {stepSummaries && stepSummaries.length > 0 && (
            <details className="market-section sizing-step">
              <summary className="cursor-pointer text-[length:var(--fs-body)]">
                {t("pipelineStepAnalysisNotes")}
                {stepSummaries.length}
                {t("step")}
              </summary>
              <ol className="mt-3 space-y-2 text-[length:var(--fs-body)]">
                {stepSummaries.map((s, i) => (
                  // 파이프라인은 단계 5를 최대 3회 기록한다(탑다운 CAGR·외부 전망 격차·
                  // 드라이버 보정 루프 — market-sizing-pipeline.ts) — step 값만 키로 쓰면
                  // 중복 key "5"가 된다(2026-10-22 사용자 리포트). 목록은 렌더 내 append-only
                  // 이므로 step-색인 복합 키를 쓴다.
                  // biome-ignore lint/suspicious/noArrayIndexKey: the same text can repeat (project / jurisdiction / claim), so a non-index key would collide; the list is render-only and never reordered in place
                  <li key={`${s.step}-${i}`}>
                    <strong>
                      {s.step}. {STEP_TITLE_KEYS[s.step - 1] ? t(STEP_TITLE_KEYS[s.step - 1] as never) : String(s.step)}
                    </strong>{" "}
                    <span className={`status-chip ${s.source === "llm" ? "status-in-progress" : "status-not-started"}`}>
                      {s.source === "llm" ? t("llmSummary") : t("deterministicSummary")}
                    </span>
                    <br />
                    {renderSummaryMarkers(s, proseT(tp), tp)}
                    {s.pendingInputs && s.pendingInputs.length > 0 && (
                      <span className="block mt-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                        <strong>{t("pendingInputsLabel")}</strong>{" "}
                        {renderProseListMarkers(s.pendingInputs, proseT(tp), tp, " · ")}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </>
      )}
    </>
  );
}
