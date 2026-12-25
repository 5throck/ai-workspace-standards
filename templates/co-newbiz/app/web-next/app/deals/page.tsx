"use client";

// /deals — the deal board (ADR-0120): every deal as one funnel — opportunities
// (S1–S7) and projects (S8–S12), gate aging, and paused-pipeline widgets.
// Read-only overview; decisions stay on their stage surfaces (boundary #2).
//
// Period grouping (design 2026-12-13-deals-period-grouping): the outer axis is
// the REGISTRATION month (created_at, immutable — the group must not shift under
// the user), the group body is the S1–S12 funnel. Order of application is fixed:
// filter chips → period scope → search → sort → grouping. Search stays GLOBAL:
// it filters before grouping, and every group with a match is force-expanded for
// as long as the query is non-empty.
//
// The "최근 활동순" sort (design §11.2) orders cards INSIDE a group by the newest
// recorded gate decision (gate_decision.decided_at, exposed as lastActivityAt by
// both board reads). It never changes which group a card belongs to — grouping
// stays on created_at, exactly as the design ruled.
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "../../lib/api.ts";
import { useAuth } from "../../lib/auth-client.tsx";
import { ColGroup, FilterChip, PageState, PrimaryAction } from "../../components/ui.tsx";
import { DealIntakeModal, type DealIntakeSource } from "../../components/DealIntakeModal.tsx";
import { STAGE_TAB_GROUPS } from "../../lib/stage-tabs.ts";
import { SectionToolbar } from "../../components/layout.tsx";
import { GATE_LABEL_KEY } from "../../lib/label-keys.ts";
import { opportunityStatusHref } from "../../lib/deal-links.ts";
import { gateHoldHref } from "../../lib/inbox.ts";
import { buildCardChips } from "../../lib/deal-card-label.ts";
import { type BoardCard, loadPausedStates, type PausedInfo } from "../../lib/deal-board.ts";
import {
  type BoardSort,
  boardDateText,
  filterByScope,
  formatOpenIds,
  groupByMonth,
  groupIsOpen,
  OPEN_PARAM,
  parseOpenIds,
  parsePeriodScope,
  PERIOD_PARAM,
  periodLabel,
  periodOptions,
  resolveOpenGroupIds,
  SCOPE_ALL,
  visibleCardCount,
} from "../../lib/deal-period.ts";
import { DealFunnel } from "../../components/deals/DealFunnel.tsx";
import { PeriodGroupSection } from "../../components/deals/PeriodGroupSection.tsx";
import { PeriodSelector } from "../../components/deals/PeriodSelector.tsx";

// 진행 에이징 표 열 비율(2026-10-11-table-column-sizing-system batch 2) —
// 안건명이 본문, 게이트·결정·KILL 평가·날짜·경과 열은 좁게. D6 (B-3)에서
// KILL 평가 열이 결정과 결정일 사이에 추가되어 재배분했다.
const AGING_COL_PCT = [28, 14, 12, 16, 14, 16] as const;

type KillEvalState = "triggered" | "false" | "unassessed";

// D6 (B-3) — kill-evaluation chip. Text-carried state (accessibility): the
// label carries the meaning, the class only reuses the existing status tokens.
// Honesty rule (DEC-mandated): "unassessed" is amber + explicit text, NEVER a
// green/pass class; null (no ledger / MNPI non-insider suppression) renders
// "—" — a non-claim, not a pass.
const KILL_EVAL_CHIP_CLASS: Record<KillEvalState, string> = {
  triggered: "status-red",
  false: "status-not-started",
  unassessed: "status-amber",
};
const KILL_EVAL_LABEL_KEY: Record<KillEvalState, string> = {
  triggered: "pages.deals.killEval.triggered",
  false: "pages.deals.killEval.evaluatedFalse",
  unassessed: "pages.deals.killEval.unassessed",
};

