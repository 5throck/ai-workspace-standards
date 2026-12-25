"use client";

// Split from components/admin/AdminConsole.tsx (Wave U-3 decomposition).
// The notifications panel moved out per design 2026-10-29-scheduled-jobs-design §13.5–13.7
// (P4): the history list lives in NotificationSection.tsx, watch management in
// WatchesSection.tsx (both rendered by AdminConsole under the notifications section).
import { useLocale, useTranslations } from "next-intl";
import { pickLocalizedValue } from "../../../i18n/config.ts";
import type { AdminConsoleState } from "./useAdminActions.ts";
import { formatDateTime } from "../../../lib/format.ts";
import { useAdminLabel } from "./admin-ui.tsx";

export function DataSourcesPanel({ ctx }: { ctx: AdminConsoleState }) {
  const t = useTranslations("admin.ops");
  const tc = useTranslations("common");
  const label = useAdminLabel();
  const { section, sources } = ctx;
  return (
    <>
      {section === "data-sources" &&
        (sources === null ? (
          <p>{tc("loading")}</p>
        ) : (
          <>
            <p className="text-[color:var(--muted-fg)]">{t("dsNote")}</p>
            {/* biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region */}
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable */}
            <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
              <table className="data-table">
                <caption className="sr-only">{t("dsCaption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("colSource")}</th>
                    <th scope="col" title={t("gradeNote")}>
                      {t("colReliability")}
                    </th>
                    <th scope="col">{t("colEnvVar")}</th>
                    <th scope="col">{t("colKeyPresent")}</th>
                    <th scope="col">{t("colKeySource")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sources.map((s) => (
                    <tr key={s.code}>
                      <td>{label("source", s.code)}</td>
                      <td>{s.reliability_grade ?? t("keyNone")}</td>
                      <td>
                        <code>{s.key_var}</code>
                      </td>
                      <td>{s.key_present ? t("keySet") : t("keyUnset")}</td>
                      <td>
                        {s.key_source === "root_env"
                          ? t("keySourceRoot")
                          : s.key_source === "process_env"
                            ? t("keySourceProcess")
                            : t("keyNone")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("gradeNote")}</p>
          </>
        ))}
    </>
  );
}

export function DatabasePanel({ ctx }: { ctx: AdminConsoleState }) {
  const t = useTranslations("admin.ops");
  const tc = useTranslations("common");
  const locale = useLocale();
  const pickLabel = (labels: Record<string, string>): string => pickLocalizedValue(locale, labels) ?? "";
  const {
    section,
    retention,
    dbOverview,
    preview,
    tableKey,
    setTableKey,
    basis,
    setBasis,
    months,
    setMonths,
    retentionFormError,
    retentionNotice,
    saveRetention,
    removeRetentionPolicy,
  } = ctx;
  const eligible = dbOverview?.tables ?? [];
  const selected = eligible.find((e) => e.table === tableKey) ?? null;
  const eligibleByKey = new Map(eligible.map((e) => [e.table, e]));
  const editingKey = retention?.some((r) => r.table_key === tableKey) ? tableKey : null;
  const columnLabel = (table: string, column: string) => {
    const label = eligibleByKey.get(table)?.date_columns.find((c) => c.column === column)?.label;
    return label ? pickLabel(label) || column : column;
  };

  function pickTable(key: string) {
    setTableKey(key);
    const entry = eligibleByKey.get(key);
    setBasis(entry?.date_columns[0]?.column ?? "");
  }

  return (
    <>
      {section === "database" && (
        <div>
          <h2 className="mt-2 mb-2">{t("migrationHeading")}</h2>
          {dbOverview === null ? (
            <p>{tc("loading")}</p>
          ) : (
            <p className="mb-1 text-[length:var(--fs-body)]">
              {t("migrationSummary", { count: dbOverview.migrations.applied_count })}
              {dbOverview.migrations.latest &&
                ` · ${t("migrationLatest", { filename: dbOverview.migrations.latest.filename, at: formatDateTime(dbOverview.migrations.latest.applied_at, locale) })}`}
            </p>
          )}
          <p className="mb-3 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">{t("backupNote")}</p>

          <h2 className="mt-6 mb-2">{t("overviewHeading")}</h2>
          <p className="mb-3 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">{t("overviewNote")}</p>
          {dbOverview === null ? (
            <p>{tc("loading")}</p>
          ) : (
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable
            // biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088)
            <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
              <table className="data-table list-table">
                <caption className="sr-only">{t("overviewCaption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("colDataTable")}</th>
                    <th scope="col">{t("colDescription")}</th>
                    <th scope="col">{t("colRows")}</th>
                    <th scope="col">{t("colOldest")}</th>
                    <th scope="col">{t("colHandling")}</th>
                    <th scope="col">{t("colCurrentPolicy")}</th>
                  </tr>
                </thead>
                <tbody>
                  {eligible.map((e) => {
                    const oldest =
                      e.date_columns
                        .map((c) => c.oldest)
                        .filter((d): d is string => !!d)
                        .sort()[0] ?? null;
                    return (
                      <tr key={e.table}>
                        <td>
                          {pickLabel(e.label)}
                          <br />
                          <span className="text-[color:var(--muted-fg)] text-[length:var(--fs-caption)]">
                            {e.table}
                          </span>
                        </td>
                        <td>{pickLabel(e.description)}</td>
                        <td>{e.row_count.toLocaleString(locale)}</td>
                        <td>{oldest ? formatDateTime(oldest, locale) : "—"}</td>
                        <td>{t(`handling_${e.handling}`)}</td>
                        <td>
                          {e.policy
                            ? t("policySummary", {
                                basis: columnLabel(e.table, e.policy.basis),
                                months: e.policy.retention_months,
                                handling: t(`handling_${e.handling}`),
                              })
                            : t("noPolicy")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <h2 className="mt-6 mb-2">{t("retentionHeading")}</h2>
          {retention === null ? (
            <p>{tc("loading")}</p>
          ) : retention.length === 0 ? (
            <p className="text-[color:var(--muted-fg)] italic">{t("emptyRetention")}</p>
          ) : (
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable
            // biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088)
            <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
              <table className="data-table list-table">
                <caption className="sr-only">{t("retentionCaption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("colTableKey")}</th>
                    <th scope="col">{t("colBasis")}</th>
                    <th scope="col">{t("colRetentionMonths")}</th>
                    <th scope="col">{t("colAction")}</th>
                    <th scope="col">{t("colLastApplied")}</th>
                    <th scope="col">
                      <span className="sr-only">{tc("actions")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {retention.map((r) => {
                    const entry = eligibleByKey.get(r.table_key);
                    const name = entry ? pickLabel(entry.label) || r.table_key : r.table_key;
                    return (
                      <tr key={r.table_key}>
                        <td>
                          {name}
                          {!entry && dbOverview && (
                            <>
                              <br />
                              <span className="text-[color:var(--amber-fg)] text-[length:var(--fs-caption)]">
                                {t("notEligibleBadge")}
                              </span>
                            </>
                          )}
                        </td>
                        <td>{entry ? columnLabel(r.table_key, r.basis) : r.basis}</td>
                        <td>{r.retention_months}</td>
                        <td>
                          {entry
                            ? t(`handling_${entry.handling}`)
                            : r.action === "archive"
                              ? t("handling_archive_only")
                              : t("handling_archive_then_delete")}
                        </td>
                        <td>{r.last_run_at ? formatDateTime(r.last_run_at, locale) : t("neverRun")}</td>
                        <td className="sizing-actions-cell">
                          <span className="actions-row">
                            {entry && (
                              <button
                                type="button"
                                className="btn-ghost btn-sm"
                                aria-label={t("editRowAria", { policy: name })}
                                onClick={() => {
                                  setTableKey(r.table_key);
                                  setBasis(r.basis);
                                  setMonths(String(r.retention_months));
                                }}
                              >
                                {t("editRow")}
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn-danger btn-sm"
                              aria-label={t("removeRowAria", { policy: name })}
                              onClick={() => removeRetentionPolicy(r.table_key)}
                            >
                              {tc("delete")}
                            </button>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <h2 className="mt-6 mb-2">{t("formHeading")}</h2>
          <p className="mb-3 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">{t("upsertNote")}</p>
          <form onSubmit={saveRetention} className="run-form stack-form" aria-label={t("formHeading")}>
            <div className="stack-form-row">
              <label htmlFor="retTableKey">{t("colTableKey")}</label>
              <select
                id="retTableKey"
                value={tableKey}
                onChange={(e) => pickTable(e.target.value)}
                aria-describedby="retTableKeyHint"
                required
              >
                <option value="" disabled>
                  {t("selectTablePlaceholder")}
                </option>
                {eligible.map((e) => (
                  <option key={e.table} value={e.table}>
                    {pickLabel(e.label)}
                  </option>
                ))}
              </select>
              <p id="retTableKeyHint" className="m-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {selected ? pickLabel(selected.description) : t("hintTableKey")}
              </p>
            </div>
            <div className="stack-form-row">
              <label htmlFor="retBasis">{t("colBasis")}</label>
              <select
                id="retBasis"
                value={basis}
                onChange={(e) => setBasis(e.target.value)}
                aria-describedby="retBasisHint"
                disabled={!selected}
                required
              >
                {!selected && <option value="">{t("selectTableFirst")}</option>}
                {selected?.date_columns.map((c) => (
                  <option key={c.column} value={c.column}>
                    {pickLabel(c.label)}
                  </option>
                ))}
              </select>
              <p id="retBasisHint" className="m-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {t("hintBasis")}
              </p>
            </div>
            <div className="stack-form-row">
              <label htmlFor="retMonths">{t("colRetentionMonths")}</label>
              <input
                id="retMonths"
                inputMode="numeric"
                value={months}
                onChange={(e) => setMonths(e.target.value)}
                aria-describedby="retMonthsHint"
                required
              />
              <p id="retMonthsHint" className="m-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {t("hintMonths")}
              </p>
            </div>
            <div className="stack-form-row">
              <span className="text-[length:var(--fs-body)] font-semibold">{t("colAction")}</span>
              <p className="m-0 text-[length:var(--fs-body)]">
                {selected ? t(`handling_${selected.handling}`) : t("selectTableFirst")}
              </p>
              <p className="m-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {selected ? t(`handlingHint_${selected.handling}`) : t("hintAction")}
              </p>
            </div>
            <p role="status" aria-live="polite" className="m-0 text-[length:var(--fs-body)]">
              {preview.state === "ready" &&
                preview.count !== null &&
                t("impactPreview", { count: preview.count.toLocaleString(locale) })}
              {preview.state === "loading" && t("impactLoading")}
              {preview.state === "error" && t("impactError")}
              {preview.state === "idle" && <span className="text-[color:var(--muted-fg)]">{t("impactIdle")}</span>}
            </p>
            {editingKey && (
              <p role="status" className="m-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {t("editingNotice", {
                  policy: (() => {
                    const label = eligibleByKey.get(editingKey)?.label;
                    return label ? pickLabel(label) || editingKey : editingKey;
                  })(),
                })}
              </p>
            )}
            <p className="m-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("executionNote")}</p>
            <button type="submit" className="btn-primary">
              {t("saveButton")}
            </button>
          </form>
          {retentionFormError && (
            <p role="alert" className="text-[color:var(--red-fg)]">
              {retentionFormError}
            </p>
          )}
          {retentionNotice && <p className="text-[color:var(--green-fg)]">{retentionNotice}</p>}
        </div>
      )}
    </>
  );
}
