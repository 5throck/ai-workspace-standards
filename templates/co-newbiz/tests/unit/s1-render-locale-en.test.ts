// S1 end-to-end render acceptance (ADR-0230 / design 2026-12-16-llm-output-locale
// §11.5 item 1): render the S1 result area — anchor, growth tab/CAGR, consensus
// line, warnings, step summaries, pending inputs, source notes, tolerances,
// external notes and source tables — with locale = en, a fixture version written
// with ProseRef codes, and localized_content en rows overlaid through the read
// path. Assert the rendered text contains NO Hangul outside nodes marked
// data-i18n-exempt="user-data" (industry names, source titles, verbatim quotes,
// company names).
import { describe, expect, test } from "bun:test";
import { localizationMemoryDb, seedVersionSourceRows } from "./helpers/localization-db.ts";
import { overlayLocalized } from "../../app/web-next/lib/localization/read.ts";
import { prose } from "../../app/web-next/lib/localization/prose.ts";

const WEB = "../../app/web-next";
const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement, Fragment } = (await import(`${WEB}/node_modules/react/index.js`)) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
  Fragment: unknown;
};
const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
  NextIntlClientProvider: unknown;
};
const { AuthProvider } = (await import(`${WEB}/lib/auth-client.tsx`)) as { AuthProvider: unknown };
const ko = (await import(`${WEB}/locales/ko.json`)).default as Record<string, unknown>;
const en = (await import(`${WEB}/locales/en.json`)).default as Record<string, unknown>;
const { SizingOverviewTab, SizingCompetitiveTab, SizingSizeTab } = (await import(
  `${WEB}/components/stages/market/SizingMarketTabs.tsx`
)) as { SizingOverviewTab: unknown; SizingCompetitiveTab: unknown; SizingSizeTab: unknown };
const { SizingGrowthTab, SizingQualitativeTab } = (await import(
  `${WEB}/components/stages/market/SizingGrowthTabs.tsx`
)) as { SizingGrowthTab: unknown; SizingQualitativeTab: unknown };
const { SizingPipelineTab, SizingRegulationTab, SizingRiskTab, SizingValidateTab } = (await import(
  `${WEB}/components/stages/market/SizingAnalysisTabs.tsx`
)) as {
  SizingPipelineTab: unknown;
  SizingRegulationTab: unknown;
  SizingRiskTab: unknown;
  SizingValidateTab: unknown;
};
const { SizingStructureTab } = (await import(`${WEB}/components/stages/market/SizingStructureTab.tsx`)) as {
  SizingStructureTab: unknown;
};
const { ConsensusCaveat, ReferenceChip } = (await import(`${WEB}/components/stages/market/GrowthBannerViews.tsx`)) as {
  ConsensusCaveat: unknown;
  ReferenceChip: unknown;
};
const { ForecastConsistencyWarning } = (await import(`${WEB}/components/stages/market/PinningViews.tsx`)) as {
  ForecastConsistencyWarning: unknown;
};

const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;
const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

/** Text nodes carrying Hangul that are NOT inside a data-i18n-exempt="user-data"
 * subtree. A minimal HTML tokenizer (the markup here is React static output). */
