"use client";

// Split from components/stages/MarketAnalysisStage.tsx (Wave U-3 decomposition); behavior unchanged.
import type { MarketAnalysisStageState } from "./useMarketList.ts";
import { KO_DATA, isDownstreamRelation } from "../../../lib/ko-data-values.ts";
import { ColGroup } from "../../ui.tsx";
import type { FlatIndustryRow } from "./grouping.ts";
import { PropagationChip } from "./PropagationPanel.tsx";
import {
  isLegacyReferenceFailureMessage,
  joinLegacyMissingFields,
  parseLegacyReferenceFailureMessage,
} from "./legacy-reference.ts";
import { isDataSourceRequiredMessage } from "../../../lib/s1-grounding.ts";

// 분석 대상 산업 목록 6열 — 산업명·분석 상태가 가장 긴 텍스트 열.
const INDUSTRY_COL_PCT = [26, 8, 10, 22, 12, 22] as const;
import type { AnalysisInfo } from "./types.ts";
import { useTranslations } from "next-intl";

export function IndustryTable({ ctx, rows }: { ctx: MarketAnalysisStageState; rows?: FlatIndustryRow[] }) {
  const t = useTranslations("stages.s1.industryTable");
  const tc = useTranslations("common");
  const tl = useTranslations("stages.s1.useMarketLinking");
  const {
    overview,
    editing,
    selectedIndustry,
    setEditing,
    canCurate,
    pinBusyId,
    togglePin,
    loadDetail,
    savingEdit,
    visibleIndustries,
    flatRows,
    saveEdit,
    deleteIndustry,
    STALE_DAYS,
    relDate,
    rerunAnalysis,
    legacyRefAction,
    retireLegacyReferenceAndRerun,
  } = ctx;
  const shown = rows ?? flatRows;
  return (
    <>
      {overview === null ? (
        <p>{tc("loading")}</p>
      ) : overview.industries.length === 0 ? (
        <p className="text-[color:var(--muted-fg)] italic">{t("noIndustriesRegisteredStartWith")}</p>
      ) : visibleIndustries.length === 0 ? (
        <p className="text-[color:var(--muted-fg)] italic">{t("noIndustriesMatchTheSearch")}</p>
      ) : shown.length === 0 ? null : (
        // biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region (ADR-0088)
        // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable
        <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
          <table
            className="data-table list-table market-list-table table-fixed-pct tmin-64"
            aria-label={t("industryListInAnalysisScope")}
          >
            <caption className="sr-only">{t("industryListInAnalysisScope2")}</caption>
            <ColGroup widths={INDUSTRY_COL_PCT} />
            <thead>
              <tr>
                <th scope="col">{t("industryName")}</th>
                <th scope="col">{t("ksicCode")}</th>
                <th scope="col">{t("linkedDrivers")}</th>
                {/* 분석 상태는 가장 긴 텍스트 열(재분석 진행률·버전 유지 문구 칩) —
                    10rem에서는 3줄로 뭉개지므로 14rem으로 늘린다(max-width는
                    market-list-table이 72rem으로 상향, 아래 styles.css 참조). */}
                <th scope="col">{tc("analysisStatus")}</th>
                <th scope="col" className="col-date">
                  {tc("analysisDate")}
                </th>
                <th scope="col">
                  <span className="sr-only">{tc("actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ ind, relation, childCount, expanded, onToggle }) => {
                const a = ind.analysis;
                const inProgress = a?.status === "in_progress";
                const evidenceReviewRequired = a?.status === "evidence_review_required";
                // 보호 모드 재분석 중엔 status가 여전히 'completed'라 inProgress로는
                // 안 잡힌다 — 재분석/수정/삭제를 막으려면 이 플래그도 함께 봐야 한다.
                const busy = inProgress || evidenceReviewRequired || !!a?.rerun_in_progress;
                // 큐 위치 표기(UX-4) — 같은 앵커의 대기열에서 몇 번째인지 칩 본문에 노출.
                const queueLabel = (() => {
                  if (a?.status !== "pending") return t("linkagePending");
                  const sibs = (overview?.industries ?? [])
                    .map((i2) => i2.analysis)
                    .filter(
                      (x): x is AnalysisInfo =>
                        x != null && x.status === "pending" && x.after_analysis_id === a.after_analysis_id,
                    )
                    .sort((x, y) => x.created_at.localeCompare(y.created_at));
                  const idx = sibs.findIndex((x) => x.id === a.id);
                  return idx >= 0 ? t("linkagePendingP1", { index: idx + 1 }) : t("linkagePending2");
                })();
                const analysisDate = a ? (a.completed_at ?? a.created_at).slice(0, 10) : null;
                const stale =
                  a?.status === "completed" && analysisDate
                    ? (Date.now() - new Date(analysisDate).getTime()) / 86400000 > STALE_DAYS
                    : false;
                const isEditing = editing?.id === ind.id;
                const dataSourceRetained = Boolean(
                  a && a.status === "completed" && isDataSourceRequiredMessage(a.error_message),
                );
                const dataSourceRequired = Boolean(
                  a && (a.status === "data_source_required" || isDataSourceRequiredMessage(a.error_message)),
                );
                const legacyFailure = Boolean(a && isLegacyReferenceFailureMessage(a.error_message));
                const legacyParsed = legacyFailure
                  ? parseLegacyReferenceFailureMessage(a?.error_message)
                  : { label: null, missingFields: [] };
                const legacyRowBusy = Boolean(
                  legacyRefAction?.busy && a && legacyRefAction.target?.analysisId === a.id,
                );
                const legacyRowError =
                  a && legacyRefAction?.error && legacyRefAction.target?.analysisId === a.id
                    ? legacyRefAction.error
                    : null;
                const legacyInlineText =
                  legacyParsed.label && legacyParsed.missingFields.length > 0
                    ? tl("legacyReferenceInlineAlert", {
                        reference: legacyParsed.label,
                        missing: joinLegacyMissingFields(legacyParsed.missingFields, tl),
                      })
                    : (a?.error_message ?? "");
                return (
                  <tr key={ind.id} className={selectedIndustry === ind.id ? "row-selected" : undefined}>
                    <td className="cell-primary">
                      {isEditing ? (
                        <div className="flex flex-col gap-1">
                          <input
                            aria-label={t("editIndustryName")}
                            value={editing.name}
                            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                            className="sizing-new-input"
                            // biome-ignore lint/a11y/noAutofocus: the inline editor opens on a person's click and should take focus
                            autoFocus
                          />
                          <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                            <span>{t("englishNameLabel")}</span>
                            <input
                              lang="en"
                              maxLength={120}
                              value={editing.nameEn}
                              onChange={(e) => setEditing({ ...editing, nameEn: e.target.value })}
                              placeholder={t("englishNamePlaceholder")}
                              aria-describedby={`industry-name-en-hint-${ind.id}`}
                              className="sizing-new-input"
                            />
                          </label>
                          <span
                            id={`industry-name-en-hint-${ind.id}`}
                            className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
                          >
                            {t("englishNameHint")}
                          </span>
                        </div>
                      ) : (
                        <span
                          className="flex items-center gap-1.5"
                          style={relation ? { paddingLeft: "2rem" } : undefined}
                        >
                          {/* 핀(★)은 본 산업·연계 산업 모두에 렌더링한다 — 연계 산업도
                              개별 고정 대상(2026-09-14 사용자 리포트: 유압식 브레이커).
                              연계 행은 들여쓰기 + ↳ + 관계 칩으로 위계를 표현한다. */}
                          {canCurate ? (
                            <button
                              type="button"
                              disabled={pinBusyId === ind.id}
                              className={
                                ind.pinned
                                  ? "industry-icon-control text-[color:var(--amber-fg)]"
                                  : "industry-icon-control text-[color:var(--muted-fg)] hover:text-[color:var(--amber-fg)]"
                              }
                              title={ind.pinned ? t("unpinTheHomeIndustry") : t("pinAsHomeIndustryShown")}
                              aria-label={
                                ind.pinned ? t("unpinP1", { name: ind.name_ko }) : t("pinP1", { name: ind.name_ko })
                              }
                              aria-pressed={Boolean(ind.pinned)}
                              onClick={() => void togglePin(ind)}
                            >
                              {ind.pinned ? "★" : "☆"}
                            </button>
                          ) : null}
                          {relation && (
                            <>
                              <span aria-hidden="true" className="text-[color:var(--muted-fg)]">
                                ↳
                              </span>
                              <span
                                className={`status-chip ${isDownstreamRelation(relation) ? "status-in-progress" : "status-amber"}`}
                              >
                                {relation}
                              </span>
                            </>
                          )}
                          {onToggle && (
                            <button
                              type="button"
                              className="industry-icon-control text-[color:var(--muted-fg)] hover:text-[color:var(--fg)]"
                              title={expanded ? t("collapseLinkedIndustries") : t("expandLinkedIndustries")}
                              aria-expanded={expanded}
                              onClick={onToggle}
                            >
                              {expanded ? "▾" : "▸"}
                            </button>
                          )}
                          <button
                            type="button"
                            className={
                              relation
                                ? "industry-name-control text-left underline-offset-2 hover:underline"
                                : "industry-name-control font-semibold text-left underline-offset-2 hover:underline"
                            }
                            title={t("openAnalysisReport")}
                            onClick={() => loadDetail(ind.id)}
                          >
                            {ind.name_ko}
                          </button>
                          {childCount > 0 && (
                            <button
                              type="button"
                              className="status-chip status-not-started"
                              title={expanded ? t("collapseLinkedIndustries2") : t("expandLinkedIndustries2")}
                              onClick={onToggle ?? undefined}
                            >
                              {t("linkage")} {childCount}
                              {tc("countUnit")}
                            </button>
                          )}
                        </span>
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          aria-label={t("editKsicCode")}
                          value={editing.code}
                          onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                          placeholder={t("eG28121")}
                          className="sizing-new-input sizing-new-input-sm"
                        />
                      ) : (
                        <code className="dd-item-id">{ind.ksic_code ?? "—"}</code>
                      )}
                    </td>
                    <td className="tabular-nums">
                      {ind.driver_count}
                      {tc("countUnit")}
                    </td>
                    <td>
                      {a?.status === "pending" ? (
                        <span
                          className="status-chip status-not-started"
                          title={t("startsAutomaticallyOnceThePrerequisite")}
                        >
                          {queueLabel}
                        </span>
                      ) : evidenceReviewRequired ? (
                        <span
                          className="status-chip status-amber"
                          data-testid={`evidence-review-required-${a?.id}`}
                          title={t("evidenceReviewRequiredChipTitle")}
                        >
                          {t("evidenceReviewRequiredChip")}
                        </span>
                      ) : inProgress ? (
                        <span className="status-chip status-amber">
                          {tc("analyzingOpen")}
                          {a?.current_step ?? 0}
                          {t("n8Steps")}
                        </span>
                      ) : a?.status === "completed" && a.rerun_in_progress ? (
                        // ADR-0131 — 재분석 진행 중에도 status는 여전히 이전(완료) 버전을 가리킨다.
                        // 새 버전은 성공해야만 "교체"되므로, 지금 화면에 보이는 건 이전 버전 그대로다.
                        <span className="status-chip status-amber" title={t("thePreviousCompletedVersionStays")}>
                          {t("item")}
                          {a.current_step ?? 0}
                          {t("n8StepsPreviousV")}
                          {a.latest_version ?? 1} {tc("keptSuffix")}
                        </span>
                      ) : a?.status === "data_source_required" ? (
                        <span
                          className="status-chip status-amber"
                          data-testid={`data-source-required-${a.id}`}
                          title={t("dataSourceRequiredChipTitle")}
                        >
                          {t("dataSourceRequiredChip")}
                        </span>
                      ) : dataSourceRetained ? (
                        <span
                          className="status-chip status-amber"
                          data-testid={`data-source-required-${a?.id}`}
                          title={t("dataSourceRequiredRetainedChipTitle", { version: a?.latest_version ?? 1 })}
                        >
                          {t("dataSourceRequiredRetainedChip", { version: a?.latest_version ?? 1 })}
                        </span>
                      ) : a?.status === "completed" && a.error_message ? (
                        // 보호 모드 재분석이 LLM 장애로 실패한 직후 — status/completed_at은 그대로,
                        // error_message만 이번 시도 실패 사유로 남는다(날짜·버전 변경 없음).
                        <span
                          className="status-chip status-red"
                          title={t("p1TheDisplayedVersionIs", { error: a.error_message })}
                        >
                          {t("failedV")}
                          {a.latest_version ?? 1} {tc("keptSuffix")}
                        </span>
                      ) : stale ? (
                        <span className="status-chip status-amber" title={t("theAnalysisDateIsOver")}>
                          {t("updateRecommendedV")}
                          {a?.latest_version ?? 1})
                        </span>
                      ) : a?.status === "completed" && a.data_quality === "all_synthesis" ? (
                        // ADR-0131 후속 — 최신 완료 버전의 모든 단계가 AI 미설정/실패로
                        // 결정론 합성값으로 채워졌다. 수치를 전혀 신뢰할 수 없으므로
                        // "분석 완료"와 시각적으로 구별되는 경고 상태로 표시한다.
                        <span className="status-chip status-red" title={t("allStepsOfThisVersion")}>
                          {tc("analysisCompleteV")}
                          {a.latest_version ?? 1}
                          {t("synthesizedData")}
                        </span>
                      ) : a?.status === "completed" && a.data_quality === "partial_synthesis" ? (
                        <span className="status-chip status-amber" title={t("someStepsOfThisVersion")}>
                          {tc("analysisCompleteV")}
                          {a.latest_version ?? 1}
                          {t("partiallySynthesized")}
                        </span>
                      ) : a?.status === "completed" ? (
                        <span className="status-chip status-green">
                          {tc("analysisCompleteV")}
                          {a.latest_version ?? 1})
                        </span>
                      ) : a?.status === "failed" &&
                        a.error_message &&
                        (a.error_message.startsWith(KO_DATA.analysisErrorPrereqFailed) ||
                          a.error_message.startsWith(KO_DATA.analysisErrorRoot) ||
                          a.error_message.startsWith(KO_DATA.analysisErrorPrereqLong)) ? (
                        <span
                          className="status-chip status-not-started"
                          title={t("p1AfterCompletesPickAgain", { error: a.error_message })}
                        >
                          {t("cancelStart")}
                        </span>
                      ) : a?.status === "failed" ? (
                        <span
                          className="status-chip status-red"
                          title={a.error_message ?? t("anErrorOccurredWhileRunning")}
                        >
                          {t("analysisFailed")}
                        </span>
                      ) : (
                        <span className="status-chip status-not-started">{t("analysisPending")}</span>
                      )}
                      {legacyFailure && a && (
                        <div
                          role="alert"
                          data-testid={`legacy-reference-error-${a.id}`}
                          className="flex flex-wrap items-center gap-2 mt-1 text-[length:var(--fs-caption)] text-[color:var(--red-fg)]"
                        >
                          <span>{legacyInlineText}</span>
                          <button
                            type="button"
                            className="btn-danger btn-sm"
                            disabled={legacyRowBusy}
                            aria-busy={legacyRowBusy || undefined}
                            onClick={() =>
                              void retireLegacyReferenceAndRerun({
                                primaryName: ind.name_ko,
                                analysisId: a.id,
                                industryId: ind.id,
                                referenceLabel: legacyParsed.label ?? undefined,
                                missingFields: legacyParsed.missingFields,
                              })
                            }
                          >
                            {legacyRowBusy ? tl("legacyReferenceRetiring") : tl("legacyReferenceRetireAndRerun")}
                          </button>
                          {legacyRowError && (
                            <span role="alert" className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)]">
                              {legacyRowError}
                            </span>
                          )}
                        </div>
                      )}
                      {dataSourceRequired && a && !busy && (
                        <div
                          role="status"
                          data-testid={`data-source-required-notice-${a.id}`}
                          className="flex flex-wrap items-center gap-2 mt-1 text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]"
                        >
                          <span>
                            {dataSourceRetained
                              ? t("dataSourceRequiredRetainedInline", { version: a.latest_version ?? 1 })
                              : t("dataSourceRequiredInline")}
                          </span>
                          <button type="button" className="btn-ghost btn-sm" onClick={() => loadDetail(ind.id)}>
                            {t("dataSourceRequiredOpenReport")}
                          </button>
                        </div>
                      )}
                      {/* 가치사슬 전파 (design §6.3 ②) — 원점 산업의 변경을 이 행이
                          알아야 한다는 표시. 반영 필요(노란 칩)가 없고 참고(공급자
                          방향)만 있으면 회색 칩이다. 상세·행동은 리포트 패널. */}
                      {a?.status === "completed" && (
                        <>
                          {" "}
                          <PropagationChip counts={a.propagation} />
                        </>
                      )}
                    </td>
                    <td className="col-date">
                      {a ? (
                        <span className="tabular-nums" title={analysisDate ?? ""}>
                          {relDate(analysisDate)}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="sizing-actions-cell">
                      <span className="actions-row">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              disabled={savingEdit || !editing.name.trim()}
                              onClick={saveEdit}
                            >
                              {savingEdit ? tc("saving") : tc("save")}
                            </button>
                            <button type="button" className="btn-ghost btn-sm" onClick={() => setEditing(null)}>
                              {tc("cancel")}
                            </button>
                          </>
                        ) : (
                          <>
                            {a && !busy && canCurate && (
                              <button
                                type="button"
                                className="btn-ghost btn-sm sizing-rerun-btn"
                                title={stale ? t("analysisDateIsOver90") : t("asANewVersionOn")}
                                onClick={() => rerunAnalysis(a.id, ind.name_ko)}
                              >
                                {tc("reanalyze")}
                              </button>
                            )}
                            {!busy && (
                              <button
                                type="button"
                                className="btn-ghost btn-sm"
                                title={t("editIndustryNameAndKsic")}
                                onClick={() =>
                                  setEditing({
                                    id: ind.id,
                                    name: ind.name_ko,
                                    code: ind.ksic_code ?? "",
                                    nameEn: ind.name_en ?? "",
                                    nameEnOriginal: ind.name_en ?? "",
                                  })
                                }
                              >
                                {tc("edit")}
                              </button>
                            )}
                            {!busy && canCurate && (
                              <button
                                type="button"
                                className="btn-danger btn-sm"
                                title={t("deletesThisIndustryAndIts")}
                                onClick={() => deleteIndustry(ind)}
                              >
                                {tc("delete")}
                              </button>
                            )}
                          </>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
