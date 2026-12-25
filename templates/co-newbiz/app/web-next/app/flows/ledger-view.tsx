"use client";

// 플로우 콘솔 — 런 레저 탭 (화면 설계 2026-10-24 §5, J2 "수행 이력 추적").
// 요약 카드(A5-1) + 고정 필터(B1-1) + 인라인 계층 확장(B3-1/A1-1 변형) +
// EChart 타임라인(A2-1, 데이터 테이블 대체 필수) + 커서 페이지네이션
// (admin audit-log limit+before 패턴). 필터 상태는 URL 쿼리에 동기된다(§11 감사 화면 요건).
// D-18 additive: activity/purpose filters, LLM attribution labels, search_run_id
// grouping and the data-source search runs section (shared SearchDiagnosticsPanel).
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { EChartsOption } from "echarts";
import { useLocale, useTranslations } from "next-intl";
import { SectionToolbar } from "../../components/layout.tsx";
import { ColGroup, FilterChip, PageState } from "../../components/ui.tsx";
import { EChart } from "../../components/EChart.tsx";
import { SearchDiagnosticsPanel, type SearchDiagnosticsData } from "../../components/stages/market/SearchDiagnosticsPanel.tsx";
import { useChartTheme } from "../../lib/echarts-theme.ts";
import { api, ApiError } from "../../lib/api.ts";
import { promptPurposeText } from "../../lib/prompt-purpose-i18n.ts";
import { RunExpansionRows } from "./run-expansion.tsx";
import {
  classifiedByChip,
  countAxisMax,
  dryRunGroupOf,
  fmtDateTime,
  fmtInt,
  fmtPct,
  fmtSeconds,
  fmtUsd,
  llmDetailNumber,
  llmDetailString,
  llmSearchRunId,
  type BlueprintAgent,
  type FlowsBlueprint,
  type LlmCallRow,
  type ProcessRunRow,
  type RunsMeta,
  type RunsPayload,
  type RunsSummary,
  type SearchRunSummary,
  totalTokens,
  windowTokenKey,
} from "./flows-view-lib.ts";

const RUNS_COL_PCT = [14, 27, 20, 12, 13, 14] as const;
const LLM_COL_PCT = [13, 13, 20, 12, 10, 9, 9, 8, 6] as const;
const LLM_COLS = LLM_COL_PCT.length;
const CHART_TABLE_COL_PCT = [25, 25, 25, 25] as const;

const RUNS_COLS = 6;

const ADMIN_FORBIDDEN_KEY = "adminForbidden";

interface Filters {
  window: "24h" | "7d" | "30d";
  agentKey: string;
  entityType: "" | "opportunity" | "project";
  entityId: string;
  ok: "all" | "1" | "0";
  source: "" | "llm" | "synthesis";
  activityId: string;
  purpose: string;
  groupBySearchRun: boolean;
  excludeDryRun: boolean;
}

function readFilters(sp: URLSearchParams): Filters {
  const win = sp.get("window");
  const et = sp.get("etype");
  const ok = sp.get("ok");
  const src = sp.get("src");
  return {
    window: win === "24h" || win === "30d" ? win : "7d",
    agentKey: sp.get("agent") ?? "",
    entityType: et === "opportunity" || et === "project" ? et : "",
    entityId: sp.get("eid") ?? "",
    ok: ok === "1" || ok === "0" ? ok : "all",
    source: src === "llm" || src === "synthesis" ? src : "",
    activityId: sp.get("activity") ?? "",
    purpose: sp.get("purpose") ?? "",
    groupBySearchRun: sp.get("group") === "1",
    excludeDryRun: sp.get("dry") !== "0", // 기본 ON(§5.1) — "dry=0"일 때만 해제
  };
}

/** 필터 객체 → API 쿼리 (Row 3 계약: entityType+entityId는 짝 필수, ok는 0/1). */
function buildParams(f: Filters, before: string | null): string {
  const p = new URLSearchParams();
  p.set("window", f.window);
  p.set("limit", "100");
  if (f.agentKey) p.set("agentKey", f.agentKey);
  if (f.entityType && f.entityId.trim()) {
    p.set("entityType", f.entityType);
    p.set("entityId", f.entityId.trim());
  }
  if (f.ok !== "all") p.set("ok", f.ok);
  if (f.source) p.set("source", f.source);
  if (f.activityId) p.set("activityId", f.activityId);
  if (f.purpose) p.set("purpose", f.purpose);
  if (!f.excludeDryRun) p.set("includeDryRun", "1"); // Row 5까지 no-op — meta.includeDryRunNote로 명시됨
  if (before) p.set("before", before);
  return p.toString();
}

function searchRunDiagnostics(run: SearchRunSummary): SearchDiagnosticsData {
  return {
    failed_at: run.failed_at,
    geography: run.geography,
    search_run_id: run.search_run_id,
    rounds: run.rounds ?? [],
    candidates: (run.candidates ?? []) as unknown as SearchDiagnosticsData["candidates"],
    totals: run.totals,
    failure_causes: run.failure_causes,
  };
}

