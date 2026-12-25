// @version 1.0.0
/**
 * A reversed composite path must never be presented as one headline CAGR
 * (design 2026-12-13-cagr-leg-segmentation §3.4.2; numeric review N1).
 *
 * The stored `consistency.bottomUpCagr` is a required number, so a reversed path
 * stores its LAST leg there. These tests fix (a) that a negative cell rate is
 * already refused by the pre-save gate, (b) that the stored fields then say
 * `basis: "last_leg"` with the break year and every leg, and (c) that the
 * rendering and prompt surfaces print those legs rather than a bare figure.
 */

import { expect, test } from "bun:test";
import { cagrLegs } from "../../app/web-next/lib/cagr-legs.ts";
import { checkMatrixConsistency, type SizingMatrix } from "../../app/web-next/lib/market-sizing.ts";
import {
  cagrNumberFromLegs,
  compositePathPoints,
  rollupCagr,
  rollupCagrLegs,
  storedCagrFields,
} from "../../app/web-next/lib/market-sizing-derivation.ts";
import {
  cagrLegsText,
  cagrPromptValue,
  printsAsHeadline,
  storedCagrView,
} from "../../app/web-next/lib/sizing-cagr-display.ts";

/** The numeric review's U-shaped composite: whole span +0.35%, last leg +14.39%. */
const U_SHAPED = [100, 80, 77.5, 85.63, 101.41];
const YEARS = ["2026", "2027", "2028", "2029", "2030"];

const uShapedLegs = () => cagrLegs(U_SHAPED.map((value, i) => ({ period: YEARS[i], value })));

const matrixWith = (
  cagrBase: Record<string, Record<string, number>>,
): Pick<SizingMatrix, "regions" | "baseline2026" | "cagrBase" | "anchor" | "segments"> => ({
  anchor: { total: 200 } as SizingMatrix["anchor"],
  regions: [{ code: "R", label: "R", weight: 100, mix: { A: 50, B: 50 }, adjustment: "" }],
  segments: [
    { code: "A", label: "A" },
    { code: "B", label: "B" },
  ],
  baseline2026: { R: { A: 100, B: 100 } },
  cagrBase,
});

test("N1 — a negative cell rate is refused before save, so a stored reversal is not reachable by writing one", () => {
  const codes = checkMatrixConsistency(matrixWith({ R: { A: 0.3, B: -0.9 } })).map((v) => v.code);
  expect(codes).toContain("CAGR_RANGE");
  // The same matrix with in-range rates raises no CAGR_RANGE violation.
  const inRange = checkMatrixConsistency(matrixWith({ R: { A: 0.2, B: 0.1 } })).map((v) => v.code);
  expect(inRange).not.toContain("CAGR_RANGE");
});

test("N1 — the U-shaped path has no whole-period headline; its last leg is +14.39%", () => {
  const result = uShapedLegs();
  expect(result.status).toBe("one_break");
  expect(result.breakPeriod).toBe("2028");
  expect(result.headline).toBeNull();
  expect(result.legs.at(-1)?.cagr).toBeCloseTo(0.1439, 4);
  // The reversal-spanning figure a reader would otherwise be shown:
  const wholeSpan = (U_SHAPED[4] / U_SHAPED[0]) ** (1 / 4) - 1;
  expect(wholeSpan * 100).toBeCloseTo(0.35, 2);
});

test("N1 — the stored fields make the last leg self-describing (basis, break year, legs)", () => {
  const fields = storedCagrFields(uShapedLegs());
  expect(fields.bottomUpCagrBasis).toBe("last_leg");
  expect(fields.bottomUpCagrBreakPeriod).toBe("2028");
  expect(fields.bottomUpCagrLegs?.map((leg) => [leg.fromPeriod, leg.toPeriod])).toEqual([
    ["2026", "2028"],
    ["2028", "2030"],
  ]);
  expect(fields.bottomUpCagrLegs?.[0].cagrPct).toBeCloseTo(-11.96, 1);
  expect(fields.bottomUpCagrLegs?.[1].cagrPct).toBeCloseTo(14.39, 1);
  // A monotone matrix stays exactly as it was — one basis, no legs.
  expect(
    storedCagrFields(cagrLegs([100, 105, 110, 115, 120].map((value, i) => ({ period: YEARS[i], value })))),
  ).toEqual({
    bottomUpCagrBasis: "single",
  });
});

