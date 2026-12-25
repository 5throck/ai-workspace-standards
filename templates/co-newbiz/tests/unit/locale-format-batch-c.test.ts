// Batch C locale formatting (ADR-0230 / design 2026-12-17-locale-formatting-batch-c):
// formatPct is locale-aware (Intl number format, two-decimal standard kept),
// date/number/currency/collator helpers take an explicit locale, and the S5/S8
// unit formatters render English instead of Korean suffixes.
import { describe, expect, test } from "bun:test";
import {
  KRW_MILLIONS_UNIT,
  compareLocalizedText,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatFixed,
  formatInteger,
  formatKrwMillionsPlain,
  formatNumber,
  formatPct,
  formatPercent,
  krwMillionsUnit,
  localeCollator,
  pctPoints,
} from "../../app/web-next/lib/format.ts";
import { intlTag } from "../../app/web-next/i18n/config.ts";
import { fmtNpvEok } from "../../app/web-next/lib/npv-format.ts";
import { amountUnitLabel, formatEok, formatKrwM } from "../../app/web-next/lib/capability-cost-lines.ts";
import { formatStaffingKrwM } from "../../app/web-next/lib/staffing-plan.ts";
import { formatSiFactor } from "../../app/web-next/lib/master-data-view.ts";
import { buildJudgementDetail } from "../../app/web-next/lib/capability-judgement-view.ts";
import { summarizeTriangulation } from "../../app/web-next/lib/interview-triangulation.ts";
import { selectGroupExtraMembers } from "../../app/web-next/lib/capability-holding-context.ts";

describe("formatPct — locale-aware number formatting", () => {
  test("ko keeps the two-decimal rendering", () => {
    expect(formatPct(0.0584)).toBe("5.84%");
    expect(formatPct(5.84, { unit: "percent" })).toBe("5.84%");
    expect(formatPct(0.05)).toBe("5.00%");
    expect(formatPct(-0.00001)).toBe("0.00%");
    expect(formatPct(12345.678, { unit: "percent" })).toBe("12345.68%");
  });

  test("en matches ko decimal punctuation but honours the explicit locale", () => {
    expect(formatPct(0.0584, { locale: "en" })).toBe("5.84%");
    expect(formatPct(0.0584, { locale: "en-US" })).toBe("5.84%");
  });

  test("signed/suffix/empty behaviour is locale-independent", () => {
    expect(formatPct(0, { signed: true, locale: "en" })).toBe("0.00%");
    expect(formatPct(null, { locale: "en" })).toBe("—");
    expect(formatPct(Number.NaN, { locale: "en" })).toBe("—");
    expect(formatPct(0.07, { suffix: "", locale: "en" })).toBe("7.00");
    expect(formatPct(3.4, { unit: "percent", signed: true, locale: "en" })).toBe("+3.40%");
    expect(pctPoints(-1.2345, { unit: "percent", signed: true, locale: "en" })).toBe("-1.23%p");
  });

  test("ja preview formats through its registry Intl tag (ja-JP)", () => {
    expect(formatPct(0.0584, { locale: "ja" })).toBe("5.84%");
    expect(formatNumber(1234.5, "ja", { maximumFractionDigits: 1 })).toBe("1,234.5");
    expect(formatInteger(1234, "ja")).toBe("1,234");
    expect(formatDate("2026-10-23T12:00:00Z", "ja")).toBe("2026/10/23");
    const iso = "2026-10-23T12:00:00Z";
    expect(formatDateTime(iso, "ja")).toContain("2026");
  });

  test("a locale outside the registry fails closed to the default ko formatting", () => {
    // The locale set lives in i18n/locales.json; an injected fourth locale is
    // covered by i18n-parity.test.ts (createLocaleConfig), while formatters
    // fail closed to ko for codes the registry does not declare.
    expect(formatPct(0.0584, { locale: "xx" })).toBe("5.84%");
  });
});

describe("explicit-locale number/date/currency helpers", () => {
  test("formatFixed and formatNumber use the requested locale", () => {
    expect(formatFixed(1.5, 2, "ko")).toBe("1.50");
    expect(formatFixed(1.5, 2, "en")).toBe("1.50");
    expect(formatNumber(1234567.891, "ko", { maximumFractionDigits: 0 })).toBe("1,234,568");
    expect(formatNumber(1234.5, "en", { maximumFractionDigits: 1 })).toBe("1,234.5");
    expect(formatInteger(1234, "en")).toBe("1,234");
    expect(formatPercent(0.125, "en", { maximumFractionDigits: 2 })).toBe("12.5%");
  });

  test("formatCurrency uses Intl currency style in the requested locale", () => {
    // ko and en differ in the currency marker, proving the explicit locale reaches Intl.
    expect(formatCurrency(1234.5, "USD", "ko")).toContain("US$");
    expect(formatCurrency(1234.5, "USD", "en")).toContain("$1,234.50");
    expect(formatCurrency(1234.5, "USD", "en")).not.toContain("US$");
  });

  test("formatDate / formatDateTime never depend on the browser default", () => {
    const iso = "2026-10-23T12:00:00Z";
    expect(formatDate(iso, "ko")).toBe("2026. 10. 23.");
    expect(formatDate(iso, "en")).toBe("Oct 23, 2026");
    expect(formatDateTime(iso, "ko")).toContain("2026");
    expect(formatDateTime(iso, "en")).toContain("2026");
    // A code outside the registry falls back to ko instead of the host locale.
    expect(formatDate(iso, "xx")).toBe("2026. 10. 23.");
    expect(formatDate(iso, "ja")).toBe("2026/10/23");
  });

  test("the locale registry maps ko/en/ja to their BCP 47 tags", () => {
    expect(intlTag("ko")).toBe("ko-KR");
    expect(intlTag("en")).toBe("en-US");
    expect(intlTag("ja")).toBe("ja-JP");
  });
});

