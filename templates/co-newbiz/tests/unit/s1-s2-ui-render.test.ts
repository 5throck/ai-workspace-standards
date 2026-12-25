// S1 single-source pinning S2/UI render seam (design §10.2, §10.5, §10.6):
// geography badge, pinned-source/primary-source block, coherence gate +
// asymmetric level band label, growth-vs-level gap split (size gap never
// presented as growth), section-scope badges/warnings, waiver + unpin
// controls, ko/en locale parity and the exact §10.6 key list.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";
import type { SizingMatrix, SourcePinningPayload } from "../../app/web-next/lib/market-sizing.ts";

const WEB = "../../app/web-next";
// Dynamic import (same pattern as other render tests): tsconfig.json excludes
// app/ and has no --jsx, so a static .tsx import fails the root typecheck.
const {
  GeographyBadge,
  PinningSummaryCard,
  PinningStatusBadge,
  GrowthGapSplit,
  SectionScopeBadge,
  WaiverPanel,
  CorrectionUnpinControls,
} = (await import(`${WEB}/components/stages/market/PinningViews.tsx`)) as {
  GeographyBadge: unknown;
  PinningSummaryCard: unknown;
  PinningStatusBadge: unknown;
  GrowthGapSplit: unknown;
  SectionScopeBadge: unknown;
  WaiverPanel: unknown;
  CorrectionUnpinControls: unknown;
};
const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
};
const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
  NextIntlClientProvider: unknown;
};
const { LinkCandidatesModal } = (await import(`${WEB}/components/stages/market/LinkCandidatesModal.tsx`)) as {
  LinkCandidatesModal: unknown;
};

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

function baseMatrix(over: Partial<SizingMatrix> = {}): SizingMatrix {
  return {
    industryLabel: "t",
    provenance: "llm-estimate",
    anchor: { sources: [], total: 1.2 },
    regions: [{ code: "north_america", label: "North America", weight: 100, mix: { seg_a: 100 }, adjustment: "" }],
    baseline2026: { north_america: { seg_a: 1.2 } },
    cagrBase: { north_america: { seg_a: 0.08 } },
    chainGrade: { grade: "C", statisticalHops: 0, note: "" },
    chainDirection: { position: "midstream", note: "", relatedIndustries: [] },
    qualitative: { opportunityFactors: [], riskFactors: [] },
    consistency: { bottomUpCagr: 8, topDownCagr: 8, tolerance: "" },
    crossValidation: [],
    limitations: [],
    ...over,
  };
}

const pinned = (over: Partial<SourcePinningPayload> = {}): SourcePinningPayload => ({
  state: "pinned",
  selected: { label: "Source P", url: "https://example.com/p", origin: "pool" },
  skipped: [],
  regionAxis: {
    source: "primary",
    sourceLabel: "Source P",
    taxonomy: "adopted",
    taxonomyVersion: "1.0.0",
  },
  segmentAxis: { source: "primary", taxonomy: "seg", taxonomyVersion: "1.0.0" },
  segmentSource: { label: "Source P", rankPosition: 1, sharesRaw: {}, sharesNormalized: {}, cagrs: {}, sumPct: 100 },
  coherence: {
    status: "pass",
    checkYear: 2035,
    gComp: 0.08,
    gImplied: 0.08,
    primaryCagr: 0.08,
    levelBand: { lowerPct: -0.039, upperPct: 0.039 },
  },
  asOf: "2026-12-14T00:00:00.000Z",
  ...over,
});

describe("geography badge", () => {
  test("domestic shows the Korea-only notice and domestic simplification; en parity", () => {
    const html = render(createElement(GeographyBadge, { matrix: { marketGeography: "domestic" } }));
    expect(html).toContain('data-testid="market-geography-badge"');
    expect(html).toContain("시장 범위: 국내(한국)");
    expect(html).toContain("국내 = 한국 시장만");
    const enHtml = render(createElement(GeographyBadge, { matrix: { marketGeography: "domestic" } }), "en");
    expect(enHtml).toContain("Market scope: Domestic (Korea)");
    expect(enHtml).toContain("Domestic = Korea only");
  });

  test("global badge and legacy missing-scope notice", () => {
    const globalHtml = render(createElement(GeographyBadge, { matrix: { marketGeography: "global" } }));
    expect(globalHtml).toContain("시장 범위: 국외(세계)");
    const legacyHtml = render(createElement(GeographyBadge, { matrix: {} }));
    expect(legacyHtml).toContain("시장 범위 미기록 — 세계(global) 기준으로 표시");
    expect(legacyHtml).toContain('data-testid="legacy-scope-notice"');
  });
});