test("N1 — a matrix whose composite path reverses stores the last leg WITH its basis", () => {
  // Cells are clamped to [0, 0.25] on the derivation path, so the reversal class is a
  // hand-entered/legacy table — the input §5.3.2 says the rule must survive.
  const baseline2026 = { R: { A: 100, B: 100 } };
  const cagrBase = { R: { A: 0.3, B: -0.9 } };
  const legs = rollupCagrLegs(200, baseline2026, cagrBase, ["R"], ["A", "B"], 4);
  expect(legs.status).toBe("one_break");
  const fields = storedCagrFields(legs);
  expect(fields.bottomUpCagrBasis).toBe("last_leg");
  expect(fields.bottomUpCagrLegs?.length).toBe(2);
  // The number is the last leg, and it is NOT the reversal-spanning average.
  const spanning =
    (compositePathPoints(200, baseline2026, cagrBase, ["R"], ["A", "B"], 4).at(-1)?.value as number) / 200;
  expect(rollupCagr(200, baseline2026, cagrBase, ["R"], ["A", "B"], 4)).toBeCloseTo(cagrNumberFromLegs(legs), 12);
  expect(
    Math.abs(rollupCagr(200, baseline2026, cagrBase, ["R"], ["A", "B"], 4) - (spanning ** 0.25 - 1)),
  ).toBeGreaterThan(0.01);
});

test("N1 — the view marks a reversed value leg-only and never prints it as a headline", () => {
  const fields = storedCagrFields(uShapedLegs());
  const view = storedCagrView({ bottomUpCagr: 14.4, ...fields });
  expect(view.legOnly).toBe(true);
  expect(printsAsHeadline(view)).toBe(false);
  expect(view.breakPeriod).toBe("2028");
  expect(cagrLegsText(view.legs)).toContain("2026→2028");
  expect(cagrLegsText(view.legs)).toContain("2028→2030");
  // A monotone matrix still prints as a headline.
  expect(printsAsHeadline(storedCagrView({ bottomUpCagr: 6.2, bottomUpCagrBasis: "single" }))).toBe(true);
  // A non-finite stored value is not a number at all — no "NaN%".
  expect(storedCagrView({ bottomUpCagr: Number.NaN }).value).toBeNull();
  expect(cagrPromptValue({ bottomUpCagr: Number.NaN })).toBe("n/a");
});

test("N1 — a prompt carrying the figure also carries its legs", () => {
  const fields = storedCagrFields(uShapedLegs());
  const prompt = cagrPromptValue({ bottomUpCagr: 14.4, ...fields });
  expect(prompt).toContain("last leg only");
  expect(prompt).toContain("2026→2028");
  expect(prompt).toContain("2028→2030");
  // The reversal-spanning rate is not what any prompt receives.
  expect(cagrPromptValue({ bottomUpCagr: 6.2, bottomUpCagrBasis: "single" })).toBe("6.20%");
});

// ── rendering — the bare figure may never be the whole surface ──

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
const { StoredCagrValue } = (await import(`${WEB}/components/stages/market/StoredCagrValue.tsx`)) as {
  StoredCagrValue: unknown;
};

const render = (consistency: Record<string, unknown>, locale: "ko" | "en"): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      createElement(StoredCagrValue, { consistency }),
    ),
  );

for (const locale of ["ko", "en"] as const) {
  test(`N1 — the rendered surface (${locale}) carries the legs beside the last-leg rate`, () => {
    const html = render({ bottomUpCagr: 14.4, ...storedCagrFields(uShapedLegs()) }, locale);
    expect(html).toContain("14.40%");
    expect(html).toContain("2026→2028");
    expect(html).toContain("2028→2030");
    expect(html).toContain("2028");
    // The bare figure alone is exactly what must never appear.
    expect(html).not.toMatch(/^<span[^>]*>14\.40%<\/span>$/);
  });
}

test("N1 — a monotone stored rate renders unchanged, and a non-finite one reads as not measured", () => {
  expect(render({ bottomUpCagr: 6.2, bottomUpCagrBasis: "single" }, "ko")).toContain("6.20%");
  const nan = render({ bottomUpCagr: Number.NaN }, "ko");
  expect(nan).not.toContain("NaN");
  expect(nan).toContain("미측정");
});
