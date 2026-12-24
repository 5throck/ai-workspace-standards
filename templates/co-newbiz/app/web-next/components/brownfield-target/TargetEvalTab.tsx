"use client";

// Split from app/brownfield/targets/[targetId]/page.tsx (Wave U-3 decomposition).
// 2026-10-20 decider: verdict/weight edits are LOCAL until the person presses the category's
// 저장 button (explicit save instead of save-on-change); the score chip shows judged/total items.
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { isFinancialDataRef, parseRubric, rubricFields } from "../../lib/brownfield-financial-rubric.ts";
import { AcceptRuleDialog, EvalAiBar } from "./TargetEvalParts.tsx";
import { OriginBadge } from "./OriginBadge.tsx";
import { EVAL_CATEGORY_KEY, VERDICT_KEY, EVAL_VERDICTS } from "./constants.ts";
import type { TargetDetailViewState } from "./useTargetActions.ts";
import type { EvalItem, EvalCategoryScore } from "./types.ts";

export function TargetEvalTab({
  ctx,
  evalItems,
  scores,
  scoreChip,
}: {
  ctx: TargetDetailViewState;
  evalItems: EvalItem[];
  scores: Record<"financial" | "technical", EvalCategoryScore> & { combined: number | null };
  scoreChip: (score: number | null) => string;
}) {
  const t = useTranslations("components.brownfieldTarget.evalTab");
  const tk = useTranslations("components.brownfieldTarget.constants");
  const tc = useTranslations("common");
  const ta = useTranslations("stages.s67.aiEval");
  const locale = useLocale();
  const {
    profileTab,
    canAct,
    rubricOpen,
    setRubricOpen,
    evalBusy,
    rubricBusy,
    newCriterionLabel,
    setNewCriterionLabel,
    acceptRuleVerdicts,
    setEvalWeight,
    setEvalVerdict,
    removeEvalCriterion,
    saveRubric,
    addEvalCriterion,
  } = ctx;
  // ADR-0200 Q7: the separate non-persisted "AI 초안" is retired; AI 평가 starts a single-candidate run (target_ids:[id]) with the
  // same dialog, hook and progress panel as the S6 longlist. Results are applied straight to the item verdicts.
  const [acceptCat, setAcceptCat] = useState<"financial" | "technical" | null>(null);
  const unreviewedTotal = (scores.financial.unreviewed ?? 0) + (scores.technical.unreviewed ?? 0);
  type EvalStatusValue = "pending" | "pass" | "partial" | "fail" | "na" | "waived";
  // `accept`: the 확인 toggle — saves the CURRENT status as a human verdict (the server keeps note / evidence / version link).
  type PendingEdit = { status?: EvalStatusValue; weight?: number; accept?: boolean };
  const [pending, setPending] = useState<Record<string, PendingEdit>>({});
  const [savingCat, setSavingCat] = useState<"financial" | "technical" | null>(null);
  const editPending = (id: string, patch: PendingEdit) =>
    setPending((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  const discardCategory = (ids: string[]) =>
    setPending((prev) => {
      const next = { ...prev };
      for (const id of ids) delete next[id];
      return next;
    });
  async function saveCategory(cat: "financial" | "technical", items: EvalItem[]) {
    const targets = items.filter((it) => pending[it.id]);
    if (targets.length === 0) return;
    setSavingCat(cat);
    try {
      for (const it of targets) {
        const p = pending[it.id];
        if (p.weight !== undefined && p.weight > 0 && p.weight !== it.weight) await setEvalWeight(it.id, p.weight);
        const current = it.state?.status ?? "pending";
        if (p.accept || (p.status !== undefined && p.status !== current))
          await setEvalVerdict(it.id, p.status ?? current);
      }
      discardCategory(targets.map((t) => t.id));
    } finally {
      setSavingCat(null);
    }
  }
  return (
    <>
      {profileTab === "eval" && (
        <div className="mt-3">
          <EvalAiBar ctx={ctx} unreviewedTotal={unreviewedTotal} />
          {(["financial", "technical"] as const).map((cat) => {
            const items = evalItems.filter((it) => it.category === cat);
            const catScore = scores[cat];
            const judgedCount = items.filter((it) =>
              ["pass", "partial", "fail"].includes(it.state?.status ?? "pending"),
            ).length;
            const countedTotal = items.filter((it) => !["na", "waived"].includes(it.state?.status ?? "pending")).length;
            const catPending = items.filter((it) => pending[it.id]);
            const ruleItems = items.filter(
              (it) => it.state?.verdict_source === "auto_rule" && it.state.status !== "pending",
            );
            return (
              <div key={cat} className="card mb-3">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h4 className="text-[length:var(--fs-body)] mb-0">{tk(EVAL_CATEGORY_KEY[cat])}</h4>
                  <span className="flex flex-wrap items-center gap-1">
                    {(catScore.unreviewed ?? 0) > 0 && (
                      <span className="status-chip status-amber" data-testid={`eval-unreviewed-${cat}`}>
                        <span aria-hidden="true">◔ </span>
                        {ta("unreviewed", { n: catScore.unreviewed ?? 0 })}
                      </span>
                    )}
                    <span
                      className={scoreChip(catScore.score)}
                      title={t("scoreChipTitle")}
                      data-testid={`eval-score-${cat}`}
                    >
                      {catScore.score == null ? t("scorePending") : t("scoreOf100", { score: catScore.score })}
                      <span className="ml-1 font-normal">
                        {t("judgedCountLabel", { judged: judgedCount, total: countedTotal })}
                      </span>
                    </span>
                  </span>
                </div>
                {canAct && (cat === "financial" || ruleItems.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1 mb-2">
                    {cat === "financial" && (
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        aria-expanded={rubricOpen}
                        title={t("rubricTitle")}
                        onClick={() => setRubricOpen(!rubricOpen)}
                      >
                        {rubricOpen ? t("thresholdClose") : t("thresholdEdit")}
                      </button>
                    )}
                    {ruleItems.length > 0 && (
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        data-testid={`eval-accept-rule-${cat}`}
                        disabled={evalBusy !== null || savingCat !== null}
                        onClick={() => setAcceptCat(cat)}
                      >
                        {ta("acceptAllRule", { n: ruleItems.length })}
                      </button>
                    )}
                  </div>
                )}
                {catScore.totalWeight > catScore.scoredWeight && (
                  <p className="mb-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                    {t("unscoredWeights", {
                      remaining: catScore.totalWeight - catScore.scoredWeight,
                      total: catScore.totalWeight,
                    })}
                  </p>
                )}
                {items.length === 0 ? (
                  <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
                    {cat === "technical" ? t("emptyTechnical") : t("emptyFinancial")}
                  </p>
                ) : (
                  <ul className="sizing-note-list mb-2" style={{ fontSize: "0.88rem" }}>
                    {items.map((it) => {
                      const src = it.state?.verdict_source ?? "human";
                      const reviewable = canAct && src !== "human" && (it.state?.status ?? "pending") !== "pending";
                      return (
                        <li key={it.id} className="flex flex-wrap items-start gap-2">
                          <span className="shrink-0" style={{ minWidth: "5.5rem" }}>
                            {(it.state?.status ?? "pending") !== "pending" && (
                              <OriginBadge source={src} assessedBy={it.state?.assessed_by ?? null} />
                            )}
                          </span>
                          <span className="flex-1 min-w-[14rem]">
                            {it.label}
                            {it.description && (
                              <span className="block text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                                {it.description}
                              </span>
                            )}
                          </span>
                          {it.is_mandatory === 1 && (
                            <span className="status-chip status-amber">
                              {it.source === "seeded" ? t("seededMandatory") : t("mandatory")}
                            </span>
                          )}
                          {!canAct ? (
                            <span
                              className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
                              title={t("weightTitle")}
                            >
                              {t("weightLabel", { weight: it.weight })}
                            </span>
                          ) : (
                            <label
                              className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] flex items-center gap-1"
                              title={t("weightTitle")}
                            >
                              {t("weightWord")}
                              <input
                                type="number"
                                min={1}
                                step={1}
                                aria-label={t("weightAria", { label: it.label })}
                                value={pending[it.id]?.weight ?? it.weight}
                                disabled={evalBusy === it.id || savingCat !== null}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (Number.isFinite(v)) editPending(it.id, { weight: v });
                                }}
                                className="sizing-new-input sizing-new-input-sm"
                                style={{ width: "4rem" }}
                              />
                            </label>
                          )}
                          {!canAct ? (
                            <span className="status-chip status-not-started">
                              <span className="sr-only">{t("verdictAria", { label: it.label })}: </span>
                              {tk(VERDICT_KEY[it.state?.status ?? "pending"] ?? "verdictPending")}
                            </span>
                          ) : (
                            <select
                              aria-label={t("verdictAria", { label: it.label })}
                              value={pending[it.id]?.status ?? it.state?.status ?? "pending"}
                              disabled={evalBusy === it.id || savingCat !== null}
                              onChange={(e) => {
                                const v = e.target.value as EvalStatusValue;
                                // local until the category 저장 button; saving any status makes the verdict a human one
                                editPending(it.id, { status: v });
                              }}
                              className={`sizing-new-input sizing-new-input-sm${pending[it.id]?.status !== undefined ? " ring-1" : ""}`}
                            >
                              <option value="pending">{tk("verdictPending")}</option>
                              {EVAL_VERDICTS.map((v) => (
                                <option key={v} value={v}>
                                  {tk(VERDICT_KEY[v])}
                                </option>
                              ))}
                            </select>
                          )}
                          {canAct && it.is_deletable === 1 && (
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              disabled={evalBusy === it.id}
                              title={t("deleteItemTitle")}
                              onClick={() => void removeEvalCriterion(it.id)}
                            >
                              ✕
                            </button>
                          )}
                          {reviewable && (
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              aria-pressed={!!pending[it.id]?.accept}
                              aria-label={ta("acceptOneLabel", { item: it.label })}
                              disabled={evalBusy === it.id || savingCat !== null}
                              onClick={() => editPending(it.id, { accept: !pending[it.id]?.accept })}
                            >
                              {pending[it.id]?.accept ? ta("acceptStaged") : ta("acceptOne")}
                            </button>
                          )}
                          {rubricOpen &&
                            it.category === "financial" &&
                            it.source === "builtin" &&
                            isFinancialDataRef(it.data_ref) &&
                            (() => {
                              const rubric = parseRubric(it.data_ref, it.rubric_json);
                              return (
                                <div
                                  key={`${it.id}:${it.rubric_json ?? "default"}`}
                                  className="w-full mt-1 flex flex-wrap items-center gap-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
                                >
                                  <span>{t("thresholdPrefix")}</span>
                                  {rubricFields(it.data_ref, locale).map((f) => (
                                    <label key={f.key} className="flex items-center gap-1" title={f.hint}>
                                      {f.label}
                                      <input
                                        type="number"
                                        min={f.min}
                                        max={f.max}
                                        step={f.step}
                                        defaultValue={rubric[f.key]}
                                        disabled={rubricBusy === it.id}
                                        onBlur={(e) => {
                                          const v = Number(e.target.value);
                                          if (Number.isFinite(v) && v >= f.min && v <= f.max && v !== rubric[f.key])
                                            void saveRubric(it.id, { [f.key]: v });
                                        }}
                                        className="sizing-new-input sizing-new-input-sm"
                                        style={{ width: "5rem" }}
                                        aria-label={`${it.label} ${f.label}`}
                                      />
                                      {f.unit}
                                    </label>
                                  ))}
                                </div>
                              );
                            })()}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {/* 2026-10-20 decider: the per-target 필요 역량 점검 (judgement table with 처리할 것/전체)
                      left S7 — at S6/S7 the technical evaluation is the criteria above, scored from the
                      candidates' three-year disclosures, AI profile and web search; whether the chosen
                      target actually closes the S3 gaps is verified in S9 (capability-dd). S7 and S9
                      are not linked. */}
                {canAct && (
                  <div className="flex items-center gap-1">
                    <input
                      aria-label={t("addItemAria", { category: tk(EVAL_CATEGORY_KEY[cat]) })}
                      placeholder={t("addItemPlaceholder")}
                      value={newCriterionLabel[cat] ?? ""}
                      onChange={(e) => setNewCriterionLabel((prev) => ({ ...prev, [cat]: e.target.value }))}
                      className="sizing-new-input sizing-new-input-sm"
                      style={{ flex: "1 1 12rem" }}
                    />
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      disabled={evalBusy === cat || !(newCriterionLabel[cat] ?? "").trim()}
                      onClick={() => void addEvalCriterion(cat)}
                    >
                      {tc("add")}
                    </button>
                  </div>
                )}
                {/* 2026-10-20 decider: explicit save lives at the BOTTOM-RIGHT of the category, after the items. */}
                {canAct && (
                  <div
                    className="flex flex-wrap items-center justify-end gap-1 mt-2"
                    data-testid={`eval-save-bar-${cat}`}
                  >
                    {catPending.length > 0 && (
                      <>
                        <span className="status-chip status-amber">
                          {t("pendingChanges", { count: catPending.length })}
                        </span>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => discardCategory(catPending.map((it) => it.id))}
                        >
                          {t("discardChanges")}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="btn-premium btn-sm"
                      disabled={catPending.length === 0 || savingCat !== null}
                      onClick={() => void saveCategory(cat, items)}
                      data-testid={`eval-save-${cat}`}
                    >
                      {savingCat === cat
                        ? t("savingEllipsis")
                        : t("saveCategoryButton", { category: tk(EVAL_CATEGORY_KEY[cat]) })}
                      {catPending.length > 0 ? t("saveCategoryCountSuffix", { count: catPending.length }) : ""}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {acceptCat && (
        <AcceptRuleDialog
          category={acceptCat}
          items={evalItems}
          busy={evalBusy !== null}
          onClose={() => setAcceptCat(null)}
          onConfirm={() => {
            const c = acceptCat;
            setAcceptCat(null);
            void acceptRuleVerdicts(c);
          }}
        />
      )}
    </>
  );
}
