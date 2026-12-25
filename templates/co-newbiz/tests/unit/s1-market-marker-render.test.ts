// S1/market marker rendering — deterministic catalog prose and generated model
// narrative can carry marker tokens (`[[needs_verification]]`,
// `[[estimate_needs_verification]]`, `[[insufficient_evidence]]`). Every
// visible prose surface in the S1 report, the related-candidates modal, the
// entry-market derivation panel and the sketch canvas must render them as
// localized chips (never as raw tokens), while plain text stays unchanged.
import { describe, expect, test } from "bun:test";
import { prose } from "../../app/web-next/lib/localization/prose.ts";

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
const { SizingValidateTab, SizingRiskTab } = (await import(
  `${WEB}/components/stages/market/SizingAnalysisTabs.tsx`
)) as { SizingValidateTab: unknown; SizingRiskTab: unknown };
const { SizingQualitativeTab } = (await import(`${WEB}/components/stages/market/SizingGrowthTabs.tsx`)) as {
  SizingQualitativeTab: unknown;
};
const { SizingCompetitiveTab, SizingSizeTab } = (await import(
  `${WEB}/components/stages/market/SizingMarketTabs.tsx`
)) as { SizingCompetitiveTab: unknown; SizingSizeTab: unknown };
const { VersionBar } = (await import(`${WEB}/components/stages/market/MarketReport.tsx`)) as {
  VersionBar: unknown;
};
const { LinkCandidatesModal } = (await import(`${WEB}/components/stages/market/LinkCandidatesModal.tsx`)) as {
  LinkCandidatesModal: unknown;
};
const { EntryMarketDerivationPanel } = (await import(`${WEB}/components/EntryMarketDerivationPanel.tsx`)) as {
  EntryMarketDerivationPanel: unknown;
};
const { SketchCanvas, ScenarioPremises } = (await import(`${WEB}/components/SketchCanvas.tsx`)) as {
  SketchCanvas: unknown;
  ScenarioPremises: unknown;
};

const catalogs = { ko, en } as const;
const RAW_TOKENS = ["[[needs_verification]]", "[[estimate_needs_verification]]", "[[insufficient_evidence]]"];

const renderWithLocale = (locale: "ko" | "en", element: unknown): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: catalogs[locale], now: new Date(), timeZone: "Asia/Seoul" },
      element as never,
    ),
  );

const markerLabel = (locale: "ko" | "en", code: string): string =>
  ((catalogs[locale].common as { markers: Record<string, string> }).markers as Record<string, string>)[code]!;

const expectMarkers = (html: string, locale: "ko" | "en", codes: string[]): void => {
  for (const token of RAW_TOKENS) expect(html).not.toContain(token);
  for (const code of codes) {
    expect(html).toContain(`data-marker="${code}"`);
    expect(html).toContain(markerLabel(locale, code));
  }
};

const baseMatrix = () => ({
  provenance: "llm-estimate",
  marketGeography: "global",
  segments: [{ code: "core", label: "Core" }],
  regions: [{ code: "na", label: "North America", weight: 100, mix: { core: 100 }, adjustment: "" }],
  baseline2026: { na: { core: 100 } },
  cagrBase: { na: { core: 8 } },
  anchor: { total: 100, sources: [] },
  chainGrade: { grade: "C", statisticalHops: 0, note: "" },
  chainDirection: { position: "midstream", note: "", relatedIndustries: [] },
  competitive: null,
  qualitative: { opportunityFactors: [], riskFactors: [] },
  consistency: { bottomUpCagr: 8, topDownCagr: 8, tolerance: "", warnings: [] },
  crossValidation: [],
  limitations: [],
  calibration: undefined,
  ragCapRecommendation: null,
  killCriteriaProposals: [],
  verificationLedger: [],
});

