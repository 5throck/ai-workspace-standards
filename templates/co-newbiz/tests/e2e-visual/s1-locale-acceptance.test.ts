// S1 end-to-end acceptance (ADR-0230 / design 2026-12-16-llm-output-locale
// §11.5 item 3): with cookie NEXT_LOCALE=en, open the S1 market analysis page
// of a seeded English-generated analysis and assert no Hangul appears in the
// result container except inside data-i18n-exempt="user-data" nodes, then
// switch to ko and assert the fallback badge appears (the source is en and no
// ko translation row exists).
//
// Harness convention: tests/scenarios/_support/harness.ts boots the production
// build against a throwaway, seeded SQLite database on an ephemeral loopback
// port and tears both down. It deliberately never binds the operator's dev
// port 7748 or the Docker production port / DB 7749 (the design's "never 7749"
// boundary); this suite therefore never touches 7749 (or 7748) and cleans up
// its temp DB/server in afterAll.
//
// Run: bun test tests/e2e-visual/s1-locale-acceptance.test.ts
//   (or: bun run test:visual)
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { startApp, type TestApp } from "../scenarios/_support/harness.ts";
import { browserAvailable, launchBrowser, loginThroughUi, visit, type Session } from "../scenarios/_support/browser.ts";
import type { Browser } from "../scenarios/_support/playwright.ts";
import { getDb } from "../../db/client.ts";
import { insertLocalizedSourceRows } from "../../app/web-next/lib/localization/source-writes.ts";
import { encodeProseRef, prose } from "../../app/web-next/lib/localization/prose.ts";
import { seedS1ToS12Demo } from "../../scripts/co-newbiz/seed-s1-s12-demo.ts";

const INDUSTRY_ID = "e2e-s1-locale-industry";
const ANALYSIS_ID = "e2e-s1-locale-analysis";
const VERSION_ID = "e2e-s1-locale-version-1";
const DEAL_ID = "demo-s1-s12-opportunity";
const NOW = "2026-12-16T00:00:00.000Z";

