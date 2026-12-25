"use client";

// Split from components/stages/SynergyStage.tsx (Wave U-3 decomposition); behavior unchanged.
import { useState } from "react";
import { api } from "../../../lib/api.ts";
import type { SynergyResultState } from "./useSynergyResult.ts";
import type { SynergyPayload } from "./types.ts";
import { ColGroup } from "../../ui.tsx";
import { ExpandableCell } from "./ExpandableCell.tsx";
import { formatRange, mergeMarketSummaries } from "../../../lib/synergy-market-summary.ts";
import { useTranslations } from "next-intl";
import { renderTextMarkers } from "../../../lib/localization/prose-ui.ts";
import { LocalizedContentStatus } from "../../LocalizedContentStatus.tsx";

// 시너지 영역 6열 — 근거·기회·위험이 긴 문단 열.
// 필요 역량 수준 8열 — 필요 역량·서술 열이 넓고 선택 열은 좁게.
const SYNERGY_AREA_COL_PCT = [14, 10, 30, 20, 16, 10] as const;

export function SynergyLinkageTab({ ctx, p }: { ctx: SynergyResultState; p: SynergyPayload }) {
  const t = useTranslations("stages.s3.synergyLinkageTab");
  const tc = useTranslations("common");
  const tr = useTranslations();
  const {
    tab,
    canCurate,
    showLinkageForm,
    setShowLinkageForm,
    linkageForm,
    setLinkageForm,
    linkageError,
    setLinkageError,
    linkageSaving,
    addLinkageItem,
    opportunityId,
    inProgress,
    onRerun,
  } = ctx;
  const mergedMarkets = mergeMarketSummaries(p.marketLinkage.marketSummaries);
  // ADR-0182 Phase 4 — AI 영역 제안(초안). 서버가 무엇도 쓰지 않고 제안만
  // 돌려주며, 추가 폼 프리필과 저장은 전부 사람의 행위다(경계 #2).
  const [aiAreasBusy, setAiAreasBusy] = useState(false);
  const [aiAreas, setAiAreas] = useState<Array<{
    area: string;
    synergyType: string;
    rationale: string;
    opportunity: string;
    risk: string;
  }> | null>(null);
  const [aiAreasNote, setAiAreasNote] = useState<string | null>(null);
  const [aiAreasError, setAiAreasError] = useState<string | null>(null);
  async function proposeAreas() {
    if (!opportunityId || aiAreasBusy) return;
    setAiAreasBusy(true);
    setAiAreasError(null);
    setAiAreasNote(null);
    try {
      const r = await api.post<{
        suggestedAreas: Array<{
          area: string;
          synergyType: string;
          rationale: string;
          opportunity: string;
          risk: string;
        }> | null;
        note: string | null;
      }>("/api/synergy/ai-areas", { opportunityId, exclude: p.marketLinkage.synergyAreas.map((a) => a.area) });
      setAiAreas(r.data.suggestedAreas);
      setAiAreasNote(r.data.note);
    } catch (err) {
      setAiAreasError(err instanceof Error ? err.message : t("aiAreaProposalFailed"));
    } finally {
      setAiAreasBusy(false);
    }
  }
  return (
    <>
      {tab === "linkage" && (
        <div className="text-[length:var(--fs-body)]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
            <h3 className="sizing-step-title text-[length:var(--fs-body)] mb-0">{t("s1S2LinkageSynergyAreas")}</h3>
            {/* ADR-0182 — 재분석은 이 흐름의 시작(연계 탭)에서만 노출한다.
                    AI 재도출임을 라벨에 드러내고, 범위 문구는 아래 줄에 분리해
                    읽게 한다(2026-10-18 사용자 리포트). */}
            {canCurate && (
              <button
                type="button"
                className="btn-ghost btn-sm"
                disabled={inProgress}
                title={t("theAiTheFiveSteps")}
                onClick={onRerun}
              >
                {inProgress ? (
                  t("inProgress")
                ) : (
                  <>
                    <span aria-hidden="true">🤖</span> {t("ai")}
                  </>
                )}
              </button>
            )}
          </div>
          {canCurate && (
            <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
              {t("linkageSynergyAreasKeyReview")}
            </p>
          )}
          <div className="mb-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
            <span>{t("linkedMarket")}</span>{" "}
            {mergedMarkets.length === 0 ? (
              t("none")
            ) : (
              <ul className="inline-flex flex-wrap gap-x-3 gap-y-1 m-0 p-0 list-none align-top">
                {mergedMarkets.map((m) => {
                  const gap = formatRange(m.gapMin, m.gapMax, true);
                  return (
                    <li key={m.industry}>
                      {m.industry} (CAGR {formatRange(m.cagrMin, m.cagrMax) ?? "?"}%
                      {gap !== null ? t("gapP1P2", { sign: "", gap: gap }) : ""})
                      {m.gapOutlier && (
                        <span className="status-chip status-warn ml-1" title={t("gapOutlierNote")}>
                          <span aria-hidden="true">⚠</span> {t("gapOutlier")}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable */}
          {/* biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088) */}
          <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
            <table className="data-table table-fixed-pct tmin-64" aria-label={t("synergyArea")}>
              <caption className="sr-only">{t("synergyArea2")}</caption>
              <ColGroup widths={SYNERGY_AREA_COL_PCT} />
              <thead>
                <tr>
                  <th scope="col" className="col-label">
                    {t("area")}
                  </th>
                  <th scope="col" className="col-type">
                    {t("type")}
                  </th>
                  <th scope="col" className="col-text">
                    {tc("evidence")}
                  </th>
                  <th scope="col" className="col-text">
                    {t("opportunity")}
                  </th>
                  <th scope="col" className="col-text">
                    {t("risk")}
                  </th>
                  <th scope="col" className="col-type">
                    {tc("source")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {p.marketLinkage.synergyAreas.map((a) => (
                  <tr key={a.area}>
                    <td className="font-semibold col-label">{a.area}</td>
                    <td className="text-[length:var(--fs-caption)] col-type">{a.synergyType}</td>
                    <td className="text-[length:var(--fs-body)] col-text">
                      <ExpandableCell>
                        {renderTextMarkers(a.rationale, tr)}
                        {a.sources.length > 0 && (
                          <span className="text-[color:var(--muted-fg)]">
                            {" "}
                            {t("source")} {a.sources.join(", ")})
                          </span>
                        )}
                      </ExpandableCell>
                      <LocalizedContentStatus localization={a._localization ?? null} />
                    </td>
                    <td className="text-[length:var(--fs-body)] col-text">
                      <ExpandableCell>{a.opportunity}</ExpandableCell>
                    </td>
                    <td className="text-[length:var(--fs-body)] col-text">
                      <ExpandableCell>{a.risk}</ExpandableCell>
                    </td>
                    <td className="col-type">
                      <span
                        className={`status-chip ${a.origin === "human" ? "status-in-progress" : "status-not-started"}`}
                      >
                        {a.origin === "human" ? t("addPerson") : tc("aiRecommendation")}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canCurate && opportunityId && (
            <div className="mt-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  disabled={aiAreasBusy}
                  onClick={() => void proposeAreas()}
                >
                  {aiAreasBusy ? t("generatingProposal") : aiAreas ? t("aiAreas") : t("aiAreaProposal")}
                </button>
                <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                  {t("newSynergyAreaDraftsExcluding")}
                </span>
              </div>
              {aiAreasError && (
                <p role="alert" className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)] mt-1 mb-0">
                  {aiAreasError}
                </p>
              )}
              {aiAreasNote && (
                <p role="status" className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-1 mb-0">
                  {aiAreasNote}
                </p>
              )}
              {aiAreas && aiAreas.length > 0 && (
                <ul className="sizing-note-list mt-2" aria-label={t("aiAreaProposalDraft")}>
                  {aiAreas.map((a) => (
                    <li key={a.area}>
                      <span className="status-chip status-in-progress">
                        <span aria-hidden="true">✦</span> {tc("aiDraft")}
                      </span>{" "}
                      <strong>{a.area}</strong> <span className="text-[color:var(--muted-fg)]">({a.synergyType})</span>
                      <span className="block text-[color:var(--muted-fg)]">{renderTextMarkers(a.rationale, tr)}</span>
                      {a.opportunity && (
                        <span className="block text-[color:var(--muted-fg)]">
                          {t("opportunity2")} {a.opportunity}
                        </span>
                      )}
                      {a.risk && (
                        <span className="block text-[color:var(--muted-fg)]">
                          {t("risk2")} {a.risk}
                        </span>
                      )}
                      <span className="block mt-1">
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => {
                            setShowLinkageForm(true);
                            setLinkageForm({
                              area: a.area,
                              synergyType: a.synergyType,
                              rationale: a.rationale,
                              opportunity: a.opportunity,
                              risk: a.risk,
                            });
                          }}
                        >
                          {t("loadIntoTheAddForm")}
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {canCurate && (
            <div className="mt-3">
              {!showLinkageForm ? (
                <button type="button" className="btn-ghost btn-sm" onClick={() => setShowLinkageForm(true)}>
                  {t("addNewArea")}
                </button>
              ) : (
                <div className="sizing-grade-card">
                  <div className="flex flex-wrap gap-2 mb-2">
                    <input
                      className="sizing-new-input"
                      style={{ flex: "1 1 12rem" }}
                      placeholder={t("areaName")}
                      value={linkageForm.area}
                      onChange={(e) => setLinkageForm({ ...linkageForm, area: e.target.value })}
                    />
                    <input
                      className="sizing-new-input"
                      style={{ flex: "1 1 10rem" }}
                      placeholder={t("typeEGRevenueSynergy")}
                      value={linkageForm.synergyType}
                      onChange={(e) => setLinkageForm({ ...linkageForm, synergyType: e.target.value })}
                    />
                  </div>
                  <textarea
                    className="sizing-new-input w-full mb-2"
                    rows={2}
                    placeholder={tc("evidenceAsterisk")}
                    value={linkageForm.rationale}
                    onChange={(e) => setLinkageForm({ ...linkageForm, rationale: e.target.value })}
                  />
                  <div className="flex flex-wrap gap-2 mb-2">
                    <input
                      className="sizing-new-input"
                      style={{ flex: "1 1 12rem" }}
                      placeholder={t("opportunityOptional")}
                      value={linkageForm.opportunity}
                      onChange={(e) => setLinkageForm({ ...linkageForm, opportunity: e.target.value })}
                    />
                    <input
                      className="sizing-new-input"
                      style={{ flex: "1 1 12rem" }}
                      placeholder={t("riskOptional")}
                      value={linkageForm.risk}
                      onChange={(e) => setLinkageForm({ ...linkageForm, risk: e.target.value })}
                    />
                  </div>
                  {linkageError && (
                    <p role="alert" className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)] mb-2">
                      {linkageError}
                    </p>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() => {
                        setShowLinkageForm(false);
                        setLinkageError(null);
                      }}
                    >
                      {tc("cancel")}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      disabled={
                        linkageSaving ||
                        !linkageForm.area.trim() ||
                        !linkageForm.synergyType.trim() ||
                        !linkageForm.rationale.trim()
                      }
                      onClick={() => void addLinkageItem()}
                    >
                      {linkageSaving ? t("adding") : tc("add")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 필요 역량 수준 레지스터는 ADR-0181(2026-10-18)에서 독립 탭(capability)으로 승격 — SynergyCapabilityTab */}
        </div>
      )}
    </>
  );
}
