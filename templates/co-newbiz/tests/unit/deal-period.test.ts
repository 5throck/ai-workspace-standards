// @version 1.1.0
/**
 * Deal board period grouping — pure rules (design 2026-12-13-deals-period-grouping
 * §8 tests 1–6, 10, 11; default fold rule revised 2026-12-14, §3 decision 2).
 * No DOM: the repo has no jsdom/happy-dom, so the render seam is pinned
 * separately in deals-period-board.test.ts.
 *
 * The buckets are pinned to Asia/Seoul on purpose: a UTC server would put a
 * 2027-01-01 08:00 KST registration in the 2026-12 group.
 */
import { describe, expect, test } from "bun:test";
import {
  BOARD_TIME_ZONE,
  boardDateText,
  defaultOpenGroupIds,
  filterByScope,
  formatOpenIds,
  GROUP_RENDER_CAP,
  groupByMonth,
  groupIsOpen,
  monthBucket,
  monthGroupId,
  parseOpenIds,
  parsePeriodScope,
  periodLabel,
  periodOptions,
  periodSelectorMode,
  PERIOD_CHIP_LIMIT,
  resolveOpenGroupIds,
  SCOPE_ALL,
  UNKNOWN_GROUP_ID,
  visibleCardCount,
  yearLabel,
} from "../../app/web-next/lib/deal-period.ts";

type Card = { id: string; name: string; createdAt?: string | null; queryText?: string };

const card = (id: string, createdAt: string | null | undefined, name = id): Card => ({
  id,
  name,
  createdAt,
  queryText: name,
});

const NOW = new Date("2026-12-13T03:00:00Z"); // 2026-12-13 12:00 KST

describe("deal-period — Seoul-fixed buckets", () => {
  test("the display time zone is pinned to Asia/Seoul", () => {
    expect(BOARD_TIME_ZONE).toBe("Asia/Seoul");
  });

  test("month boundaries land on the KST month, not the UTC one", () => {
    expect(monthBucket("2026-12-31T14:59:00Z")).toEqual({ year: 2026, month: 12 }); // 23:59 KST
    expect(monthBucket("2026-12-31T15:00:00Z")).toEqual({ year: 2027, month: 1 }); // 00:00 KST
    expect(monthBucket("2026-12-31T23:59:00Z")).toEqual({ year: 2027, month: 1 }); // 08:59 KST
    expect(monthBucket("2027-01-01T08:00:00+09:00")).toEqual({ year: 2027, month: 1 });
    expect(monthGroupId("2026-11-20T01:00:00Z")).toBe("2026-11");
  });

  test("the card date text is a Seoul-fixed YYYY-MM-DD", () => {
    expect(boardDateText("2026-12-04T15:30:00Z")).toBe("2026-12-05"); // 00:30 KST next day
    expect(boardDateText("2026-12-04T14:30:00Z")).toBe("2026-12-04");
    expect(boardDateText(null)).toBeNull();
    expect(boardDateText("not a date")).toBeNull();
  });
});

describe("deal-period — grouping", () => {
  test("cards group by year/month, newest group first, counts correct", () => {
    const groups = groupByMonth([
      card("a", "2026-12-02T00:00:00Z"),
      card("b", "2026-12-20T00:00:00Z"),
      card("c", "2026-11-05T00:00:00Z"),
      card("d", "2025-03-05T00:00:00Z"),
    ]);
    expect(groups.map((g) => g.id)).toEqual(["2026-12", "2026-11", "2025-03"]);
    expect(groups.map((g) => g.items.length)).toEqual([2, 1, 1]);
    expect(groups[0].year).toBe(2026);
    expect(groups[0].month).toBe(12);
  });

  test("a missing or unparseable date lands in ONE trailing group, never sorted as 1970", () => {
    const groups = groupByMonth([
      card("nodate", undefined),
      card("bad", "nope"),
      card("dated", "2026-12-02T00:00:00Z"),
    ]);
    expect(groups.map((g) => g.id)).toEqual(["2026-12", UNKNOWN_GROUP_ID]);
    expect(
      groups
        .at(-1)
        ?.items.map((c) => c.id)
        .sort(),
    ).toEqual(["bad", "nodate"]);
    expect(groups.at(-1)?.year).toBeNull();
  });

  test("invariant: group counts sum to the filtered card count (nothing lost or duplicated)", () => {
    const cards = [
      ...Array.from({ length: 30 }, (_, i) => card(`n${i}`, "2026-12-01T00:00:00Z")),
      ...Array.from({ length: 12 }, (_, i) => card(`o${i}`, "2026-11-01T00:00:00Z")),
      card("x", null),
    ];
    const groups = groupByMonth(cards);
    expect(groups.reduce((n, g) => n + g.items.length, 0)).toBe(cards.length);
  });

  test("sorting applies inside a group and keeps ties in input order (stable)", () => {
    const sameDay = [
      card("first", "2026-12-04T01:00:00Z"),
      card("second", "2026-12-04T01:00:00Z"),
      card("third", "2026-12-04T01:00:00Z"),
    ];
    expect(groupByMonth(sameDay, { sort: "newest" })[0].items.map((c) => c.id)).toEqual(["first", "second", "third"]);
    expect(groupByMonth([...sameDay].reverse(), { sort: "newest" })[0].items.map((c) => c.id)).toEqual([
      "third",
      "second",
      "first",
    ]);
    const mixed = [card("old", "2026-12-01T00:00:00Z"), card("new", "2026-12-20T00:00:00Z")];
    expect(groupByMonth(mixed, { sort: "newest" })[0].items.map((c) => c.id)).toEqual(["new", "old"]);
    expect(groupByMonth(mixed, { sort: "oldest" })[0].items.map((c) => c.id)).toEqual(["old", "new"]);
    expect(groupByMonth(mixed, { sort: "name" })[0].items.map((c) => c.id)).toEqual(["new", "old"]);
  });
});

