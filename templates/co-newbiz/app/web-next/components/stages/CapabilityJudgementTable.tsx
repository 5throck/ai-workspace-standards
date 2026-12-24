"use client";

// Shared required-capability summary table (ADR-0171 / ADR-0172) for S5 and the S8 read-only summary:
// ONE line per capability (no inputs, no narrative columns): 필요 역량 (+ one chip line) | 필요도 | 보유 판정 |
// 판정 요약 (one sentence from the S5 judgement) | 확정 | 작업. Filter tabs (처리할 것 / 전체) sit above.
// On S5 the 판정 button opens CapabilityJudgementDialog, which writes to the page draft state; S8 has no
// dialog, only an "S5에서 판정" link. AI output is never a decision: confirming is a separate human act.
import type { TranslatorFn } from "../../i18n/config.ts";
import { useState } from "react";
import { ColGroup } from "../ui.tsx";
import { ClampedText } from "./ClampedText.tsx";
import { CapabilityJudgementDialog, type DialogNav } from "./CapabilityJudgementDialog.tsx";
import {
  HELD_STATUS_CHIP,
  attainabilityGradeLabel,
  gapCautions,
  heldStatusLabel,
  necessityLabel,
  type RemovedCapability,
} from "../../lib/capability-gap.ts";
import type { AttainabilityRowView, AttainabilitySummary } from "../../lib/capability-attainability.ts";
import {
  judgementFieldLabel,
  type AiMarks,
  type JudgementField,
  type JudgementProposal,
} from "../../lib/capability-judgement-ai-merge.ts";
import {
  staleChipText,
  buildJudgementDetail,
  buildJudgementSummary,
  defaultFilter,
  filterCounts,
  filterRows,
  neighborId,
  type JudgementFilter,
} from "../../lib/capability-judgement-view.ts";
import { useLocale, useTranslations } from "next-intl";

export interface AttainabilityViewData {
  opportunity_id: string | null;
  stored: boolean;
  rows: AttainabilityRowView[];
  summary: AttainabilitySummary;
  removed_capabilities?: RemovedCapability[];
  /** Stage that owns the edit surface (read-only summary route). */
  edit_at?: "S5" | "S7";
  track?: string | null;
  /** Brown Field S8 summary: the selected target (null = none selected) and the link to its S7 check. */
  selected_target?: { id: string; company_name: string } | null;
  edit_href?: string | null;
}

/** Response of POST .../capability-attainability/ai-draft (proposal only; nothing is stored). */
export interface AiDraftResponse {
  drafts: Record<string, JudgementProposal>;
  unfilled: Record<string, string>;
  source: "llm" | "synthesis";
  note: string;
  counts: {
    rows: number;
    proposed: number;
    fieldsFilled: number;
    fieldsUnfilled: number;
    kept: number;
    failedRows: number;
  };
}

/** AI proposal wiring from the S5 editor (absent on S8 / viewers: no AI button anywhere). */
export interface AiWiring {
  marks: AiMarks;
  basis: Record<string, JudgementProposal["basis"]>;
  busy: boolean;
  fetchProposals: (rowIds: string[]) => Promise<AiDraftResponse>;
  /** Record which fields of a row came from the AI (and their basis) after the dialog applied them. */
  markFields: (rowId: string, fields: JudgementField[], basis?: JudgementProposal["basis"]) => void;
}

/** Judgement-owned fields only; S3 values are never part of a draft. */
export interface JudgementDraft {
  resolution: string;
  expectedLevel: string;
  cost: string;
  months: string;
  grade: string;
  rationale: string;
  category: string;
  /** 2026-10-18 decider ask — 집행 주기 (금액 = 주기당 금액). "" = 미입력(일시불 취급). */
  period: string;
}

export const toJudgementDraft = (r: AttainabilityRowView): JudgementDraft => ({
  resolution: r.resolution ?? "",
  expectedLevel: r.expected_level,
  cost: r.closing_cost_krw_m === null ? "" : String(r.closing_cost_krw_m),
  months: r.months_to_attain === null ? "" : String(r.months_to_attain),
  grade: r.grade ?? "",
  rationale: r.rationale,
  category: r.category ?? "",
  period: r.period ?? "",
});

