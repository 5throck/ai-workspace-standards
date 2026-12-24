// Per-stage tab map (Wave U-1, design §3.4) — the single config that replaces
// the ~30-link ProjectSubNav. Layer 1 is the sidebar, layer 2 the stage
// stepper; everything here is content inside a stage: at most MAX_PRIMARY_TABS
// primary tabs per stage and a "More" overflow for the long tail. Pure data so
// the mapping is unit-testable without a DOM.
import type { StageMetaId } from "./stage-meta.ts";
import { catalogText } from "./localization/prose.ts";

function tabKey(slug: string): string {
  return `components.stageTabs.tab.${slug}`;
}
function tabLabel(slug: string): string {
  return catalogText("ko", tabKey(slug));
}

export type ProjectStageId = Extract<StageMetaId, "S8" | "S9" | "S10" | "S11" | "S12">;

export interface StageTabDef {
  /** Path segment under /projects/[id] ("" = project overview). */
  seg: string;
  label: string;
  /**
   * Catalog key that replaces `label` at render time (StageTabs resolves it
   * through the translator). New tabs must not add Hangul code lines — the
   * i18n-lint Korean baseline (design 2026-10-23-i18n-ui-adoption §3.6) only
   * shrinks — so post-adoption tabs carry their text in ko/en.json and leave
   * `label` empty (INTERIM-WORDING siblings keep their code literal until
   * their own extraction batch).
   */
  labelKey?: string;
  /** Optional ?tab= value for tabs that live inside one page (e.g. business-case). */
  query?: string;
  /** Extra ?tab= values that highlight this tab (old deep links, aliases). */
  aliases?: string[];
  /** Extra path segments whose pages belong under this tab (e.g. /wacc under the financial lens). */
  extraSegs?: string[];
  /** Highlighted for its own seg when no other entry matches (unknown or missing ?tab=). */
  isDefault?: boolean;
  /** S8 lens the tab belongs to (ADR-0169); the financial lens owns a sub-tab row. */
  lens?: "technical" | "financial";
  /**
   * Resolvable but not listed (2026-10-21 decider): the page still belongs to the
   * stage for the tab bar and highlighting, but it is reached from inside the
   * stage's working screen (e.g. the S9 diligence tools section), not the menu.
   */
  hidden?: boolean;
}

/**
 * Project-common destinations (2026-10-21 decider): shown on every stage's tab
 * bar regardless of the active stage. The charter (추진계획) is authored from
 * S8 promotion onward and confirmed in S11 (flow.spec `charter-baseline`), so it
 * lives with S11 for the rail but is one click away from any stage. The
 * milestone register (추진 일정) is likewise stage-spanning — S8 promotion to
 * S12 post-management, with its S12 home.
 */
export const PROJECT_COMMON_TABS: StageTabDef[] = [
  { seg: "/charter", label: tabLabel("charter"), labelKey: tabKey("charter") },
  { seg: "/milestones", label: tabLabel("milestones"), labelKey: tabKey("milestones") },
];

export interface StageTabGroup {
  stage: ProjectStageId;
  name: string;
  /** Catalog key for the localized stage group name (payload.stage_names.<id>). */
  nameKey?: string;
  tabs: StageTabDef[];
  more: StageTabDef[];
  /** Second row shown while a tab with `lens: "financial"` is active (S8 only). */
  subtabs?: StageTabDef[];
}

// 2026-11-21 owner decision: S8 gains 개요 (the project overview page) as its
// FIRST tab, so the cap moves 5 → 6. Every stage must still declare its tabs
// here — the cap is the guard against unbounded tab rows, not a target.
export const MAX_PRIMARY_TABS = 6;

