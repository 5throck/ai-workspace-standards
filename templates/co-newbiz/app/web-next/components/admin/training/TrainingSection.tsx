"use client";

// /admin/training — training demo scenario console (self-contained data
// fetching like SourceDomainsSection; the admin gate is inherited from
// app/admin/layout.tsx). Scenarios and history are readable everywhere;
// apply / reset / remove are enabled only in the training deployment profile
// and the API enforces the same guard server-side.
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { api } from "../../../lib/api.ts";
import { resolveTrainingDocLocale, trainingDocHref } from "../../../lib/training-docs.ts";
import type { TrainingApplyResult, TrainingRemoveSummary, TrainingResetResult } from "../../../lib/training/types.ts";
import type { TrainingScenarioAdmin, TrainingScenariosOverview } from "../../../lib/training/admin-ui.ts";
import { PageState } from "../../ui.tsx";
import { TrainingActionDialog } from "./TrainingActionDialog.tsx";
import { TrainingCredentialsDialog, type TrainingCredentialsData } from "./TrainingCredentialsDialog.tsx";
import { TrainingHistoryPanel } from "./TrainingHistoryPanel.tsx";
import { TrainingPlanDialog } from "./TrainingPlanDialog.tsx";
import { TrainingScenarioCard } from "./TrainingScenarioCard.tsx";
import { useApiErrorText } from "./useApiErrorText.ts";

const small = "text-[length:var(--fs-caption)]";
const muted = "text-[color:var(--muted-fg)]";

export function TrainingSection() {
  const t = useTranslations("admin.training");
  const uiLocale = useLocale();
  const docsLocale = resolveTrainingDocLocale(uiLocale);
  const errorText = useApiErrorText();

  const [data, setData] = useState<TrainingScenariosOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  const [planTarget, setPlanTarget] = useState<TrainingScenarioAdmin | null>(null);
  const [removeTarget, setRemoveTarget] = useState<TrainingScenarioAdmin | null>(null);
  const [resetTarget, setResetTarget] = useState<TrainingScenarioAdmin | null>(null);
  const [credentials, setCredentials] = useState<TrainingCredentialsData | null>(null);

  const refresh = () => setReloadKey((value) => value + 1);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadKey is an intentional refetch trigger (refresh button / post-action).
  useEffect(() => {
    let alive = true;
    api
      .get<TrainingScenariosOverview>("/api/admin/training/scenarios")
      .then((res) => {
        if (!alive) return;
        setData(res.data);
        setLoadError(null);
      })
      .catch((err) => {
        if (!alive) return;
        setLoadError(errorText(err, t("loadFailed")));
      });
    return () => {
      alive = false;
    };
  }, [reloadKey, errorText, t]);

  function onApplied(result: TrainingApplyResult) {
    setPlanTarget(null);
    setCredentials({
      mode: "apply",
      scenarioId: result.scenario_id,
      runSeq: result.run_seq,
      credentials: result.credentials,
      backupRef: result.backup_ref,
    });
    setNotice(t("plan.applyDoneNotice", { scenario: result.scenario_id, seq: result.run_seq }));
    refresh();
  }

  function onResetSuccess(result: TrainingResetResult) {
    setResetTarget(null);
    setCredentials({
      mode: "reset",
      scenarioId: result.scenario_id,
      runSeq: result.run_seq,
      credentials: result.credentials,
      backupRef: result.backup_ref,
    });
    setNotice(t("action.resetDoneNotice", { scenario: result.scenario_id, seq: result.run_seq }));
    refresh();
  }

  function onRemoveSuccess(summary: TrainingRemoveSummary) {
    setNotice(t("action.removeDoneNotice", { scenario: summary.scenario_id }));
    refresh();
  }

  if (!data && !loadError) return <PageState state="loading" rows={4} />;
  if (!data) {
    return <PageState state="error" errorText={loadError ?? t("loadFailed")} onRetry={refresh} />;
  }

  const isTrainingProfile = data.is_training_profile;

  return (
    <>
      {!isTrainingProfile && (
        <section
          role="status"
          aria-labelledby="training-profile-guard-heading"
          className="mb-3 rounded-lg border border-[color:var(--amber-border)] bg-[color:var(--amber-bg)] px-3 py-2 text-[color:var(--amber-fg)]"
        >
          <h2 id="training-profile-guard-heading" className="m-0 text-[length:var(--fs-body)]">
            {t("profile.warningTitle")}
          </h2>
          <p className={`${small} m-0 mt-1`}>{t("profile.warningBody")}</p>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className={`status-chip ${isTrainingProfile ? "status-green" : "status-amber"}`}>
          {isTrainingProfile ? t("profile.trainingBadge") : t("profile.standardBadge")}
        </span>
        <button type="button" className="btn-ghost btn-sm" onClick={refresh}>
          {t("refreshButton")}
        </button>
      </div>
      <p role="note" className={`${small} ${muted} mt-0 mb-3`}>
        {t("docsNote")} <Link href={trainingDocHref(docsLocale, "setup")}>{t("docsSetupLink")}</Link>
        {" · "}
        <Link href={trainingDocHref(docsLocale, "guidelines")}>{t("docsGuidelinesLink")}</Link>
      </p>

      {notice && (
        <p role="status" className="text-[color:var(--green-fg)]">
          {notice}
        </p>
      )}
      {loadError && (
        <p role="alert" className="text-[color:var(--red-fg)]">
          {loadError}
        </p>
      )}

      <section aria-labelledby="training-scenarios-heading" className="mb-4">
        <h2 id="training-scenarios-heading" className="m-0">
          {t("scenario.heading")}
        </h2>
        <p className={`${small} ${muted} mt-1 mb-2`}>{t("scenario.hint")}</p>
        {data.scenarios.length === 0 ? (
          <PageState state="empty" emptyText={t("scenario.empty")} />
        ) : (
          <div className="flex flex-col gap-3">
            {data.scenarios.map((scenario) => (
              <TrainingScenarioCard
                key={scenario.id}
                scenario={scenario}
                isTrainingProfile={isTrainingProfile}
                onPlan={setPlanTarget}
                onReset={setResetTarget}
                onRemove={setRemoveTarget}
              />
            ))}
          </div>
        )}
      </section>

      <TrainingHistoryPanel runs={data.recent_runs} accountsSummary={data.accounts_summary} />

      {planTarget && (
        <TrainingPlanDialog
          scenarios={data.scenarios}
          locales={data.locales}
          initialScenarioId={planTarget.id}
          onClose={() => setPlanTarget(null)}
          onApplied={onApplied}
        />
      )}
      {removeTarget && (
        <TrainingActionDialog
          mode="remove"
          scenario={removeTarget}
          onClose={() => setRemoveTarget(null)}
          onRemoveSuccess={onRemoveSuccess}
          onResetSuccess={onResetSuccess}
        />
      )}
      {resetTarget && (
        <TrainingActionDialog
          mode="reset"
          scenario={resetTarget}
          onClose={() => setResetTarget(null)}
          onRemoveSuccess={onRemoveSuccess}
          onResetSuccess={onResetSuccess}
        />
      )}
      {credentials && <TrainingCredentialsDialog data={credentials} onClose={() => setCredentials(null)} />}
    </>
  );
}