describe("S1 report marker rendering", () => {
  const sat = "분석가 판단 필요 [[insufficient_evidence]]";
  const stepSummaries = [
    {
      step: 4,
      summary: "모델 요약 [[needs_verification]] 와 추정 [[estimate_needs_verification]].",
      source: "llm",
      summaryCodes: [prose("payload.s1.degeneracy.group", { count: 2, regions: "mea, latam_row" }), sat],
      pendingInputs: [prose("payload.s1.pending.step4.degenerate_fallback_values", { regions: "mea" })],
    },
  ];

  for (const locale of ["ko", "en"] as const) {
    test(`SizingValidateTab renders deterministic degeneracy + narrative tokens as chips (${locale})`, () => {
      const matrix = {
        ...baseMatrix(),
        crossValidation: [
          {
            claim: "claim [[needs_verification]]",
            status: "confirmed",
            evidence: "evidence [[insufficient_evidence]]",
          },
        ],
        limitations: ["limitation [[estimate_needs_verification]]"],
        sectionConfidence: [
          { section: "section [[needs_verification]]", grade: "B", note: "note [[insufficient_evidence]]" },
        ],
      };
      const html = renderWithLocale(
        locale,
        createElement(SizingValidateTab, {
          ctx: {
            tab: "validate",
            matrix,
            detail: { industry: { id: "ind-1", name_ko: "Legacy" }, driver_sensitivities: [], sizing: null },
            stepSummaries,
          },
        }),
      );
      expectMarkers(html, locale, ["needs_verification", "estimate_needs_verification", "insufficient_evidence"]);
      // Deterministic catalog prose (degeneracy group) and pending input labels survive around chips.
      expect(html).toContain("mea, latam_row");
      expect(html).toContain("claim");
      expect(html).toContain("limitation");
    });

    test(`SizingRiskTab renders rationale, kill-criteria and ledger tokens as chips (${locale})`, () => {
      const matrix = {
        ...baseMatrix(),
        ragCapRecommendation: { grade: "amber", rationale: "rationale [[needs_verification]]" },
        killCriteriaProposals: [
          {
            severity: "high",
            name: "kill [[needs_verification]]",
            thresholdText: "threshold [[estimate_needs_verification]]",
            rationale: "why [[insufficient_evidence]]",
          },
        ],
        verificationLedger: [
          {
            claim: "claim [[needs_verification]]",
            status: "confirmed",
            note: "note [[insufficient_evidence]]",
          },
        ],
      };
      const html = renderWithLocale(locale, createElement(SizingRiskTab, { ctx: { tab: "risk", matrix } }));
      expectMarkers(html, locale, ["needs_verification", "estimate_needs_verification", "insufficient_evidence"]);
    });
  }

  test("ordinary S1 text renders unchanged with no marker chip", () => {
    const html = renderWithLocale(
      "ko",
      createElement(SizingValidateTab, {
        ctx: {
          tab: "validate",
          matrix: {
            ...baseMatrix(),
            crossValidation: [{ claim: "일반 주장", status: "confirmed", evidence: "일반 근거" }],
            limitations: ["일반 한계"],
          },
          detail: { industry: { id: "ind-1", name_ko: "Legacy" }, driver_sensitivities: [], sizing: null },
          stepSummaries: [
            {
              step: 1,
              summary: "일반 요약입니다.",
              source: "llm",
              summaryCodes: [],
              pendingInputs: [],
            },
          ],
        },
      }),
    );
    expect(html).not.toContain("data-marker=");
    expect(html).toContain("일반 요약입니다.");
    expect(html).toContain("일반 주장");
  });
});

describe("S1 growth and market tabs marker rendering", () => {
  for (const locale of ["ko", "en"] as const) {
    test(`SizingQualitativeTab renders factor/driver/gap tokens as chips (${locale})`, () => {
      const matrix = {
        ...baseMatrix(),
        qualitative: {
          opportunityFactors: ["기회 [[needs_verification]]"],
          riskFactors: ["위험 [[insufficient_evidence]]"],
          sources: [],
        },
        externalForecast: {
          newDrivers: ["driver [[estimate_needs_verification]]"],
          gapAnalysis: "gap [[needs_verification]]",
        },
      };
      const html = renderWithLocale(
        locale,
        createElement(SizingQualitativeTab, { ctx: { tab: "qualitative", matrix } }),
      );
      expectMarkers(html, locale, ["needs_verification", "estimate_needs_verification", "insufficient_evidence"]);
    });

    test(`SizingCompetitiveTab renders structure/attribute/player notes as chips (${locale})`, () => {
      const matrix = {
        ...baseMatrix(),
        competitive: {
          structure: "structure [[needs_verification]]",
          players: [
            {
              name: "Player A",
              tier: "leader",
              note: "note [[insufficient_evidence]]",
              attributes: [{ label: "Share", value: "share [[estimate_needs_verification]]" }],
            },
          ],
        },
      };
      const html = renderWithLocale(
        locale,
        createElement(SizingCompetitiveTab, {
          ctx: { tab: "competitive", matrix, canCurate: false, analysisId: null },
        }),
      );
      expectMarkers(html, locale, ["needs_verification", "estimate_needs_verification", "insufficient_evidence"]);
    });

    test(`SizingSizeTab renders source methodology/note tokens as chips (${locale})`, () => {
      const matrix = {
        ...baseMatrix(),
        anchor: {
          total: 100,
          sources: [
            {
              label: "Source A",
              estimate: 100,
              status: "consensus",
              methodology: "method [[needs_verification]]",
              note: ["note [[estimate_needs_verification]]"],
            },
          ],
        },
      };
      const html = renderWithLocale(locale, createElement(SizingSizeTab, { ctx: { tab: "size", matrix } }));
      expectMarkers(html, locale, ["needs_verification", "estimate_needs_verification"]);
    });

    test(`VersionBar renders changelog token as a chip (${locale})`, () => {
      const html = renderWithLocale(
        locale,
        createElement(VersionBar, {
          versions: [
            {
              version_no: 1,
              changelog: "변경 [[needs_verification]]",
              created_by: "alice",
              created_at: "2026-12-17T00:00:00.000Z",
            },
          ],
        }),
      );
      expectMarkers(html, locale, ["needs_verification"]);
    });
  }
});

