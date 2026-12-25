"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api } from "../lib/api.ts";
import { renderTextMarkers } from "../lib/localization/prose-ui.ts";
import { SectionToolbar } from "./layout.tsx";
import { formatDirectionSymbol, formatTargetValue } from "../lib/business-targets-format.ts";
import type { TargetUnit } from "../lib/business-targets-format.ts";
import { attainmentView, goalsLoadErrorText, sourceView, type GoalSource } from "../lib/business-goals-view.ts";
import Link from "next/link";
import { LocalizedContentStatus } from "./LocalizedContentStatus.tsx";

// fs 진행 근거 패널 (ADR-0114) — 프로젝트에 적용되는 사업목표 기준(마스터데이터)
// 대비 채택 Business Case의 산출값을 표시한다. 표시 전용: 판정은 사람이 기록하는
// gate_decision의 참고 근거이며 이 패널은 진행을 차단하지 않는다.

interface TargetCheckEntry {
  metric_key: string;
  label: string;
  direction: "gte" | "lte";
  target_value: number;
  unit: TargetUnit;
  custom: boolean;
  source: GoalSource;
  source_name: string;
  shadowed_note?: string | null;
  overridden_note: string | null;
  rationale?: string | null;
  set_by?: string | null;
  as_of: string;
  actual: number | null;
  actual_basis: string;
  status: "met" | "missed" | "indeterminate" | "manual";
  _localization?: {
    requested?: string | null;
    served?: Record<string, string>;
    fallbacks?: string[];
    stale?: string[];
    provenance?: Record<string, string>;
  } | null;
}

interface TargetCheckData {
  resolvable: boolean;
  reason?: string;
  scope: { groupName: string; memberId: string | null; memberName: string | null } | null;
  goal_count_by_source?: { project: number; affiliate: number; group: number };
  adopted_case_id: string | null;
  entries: TargetCheckEntry[];
}