interface PipelineProject {
  projectId: string;
  projectNo: string;
  projectName: string | null;
  track: string | null;
  currentStage: string | null;
  nextStage: string | null;
  gates: Record<string, string>;
  blockers: string[];
  /** Registration date — the period grouping axis (design §5). */
  createdAt: string | null;
  /** Newest recorded gate decision — the activity sort key (design §11.2); null = none recorded. */
  lastActivityAt: string | null;
}
interface AgingRow {
  entityType: "opportunity" | "project";
  entityId: string;
  label: string;
  gate: string;
  decision: string;
  decidedAt: string;
  ageDays: number;
  /** D6 (B-3): kill-criteria evaluation state (project rows only; null = no ledger row or MNPI-suppressed → "—"). */
  killEval?: KillEvalState | null;
}
interface PipelineView {
  projects: PipelineProject[];
  currentHolds: AgingRow[];
}
interface OpportunityRow {
  id: string;
  name: string;
  market_scope: string | null;
  attractiveness_score: number | null;
  synergy_score: number | null;
  status: "identified" | "assessed" | "selected" | "dropped";
  project_id: string | null;
  /** 1 when an S4 route decision is recorded (waiting label must not say S4 대기 then). */
  route_decided?: number | boolean | null;
  /** Registration date — already in the API payload; the board groups by it (design §5, API change 0). */
  created_at?: string | null;
  /** Newest recorded gate decision — the activity sort key (design §11.2); null/absent = none recorded. */
  last_activity_at?: string | null;
}

type Track = "greenfield" | "brownfield";

// Module scope so the board's cards useMemo can hold a stable reference
// (component-scope closures would defeat the memo and trip
// useExhaustiveDependencies). Pure — no state or translator captured.
const stageOf = (o: OpportunityRow): string => {
  if (o.status === "identified") return "S2";
  if (o.status === "assessed") return "S3";
  if (o.status === "selected") return "S4";
  return "—";
};
const waitingKeyFor = (o: OpportunityRow): string =>
  o.project_id
    ? "pages.deals.waitingPromoted"
    : o.route_decided
      ? "pages.deals.waitingRouteDecided"
      : "pages.deals.waitingS4";

type FilterKey = "all" | "greenfield" | "brownfield" | "gate" | "paused";
// i18n: chip labels resolve through catalog keys at render (common.* reuse + pages.deals.filterPaused).
const FILTERS: Array<[FilterKey, string]> = [
  ["all", "common.all"],
  ["greenfield", "common.track.greenfield"],
  ["brownfield", "common.track.brownfield"],
  ["gate", "pages.deals.filterHold"],
  ["paused", "pages.deals.filterPaused"],
];

// i18n: sort option labels resolve through pages.deals.sort* keys at render.
const SORTS: Array<[BoardSort, string]> = [
  ["newest", "pages.deals.sortNewest"],
  ["oldest", "pages.deals.sortOldest"],
  ["name", "pages.deals.sortName"],
  ["activity", "pages.deals.sortActivity"],
];