/** Server patch body for one dirty row: judgement-owned fields plus the S3 hash the page showed. */
export const judgementPatch = (id: string, d: JudgementDraft, s3Hash: string | undefined) => ({
  id,
  s3Hash,
  resolution: d.resolution || null,
  expectedLevel: d.expectedLevel,
  closingCostKrwM: d.cost.trim() === "" ? null : Number(d.cost),
  monthsToAttain: d.months.trim() === "" ? null : Number(d.months),
  grade: d.grade || null,
  rationale: d.rationale,
  category: d.category || null,
  spendPeriod: d.period || null,
});

const levelText = (v: string, tc: TranslatorFn) => (v.trim() === "" ? tc("undetermined") : v);

export function SummaryStrip({ s }: { s: AttainabilitySummary }) {
  const t = useTranslations("components.capabilityJudgement.table");
  const tc = useTranslations("common");
  const judged = Math.max(0, s.total - s.grades.unjudged);
  const unjudged = Math.max(0, s.grades.unjudged - s.stale);
  return (
    <>
      <p
        className="m-0 mb-2 text-[length:var(--fs-caption)]"
        role="note"
        aria-label={t("requiredCapabilitySummary")}
        data-testid="capability-summary"
      >
        {tc("judgement")} {judged}/{s.total} {t("confirmed")} {s.confirmed} ·{" "}
        {s.stale > 0 ? (
          <span className="status-chip status-amber">
            <span aria-hidden="true">!</span> {tc("rejudgeNeeded")} {s.stale}
          </span>
        ) : (
          t("zeroNeeding")
        )}{" "}
        {t("notJudged")} {unjudged}
      </p>
      {s.banner && s.bannerText && (
        <div className="legacy-model-notice mb-2" role="alert">
          <p className="legacy-model-notice-text">{s.bannerText}</p>
        </div>
      )}
    </>
  );
}

export function RemovedCapabilities({ removed }: { removed: RemovedCapability[] }) {
  const t = useTranslations("components.capabilityJudgement.table");
  const tc = useTranslations("common");
  const locale = useLocale();
  if (removed.length === 0) return null;
  return (
    <details className="mb-2">
      <summary className="cursor-pointer text-[length:var(--fs-caption)]">
        {t("deletedCapabilitiesJudgementHistory")} {removed.length}
        {tc("countUnit")}
      </summary>
      <ul className="m-0 pl-4 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
        {removed.map((x) => (
          <li key={`${x.rowId}-${x.removedAt}`}>
            {x.capability} {t("required")} {levelText(x.requiredLevel, tc)} {t("held")} {levelText(x.currentLevel, tc)}
            {t("lastJudgement")}{" "}
            {x.attainability?.grade ? attainabilityGradeLabel(x.attainability.grade, locale) : tc("unjudged")}
            {x.attainability?.confirmedBy ? t("confirmedP1", { confirmedBy: x.attainability.confirmedBy }) : ""} ·{" "}
            {x.removedAt.slice(0, 10)} {t("deletedInS3")}
            {x.removedBy})
          </li>
        ))}
      </ul>
    </details>
  );
}

