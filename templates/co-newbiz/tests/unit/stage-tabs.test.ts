// Wave U-1 stage-tab map (design §3.4): max 5 primary tabs, overflow for the
// long tail, and every former ProjectSubNav destination stays reachable.
import { describe, expect, test } from "bun:test";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  MAX_PRIMARY_TABS,
  activeSubtabIndex,
  allDefs,
  groupForTrack,
  PROJECT_COMMON_TABS,
  stageTabGroupsFor,
  STAGE_TAB_GROUPS,
  activeTabIndex,
  groupForSegment,
  projectSegment,
  tabHref,
} from "../../app/web-next/lib/stage-tabs.ts";

const PROJECT_DIR = join(import.meta.dirname, "../../app/web-next/app/projects/[id]");

describe("stage tabs", () => {
  test("at most MAX_PRIMARY_TABS primary tabs per stage; first two cover the primary job", () => {
    for (const g of STAGE_TAB_GROUPS) {
      expect(g.tabs.length).toBeGreaterThanOrEqual(2);
      expect(g.tabs.length).toBeLessThanOrEqual(MAX_PRIMARY_TABS);
    }
  });

  test("every project sub-page route is reachable from some stage tab (no orphans)", () => {
    const reachable = new Set(STAGE_TAB_GROUPS.flatMap((g) => allDefs(g).map((t) => t.seg)));
    const pages = readdirSync(PROJECT_DIR).filter((e) => statSync(join(PROJECT_DIR, e)).isDirectory());
    const orphans = pages.filter((p) => !reachable.has(`/${p}`));
    expect(orphans).toEqual([]);
  });

  test("no duplicate destinations across groups", () => {
    const keys = STAGE_TAB_GROUPS.flatMap((g) => [...g.tabs, ...g.more].map((t) => `${t.seg}|${t.query ?? ""}`));
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("segment parsing and group lookup", () => {
    expect(projectSegment("/projects/p1")).toBe("");
    expect(projectSegment("/projects/p1/dd")).toBe("/dd");
    expect(projectSegment("/deals/p1/s4")).toBeNull();
    expect(groupForSegment("")?.stage).toBe("S8");
    expect(groupForSegment("/debt")?.stage).toBe("S10");
    expect(groupForSegment("/timeline")?.stage).toBe("S12");
  });

  test("active tab: ?tab= match wins, else the plain page entry", () => {
    const s8 = groupForSegment("/business-case")!;
    const all = [...s8.tabs, ...s8.more];
    // Moved keys highlight the financial primary tab; their own entry is in the financial sub-tab row.
    for (const k of ["financial-model", "params", "target-costing"])
      expect(all[activeTabIndex(s8, "/business-case", k)].label).toBe("재무적 타당성");
    expect(all[activeTabIndex(s8, "/business-case", "decision")].label).toBe("결정");
    // ADR-0169: the default analysis view (no or unknown ?tab=) highlights 재무적 타당성.
    expect(all[activeTabIndex(s8, "/business-case", null)].label).toBe("재무적 타당성");
    expect(all[activeTabIndex(s8, "/business-case", "bogus")].label).toBe("재무적 타당성");
    expect(all[activeTabIndex(s8, "/business-case", "scenarios")].label).toBe("재무적 타당성");
    expect(all[activeTabIndex(s8, "/wacc", null)].label).toBe("재무적 타당성");
    expect(all[activeTabIndex(s8, "/financial-analysis", null)].label).toBe("재무적 타당성");
    expect(all[activeTabIndex(s8, "/business-case", "goals")].label).toBe("사업 목표");
    expect(all[activeTabIndex(s8, "/business-case", "technical")].label).toBe("기술적 타당성");
    expect(all[activeTabIndex(s8, "/business-case", "capability")].label).toBe("기술적 타당성");
    expect(all[activeTabIndex(s8, "/business-case", "targets")].label).toBe("대상 비교·선정");
    expect(all[activeTabIndex(s8, "/business-case", "decision")].label).toBe("결정");
    expect(tabHref("p1", { seg: "/business-case", query: "target-costing", label: "x" })).toBe(
      "/projects/p1/business-case?tab=target-costing",
    );
  });

  test("financial sub-tab row shows only under the financial lens (ADR-0169)", () => {
    const s8 = groupForSegment("/business-case")!;
    expect(s8.tabs.length).toBeLessThanOrEqual(MAX_PRIMARY_TABS);
    const sub = (seg: string, tab: string | null) => s8.subtabs![activeSubtabIndex(s8, seg, tab)]?.label;
    expect(sub("/business-case", null)).toBe("설명·생성·권고");
    expect(sub("/business-case", "scenarios")).toBe("시나리오 비교");
    expect(sub("/wacc", null)).toBe("WACC");
    expect(sub("/financial-analysis", null)).toBe("대상회사");
    expect(sub("/business-case", "financial-model")).toBe("설명·생성·권고");
    expect(sub("/business-case", "params")).toBe("파라미터·스냅샷");
    expect(sub("/business-case", "target-costing")).toBe("타겟코스팅");
    for (const t of ["goals", "technical", "targets", "decision"])
      expect(activeSubtabIndex(s8, "/business-case", t)).toBe(-1);
  });

  test("S8 sub-tab and more-menu membership; deep links stay reachable", () => {
    const s8 = groupForSegment("/business-case")!;
    expect(s8.subtabs!.map((t) => t.query ?? t.seg)).toEqual([
      "financial-model",
      "scenarios",
      "/wacc",
      "/financial-analysis",
      "bep",
      "params",
      "target-costing",
    ]);
    expect(s8.more).toEqual([]); // 2026-10-20 decider: no 더보기 on S8 (the lone 요약 entry was dropped)
    expect(allDefs(s8).some((t) => t.query === "financial-model")).toBe(true);
  });

  test("the risk heatmap moved to the S9 more-menu, next to the diligence inputs it aggregates (2026-10-17 round 2)", () => {
    const s9 = groupForSegment("/dd")!;
    expect(s9.more.map((t) => t.seg)).toContain("/risk-heatmap");
    const s8 = groupForSegment("/business-case")!;
    expect(allDefs(s8).map((t) => t.seg)).not.toContain("/risk-heatmap");
  });

  test("greenfield drops the targets tab; unknown ?tab=targets lands on the financial lens", () => {
    const gf = groupForTrack(groupForSegment("/business-case")!, "greenfield");
    // tabs[0] is 개요 (labelKey-resolved, code label empty — see the owner-decision test below).
    expect(gf.tabs.slice(1).map((t) => t.label)).toEqual(["사업 목표", "기술적 타당성", "재무적 타당성", "결정"]);
    expect([...gf.tabs, ...gf.more][activeTabIndex(gf, "/business-case", "targets")].label).toBe("재무적 타당성");
  });

  test("(2026-11-21 owner decision) 개요 is S8's first tab; the overview page stops posing as 사업 목표", () => {
    const s8 = groupForSegment("")!;
    expect(s8.stage).toBe("S8");
    const [first] = s8.tabs;
    expect(first).toMatchObject({ seg: "", query: "overview", labelKey: "common.overview" });
    // The label resolves at render (StageTabs labelOf → common.overview = 개요/Overview); a new
    // Hangul code line here would breach the i18n-lint Korean baseline.
    expect(first.label).toBe("");
    // Deep links: bare /projects/{id} and /projects/{id}?tab=overview both highlight 개요…
    const all = [...s8.tabs, ...s8.more];
    expect(all[activeTabIndex(s8, "", null)]).toBe(first);
    expect(all[activeTabIndex(s8, "", "overview")]).toBe(first);
    expect(tabHref("p1", first)).toBe("/projects/p1?tab=overview");
    // …and 사업 목표 keeps only business-case content: no seg-"" claim remains.
    expect(s8.tabs.some((t) => t.extraSegs?.includes(""))).toBe(false);
    expect(all[activeTabIndex(s8, "/business-case", "goals")].label).toBe("사업 목표");
  });

  test("(2026-10-21 decider) the backtest is an S12 surface — S8 forecast vs S12 actuals, not diligence", () => {
    const s9 = groupForSegment("/interviews")!;
    const s12 = groupForSegment("/backtest")!;
    expect(s9.stage).toBe("S9");
    expect(s12.stage).toBe("S12");
    expect(s9.more.map((t) => t.seg)).not.toContain("/backtest");
    expect(s12.more.map((t) => t.seg)).toContain("/backtest");
  });

  test("(2026-10-21 decider) the diligence tools stay S9 pages but are menu-less (reached from the workspace section)", () => {
    for (const seg of ["/interviews", "/comp-parity", "/customer-coc"]) {
      const g = groupForSegment(seg)!;
      expect(g.stage).toBe("S9");
      expect(g.more.find((t) => t.seg === seg)?.hidden).toBe(true);
    }
    const s9 = groupForSegment("/interviews")!;
    // 2026-10-21 decider(2차): the heatmap card lives in the workspace tools row — the menu hides it too.
    expect(s9.more.filter((t) => !t.hidden).map((t) => t.seg)).toEqual([]);
  });

  test("(2026-10-21 decider) the charter and the milestone register are project-common tabs", () => {
    expect(groupForSegment("/charter")?.stage).toBe("S11");
    const s12 = STAGE_TAB_GROUPS.find((g) => g.stage === "S12")!;
    expect([...s12.tabs, ...s12.more].map((t) => t.seg)).not.toContain("/charter");
    expect(PROJECT_COMMON_TABS).toEqual([
      { seg: "/charter", label: "추진계획(차터)", labelKey: "components.stageTabs.tab.charter" },
      { seg: "/milestones", label: "마일스톤", labelKey: "components.stageTabs.tab.milestones" },
    ]);
  });

  test("(2026-10-21) the milestone register's home is S12 (post-management planning), reached from the common link", () => {
    expect(groupForSegment("/milestones")?.stage).toBe("S12");
    const s12 = STAGE_TAB_GROUPS.find((g) => g.stage === "S12")!;
    expect(s12.more.find((t) => t.seg === "/milestones")?.hidden).toBe(true);
  });

  test("PMI stays a listed S12 tab only when applicable (ADR-0161); non-applicable projects lose it", () => {
    const s12 = STAGE_TAB_GROUPS.find((g) => g.stage === "S12")!;
    expect(s12.tabs.map((t) => t.seg)).toContain("/pmi");
    const without = stageTabGroupsFor({ pmiApplies: false }).find((g) => g.stage === "S12")!;
    expect(without.tabs.map((t) => t.seg)).not.toContain("/pmi");
  });
});
