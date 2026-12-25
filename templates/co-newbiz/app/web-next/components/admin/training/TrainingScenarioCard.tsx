"use client";

// One scenario card on /admin/training: catalog metadata, active/latest run
// status, locales and card actions (plan preview, reset, remove).
import { useLocale, useTranslations } from "next-intl";
import { pickLocalizedValue } from "../../../i18n/config.ts";
import { formatDateTime } from "../../../lib/format.ts";
import {
  type TrainingScenarioAdmin,
  parseRunCounts,
  parseRunRetained,
  scenarioStatus,
} from "../../../lib/training/admin-ui.ts";
import type { LocalizedText } from "../../../lib/training/types.ts";
import { useTrainingLabels } from "./useTrainingLabels.ts";

const small = "text-[length:var(--fs-caption)]";
const muted = "text-[color:var(--muted-fg)]";

function localizedText(text: LocalizedText, locale: string): string {
  return pickLocalizedValue(locale, { ...text }) ?? text.ko;
}

export function TrainingScenarioCard({
  scenario,
  isTrainingProfile,
  onPlan,
  onReset,
  onRemove,
}: {
  scenario: TrainingScenarioAdmin;
  isTrainingProfile: boolean;
  onPlan: (scenario: TrainingScenarioAdmin) => void;
  onReset: (scenario: TrainingScenarioAdmin) => void;
  onRemove: (scenario: TrainingScenarioAdmin) => void;
}) {
  const t = useTranslations("admin.training");
  const labels = useTrainingLabels();
  const locale = useLocale();
  const status = scenarioStatus(scenario);
  const activeRun = scenario.active_run;
  const removedRun = !activeRun && scenario.latest_run?.status === "removed" ? scenario.latest_run : null;
  const shownRun = activeRun ?? removedRun;
  const counts = parseRunCounts(shownRun?.counts_json);
  const retained = parseRunRetained(removedRun?.retained_json);
  const titleId = `training-scenario-${scenario.id}`;
  const title = localizedText(scenario.title, locale);
  const description = localizedText(scenario.description, locale);

  const localeOrder = ["ko", "en", "ja"];
  const localeCodes = Object.keys(scenario.locales).sort((a, b) => {
    const ia = localeOrder.indexOf(a);
    const ib = localeOrder.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
  });

  function localeState(value: string | null): string {
    if (!value) return t("scenario.localeMissing");
    if (value === "retired") return t("scenario.localeRetired");
    if (value === "active") return t("scenario.localeRegistered");
    return t("scenario.localePreview");
  }

  const statusChipClass = status === "active" ? "status-green" : status === "removed" ? "status-amber" : "";
  const statusLabel =
    status === "active"
      ? t("scenario.statusActive")
      : status === "removed"
        ? t("scenario.statusRemoved")
        : t("scenario.statusNever");

  return (
    <article className="card" aria-labelledby={titleId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={titleId} className="m-0">
            {title} <code className={`font-mono ${small} ${muted}`}>{scenario.id}</code>
          </h3>
          <div className="flex flex-wrap items-center gap-1 mt-1">
            <span className="status-chip">{labels.track(scenario.track)}</span>
            <span className="status-chip">{labels.mode(scenario.mode)}</span>
            <span className={`status-chip ${statusChipClass}`}>{statusLabel}</span>
            {scenario.catalog_outdated && (
              <span className="status-chip status-amber">{t("scenario.catalogOutdated")}</span>
            )}
          </div>
        </div>
        <span className={`${small} ${muted} whitespace-nowrap`}>
          {t("scenario.versionLabel", { version: scenario.version })}
        </span>
      </div>

      <p className="mt-2 mb-2">{description}</p>

      <div className="grid gap-1">
        {activeRun && (
          <div>
            <div className="font-semibold">
              {t("scenario.activeRunLabel")} · {t("scenario.runSeq", { seq: activeRun.run_seq })}
            </div>
            <div className={small}>
              {t("scenario.appliedMeta", {
                by: activeRun.applied_by,
                at: formatDateTime(activeRun.applied_at, locale),
              })}
            </div>
          </div>
        )}
        {removedRun && (
          <div>
            <div className="font-semibold">
              {t("scenario.latestRunLabel")} · {t("scenario.runSeq", { seq: removedRun.run_seq })}
            </div>
            <div className={small}>
              {t("scenario.appliedMeta", {
                by: removedRun.applied_by,
                at: formatDateTime(removedRun.applied_at, locale),
              })}
            </div>
            {removedRun.removed_by && removedRun.removed_at && (
              <div className={small}>
                {t("scenario.removedMeta", {
                  by: removedRun.removed_by,
                  at: formatDateTime(removedRun.removed_at, locale),
                })}
              </div>
            )}
          </div>
        )}
        {counts && (
          <div className={`${small} ${muted}`}>
            {t("scenario.countsLabel", {
              total: counts.rows_total,
              accountsCreated: counts.accounts_created,
              accountsReset: counts.accounts_reset,
            })}
          </div>
        )}
        {retained && (
          <div className={`${small} ${muted}`}>
            {t("scenario.retainedLabel", {
              immutable: retained.immutable_total,
              revoked: retained.revoked_total,
            })}
          </div>
        )}
        {shownRun?.backup_ref && (
          <div className={`${small} ${muted} min-w-0 break-all`}>
            {t("scenario.backupRefLabel")}: <code className="font-mono">{shownRun.backup_ref}</code>
          </div>
        )}
        {!shownRun && <div className={`${small} ${muted}`}>{t("scenario.neverAppliedDetail")}</div>}
      </div>

      <div className={`${small} mt-2 flex flex-wrap items-center gap-1`}>
        <span className={muted}>{t("scenario.localesLabel")}:</span>
        {localeCodes.map((code) => (
          <span key={code} className="status-chip">
            {labels.locale(code)}: {localeState(scenario.locales[code] ?? null)}
          </span>
        ))}
      </div>

      {activeRun && (
        <div className="mt-2">
          {scenario.accounts.length > 0 ? (
            <details>
              <summary className={small}>{t("scenario.accountsHeading", { count: scenario.accounts.length })}</summary>
              <ul className={`${small} m-0 mt-1 pl-5`}>
                {scenario.accounts.map((account) => (
                  <li key={account.user_id}>
                    <code className="font-mono">{account.user_id}</code> · {labels.persona(account.persona_key)} ·{" "}
                    {labels.role(account.role)} · {labels.userStatus(account.status)}
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <span className={`${small} ${muted}`}>{t("scenario.accountsEmpty")}</span>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2 mt-3">
        <button
          type="button"
          className="btn-ghost btn-sm"
          disabled={!isTrainingProfile}
          aria-label={t("scenario.planAria", { id: scenario.id })}
          onClick={() => onPlan(scenario)}
        >
          {t("scenario.planButton")}
        </button>
        {activeRun && (
          <>
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={!isTrainingProfile}
              aria-label={t("scenario.resetAria", { id: scenario.id })}
              onClick={() => onReset(scenario)}
            >
              {t("scenario.resetButton")}
            </button>
            <button
              type="button"
              className="btn-danger btn-sm"
              disabled={!isTrainingProfile}
              aria-label={t("scenario.removeAria", { id: scenario.id })}
              onClick={() => onRemove(scenario)}
            >
              {t("scenario.removeButton")}
            </button>
          </>
        )}
      </div>
    </article>
  );
}