export const STAGE_TAB_GROUPS: StageTabGroup[] = [
  {
    stage: "S8",
    name: catalogText("ko", "payload.stage_names.S8"),
    nameKey: "payload.stage_names.S8",
    // ADR-0169: three parts (사업 목표 / 기술적 타당성 / 재무적 타당성); WACC, 재무분석 and the
    // scenario comparison are the financial sub-tab row. INTERIM-WORDING: labels are provisional.
    tabs: [
      // 2026-11-21 owner decision: the charter summary block (프로젝트 개요 헤딩 +
      // 추진계획 요약 + 프로세스 현황 — app/projects/[id]/page.tsx) is the FIRST S8
      // tab (개요) instead of posing as the 사업 목표 tab: before, that page
      // highlighted 사업 목표 via extraSegs [""], so the post-promotion landing
      // (PromotionPanel router.push(/projects/{id})) showed the charter block
      // under the 사업 목표 highlight. Deep link: /projects/{id}?tab=overview
      // (exact ?tab= match) and bare /projects/{id} (isDefault).
      { seg: "", query: "overview", label: "", labelKey: "common.overview", isDefault: true },
      { seg: "/business-case", query: "goals", label: tabLabel("goals"), labelKey: tabKey("goals") }, // INTERIM-WORDING (ADR-0159)
      {
        seg: "/business-case",
        query: "technical",
        label: tabLabel("technical"),
        labelKey: tabKey("technical"),
        aliases: ["capability"],
        lens: "technical",
      },
      {
        seg: "/business-case",
        query: "financial",
        label: tabLabel("financial"),
        labelKey: tabKey("financial"),
        aliases: ["scenarios", "financial-model", "params", "target-costing"],
        extraSegs: ["/wacc", "/financial-analysis"],
        isDefault: true,
        lens: "financial",
      },
      { seg: "/business-case", query: "targets", label: tabLabel("targets"), labelKey: tabKey("targets") },
      { seg: "/business-case", query: "decision", label: tabLabel("decision"), labelKey: tabKey("decision") },
    ],
    // 2026-10-20 decider: the S8 more-menu's lone "요약" entry (the project overview) was noise —
    // the header's "프로젝트 개요 돌아가기" already reaches it. Empty more = no 더보기 button.
    more: [],
    subtabs: [
      {
        seg: "/business-case",
        query: "financial-model",
        label: tabLabel("financialModel"),
        labelKey: tabKey("financialModel"),
        isDefault: true,
      },
      { seg: "/business-case", query: "scenarios", label: tabLabel("scenarios"), labelKey: tabKey("scenarios") },
      { seg: "/wacc", label: "WACC" },
      { seg: "/financial-analysis", label: tabLabel("financialAnalysis"), labelKey: tabKey("financialAnalysis") },
      { seg: "/business-case", query: "bep", label: tabLabel("bep"), labelKey: tabKey("bep") },
      { seg: "/business-case", query: "params", label: tabLabel("params"), labelKey: tabKey("params") },
      {
        seg: "/business-case",
        query: "target-costing",
        label: tabLabel("targetCosting"),
        labelKey: tabKey("targetCosting"),
      },
    ],
  },
  {
    stage: "S9",
    name: catalogText("ko", "payload.stage_names.S9"),
    nameKey: "payload.stage_names.S9",
    tabs: [
      { seg: "/dd", label: tabLabel("dd"), labelKey: tabKey("dd") },
      { seg: "/proxy-chain", label: tabLabel("proxyChain"), labelKey: tabKey("proxyChain") },
    ],
    // 2026-10-21 decider: the diligence tools (customer CoC, compensation, interviews)
    // are reached from the workspace's "실사 조사 도구" section — hidden from the menu,
    // still S9 pages. The backtest moved to S12 (it compares S8 forecasts with S12
    // actuals — ADR-0123 #3 addendum).
    more: [
      { seg: "/interviews", label: tabLabel("interviews"), labelKey: tabKey("interviews"), hidden: true },
      { seg: "/comp-parity", label: tabLabel("compParity"), labelKey: tabKey("compParity"), hidden: true },
      { seg: "/customer-coc", label: tabLabel("customerCoc"), labelKey: tabKey("customerCoc"), hidden: true },
      { seg: "/risk-heatmap", label: tabLabel("riskHeatmap"), labelKey: tabKey("riskHeatmap"), hidden: true },
    ],
  },
  {
    stage: "S10",
    name: catalogText("ko", "payload.stage_names.S10"),
    nameKey: "payload.stage_names.S10",
    tabs: [
      { seg: "/deal-structure", label: tabLabel("dealStructure"), labelKey: tabKey("dealStructure") },
      // 2026-10-21 decider: "부채·커버넌트"는 차입 및 여신관리 화면 — 용어를 현업 언어로.
      { seg: "/debt", label: tabLabel("debt"), labelKey: tabKey("debt") },
    ],
    more: [
      { seg: "/incentives", label: tabLabel("incentives"), labelKey: tabKey("incentives") },
      { seg: "/sites", label: tabLabel("sites"), labelKey: tabKey("sites") },
      { seg: "/permits", label: tabLabel("permits"), labelKey: tabKey("permits") },
    ],
  },
  {
    stage: "S11",
    name: catalogText("ko", "payload.stage_names.S11"),
    nameKey: "payload.stage_names.S11",
    tabs: [
      { seg: "/ic-review", label: tabLabel("icReview"), labelKey: tabKey("icReview") },
      { seg: "/reports", label: tabLabel("reports"), labelKey: tabKey("reports") },
    ],
    // 2026-10-21 decider: 외부 공유·에이전트 이력은 더보기에서 제외(페이지는 URL로 유지).
    more: [
      { seg: "/share", label: tabLabel("share"), labelKey: tabKey("share"), hidden: true },
      { seg: "/agent-runs", label: tabLabel("agentRuns"), labelKey: tabKey("agentRuns"), hidden: true },
      // Charter home (flow.spec S11 charter-baseline); listed on every stage via PROJECT_COMMON_TABS.
      { seg: "/charter", label: tabLabel("charter"), labelKey: tabKey("charter"), hidden: true },
    ],
  },
  {
    stage: "S12",
    name: catalogText("ko", "payload.stage_names.S12"),
    nameKey: "payload.stage_names.S12",
    tabs: [
      { seg: "/portfolio", label: tabLabel("portfolio"), labelKey: tabKey("portfolio") },
      { seg: "/pmi", label: "PMI" },
    ],
    more: [
      { seg: "/partnership", label: tabLabel("partnership"), labelKey: tabKey("partnership") },
      { seg: "/process", label: tabLabel("process"), labelKey: tabKey("process") },
      { seg: "/timeline", label: tabLabel("timeline"), labelKey: tabKey("timeline") },
      // 2026-10-21 decider: S8 forecast vs S12 actuals belongs with the actuals (ADR-0123 #3 addendum).
      { seg: "/backtest", label: tabLabel("backtest"), labelKey: tabKey("backtest") },
      // Milestone register home (post-management planning); reached from the common link on every stage.
      { seg: "/milestones", label: tabLabel("milestones"), labelKey: tabKey("milestones"), hidden: true },
    ],
  },
];

