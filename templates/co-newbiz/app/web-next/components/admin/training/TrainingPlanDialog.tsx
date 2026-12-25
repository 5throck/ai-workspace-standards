"use client";

// Plan → confirm/re-auth → apply dialog for /admin/training.
// Plan is computed read-only via POST /api/admin/training/plan; apply sends the
// plan hash, typed scenario id confirmation and admin password re-auth.
// One-time credentials are never handled here — the parent opens the
// credentials dialog from the apply response and clears it when closed.
import { useLocale, useTranslations } from "next-intl";
import { TRAINING_MAX_LEARNERS, TRAINING_MIN_LEARNERS } from "../../../lib/training/limits.ts";
import { useId, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ApiError, api } from "../../../lib/api.ts";
import { pickLocalizedValue } from "../../../i18n/config.ts";
import { useModalFocus } from "../../../lib/use-modal-focus.ts";
import type { TrainingLocaleEntry, TrainingScenarioAdmin } from "../../../lib/training/admin-ui.ts";
import type { TrainingApplyResult, TrainingPlan } from "../../../lib/training/types.ts";
import { useApiErrorText } from "./useApiErrorText.ts";
import { TrainingPlanSummary } from "./TrainingPlanSummary.tsx";
import { useTrainingLabels } from "./useTrainingLabels.ts";

const small = "text-[length:var(--fs-caption)]";
const muted = "text-[color:var(--muted-fg)]";