describe("pinned source / coherence / growth split", () => {
  test("pinning summary shows primary source, anchor projection, coherence gate and level band", () => {
    const matrix = baseMatrix({
      primarySource: {
        label: "Source P",
        url: "https://example.com/p",
        origin: "pool",
        raw: { sizeB: 1.08, year: 2025, cagr: 0.08 },
        toAnchor2026: { anchorTotal: 1.2, method: "projected", factor: 1.1 },
        rankKeys: {
          recordedReference: 0,
          consensusTier: 0,
          periodDistance: 1,
          definitionFit: 0,
          publicationTier: 1,
          identityOrder: 0,
        },
      },
      sourcePinning: pinned(),
    });
    const html = render(createElement(PinningSummaryCard, { matrix }));
    expect(html).toContain('data-testid="pinning-summary-card"');
    expect(html).toContain('data-testid="primary-source-block"');
    expect(html).toContain("Source P");
    expect(html).toContain("$1.08B @2025");
    expect(html).toContain("원문 CAGR 8.0%");
    expect(html).toContain("2026 앵커");
    expect(html).toContain("역투영");
    expect(html).toContain("출처 정합(합성 CAGR)");
    expect(html).toContain("통과");
    expect(html).toContain("합성 CAGR 8.0%");
    expect(html).toContain("수준 표시 밴드(참고)");
    expect(html).toContain("A×(1+c_P)^(Y−2026) 대비");
    expect(html).toContain("비대칭, c_P 의존");
    expect(html).toContain("세그먼트 출처");
    expect(html).toContain("권역 축");
    expect(html).toContain("primary 출처 분해");
    const enHtml = render(createElement(PinningSummaryCard, { matrix }), "en");
    expect(enHtml).toContain("Pinned source (primary)");
    expect(enHtml).toContain("Composition CAGR 8.0%");
    expect(enHtml).toContain("Indicative level band");
  });

  test("degraded status shows degradation label + waiver chip; not_applicable cagr_only is not shown as pass", () => {
    const degraded: SourcePinningPayload = pinned({
      state: "degraded",
      degradation: { code: "segment_source_divergence", detail: "diverged" },
      waiver: {
        actor: "a",
        reason: "risk accepted",
        at: "2026-12-15T00:00:00.000Z",
        decId: "DEC-20261214-09",
        scope: "source_coherence",
      },
      waived: true,
    });
    const html = render(
      createElement(PinningStatusBadge, { pinning: degraded, now: Date.parse("2026-12-16T00:00:00.000Z") }),
    );
    expect(html).toContain("열화됨");
    expect(html).toContain("세그먼트 출처 성장률과 primary 전망");
    expect(html).toContain("waiver 기록됨");
    const cagrOnly = pinned({
      coherence: { status: "not_applicable", basis: "cagr_only", reason: "no forward statement" },
    });
    const cagrHtml = render(createElement(PinningSummaryCard, { matrix: baseMatrix({ sourcePinning: cagrOnly }) }));
    expect(cagrHtml).toContain("미적용 — CAGR만 있음");
    expect(cagrHtml).not.toContain(">통과<");
    const enHtml = render(createElement(PinningStatusBadge, { pinning: degraded }), "en");
    expect(enHtml).toContain("Degraded");
    expect(enHtml).toContain("Waiver recorded");
  });

  test("legacy matrix (no sourcePinning) renders legacy note and existing gap semantics", () => {
    const html = render(createElement(PinningSummaryCard, { matrix: baseMatrix() }));
    expect(html).toContain("레거시 버전 — 출처 고정 정보 없음");
    const splitLegacy = render(
      createElement(GrowthGapSplit, {
        matrix: baseMatrix({
          externalForecast: {
            sourceLabel: "ext",
            targetYear: 2035,
            marketSize: 14.73,
            gapPct: 411.6,
            cagrGapPct: 1.0,
            cagrBasis: false,
            note: "",
          },
        }),
      }),
    );
    expect(splitLegacy).toContain("성장률 격차");
    expect(splitLegacy).toContain("기준 불일치 크기 차이");
  });

  test("size gap is never presented as a growth gap; both rows are distinct when both exist", () => {
    const sizeOnly = render(
      createElement(GrowthGapSplit, {
        matrix: baseMatrix({
          externalForecast: {
            sourceLabel: "ext",
            targetYear: 2035,
            marketSize: 14.73,
            gapPct: 411.6,
            cagrBasis: false,
            note: "",
          },
        }),
      }),
    );
    expect(sizeOnly).toContain('data-testid="base-mismatch-line"');
    expect(sizeOnly).not.toContain('data-testid="growth-gap-line"');
    expect(sizeOnly).toContain("기준 불일치 크기 차이");
    expect(sizeOnly).toContain("성장률 격차로 해석하지 않습니다");
    const both = render(
      createElement(GrowthGapSplit, {
        matrix: baseMatrix({
          externalForecast: {
            sourceLabel: "ext",
            targetYear: 2035,
            marketSize: 14.73,
            gapPct: 411.6,
            cagrGapPct: 2.5,
            cagrBasis: true,
            note: "",
          },
        }),
      }),
    );
    expect(both).toContain('data-testid="growth-gap-line"');
    expect(both).toContain('data-testid="base-mismatch-line"');
    const enHtml = render(
      createElement(GrowthGapSplit, {
        matrix: baseMatrix({
          externalForecast: {
            sourceLabel: "ext",
            targetYear: 2035,
            marketSize: 14.73,
            gapPct: 411.6,
            cagrGapPct: 2.5,
            cagrBasis: true,
            note: "",
          },
        }),
      }),
      "en",
    );
    expect(enHtml).toContain("Growth gap");
    expect(enHtml).toContain("Base-mismatched size difference");
  });

  test("horizon mismatch records no numeric growth gap", () => {
    const html = render(
      createElement(GrowthGapSplit, {
        matrix: baseMatrix({
          externalForecast: { sourceLabel: "ext", targetYear: 2035, marketSize: 14.73, note: "" },
          consistency: {
            bottomUpCagr: 8,
            topDownCagr: 8,
            tolerance: "",
            warnings: [{ code: "horizon_mismatch", detail: "5y vs 10y" }],
          },
        }),
      }),
    );
    expect(html).toContain("호라이즌 불일치");
  });
});

