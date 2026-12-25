// @version 1.0.0
/**
 * Overseas financial provenance UI contract (design §9.2, §11):
 * source+tier+attribution, filing date/link/kind, currency/unit, accounting
 * standard, stated/derived badge + derivation tooltip, verification state,
 * stale badge, missing reason labels, amendment superseded marker; human-pick
 * candidate UI wiring + t() key usage (locale keys reported by the integration
 * step, not edited here).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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
const { buildProvenanceRows, derivationText, unitDisplay } = await import(
  "../../app/web-next/lib/statement-provenance-view.ts"
);

const fakeT = (key: string, values?: Record<string, unknown>): string => {
  if (key.startsWith("reason.")) return `reason:${key.slice("reason.".length)}`;
  if (key.startsWith("unitKind.")) return `unit:${key.slice("unitKind.".length)}`;
  if (key === "originDerived") return "Derived";
  if (key === "originStated") return "Stated";
  if (key === "staleBadge") return "STALE";
  if (key === "amendmentSuperseded") return "AMENDMENT_SUPERSEDED";
  if (key === "missingLabel") return "Missing";
  if (key === "missingNoReason") return "No reason";
  return values ? `${key}:${JSON.stringify(values)}` : key;
};

const baseFact = (over: Record<string, unknown> = {}) => ({
  accountCode: "ifrs-full_Revenue",
  conceptTag: "us-gaap:Revenues",
  value: 200_000_000,
  unitCode: "usd",
  unitScale: 1,
  unitKind: "monetary",
  currency: "USD",
  accountingStandard: "US_GAAP",
  factOrigin: "stated",
  derivation: null,
  derivationNote: null,
  periodStart: "2024-01-01",
  periodEnd: "2024-12-31",
  periodKind: "duration",
  fiscalYear: 2024,
  fiscalPeriod: "FY",
  source: {
    code: "sec_edgar",
    displayName: "U.S. SEC EDGAR",
    tier: "A",
    attribution: "Source: U.S. SEC EDGAR — official filing data",
  },
  filing: {
    id: "0000320193-25-000001",
    kind: "10-K",
    url: "https://www.sec.gov/Archives/edgar/data/320193/filing-index.htm",
    date: "2025-02-01",
    acceptedAt: "2025-02-01T16:00:00Z",
  },
  reliabilityGrade: "A",
  verificationState: "verified",
  isActive: true,
  stale: false,
  ...over,
});

describe("statement provenance view model", () => {
  test("unit display covers currency scale labels", () => {
    expect(unitDisplay("USD", "usd", 1)).toBe("USD");
    expect(unitDisplay("USD", "usd_m", 1_000_000)).toBe("USD millions");
    expect(unitDisplay("KRW", "krw_b", 1_000_000_000)).toBe("KRW billions");
  });

  test("derived fact exposes formula/note, stated has no tooltip", () => {
    const stated = baseFact();
    expect(derivationText(stated as never)).toBeNull();
    const derived = baseFact({
      factOrigin: "derived",
      derivation: { formula: "annual - ytd_9m", op: "subtract" },
    });
    expect(derivationText(derived as never)).toContain("annual - ytd_9m");
    expect(derivationText({ ...derived, derivationNote: "Q4 derived" } as never)).toBe("Q4 derived");
  });

  test("rows flatten source/filing/standard/origin/stale/superseded metadata", () => {
    const [row] = buildProvenanceRows([
      baseFact({ stale: true, supersededBy: "newer_fact", unitScale: 1_000_000, unitCode: "usd_m" }) as never,
    ]);
    expect(row.sourceName).toBe("U.S. SEC EDGAR");
    expect(row.sourceTier).toBe("A");
    expect(row.attribution).toContain("SEC EDGAR");
    expect(row.filingKind).toBe("10-K");
    expect(row.filingDate).toBe("2025-02-01");
    expect(row.filingUrl).toContain("sec.gov");
    expect(row.currency).toBe("USD");
    expect(row.unitDisplay).toBe("USD millions");
    expect(row.accountingStandard).toBe("US_GAAP");
    expect(row.originLabel).toBe("STATED");
    expect(row.verificationState).toBe("verified");
    expect(row.stale).toBe(true);
    expect(row.amendmentSuperseded).toBe(true);
  });
});

describe("StatementProvenanceTable render (§9.2 states)", () => {
  test("renders source, filing link/date/kind, currency/unit, standard, badges and missing reasons", () => {
    const html = renderToStaticMarkup(
      createElement(StatementProvenanceTable, {
        facts: [
          baseFact(),
          baseFact({
            accountCode: "ifrs-full_ProfitLoss",
            conceptTag: "us-gaap:NetIncomeLoss",
            factOrigin: "derived",
            derivation: { formula: "annual - ytd_9m", op: "subtract" },
            stale: true,
            supersededBy: "x",
            verificationState: "verified",
          }),
          baseFact({
            accountCode: "ifrs-full_Assets",
            conceptTag: "us-gaap:Assets",
            verificationState: "unverified",
            reliabilityGrade: "C",
          }),
        ],
        missing: [{ account_code: "ifrs-full_Equity", reason_code: "JURISDICTION_MISSING" }],
        t: fakeT,
      }),
    );
    expect(html).toContain("overseas-statement-provenance");
    expect(html).toContain('aria-label="tableAria"');
    // source + tier + attribution
    expect(html).toContain("U.S. SEC EDGAR");
    expect(html).toContain("(A)");
    expect(html).toContain("Source: U.S. SEC EDGAR — official filing data");
    // filing date + iso link + kind
    expect(html).toContain("10-K");
    expect(html).toContain("2025-02-01");
    expect(html).toContain("https://www.sec.gov/Archives/edgar/data/320193/filing-index.htm");
    // currency / unit / accounting standard
    expect(html).toContain("USD");
    expect(html).toContain("US_GAAP");
    // stated/derived badges + derivation tooltip
    expect(html).toContain("Stated");
    expect(html).toContain("Derived");
    expect(html).toContain('title="annual - ytd_9m · subtract"');
    // verification states incl. unverified (C)
    expect(html).toContain("verified");
    expect(html).toContain("unverified");
    // stale + amendment superseded badges
    expect(html).toContain("STALE");
    expect(html).toContain("AMENDMENT_SUPERSEDED");
    // missing account + reason label
    expect(html).toContain("ifrs-full_Equity");
    expect(html).toContain("JURISDICTION_MISSING");
    expect(html).toContain("reason:JURISDICTION_MISSING");
  });
});

describe("UI source contract", () => {
  const root = join(import.meta.dirname, "../..");
  const provenance = readFileSync(join(root, "app/web-next/components/StatementProvenancePanel.tsx"), "utf8");
  const picker = readFileSync(join(root, "app/web-next/components/FinancialSourceCandidatesPanel.tsx"), "utf8");
  const companyPage = readFileSync(join(root, "app/web-next/app/companies/[companyId]/page.tsx"), "utf8");

  test("provenance panel translates every label via t() (no hardcoded Korean UI copy)", () => {
    for (const key of [
      "tableAria",
      "tableCaption",
      "colAccount",
      "colPeriod",
      "colValue",
      "colStandard",
      "colOrigin",
      "colSource",
      "colVerification",
      "originStated",
      "originDerived",
      "staleBadge",
      "amendmentSuperseded",
      "missingAria",
      "missingLabel",
      "missingNoReason",
      "sectionAria",
      "sectionHeading",
      "intro",
    ]) {
      expect(provenance).toContain(`t("${key}"`);
    }
    expect(provenance).not.toMatch(/[\uAC00-\uD7A3]/);
    expect(companyPage).toContain("StatementProvenancePanel");
    expect(companyPage).toContain("FinancialSourceCandidatesPanel");
  });

  test("candidate picker loads candidates, calls choose with Idempotency-Key and is read-only for viewers", () => {
    expect(picker).toContain("/financial-sources/candidates?source_code=");
    expect(picker).toContain("/financial-sources/choose");
    expect(picker).toContain("Idempotency-Key");
    expect(picker).toContain('resolution_state === "ambiguous"');
    expect(picker).toContain('role="status"');
    expect(picker).toContain("canAct");
    expect(picker).not.toMatch(/[\uAC00-\uD7A3]/);
    for (const key of [
      "sectionAria",
      "sectionHeading",
      "loadFailed",
      "loading",
      "stateNotResolved",
      "lastFiling",
      "pickHeading",
      "pickHint",
      "pickViewerOnly",
      "noCandidates",
      "formerName",
      "chooseAria",
      "choosing",
      "choose",
      "chosen",
      "chooseFailed",
    ]) {
      expect(picker).toContain(key);
    }
  });
});
