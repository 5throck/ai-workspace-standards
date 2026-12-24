"use client";

// Read-only plan preview sections for the /admin/training plan dialog:
// allowed/blocked status, blockers + warnings, rows-by-table and planned
// accounts tables. Extracted from TrainingPlanDialog to keep files small.
import { useTranslations } from "next-intl";
import { sortedCountEntries, sumCounts } from "../../../lib/training/admin-ui.ts";
import type { TrainingPlan } from "../../../lib/training/types.ts";
import { ColGroup } from "../../ui.tsx";
import { useTrainingLabels } from "./useTrainingLabels.ts";

const small = "text-[length:var(--fs-caption)]";
const muted = "text-[color:var(--muted-fg)]";

const ROWS_COL_PCT = [72, 28] as const;
const ACCOUNT_COL_PCT = [16, 27, 14, 12, 31] as const;

function actionLabelKey(action: string): string {
  switch (action) {
    case "create":
      return "plan.accountActionCreate";
    case "reset_password":
      return "plan.accountActionReset";
    case "fixture_reuse":
      return "plan.accountActionFixtureReuse";
    case "collision":
      return "plan.accountActionCollision";
    default:
      return action;
  }
}

export function TrainingPlanSummary({ plan, uid }: { plan: TrainingPlan; uid: string }) {
  const t = useTranslations("admin.training");
  const tb = useTranslations("admin.training.blockers");
  const labels = useTrainingLabels();
  const rows = sortedCountEntries(plan.rows_by_table);

  return (
    <div className="grid gap-3 mt-1">
      <section aria-labelledby={`${uid}-summary-heading`} className="grid gap-2">
        <h3 id={`${uid}-summary-heading`} className="m-0">
          {t("plan.summaryHeading")}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`status-chip ${plan.allowed ? "status-green" : "status-red"}`}>
            {plan.allowed ? t("plan.allowed") : t("plan.blocked")}
          </span>
          <span className={`${small} ${muted}`}>
            {t("plan.nextRunSeq", { seq: plan.next_run_seq })} · {t("plan.hashLabel")}:{" "}
            <code className="break-all">{plan.plan_hash.slice(0, 16)}…</code>
          </span>
        </div>
        <p className={`${small} ${muted} m-0`}>{t("plan.staleHint")}</p>

        {plan.blockers.length > 0 && (
          <div
            role="alert"
            className="rounded-lg border border-[color:var(--red-border)] bg-[color:var(--red-bg)] px-3 py-2 text-[color:var(--red-fg)]"
          >
            <h4 className="m-0 text-[length:var(--fs-body)]">{t("plan.blockersHeading")}</h4>
            <ul className="m-0 mt-1 pl-5">
              {plan.blockers.map((blocker) => (
                <li key={`${blocker.code}-${blocker.message}`}>
                  {tb.has(blocker.code as never) ? tb(blocker.code as never) : blocker.message}
                </li>
              ))}
            </ul>
            <p className={`${small} m-0 mt-1`}>{t("plan.blockedNoApply")}</p>
          </div>
        )}

        {plan.warnings.length > 0 && (
          <div
            role="status"
            className="rounded-lg border border-[color:var(--amber-border)] bg-[color:var(--amber-bg)] px-3 py-2 text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]"
          >
            <h4 className="m-0 text-[length:var(--fs-body)]">{t("plan.warningsHeading")}</h4>
            <ul className="m-0 mt-1 pl-5">
              {plan.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section aria-labelledby={`${uid}-rows-heading`} className="grid gap-1">
        <h3 id={`${uid}-rows-heading`} className="m-0">
          {t("plan.rowsHeading")}
        </h3>
        {plan.row_count_source === "previous_run" && (
          <p className={`${small} ${muted} m-0`}>{t("plan.rowsSourcePrevious")}</p>
        )}
        {rows.length === 0 ? (
          <p className={`${small} ${muted} m-0`}>{t("plan.rowsEmpty")}</p>
        ) : (
          // biome-ignore lint/a11y/useSemanticElements: scrollable-region-focusable (axe) needs the focusable scroll region; a <section> landmark per table is not wanted here.
          // biome-ignore lint/a11y/noNoninteractiveTabindex: same axe rule — keyboard users must be able to scroll the table region.
          <div className="table-scroll" role="region" aria-label={t("plan.rowsHeading")} tabIndex={0}>
            <table className="data-table list-table table-fixed-pct tmin-48">
              <caption className="sr-only">{t("plan.rowsHeading")}</caption>
              <ColGroup widths={ROWS_COL_PCT} />
              <thead>
                <tr>
                  <th scope="col">{t("plan.colTable")}</th>
                  <th scope="col" className="text-right">
                    {t("plan.colRows")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([table, count]) => (
                  <tr key={table}>
                    <td>
                      <code className={`font-mono ${small}`}>{table}</code>
                    </td>
                    <td className="text-right tabular-nums">{count}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row">{t("plan.rowsTotalLabel")}</th>
                  <td className="text-right tabular-nums font-semibold">{sumCounts(plan.rows_by_table)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby={`${uid}-accounts-heading`} className="grid gap-1">
        <h3 id={`${uid}-accounts-heading`} className="m-0">
          {t("plan.accountsHeading")} ({plan.accounts.count})
        </h3>
        <p className={`${small} ${muted} m-0`}>
          {t("plan.accountsSummary", {
            create: plan.accounts.create_count,
            reset: plan.accounts.reset_count,
            collision: plan.accounts.collision_count,
          })}
        </p>
        {/* biome-ignore lint/a11y/useSemanticElements: scrollable-region-focusable (axe) needs the focusable scroll region; a <section> landmark per table is not wanted here. */}
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: same axe rule — keyboard users must be able to scroll the table region. */}
        <div className="table-scroll" role="region" aria-label={t("plan.accountsHeading")} tabIndex={0}>
          <table className="data-table list-table table-fixed-pct tmin-56">
            <caption className="sr-only">{t("plan.accountsHeading")}</caption>
            <ColGroup widths={ACCOUNT_COL_PCT} />
            <thead>
              <tr>
                <th scope="col">{t("plan.colPersona")}</th>
                <th scope="col">{t("plan.colUserId")}</th>
                <th scope="col">{t("plan.colAccountKind")}</th>
                <th scope="col">{t("plan.colRole")}</th>
                <th scope="col">{t("plan.colAction")}</th>
              </tr>
            </thead>
            <tbody>
              {plan.accounts.planned.map((account) => (
                <tr key={account.user_id}>
                  <td>{labels.persona(account.persona_key)}</td>
                  <td>
                    <code className={`font-mono ${small} break-all`}>{account.user_id}</code>
                  </td>
                  <td>{labels.accountKind(account.account_kind)}</td>
                  <td>{labels.role(account.role)}</td>
                  <td>{t(actionLabelKey(account.action) as never)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