export function LedgerView({
  agents,
  blueprint = null,
}: {
  agents: BlueprintAgent[];
  blueprint?: FlowsBlueprint | null;
}) {
  const t = useTranslations("pages.flows.ledger");
  const locale = useLocale();
  const tc = useTranslations("common");
  const tr = useTranslations();
  const searchParams = useSearchParams();
  const router = useRouter();
  const chartTheme = useChartTheme(); // F7 — 캔버스는 CSS 변수를 읽지 못한다(토큰 런타임 해소)
  const [filters, setFilters] = useState<Filters>(() => readFilters(searchParams));

  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [forbidden, setForbidden] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [llmConfigured, setLlmConfigured] = useState(true);
  const [dryRunNote, setDryRunNote] = useState<string | null>(null);

  const [runs, setRuns] = useState<ProcessRunRow[] | null>(null);
  const [llmRows, setLlmRows] = useState<LlmCallRow[] | null>(null);
  const [searchRuns, setSearchRuns] = useState<SearchRunSummary[] | null>(null);
  const [summary, setSummary] = useState<RunsSummary | null>(null);
  const [nextBefore, setNextBefore] = useState<{ processRuns: string | null; llmCalls: string | null }>({ processRuns: null, llmCalls: null });
  const [busyRuns, setBusyRuns] = useState(false);
  const [busyLlm, setBusyLlm] = useState(false);

  /** 필터 변경 → URL 동기(§11) + 상태 갱신. useEffect가 재조회를 담당한다. */
  const applyFilters = useCallback(
    (patch: Partial<Filters>) => {
      setFilters((prev) => {
        const next = { ...prev, ...patch };
        const sp = new URLSearchParams(window.location.search);
        sp.set("tab", "ledger");
        sp.set("window", next.window);
        if (next.agentKey) sp.set("agent", next.agentKey); else sp.delete("agent");
        if (next.entityType) sp.set("etype", next.entityType); else sp.delete("etype");
        if (next.entityId) sp.set("eid", next.entityId); else sp.delete("eid");
        if (next.ok !== "all") sp.set("ok", next.ok); else sp.delete("ok");
        if (next.source) sp.set("src", next.source); else sp.delete("src");
        if (next.activityId) sp.set("activity", next.activityId); else sp.delete("activity");
        if (next.purpose) sp.set("purpose", next.purpose); else sp.delete("purpose");
        if (next.groupBySearchRun) sp.set("group", "1"); else sp.delete("group");
        if (!next.excludeDryRun) sp.set("dry", "0"); else sp.delete("dry");
        router.replace(`/flows?${sp.toString()}`, { scroll: false });
        return next;
      });
    },
    [router],
  );

  // 필터 변화 → 전체 재조회 (커서 누적도 리셋). 트리거는 조회 문자열 자체 —
  // 내용이 같은 setState(오류 재시도의 {...f} 스프레드)는 재조회하지 않는다.
  const runsQuery = buildParams(filters, null);
  useEffect(() => {
    let alive = true;
    setStatus("loading");
    setForbidden(false);
    setErrorText(null);
    api
      .get<RunsPayload>(`/api/flows/runs?${runsQuery}`)
      .then((r) => {
        if (!alive) return;
        setRuns(r.data.processRuns ?? []);
        setLlmRows(r.data.llmCalls ?? []);
        setSearchRuns(r.data.searchRuns ?? []);
        setSummary(r.data.summary ?? null);
        setLlmConfigured(r.data.llmConfigured);
        const meta = r.meta as RunsMeta;
        setDryRunNote(typeof meta.includeDryRunNote === "string" ? meta.includeDryRunNote : null);
        setNextBefore({
          processRuns: meta.nextBefore?.processRuns ?? null,
          llmCalls: meta.nextBefore?.llmCalls ?? null,
        });
        setStatus("ok");
      })
      .catch((err: unknown) => {
        if (!alive) return;
        if (err instanceof ApiError && err.status === 403) setForbidden(true);
        else setErrorText(err instanceof Error ? err.message : t("loadFailed"));
        setStatus("error");
      });
    return () => {
      alive = false;
    };
  }, [runsQuery, t]);

  /** 커서 페이지네이션 — "이전 기록 불러오기"(§5.3, 버튼 1개씩). 두 섹션이 같은
   *  before 파라미터를 공유하므로 각각 자기 섹션만 소비한다. */
  const loadMore = useCallback(
    async (section: "processRuns" | "llmCalls") => {
      const before = nextBefore[section];
      if (!before) return;
      if (section === "processRuns") setBusyRuns(true);
      else setBusyLlm(true);
      try {
        const r = await api.get<RunsPayload>(`/api/flows/runs?${buildParams(filters, before)}`);
        const meta = r.meta as RunsMeta;
        if (section === "processRuns") {
          setRuns((prev) => [...(prev ?? []), ...(r.data.processRuns ?? [])]);
          setNextBefore((prev) => ({ ...prev, processRuns: meta.nextBefore?.processRuns ?? null }));
        } else {
          setLlmRows((prev) => [...(prev ?? []), ...(r.data.llmCalls ?? [])]);
          setNextBefore((prev) => ({ ...prev, llmCalls: meta.nextBefore?.llmCalls ?? null }));
        }
      } catch {
        // 커서 재조회 실패는 침묵 — 다음 클릭에서 재시도 가능.
      } finally {
        if (section === "processRuns") setBusyRuns(false);
        else setBusyLlm(false);
      }
    },
    [filters, nextBefore],
  );

  // D-18 filter select options from the generated blueprint projection.
  const activityOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const s of blueprint?.stages ?? []) {
      for (const a of s.activities) {
        const id = `${s.id}.${a.id}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push(id);
      }
    }
    // Prompt groups (design 2026-12-16) — platform / committee prompts have no activity.
    for (const g of blueprint?.promptGroups ?? []) out.push(`group:${g.id}`);
    return out;
  }, [blueprint]);
  const purposeOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of blueprint?.prompts ?? []) {
      if (!p.purpose || seen.has(p.purpose)) continue;
      seen.add(p.purpose);
      out.push(p.purpose);
    }
    return out;
  }, [blueprint]);

  const searchRunById = useMemo(
    () => new Map((searchRuns ?? []).map((r) => [r.search_run_id, r])),
    [searchRuns],
  );

  const llmGroups = useMemo(() => {
    if (!filters.groupBySearchRun) return null;
    const groups = new Map<string, { searchRunId: string | null; rows: LlmCallRow[] }>();
    for (const row of llmRows ?? []) {
      const rid = llmSearchRunId(row);
      const key = rid ?? "__ungrouped__";
      let g = groups.get(key);
      if (!g) {
        g = { searchRunId: rid, rows: [] };
        groups.set(key, g);
      }
      g.rows.push(row);
    }
    return [...groups.values()];
  }, [llmRows, filters.groupBySearchRun]);

  // 차트는 표 페이지네이션과 무관하게 API가 창 전체를 영일(零日) 채움해 돌려주는 summary.daily를 쓴다.
  const buckets = useMemo(
    () => (summary?.daily ?? []).map((b) => ({ ...b, day: b.day.slice(5) })),
    [summary],
  );
  const totalTokensSum = useMemo(() => (llmRows ?? []).reduce((acc, r) => acc + totalTokens(r), 0), [llmRows]);

  if (forbidden) {
    // §10 상태 매트릭스 — 403(ADMIN)은 재시도를 유도하지 않는다(설계된 상태).
    return <PageState state="error" errorText={t(ADMIN_FORBIDDEN_KEY)} />;
  }
  if (status === "loading") return <PageState state="loading" rows={5} />;
  if (status === "error") return <PageState state="error" errorText={errorText ?? undefined} onRetry={() => setFilters((f) => ({ ...f }))} />;

  const errorRate = summary?.errorRate ?? null;
  // 기준 창 표기는 현지화된 라벨("최근 7일")로 풀어 쓴다 — 원문 토큰("7d") 노출 금지(2026-10-23 사용자 보고).
  const windowKey = windowTokenKey(summary?.window);

  const renderLlmRow = (row: LlmCallRow) => {
    const cls = classifiedByChip(row);
    const okChip = row.ok === 1
      ? { label: t("chipSuccess"), cls: "status-chip status-approved" }
      : { label: t("chipFailed"), cls: "status-chip status-rejected" };
    const dryRunGroup = dryRunGroupOf(row);
    const role = llmDetailString(row, "role");
    const step = llmDetailString(row, "step");
    const round = llmDetailNumber(row, "round");
    const runId = llmSearchRunId(row);
    const metaBits = [role, step, round !== null ? `r${round}` : null].filter(Boolean).join(" · ");
    return (
      <tr key={row.id}>
        <td className="tabular-nums">{fmtDateTime(row.created_at)}</td>
        <td>{row.agent_key ? <code className="dd-item-id">{row.agent_key}</code> : "—"}</td>
        <td className="text-[length:var(--fs-caption)]" style={{ overflowWrap: "anywhere" }}>
          <span className="block">{row.purpose ? promptPurposeText(row.purpose, locale) : "—"}</span>
          {row.purposeDetail && (
            <span className="block text-[color:var(--muted-fg)]">{row.purposeDetail}</span>
          )}
          {(row.stageId || row.activityId) && (
            <span className="block text-[color:var(--muted-fg)]">
              {[row.stageId, row.activityId].filter(Boolean).join(" · ")}
            </span>
          )}
          {row.promptGroup && (
            <span className="block text-[color:var(--muted-fg)]" data-testid="prompt-group-label">
              {row.promptGroup === "committee"
                ? tr("pages.flows.promptGroups.committeeOption")
                : tr("pages.flows.promptGroups.platformOption")}
            </span>
          )}
          {metaBits && <span className="block text-[color:var(--muted-fg)]">{metaBits}</span>}
          {runId && !filters.groupBySearchRun && (
            <code className="dd-item-id">{runId}</code>
          )}
          <span
            className={`status-chip ${row.catalogMatched ? "status-green" : "status-amber"}`}
            data-testid="catalog-matched-chip"
          >
            {row.catalogMatched ? tr("pages.flows.catalogMatched") : tr("pages.flows.unmappedPurpose")}
          </span>
        </td>
        <td className="text-[length:var(--fs-caption)]">{row.model ?? "—"}</td>
        <td>
          <span className={cls.cls}>{tr(cls.key)}</span>
          {/* 드라이런 행(Row 5) — amber 칩 + 세션 딥링크(벤치 B1-2 그룹핑 변형).
              기본 필터(드라이런 제외=ON)에서는 이 행 자체가 숨겨진다. */}
          {dryRunGroup && (
            <>
              {" "}
              <span className="status-chip status-amber">{t("dryRunChip")}</span>{" "}
              <Link href={`/flows/dry-run/${encodeURIComponent(dryRunGroup)}`} className="text-[length:var(--fs-caption)] text-[color:var(--accent)] underline">
                {t("sessionLink")}
              </Link>
            </>
          )}
        </td>
        <td><span className={okChip.cls}>{okChip.label}</span></td>
        <td className="col-num tabular-nums">{fmtSeconds(row.latency_ms)}</td>
        <td className="col-num tabular-nums text-[length:var(--fs-caption)]">{fmtInt(row.input_tokens)}/{fmtInt(row.output_tokens)}</td>
        <td className="col-num tabular-nums">{fmtUsd(row.cost_usd)}</td>
      </tr>
    );
  };

  return (
    <>
      {/* 요약 카드 4장 (§5.2) — 선택 기간(window) 기준, 색 단독 금지(A5). */}
      <section aria-label={t("summarySection")} className="market-section">
        <SectionToolbar
          title={t("summaryTitle")}
          filters={
            // biome-ignore lint/a11y/useSemanticElements: rule이 제안하는 fieldset은 flow 콘텐츠라 phrasing 콘텐츠 조상(span.toolbar-filters) 안에서는 무효한 HTML 중첩이 된다 — role="group"이 동일한 의미를 전달한다.
            <span className="flex flex-wrap items-center gap-1" role="group" aria-label={t("windowGroup")}>
              <FilterChip selected={filters.window === "24h"} onClick={() => applyFilters({ window: "24h" })}>{t("window24h")}</FilterChip>
              <FilterChip selected={filters.window === "7d"} onClick={() => applyFilters({ window: "7d" })}>{t("window7d")}</FilterChip>
              <FilterChip selected={filters.window === "30d"} onClick={() => applyFilters({ window: "30d" })}>{t("window30d")}</FilterChip>
            </span>
          }
          summary={<span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("basisWindow", { window: windowKey ? t(windowKey) : (summary?.window ?? "—") })}</span>}
        />
        <div className="flex flex-wrap gap-2">
          <SummaryCard label={t("callsCount")} value={fmtInt(summary?.llmCalls ?? 0)} />
          <SummaryCard
            label={t("errorRate")}
            value={fmtPct(errorRate)}
            alert={(errorRate ?? 0) > 0}
            alertText={t("errorAlert")}
          />
          <SummaryCard
            label={t("tokensSum")}
            value={fmtInt((summary?.inputTokens ?? 0) + (summary?.outputTokens ?? 0) + (summary?.cacheReadTokens ?? 0) + (summary?.cacheWriteTokens ?? 0))}
            sub={summary && summary.estimatedCalls > 0 ? t("estimatedIncluded", { count: fmtInt(summary.estimatedCalls) }) : undefined}
          />
          <SummaryCard
            label={t("costSum")}
            value={fmtUsd(summary?.costUsd ?? 0)}
            sub={summary && summary.unpricedCalls > 0 ? t("unpricedExcluded", { count: fmtInt(summary.unpricedCalls) }) : undefined}
          />
        </div>

        {/* EChart 타임라인 + 데이터 테이블 대체(A4 — §6.5 요구). F6 — 차트 제목과
            범위 캡션을 차트 바로 위에(2026-10-26 UX 리뷰: 요약 카드는 창 전체, 차트는
            커서 페이지 — 그 불일치가 아래 표 각주가 아니라 현장에서 해소되어야 한다). */}
        <div className="mt-3">
          <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
            <h3 className="m-0 text-[length:var(--fs-body)] font-semibold">{t("chartTitle")}</h3>
            <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
              {t("basisWindow", { window: windowKey ? t(windowKey) : (summary?.window ?? "—") })}
            </span>
          </div>
          <EChart
            option={chartOption(buckets, t, { ok: chartTheme.statusOk, failed: chartTheme.statusFailed })}
            height={260}
            ariaLabel={t("chartAria", { window: windowKey ? t(windowKey) : (summary?.window ?? "—") })}
          />
          <details className="mt-1">
            <summary className="cursor-pointer text-[length:var(--fs-caption)] text-[color:var(--accent)]">{t("viewAsTable")}</summary>
            {/* biome-ignore lint/a11y/useSemanticElements: region 역할은 flows A3 소스 계약 핀이 요구한다(div 고정) — section 전환은 noRedundantRoles와 충돌한다. */}
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: 포커스 가능 스크롤 영역(WCAG 2.1/axe scrollable-region-focusable) — 키보드 사용자가 표 영역을 스크롤하려면 tabIndex가 필요하다. */}
            <div className="table-scroll" role="region" aria-label={t("tableScrollRegion")} tabIndex={0}>
              <table className="data-table table-fixed-pct tmin-40 mt-1" aria-label={t("chartTableAria")}>
                <caption className="sr-only">{t("chartTableCaption")}</caption>
                <ColGroup widths={CHART_TABLE_COL_PCT} />
                <thead>
                  <tr><th scope="col">{t("colDay")}</th><th scope="col" className="col-num">{t("colSuccess")}</th><th scope="col" className="col-num">{t("colFailed")}</th><th scope="col" className="col-num">{t("colCost")}</th></tr>
                </thead>
                <tbody>
                  {buckets.length === 0 ? (
                    <tr><td colSpan={4} className="text-[color:var(--muted-fg)]">{t("emptyData")}</td></tr>
                  ) : (
                    buckets.map((b) => (
                      <tr key={b.day}>
                        <td className="tabular-nums">{b.day}</td>
                        <td className="col-num tabular-nums">{fmtInt(b.ok)}</td>
                        <td className="col-num tabular-nums">{fmtInt(b.failed)}</td>
                        <td className="col-num tabular-nums">{fmtUsd(b.costUsd)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </section>

      {/* 필터 바 (§5.1 고정 세트). */}
      <section aria-label={t("runsSection")} className="market-section">
        <SectionToolbar
          title={t("processRunsTitle")}
          count={runs?.length}
          filters={
            <FilterBar
              filters={filters}
              agents={agents}
              activities={activityOptions}
              purposes={purposeOptions}
              onChange={applyFilters}
            />
          }
        />
        {dryRunNote && !filters.excludeDryRun && (
          <p className="mb-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("dryRunNotePrefix", { note: dryRunNote })}</p>
        )}
        {runs !== null && runs.length === 0 ? (
          !llmConfigured ? (
            <PageState state="empty" emptyText={t("emptyNoLlm")} />
          ) : (
            <PageState state="empty" emptyText={t("emptyRuns")} />
          )
        ) : (
          // biome-ignore lint/a11y/useSemanticElements: region 역할은 flows A3 소스 계약 핀이 요구한다(div 고정) — section 전환은 noRedundantRoles와 충돌한다.
          // biome-ignore lint/a11y/noNoninteractiveTabindex: 포커스 가능 스크롤 영역(WCAG 2.1/axe scrollable-region-focusable) — 키보드 사용자가 표 영역을 스크롤하려면 tabIndex가 필요하다.
          <div className="table-scroll" role="region" aria-label={t("tableScrollRegion")} tabIndex={0}>
            <table className="data-table table-fixed-pct tmin-48" aria-label={t("runsTableAria")}>
              <caption className="sr-only">{t("runsTableCaption")}</caption>
              <ColGroup widths={RUNS_COL_PCT} />
              <thead>
                <tr>
                  <th scope="col">{t("colTime")}</th>
                  <th scope="col">{t("colRun")}</th>
                  <th scope="col">{t("colAgent")}</th>
                  <th scope="col">{tc("status")}</th>
                  <th scope="col">{t("colSpecVersion")}</th>
                  <th scope="col">{t("colRunId")}</th>
                </tr>
              </thead>
              <tbody>
                {(runs ?? []).map((r) => {
                  const chip = r.status === "failed"
                    ? { label: t("chipFailed"), cls: "status-chip status-rejected" }
                    : { label: t("chipSuccess"), cls: "status-chip status-approved" };
                  const agentKeys = [...new Set(r.activities.flatMap((a) => a.agentRuns.map((ar) => ar.agent_key)))];
                  return (
                    <FragmentRow key={r.id}>
                      <tr>
                        <td className="tabular-nums">{fmtDateTime(r.started_at)}</td>
                        <td>
                          <span className="status-chip status-not-started">{r.stage}</span>{" "}
                          <span className="text-[length:var(--fs-caption)]">{r.entity_type} </span>
                          <code className="dd-item-id">{r.entity_id}</code>
                        </td>
                        <td className="text-[length:var(--fs-caption)]">{agentKeys.length > 0 ? agentKeys.map((k) => <code key={k} className="dd-item-id mr-1">{k}</code>) : "—"}</td>
                        <td><span className={chip.cls}>{chip.label}</span></td>
                        <td className="text-[length:var(--fs-caption)]">{r.spec_version}</td>
                        <td><code className="dd-item-id">{r.id.slice(0, 12)}</code></td>
                      </tr>
                      <RunExpansionRows run={r} colCount={RUNS_COLS} />
                    </FragmentRow>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {nextBefore.processRuns && (
          <button type="button" className="btn-ghost btn-sm mt-2" disabled={busyRuns} onClick={() => void loadMore("processRuns")}>
            {busyRuns ? tc("loading") : t("loadOlderRuns")}
          </button>
        )}
      </section>

      {/* D-18 검색 실행 섹션 — data_source_required 진단 요약(서버 가시성 필터·스크럽 완료). */}
      <section aria-label={tr("pages.flows.searchRunsTitle")} className="market-section">
        <SectionToolbar title={tr("pages.flows.searchRunsTitle")} count={searchRuns?.length} />
        {searchRuns !== null && searchRuns.length === 0 ? (
          <PageState state="empty" emptyText={tr("pages.flows.searchRunsEmpty")} />
        ) : (
          <ul className="flex flex-col gap-2 m-0 p-0" style={{ listStyle: "none" }}>
            {(searchRuns ?? []).map((run) => {
              const linked = (llmRows ?? []).filter((row) => llmSearchRunId(row) === run.search_run_id);
              const runTokens = linked.reduce((acc, row) => acc + totalTokens(row), 0);
              const priced = linked.filter((row) => typeof row.cost_usd === "number");
              const runCost = priced.length > 0 ? priced.reduce((acc, row) => acc + (row.cost_usd ?? 0), 0) : null;
              const runErrors = linked.filter((row) => row.ok !== 1).length;
              return (
                <li key={run.search_run_id} className="sizing-grade-card" data-testid={`search-run-${run.search_run_id}`}>
                  <details>
                    <summary
                      className="cursor-pointer text-[length:var(--fs-caption)]"
                      style={{ overflowWrap: "anywhere" }}
                    >
                      <strong>{run.industry_name ?? run.analysis_id}</strong> · {run.geography} · {fmtDateTime(run.failed_at)}{" "}
                      <code className="dd-item-id">{run.search_run_id}</code>
                    </summary>
                    <div className="mt-2 flex flex-col gap-2 text-[length:var(--fs-caption)]" style={{ overflowWrap: "anywhere" }}>
                      <ul className="sizing-note-list m-0">
                        <li>
                          {tr("pages.flows.searchRunQueries")}: {fmtInt(run.totals.queries)}
                        </li>
                        <li>
                          {tr("pages.flows.searchRunCandidates")}: {fmtInt(run.totals.candidates)}
                          {" · "}
                          {tr("pages.flows.searchRunFetches")}: {fmtInt(run.totals.fetches)}
                        </li>
                        <li>
                          {tr("pages.flows.searchRunGrounded")}: {fmtInt(run.totals.groundedItems)}
                        </li>
                        <li>
                          {tr("pages.flows.searchRunProviders")}:{" "}
                          {[...run.failure_causes, ...run.origins].length > 0
                            ? [...run.failure_causes, ...run.origins].join(" · ")
                            : "—"}
                        </li>
                        <li>
                          {tr("pages.flows.searchRunLineage")}:{" "}
                          {run.has_lineage
                            ? tr("pages.flows.searchRunLineagePresent")
                            : tr("pages.flows.searchRunLineageNone")}
                        </li>
                        <li>
                          {tr("pages.flows.searchRunCost")}: {linked.length > 0
                            ? `${fmtInt(runTokens)} · ${fmtUsd(runCost)} · ${tr("pages.flows.ledger.groupSummaryErrors")} ${fmtInt(runErrors)}`
                            : "—"}
                        </li>
                      </ul>
                      <div data-testid="search-run-diagnostics">
                        <SearchDiagnosticsPanel diagnostics={searchRunDiagnostics(run)} />
                      </div>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* LLM 호출 평면 표 — 호출 단위 경제성(A5-5). 런 확장과의 정확한 연결 열이
          Row 3 계약에 없어 별도 섹션으로 둔다(구현 편차 #5). */}
      <section aria-label={t("llmSection")} className="market-section">
        <SectionToolbar
          title={t("llmCallsTitle")}
          count={llmRows?.length}
          filters={
            <FilterChip
              selected={filters.groupBySearchRun}
              onClick={() => applyFilters({ groupBySearchRun: !filters.groupBySearchRun })}
            >
              {tr("pages.flows.groupBySearchRun")}
            </FilterChip>
          }
        />
        {llmRows !== null && llmRows.length === 0 ? (
          !llmConfigured ? (
            <PageState state="empty" emptyText={t("emptyLlmNoLlm")} />
          ) : (
            <PageState state="empty" emptyText={t("emptyLlm")} />
          )
        ) : (
          // biome-ignore lint/a11y/useSemanticElements: region 역할은 flows A3 소스 계약 핀이 요구한다(div 고정) — section 전환은 noRedundantRoles와 충돌한다.
          // biome-ignore lint/a11y/noNoninteractiveTabindex: 포커스 가능 스크롤 영역(WCAG 2.1/axe scrollable-region-focusable) — 키보드 사용자가 표 영역을 스크롤하려면 tabIndex가 필요하다.
          <div className="table-scroll" role="region" aria-label={t("tableScrollRegion")} tabIndex={0}>
            <table className="data-table table-fixed-pct tmin-64" aria-label={t("llmTableAria")}>
              <caption className="sr-only">{t("llmTableCaption")}</caption>
              <ColGroup widths={LLM_COL_PCT} />
              <thead>
                <tr>
                  <th scope="col">{t("colTime")}</th>
                  <th scope="col">{t("colAgent")}</th>
                  <th scope="col">{t("llmColPurpose")}</th>
                  <th scope="col">{t("llmColModel")}</th>
                  <th scope="col">{t("llmColEvidence")}</th>
                  <th scope="col">{tc("status")}</th>
                  <th scope="col" className="col-num">{t("llmColLatency")}</th>
                  <th scope="col" className="col-num">{t("llmColTokens")}</th>
                  <th scope="col" className="col-num">{t("colCost")}</th>
                </tr>
              </thead>
              <tbody>
                {llmGroups
                  ? llmGroups.map((group) => {
                      const roleCounts = new Map<string, number>();
                      for (const row of group.rows) {
                        const role = llmDetailString(row, "role") ?? (row.purpose ? promptPurposeText(row.purpose, locale) : "—");
                        roleCounts.set(role, (roleCounts.get(role) ?? 0) + 1);
                      }
                      const roles = [...roleCounts.entries()].map(([r, n]) => `${r}×${n}`).join(", ");
                      const tokens = group.rows.reduce((acc, row) => acc + totalTokens(row), 0);
                      const priced = group.rows.filter((row) => typeof row.cost_usd === "number");
                      const cost = priced.length > 0 ? priced.reduce((acc, row) => acc + (row.cost_usd ?? 0), 0) : null;
                      const errors = group.rows.filter((row) => row.ok !== 1).length;
                      const queries = group.searchRunId
                        ? searchRunById.get(group.searchRunId)?.totals.queries
                        : undefined;
                      return (
                        <FragmentRow key={group.searchRunId ?? "__ungrouped__"}>
                          <tr className="row-selected" data-testid="search-run-group-summary">
                            <td colSpan={LLM_COLS} className="text-[length:var(--fs-caption)]" style={{ overflowWrap: "anywhere" }}>
                              <strong>
                                {group.searchRunId ? (
                                  <code className="dd-item-id">{group.searchRunId}</code>
                                ) : (
                                  t("ungroupedCalls")
                                )}
                              </strong>
                              {" · "}
                              {tr("pages.flows.ledger.groupSummaryCalls")}: {fmtInt(group.rows.length)}
                              {" · "}
                              {tr("pages.flows.searchRunQueries")}:{" "}
                              {typeof queries === "number" ? fmtInt(queries) : "—"}
                              {" · "}
                              {tr("pages.flows.ledger.groupSummaryRoles")}: {roles || "—"}
                              {" · "}
                              {tr("pages.flows.ledger.groupSummaryTokens")}: {fmtInt(tokens)}
                              {" · "}
                              {tr("pages.flows.ledger.groupSummaryCost")}: {fmtUsd(cost)}
                              {" · "}
                              {tr("pages.flows.ledger.groupSummaryErrors")}: {fmtInt(errors)}
                            </td>
                          </tr>
                          {group.rows.map((row) => renderLlmRow(row))}
                        </FragmentRow>
                      );
                    })
                  : (llmRows ?? []).map((row) => renderLlmRow(row))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-1 mb-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          {t("llmTokensNote", { records: fmtInt(llmRows?.length ?? 0), tokens: fmtInt(totalTokensSum) })}
        </p>
        {nextBefore.llmCalls && (
          <button type="button" className="btn-ghost btn-sm mt-2" disabled={busyLlm} onClick={() => void loadMore("llmCalls")}>
            {busyLlm ? tc("loading") : t("loadOlderLlm")}
          </button>
        )}
      </section>
    </>
  );
}

/** 두 <tr>(데이터 행 + 확장 행)을 하나의 키로 묶는 런타임 프래그먼트. */
function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function SummaryCard({ label, value, sub, alert, alertText }: { label: string; value: string; sub?: string; alert?: boolean; alertText?: string }) {
  return (
    <div className="sizing-grade-card" style={{ flex: "1 1 10rem" }}>
      <div className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{label}</div>
      <div className={`text-xl font-bold tabular-nums${alert ? " text-[color:var(--red-fg)]" : ""}`}>{value}</div>
      {alert && alertText && <div className="text-[length:var(--fs-caption)] font-semibold text-[color:var(--red-fg)]">{alertText}</div>}
      {sub && <div className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{sub}</div>}
    </div>
  );
}

function FilterBar({
  filters,
  agents,
  activities,
  purposes,
  onChange,
}: {
  filters: Filters;
  agents: BlueprintAgent[];
  activities: string[];
  purposes: string[];
  onChange: (patch: Partial<Filters>) => void;
}) {
  const t = useTranslations("pages.flows.ledger");
  const locale = useLocale();
  const tc = useTranslations("common");
  const tr = useTranslations();
  return (
    <span className="flex flex-wrap items-center gap-2">
      <label className="text-[length:var(--fs-caption)]">
        <span className="block mb-0.5">{t("colAgent")}</span>
        <select className="sizing-new-input sizing-new-input-sm" value={filters.agentKey} onChange={(e) => onChange({ agentKey: e.target.value })}>
          <option value="">{tc("all")}</option>
          {agents.map((a) => (
            <option key={a.key} value={a.key}>{a.key}</option>
          ))}
        </select>
      </label>
      <label className="text-[length:var(--fs-caption)]">
        <span className="block mb-0.5">{tr("pages.flows.activityFilterLabel")}</span>
        <select
          className="sizing-new-input sizing-new-input-sm"
          value={filters.activityId}
          aria-label={tr("pages.flows.activityFilterLabel")}
          onChange={(e) => onChange({ activityId: e.target.value })}
        >
          <option value="">{tr("pages.flows.allActivities")}</option>
          {activities.map((id) => (
            <option key={id} value={id}>
              {id === "S1.data-source-acquisition"
                ? tr("pages.flows.activityDataSourceAcquisition")
                : id === "group:platform"
                  ? tr("pages.flows.promptGroups.platformOption")
                  : id === "group:committee"
                    ? tr("pages.flows.promptGroups.committeeOption")
                    : id}
            </option>
          ))}
        </select>
      </label>
      <label className="text-[length:var(--fs-caption)]">
        <span className="block mb-0.5">{tr("pages.flows.purposeFilterLabel")}</span>
        <select
          className="sizing-new-input sizing-new-input-sm"
          value={filters.purpose}
          aria-label={tr("pages.flows.purposeFilterLabel")}
          onChange={(e) => onChange({ purpose: e.target.value })}
        >
          <option value="">{tr("pages.flows.allPurposes")}</option>
          {purposes.map((p) => (
            <option key={p} value={p}>{promptPurposeText(p, locale)}</option>
          ))}
        </select>
      </label>
      <label className="text-[length:var(--fs-caption)]">
        <span className="block mb-0.5">{t("filterEntity")}</span>
        <span className="flex items-center gap-1">
          <select
            className="sizing-new-input sizing-new-input-sm"
            value={filters.entityType}
            onChange={(e) => onChange({ entityType: e.target.value as Filters["entityType"] })}
            aria-label={t("filterEntityType")}
          >
            <option value="">{tc("all")}</option>
            <option value="opportunity">opportunity</option>
            <option value="project">project</option>
          </select>
          <input
            className="sizing-new-input sizing-new-input-sm"
            value={filters.entityId}
            placeholder="ID"
            aria-label={t("filterEntityId")}
            onChange={(e) => onChange({ entityId: e.target.value })}
          />
        </span>
      </label>
      {/* biome-ignore lint/a11y/useSemanticElements: rule이 제안하는 fieldset은 flow 콘텐츠라 phrasing 콘텐츠 조상(FilterBar 루트 span) 안에서는 무효한 HTML 중첩이 된다 — role="group"이 동일한 의미를 전달한다. */}
      <span role="group" aria-label={t("okFilterGroup")} className="flex items-center gap-1">
        <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{tc("status")}</span>
        <FilterChip selected={filters.ok === "all"} onClick={() => onChange({ ok: "all" })}>{tc("all")}</FilterChip>
        <FilterChip selected={filters.ok === "1"} onClick={() => onChange({ ok: "1" })}>{t("filterSuccessOnly")}</FilterChip>
        <FilterChip selected={filters.ok === "0"} onClick={() => onChange({ ok: "0" })}>{t("filterFailedOnly")}</FilterChip>
      </span>
      <label className="text-[length:var(--fs-caption)]">
        <span className="block mb-0.5">{t("filterSource")}</span>
        <select className="sizing-new-input sizing-new-input-sm" value={filters.source} onChange={(e) => onChange({ source: e.target.value as Filters["source"] })}>
          <option value="">{tc("all")}</option>
          {/* F9 — 하드코딩 "llm (AI)" 옵션 카탈로그화. */}
          <option value="llm">{t("filterSourceLlm")}</option>
          <option value="synthesis">{t("filterSourceSynthesis")}</option>
        </select>
      </label>
      <FilterChip selected={filters.excludeDryRun} onClick={() => onChange({ excludeDryRun: !filters.excludeDryRun })} title={t("filterDryRunTitle")}>
        {t("filterExcludeDryRun")}
      </FilterChip>
    </span>
  );
}

/** §5.2 — 호출 수(막대, 성공/실패 분해) + 비용(선, 보조축).
 *  2026-10-23 사용자 보고 대응: (1) 범례를 상단 고정 + grid.top 여백으로 x축·자기
 *  마커와의 겹침을 없애고 containLabel로 축 라벨 잘림을 막는다. (2) barMaxWidth
 *  상한(32px) — 불러온 행이 하루에 몰려 버킷 1개일 때 막대가 그리드 전폭으로 design-token-exempt: prose
 *  부풀지 않고 정상 폭 막대로 렌더된다. 비용 보조축(우측)은 유지.
 *  2026-10-25 사용자 보고 대응(축 맞춤): 주축을 ECharts 자동 스케일에 맡기면
 *  최대 버킷이 보기 좋은 눈금과 일치할 때(예: 25 → 0–25축) 최고 막대가 축 전체
 *  높이를 100% 채워 규모가 왜곡되어 보였다. (3) 주축 max를 countAxisMax(스택
 *  최댓값)으로 고정 — 데이터에 맞는 정수 상한 + 여유. (4) minInterval 1 — 호출
 *  수는 셈이라 정수 눈금만. (5) alignTicks false — 보조축(비용)과의 틱 정렬
 *  협상이 어느 축의 스케일이든 다시 쓰지 않게 각축 독립 스케일. 계열→축 바인딩은
 *  불변(막대 2종 → 주축 스택, 비용 선 → 보조축).
 *  2026-10-26 UX 리뷰 F7 대응(상태 색 규약): 성공 막대=초록(--chart-2), 실패
 *  막대=빨강(--chart-4) — 색은 chartTokens() 런타임 해소 값(statusOk/statusFailed)으로
 *  주입받는다(캔버스는 CSS 변수를 못 읽음; UNRESOLVED 시 회색 쌍 폴백 — 절대 반대
 *  색이 안 된다). 비용 선은 팔레트 기본값 유지. 범례·칩의 ✓/✕ 병기는 유지
 *  (color-never-sole-channel). */
function chartOption(
  buckets: Array<{ day: string; ok: number; failed: number; costUsd: number }>,
  t: ReturnType<typeof useTranslations>,
  status: { ok: string; failed: string },
): EChartsOption {
  const maxStacked = buckets.reduce((mx, b) => Math.max(mx, b.ok + b.failed), 0);
  return {
    tooltip: { trigger: "axis" },
    legend: { top: 0, data: [t("chartLegendSuccess"), t("chartLegendFailed"), t("colCost")] },
    grid: { left: 8, right: 8, top: 56, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: buckets.map((b) => b.day) },
    yAxis: [
      {
        type: "value",
        name: t("callsCount"),
        max: countAxisMax(maxStacked), // 데이터 적합 상한 — 고정값도·최대 버킷 꽉 참도 아님
        minInterval: 1, // 정수 눈금(호출 수는 셈)
        alignTicks: false, // 보조축과 스케일 협상 금지 — 주축은 카운트에만 맞는다
      },
      {
        type: "value",
        name: t("chartAxisCost"),
        alignTicks: false, // 비용은 자기 데이터에만 맞는 별도 스케일(주축을 부풀리지 않음)
      },
    ],
    series: [
      // 계열 순서 고정: 성공(초록 토큰) → 실패(빨강 토큰) — F7 머신체크 핀.
      { name: t("chartLegendSuccess"), type: "bar", stack: "calls", barMaxWidth: 32, itemStyle: { color: status.ok }, data: buckets.map((b) => b.ok) },
      { name: t("chartLegendFailed"), type: "bar", stack: "calls", barMaxWidth: 32, itemStyle: { color: status.failed }, data: buckets.map((b) => b.failed) },
      { name: t("colCost"), type: "line", yAxisIndex: 1, data: buckets.map((b) => Number(b.costUsd.toFixed(4))) },
    ],
  };
}