function seededPayload() {
  return {
    methodology: "systematic-market-sizing v1.3.0",
    meta: { outputLocale: "en" },
    stepSummaries: [
      {
        step: 1,
        summary: "Market structure defined for hydraulic breakers in English.",
        source: "llm",
        summaryCodes: [],
        pendingInputs: [],
      },
      {
        step: 2,
        summary: "Base market size estimated from the primary source.",
        source: "llm",
        summaryCodes: [prose("payload.s1.step2.single_source_suffix")],
        pendingInputs: [prose("payload.s1.pending.hops")],
      },
      {
        step: 3,
        summary: "Allocation uses the national single-region axis.",
        source: "llm",
        summaryCodes: [],
        pendingInputs: [prose("payload.s1.pending.step3.weight_validation")],
      },
      {
        step: 4,
        summary: "Per-cell CAGR and scenario band recorded.",
        source: "llm",
        summaryCodes: [],
        pendingInputs: [],
      },
      {
        step: 5,
        summary: "External forecast gap checked against the primary source.",
        source: "llm",
        summaryCodes: [],
        pendingInputs: [prose("payload.s1.pending.step5b.primary_forecast_source")],
      },
      {
        step: 6,
        summary: "Filing cross-validation recorded.",
        source: "llm",
        summaryCodes: [],
        pendingInputs: [prose("payload.s1.pending.step6.filing_check")],
      },
      { step: 7, summary: "Limitations listed.", source: "llm", summaryCodes: [], pendingInputs: [] },
      { step: 8, summary: "Registry status checked.", source: "llm", summaryCodes: [], pendingInputs: [] },
    ],
    matrix: {
      industryLabel: "Hydraulic breakers",
      provenance: "llm-estimate",
      marketGeography: "domestic",
      segments: [{ code: "core", label: "Core" }],
      regions: [
        {
          code: "KR",
          label: "South Korea",
          weight: 100,
          mix: { core: 100 },
          adjustment: prose("payload.s1.region_note.domestic.single_region", { mode: "none" }),
        },
      ],
      baseline2026: { KR: { core: 100 } },
      cagrBase: { KR: { core: 0.08 } },
      primarySource: {
        label: "한국 시장 보고서",
        url: "https://example.com/korea-market-report",
        origin: "pool",
        raw: { sizeB: 100, year: 2026, sourceType: "web_research" },
        toAnchor2026: { anchorTotal: 100, method: "same_year", factor: 1 },
        rankKeys: {
          recordedReference: 0,
          consensusTier: 0,
          periodDistance: 0,
          definitionFit: 0,
          publicationTier: 0,
          identityOrder: 0,
        },
      },
      anchor: {
        total: 100,
        distinctVerified: 1,
        sources: [
          {
            label: "한국 시장 보고서",
            estimate: 100,
            status: "consensus",
            sourceUrl: "https://example.com/korea-market-report",
            methodology: prose("payload.s1.source_note.web_extract_methodology", { year: "2026" }),
            note: [prose("payload.s1.source_note.web_extract_note")],
          },
        ],
      },
      chainGrade: { grade: "C", statisticalHops: 0, note: prose("payload.s1.chain_grade.note") },
      chainDirection: {
        position: "midstream",
        note: prose("payload.s1.chain_direction.note_fallback"),
        relatedIndustries: [{ relation: "\uC804\uBC29", name: "한국 산업", note: null }],
      },
      competitive: {
        structure: prose("payload.s1.competitive.structure_fallback"),
        players: [
          {
            name: "국내 리더 기업",
            tier: "leader",
            note: prose("payload.s1.competitive.player_note", { note: "Leading supplier" }),
            attributes: [{ label: "Share", value: "12%" }],
          },
        ],
      },
      qualitative: {
        opportunityFactors: [prose("payload.s1.qualitative.opportunity_fallback")],
        riskFactors: [prose("payload.s1.qualitative.risk_fallback")],
        sources: [
          { title: "한국 시장 리포트", url: "https://example.com/qualitative-report", snippet: "원문 인용 문장" },
        ],
      },
      externalForecast: {
        sourceLabel: "한국 시장 보고서",
        targetYear: 2030,
        marketSize: 150,
        cagr: 0.08,
        ourMarketSize: 100,
        gapPct: 0,
        cagrGapPct: 0,
        sourceUrl: "https://example.com/korea-market-report",
        note: prose("payload.s1.external_forecast.note.web_extract"),
        gapAnalysis: prose("payload.s1.external_forecast.gap_analysis_fallback"),
        newDrivers: ["New demand driver"],
      },
      consistency: {
        bottomUpCagr: 8,
        topDownCagr: 8,
        tolerance: prose("payload.s1.tolerance.same_source"),
        warnings: [
          {
            code: "forecast_incoherent",
            detail: prose("payload.s1.warning.forecast_incoherent", {
              detail: "Extracted forecast exceeds the anchor range",
            }),
            section: "consistency",
          },
        ],
      },
      crossValidation: [
        {
          claim: prose("payload.s1.cross_validation.fallback_claim"),
          status: "confirmed",
          evidence: prose("payload.s1.cross_validation.fallback_evidence"),
        },
      ],
      verificationLedger: [],
      demandPipeline: [
        {
          tier: 1,
          project: "한국 프로젝트",
          status: prose("payload.s1.demand_pipeline.status_fallback"),
          scope: "domestic",
        },
      ],
      regulatoryComparison: [
        {
          jurisdiction: "대한민국",
          item: "허가",
          status: prose("payload.s1.regulatory_comparison.status_fallback"),
          confirmedDirectly: false,
          scope: "domestic",
        },
      ],
      limitations: [prose("payload.s1.limitations.anchor_unset")],
      ragCapRecommendation: { grade: "amber", rationale: prose("payload.s1.rag_cap.rationale") },
      sectionConfidence: [
        {
          section: prose("payload.s1.section.anchor"),
          grade: "C",
          note: prose("payload.s1.section_note.anchor.verified", { verifiedCount: 3, count: 3 }),
        },
      ],
    },
  };
}

let app: TestApp;
let browser: Browser;
let session: Session;

beforeAll(async () => {
  if (!browserAvailable()) {
    console.log("⚠️  Chromium unavailable — skipping S1 locale acceptance suite.");
    return;
  }
  app = await startApp("s1-locale-acceptance", {
    seed: ({ dbPath, analystId }) => {
      // A deal carrier makes the S1 tab route (/deals/{id}/s1?industry=...) render
      // the embedded MarketAnalysisStage. The seed also writes demo data; the
      // result container under test is scoped to the selected industry below.
      seedS1ToS12Demo(dbPath, { humanDecisions: false, subTrackDd: false, gateDecisions: false });
      const db = getDb(dbPath);
      db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
        INDUSTRY_ID,
        "29199",
        "Hydraulic breaker manufacturing",
        "Hydraulic breaker manufacturing",
        NOW,
      ]);
      db.run(
        `INSERT INTO market_sizing_analysis
           (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, market_geography, output_locale)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [ANALYSIS_ID, INDUSTRY_ID, "completed", 8, "v1", analystId, NOW, NOW, "domestic", "en"],
      );
      const payload = seededPayload();
      db.run(
        `INSERT INTO market_sizing_version
           (id, analysis_id, version_no, payload, changelog, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [
          VERSION_ID,
          ANALYSIS_ID,
          1,
          JSON.stringify(payload),
          encodeProseRef(prose("payload.s1.changelog.first")),
          "e2e-seed",
          NOW,
          "C",
          0,
          "Current analysis — English source rows seeded for the locale acceptance suite.",
        ],
      );
      insertLocalizedSourceRows(db, {
        entityType: "market_sizing_version",
        entityId: VERSION_ID,
        payload,
        locale: "en",
        createdBy: "e2e-seed",
        createdAt: NOW,
      });
    },
  });
  browser = await launchBrowser();
  session = await loginThroughUi(browser, app, "analyst");
}, 900_000);

