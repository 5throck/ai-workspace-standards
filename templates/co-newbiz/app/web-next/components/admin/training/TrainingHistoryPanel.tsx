"use client";

// Recent training runs history and active-account summary tables for
// /admin/training (read-only; refreshed by the parent after mutations).
import { useLocale, useTranslations } from "next-intl";
import { formatDateTime } from "../../../lib/format.ts";
import { type TrainingAccountsSummaryRow, parseRunCounts, parseRunRetained } from "../../../lib/training/admin-ui.ts";
import type { TrainingRunRow } from "../../../lib/training/types.ts";
import { ColGroup, PageState } from "../../ui.tsx";
import { useTrainingLabels } from "./useTrainingLabels.ts";

const small = "text-[length:var(--fs-caption)]";
const muted = "text-[color:var(--muted-fg)]";

// scenario / run / status / mode / locale / applied / removed / rows / retained
const HISTORY_COL_PCT = [11, 5, 7, 7, 6, 15, 14, 16, 19] as const;
// scenario / run / kind / role / status / count
const ACCOUNTS_COL_PCT = [14, 12, 18, 14, 22, 20] as const;

export function TrainingHistoryPanel({
  runs,
  accountsSummary,
}: {
  runs: TrainingRunRow[];
  accountsSummary: TrainingAccountsSummaryRow[];
}) {
  const t = useTranslations("admin.training");
  const tc = useTranslations("common");
  const labels = useTrainingLabels();
  const locale = useLocale();

  return (
    <>
      <section aria-labelledby="training-history-heading" className="mb-4">
        <h2 id="training-history-heading" className="m-0">
          {t("history.heading")}
        </h2>
        <p className={`${small} ${muted} mt-1 mb-2`}>{t("history.hint")}</p>
        {runs.length === 0 ? (
          <PageState state="empty" emptyText={t("history.empty")} />
        ) : (
          // biome-ignore lint/a11y/useSemanticElements: scrollable-region-focusable (axe) needs the focusable scroll region; a <section> landmark per table is not wanted here.
          // biome-ignore lint/a11y/noNoninteractiveTabindex: same axe rule — keyboard users must be able to scroll the table region.
          <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
            <table className="data-table list-table list-wide table-fixed-pct tmin-56">
              <caption className="sr-only">{t("history.caption")}</caption>
              <ColGroup widths={HISTORY_COL_PCT} />
              <thead>
                <tr>
                  <th scope="col">{t("history.colScenario")}</th>
                  <th scope="col">{t("history.colRun")}</th>
                  <th scope="col">{t("history.colStatus")}</th>
                  <th scope="col">{t("history.colMode")}</th>
                  <th scope="col">{t("history.colLocale")}</th>
                  <th scope="col">{t("history.colApplied")}</th>
                  <th scope="col">{t("history.colRemoved")}</th>
                  <th scope="col">{t("history.colRows")}</th>
                  <th scope="col">{t("history.colRetained")}</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => {
                  const counts = parseRunCounts(run.counts_json);
                  const retained = parseRunRetained(run.retained_json);
                  return (
                    <tr key={run.id}>
                      <td>
                        <code className={`font-mono ${small}`}>{run.scenario_id}</code>
                      </td>
                      <td className="tabular-nums">#{run.run_seq}</td>
                      <td>
                        <span className={`status-chip ${run.status === "active" ? "status-green" : "status-amber"}`}>
                          {run.status === "active" ? t("history.statusActive") : t("history.statusRemoved")}
                        </span>
                      </td>
                      <td>{labels.mode(run.mode)}</td>
                      <td>{labels.locale(run.requested_locale)}</td>
                      <td className="min-w-0">
                        <div className={`${small} min-w-0 break-words [overflow-wrap:anywhere]`}>
                          {formatDateTime(run.applied_at, locale)}
                        </div>
                        <div className={`${small} ${muted} min-w-0 break-all`}>{run.applied_by}</div>
                      </td>
                      <td className="min-w-0">
                        {run.removed_at ? (
                          <>
                            <div className={`${small} min-w-0 break-words [overflow-wrap:anywhere]`}>
                              {formatDateTime(run.removed_at, locale)}
                            </div>
                            <div className={`${small} ${muted} min-w-0 break-all`}>{run.removed_by ?? "—"}</div>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        {counts ? (
                          <span className={small}>{t("history.rowsValue", { total: counts.rows_total })}</span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        {retained ? (
                          <span className={small}>
                            {t("history.retainedValue", {
                              immutable: retained.immutable_total,
                              revoked: retained.revoked_total,
                            })}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="training-accounts-heading">
        <h2 id="training-accounts-heading" className="m-0">
          {t("accounts.heading")}
        </h2>
        <p className={`${small} ${muted} mt-1 mb-2`}>{t("accounts.hint")}</p>
        {accountsSummary.length === 0 ? (
          <PageState state="empty" emptyText={t("accounts.empty")} />
        ) : (
          // biome-ignore lint/a11y/useSemanticElements: scrollable-region-focusable (axe) needs the focusable scroll region; a <section> landmark per table is not wanted here.
          // biome-ignore lint/a11y/noNoninteractiveTabindex: same axe rule — keyboard users must be able to scroll the table region.
          <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
            <table className="data-table list-table list-wide table-fixed-pct tmin-48">
              <caption className="sr-only">{t("accounts.caption")}</caption>
              <ColGroup widths={ACCOUNTS_COL_PCT} />
              <thead>
                <tr>
                  <th scope="col">{t("accounts.colScenario")}</th>
                  <th scope="col">{t("accounts.colRun")}</th>
                  <th scope="col">{t("accounts.colAccountKind")}</th>
                  <th scope="col">{t("accounts.colRole")}</th>
                  <th scope="col">{t("accounts.colStatus")}</th>
                  <th scope="col" className="text-right">
                    {t("accounts.colCount")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {accountsSummary.map((row) => (
                  <tr key={`${row.run_id}-${row.account_kind}-${row.role}-${row.status ?? "none"}`}>
                    <td>
                      <code className={`font-mono ${small}`}>{row.scenario_id}</code>
                    </td>
                    <td>
                      <code className={`font-mono ${small} ${muted}`} title={row.run_id}>
                        {row.run_id.length > 10 ? `${row.run_id.slice(0, 8)}…` : row.run_id}
                      </code>
                    </td>
                    <td>{labels.accountKind(row.account_kind)}</td>
                    <td>{labels.role(row.role)}</td>
                    <td>{labels.userStatus(row.status)}</td>
                    <td className="text-right tabular-nums">{row.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
