"use client";

// Split from components/stages/SynergyStage.tsx (Wave U-3 decomposition); behavior unchanged.
import { useState } from "react";
import { api } from "../../../lib/api.ts";
import { useConfirm } from "../../crud.tsx";
import type { SynergyResultState } from "./useSynergyResult.ts";
import type { SynergyPayload } from "./types.ts";
import { ColGroup } from "../../ui.tsx";
import { SynergyScoreEvidence } from "./SynergyScoreEvidence.tsx";
import { shortlistColPct } from "./constants.ts";
import { useTranslations } from "next-intl";
import { proseT, renderProseValue } from "../../../lib/localization/prose.ts";

/** ADR-0182 — 프로파일 요약은 탭이 아니라 관계도 아래 상시 컨텍스트.
 *  상세 재무·강/약점은 /our-company 담당(ADR-0094)이므로 요약+딥링크만 남긴다. */
export function SynergyProfileContext({ p }: { p: SynergyPayload }) {const t = useTranslations("stages.s3.synergyTabs"); const tc = useTranslations("common"); const trRoot = useTranslations();
  return (
    <div className="sizing-grade-card mb-3">
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <strong className="text-[length:var(--fs-body)]">{p.target?.name ?? p.company.name}</strong>
        {p.dataSources?.dart && <span className="status-chip status-green">DART {p.dataSources.dartYear ?? ""}</span>}
        {(p.financialStrengths?.length ?? 0) > 0 && <span className="status-chip status-in-progress">{t("strength")} {p.financialStrengths.length}{tc("countUnit")}</span>}
        {(p.financialWeaknesses?.length ?? 0) > 0 && <span className="status-chip status-not-started">{t("weakness")} {p.financialWeaknesses.length}{tc("countUnit")}</span>}
        {p.profileRef && (
          <a
            href={p.profileRef.kind === "affiliate" ? `/our-company?member=${encodeURIComponent(p.profileRef.id)}` : "/our-company"}
            className="text-[color:var(--accent)] underline text-[length:var(--fs-caption)]"
          >
            {t("viewFullProfile")}
          </a>
        )}
      </div>
      {p.businessAssessment && (
        <p className="mb-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]" style={{ whiteSpace: "pre-line" }}>{renderProseValue(p.businessAssessment, proseT(trRoot))}</p>
      )}
    </div>
  );
}

/** ADR-0182 — 시너지 점수 평가 탭(구 개요 탭의 점수 부분): 현재 기록 →
 *  사람 확정 편집기(경계 #2) → 팩터별 산정 근거(SynergyScoreEvidence). */