afterAll(async () => {
  await browser?.close();
  await app?.stop();
});

const SCAN_HANGUL_SNIPPET = `(() => {
  const container = document.querySelector('[data-testid="s1-result-container"]');
  if (!container) return { missing: true, outside: [] };
  const HANGUL = /[\\uAC00-\\uD7A3\\u1100-\\u11FF\\u3130-\\u318F]/;
  const outside = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.nodeValue || "";
    if (!HANGUL.test(text)) continue;
    let el = node.parentElement;
    let exempt = false;
    while (el && el !== container.parentElement) {
      if (el.getAttribute && el.getAttribute("data-i18n-exempt") === "user-data") {
        exempt = true;
        break;
      }
      el = el.parentElement;
    }
    if (!exempt) outside.push(text.trim());
  }
  return {
    missing: false,
    outside,
    text: container.innerText || "",
    exemptCount: container.querySelectorAll('[data-i18n-exempt="user-data"]').length,
  };
})()`;

async function waitForReport(page: Session["page"]): Promise<void> {
  await page.waitForSelector('[data-testid="s1-result-container"]', { state: "visible", timeout: 30_000 });
  await page.waitForSelector('[data-testid="s1-result-container"] .summary-cards', {
    state: "visible",
    timeout: 30_000,
  });
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined);
}

describe.skipIf(!browserAvailable())("S1 locale acceptance (design §11.5 item 3)", () => {
  test("en: no Hangul in the S1 result container outside user-data nodes; ko: fallback badge appears", async () => {
    const { page, context } = session;
    await context.addCookies([{ name: "NEXT_LOCALE", value: "en", url: app.baseUrl }]);
    await visit(page, app, `/deals/${DEAL_ID}/s1?industry=${encodeURIComponent(INDUSTRY_ID)}`);
    await waitForReport(page);

    // Overview (default tab)
    let scan = (await page.evaluate(SCAN_HANGUL_SNIPPET)) as {
      missing: boolean;
      outside: string[];
      text: string;
      exemptCount: number;
    };
    expect(scan.missing).toBe(false);
    expect(scan.outside).toEqual([]);
    expect(scan.text).toContain("Key summary");
    expect(scan.text).toContain("This matrix is an estimate");
    expect(scan.exemptCount).toBeGreaterThan(0);
    expect(scan.text).not.toContain('"payload.s1.');

    // Other result tabs: anchor/source notes, growth/consensus/warnings, validate/step summaries.
    for (const [tabName, expected] of [
      ["Market size", "Effectively single source — not a cross-check"],
      ["Growth", "Single same-source input · internal consistency check only"],
      ["Verification and limits", "Pipeline step analysis notes"],
      ["Market structure", "Downstream (demand)"],
      ["Qualitative analysis", "Market-growth opportunity factor"],
    ] as const) {
      await page.getByRole("tab", { name: tabName }).click();
      await page.waitForFunction(
        (needle) =>
          (
            (document.querySelector('[data-testid="s1-result-container"]') as HTMLElement | null)?.innerText ?? ""
          ).includes(needle),
        expected,
        { timeout: 20_000 },
      );
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
      scan = (await page.evaluate(SCAN_HANGUL_SNIPPET)) as typeof scan;
      expect(scan.missing, `tab ${tabName}`).toBe(false);
      expect(scan.outside, `tab ${tabName}`).toEqual([]);
      if (tabName === "Market size") {
        // Korean source title renders as user data (exempt) in the anchor block.
        expect(scan.text).toContain("한국 시장 보고서");
      }
      if (tabName === "Verification and limits") {
        // Step summaries are inside a <details>; textContent includes the pending inputs.
        const fullText = (await page.evaluate(
          () =>
            (document.querySelector('[data-testid="s1-result-container"]') as HTMLElement | null)?.textContent ?? "",
        )) as string;
        expect(fullText).toContain("Pending inputs:");
        expect(fullText).toContain("Confirm the statistical hop count of value-chain links");
        expect(fullText).toContain("1. Define axes and proxy structure");
      }
    }

    // Switch to ko: the source is en and no ko translation row exists, so the
    // UI shows the fallback badge ("Shown in English — Korean not available yet").
    await context.addCookies([{ name: "NEXT_LOCALE", value: "ko", url: app.baseUrl }]);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForReport(page);
    await page.waitForSelector('[data-testid="s1-localization-status"] [data-locale-badge="fallback"]', {
      state: "visible",
      timeout: 30_000,
    });
    const badgeText = (await page
      .locator('[data-testid="s1-localization-status"] [data-locale-badge="fallback"]')
      .innerText()) as string;
    expect(badgeText.length).toBeGreaterThan(0);
    expect(badgeText).toContain("영어로 표시");
  }, 300_000);
});