describe("section scope badges + warnings", () => {
  test("domestic/global/unrecorded badges and warning chips in ko and en", () => {
    const dom = render(
      createElement(SectionScopeBadge, {
        scope: "domestic",
        section: "competitive",
        warnings: [{ code: "korea_presence_unverified", detail: "x", section: "competitive" }],
      }),
    );
    expect(dom).toContain("국내");
    expect(dom).toContain("범위 경고");
    expect(dom).toContain("국내 경쟁자 한국 내 존재 미확인");
    const glb = render(createElement(SectionScopeBadge, { scope: "global", section: "demandPipeline" }), "en");
    expect(glb).toContain("Global");
    const un = render(createElement(SectionScopeBadge, { section: "regulatoryComparison" }));
    expect(un).toContain("범위 미기록 — 세계 기준");
  });
});

describe("waiver and unpin controls", () => {
  test("waiver panel renders existing waiver and form in degraded state; en locale", () => {
    const html = render(
      createElement(WaiverPanel, {
        analysisId: "ana-1",
        pinning: pinned({
          state: "degraded",
          waiver: {
            actor: "a",
            reason: "accepted risk",
            at: "2026-12-15T00:00:00.000Z",
            decId: "DEC-20261214-09",
            scope: "source_coherence",
          },
        }),
        canAct: true,
      }),
    );
    expect(html).toContain('data-testid="waiver-panel"');
    expect(html).toContain("waiver 기록");
    expect(html).toContain("accepted risk");
    expect(html).toContain('data-testid="waiver-form"');
    const enHtml = render(
      createElement(WaiverPanel, { analysisId: "ana-1", pinning: pinned({ state: "degraded" }), canAct: true }),
      "en",
    );
    expect(enHtml).toContain("Record waiver");
  });

  test("unpin controls render reason + explicit confirmation; not rendered for viewers", () => {
    const html = render(
      createElement(CorrectionUnpinControls, { analysisId: "ana-1", baseVersionNo: 2, canCurate: true }),
    );
    expect(html).toContain('data-testid="correction-unpin"');
    expect(html).toContain("고정 해제 (unpin)");
    expect(html).toContain("해제 사유 (필수)");
    expect(html).toContain("확인");
    expect(
      render(createElement(CorrectionUnpinControls, { analysisId: "ana-1", baseVersionNo: 2, canCurate: false })),
    ).toBe("");
    const enHtml = render(
      createElement(CorrectionUnpinControls, { analysisId: "ana-1", baseVersionNo: 2, canCurate: true }),
      "en",
    );
    expect(enHtml).toContain("Release pin (unpin)");
  });
});