// Column widths sized from real content (16px rem) at a ~1200px table (1280px viewport) — design-token-exempt: prose:
// 필요 역량 wraps (widest, remainder); 필요도 chip "! 부분 필수"; 보유 판정 chip "! 업계 리딩";
// 판정 요약 one line "인력 영입 · 중간" (ellipsis + tooltip); 확정 chip "! 재판정 필요" + "<name> · MM-DD";
// 작업 link "S5에서 판정" (must not wrap). Index 0 (name) has no minimum. Below ~960px (design-token-exempt: prose) tmin scrolls horizontally.
const COL_PCT = [42, 9, 11, 28, 10] as const;
export const COL_MIN_REM = [0, 6.5, 6.5, 10, 7] as const;
const FILTER_LABEL = (tr: TranslatorFn): Record<JudgementFilter, string> => ({
  todo: tr("components.capabilityJudgement.table.toProcess"),
  all: tr("common.all"),
});
/** S9 필요 역량 검증 판정 (capability-dd) — S8 패널은 읽기 전용 반영, 기록은 S9 탭(사람 전용). */
export interface CapabilityDdVerdictView {
  coverage: string;
  note: string;
  by: string;
  at: string;
}
// 라벨은 카탈로그 키 — 렌더 시 TranslatorFn으로 푼다.
const S9_COVERAGE_LABEL: Record<string, { label: string; cls: string }> = {
  resolved: { label: "components.capabilityJudgement.table.resolvedTargetHoldsIt", cls: "status-green" },
  partial: { label: "components.capabilityJudgement.table.partiallyResolved", cls: "status-amber" },
  unresolved: { label: "components.capabilityJudgement.table.unresolvedOwnInvestmentNeeded", cls: "status-red" },
};
const EMPTY_DIRTY: ReadonlySet<string> = new Set();

