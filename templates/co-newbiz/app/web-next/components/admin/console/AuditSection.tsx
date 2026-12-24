"use client";

// Split from components/admin/AdminConsole.tsx (Wave U-3 decomposition); behavior unchanged.
import { useLocale, useTranslations } from "next-intl";
import { Fragment, useId, useState } from "react";
import { SectionToolbar } from "../../layout.tsx";
import { api, type AuditLogRow } from "../../../lib/api.ts";
import { EChartsCore } from "./constants.ts";
import type { AdminConsoleState } from "./useAdminActions.ts";
import { formatDateTime, formatInteger } from "../../../lib/format.ts";
import { Pager, useAdminLabel, usePaged } from "./admin-ui.tsx";

const AUDIT_PAGE_SIZE = 20;
const DETAIL_WRAP_STYLE = { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } as const;

function AuditDetailField({
  label,
  value,
  notRecorded,
  mono = false,
}: {
  label: string;
  value: string | null | undefined;
  notRecorded: string;
  mono?: boolean;
}) {
  const text = value !== null && value !== undefined && value.trim().length > 0 ? value : null;
  return (
    <div>
      <dt className="font-semibold">{label}</dt>
      <dd className={`m-0 break-words whitespace-pre-wrap${mono ? " font-mono" : ""}`} style={DETAIL_WRAP_STYLE}>
        {text ?? <span className="text-[color:var(--muted-fg)]">{notRecorded}</span>}
      </dd>
    </div>
  );
}

/**
 * Audit log table (workstream 5 / D19): the four scannable columns stay unchanged; a fifth
 * column toggles one per-row detail panel holding the additive origin fields. Controlled by
 * the parent so only one panel is open at a time.
 */
