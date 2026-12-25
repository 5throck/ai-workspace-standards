// @version 1.0.0
/**
 * /deals period groups — render seam (design 2026-12-13-deals-period-grouping
 * §8 tests 7–11, 13, plus both-locale rendering). The repo has no jsdom, so the
 * pure views are rendered with renderToStaticMarkup (the GrowthBannerViews
 * pattern) and the mount-level facts are pinned by source assertions.
 *
 * Pinned here:
 *   - the group header is a REAL h2 > button[aria-expanded][aria-controls] and
 *     the controlled panel exists under that id;
 *   - the count is text (badge + sr-only unit), never colour alone;
 *   - collapsing moves focus to the header button when the click came from
 *     inside the panel (WCAG 2.4.3) — the button is the keyboard control
 *     (Enter/Space are native), so no roving tabindex is needed;
 *   - the header is not sticky;
 *   - the 24-card cap yields a "show more (N left)" control;
 *   - the chip row switches to two labelled selects above 12 month groups;
 *   - both locales render.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// biome-ignore lint/suspicious/noExplicitAny: test reads untyped module namespaces and JSON catalogs
type Loose = any;
const WEB = join(import.meta.dirname, "../../app/web-next");
const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as Loose;
const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as Loose;
const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as Loose;
const ko = (await import(`${WEB}/locales/ko.json`)).default as Record<string, Loose>;
const en = (await import(`${WEB}/locales/en.json`)).default as Record<string, Loose>;
const { PeriodGroupSection, periodPanelId } = (await import(`${WEB}/components/deals/PeriodGroupSection.tsx`)) as Loose;
const { PeriodSelector } = (await import(`${WEB}/components/deals/PeriodSelector.tsx`)) as Loose;
const { DealFunnel } = (await import(`${WEB}/components/deals/DealFunnel.tsx`)) as Loose;

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date("2026-12-13T03:00:00Z"), timeZone: "Asia/Seoul" },
      el,
    ),
  );

const noop = () => {};
const section = (over: Record<string, unknown> = {}) =>
  createElement(PeriodGroupSection, {
    group: { id: "2026-12", year: 2026, month: 12, count: 8 },
    label: "2026년 12월",
    open: false,
    rendered: 8,
    onToggle: noop,
    onMore: noop,
    children: createElement("p", null, "body"),
    ...over,
  });

describe("PeriodGroupSection — disclosure semantics (design §6)", () => {
  test("an h2 holds the group header button, collapsed by default", () => {
    const html = render(section());
    expect(html).toContain("<h2");
    expect(html).toContain("<button");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('type="button"');
  });

  test("aria-controls names a panel that actually exists, and it is hidden while collapsed", () => {
    const html = render(section());
    const controls = html.match(/aria-controls="([^"]+)"/)?.[1];
    expect(controls).toBe(periodPanelId("2026-12"));
    expect(html).toContain(`id="${controls}"`);
    expect(html).toMatch(new RegExp(`id="${controls}"[^>]*hidden`));
  });

  test("expanded renders aria-expanded=true and the panel is no longer hidden", () => {
    const html = render(section({ open: true }));
    expect(html).toContain('aria-expanded="true"');
    expect(html).not.toMatch(new RegExp(`id="${periodPanelId("2026-12")}"[^>]*hidden`));
    expect(html).toContain("body");
  });

  test("the count is text with an sr-only unit — the badge is never the only carrier", () => {
    const html = render(section());
    expect(html).toContain('class="funnel-count tabular-nums"');
    expect(html).toContain('<span class="sr-only">건</span>');
    const enHtml = render(section(), "en");
    expect(enHtml).toContain('<span class="sr-only">items</span>');
  });

  test("the header carries no sticky positioning", () => {
    const src = readFileSync(join(WEB, "components/deals/PeriodGroupSection.tsx"), "utf8")
      .replace(/\/\/.*$/gm, "")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    expect(src.toLowerCase()).not.toContain("sticky");
  });

  test("collapsing with focus inside the panel sends focus back to the header button", () => {
    const src = readFileSync(join(WEB, "components/deals/PeriodGroupSection.tsx"), "utf8").replace(/\s+/g, "");
    // click-time check, then a commit-time focus restore
    expect(src).toContain("panelRef.current?.contains(document.activeElement)");
    expect(src).toContain("buttonRef.current?.focus()");
    expect(src).toContain("if(!open&&restoreFocus.current)");
  });

  test("keyboard operation needs no roving tabindex: the header IS a button", () => {
    const html = render(section());
    expect(html).toContain("<button");
    expect(html).not.toContain("tabindex");
    expect(html).not.toContain("tabIndex");
  });

  test("while a search is active the header has no toggle and the body is visible", () => {
    // Search results are always expanded; a button that cannot change anything
    // would be a control that does nothing.
    const html = render(section({ collapsible: false, open: false }));
    expect(html).not.toContain("aria-expanded");
    expect(html).not.toContain("<button");
    expect(html).not.toMatch(new RegExp(`id="${periodPanelId("2026-12")}"[^>]*hidden`));
  });
});

describe("PeriodGroupSection — render cap (design §4, §7)", () => {
  test("a capped group offers 'show more' with the remaining count", () => {
    const html = render(section({ group: { id: "2026-12", year: 2026, month: 12, count: 120 }, rendered: 24 }));
    expect(html).toContain("더 보기 (96건 남음)");
    expect(
      render(section({ group: { id: "2026-12", year: 2026, month: 12, count: 120 }, rendered: 120 })),
    ).not.toContain("더 보기");
  });

  test("the unknown-date group label renders from the catalog", () => {
    const html = render(section({ label: "날짜 미상", group: { id: "unknown", year: null, month: null, count: 1 } }));
    expect(html).toContain("날짜 미상");
    expect(render(section({ label: "Date unknown" }), "en")).toContain("Date unknown");
  });
});

describe("PeriodSelector — scope chips and select fallback (design §3.2)", () => {
  const options = { years: [2026, 2025], months: ["2026-12", "2026-11", "2025-03"] };

  test("chips carry aria-pressed and mark the current scope", () => {
    const html = render(createElement(PeriodSelector, { scopeId: "2026-12", options, locale: "ko", onChange: noop }));
    expect(html).toContain('aria-pressed="true"');
    expect(html.match(/aria-pressed="false"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain("2026-12");
    expect(html).toContain("올해");
  });

  test("above 12 month groups it renders two labelled selects instead of chips", () => {
    const months = Array.from({ length: 13 }, (_, i) => `2026-${String(13 - i).padStart(2, "0")}`);
    const html = render(
      createElement(PeriodSelector, {
        scopeId: "2026",
        options: { years: [2026], months },
        locale: "ko",
        onChange: noop,
      }),
    );
    expect(html.match(/<select/g)?.length).toBe(2);
    expect(html).toContain("연도 선택");
    expect(html).toContain("월 선택");
    expect(html).not.toContain("aria-pressed");
  });
});

describe("DealFunnel — the card date (design §3.3)", () => {
  const card = {
    kind: "opportunity" as const,
    id: "o1",
    name: "Alpha deal",
    queryText: "Alpha deal",
    stage: "S2",
    stageLabel: "S2",
    holdLabelKeys: null,
    tone: "gray" as const,
    hold: false,
    track: null,
    meta: "매력도 — · 시너지 —",
    href: "/deals/o1",
    createdAt: "2026-12-04T01:00:00Z",
    dateText: "2026-12-04",
  };

  test("the registration date is rendered in the existing meta row", () => {
    const html = render(createElement(DealFunnel, { cards: [card], paused: {} }));
    expect(html).toContain("2026-12-04");
    expect(html).toContain("funnel-card-meta");
  });

  test("the paused banner still renders from the batched state map", () => {
    const html = render(
      createElement(DealFunnel, {
        cards: [card],
        paused: { o1: { reason: "manual_input:S2", link: "/deals/o1/s2" } },
      }),
    );
    expect(html).toContain("파이프라인 일시정지");
    expect(html).toContain("재개 →");
  });
});

describe("locale catalog — /deals period keys", () => {
  const leaves = (o: unknown, prefix = ""): string[] =>
    Object.entries(o as Record<string, unknown>).flatMap(([k, v]) =>
      v && typeof v === "object" ? leaves(v, `${prefix}${k}.`) : [`${prefix}${k}`],
    );
  const dealsOf = (catalog: Record<string, Loose>) => catalog.pages.deals as Record<string, unknown>;

  test("ko and en carry the same pages.deals keys, none empty", () => {
    const k = leaves(dealsOf(ko)).sort();
    const e = leaves(dealsOf(en)).sort();
    expect(k).toEqual(e);
    for (const [locale, catalog] of [
      ["ko", ko],
      ["en", en],
    ] as const) {
      for (const key of leaves(dealsOf(catalog))) {
        const value = key
          .split(".")
          .reduce<Loose>((n, part) => (n && typeof n === "object" ? n[part] : undefined), dealsOf(catalog));
        expect(String(value).length, `${locale}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  test("every new period/sort key exists in both locales", () => {
    const keys = [
      "periodLabel",
      "periodGroup",
      "periodThisYear",
      "periodAllYears",
      "periodAllMonths",
      "periodYearAria",
      "periodMonthAria",
      "periodUnknown",
      "periodExpand",
      "periodCollapse",
      "countUnit",
      "loadMore",
      "sortAria",
      "sortNewest",
      "sortOldest",
      "sortName",
      "sortActivity",
      "sortActivityNote",
      "activityOn",
      "searchResults",
      "noMatches",
      "noMatchesInPeriod",
      "periodAllCta",
      "clearSearch",
    ];
    for (const locale of [ko, en]) {
      for (const key of keys) expect(typeof dealsOf(locale)[key], key).toBe("string");
    }
  });
});