describe("deal-period — scope and default fold state", () => {
  const groups = [
    { id: "2026-12", year: 2026, month: 12 },
    { id: "2026-11", year: 2026, month: 11 },
    { id: "2026-10", year: 2026, month: 10 },
    { id: "2025-12", year: 2025, month: 12 },
    { id: UNKNOWN_GROUP_ID, year: null, month: null },
  ];

  test("only the most recent month opens; every older group stays collapsed", () => {
    expect(defaultOpenGroupIds(groups)).toEqual(["2026-12"]);
  });

  test("the newest group wins across the year boundary (January)", () => {
    expect(
      defaultOpenGroupIds([
        { id: "2026-01", year: 2026, month: 1 },
        { id: "2025-12", year: 2025, month: 12 },
        { id: "2025-11", year: 2025, month: 11 },
      ]),
    ).toEqual(["2026-01"]);
  });

  test("an empty current month opens the newest NON-empty group, not nothing", () => {
    // 2027-01 has no cards, so it is not rendered (design §7). The board must
    // open 2026-12 instead of collapsing everything.
    expect(
      defaultOpenGroupIds([
        { id: "2026-12", year: 2026, month: 12 },
        { id: "2026-11", year: 2026, month: 11 },
      ]),
    ).toEqual(["2026-12"]);
    // The newest card two months back → that group opens.
    expect(
      defaultOpenGroupIds([
        { id: "2026-10", year: 2026, month: 10 },
        { id: "2026-09", year: 2026, month: 9 },
      ]),
    ).toEqual(["2026-10"]);
    // Only the no-date group exists → nothing opens.
    expect(defaultOpenGroupIds([{ id: UNKNOWN_GROUP_ID, year: null, month: null }])).toEqual([]);
  });

  test("the rule is order-independent (newest by year, then month)", () => {
    expect(defaultOpenGroupIds([...groups].reverse())).toEqual(["2026-12"]);
  });

  test("an unknown-date group never opens by default", () => {
    expect(defaultOpenGroupIds(groups)).not.toContain(UNKNOWN_GROUP_ID);
    expect(
      defaultOpenGroupIds([
        { id: UNKNOWN_GROUP_ID, year: null, month: null },
        { id: "2026-11", year: 2026, month: 11 },
      ]),
    ).toEqual(["2026-11"]);
  });

  test("a narrowed scope opens its own newest month (a single month opens itself)", () => {
    expect(defaultOpenGroupIds([{ id: "2026-10", year: 2026, month: 10 }])).toEqual(["2026-10"]);
    // A narrowed past year opens its newest month only — no longer all 12.
    expect(defaultOpenGroupIds(groups.filter((g) => g.year === 2025))).toEqual(["2025-12"]);
  });

  test("a group the user expanded survives the default on re-render", () => {
    // First visit: the default (newest only).
    const firstVisit = resolveOpenGroupIds(groups, null);
    expect(firstVisit).toEqual(["2026-12"]);
    // The user expands 2026-10 as well — that set is written to ?open=…
    const userOpen = [...firstVisit, "2026-10"];
    expect(resolveOpenGroupIds(groups, userOpen)).toEqual(["2026-12", "2026-10"]);
    // Collapsing the default-open month keeps the user's own choice, not the default.
    expect(resolveOpenGroupIds(groups, ["2026-10"])).toEqual(["2026-10"]);
  });

  test("an explicit fold list wins; an EMPTY list means 'all collapsed' (no snap-back)", () => {
    expect(resolveOpenGroupIds(groups, null)).toEqual(["2026-12"]);
    expect(resolveOpenGroupIds(groups, [])).toEqual([]);
    expect(resolveOpenGroupIds(groups, ["2026-10", "2099-01"])).toEqual(["2026-10"]);
  });

  test("scope filtering keeps only the scoped month, and no-date cards only under all", () => {
    const cards = [
      card("dec", "2026-12-02T00:00:00Z"),
      card("nov", "2026-11-02T00:00:00Z"),
      card("old", "2025-11-02T00:00:00Z"),
      card("x", null),
    ];
    expect(filterByScope(cards, "2026-11").map((c) => c.id)).toEqual(["nov"]);
    expect(filterByScope(cards, "2025").map((c) => c.id)).toEqual(["old"]);
    expect(filterByScope(cards, SCOPE_ALL).map((c) => c.id)).toEqual(["dec", "nov", "old", "x"]);
  });
});