describe("i18n §10.6 key catalog", () => {
  const lookup = (obj: unknown, path: string): unknown =>
    path
      .split(".")
      .reduce<unknown>(
        (acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
        obj,
      );
  const required = [
    "market.sizing.pinning.status.pinned",
    "market.sizing.pinning.status.degraded",
    "market.sizing.pinning.status.unpinned",
    "market.sizing.pinning.status.failed",
    "market.sizing.pinning.status.waived",
    "market.sizing.pinning.degradation.segmentSourceDivergence",
    "market.sizing.pinning.degradation.noSplitAnywhere",
    "market.sizing.pinning.degradation.noSegmentSource",
    "market.sizing.pinning.coherence.pass",
    "market.sizing.pinning.coherence.fail",
    "market.sizing.pinning.coherence.notApplicable",
    "market.sizing.pinning.coherence.cagrOnly",
    "market.sizing.scope.domestic",
    "market.sizing.scope.global",
    "market.sizing.scope.legacyDefaultGlobal",
    "market.sizing.scope.scopeNotice",
    "market.sizing.scope.sectionBadge.domestic",
    "market.sizing.scope.sectionBadge.global",
    "market.sizing.scope.sectionBadge.unrecorded",
    "market.sizing.growth.levelBand",
    "market.sizing.growth.compositionGap",
    "market.sizing.growth.horizonMismatch",
    "market.sizing.growth.nonIndependent",
    "market.sizing.errors.matrixInconsistent",
    "market.sizing.errors.pinAnchorMismatch",
    "market.sizing.errors.unpinReasonRequired",
    "market.sizing.errors.referenceIncoherent",
    "market.sizing.errors.scopeChangeRequiresConfirmation",
    "market.sizing.errors.fxRateRequired",
    "market.sizing.errors.countryNotInRegion",
    "market.sizing.errors.countryUnmapped",
    "market.sizing.errors.regionCountryNamespaceCollision",
    "market.sizing.errors.invalidMarketGeography",
    "market.sizing.errors.marketGeographyRequired",
    "market.sizing.sectionScope.violation",
    "market.sizing.sectionScope.warning.koreaPresenceUnverified",
    "market.sizing.sectionScope.warning.globalCompetitorUnverified",
    "market.sizing.sectionScope.warning.scopeUnrecordedCompetitive",
    "market.sizing.sectionScope.warning.regulatoryGlobalNoteOutOfScope",
    "market.sizing.waiver.record",
    "market.sizing.waiver.expired",
    "market.sizing.countryData.coverage.registryRelative",
    "market.sizing.countryData.regression.none",
  ];
  test("all §10.6 keys exist non-empty in both ko and en", () => {
    for (const key of required) {
      for (const cat of [ko, en]) {
        const v = lookup(cat, key);
        expect([key, typeof v]).toEqual([key, "string"]);
        expect(String(v).length).toBeGreaterThan(0);
      }
    }
  });
});

const modalState = (over: Record<string, unknown> = {}) => ({
  open: true,
  primaryName: "로봇",
  rerunAnalysisId: null,
  step: "candidates",
  candidatesLoaded: true,
  storedGeography: null,
  propagationItemId: null,
  candidates: [],
  industryKnown: true,
  selected: new Set<string>(),
  loading: false,
  running: false,
  substitutes: [],
  marketGeography: "global",
  geographyReason: "",
  ...over,
});

const modalCtx = (linkModal: Record<string, unknown>) => ({
  linkModal,
  setLinkModal: () => {},
  toggleCandidate: () => {},
  rerunProxyAnalysis: async () => {},
  runWithSelections: async () => {},
  canCurate: true,
  closeLinkModal: () => {},
  setGeographyReason: () => {},
  nextFromGeographyStep: () => {},
  backToGeographyStep: () => {},
});

const MODAL_CANDIDATES = [
  { name_ko: "연계산업A", industry_id: "i1", relation: "전방", note: null, source: "link", locked: false },
  { name_ko: "연계산업B", industry_id: "i2", relation: "후방", note: null, source: "proxy", locked: false },
  { name_ko: "잠금산업", industry_id: "i3", relation: "전방", note: null, source: "link", locked: true },
];

describe("link candidates modal — geography/value-chain revision (§5.2)", () => {
  test("3. new-analysis candidates step: checkboxes (locked preselected+disabled), labels, no 이전", () => {
    const html = render(
      createElement(LinkCandidatesModal, {
        ctx: modalCtx(
          modalState({
            candidates: MODAL_CANDIDATES,
            selected: new Set(["잠금산업"]),
            marketGeography: "global",
          }),
        ),
      }),
    );
    expect(html.match(/type="checkbox"/g)?.length).toBe(3);
    expect(html.match(/type="checkbox"[^>]*disabled|disabled[^>]*type="checkbox"/g)?.length).toBe(1);
    expect(html).toContain("시장 범위: 국외(세계)");
    expect(html).toContain("대상 산업(로봇)과 함께 분석할 가치사슬 연계 산업 후보입니다");
    expect(html).toContain("이 산업만 분석");
    expect(html).not.toContain(">이전</button>");
  });

  test("3b. new-analysis candidates step: selection count drives the primary button label (locked excluded)", () => {
    const html = render(
      createElement(LinkCandidatesModal, {
        ctx: modalCtx(
          modalState({
            candidates: MODAL_CANDIDATES,
            selected: new Set(["잠금산업", "연계산업A"]),
          }),
        ),
      }),
    );
    expect(html).toContain("분석 시작 (연계 1건은 완료 후 자동 시작)");
    expect(html).toContain("2/2단계");
  });

  test("4. legacy rerun geography step: rerun selector, legacy note, disabled 다음, no candidates/checkboxes", () => {
    const html = render(
      createElement(LinkCandidatesModal, {
        ctx: modalCtx(
          modalState({
            rerunAnalysisId: "a1",
            storedGeography: null,
            step: "geography",
            marketGeography: "",
            geographyReason: "",
            loading: false,
          }),
        ),
      }),
    );
    expect(html).toContain('data-testid="rerun-geography-selector"');
    expect(html).toContain("시장 범위(국내/국외)가 지정되지 않은 기존 분석입니다");
    expect(html).not.toContain("현재 저장된 시장 범위는");
    expect(html).toContain("다음");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>다음<\/button>/);
    expect(html).not.toContain('data-testid="rerun-geography-reason"');
    expect(html).not.toContain("변경 사유 (필수)");
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain("연관 산업 후보");
  });

  test("4b. stored rerun geography step: stored value preselected, stored note, 다음 active, no reason field", () => {
    const html = render(
      createElement(LinkCandidatesModal, {
        ctx: modalCtx(
          modalState({
            rerunAnalysisId: "a1",
            storedGeography: "domestic",
            step: "geography",
            marketGeography: "domestic",
            geographyReason: "",
            loading: false,
          }),
        ),
      }),
    );
    expect(html).toContain('data-testid="rerun-geography-selector"');
    expect(html).toContain("현재 저장된 시장 범위는 국내(한국)입니다");
    expect(html).toMatch(/<option[^>]*value="domestic"[^>]*selected/);
    expect(html).not.toContain("시장 범위(국내/국외)가 지정되지 않은 기존 분석입니다");
    expect(html).not.toContain('data-testid="rerun-geography-reason"');
    expect(html).not.toContain("변경 사유 (필수)");
    expect(html).not.toContain('data-testid="scope-change-warning"');
    expect(html).not.toMatch(/<button[^>]*disabled[^>]*>다음<\/button>/);
    expect(html).toMatch(/<button[^>]*class="btn-primary"[^>]*>다음<\/button>/);
    expect(html).not.toContain('type="checkbox"');
  });

  test("4c. stored rerun change: warning + reason textarea, 다음 disabled until a reason is entered", () => {
    const base = {
      rerunAnalysisId: "a1",
      storedGeography: "domestic",
      step: "geography",
      marketGeography: "global",
      loading: false,
    };
    const empty = render(
      createElement(LinkCandidatesModal, {
        ctx: modalCtx(modalState({ ...base, geographyReason: "" })),
      }),
    );
    expect(empty).toContain('data-testid="scope-change-warning"');
    expect(empty).toContain("저장된 시장 범위(국내(한국))와 다른 범위(국외(세계))로 변경합니다");
    expect(empty).toContain('data-testid="rerun-geography-reason"');
    expect(empty).toContain("변경 사유 (필수)");
    expect(empty).toContain("시장 범위를 변경하려면 사유를 입력해야 합니다.");
    expect(empty).toContain('aria-invalid="true"');
    expect(empty).toMatch(/<button[^>]*disabled[^>]*>다음<\/button>/);
    expect(empty).toContain('id="geo-change-warning"');

    const withReason = render(
      createElement(LinkCandidatesModal, {
        ctx: modalCtx(modalState({ ...base, geographyReason: "국외 시장 확대" })),
      }),
    );
    expect(withReason).toContain("국외 시장 확대");
    expect(withReason).not.toContain('aria-invalid="true"');
    expect(withReason).not.toContain("시장 범위를 변경하려면 사유를 입력해야 합니다.");
    expect(withReason).not.toMatch(/<button[^>]*disabled[^>]*>다음<\/button>/);
  });

  test("5. rerun candidates step: no geography select; stored and legacy both have 이전; change notice shown", () => {
    const storedHtml = render(
      createElement(LinkCandidatesModal, {
        ctx: modalCtx(
          modalState({
            rerunAnalysisId: "a1",
            storedGeography: "domestic",
            step: "candidates",
            marketGeography: "domestic",
            candidates: MODAL_CANDIDATES,
            selected: new Set(["잠금산업"]),
          }),
        ),
      }),
    );
    expect(storedHtml).not.toContain('data-testid="rerun-geography-selector"');
    expect(storedHtml).toContain("시장 범위: 국내(한국)");
    expect(storedHtml).toContain("재분석 대상 산업과 연관성이 있는 산업 후보입니다");
    expect(storedHtml).toContain(">이전</button>");
    expect(storedHtml).not.toContain('data-testid="scope-change-notice"');
    expect(storedHtml.match(/type="checkbox"/g)?.length).toBe(3);

    const legacyHtml = render(
      createElement(LinkCandidatesModal, {
        ctx: modalCtx(
          modalState({
            rerunAnalysisId: "a1",
            storedGeography: null,
            step: "candidates",
            marketGeography: "global",
            candidates: MODAL_CANDIDATES,
            selected: new Set(["잠금산업"]),
          }),
        ),
      }),
    );
    expect(legacyHtml).not.toContain('data-testid="rerun-geography-selector"');
    expect(legacyHtml).toContain(">이전</button>");
    expect(legacyHtml).toContain("재분석 시작");

    const changedHtml = render(
      createElement(LinkCandidatesModal, {
        ctx: modalCtx(
          modalState({
            rerunAnalysisId: "a1",
            storedGeography: "domestic",
            step: "candidates",
            marketGeography: "global",
            geographyReason: "국외 시장 확대",
            candidates: MODAL_CANDIDATES,
            selected: new Set(["잠금산업"]),
          }),
        ),
      }),
    );
    expect(changedHtml).toContain("시장 범위: 국외(세계)");
    expect(changedHtml).toContain('data-testid="scope-change-notice"');
    expect(changedHtml).toContain("재분석 시작 시 변경된 시장 범위(국외(세계))가 새 버전에 적용됩니다.");
    expect(changedHtml).toContain(">이전</button>");
  });

  test("6. i18n: new keys exist, retired keys removed, errors + useMarketLinking contract", () => {
    const lookup = (obj: unknown, path: string): unknown =>
      path
        .split(".")
        .reduce<unknown>(
          (acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
          obj,
        );
    const required = [
      "stages.s1.linkCandidatesModal.geographyStepTitle",
      "stages.s1.linkCandidatesModal.legacyRerunGeographyNote",
      "stages.s1.linkCandidatesModal.storedRerunGeographyNote",
      "stages.s1.linkCandidatesModal.scopeChangeWarning",
      "stages.s1.linkCandidatesModal.scopeChangeReasonLabel",
      "stages.s1.linkCandidatesModal.scopeChangeReasonPlaceholder",
      "stages.s1.linkCandidatesModal.scopeChangeReasonRequired",
      "stages.s1.linkCandidatesModal.scopeChangeNotice",
      "stages.s1.linkCandidatesModal.geographyStepIndicator",
      "stages.s1.linkCandidatesModal.selectLinkedStepIndicator",
      "stages.s1.linkCandidatesModal.next",
      "stages.s1.linkCandidatesModal.confirmedGeography",
      "stages.s1.linkCandidatesModal.linkedIndustrySelectDescription",
      "stages.s1.linkCandidatesModal.startWithP1LinkedQueued",
      "stages.s1.linkCandidatesModal.alreadyRegisteredLinkedIndustriesAre",
      "stages.s1.linkCandidatesModal.relationNotQueueable",
      "stages.s1.useMarketLinking.linkedQueuePartialFailure",
      "stages.s1.useMarketLinking.scopeChangeReasonRequired",
      "stages.s1.sizingCharts.total",
      "stages.s1.sizingScenarioCharts.total",
      "stages.s1.sizingScenarioCharts.totalMarket",
      "stages.s1.sizingScenarioCharts.regionalShareByYearAnd",
      "errors.codes.active_analysis_geography_mismatch",
      "errors.codes.geography_confirmation_required",
      "errors.codes.anchor_cycle",
    ];
    for (const key of required) {
      for (const cat of [ko, en]) {
        const v = lookup(cat, key);
        expect([key, typeof v]).toEqual([key, "string"]);
        expect(String(v).length).toBeGreaterThan(0);
      }
    }
    expect(lookup(ko, "stages.s1.sizingCharts.total")).toBe("총합");
    expect(lookup(en, "stages.s1.sizingCharts.total")).toBe("Total");
    expect(lookup(ko, "stages.s1.sizingScenarioCharts.total")).toBe("총합");
    expect(lookup(en, "stages.s1.sizingScenarioCharts.total")).toBe("Total");
    expect(lookup(ko, "stages.s1.sizingScenarioCharts.totalMarket")).toBe("총합 ($B)");
    expect(lookup(en, "stages.s1.sizingScenarioCharts.totalMarket")).toBe("Total ($B)");
    expect(lookup(ko, "stages.s1.sizingScenarioCharts.regionalShareByYearAnd")).toBe("연도별 권역 점유율 및 총합");
    expect(lookup(en, "stages.s1.sizingScenarioCharts.regionalShareByYearAnd")).toBe(
      "Regional share by year and total",
    );
    for (const key of [
      "stages.s1.linkCandidatesModal.linkedIndustryPreviewValueChain",
      "stages.s1.linkCandidatesModal.theFirstAnalysisRunsFor",
      "stages.s1.sizingCharts.global",
      "stages.s1.sizingScenarioCharts.global",
      "stages.s1.sizingScenarioCharts.globalTotalMarket",
    ]) {
      expect(lookup(ko, key)).toBeUndefined();
      expect(lookup(en, key)).toBeUndefined();
    }
    for (const cat of [ko, en]) {
      const linking = (cat as { stages: { s1: { useMarketLinking: Record<string, unknown> } } }).stages.s1
        .useMarketLinking;
      expect(Object.keys(linking).some((k) => /skip|reused/i.test(k))).toBe(false);
      expect(JSON.stringify(linking)).not.toContain("건너뛰");
    }
  });
});

describe("component wiring source checks", () => {
  const srcOf = (rel: string) => readFileSync(new URL(`${WEB}/${rel}`, import.meta.url), "utf8");
  test("SizingGrowthTabs wires pinning summary, gap split, geography badge and waiver panel", () => {
    const src = srcOf("components/stages/market/SizingGrowthTabs.tsx");
    expect(src).toContain("<PinningSummaryCard");
    expect(src).toContain("<GrowthGapSplit");
    expect(src).toContain("<GeographyBadge");
    expect(src).toContain("<WaiverPanel");
  });
  test("CalibrationPanel requires a market geography selector on the reference form", () => {
    const src = srcOf("components/stages/market/CalibrationPanel.tsx");
    expect(src).toContain('data-testid="external-reference-geography"');
    expect(src).toContain("market_geography: refForm.market_geography || undefined");
    expect(src).toContain("base_year");
    expect(src).toContain("base_size_b");
  });
  test("TargetScopeEditor renders country options only from stored data and sends countries", () => {
    const src = srcOf("components/TargetScopeEditor.tsx");
    expect(src).toContain("country_options");
    expect(src).toContain('data-testid="target-scope-country-group"');
    expect(src).toContain("countryOptions.length > 0");
    expect(src).toContain("countries,");
    expect(src).not.toContain("const REGION_LABEL =");
  });
  test("1. IndustryListSection has the new-analysis geography selector and submits with it", () => {
    const src = srcOf("components/stages/market/IndustryListSection.tsx");
    expect(src).toContain('data-testid="market-geography-selector"');
    expect(src).toContain("newGeography");
    expect(src).toContain("setNewGeography");
    expect(src).toContain("!newName.trim() || !newGeography");
    expect(src).toContain("openLinkModal(newName.trim(), null, { marketGeography: newGeography })");
  });
  test("2. LinkCandidatesModal uses rerun-geography-selector and no preview-only copy/branch", () => {
    const src = srcOf("components/stages/market/LinkCandidatesModal.tsx");
    expect(src).toContain('data-testid="rerun-geography-selector"');
    expect(src).toContain('type="checkbox"');
    expect(src).not.toContain("theFirstAnalysisRunsFor");
    expect(src).not.toContain("linkedIndustryPreviewValueChain");
    expect(src).not.toContain("informational");
  });
  test("MarketReport shows the scope badge and delegates rerun wiring to children", () => {
    const src = srcOf("components/stages/market/MarketReport.tsx");
    expect(src).toContain("<GeographyBadge");
    expect(src).not.toContain("legacyGeography");
    expect(src).toContain("onRequestRerun");
    expect(srcOf("components/stages/market/SizingCharts.tsx")).toContain('data-testid="domestic-single-axis-note"');
    expect(srcOf("components/stages/market/SizingMarketTabs.tsx")).toContain("<SectionScopeBadge");
    expect(srcOf("components/stages/market/SizingAnalysisTabs.tsx")).toContain("<SectionScopeBadge");
  });
  test("3. region total labels use total/totalMarket keys, never the old global/globalTotalMarket keys", () => {
    const charts = srcOf("components/stages/market/SizingCharts.tsx");
    const scenario = srcOf("components/stages/market/SizingScenarioCharts.tsx");
    expect(charts).toContain('t("total")');
    expect(charts).not.toContain('t("global")');
    expect(charts).not.toContain('t("globalTotalMarket")');
    expect(scenario).toContain('t("total")');
    expect(scenario).toContain('t("totalMarket")');
    expect(scenario).not.toContain('t("global")');
    expect(scenario).not.toContain('t("globalTotalMarket")');
  });
  test("4. useMarketLinking opens reruns at geography with stored preselected and no candidate fetch", () => {
    const linking = srcOf("components/stages/market/useMarketLinking.ts");
    const open = linking.slice(
      linking.indexOf("async function openLinkModal("),
      linking.indexOf("function setGeographyReason("),
    );
    const rerunOpen = open.slice(open.indexOf("const step = initialLinkModalStep(rerunAnalysisId"));
    expect(rerunOpen).toContain("const step = initialLinkModalStep(rerunAnalysisId, storedGeography)");
    expect(rerunOpen).toContain("candidatesLoaded: false");
    expect(rerunOpen).toContain('marketGeography: storedGeography ?? ""');
    expect(rerunOpen).not.toContain("fetchCandidates");
    expect(rerunOpen).not.toContain("await fetchCandidates");
    expect(linking).toContain("canProceedFromRerunGeographyStep(");
    expect(linking).toContain("resolveRerunGeographyRequest(");
    expect(linking).toContain("...rerunRequest.payload");
    expect(linking).toContain("scopeChangeReasonRequired");
    expect(linking).toContain("propagation_item_id");
    const queue = srcOf("lib/link-analysis-queue.ts");
    expect(queue).toContain("market_geography_change");
    expect(queue).toContain("confirm_scope_change: true");
    expect(queue).toContain("reason: trimmed");
    expect(queue).toContain('mode: "declare"');
    expect(queue).toContain('mode: "inherit"');
    expect(queue).toContain('mode: "change"');
  });
  test("5. LinkCandidatesModal wires stored/legacy notes, change warning, reason and notice", () => {
    const src = srcOf("components/stages/market/LinkCandidatesModal.tsx");
    expect(src).toContain("storedRerunGeographyNote");
    expect(src).toContain("legacyRerunGeographyNote");
    expect(src).toContain("scopeChangeWarning");
    expect(src).toContain("scopeChangeReasonLabel");
    expect(src).toContain("scopeChangeReasonRequired");
    expect(src).toContain("scopeChangeNotice");
    expect(src).toContain('data-testid="rerun-geography-reason"');
    expect(src).toContain('htmlFor="rerun-geography-reason"');
    expect(src).toContain("canProceedFromRerunGeographyStep(");
    expect(src).toContain("aria-required");
    expect(src).toContain("aria-invalid");
  });
  test("6. all single-item rerun entry points route through onRequestRerun with no direct /rerun POST", () => {
    for (const rel of [
      "components/stages/market/MarketReport.tsx",
      "components/stages/market/UniformFallbackNotice.tsx",
      "components/stages/market/SizingGrowthTabs.tsx",
      "components/stages/market/GrowthBannerViews.tsx",
      "components/stages/market/PropagationPanel.tsx",
    ]) {
      const src = srcOf(rel);
      expect([rel, src.includes("legacyGeography")]).toEqual([rel, false]);
      expect([rel, /api\.post\([\s\S]{0,200}?\/rerun/.test(src)]).toEqual([rel, false]);
      expect(src).toContain("onRequestRerun");
    }
    const prop = srcOf("components/stages/market/PropagationPanel.tsx");
    expect(prop).toContain("onRequestRerun?.(analysisId, { propagationItemId: id })");
  });
});
