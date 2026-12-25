// S1 region allocation table (SizingCharts RegionTable) — fixed column grid
// (design 2026-12-15-s1-geography-table-column-alignment §7). The segment count is dynamic, so the
// colgroup is computed from the total column count; a long 주요 조정 cell must not squeeze the numeric columns.
import { describe, expect, test } from "bun:test";

const WEB = "../../app/web-next";
const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
};
const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
  NextIntlClientProvider: unknown;
};
const ko = (await import(`${WEB}/locales/ko.json`)).default as Record<string, unknown>;
const en = (await import(`${WEB}/locales/en.json`)).default as Record<string, unknown>;
const { RegionTable } = (await import(`${WEB}/components/stages/market/SizingCharts.tsx`)) as { RegionTable: unknown };
const { regionAllocationColPct } = (await import(`${WEB}/components/stages/market/constants.ts`)) as {
  regionAllocationColPct: (n: number) => number[];
};

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

const segCodes = (n: number) => Array.from({ length: n }, (_, i) => `seg${i + 1}`);
const matrixOf = (nSeg: number, adjustment: string, prior = false) => {
  const codes = segCodes(nSeg);
  const mix = Object.fromEntries(codes.map((c) => [c, 100 / nSeg]));
  const regions = ["north_america", "europe"].map((code, i) => ({
    code,
    label: code === "europe" ? "유럽" : "북미",
    weight: 50,
    mix,
    adjustment: i === 0 ? adjustment : "짧은 조정",
    ...(prior ? { priorWeight: 48, weightDeviationPp: 2 } : {}),
  }));
  return {
    segments: codes.map((c, i) => ({ code: c, label: `세그먼트 ${i + 1} 긴 이름` })),
    regions,
    baseline2026: Object.fromEntries(regions.map((r) => [r.code, Object.fromEntries(codes.map((c) => [c, 1]))])),
    cagrBase: {},
    anchor: {
      total: 30,
      ...(prior ? { regionPrior: { state: "selected", selected: { label: "외부 자료", year: 2025 }, pool: {} } } : {}),
    },
  } as never;
};

const colgroupWidths = (html: string) =>
  [...(html.match(/<colgroup>.*?<\/colgroup>/)?.[0] ?? "").matchAll(/width:([\d.]+)%/g)].map((m) => Number(m[1]));
const headerCount = (html: string) => (html.match(/<thead>.*?<\/thead>/s)?.[0].match(/<th(?=[\s>])/g) ?? []).length;

describe("regionAllocationColPct preset", () => {
  test("sums to 100 and is positive for every column count 1..20", () => {
    for (let n = 1; n <= 20; n++) {
      const w = regionAllocationColPct(n);
      expect(w.length).toBe(n);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 1);
      for (const x of w) expect(x).toBeGreaterThan(0);
    }
  });

  test("region and 2026 columns are fixed; notes takes the remainder with a 24% floor", () => {
    for (let n = 4; n <= 20; n++) {
      const w = regionAllocationColPct(n);
      expect(w[0]).toBe(14);
      expect(w[n - 2]).toBe(14);
      expect(w[n - 1]).toBeGreaterThanOrEqual(24 - 0.01);
    }
    // 2 segments: 6 columns -> 3 numeric at the 11% cap, notes 100-14-14-33 = 39
    expect(regionAllocationColPct(6)).toEqual([14, 11, 11, 11, 14, 39]);
  });
});

describe("RegionTable renders a fixed grid sized to the segment count", () => {
  const long = "아주 긴 조정 문장이 계속 이어져서 수치 열을 밀어내려고 한다 ".repeat(12);
  for (const nSeg of [2, 5]) {
    test(`${nSeg} segments — table-fixed-pct, one col per header, sums to 100, long note wraps in its own cell`, () => {
      const html = render(createElement(RegionTable, { matrix: matrixOf(nSeg, long) }));
      expect(html).toMatch(/<table[^>]*table-fixed-pct tmin-64/);
      const w = colgroupWidths(html);
      expect(w.length).toBe(nSeg + 4);
      expect(w.length).toBe(headerCount(html));
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 1);
      expect(html).toContain('class="table-scroll"');
      // numeric cells are right-aligned/nowrap via col-num; the long note is not truncated
      expect(html).toContain('class="col-num tabular-nums"');
      expect(html).not.toContain("cell-truncate");
    });
  }

  test("prior column adds two columns to the grid", () => {
    const html = render(createElement(RegionTable, { matrix: matrixOf(2, "조정", true) }));
    const w = colgroupWidths(html);
    expect(w.length).toBe(2 + 6);
    expect(w.length).toBe(headerCount(html));
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 1);
  });

  test("en — same grid", () => {
    const html = render(createElement(RegionTable, { matrix: matrixOf(3, long) }), "en");
    expect(colgroupWidths(html).length).toBe(7);
  });
});