export function hangulOutsideExempt(html: string): string[] {
  const findings: string[] = [];
  const stack: boolean[] = [];
  let exempt = false;
  const tokenRe = /<\/?([a-zA-Z][\w:-]*)([^>]*)>|([^<]+)/g;
  for (const m of html.matchAll(tokenRe)) {
    if (m[3] !== undefined) {
      const text = m[3];
      if (!exempt && HANGUL.test(text)) findings.push(text.trim());
      continue;
    }
    const raw = m[0];
    const tag = (m[1] ?? "").toLowerCase();
    if (raw.startsWith("</")) {
      stack.pop();
      exempt = stack.some(Boolean);
      continue;
    }
    const selfClosing = raw.endsWith("/>") || VOID_TAGS.has(tag);
    const isExempt = /data-i18n-exempt\s*=\s*["']user-data["']/.test(m[2] ?? "");
    if (selfClosing) {
      if (!exempt && isExempt) {
        // A self-closing exempt element has no descendant text; nothing to add.
      }
      continue;
    }
    stack.push(exempt || isExempt);
    exempt = stack.some(Boolean);
  }
  return findings;
}

function fixturePayload() {
  return {
    methodology: "systematic-market-sizing v1.3.0",
    meta: { outputLocale: "en" },
    stepSummaries: [
      {
        step: 1,
        summary: "Market structure definition summary in English.",
        source: "llm",
        summaryCodes: [],
        pendingInputs: [],
      },
      {
        step: 2,
        summary: "Base market size summary in English.",
        source: "llm",
        summaryCodes: [prose("payload.s1.step2.single_source_suffix")],
        pendingInputs: [prose("payload.s1.pending.hops")],
      },
      {
        step: 3,
        summary: "Allocation summary in English.",
        source: "llm",
        summaryCodes: [],
        pendingInputs: [prose("payload.s1.pending.step3.weight_validation")],
      },
      {
        step: 4,
        summary: "CAGR summary in English.",
        source: "llm",
        summaryCodes: [],
        pendingInputs: [],
      },
      {
        step: 5,
        summary: "External forecast summary in English.",
        source: "llm",
        summaryCodes: [],
        pendingInputs: [prose("payload.s1.pending.step5b.primary_forecast_source")],
      },
      {
        step: 6,
        summary: "Filing cross-validation summary in English.",
        source: "llm",
        summaryCodes: [],
        pendingInputs: [prose("payload.s1.pending.step6.filing_check")],
      },
      { step: 7, summary: "Limitations summary in English.", source: "llm", summaryCodes: [], pendingInputs: [] },
      { step: 8, summary: "Registry summary in English.", source: "llm", summaryCodes: [], pendingInputs: [] },
    ],
    matrix: {
      industryLabel: "Hydraulic breakers",
      provenance: "llm-estimate",
      marketGeography: "domestic",
      segments: [{ code: "core", label: "Core" }],
      regions: [
        {
          code: "north_america",
          label: "North America",
          weight: 100,
          mix: { core: 100 },
          adjustment: prose("payload.s1.region_note.domestic.single_region", { mode: "none" }),
        },
      ],
      baseline2026: { north_america: { core: 100 } },
      cagrBase: { north_america: { core: 0.08 } },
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
          {
            title: "한국 시장 리포트",
            url: "https://example.com/qualitative-report",
            snippet: "원문 인용 문장",
          },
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
          {
            code: "cagr_single_year_period",
            detail: prose("payload.s1.warning.cagr_single_year_period", {
              label: "Primary source",
              droppedCagrPct: 20.6,
              fromYear: 2025,
              toYear: 2026,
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
      verificationLedger: [
        {
          claim: prose("payload.s1.cross_validation.fallback_claim"),
          status: "could_not_verify",
          note: prose("payload.s1.external_forecast.gap_analysis_fallback"),
        },
      ],
      killCriteriaProposals: [
        {
          name: "Entry barrier",
          thresholdText: "10%",
          rationale: "Judgemental threshold requiring analyst review.",
          severity: "medium",
        },
      ],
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
      limitations: [prose("payload.s1.limitations.anchor_unset"), prose("payload.s1.limitations.region_prior_none")],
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

function overlayFixture() {
  const db = localizationMemoryDb();
  const payload = fixturePayload();
  const seeded = seedVersionSourceRows(db, { entityId: "ver-s1-render-en", payload, locale: "en" });
  // The fixture is an English-generated analysis: source rows in en, overlaid
  // through the read path exactly as GET does.
  const overlaid = overlayLocalized(seeded.payload, "market_sizing_version", seeded.entityId, "en", { db });
  expect(overlaid._localization?.requested).toBe("en");
  // en rows exist for every manifest field (a source row is a current en row)
  const enRows = db
    .query(
      "SELECT COUNT(*) AS n FROM localized_content WHERE entity_id = ? AND locale = 'en' AND superseded_at IS NULL",
    )
    .get(seeded.entityId) as { n: number };
  expect(enRows.n).toBeGreaterThan(5);
  return { payload: overlaid as Record<string, any>, db, entityId: seeded.entityId };
}

function renderEn(el: unknown): string {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, now: new Date(), timeZone: "Asia/Seoul" },
      createElement(AuthProvider, null, el),
    ),
  );
}

describe("S1 result render with locale=en (design §11.5 item 1)", () => {
  test("no Hangul appears outside data-i18n-exempt=user-data nodes across the S1 result area", () => {
    const { payload } = overlayFixture();
    const matrix = payload.matrix as Record<string, any>;
    const detail = {
      industry: { id: "ind-1", name_ko: "유압 브레이커 산업", name_en: "Hydraulic breakers" },
      driver_sensitivities: [],
      versions: [],
      sizing: null,
    } as never;
    const ctxOf = (tab: string, extra: Record<string, unknown> = {}) =>
      ({
        tab,
        matrix,
        proj2030Total: 136.05,
        canCurate: false,
        analysisId: "ana-1",
        versionNo: 1,
        stepSummaries: payload.stepSummaries,
        detail,
        onRequestRerun: () => {},
        setRerunError: () => {},
        rerunError: null,
        view: {
          chain: { links: [], grade: null, legacyUntagged: [] },
          proposals: [],
          unmatchedProposals: [],
          linkableIndustries: [],
        },
        ...extra,
      }) as never;

    const tree = createElement(
      Fragment,
      null,
      createElement(SizingOverviewTab, { ctx: ctxOf("overview") }),
      createElement(SizingSizeTab, { ctx: ctxOf("size") }),
      createElement(SizingCompetitiveTab, { ctx: ctxOf("competitive") }),
      createElement(SizingStructureTab, { ctx: ctxOf("structure") }),
      createElement(SizingGrowthTab, { ctx: ctxOf("growth") }),
      createElement(SizingQualitativeTab, { ctx: ctxOf("qualitative") }),
      createElement(SizingPipelineTab, { ctx: ctxOf("pipeline") }),
      createElement(SizingRegulationTab, { ctx: ctxOf("regulation") }),
      createElement(SizingRiskTab, { ctx: ctxOf("risk") }),
      createElement(SizingValidateTab, { ctx: ctxOf("validate") }),
      createElement(ConsensusCaveat, { kind: undefined, legacyNote: matrix.consistency.tolerance }),
      createElement(ReferenceChip, {
        sourceLabel: "한국 시장 보고서",
        sourceUrl: "https://example.com/ref",
        targetYear: 2030,
        cagr: { external_cagr_pct: 7.5, effective_cagr_pct: 7.5, cagr_basis: "stated" },
        capturedFrom: "user",
        createdAt: "2026-12-16T00:00:00.000Z",
      }),
      createElement(ForecastConsistencyWarning, { warnings: matrix.consistency.warnings }),
    );

    const html = renderEn(tree);
    const outside = hangulOutsideExempt(html);
    expect(outside).toEqual([]);

    // Non-vacuous: the fixture's Korean user data IS rendered, but only inside
    // data-i18n-exempt="user-data" nodes.
    expect(html).toContain('data-i18n-exempt="user-data"');
    expect(html).toContain("한국 시장 보고서"); // source title
    expect(html).toContain("국내 리더 기업"); // company name
    expect(html).toContain("한국 프로젝트"); // project name
    expect(html).toContain("한국 산업"); // industry name entered by a user
    expect(html).toContain("원문 인용 문장"); // verbatim quote

    // Codes rendered through the en catalogs, not stored prose.
    expect(html).toContain("Effectively single source — not a cross-check");
    expect(html).toContain("Single same-source input · internal consistency check only");
    expect(html).toContain("Confirm the statistical hop count of value-chain links");
    expect(html).toContain("Pending inputs:");
    expect(html).toContain("Base market size (anchor)");
    expect(html).toContain("Primary-source web-excerpt forecast — same source");
    expect(html).toContain("Web-search excerpt extraction (base year 2026)");
    expect(html).toContain("Cross-check against major listed-company filings");
    expect(html).toContain("Base market size not confirmed (waiting for manual step-2 input)");
    expect(html).toContain("1. Define axes and proxy structure");
    expect(html).toContain("Downstream");
    expect(html).not.toContain('"payload.s1.');
  });

  test("ko messages still render the same S1 codes in Korean", () => {
    const { payload } = overlayFixture();
    const matrix = payload.matrix as Record<string, any>;
    const html = renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "ko", messages: ko, now: new Date(), timeZone: "Asia/Seoul" },
        createElement(SizingSizeTab, { ctx: { tab: "size", matrix } as never }),
      ),
    );
    expect(html).toContain("실질 단일 소스 — 교차 아님");
    expect(html).toContain("웹 검색 발췌 추출 (기준 2026년)");
  });
});