describe("related-candidates modal marker rendering", () => {
  for (const locale of ["ko", "en"] as const) {
    test(`LinkCandidatesModal renders candidate/substitute notes as chips (${locale})`, () => {
      const linkModal = {
        open: true,
        step: "candidates",
        primaryName: "산업 A",
        candidates: [
          {
            name_ko: "산업 B",
            relation: "후방",
            industry_id: "ind-2",
            source: "proxy",
            locked: false,
            note: "후보 메모 [[needs_verification]]",
          },
        ],
        substitutes: [{ name_ko: "산업 C", relation: "대체", note: "대체 메모 [[insufficient_evidence]]" }],
        selected: new Set<string>(),
        rerunAnalysisId: null,
        marketGeography: "global",
        storedGeography: null,
        geographyReason: "",
        evidenceMode: "standard",
        evidenceModeReason: "",
        loading: false,
        running: false,
      };
      const ctx = {
        linkModal,
        setLinkModal: () => {},
        toggleCandidate: () => {},
        rerunProxyAnalysis: async () => {},
        runWithSelections: async () => {},
        canCurate: false,
        closeLinkModal: () => {},
        setGeographyReason: () => {},
        nextFromGeographyStep: () => {},
        backToGeographyStep: () => {},
        error: null,
      };
      const html = renderWithLocale(locale, createElement(LinkCandidatesModal, { ctx }));
      expectMarkers(html, locale, ["needs_verification", "insufficient_evidence"]);
      expect(html).toContain("후보 메모");
      expect(html).toContain("대체 메모");
    });
  }
});

describe("entry-market derivation panel + sketch canvas marker rendering", () => {
  for (const locale of ["ko", "en"] as const) {
    test(`EntryMarketDerivationPanel renders scope/confidence/caveat tokens as chips (${locale})`, () => {
      const data = {
        reference: null,
        newer_version_available: false,
        derivation: {
          steps: [{ base: "s1_anchor", factor: 0.35, source: "source [[estimate_needs_verification]]", as_of: "2026" }],
          set_by: "alice",
          set_at: "2026-12-17T00:00:00.000Z",
        },
        computed: null,
        scope_flag: { status: "mismatch", reason: "scope [[needs_verification]]", note: "" },
        confidence: { lowering_count: 1, note: "confidence [[insufficient_evidence]]" },
        region_caveat: "caveat [[needs_verification]]",
        max_steps: 6,
        growth_rate: null,
        currency: null,
        region_trends: [],
        scope_unit_basis: null,
        segment_references: null,
      };
      const html = renderWithLocale(
        locale,
        createElement(EntryMarketDerivationPanel, {
          opportunityId: "opp-1",
          canAct: true,
          scopeSet: true,
          disabledReason: null,
          scopeWarning: null,
          data,
        }),
      );
      expectMarkers(html, locale, ["needs_verification", "insufficient_evidence"]);
    });

    test(`SketchCanvas + ScenarioPremises render fallback items, assumptions, marketEntry and keyRisks as chips (${locale})`, () => {
      const sketch = {
        schema: 2,
        canvas: {
          customerSegments: [
            {
              text: "고객 [[needs_verification]]",
              action: "reduce",
              why: "이유 [[insufficient_evidence]]",
            },
          ],
          valuePropositions: [],
          channels: [],
          customerRelationships: [],
          revenueStreams: [],
          keyResources: [],
          keyActivities: [],
          keyPartners: [],
          costStructure: [],
        },
        errc: {},
        marketEntry: ["진입 [[needs_verification]]"],
        keyRisks: ["위험 [[insufficient_evidence]]"],
        scenarios: [
          { name: "낙관 [[estimate_needs_verification]]", assumption: "가정 [[estimate_needs_verification]]" },
        ],
      };
      const html = renderWithLocale(
        locale,
        createElement(
          "div",
          null,
          createElement(SketchCanvas, { sketch }),
          createElement(ScenarioPremises, { sketch }),
        ),
      );
      expectMarkers(html, locale, ["needs_verification", "estimate_needs_verification", "insufficient_evidence"]);
    });
  }
});