export function TargetCheckPanel({ projectId }: { projectId: string }) {
  const tr = useTranslations("components.targetCheckPanel");
  const markerT = useTranslations();
  const locale = useLocale();
  const [data, setData] = useState<TargetCheckData | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailed(null);
    api
      .get<TargetCheckData>(`/api/projects/${encodeURIComponent(projectId)}/target-check`)
      .then((r) => setData(r.data))
      .catch((e) => setFailed(goalsLoadErrorText(e, tr("loadFailed"), locale)));
  }, [projectId, tr, locale]);

  useEffect(load, [load]);

  if (failed)
    return (
      // 근거 표시는 부가 정보 — 실패가 S8 화면을 막지는 않지만, 조용히 사라지면
      // 패널이 없는 이유를 알 수 없으므로 한 줄 안내는 남긴다.
      <div
        role="alert"
        className="market-section sizing-step mt-3 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
      >
        {failed}
      </div>
    );

  // Key off entries (project goals apply even when the standards scope is unresolved).
  const entries = data?.entries ?? [];
  const affiliateCount = entries.filter((e) => e.source === "affiliate").length;
  const projectCount = data?.goal_count_by_source?.project ?? entries.filter((e) => e.source === "project").length;
  const memberName = data?.scope?.memberName ?? null;

  return (
    <section className="market-section" aria-label={tr("aria")}>
      <SectionToolbar
        title={tr("title")}
        count={entries.length || undefined}
        summary={
          data?.scope ? (
            <span className="section-meta">
              {projectCount > 0 ? tr("applied.project", { count: projectCount }) : ""}
              {tr("applied.groupCommon", { group: data.scope.groupName })}
              {affiliateCount > 0 ? tr("applied.affiliate", { member: memberName ?? "", count: affiliateCount }) : ""}
              {tr("applied.member", { member: memberName ?? tr("applied.unset") })}
            </span>
          ) : projectCount > 0 ? (
            <span className="section-meta">{tr("applied.projectOnly", { count: projectCount })}</span>
          ) : undefined
        }
        actions={
          <button type="button" className="btn-ghost btn-sm" onClick={load}>
            {tr("refresh")}
          </button>
        }
      />
      {data === null ? (
        <p className="text-[length:var(--fs-body)] text-[color:var(--muted-fg)]">{tr("loading")}</p>
      ) : entries.length === 0 ? (
        <p className="text-[length:var(--fs-body)] text-[color:var(--muted-fg)]">
          {tr("empty.body")}{" "}
          <Link
            href={`/projects/${encodeURIComponent(projectId)}/business-case?tab=goals`}
            className="text-[color:var(--accent)] font-bold"
          >
            {tr("empty.link")}
          </Link>
          {tr("empty.suffix")}
          {!data.resolvable && tr("empty.unresolved")}
          <span className="section-meta" style={{ display: "block" }}>
            {tr("empty.adminNote")}
          </span>
        </p>
      ) : (
        <>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable */}
          {/* biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088) */}
          <div className="table-scroll" role="region" aria-label={tr("table.regionAria")} tabIndex={0}>
            <table className="data-table" aria-label={tr("table.aria")}>
              <thead>
                <tr>
                  <th scope="col" style={{ minWidth: "11rem" }}>
                    {tr("col.metric")}
                  </th>
                  <th scope="col" style={{ minWidth: "13rem" }}>
                    {tr("col.standard")}
                  </th>
                  <th scope="col" style={{ minWidth: "15rem" }}>
                    {tr("col.plan")}
                  </th>
                  <th scope="col" style={{ minWidth: "6rem" }}>
                    {tr("col.verdict")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => {
                  const chip = attainmentView(e.status, locale);
                  const src = sourceView(e.source, locale);
                  return (
                    <tr key={`${e.metric_key}:${e.label}`}>
                      <td>
                        <strong>{e.label}</strong>
                        <LocalizedContentStatus localization={e._localization ?? null} />
                        {e.custom && <span className="section-meta">{tr("custom")}</span>}
                      </td>
                      <td>
                        {formatDirectionSymbol(e.direction)} {formatTargetValue(e.target_value, e.unit, locale)}{" "}
                        <span className="status-chip status-not-started">
                          <span aria-hidden="true">{src.icon}</span> {src.label}
                        </span>{" "}
                        <span className="section-meta">
                          ·{" "}
                          {e.source === "affiliate"
                            ? tr("source.individual", { name: e.source_name })
                            : e.source === "group"
                              ? tr("source.common", { name: e.source_name })
                              : e.source_name}{" "}
                          · {e.as_of.slice(0, 10)}
                        </span>
                        {(e.shadowed_note ?? e.overridden_note) && (
                          <span className="section-meta" style={{ display: "block" }}>
                            ({e.shadowed_note ?? e.overridden_note})
                          </span>
                        )}
                        {e.source === "project" && e.rationale && (
                          <span className="section-meta" style={{ display: "block" }}>
                            {renderTextMarkers(tr("rationale", { rationale: e.rationale }), markerT)}
                            {e.set_by ? tr("setBy", { by: e.set_by }) : ""}
                          </span>
                        )}
                      </td>
                      <td>
                        {e.status === "manual" ? (
                          <>
                            {tr("manual")} <span className="section-meta">{tr("manualNote")}</span>
                          </>
                        ) : (
                          <>
                            {e.actual != null ? (
                              <span className="mono-num" style={{ fontWeight: 700 }}>
                                {formatTargetValue(e.actual, e.unit, locale)}
                              </span>
                            ) : (
                              "—"
                            )}{" "}
                            <span className="section-meta">{e.actual_basis}</span>
                          </>
                        )}
                      </td>
                      <td>
                        <span className={`status-chip ${chip.cls}`} title={e.actual_basis}>
                          <span aria-hidden="true">{chip.icon}</span> {chip.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="section-meta">{tr("footer")}</p>
        </>
      )}
    </section>
  );
}