export function CapabilityJudgementTable({
  rows,
  drafts,
  editable,
  onSet,
  s3Href,
  note,
  dirty = EMPTY_DIRTY,
  judgeHref,
  judgeLabel,
  ai,
  startYearFor,
  onStartYearChange,
  s9,
  showFilter = true,
}: {
  rows: AttainabilityRowView[];
  drafts: Record<string, JudgementDraft>;
  /** True only on the S5 edit surface; S8 and viewers get no inputs and no dialog. */
  editable: boolean;
  onSet?: (id: string, patch: Partial<JudgementDraft>) => void;
  s3Href: string;
  /** S5 free-text 비고 (edited inside the dialog; saved through the S3 register route, not the judgement route). */
  note?: { value: (id: string) => string; onChange: (id: string, v: string) => void };
  /** Rows with unsaved draft changes (counted as "처리할 것"). */
  dirty?: ReadonlySet<string>;
  /** S8: where the judgement is made (S5); renders the per-row "S5에서 판정" link. */
  judgeHref?: string | null;
  /** Link text of the per-row read-only link (S5 or S7). */
  judgeLabel?: string;
  /** S5 only: AI judgement proposals (drafts in page state; a person edits, saves and confirms). */
  ai?: AiWiring;
  /** 2026-10-18 decider ask — the dialog's 시작 연차 reads/writes the cost entry's start-year override. */
  startYearFor?: (id: string) => number | null;
  onStartYearChange?: (id: string, v: number | null) => void;
  /** S9 capability-dd verdicts by register row id (2026-10-17 round 3): renders the read-only
   *  "S9 검증" column instead of a separate table — one row per capability, one home per fact. */
  s9?: Record<string, CapabilityDdVerdictView>;
  /** 2026-10-20 round 5: the S8 read-only panel hides the 처리할 것/전체 filter — nothing is
   *  "processed" in S8 (judgement lives in S5/S7/S9), so every row is shown. */
  showFilter?: boolean;
}) {
  const tr = useTranslations();
  const t = useTranslations("components.capabilityJudgement.table");
  const tc = useTranslations("common");
  const locale = useLocale();
  const canEdit = editable && !!onSet;
  const counts = filterCounts(rows, dirty);
  const judgeLabelText = judgeLabel ?? tc("judgedInS5");
  const [filter, setFilter] = useState<JudgementFilter>(() => defaultFilter(counts.todo));
  const [editingId, setEditingId] = useState<string | null>(null);
  const shown = showFilter ? filterRows(rows, filter, dirty) : rows;
  const shownIds = shown.map((x) => x.id);
  const editing = canEdit && editingId ? (rows.find((x) => x.id === editingId) ?? null) : null;
  const draftOf = (r: AttainabilityRowView) => drafts[r.id] ?? toJudgementDraft(r);

  const apply = (r: AttainabilityRowView, d: JudgementDraft, noteVal: string | undefined, nav: DialogNav) => {
    if (JSON.stringify(draftOf(r)) !== JSON.stringify(d)) onSet?.(r.id, d);
    if (note && noteVal !== undefined && noteVal !== note.value(r.id)) note.onChange(r.id, noteVal);
    setEditingId(nav === "close" ? null : neighborId(shownIds, r.id, nav === "next" ? 1 : -1));
  };

  return (
    <>
      {showFilter && (
        <div role="tablist" aria-label={t("requiredCapabilityViewFilter")} className="flex flex-wrap gap-1 mb-2">
          {(["todo", "all"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              className={filter === f ? "btn-primary btn-sm" : "btn-ghost btn-sm"}
              onClick={() => setFilter(f)}
            >
              {FILTER_LABEL(tr)[f]} ({counts[f]})
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 ? (
        <p className="text-[color:var(--muted-fg)] mb-2" data-testid="filter-empty">
          {showFilter && filter === "todo" ? t("noJudgementsToProcessCheck") : t("noMatchingRequiredCapabilities")}
        </p>
      ) : (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable
        // biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088)
        <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
          <table className="data-table mb-2 table-fixed-pct tmin-48" aria-label={t("capabilityAttainabilityTable")}>
            <caption className="sr-only">{t("capabilityAttainabilityByNecessityHeld")}</caption>
            <ColGroup widths={COL_PCT} />
            <thead>
              <tr>
                <th scope="col">{tc("requiredCapability")}</th>
                <th scope="col" style={{ minWidth: "6.5rem" }}>
                  {tc("necessity")}
                </th>
                <th scope="col" style={{ minWidth: "6.5rem" }}>
                  {tc("heldJudgement")}
                </th>
                <th scope="col" style={{ minWidth: "10rem" }}>
                  {tc("judgement")}
                </th>
                <th scope="col" style={{ minWidth: "7rem" }}>
                  {tc("actions")}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const cautions = gapCautions(
                  {
                    necessity: r.necessity,
                    requiredLevel: r.required_level,
                    currentLevel: r.current_level,
                    held: { status: r.held_status, holders: r.held_holders, evidence: r.held_evidence },
                  },
                  locale,
                ).filter((c) => c.key !== "unevaluated");
                const sentence = r.stale && !dirty.has(r.id) ? "" : buildJudgementSummary(draftOf(r));
                return (
                  <tr key={r.id}>
                    <td className="text-[length:var(--fs-caption)]">
                      <span className="font-semibold">{r.capability}</span>
                      {(r.stale || cautions.length > 0) && (
                        <div className="flex flex-wrap gap-1 mt-1" data-testid="capability-chips">
                          {r.stale && (
                            <span className="status-chip status-amber">
                              <span aria-hidden="true">!</span>{" "}
                              {r.stale_reasons?.length ? staleChipText(r) : t("s3ChangeNeeded")}
                            </span>
                          )}
                          {cautions.map((c) => (
                            <span
                              key={c.key}
                              className={`status-chip ${c.tone === "red" ? "status-red" : c.tone === "amber" ? "status-amber" : "status-not-started"}`}
                            >
                              <span aria-hidden="true">{c.tone === "red" ? "▲" : c.tone === "amber" ? "!" : "·"}</span>{" "}
                              {c.label}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="text-[length:var(--fs-caption)]">
                      {r.necessity ? (
                        <span className="status-chip status-not-started">
                          <span aria-hidden="true">●</span> {necessityLabel(r.necessity, locale)}
                        </span>
                      ) : (
                        <span className="text-[color:var(--muted-fg)]">{necessityLabel("", locale)}</span>
                      )}
                    </td>
                    <td className="text-[length:var(--fs-caption)]">
                      <span className={`status-chip ${HELD_STATUS_CHIP[r.held_status]}`}>
                        {heldStatusLabel(r.held_status, locale)}
                      </span>
                    </td>
                    <td className="text-[length:var(--fs-caption)]" data-testid="judgement-summary">
                      {(() => {
                        // 2026-10-17 round 4 (decider): 판정 요약·확정·S9 검증 were three near-duplicate
                        // columns — one 판정 cell now stacks the active bases: the S9 verification chip
                        // (when recorded), the S5/S7 judgement sentence, and the confirmation meta.
                        const v = s9?.[r.id];
                        const cov = v ? S9_COVERAGE_LABEL[v.coverage] : undefined;
                        const s9Tip = v
                          ? t("evidenceP1P2P3Judgement", { note: v.note || "—", by: v.by, date: v.at.slice(0, 10) })
                          : "";
                        return (
                          <>
                            {v && cov && (
                              <span className="block mb-1" data-testid={`capability-s9-cell-${r.id}`} title={s9Tip}>
                                <span className={`status-chip ${cov.cls}`}>
                                  <span aria-hidden="true">
                                    {v.coverage === "resolved" ? "✓" : v.coverage === "partial" ? "◐" : "▲"}
                                  </span>{" "}
                                  {tr(cov.label)}
                                </span>
                                <span className="block break-words text-[color:var(--muted-fg)]">
                                  {t("s9Record")} {v.by} · {v.at.slice(5, 10)}
                                </span>
                              </span>
                            )}
                            {sentence ? (
                              <ClampedText text={sentence} title={buildJudgementDetail(draftOf(r))} lines={1} />
                            ) : (
                              !v && <span className="text-[color:var(--muted-fg)]">{tc("unjudged")}</span>
                            )}
                            {dirty.has(r.id) && (
                              <span className="block text-[color:var(--muted-fg)]">
                                {tc("unsaved")}
                                {ai?.marks[r.id]?.length ? (
                                  <>
                                    {" "}
                                    ·{" "}
                                    <span
                                      className="status-chip status-not-started"
                                      data-testid="ai-draft-chip"
                                      title={t("aiDraftUnsavedP1A", {
                                        fields: ai.marks[r.id].map((f) => judgementFieldLabel(f, locale)).join(", "),
                                      })}
                                    >
                                      <span aria-hidden="true">✦</span> {tc("aiDraft")}
                                    </span>
                                  </>
                                ) : null}
                              </span>
                            )}
                            {r.confirmed_at && (
                              <span className="block mt-1">
                                <span className="status-chip status-green">
                                  <span aria-hidden="true">✓</span> {tc("confirmed")}
                                </span>
                                <span className="block break-words text-[color:var(--muted-fg)]">
                                  {r.confirmed_by} · {r.confirmed_at.slice(5, 10)}
                                </span>
                              </span>
                            )}
                            {!r.confirmed_at && r.stale && (
                              <span className="status-chip status-amber">
                                <span aria-hidden="true">!</span> {tc("rejudgeNeeded")}
                              </span>
                            )}
                            {!r.confirmed_at && !r.stale && r.grade && (
                              <span className="status-chip status-not-started">
                                <span aria-hidden="true">○</span> {t("item")}
                              </span>
                            )}
                          </>
                        );
                      })()}
                    </td>
                    <td className="text-[length:var(--fs-caption)]">
                      {canEdit ? (
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          aria-label={t("p1Judgement", { capability: r.capability })}
                          onClick={() => setEditingId(r.id)}
                        >
                          {tc("judgement")}
                        </button>
                      ) : judgeHref ? (
                        <a
                          href={judgeHref}
                          className="text-[color:var(--accent)] underline"
                          aria-label={`${r.capability} ${judgeLabelText}`}
                        >
                          {judgeLabelText}
                        </a>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <CapabilityJudgementDialog
          key={editing.id}
          row={editing}
          draft={draftOf(editing)}
          note={note ? note.value(editing.id) : undefined}
          s3Href={s3Href}
          startYear={startYearFor?.(editing.id) ?? null}
          onStartYearChange={(v) => onStartYearChange?.(editing.id, v)}
          hasPrev={neighborId(shownIds, editing.id, -1) !== null}
          hasNext={neighborId(shownIds, editing.id, 1) !== null}
          ai={ai}
          aiFields={ai?.marks[editing.id] ?? []}
          onAiFields={(f, b) => ai?.markFields(editing.id, f, b)}
          onApply={(d, n, nav) => apply(editing, d, n, nav)}
          onRejudge={() => onSet?.(editing.id, {})}
          onClose={() => setEditingId(null)}
        />
      )}
    </>
  );
}