export function AuditLogTable({
  rows,
  locale,
  expandedId,
  onToggleRow,
}: {
  rows: readonly AuditLogRow[];
  locale: string;
  expandedId: string | null;
  onToggleRow: (rowId: string | null) => void;
}) {
  const t = useTranslations("admin.audit");
  const tc = useTranslations("common");
  const label = useAdminLabel();
  const baseId = useId().replace(/[^A-Za-z0-9_-]/g, "");
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable
    // biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088)
    <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
      <table className="data-table report-table" aria-label={t("logTableAria")}>
        <caption className="sr-only">{t("logCaption")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("colTime")}</th>
            <th scope="col">{t("colActor")}</th>
            <th scope="col">{t("colAction")}</th>
            <th scope="col">{t("colTarget")}</th>
            <th scope="col">{t("colDetails")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const open = expandedId === row.id;
            const panelId = `audit-detail-${baseId}-${row.id}`;
            const detailsAria = t("detailsAria", { action: label("action", row.action) });
            return (
              <Fragment key={row.id}>
                <tr>
                  <td>{formatDateTime(row.created_at, locale)}</td>
                  <td>{row.actor_user_id}</td>
                  <td>{label("action", row.action)}</td>
                  <td>{row.target}</td>
                  <td>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      aria-expanded={open}
                      aria-controls={panelId}
                      aria-label={open ? `${t("collapseToggle")} — ${detailsAria}` : detailsAria}
                      onClick={() => onToggleRow(open ? null : row.id)}
                    >
                      {open ? t("collapseToggle") : t("detailsToggle")}
                    </button>
                  </td>
                </tr>
                {open && (
                  <tr>
                    <td colSpan={5} id={panelId}>
                      <dl className="text-[length:var(--fs-caption)] space-y-2 m-0" aria-label={t("detailPanelAria")}>
                        <AuditDetailField label={t("fieldIp")} value={row.ip} notRecorded={t("notRecorded")} />
                        <AuditDetailField
                          label={t("fieldUserAgent")}
                          value={row.user_agent}
                          notRecorded={t("notRecorded")}
                        />
                        <AuditDetailField label={t("fieldRoute")} value={row.route} notRecorded={t("notRecorded")} />
                        <AuditDetailField
                          label={t("fieldDetail")}
                          value={row.detail}
                          notRecorded={t("notRecorded")}
                          mono
                        />
                        <AuditDetailField
                          label={t("fieldAttemptedUserId")}
                          value={row.attempted_user_id}
                          notRecorded={t("notRecorded")}
                          mono
                        />
                      </dl>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function AuditPanel({ ctx }: { ctx: AdminConsoleState }) {
  const t = useTranslations("admin.audit");
  const tc = useTranslations("common");
  const locale = useLocale();
  const label = useAdminLabel();
  const paged = usePaged(ctx.auditLog ?? [], AUDIT_PAGE_SIZE);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const {
    section,
    error,
    auditStats,
    ct,
    auditLog,
    auditFilters,
    setAuditFilters,
    setAuditLog,
    setShowAuditTable,
    setError,
    showAuditTable,
  } = ctx;
  return (
    <>
      {section === "audit" && (
        <div>
          {error && (
            <p role="alert" className="text-[color:var(--red-fg)] mb-2">
              {error}
            </p>
          )}
          {!auditStats && !error && <p>{tc("loading")}</p>}
          {auditStats && (
            <>
              <div className="summary-cards mb-4">
                <div className="summary-card glass">
                  <span className="summary-value mono-num">{formatInteger(auditStats.total, locale)}</span>
                  <span className="text-label">{t("totalRecords")}</span>
                </div>
                <div className="summary-card glass">
                  <span className="summary-value mono-num">{auditStats.byAction[0]?.count ?? 0}</span>
                  <span className="text-label">{t("topAction")}</span>
                  <span className="normal-case text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                    {label("action", auditStats.byAction[0]?.action)}
                  </span>
                </div>
                <div className="summary-card glass">
                  <span className="summary-value mono-num">{auditStats.byActor[0]?.count ?? 0}</span>
                  <span className="text-label">{t("topActor")}</span>
                  <span className="normal-case text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                    {auditStats.byActor[0]?.actor ?? "—"}
                  </span>
                </div>
                <div className="summary-card glass">
                  <span className="summary-value mono-num">{auditStats.daily.reduce((a, b) => a + b.count, 0)}</span>
                  <span className="text-label">{t("last30Days")}</span>
                </div>
              </div>
              <div className="charts-row">
                <section className="chart-card glass">
                  <h2 className="text-label mb-2">{t("dailyChartHeading")}</h2>
                  <EChartsCore
                    option={{
                      tooltip: { trigger: "axis" as const },
                      grid: { left: 40, right: 16, top: 16, bottom: 32 },
                      xAxis: {
                        type: "category" as const,
                        data: auditStats.daily.map((d) => d.day.slice(5)),
                        axisLabel: { color: ct.muted, fontSize: 10 },
                      },
                      yAxis: {
                        type: "value" as const,
                        minInterval: 1,
                        axisLabel: { color: ct.muted },
                        splitLine: { lineStyle: { color: ct.split } },
                      },
                      series: [
                        {
                          type: "line" as const,
                          data: auditStats.daily.map((d) => d.count),
                          itemStyle: { color: ct.color[0] },
                          areaStyle: { opacity: 0.15 },
                          smooth: true,
                        },
                      ],
                    }}
                    style={{ height: 240 }}
                  />
                </section>
                <section className="chart-card glass">
                  <h2 className="text-label mb-2">{t("topActionsHeading")}</h2>
                  <EChartsCore
                    option={{
                      tooltip: { trigger: "axis" as const },
                      grid: { left: 160, right: 16, top: 16, bottom: 24 },
                      xAxis: {
                        type: "value" as const,
                        minInterval: 1,
                        axisLabel: { color: ct.muted },
                        splitLine: { lineStyle: { color: ct.split } },
                      },
                      yAxis: {
                        type: "category" as const,
                        data: [...auditStats.byAction].reverse().map((a) => label("action", a.action)),
                        axisLabel: { color: ct.muted, fontSize: 11, width: 150, overflow: "truncate" as const },
                      },
                      series: [
                        {
                          type: "bar" as const,
                          data: [...auditStats.byAction].reverse().map((a) => a.count),
                          itemStyle: { color: ct.color[1] },
                          barMaxWidth: 14,
                        },
                      ],
                    }}
                    style={{ height: 240 }}
                  />
                </section>
              </div>
              <SectionToolbar
                title={t("logToolbarTitle")}
                icon="📜"
                count={auditLog?.length}
                filters={
                  <>
                    <input
                      aria-label={t("actorFilterAria")}
                      placeholder={t("actorFilterPlaceholder")}
                      value={auditFilters.actor}
                      onChange={(e) => setAuditFilters((f) => ({ ...f, actor: e.target.value }))}
                      className="sizing-new-input sizing-new-input-sm"
                      style={{ width: "10rem" }}
                    />
                    <input
                      aria-label={t("actionFilterAria")}
                      placeholder={t("actionFilterPlaceholder")}
                      value={auditFilters.action}
                      onChange={(e) => setAuditFilters((f) => ({ ...f, action: e.target.value }))}
                      className="sizing-new-input sizing-new-input-sm"
                      style={{ width: "10rem" }}
                    />
                  </>
                }
                actions={
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => {
                      const qs = new URLSearchParams({ limit: "200" });
                      if (auditFilters.actor) qs.set("actor", auditFilters.actor);
                      if (auditFilters.action) qs.set("action", auditFilters.action);
                      api
                        .get<AuditLogRow[]>(`/api/admin/audit-log?${qs}`)
                        .then((r) => {
                          setAuditLog(r.data);
                          setShowAuditTable(true);
                          setExpandedId(null);
                        })
                        .catch((e) => setError(e instanceof Error ? e.message : t("queryFailed")));
                    }}
                  >
                    {t("queryButton")}
                  </button>
                }
              />
              {showAuditTable &&
                (auditLog === null ? (
                  <p>{tc("loading")}</p>
                ) : auditLog.length === 0 ? (
                  <p className="text-[color:var(--muted-fg)] italic">{t("emptyLog")}</p>
                ) : (
                  <AuditLogTable
                    rows={paged.slice}
                    locale={locale}
                    expandedId={expandedId}
                    onToggleRow={setExpandedId}
                  />
                ))}
              {showAuditTable && auditLog && auditLog.length > 0 && (
                <Pager
                  page={paged.page}
                  pages={paged.pages}
                  total={paged.total}
                  onPage={paged.setPage}
                  ariaLabel={t("pageAria")}
                />
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