function DealsBoard() {
  const t = useTranslations();
  const locale = useLocale();
  const { me } = useAuth();
  const isAdmin = me?.role === "admin";
  const router = useRouter();
  const searchParams = useSearchParams();
  const [data, setData] = useState<PipelineView | null>(null);
  const [opps, setOpps] = useState<OpportunityRow[] | null>(null);
  const [paused, setPaused] = useState<Record<string, PausedInfo>>({});
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [query, setQuery] = useState("");
  // Sort applies INSIDE a group only — the period decides the order between
  // groups (design §3.4). Not URL-synced: only the period and the fold state
  // are (design §10 R6).
  const [sort, setSort] = useState<BoardSort>("newest");
  // "show more" rounds per group — client state only, the data is already here.
  const [rounds, setRounds] = useState<Record<string, number>>({});
  const searchRef = useRef<HTMLInputElement>(null);
  // ADR-0197 — both board CTAs record the client-request intake first (a
  // small modal, source derived from the CTA clicked); the modal then rides
  // the original destination's query-carrier exemption as &intake=<id>.
  const [intakeSource, setIntakeSource] = useState<DealIntakeSource | null>(null);

  const scopeId = parsePeriodScope(searchParams.get(PERIOD_PARAM));
  const openParam = searchParams.get(OPEN_PARAM);

  const writeParams = useCallback(
    (patch: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(patch)) {
        // null = drop the key; "" is a real value (an explicitly empty fold list).
        if (value === null) params.delete(key);
        else params.set(key, value);
      }
      const qs = params.toString();
      router.replace(qs ? `/deals?${qs}` : "/deals", { scroll: false });
    },
    [router, searchParams],
  );

  const setScope = useCallback(
    (next: string) => {
      // A new scope starts from that scope's default fold state — a fold list
      // carried over from another scope would name groups it no longer has.
      writeParams({ [PERIOD_PARAM]: next, [OPEN_PARAM]: null });
    },
    [writeParams],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: refetch is keyed on the admin gate — t is only read in the error fallback; adding the translator would refetch on translator identity churn
  const load = useCallback(() => {
    api
      .get<PipelineView>("/api/portfolio/pipeline")
      .then((r) => setData(r.data))
      .catch((e) => setError(e instanceof Error ? e.message : t("pages.deals.loadFailed")));
    // /api/opportunities is a business route (requireBusinessActor) that answers 403 for the
    // admin role (ADR-0091/0146); admin lands here via "/" but has no opportunity list to show.
    if (isAdmin) {
      setOpps([]);
      return;
    }
    api
      .get<OpportunityRow[]>("/api/opportunities")
      .then((r) => setOpps(r.data))
      .catch(() => setOpps([]));
  }, [isAdmin]);
  useEffect(() => {
    load();
  }, [load]);

  // Paused-pipeline banners (ADR-0102 deep links) — ONE batched read for the
  // whole board (design 2026-12-13-deals-period-grouping §10 R1). The former
  // loop issued a request per opportunity (21 today, ~210 at 10×).
  // Keyed by the run's current carrier (entity_id) so a project-segment pause
  // lights up the project card, not the source opportunity.
  useEffect(() => {
    if (isAdmin) return;
    let cancelled = false;
    loadPausedStates((path) => api.get(path))
      .then((states) => {
        if (!cancelled) setPaused(states);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  // 검토/안건(기회) 단위 HOLD — /deals의 "HOLD" 필터와 같은 출처
  // (currentHolds, 나이 무관). 카드 자체의 HOLD 표시에도 그대로 쓴다. 단순히
  // 다음 단계를 기다리는 "대기" 상태(예: "S4 대기")와는 다른 개념이다 —
  // 필터 이름을 "진행 대기"로 두면 이 둘이 혼동된다(2026-09-15 사용자 리포트).
  const opportunityHolds = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const r of data?.currentHolds ?? []) {
      if (r.decision !== "hold" || r.entityType !== "opportunity") continue;
      m.set(r.entityId, [...(m.get(r.entityId) ?? []), r.gate]);
    }
    return m;
  }, [data]);

  const cards: BoardCard[] = useMemo(() => {
    // 승격(project_id)됐지만 그 프로젝트가 실제로 보이는(열려있고 삭제 안 된)
    // 경우에만 기회 카드를 뺀다 — 프로젝트가 나중에 삭제돼 project_id가
    // 허상으로 남은 기회는 계속 기회 카드로 보여야, 카드가 통째로 사라지지
    // 않는다.
    const visibleProjectIds = new Set((data?.projects ?? []).map((p) => p.projectId));
    // 기회는 S4(진출방식 결정)에서 트랙이 정해지므로 S1~S4 기회 카드는 항상
    // 트랙 미결정 — 그린필드/브라운필드 필터는 프로젝트(S8+)에만 걸린다.
    const oppCards: BoardCard[] = (opps ?? [])
      .filter((o) => o.status !== "dropped")
      .filter((o) => !(o.project_id && visibleProjectIds.has(o.project_id)))
      .map((o): BoardCard => {
        const stage = stageOf(o);
        const holdGates = opportunityHolds.get(o.id) ?? [];
        const hold = holdGates.length > 0;
        const chips = buildCardChips(stage, holdGates, o.status === "selected" ? t(waitingKeyFor(o)) : undefined);
        return {
          kind: "opportunity",
          id: o.id,
          name: o.name,
          queryText: o.name,
          stage,
          // "대기"(자연스러운 다음 단계 대기)와 "HOLD"(게이트에서 명시적으로
          // 내린 보류 결정)는 서로 다른 개념이다 — 둘 다 amber로 칠하면
          // 구분이 안 된다(2026-09-15 사용자 리포트). HOLD만 amber, 단순
          // 대기는 gray.
          ...chips,
          tone: "gray",
          hold,
          track: null,
          meta: t("pages.deals.metaScores", {
            attractiveness: o.attractiveness_score ?? "—",
            synergy: o.synergy_score ?? "—",
          }),
          createdAt: o.created_at ?? null,
          dateText: boardDateText(o.created_at),
          lastActivityAt: o.last_activity_at ?? null,
          activityText: boardDateText(o.last_activity_at),
          href: opportunityStatusHref(o.id, o.status),
        };
      });
    const oppByProject = new Map<string, string>();
    for (const o of opps ?? []) if (o.project_id) oppByProject.set(o.project_id, o.id);
    const projectCards: BoardCard[] = (data?.projects ?? []).map((p): BoardCard => {
      const stage = p.currentStage ?? "S8";
      const holdGates = Object.entries(p.gates)
        .filter(([, v]) => v === "hold")
        .map(([g]) => g);
      const hold = holdGates.length > 0;
      const chips = buildCardChips(stage, holdGates);
      const track: Track | null = p.track === "greenfield" || p.track === "brownfield" ? p.track : null;
      const sourceOppId = oppByProject.get(p.projectId);
      return {
        kind: "project",
        id: p.projectId,
        name: p.projectName ?? p.projectNo,
        queryText: `${p.projectName ?? ""} ${p.projectNo}`,
        stage,
        ...chips,
        tone: stage === "S12" ? "green" : "gray",
        hold,
        track,
        meta: p.projectNo,
        createdAt: p.createdAt ?? null,
        dateText: boardDateText(p.createdAt),
        lastActivityAt: p.lastActivityAt ?? null,
        activityText: boardDateText(p.lastActivityAt),
        href: projectStageHref(p.projectId, stage),
        sourceHref: sourceOppId ? `/deals/${encodeURIComponent(sourceOppId)}/s4` : undefined,
      };
    });
    return [...oppCards, ...projectCards];
  }, [opps, data, opportunityHolds, t]);

  const pausedIds = useMemo(() => new Set(Object.keys(paused)), [paused]);

  const matches = useCallback(
    (c: BoardCard, f: FilterKey) =>
      f === "all"
        ? true
        : f === "greenfield"
          ? c.track === "greenfield"
          : f === "brownfield"
            ? c.track === "brownfield"
            : f === "gate"
              ? c.hold
              : pausedIds.has(c.id),
    [pausedIds],
  );

  const counts = useMemo(() => {
    const out = {} as Record<FilterKey, number>;
    for (const [k] of FILTERS) out[k] = cards.filter((c) => matches(c, k)).length;
    return out;
  }, [cards, matches]);

  // Fixed order (design §3): filter chips → period scope → search → sort →
  // grouping. Search is applied BEFORE grouping, so a match in a collapsed
  // month still surfaces in that month's group.
  const visible = useMemo(() => {
    const filtered = cards.filter((c) => matches(c, filter));
    const scoped = filterByScope(filtered, scopeId);
    const needle = query.toLowerCase();
    return needle ? scoped.filter((c) => c.queryText.toLowerCase().includes(needle)) : scoped;
  }, [cards, matches, filter, scopeId, query]);

  const groups = useMemo(() => groupByMonth(visible, { sort, locale }), [visible, sort, locale]);

  // Only the most recent month with cards opens by default (design §3 decision
  // 2, revised 2026-12-14); a user's explicit fold list in the URL wins, and a
  // non-empty query force-expands every group holding a match.
  const openIds = resolveOpenGroupIds(groups, parseOpenIds(openParam));
  const searching = query.trim().length > 0;
  const isOpen = (id: string): boolean => groupIsOpen(id, openIds, searching);

  const toggleGroup = (id: string) => {
    const next = new Set(openIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    writeParams({ [OPEN_PARAM]: formatOpenIds(next) });
  };
  const showMore = (id: string) => setRounds((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }));

  const periodSelectOptions = useMemo(() => periodOptions(cards), [cards]);
  const boardEmpty = data !== null && cards.length === 0;

  return (
    <main>
      {intakeSource && <DealIntakeModal source={intakeSource} onClose={() => setIntakeSource(null)} />}
      <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 8 }}>
        <h1>{t("pages.deals.h1")}</h1>
        <span className="ml-auto">
          <PrimaryAction inline onClick={() => setIntakeSource("board_new_deal")} label={t("pages.deals.newDealCta")} />
          <button type="button" className="btn-ghost ml-2" onClick={() => setIntakeSource("board_known_target")}>
            {t("pages.deals.knownTargetCta")}
          </button>
        </span>
      </div>
      <p className="mt-[0.15rem] mb-3 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">
        {t("pages.deals.intro")}
      </p>
      {/* R2-A item 8: every screen that has no sidebar entry is reachable from here. */}
      <nav aria-label={t("pages.deals.shortcutsNav")} className="flex flex-wrap items-center gap-1 mb-3">
        <span className="section-meta">{t("pages.deals.shortcutsLabel")}</span>
        {SHORTCUTS.map(([href, labelKey]) => (
          <Link key={href} href={href} className="btn-ghost btn-sm">
            {t(labelKey)}
          </Link>
        ))}
      </nav>

      <SectionToolbar
        filters={
          <>
            {/* biome-ignore lint/a11y/useSemanticElements: filter chip group — a fieldset would change the toolbar DOM/styling shared across board sections */}
            <span role="group" aria-label={t("pages.deals.filterGroup")} className="flex flex-wrap items-center gap-1">
              <span className="section-meta">{t("pages.deals.filterLabel")}</span>
              {FILTERS.map(([k, labelKey]) => (
                <FilterChip key={k} selected={filter === k} onClick={() => setFilter(k)}>
                  {t(labelKey)} <span className="tabular-nums">{counts[k]}</span>
                </FilterChip>
              ))}
            </span>
            <PeriodSelector scopeId={scopeId} options={periodSelectOptions} locale={locale} onChange={setScope} />
          </>
        }
        summary={
          <>
            {/* Polite live region: a search auto-expands groups, so say how many
                results that was — focus stays in the search input (design §6). */}
            {searching && (
              <span role="status" aria-live="polite" className="section-meta">
                {t("pages.deals.searchResults", { count: visible.length })}
              </span>
            )}
            {/* The "recent activity" sort reorders cards INSIDE a period group and
                never moves one to another group (design §11.2). Say it here, next
                to the control, so the option cannot be read as a regrouping. */}
            {sort === "activity" && <span className="section-meta">{t("pages.deals.sortActivityNote")}</span>}
          </>
        }
        actions={
          <span className="flex flex-wrap items-center gap-1">
            <select
              aria-label={t("pages.deals.sortAria")}
              className="sizing-new-input sizing-new-input-sm"
              value={sort}
              onChange={(e) => setSort(e.target.value as BoardSort)}
            >
              {SORTS.map(([key, labelKey]) => (
                <option key={key} value={key}>
                  {t(labelKey)}
                </option>
              ))}
            </select>
            <input
              ref={searchRef}
              aria-label={t("pages.deals.searchAria")}
              placeholder={t("pages.deals.searchPlaceholder")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="sizing-new-input sizing-new-input-sm"
              style={{ width: 160 }}
            />
            <button type="button" className="btn-ghost btn-sm" onClick={() => searchRef.current?.focus()}>
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m21 21-4.3-4.3" />
              </svg>{" "}
              {t("pages.deals.searchCta")}
            </button>
          </span>
        }
      />

      {error && (
        <p role="alert" className="text-[color:var(--red-fg)]">
          {error}
        </p>
      )}
      {!data && !error && <PageState state="loading" rows={4} />}

      {data && (opps ?? []).filter((o) => o.status !== "dropped").length === 0 && data.projects.length === 0 && (
        <div className="market-section mb-4" style={{ border: "1px dashed var(--border)" }}>
          <h2 className=" mb-1">{t("pages.deals.emptyTitle")}</h2>
          <p className="text-[length:var(--fs-caption)]" style={{ margin: "0 0 var(--space-2)" }}>
            {t("pages.deals.emptyBody")}
          </p>
          <Link
            href="/onboarding"
            className="btn-ghost btn-sm"
            style={{ textDecoration: "none", display: "inline-block" }}
          >
            {t("pages.deals.emptyCta")}
          </Link>
        </div>
      )}

      {data && !boardEmpty && groups.length === 0 && (
        // No group at all (filter/scope/search emptied the board): one line, not
        // four empty columns and not an empty group header (design §7).
        <div className="market-section">
          {searching ? (
            <p role="status" className="funnel-empty">
              {t("pages.deals.noMatches")}{" "}
              <button type="button" className="btn-ghost btn-sm" onClick={() => setQuery("")}>
                {t("pages.deals.clearSearch")}
              </button>
            </p>
          ) : (
            <p className="funnel-empty">
              {scopeId === SCOPE_ALL ? t("pages.deals.noMatches") : t("pages.deals.noMatchesInPeriod")}{" "}
              {scopeId !== SCOPE_ALL && (
                <button type="button" className="btn-ghost btn-sm" onClick={() => setScope(SCOPE_ALL)}>
                  {t("pages.deals.periodAllCta")}
                </button>
              )}
            </p>
          )}
        </div>
      )}

      {data &&
        groups.length === 1 &&
        (() => {
          // A single period group renders as today's screen — no header for a
          // board that has not grown yet (design §7, R4). The render cap still
          // applies so one huge month cannot blow the first paint up.
          const only = groups[0];
          const rendered = visibleCardCount(only.items.length, rounds[only.id] ?? 0);
          return (
            <div className="market-section">
              <DealFunnel cards={only.items.slice(0, rendered)} paused={paused} />
              {rendered < only.items.length && (
                <button type="button" className="btn-ghost btn-sm" onClick={() => showMore(only.id)}>
                  {t("pages.deals.loadMore", { remaining: only.items.length - rendered })}
                </button>
              )}
            </div>
          );
        })()}

      {data &&
        groups.length > 1 &&
        groups.map((group) => {
          const rendered = visibleCardCount(group.items.length, rounds[group.id] ?? 0);
          return (
            <PeriodGroupSection
              key={group.id}
              group={{ id: group.id, year: group.year, month: group.month, count: group.items.length }}
              label={periodLabel(group, locale) ?? t("pages.deals.periodUnknown")}
              open={isOpen(group.id)}
              collapsible={!searching}
              rendered={rendered}
              onToggle={toggleGroup}
              onMore={showMore}
            >
              <DealFunnel cards={group.items.slice(0, rendered)} paused={paused} />
            </PeriodGroupSection>
          );
        })}

      {data && (
        <section className="market-section" aria-label={t("pages.deals.agingSection")}>
          <h3 className="sizing-step-title text-[length:var(--fs-body)] mb-1">{t("pages.deals.agingHeading")}</h3>
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
            {t("pages.deals.agingNote", {
              gates: Object.values(GATE_LABEL_KEY)
                .map((k) => t(k))
                .join("·"),
            })}
          </p>
          {data.currentHolds.length === 0 ? (
            <p className="text-[color:var(--muted-fg)] text-[length:var(--fs-caption)]">
              {t("pages.deals.agingEmpty")}
            </p>
          ) : (
            <section
              className="table-scroll"
              aria-label={t("pages.deals.tableScrollRegion")}
              // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard-scrollable table region (WCAG 2.1.1) — dropping tabIndex would strand keyboard users inside the scroll
              tabIndex={0}
            >
              <table className="data-table table-fixed-pct tmin-48" aria-label={t("pages.deals.agingTableAria")}>
                <caption className="sr-only">{t("pages.deals.agingTableCaption")}</caption>
                <ColGroup widths={AGING_COL_PCT} />
                <thead>
                  <tr>
                    <th scope="col">{t("pages.deals.colDeal")}</th>
                    <th scope="col">{t("pages.deals.colGate")}</th>
                    <th scope="col">{t("pages.deals.colDecision")}</th>
                    <th scope="col">{t("pages.deals.colKillEval")}</th>
                    <th scope="col">{t("pages.deals.colDecidedAt")}</th>
                    <th scope="col" className="col-num">
                      {t("pages.deals.colAge")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.currentHolds]
                    .sort((a, b) => b.ageDays - a.ageDays)
                    .map((r) => (
                      <tr key={`${r.entityType}:${r.entityId}:${r.gate}`}>
                        <td className="cell-truncate text-[length:var(--fs-caption)]">
                          <Link href={r.entityType === "project" ? `/projects/${r.entityId}/process` : gateHoldHref(r)}>
                            {r.label}
                          </Link>
                        </td>
                        <td className="tabular-nums text-[length:var(--fs-caption)]">
                          {t(GATE_LABEL_KEY[r.gate] ?? r.gate)}
                        </td>
                        <td>
                          <span className={`status-chip ${r.decision === "kill" ? "status-red" : "status-amber"}`}>
                            {r.decision.toUpperCase()}
                          </span>
                        </td>
                        <td className="text-[length:var(--fs-caption)]">
                          {/* D6 honesty rule: null is "—" (a non-claim, not a pass); unassessed is amber + text, never green. */}
                          {r.killEval ? (
                            <span className={`status-chip ${KILL_EVAL_CHIP_CLASS[r.killEval]}`}>
                              {t(KILL_EVAL_LABEL_KEY[r.killEval])}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="text-[length:var(--fs-caption)] tabular-nums">{r.decidedAt.slice(0, 10)}</td>
                        <td className="col-num tabular-nums text-[length:var(--fs-caption)]">
                          {t("pages.deals.ageDays", { days: r.ageDays })}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>
          )}
        </section>
      )}
    </main>
  );
}

/** Opening a deal lands on the workspace of the stage it is currently in (design: "one thing to do next").
 *  S8's first tab is now 개요 (the project overview page, seg "") — the workspace still starts at the
 *  first content tab, so the landing skips the overview seg (2026-11-21 owner decision kept the
 *  pre-existing landing behaviour). */
function projectStageHref(projectId: string, stage: string): string {
  const group = STAGE_TAB_GROUPS.find((g) => g.stage === stage);
  return `/projects/${projectId}${group?.tabs.find((t) => t.seg !== "")?.seg ?? "/process"}`;
}

/** Entry points for routes that are not in the sidebar (orphan-route decision, design §3.6). */
// i18n: shortcut labels are catalog keys (pages.deals.shortcut*) resolved at render.
const SHORTCUTS: Array<[string, string]> = [
  ["/projects", "pages.deals.shortcutProjects"],
  ["/portfolio-view", "pages.deals.shortcutPortfolio"],
  ["/our-company", "pages.deals.shortcutOurCompany"],
  ["/companies", "pages.deals.shortcutCompanies"],
  ["/agents", "pages.deals.shortcutAgents"],
  ["/onboarding", "pages.deals.shortcutOnboarding"],
];

export default function DealsPage() {
  return (
    <Suspense fallback={null}>
      <DealsBoard />
    </Suspense>
  );
}