describe("deal-period — search over the grouped board", () => {
  test("search filters before grouping, so a collapsed month surfaces its match", () => {
    const cards = [
      card("dec-hit", "2026-12-02T00:00:00Z", "Alpha deal"),
      card("nov-miss", "2026-11-02T00:00:00Z", "Beta deal"),
      card("oct-hit", "2026-10-02T00:00:00Z", "Alpha second"),
    ];
    const needle = "alpha";
    const searched = cards.filter((c) => c.queryText?.toLowerCase().includes(needle));
    const groups = groupByMonth(searched);
    expect(groups.map((g) => g.id)).toEqual(["2026-12", "2026-10"]);
    // Folded state for this scope: 2026-10 is not the newest group, so collapsed.
    const openIds = resolveOpenGroupIds(groups, null);
    expect(groupIsOpen("2026-10", openIds, false)).toBe(false);
    // While the query is active every result group is forced open — the match
    // cannot hide behind a fold …
    expect(groupIsOpen("2026-10", openIds, true)).toBe(true);
    // … and clearing the query restores the user's fold state.
    expect(groupIsOpen("2026-10", openIds, false)).toBe(false);
  });
});

describe("deal-period — render cap and selector", () => {
  test("24 cards per group, +24 per show-more round, never more than the group holds", () => {
    expect(GROUP_RENDER_CAP).toBe(24);
    expect(visibleCardCount(120, 0)).toBe(24);
    expect(visibleCardCount(120, 1)).toBe(48);
    expect(visibleCardCount(5, 0)).toBe(5);
    expect(visibleCardCount(5, 3)).toBe(5);
    expect(visibleCardCount(0, -1)).toBe(0);
  });

  test("period options list years and months newest-first and drop unknown dates", () => {
    const options = periodOptions([
      card("a", "2026-12-02T00:00:00Z"),
      card("b", "2025-03-02T00:00:00Z"),
      card("c", "2026-11-02T00:00:00Z"),
      card("x", null),
    ]);
    expect(options.years).toEqual([2026, 2025]);
    expect(options.months).toEqual(["2026-12", "2026-11", "2025-03"]);
  });

  test(`above ${PERIOD_CHIP_LIMIT} month groups the chip row becomes two selects`, () => {
    expect(periodSelectorMode(12)).toBe("chips");
    expect(periodSelectorMode(13)).toBe("select");
  });

  test("group labels come from Intl, so no per-month catalog keys are needed", () => {
    expect(periodLabel({ year: 2026, month: 12 }, "ko")).toContain("12월");
    expect(periodLabel({ year: 2026, month: 12 }, "ko")).toContain("2026");
    expect(periodLabel({ year: 2026, month: 12 }, "en")).toBe("December 2026");
    expect(periodLabel({ year: null, month: null }, "en")).toBeNull();
    expect(yearLabel(2026, "en")).toBe("2026");
    expect(yearLabel(2026, "ko")).toContain("2026");
  });
});

describe("deal-period — URL parameters", () => {
  test("an absent or invalid period falls back to this year", () => {
    expect(parsePeriodScope(null, NOW)).toBe("2026");
    expect(parsePeriodScope(undefined, NOW)).toBe("2026");
    expect(parsePeriodScope("nonsense", NOW)).toBe("2026");
    expect(parsePeriodScope("2026-13", NOW)).toBe("2026");
    expect(parsePeriodScope(SCOPE_ALL, NOW)).toBe(SCOPE_ALL);
    expect(parsePeriodScope("2025", NOW)).toBe("2025");
    expect(parsePeriodScope("2026-11", NOW)).toBe("2026-11");
  });

  test("the fold list distinguishes absent (defaults) from empty (all collapsed)", () => {
    expect(parseOpenIds(null)).toBeNull();
    expect(parseOpenIds("")).toEqual([]);
    expect(parseOpenIds("2026-12, 2026-11")).toEqual(["2026-12", "2026-11"]);
    expect(formatOpenIds(new Set(["2026-11", "2026-12"]))).toBe("2026-11,2026-12");
    expect(formatOpenIds([])).toBe("");
  });
});