describe("locale collator for display-name sorting", () => {
  test("sorts user-visible names with the locale collator and caches per locale", () => {
    expect(compareLocalizedText("a", "b", "ko")).toBeLessThan(0);
    expect(["나", "가"].sort((a, b) => compareLocalizedText(a, b, "ko"))).toEqual(["가", "나"]);
    expect(["item10", "item2"].sort((a, b) => compareLocalizedText(a, b, "en", { numeric: true }))).toEqual([
      "item2",
      "item10",
    ]);
    expect(localeCollator("ko")).toBe(localeCollator("ko"));
    expect(localeCollator("en").resolvedOptions().locale.toLowerCase()).toContain("en");
    expect(localeCollator("ko").resolvedOptions().locale.toLowerCase()).toContain("ko");
  });

  test("display-name sort call sites accept a locale", () => {
    const rows = [
      { id: "1", company_name: "Beta", group_id: "g" },
      { id: "2", company_name: "alpha", group_id: "g" },
    ];
    const sorted = selectGroupExtraMembers(rows, [{ id: "0", company_name: "scope", group_id: "g" }], 8, "en");
    expect(sorted.map((r) => r.id)).toEqual(["2", "1"]);
    const tri = summarizeTriangulation(
      [
        { claim: "b claim", interviewee: "A", evidence_ref: "r1" },
        { claim: "a claim", interviewee: "B", evidence_ref: "r2" },
      ],
      "en",
    );
    expect(tri.claims.map((c) => c.claim)).toEqual(["a claim", "b claim"]);
  });
});

describe("locale unit formatters — ko preserved, en uses English units", () => {
  test("capability-cost-lines unit formatters", () => {
    expect(formatKrwM(1250)).toBe("1,250백만원");
    expect(formatKrwM(1250, "en")).toBe("1,250 million KRW");
    expect(formatEok(1234)).toBe("12.34억");
    expect(formatEok(1234, "en")).toBe("12.34 ×100M KRW");
    expect(amountUnitLabel("krw_m")).toBe("백만원");
    expect(amountUnitLabel("krw_m", "KRW", "en")).toBe("million KRW");
    expect(amountUnitLabel("fx_eok", "USD", "ko")).toBe("억 USD");
    expect(amountUnitLabel("fx_eok", "USD", "en")).toBe("100 million USD");
  });

  test("staffing, NPV and SI factor formatters", () => {
    expect(formatStaffingKrwM(1234.5)).toBe("1,234.5백만원");
    expect(formatStaffingKrwM(1234.5, "en")).toBe("1,234.5 million KRW");
    expect(fmtNpvEok(239_412, "ko")).toBe("2,394억원");
    expect(fmtNpvEok(239_412, "en")).toBe("KRW 240B");
    const names = { man: "만", eok: "억", jo: "조" };
    expect(formatSiFactor(1e8, "ko", names)).toBe("1억");
    expect(formatSiFactor(1e8, "en")).toBe("100,000,000");
  });

  test("capability judgement detail months are catalog-rendered", () => {
    expect(
      buildJudgementDetail({ resolution: "partner", expectedLevel: "업계 평균", months: "12", grade: "high" }),
    ).toContain("12개월");
    expect(
      buildJudgementDetail({ resolution: "partner", expectedLevel: "Average", months: "12", grade: "high" }, "en"),
    ).toContain("12 months");
  });

  test("KRW-millions helpers remain unchanged", () => {
    expect(KRW_MILLIONS_UNIT).toBe("백만 원");
    expect(krwMillionsUnit("en")).toBe("KRW millions");
    expect(formatNumber(1234, "en")).toBe("1,234");
    expect(formatKrwMillionsPlain(1234567.8, "en")).toBe("1,234,568");
  });
});

const WEB = "../../app/web-next";
const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
};
const { StatementProvenanceTable } = (await import(`${WEB}/components/StatementProvenancePanel.tsx`)) as {
  StatementProvenanceTable: unknown;
};

describe("StatementProvenanceTable value rendering follows the explicit locale", () => {
  const fact = {
    accountCode: "ifrs-full_Revenue",
    conceptTag: "us-gaap:Revenues",
    value: 200_000_000,
    unitCode: "usd",
    unitScale: 1,
    unitKind: "monetary",
    currency: "USD",
    accountingStandard: "US_GAAP",
    factOrigin: "stated",
    periodStart: "2024-01-01",
    periodEnd: "2024-12-31",
    periodKind: "duration",
    fiscalYear: 2024,
    fiscalPeriod: "FY",
    source: { code: "sec_edgar", displayName: "U.S. SEC EDGAR", tier: "A", attribution: "Source" },
    filing: { id: "f1", kind: "10-K", url: "https://example.test", date: "2025-02-01" },
    reliabilityGrade: "A",
    verificationState: "verified",
    isActive: true,
    stale: false,
  };
  const t = (key: string) => key;

  test("the explicit locale prop drives the formatted value", () => {
    const enHtml = renderToStaticMarkup(createElement(StatementProvenanceTable, { facts: [fact], t, locale: "en" }));
    expect(enHtml).toContain("200,000,000 USD");
    // An unregistered code falls back to ko, never to the host/browser locale.
    const fallbackHtml = renderToStaticMarkup(
      createElement(StatementProvenanceTable, { facts: [fact], t, locale: "ja" }),
    );
    expect(fallbackHtml).toContain("200,000,000 USD");
  });
});