export function SynergyScoreEvaluationTab({ ctx, p }: { ctx: SynergyResultState; p: SynergyPayload }) {const t = useTranslations("stages.s3.synergyTabs"); const tc = useTranslations("common");
  const { tab, confirmError, currentScore, synState, currentRationale, canCurate, opportunityId, confirmForm, setConfirmForm, confirmSaving, confirmSynergyScore, retractSynergyScore } = ctx;
  // ADR-0182 Phase 4 — AI 보정 제안(초안). 저장된 근거(규칙 팩터·주요 검토
  // 영역·필요 역량 충족도)에서 ±10 이내 보정을 다시 제안받아 확인 폼에
  // 프리필한다. 프리필은 사람이 누른 버튼의 결과이며 확정 저장은 사람의 행위다(경계 #2).
  const [aiAdjBusy, setAiAdjBusy] = useState(false);
  const [aiAdjNote, setAiAdjNote] = useState<string | null>(null);
  // ADR-0182 (2026-10-18 디시더 요청) — 구 4팩터 저장분을 현재 체계(충족도 포함
  // 5팩터)로 전환하는 재계산. 저장된 S1 시장·프로파일·레지스터를 현재 가중치로
  // 규칙 재계산하고 LLM 가용 시 ±10 보정을 더해 새 버전으로 기록한다 — 버튼은
  // 사람이 누르고, 기록 후 점수가 바뀌면 기존 확정은 무효화된다(재분석과 같은 규칙).
  const { confirm, confirmDialog } = useConfirm();
  const [rescoreBusy, setRescoreBusy] = useState(false);
  const [rescoreNote, setRescoreNote] = useState<string | null>(null);
  const storedFactors = Array.isArray(p.synergyScoreFactors) ? (p.synergyScoreFactors as Array<{ key?: unknown }>) : [];
  const legacyScheme = storedFactors.length > 0 && !storedFactors.some((f) => f?.key === "capability_coverage");
  function requestRescore() {
    if (rescoreBusy || !ctx.analysis?.id) return;
    confirm(t("recomputeSavedRecordsFromThe"), () => void rescoreCurrentScheme(), {
      body: t("recomputesTheSavedS1Market"),
      confirmLabel: t("recalculate"),
    });
  }
  async function rescoreCurrentScheme() {
    if (!ctx.analysis?.id || rescoreBusy) return;
    setRescoreBusy(true); setRescoreNote(null);
    try {
      const r = await api.post<{ message: string }>(`/api/synergy/analyses/${encodeURIComponent(ctx.analysis.id)}/rescore`, {});
      setRescoreNote(r.data.message);
      ctx.onRefresh?.();
      // 재계산이 권고를 다시 기록하면(점수 변경 시 확정 무효화) 확정 상태도
      // 함께 다시 읽어야 패널이 서버 기준 상태를 보여준다.
      await ctx.refreshSynState?.();
    } catch (err) {
      setRescoreNote(err instanceof Error ? err.message : t("recalculationFailed"));
    } finally {
      setRescoreBusy(false);
    }
  }
  async function proposeAdjustment() {
    if (!ctx.analysis?.id || aiAdjBusy || currentScore == null) return;
    setAiAdjBusy(true); setAiAdjNote(null);
    try {
      const r = await api.post<{ proposal: { adjustment: number; rationale: string } | null; note: string | null }>(
        "/api/synergy/ai-score-adjustment",
        { analysisId: ctx.analysis.id },
      );
      setAiAdjNote(r.data.note);
      if (r.data.proposal) {
        const next = Math.max(0, Math.min(100, currentScore + r.data.proposal.adjustment));
        setConfirmForm({ score: String(next), rationale: r.data.proposal.rationale });
      }
    } catch (err) {
      setAiAdjNote(err instanceof Error ? err.message : t("aiCalibrationProposalFailed"));
    } finally {
      setAiAdjBusy(false);
    }
  }
  return (
    <>{tab === "scoreEval" && (
            <div className="text-[length:var(--fs-body)]">
              <h3 className="sizing-step-title text-[length:var(--fs-body)]">{t("synergyScoreEvaluationCalculationEvidence")}</h3>
              {p.opportunity && (
                <div className="sizing-grade-card mb-3">
                  <h4 className="text-[length:var(--fs-body)] mb-2">{t("linkedOpportunityS2OpportunityDiscovery")}</h4>
                  <p className="mb-2 text-[length:var(--fs-body)]"><strong>{p.opportunity.name}</strong></p>
                  {confirmError && <p className="mb-2 text-[length:var(--fs-caption)] text-[color:var(--red-fg)]" role="alert">{confirmError}</p>}
                  {currentScore != null ? (
                    <>
                      <p className="mb-2 text-[length:var(--fs-caption)]">
                        {synState?.confirmed ? (
                          <>
                            {t("currentRecord")} <span className="status-chip status-green">{tc("confirmed")} {synState.synergyScore}{t("ptHumanConfirmed")}</span>
                            {synState.confirmedAt && <span className="text-[color:var(--muted-fg)]"> — {synState.confirmedAt.slice(0, 10)}{synState.confirmedBy ? ` · ${synState.confirmedBy}` : ""}</span>}
                          </>
                        ) : (
                          <>
                            {t("currentRecord2")} <span className="status-chip status-amber">{tc("recommendation")} {currentScore}{t("ptBeforeHumanConfirmation")}</span>
                            <span className="block mt-1 text-[color:var(--muted-fg)]">{t("recommendationsAreNotReflectedIn")}</span>
                          </>
                        )}
                        {currentRationale && (
                          <span className="block mt-1 text-[color:var(--muted-fg)]">
                            {synState?.confirmed ? currentRationale : <>{t("aiDerivationEvidenceDraftThe")} {currentRationale}</>}
                          </span>
                        )}
                      </p>
                      {canCurate && opportunityId && (
                        /* 확정 편집기 — 항상 열려 있다. 접힌 토글 뒤에 두면 확정
                           행위 자체가 인지되지 않는다(2026-09-14 사용자 리포트).
                           근거 입력란은 미확정 상태에서 비워둔다 — AI 계산 로그를
                           그대로 "사람이 확정한 근거"로 자동 제출하지 않도록
                           (2026-09-15 사용자 리포트), 필요하면 아래 버튼으로 AI
                           초안을 명시적으로 불러와 검토·수정한다. */
                        <div className="p-2 border border-[color:var(--border)] rounded">
                          <p className="text-[length:var(--fs-caption)] font-semibold mb-2">{t("confirmSynergyScoreEditThe")}</p>
                          <div className="flex flex-wrap items-end gap-2">
                            <label className="text-[length:var(--fs-caption)]">
                              <span className="text-label block mb-1">{t("score")}</span>
                              <input type="number" min={0} max={100} className="sizing-new-input sizing-new-input-sm w-[7rem]" value={confirmForm.score}
                                onChange={(e) => setConfirmForm({ ...confirmForm, score: e.target.value })} />
                            </label>
                            <label className="text-[length:var(--fs-caption)] flex-1 min-w-[16rem]">
                              <span className="text-label block mb-1">{t("confirmationEvidenceWrittenDirectlyHuman")}</span>
                              <input type="text" className="sizing-new-input sizing-new-input-sm w-full" value={confirmForm.rationale}
                                placeholder={t("recordTheEvidenceConfirmingThis")}
                                onChange={(e) => setConfirmForm({ ...confirmForm, rationale: e.target.value })} />
                            </label>
                            {!synState?.confirmed && currentRationale && (
                              <button
                                type="button"
                                className="btn-ghost btn-sm"
                                onClick={() => setConfirmForm({ ...confirmForm, rationale: currentRationale })}
                              >
                                {t("loadAiDraft")}
                              </button>
                            )}
                            {currentScore != null && (
                              <button
                                type="button"
                                className="btn-ghost btn-sm"
                                disabled={aiAdjBusy}
                                title={t("requestsACalibrationDraftWithin")}
                                onClick={() => void proposeAdjustment()}
                              >
                                {aiAdjBusy ? t("generatingProposal") : t("aiCalibrationProposal")}
                              </button>
                            )}
                            <button type="button" className="btn-ghost btn-sm" disabled={confirmSaving || confirmForm.score === ""} onClick={confirmSynergyScore}>
                              {confirmSaving ? tc("saving") : t("saveConfirmation")}
                            </button>
                            {synState?.confirmed && (
                              <button type="button" className="btn-ghost btn-sm" disabled={confirmSaving} onClick={retractSynergyScore}>{t("withdrawConfirmation")}</button>
                            )}
                          </div>
                          {aiAdjNote && <p role="status" className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-1 mb-0">{aiAdjNote}</p>}
                          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-1 mb-0">
                            {t("onlyConfirmedScoresCountAs")}
                          </p>
                        </div>
                      )}
          {/* ADR-0182 Phase 2 — 시너지 점수 산정 근거. 2026-10-18 디시더 피드백:
              규칙 가중합 → 보정 → 권고 → 사람 확정의 등식이 화면에서 닫히도록
              권고(payload)와 확정(synState)을 분리해 넘긴다. */}
          {legacyScheme && canCurate && opportunityId && (
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <button
                type="button"
                className="btn-ghost btn-sm"
                disabled={rescoreBusy}
                title={t("recomputesTheSavedS1Market2")}
                onClick={requestRescore}
              >
                {rescoreBusy ? t("recalculating") : <><span aria-hidden="true">🤖</span> {t("recomputeUnderTheCurrentScheme")}</>}
              </button>
              <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {t("convertsSavedRecordsToThe")}
              </span>
            </div>
          )}
          {rescoreNote && <p role="status" className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">{rescoreNote}</p>}
          <SynergyScoreEvidence
            factors={ctx.p?.synergyScoreFactors}
            recommendedScore={typeof ctx.p?.synergyScore === "number" ? ctx.p.synergyScore : null}
            confirmed={ctx.synState?.confirmed && ctx.synState.synergyScore != null ? { score: ctx.synState.synergyScore, at: ctx.synState.confirmedAt, by: ctx.synState.confirmedBy } : null}
            rationale={ctx.currentRationale}
            capabilityCoverage={ctx.p?.capabilityCoverage ?? null}
            capabilityCoverageNote={ctx.p?.capabilityCoverageNote ?? null}
            adjustment={ctx.p?.scoreAdjustment ?? null}
          />
          {confirmDialog}
                    </>
                  ) : (
                    <p className="mb-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("theLinkedAnalysisHasNo")}</p>
                  )}
                </div>
              )}
            </div>
          )}</>
  );
}

export function SynergyShortlistTab({ ctx, p }: { ctx: SynergyResultState; p: SynergyPayload }) {const t = useTranslations("stages.s3.synergyTabs"); const tc = useTranslations("common"); const trRoot = useTranslations();
  const { tab, canCurate, editingArea, editForm, setEditForm, editSaving, setEditingArea, saveShortlistItem, editError, showShortlistForm, setShowShortlistForm, shortlistForm, setShortlistForm, opportunityId } = ctx;
  return (
    <>{tab === "shortlist" && (
            <div className="text-[length:var(--fs-body)]">
              <h3 className="sizing-step-title text-[length:var(--fs-body)]">{t("keyReviewAreasSelectionResults")}</h3>
              {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable */}
              {/* biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088) */}
              <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
              <table className="data-table list-table table-fixed-pct tmin-56" aria-label={tc("keyReviewAreas")}>
                <caption className="sr-only">{tc("keyReviewAreas")}</caption>
                <ColGroup widths={shortlistColPct(canCurate ? 6 : 5)} />
                <thead><tr><th scope="col">{t("rank")}</th><th scope="col">{t("area")}</th><th scope="col">{tc("judgement")}</th><th scope="col">{tc("reason")}</th><th scope="col">{tc("source")}</th>{canCurate && <th scope="col"><span className="sr-only">{tc("actions")}</span></th>}</tr></thead>
                <tbody>
                  {p.shortList.map((s) => {
                    const isEditing = editingArea === s.area;
                    return (
                      <tr key={s.area}>
                        <td className="tabular-nums font-semibold">{s.rank}</td>
                        <td className="font-semibold">{s.area}</td>
                        {isEditing ? (
                          <>
                            <td>
                              <select className="sizing-new-input sizing-new-input-sm" value={editForm.verdict} onChange={(e) => setEditForm({ ...editForm, verdict: e.target.value })}>
                                <option value="Short List">{tc("shortlist")}</option>
                                <option value={tc("hold")}>{tc("hold")}</option>
                              </select>
                            </td>
                            <td>
                              <input className="sizing-new-input w-full" value={editForm.reason} onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })} />
                            </td>
                          </>
                        ) : (
                          <>
                            <td><span className={`status-chip ${s.verdict.includes("Short") ? "status-green" : "status-not-started"}`}>{s.verdict.includes("Short") ? tc("shortlist") : s.verdict}</span></td>
                            <td className="text-[length:var(--fs-body)] cell-truncate" title={renderProseValue(s.reason, proseT(trRoot))}>{renderProseValue(s.reason, proseT(trRoot))}</td>
                          </>
                        )}
                        <td>
                          <span className={`status-chip ${s.origin === "human" ? "status-in-progress" : "status-not-started"}`} title={s.editedBy ? t("editedByP1P2", { by: s.editedBy, date: s.editedAt?.slice(0, 10) ?? "" }) : undefined}>
                            {s.origin === "human" ? t("addPerson") : s.editedBy ? t("aiRecommendationHumanEdits") : tc("aiRecommendation")}
                          </span>
                        </td>
                        {canCurate && (
                          <td className="sizing-actions-cell">
                            {isEditing ? (
                              <span className="actions-row">
                                <button type="button" className="btn-ghost btn-sm" disabled={editSaving} onClick={() => setEditingArea(null)}>{tc("cancel")}</button>
                                <button type="button" className="btn-ghost btn-sm" disabled={editSaving || !editForm.reason.trim()} onClick={() => void saveShortlistItem(s.area, editForm.verdict, editForm.reason)}>
                                  {editSaving ? tc("saving") : tc("save")}
                                </button>
                              </span>
                            ) : (
                              <button type="button" className="btn-ghost btn-sm" onClick={() => { setEditingArea(s.area); setEditForm({ verdict: s.verdict, reason: s.reason }); }}>{tc("edit")}</button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
              {editError && <p role="alert" className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)] mt-1">{editError}</p>}
              {canCurate && (
                <div className="mt-3">
                  {!showShortlistForm ? (
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setShowShortlistForm(true)}>{t("addNewArea")}</button>
                  ) : (
                    <div className="sizing-grade-card">
                      <div className="flex flex-wrap gap-2 mb-2">
                        <input className="sizing-new-input" style={{ flex: "1 1 12rem" }} placeholder={t("areaName")} value={shortlistForm.area} onChange={(e) => setShortlistForm({ ...shortlistForm, area: e.target.value })} />
                        <select className="sizing-new-input sizing-new-input-sm" value={shortlistForm.verdict} onChange={(e) => setShortlistForm({ ...shortlistForm, verdict: e.target.value })}>
                          <option value="Short List">{tc("shortlist")}</option>
                          <option value={tc("hold")}>{tc("hold")}</option>
                        </select>
                      </div>
                      <input className="sizing-new-input w-full mb-2" placeholder={t("reason")} value={shortlistForm.reason} onChange={(e) => setShortlistForm({ ...shortlistForm, reason: e.target.value })} />
                      <div className="flex justify-end gap-2">
                        <button type="button" className="btn-ghost btn-sm" onClick={() => setShowShortlistForm(false)}>{tc("cancel")}</button>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          disabled={editSaving || !shortlistForm.area.trim() || !shortlistForm.reason.trim()}
                          onClick={() => void saveShortlistItem(shortlistForm.area.trim(), shortlistForm.verdict, shortlistForm.reason)}
                        >
                          {editSaving ? t("adding") : tc("add")}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {!opportunityId && (
                <p className="mt-2 mb-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                  {t("proceedingToS4RequiresAn")}
                </p>
              )}
            </div>
          )}</>
  );
}