/** Segment ("" for the overview) of a /projects/{id}/… pathname, or null. */
export function projectSegment(pathname: string): string | null {
  const m = pathname.match(/^\/projects\/[^/]+(\/[^/?#]*)?\/?$/);
  if (!m) return null;
  return m[1] ?? "";
}

/** The stage group that owns a path segment; the overview belongs to S8. */
export function groupForSegment(seg: string): StageTabGroup | null {
  return STAGE_TAB_GROUPS.find((g) => allDefs(g).some((t) => t.seg === seg || t.extraSegs?.includes(seg))) ?? null;
}

/** Every destination a group exposes: primary tabs, more-menu and the sub-tab row. */
export function allDefs(group: StageTabGroup): StageTabDef[] {
  return [...group.tabs, ...group.more, ...(group.subtabs ?? [])];
}

function matchIndex(defs: StageTabDef[], seg: string, tabParam: string | null): number {
  const param = tabParam === null ? null : tabParam.split("#")[0];
  const exact = defs.findIndex(
    (t) =>
      t.seg === seg &&
      t.query !== undefined &&
      param !== null &&
      (t.query === param || (t.aliases?.includes(param) ?? false)),
  );
  if (exact >= 0) return exact;
  const extra = defs.findIndex((t) => t.extraSegs?.includes(seg));
  if (extra >= 0) return extra;
  const plain = defs.findIndex((t) => t.seg === seg && t.query === undefined);
  if (plain >= 0) return plain;
  return defs.findIndex((t) => t.seg === seg && t.isDefault);
}

/** Index into [...tabs, ...more] of the active entry (tab-query match wins). */
export function activeTabIndex(group: StageTabGroup, seg: string, tabParam: string | null): number {
  return matchIndex([...group.tabs, ...group.more], seg, tabParam);
}

/** Index into group.subtabs of the active sub-tab, or -1 when the sub-row is not shown
 * (the active primary tab is not a financial-lens tab, or the group has no sub-row). */
export function activeSubtabIndex(group: StageTabGroup, seg: string, tabParam: string | null): number {
  if (!group.subtabs || group.subtabs.length === 0) return -1;
  const primary = activeTabIndex(group, seg, tabParam);
  const def = primary >= 0 ? [...group.tabs, ...group.more][primary] : undefined;
  if (def?.lens !== "financial") return -1;
  return matchIndex(group.subtabs, seg, tabParam);
}

export function tabHref(projectId: string, t: StageTabDef): string {
  const base = `/projects/${projectId}${t.seg}`;
  return t.query ? `${base}?tab=${t.query}` : base;
}

/** Greenfield has no target axis (ADR-0159): drop the target compare/select tab. */
export function groupForTrack(group: StageTabGroup, track: string | null | undefined): StageTabGroup {
  if (track !== "greenfield") return group;
  const keep = (t: StageTabDef) => !(t.seg === "/business-case" && t.query === "targets");
  return {
    ...group,
    tabs: group.tabs.filter(keep),
    more: group.more.filter(keep),
    ...(group.subtabs ? { subtabs: group.subtabs.filter(keep) } : {}),
  };
}

/**
 * ADR-0161 PMI guard for the tab map: the S12 PMI tab is shown only when
 * `pmiKickoffApplies(track, subTrack)` is true (pass that result in). Pure;
 * every other tab and every group for PMI-applicable projects is returned
 * unchanged (same object identity), so brownfield M&A renders byte-identical.
 */
export function stageTabGroupsFor(
  opts: { pmiApplies: boolean },
  groups: StageTabGroup[] = STAGE_TAB_GROUPS,
): StageTabGroup[] {
  if (opts.pmiApplies) return groups;
  return groups.map((g) =>
    g.tabs.some((t) => t.seg === "/pmi") || g.more.some((t) => t.seg === "/pmi")
      ? { ...g, tabs: g.tabs.filter((t) => t.seg !== "/pmi"), more: g.more.filter((t) => t.seg !== "/pmi") }
      : g,
  );
}