export function TrainingPlanDialog({
  scenarios,
  locales,
  initialScenarioId,
  onClose,
  onApplied,
}: {
  scenarios: TrainingScenarioAdmin[];
  locales: TrainingLocaleEntry[];
  initialScenarioId: string;
  onClose: () => void;
  onApplied: (result: TrainingApplyResult) => void;
}) {
  const t = useTranslations("admin.training");
  const tc = useTranslations("common");
  const labels = useTrainingLabels();
  const errorText = useApiErrorText();
  const uiLocale = useLocale();
  const uid = useId().replace(/:/g, "");

  const registeredLocales = locales.filter((entry) => entry.registered).map((entry) => entry.code);
  const [scenarioId, setScenarioId] = useState(initialScenarioId);
  const [locale, setLocale] = useState(() =>
    registeredLocales.includes(uiLocale) ? uiLocale : (registeredLocales[0] ?? "ko"),
  );
  const [learnersInput, setLearnersInput] = useState("1");
  const [plan, setPlan] = useState<TrainingPlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [password, setPassword] = useState("");

  const scenario = scenarios.find((s) => s.id === scenarioId) ?? scenarios[0] ?? null;
  const isShowcase = scenario?.mode === "showcase";
  const busy = planning || applying;

  const close = () => {
    if (!busy) onClose();
  };
  const { panelRef, onKeyDown } = useModalFocus(close);

  function clearPlan() {
    setPlan(null);
    setConfirmText("");
    setPassword("");
    setPlanError(null);
    setApplyError(null);
  }

  async function computePlan() {
    if (!scenario || planning || applying) return;
    const learners = isShowcase ? 1 : Number(learnersInput);
    if (
      !isShowcase &&
      (!Number.isInteger(learners) || learners < TRAINING_MIN_LEARNERS || learners > TRAINING_MAX_LEARNERS)
    ) {
      setPlanError(t("plan.learnersHint"));
      return;
    }
    setPlanning(true);
    setPlan(null);
    setConfirmText("");
    setPassword("");
    setPlanError(null);
    setApplyError(null);
    try {
      const res = await api.post<TrainingPlan>("/api/admin/training/plan", {
        scenarioId: scenario.id,
        locale,
        learners,
      });
      setPlan(res.data);
    } catch (err) {
      setPlanError(errorText(err, t("plan.computeFailed")));
    } finally {
      setPlanning(false);
    }
  }

  async function applyPlan(e: FormEvent) {
    e.preventDefault();
    if (!plan?.allowed || applying || planning) return;
    if (confirmText !== plan.scenario_id || password.length === 0) return;
    setApplying(true);
    setApplyError(null);
    try {
      const res = await api.post<TrainingApplyResult>("/api/admin/training/apply", {
        scenarioId: plan.scenario_id,
        locale: plan.locale,
        learners: plan.learners,
        planHash: plan.plan_hash,
        confirm_scenario_id: confirmText,
        password,
      });
      setPassword("");
      setConfirmText("");
      onApplied(res.data);
    } catch (err) {
      setPassword("");
      if (err instanceof ApiError && err.code === "plan_stale") {
        setPlan(null);
      }
      setApplyError(errorText(err, t("plan.applyFailed")));
    } finally {
      setApplying(false);
    }
  }

  const confirmMismatch = plan !== null && confirmText.length > 0 && confirmText !== plan.scenario_id;
  const canApply =
    plan?.allowed === true && !planning && !applying && confirmText === plan.scenario_id && password.length > 0;
  const titleId = `${uid}-plan-title`;
  const mismatchId = `${uid}-confirm-mismatch`;
  const passwordHintId = `${uid}-password-hint`;

  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: modal-backdrop pattern shared with crud.tsx (Esc/Tab handled by useModalFocus)
    <div className="modal-backdrop" onClick={close} role="presentation" onKeyDown={onKeyDown}>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: click only stops propagation to the backdrop; keyboard handled on the backdrop */}
      <div
        ref={panelRef}
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2 id={titleId} className="m-0">
            {t("plan.title")}
          </h2>
        </div>

        <form
          className="grid gap-3 mt-2"
          aria-label={t("plan.aria")}
          noValidate
          onSubmit={(e) => {
            void applyPlan(e);
          }}
        >
          <div className="stack-form-row">
            <label htmlFor={`${uid}-scenario`}>{t("plan.scenarioField")}</label>
            <select
              id={`${uid}-scenario`}
              className="sizing-new-input"
              value={scenarioId}
              disabled={busy}
              onChange={(e) => {
                setScenarioId(e.target.value);
                setLearnersInput("1");
                clearPlan();
              }}
            >
              {scenarios.map((item) => (
                <option key={item.id} value={item.id}>
                  {labels.track(item.track)} · {pickLocalizedValue(uiLocale, { ...item.title }) ?? item.title.ko} (
                  {item.id})
                </option>
              ))}
            </select>
          </div>

          <div className="stack-form-row">
            <label htmlFor={`${uid}-locale`}>{t("plan.localeField")}</label>
            <select
              id={`${uid}-locale`}
              className="sizing-new-input"
              value={locale}
              disabled={busy}
              onChange={(e) => {
                setLocale(e.target.value);
                clearPlan();
              }}
            >
              {locales.map((entry) => (
                <option key={entry.code} value={entry.code}>
                  {labels.locale(entry.code)}
                  {entry.registered ? "" : ` (${t("scenario.localeMissing")})`}
                </option>
              ))}
            </select>
          </div>

          <div className="stack-form-row">
            <label htmlFor={`${uid}-learners`}>{t("plan.learnersField")}</label>
            <input
              id={`${uid}-learners`}
              className="sizing-new-input"
              type="number"
              min={TRAINING_MIN_LEARNERS}
              max={TRAINING_MAX_LEARNERS}
              step={1}
              inputMode="numeric"
              value={isShowcase ? "1" : learnersInput}
              disabled={busy || isShowcase}
              aria-describedby={`${uid}-learners-hint`}
              onChange={(e) => {
                setLearnersInput(e.target.value);
                clearPlan();
              }}
            />
            <p id={`${uid}-learners-hint`} className={`${small} ${muted} m-0`}>
              {isShowcase ? t("plan.learnersShowcaseHint") : t("plan.learnersHint")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn-primary btn-sm"
              disabled={busy || !scenario}
              onClick={() => void computePlan()}
            >
              {planning ? t("plan.computing") : t("plan.computeButton")}
            </button>
            <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={close}>
              {tc("cancel")}
            </button>
          </div>

          {planError && (
            <p role="alert" className="m-0 text-[length:var(--fs-body)] text-[color:var(--red-fg)]">
              {planError}
            </p>
          )}

          {plan && (
            <div className="grid gap-3 mt-1">
              <TrainingPlanSummary plan={plan} uid={uid} />

              <section aria-labelledby={`${uid}-apply-heading`} className="grid gap-2">
                <h3 id={`${uid}-apply-heading`} className="m-0">
                  {t("plan.applyHeading")}
                </h3>
                {applyError && (
                  <p role="alert" className="m-0 text-[length:var(--fs-body)] text-[color:var(--red-fg)]">
                    {applyError}
                  </p>
                )}
                <div className="stack-form-row">
                  <label htmlFor={`${uid}-confirm`}>{t("confirm.scenarioLabel", { id: plan.scenario_id })}</label>
                  <input
                    id={`${uid}-confirm`}
                    name="confirm_scenario_id"
                    className="sizing-new-input"
                    autoComplete="off"
                    spellCheck={false}
                    value={confirmText}
                    disabled={applying || !plan.allowed}
                    aria-invalid={confirmMismatch}
                    aria-describedby={confirmMismatch ? mismatchId : undefined}
                    onChange={(e) => setConfirmText(e.target.value)}
                  />
                  {confirmMismatch && (
                    <p id={mismatchId} className="m-0 text-[length:var(--fs-caption)] text-[color:var(--red-fg)]">
                      {t("confirm.mismatch")}
                    </p>
                  )}
                </div>
                <div className="stack-form-row">
                  <label htmlFor={`${uid}-password`}>{t("confirm.passwordField")}</label>
                  <input
                    id={`${uid}-password`}
                    name="password"
                    type="password"
                    className="sizing-new-input"
                    autoComplete="current-password"
                    value={password}
                    disabled={applying || !plan.allowed}
                    aria-describedby={passwordHintId}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <p id={passwordHintId} className={`${small} ${muted} m-0`}>
                    {t("confirm.passwordHint")}
                  </p>
                </div>
              </section>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 mt-2">
            <button type="button" className="btn-ghost" disabled={applying} onClick={close}>
              {tc("cancel")}
            </button>
            <button type="submit" className="btn-primary" disabled={!canApply}>
              {applying ? t("plan.applying") : t("plan.applyButton")}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
