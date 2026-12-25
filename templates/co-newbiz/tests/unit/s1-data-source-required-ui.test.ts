// S1 data_source_required UI/API/i18n seam (design
// 2026-12-15-s1-data-source-required-gate-design D-10/D-11/D-13, DEC-20261215-06;
// design 2026-12-15-s1-search-source-acquisition D-9/D-12): DataSourceRequiredNotice
// empty/retained states, guidance (no standalone checklist), collapsible search
// diagnostics, assist controls gated by write permission, external-reference form
// wiring, list chips/filters, detail empty-state suppression, ko/en parity and
// source-level wiring.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";
import { dataSourceRequiredErrorMessage } from "../../app/web-next/lib/s1-grounding.ts";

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
const { DataSourceRequiredNotice, applyReferenceToEmptyFields, formFromReference, makeEmptyRefForm, refFormSnapshot } =
  (await import(`${WEB}/components/stages/market/DataSourceRequiredNotice.tsx`)) as {
    DataSourceRequiredNotice: unknown;
    applyReferenceToEmptyFields: (
      current: Record<string, string>,
      ref: Record<string, unknown>,
      opts?: { targetYearTouched?: boolean },
    ) => { form: Record<string, string>; changed: boolean };
    formFromReference: (ref: Record<string, unknown>) => Record<string, string>;
    makeEmptyRefForm: (geography?: "domestic" | "global" | null) => Record<string, string>;
    refFormSnapshot: (form: Record<string, string>) => string;
  };
const { SearchDiagnosticsPanel } = (await import(`${WEB}/components/stages/market/SearchDiagnosticsPanel.tsx`)) as {
  SearchDiagnosticsPanel: unknown;
};
const { parseKeywords } = (await import(`${WEB}/components/stages/market/SearchAssistSection.tsx`)) as {
  parseKeywords: (raw: string) => { keywords: string[]; tooLong: boolean };
};
const { IndustryTable } = (await import(`${WEB}/components/stages/market/IndustryTable.tsx`)) as {
  IndustryTable: unknown;
};
const { emptyLegacyRefAction } = (await import(`${WEB}/components/stages/market/legacy-reference.ts`)) as {
  emptyLegacyRefAction: () => Record<string, unknown>;
};

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

const diagnosticsFixture = {
  failed_at: "2026-12-15T00:00:00.000Z",
  search_run_id: "01JSEARCHRUN",
  analysis_id: "ana-1",
  geography: "domestic" as const,
  locale: { gl: "kr", hl: "ko", locale_fallback: false },
  rounds: [
    {
      round: 1,
      queries: [
        {
          query: "수소 연료전지 국내 시장 규모 2026",
          origin: "template",
          providers: [
            { name: "tavily", status: "quota_exceeded", http: 432, resultCount: 0 },
            { name: "duckduckgo", status: "blocked" },
          ],
          resultCount: 0,
        },
      ],
      groundedCount: 0,
      skipped: [{ url: "https://example.com/report.pdf", reason: "scope_mismatch", detail: "global only" }],
    },
  ],
  candidates: [
    {
      title: "수소연료전지 산업 전망",
      url: "https://example.com/report",
      publisher: "○○연구원",
      credibilityTier: 2,
      category: "research_institute",
      status: "skipped",
      reason: "quote_not_found",
      lineage: {
        kind: "cited_reference",
        depth: 1,
        citedFromUrl: "https://example.com/citing",
        citedFromLabel: "인용 보고서",
        verification: "unverified",
      },
    },
  ],
  totals: { queries: 1, candidates: 1, fetches: 0, groundedItems: 0, llmExpansionCalls: 0, durationMs: 1234 },
  failure_causes: ["Tavily 쿼터 초과(432)"],
};

const noticeProps = (over: Record<string, unknown> = {}) => ({
  analysisId: "ana-1",
  industryId: "ind-1",
  status: "data_source_required",
  hasGroundedVersions: false,
  latestGroundedVersionNo: null,
  geography: "global" as const,
  mode: "empty" as const,
  onRerun: () => {},
  searchDiagnostics: null,
  ...over,
});

const lookup = (obj: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (acc, k) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
      obj,
    );

describe("DataSourceRequiredNotice — empty state (ko)", () => {
  test("renders guidance + reference form + rerun, without the old standalone checklist list", () => {
    const html = render(createElement(DataSourceRequiredNotice, noticeProps()));
    expect(html).toContain('data-testid="data-source-required-notice"');
    expect(html).toContain('data-mode="empty"');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("<h2");
    expect(html).toContain("시장 분석 자료 필요");
    expect(html).toContain("외부 근거가 있는 시장 분석 출처가 없어 분석을 진행하지 않았습니다.");
    expect(html).toContain("자료가 없어 새 버전을 만들지 않았습니다.");
    // The 7-item checklist was removed in favour of one-line guidance + formHint.
    expect(html).not.toMatch(/<ul[^>]*class="sizing-note-list"[^>]*aria-label="필요한 자료"/);
    expect(html).not.toContain("필요한 자료");
    expect(html).not.toContain("<li>시장 범위");
    expect(html).toContain('data-testid="data-source-required-guidance"');
    expect(html).toContain("외부 참조 등록 양식에 출처 정보를 입력하거나");
    expect(html).toContain("시장 정의·범위 근거는 출처명과 URL에 시장 정의가 드러나도록 기재하세요.");
    expect(html).toContain('data-testid="data-source-required-reference-form"');
    expect(html).toContain("외부 참조 등록");
    expect(html).toContain('name="source_label"');
    expect(html).toContain('name="source_url"');
    expect(html).toContain('name="market_geography"');
    expect(html).toContain('name="base_year"');
    expect(html).toContain('name="base_size_b"');
    expect(html).toContain('name="target_year"');
    expect(html).toContain('name="external_cagr_pct"');
    expect(html).toContain('name="external_size_b"');
    expect(html).toContain('data-testid="external-reference-geography"');
    expect(html).toMatch(/<option[^>]*value="global"[^>]*selected/);
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>자료 등록 후 재분석<\/button>/);
    expect(html).not.toContain("SizingReport");
  });

  test("diagnostics toggle renders empty state when search_diagnostics is null and full panel when present", () => {
    const emptyHtml = render(createElement(DataSourceRequiredNotice, noticeProps()));
    expect(emptyHtml).toContain('data-testid="search-diagnostics-details"');
    expect(emptyHtml).toContain("<details");
    expect(emptyHtml).toContain("<summary");
    expect(emptyHtml).toContain("검색 진단 보기");
    expect(emptyHtml).toContain('data-testid="search-diagnostics-empty"');
    expect(emptyHtml).toContain("저장된 검색 진단이 없습니다.");

    const fullHtml = render(
      createElement(DataSourceRequiredNotice, noticeProps({ searchDiagnostics: diagnosticsFixture })),
    );
    expect(fullHtml).toContain('data-testid="search-diagnostics-panel"');
    expect(fullHtml).toContain("수소 연료전지 국내 시장 규모 2026");
    expect(fullHtml).toContain("Tavily");
    expect(fullHtml).toContain("쿼터 초과");
    expect(fullHtml).toContain("HTTP 432");
    expect(fullHtml).toContain("차단됨");
    expect(fullHtml).toContain("제외된 후보와 사유");
    expect(fullHtml).toContain("시장 범위 불일치");
    expect(fullHtml).toContain("찾은 출처 후보");
    expect(fullHtml).toContain('target="_blank"');
    expect(fullHtml).toContain('rel="noopener noreferrer"');
    expect(fullHtml).toContain("인용 경로");
    expect(fullHtml).toContain("인용한 문서");
    expect(fullHtml).toContain("원출처를 확인하지 못함");
    expect(fullHtml).toContain("연구기관");
    expect(fullHtml).toContain("Tavily 쿼터 초과(432)");
    expect(fullHtml).toContain("합계");
    expect(fullHtml).toContain("소요 ms: 1234");
  });

  test("assist section is writable-only and wired to search-assist / prefill / explicit rerun", () => {
    const html = render(createElement(DataSourceRequiredNotice, noticeProps()));
    expect(html).toContain('data-testid="search-assist-section"');
    expect(html).toContain("출처 직접 찾기 · 보조 검색");
    expect(html).toContain("공개된 페이지만 사용하며 로그인·페이월·유료 보고서를 우회하지 않습니다.");
    expect(html).toContain('data-testid="search-assist-url-form"');
    expect(html).toContain('name="assist_url"');
    expect(html).toContain('name="assist_keywords"');
    expect(html).toContain("출처 URL(웹 페이지 또는 PDF)");
    expect(html).toContain("검색 키워드(최대 3개, 쉼표 구분)");
    expect(html).toContain("키워드로 다시 검색");
    expect(html).not.toContain("이 출처로 추출: 수소연료전지 산업 전망");
    const withDiag = render(
      createElement(DataSourceRequiredNotice, noticeProps({ searchDiagnostics: diagnosticsFixture })),
    );
    expect(withDiag).toContain("이 출처로 추출: 수소연료전지 산업 전망");
    expect(withDiag).toContain('data-testid="search-assist-section"');
  });
});

describe("SearchDiagnosticsPanel — shared render contract", () => {
  test("renders empty message for null diagnostics", () => {
    const html = render(createElement(SearchDiagnosticsPanel, { diagnostics: null }));
    expect(html).toContain('data-testid="search-diagnostics-empty"');
    expect(html).toContain("저장된 검색 진단이 없습니다.");
  });

  test("renders rounds, providers, skipped reasons, candidates, lineage and totals in ko/en", () => {
    const html = render(createElement(SearchDiagnosticsPanel, { diagnostics: diagnosticsFixture }));
    expect(html).toContain('data-testid="search-diagnostics-panel"');
    expect(html).toContain("검색 라운드");
    expect(html).toContain("실행한 검색어");
    expect(html).toContain("검색 제공자 상태");
    expect(html).toContain("라운드 1");
    expect(html).toContain("Tavily");
    expect(html).toContain("쿼터 초과");
    expect(html).toContain("차단됨");
    expect(html).toContain("시장 범위 불일치");
    expect(html).toContain("원문에서 인용문을 찾지 못함");
    expect(html).toContain("○○연구원");
    expect(html).toContain("신뢰 계층 2");
    expect(html).toContain('data-testid="diagnostics-lineage"');
    expect(html).toContain("원출처를 확인하지 못함");
    expect(html).toContain("overflow-wrap:anywhere");
    // links carry explicit new-window semantics
    expect(html).toContain('aria-label="수소연료전지 산업 전망 (새 창에서 열기)"');

    const enHtml = render(createElement(SearchDiagnosticsPanel, { diagnostics: diagnosticsFixture }), "en");
    expect(enHtml).toContain("Search rounds");
    expect(enHtml).toContain("Quota exceeded");
    expect(enHtml).toContain("Blocked");
    expect(enHtml).toContain("Market scope mismatch");
    expect(enHtml).toContain("Original source could not be verified");
    expect(enHtml).toContain("Totals");
  });

  test("omits assist action when onExtractUrl is not supplied and shows it when supplied", () => {
    const noAction = render(createElement(SearchDiagnosticsPanel, { diagnostics: diagnosticsFixture }));
    expect(noAction).not.toContain("이 출처로 추출");
    const action = render(
      createElement(SearchDiagnosticsPanel, {
        diagnostics: diagnosticsFixture,
        onExtractUrl: () => {},
      }),
    );
    expect(action).toContain("이 출처로 추출");
  });

  test("parseKeywords enforces up to 3 comma-separated keywords and 120-char limit", () => {
    expect(parseKeywords(" a, b , , c, d ").keywords).toEqual(["a", "b", "c"]);
    expect(parseKeywords(" a, b, c ").tooLong).toBe(false);
    expect(parseKeywords(`${"x".repeat(121)}, ok`).tooLong).toBe(true);
    expect(parseKeywords("").keywords).toEqual([]);
  });
});

describe("DataSourceRequiredNotice — retained state", () => {
  test("renders the retained banner with the kept grounded version and keeps guidance/form/action", () => {
    const html = render(
      createElement(
        DataSourceRequiredNotice,
        noticeProps({
          status: "completed",
          hasGroundedVersions: true,
          latestGroundedVersionNo: 13,
          mode: "retained",
        }),
      ),
    );
    expect(html).toContain('data-mode="retained"');
    expect(html).toContain('data-has-grounded-versions="true"');
    expect(html).toContain("시장 분석 자료 필요 — 최신 유효 버전 v13 유지");
    expect(html).not.toContain("필요한 자료");
    expect(html).toContain('data-testid="data-source-required-guidance"');
    expect(html).toContain('data-testid="data-source-required-reference-form"');
    expect(html).toContain("자료 등록 후 재분석");
  });

  test("en locale parity for title/body/guidance/diagnostics/actions and retained banner", () => {
    const emptyEn = render(createElement(DataSourceRequiredNotice, noticeProps()), "en");
    expect(emptyEn).toContain("Market analysis data required");
    expect(emptyEn).toContain("No externally grounded market source was found, so the analysis did not run.");
    expect(emptyEn).toContain("View search diagnostics");
    expect(emptyEn).toContain("No search diagnostics were recorded.");
    expect(emptyEn).toContain("Find sources · assisted search");
    expect(emptyEn).toContain(
      "Only publicly accessible pages are used; login, paywalls and paid reports are not bypassed.",
    );
    expect(emptyEn).not.toContain("Required materials");
    expect(emptyEn).toContain("Register external reference");
    expect(emptyEn).toContain("Re-analyze after providing data");
    const retainedEn = render(
      createElement(
        DataSourceRequiredNotice,
        noticeProps({
          status: "completed",
          hasGroundedVersions: true,
          latestGroundedVersionNo: 13,
          mode: "retained",
        }),
      ),
      "en",
    );
    expect(retainedEn).toContain("Market analysis data required — latest valid v13 is kept");
  });

  test("viewers without curation rights see the notice + diagnostics but no assist/form/rerun action", () => {
    const html = render(
      createElement(DataSourceRequiredNotice, noticeProps({ canCurate: false, searchDiagnostics: diagnosticsFixture })),
    );
    expect(html).toContain("시장 분석 자료 필요");
    expect(html).toContain("검색 진단 보기");
    expect(html).toContain('data-testid="search-diagnostics-panel"');
    expect(html).not.toContain('data-testid="search-assist-section"');
    expect(html).not.toContain("이 출처로 추출");
    expect(html).not.toContain('data-testid="data-source-required-reference-form"');
    expect(html).not.toContain("자료 등록 후 재분석");
  });
});

describe("i18n catalog — data_source_required keys (ko/en)", () => {
  test("design key table exists non-empty in both locales with exact required copy", () => {
    const required = [
      "stages.s1.dataSourceRequired.title",
      "stages.s1.dataSourceRequired.body",
      "stages.s1.dataSourceRequired.guidance",
      "stages.s1.dataSourceRequired.registerReference",
      "stages.s1.dataSourceRequired.formHint",
      "stages.s1.dataSourceRequired.referenceSaved",
      "stages.s1.dataSourceRequired.referenceActive",
      "stages.s1.dataSourceRequired.recordFirstWarning",
      "stages.s1.dataSourceRequired.rerunAfterReference",
      "stages.s1.dataSourceRequired.retainedBanner",
      "stages.s1.dataSourceRequired.noVersionBumped",
      "stages.s1.dataSourceRequired.diagnosticsToggle",
      "stages.s1.dataSourceRequired.diagnosticsEmpty",
      "stages.s1.dataSourceRequired.diagnosticsRounds",
      "stages.s1.dataSourceRequired.diagnosticsQueries",
      "stages.s1.dataSourceRequired.diagnosticsProviders",
      "stages.s1.dataSourceRequired.diagnosticsSkipped",
      "stages.s1.dataSourceRequired.candidateUrls",
      "stages.s1.dataSourceRequired.lineageLabel",
      "stages.s1.dataSourceRequired.lineageCitedFrom",
      "stages.s1.dataSourceRequired.lineageOriginalVerified",
      "stages.s1.dataSourceRequired.lineageUnresolved",
      "stages.s1.searchAssist.title",
      "stages.s1.searchAssist.extractUrl",
      "stages.s1.searchAssist.urlLabel",
      "stages.s1.searchAssist.urlPlaceholder",
      "stages.s1.searchAssist.keywordsLabel",
      "stages.s1.searchAssist.keywordSearch",
      "stages.s1.searchAssist.extracting",
      "stages.s1.searchAssist.prefillApplied",
      "stages.s1.searchAssist.quoteVerified",
      "stages.s1.searchAssist.quoteUnverified",
      "stages.s1.searchAssist.noResult",
      "stages.s1.searchAssist.pdfUnavailable",
      "stages.s1.searchAssist.publicOnlyNotice",
      "stages.s1.searchAssist.rateLimited",
      "stages.s1.searchAssist.reason.robotsDisallowed",
      "stages.s1.searchAssist.reason.scopeMismatch",
      "stages.s1.searchAssist.categories.researchInstitute",
      "stages.s1.industryTable.dataSourceRequiredChip",
      "stages.s1.industryTable.dataSourceRequiredRetainedChip",
      "stages.s1.industryTable.dataSourceRequiredChipTitle",
      "stages.s1.industryTable.dataSourceRequiredRetainedChipTitle",
      "stages.s1.industryTable.dataSourceRequiredInline",
      "stages.s1.industryTable.dataSourceRequiredRetainedInline",
      "stages.s1.industryTable.dataSourceRequiredOpenReport",
      "stages.s1.industryListSection.dataSourceRequired",
      "errors.codes.data_source_required",
    ];
    for (const key of required) {
      for (const cat of [ko, en]) {
        const v = lookup(cat, key);
        expect([key, typeof v]).toEqual([key, "string"]);
        expect(String(v).length).toBeGreaterThan(0);
      }
    }
    // Obsolete standalone-checklist keys are gone from both catalogs.
    for (const key of [
      "stages.s1.dataSourceRequired.checklistTitle",
      "stages.s1.dataSourceRequired.checklistScope",
      "stages.s1.dataSourceRequired.checklistBaseYear",
      "stages.s1.dataSourceRequired.checklistBaseSize",
      "stages.s1.dataSourceRequired.checklistCagr",
      "stages.s1.dataSourceRequired.checklistSourceLabel",
      "stages.s1.dataSourceRequired.checklistSourceUrl",
      "stages.s1.dataSourceRequired.checklistDefinition",
    ]) {
      for (const cat of [ko, en]) expect(lookup(cat, key)).toBeUndefined();
    }
    expect(lookup(ko, "stages.s1.dataSourceRequired.title")).toBe("시장 분석 자료 필요");
    expect(lookup(en, "stages.s1.dataSourceRequired.title")).toBe("Market analysis data required");
    expect(lookup(ko, "stages.s1.dataSourceRequired.body")).toBe(
      "외부 근거가 있는 시장 분석 출처가 없어 분석을 진행하지 않았습니다. 아래 자료를 등록한 뒤 재분석하세요.",
    );
    expect(lookup(en, "stages.s1.dataSourceRequired.body")).toBe(
      "No externally grounded market source was found, so the analysis did not run. Provide the materials below and re-analyze.",
    );
    expect(lookup(ko, "stages.s1.dataSourceRequired.diagnosticsToggle")).toBe("검색 진단 보기");
    expect(lookup(en, "stages.s1.dataSourceRequired.diagnosticsToggle")).toBe("View search diagnostics");
    expect(lookup(ko, "stages.s1.searchAssist.title")).toBe("출처 직접 찾기 · 보조 검색");
    expect(lookup(en, "stages.s1.searchAssist.title")).toBe("Find sources · assisted search");
    expect(lookup(ko, "stages.s1.dataSourceRequired.retainedBanner")).toBe(
      "시장 분석 자료 필요 — 최신 유효 버전 v{version} 유지",
    );
    expect(lookup(en, "stages.s1.dataSourceRequired.retainedBanner")).toBe(
      "Market analysis data required — latest valid v{version} is kept",
    );
    expect(lookup(ko, "stages.s1.dataSourceRequired.noVersionBumped")).toBe("자료가 없어 새 버전을 만들지 않았습니다.");
    expect(lookup(ko, "errors.codes.data_source_required")).toBe(
      "외부 근거가 있는 시장 분석 출처가 없습니다. 시장 범위·기준연도·기준 시장규모·CAGR·출처명/URL·시장 정의 근거를 등록한 뒤 재분석하세요.",
    );
    expect(lookup(en, "errors.codes.data_source_required")).toBe(
      "No externally grounded market source is available. Provide market scope, base year, base market size, CAGR, source name/URL and market definition evidence, then re-analyze.",
    );
    expect(lookup(ko, "stages.s1.industryTable.dataSourceRequiredChip")).toBe("시장 분석 자료 필요");
    expect(lookup(en, "stages.s1.industryTable.dataSourceRequiredChip")).toBe("Market analysis data required");
    expect(lookup(ko, "stages.s1.industryListSection.dataSourceRequired")).toBe("자료 필요");
    expect(lookup(en, "stages.s1.industryListSection.dataSourceRequired")).toBe("Data needed");
  });

  test("the dataSourceRequired and searchAssist namespace trees match between ko and en", () => {
    const keys = (o: unknown, prefix = ""): string[] =>
      Object.entries(o as Record<string, unknown>).flatMap(([k, v]) =>
        v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
      );
    const nsOf = (c: Record<string, unknown>, name: "dataSourceRequired" | "searchAssist") =>
      (c.stages as { s1: Record<string, Record<string, unknown>> }).s1[name]!;
    for (const name of ["dataSourceRequired", "searchAssist"] as const) {
      const k = nsOf(ko, name);
      const e = nsOf(en, name);
      expect(keys(k).sort()).toEqual(keys(e).sort());
      for (const obj of [k, e]) for (const key of keys(obj)) expect(String(obj[key]).length).toBeGreaterThan(0);
    }
  });
});

describe("IndustryTable — data_source_required chip/notice/filters", () => {
  const analysis = (over: Record<string, unknown> = {}) => ({
    id: "ana-1",
    status: "data_source_required",
    current_step: 0,
    latest_version: null,
    created_at: "2026-12-15T00:00:00.000Z",
    completed_at: null,
    error_message: dataSourceRequiredErrorMessage("global"),
    ...over,
  });
  const row = (id: string, name: string, over: Record<string, unknown> = {}) => ({
    id,
    name_ko: name,
    name_en: null,
    ksic_code: null,
    driver_count: 0,
    analysis: analysis(over),
  });
  const buildCtx = (rows: unknown[], over: Record<string, unknown> = {}) => ({
    overview: {
      industries: rows,
      drivers: [],
      stats: { value_chain_links: 0, proxy_links: 0, series_count: 0, observation_count: 0 },
    },
    editing: null,
    selectedIndustry: null,
    setEditing: () => {},
    canCurate: true,
    pinBusyId: null,
    togglePin: async () => {},
    loadDetail: () => {},
    savingEdit: false,
    visibleIndustries: rows,
    flatRows: rows.map((ind) => ({ ind, relation: null, childCount: 0, expanded: false, onToggle: null })),
    saveEdit: async () => {},
    deleteIndustry: () => {},
    STALE_DAYS: 90,
    relDate: () => "2026-12-15",
    rerunAnalysis: async () => {},
    legacyRefAction: emptyLegacyRefAction(),
    retireLegacyReferenceAndRerun: async () => {},
    ...over,
  });

  test("status=data_source_required shows the distinct chip (not generic failure), inline status notice and retains rerun", () => {
    const rows = [row("ind-1", "데이터센터 비상전원 시험서비스")];
    const ctx = buildCtx(rows);
    const html = render(createElement(IndustryTable, { ctx, rows: ctx.flatRows }));
    expect(html).toContain('data-testid="data-source-required-ana-1"');
    expect(html).toContain("시장 분석 자료 필요");
    expect(html).toContain("기준연도(base_year)");
    expect(html).not.toContain(">분석 실패</span>");
    expect(html).toContain('data-testid="data-source-required-notice-ana-1"');
    expect(html).toContain('role="status"');
    expect(html).toContain("리포트에서 외부 참조 등록");
    expect(html).toMatch(/<button[^>]*class="btn-ghost btn-sm sizing-rerun-btn"[^>]*>재분석<\/button>/);
  });

  test("completed + data_source_required error_message shows the retained chip and inline notice (not generic failed vN kept)", () => {
    const rows = [
      row("ind-1", "청정수소 발전사업", {
        status: "completed",
        latest_version: 10,
        completed_at: "2026-12-14T00:00:00.000Z",
      }),
    ];
    const ctx = buildCtx(rows);
    const html = render(createElement(IndustryTable, { ctx, rows: ctx.flatRows }));
    expect(html).toContain('data-testid="data-source-required-ana-1"');
    expect(html).toContain("시장 분석 자료 필요 · v10 유지");
    expect(html).not.toContain("재분석 실패 (v10 유지)");
    expect(html).toContain("최신 유효 버전 v10을 유지 중입니다");
  });

  test("a non-data-source completed error still renders the existing failed-vN-kept chip", () => {
    const rows = [
      row("ind-1", "산업", {
        status: "completed",
        latest_version: 4,
        completed_at: "2026-12-14T00:00:00.000Z",
        error_message: "analysis failed: timeout",
      }),
    ];
    const ctx = buildCtx(rows);
    const html = render(createElement(IndustryTable, { ctx, rows: ctx.flatRows }));
    expect(html).toContain("재분석 실패 (v4 유지)");
    expect(html).not.toContain('data-testid="data-source-required-ana-1"');
  });

  test("en locale chip parity", () => {
    const rows = [row("ind-1", "Industry")];
    const ctx = buildCtx(rows);
    const html = render(createElement(IndustryTable, { ctx, rows: ctx.flatRows }), "en");
    expect(html).toContain("Market analysis data required");
    expect(html).toContain("Register external reference in report");
  });
});

describe("DataSourceRequiredNotice — active reference load + unrecorded edits", () => {
  const gmRef = {
    source_label: "GM Insights",
    source_url: "https://www.gminsights.com/ko/industry-analysis/railway-signaling-system-market",
    market_geography: "global",
    base_year: 2025,
    base_size_b: 21.4,
    target_year: 2035,
    external_cagr_pct: 4.6,
    external_size_b: 33.49,
  };

  test("applyReferenceToEmptyFields fills empty/default fields from an active reference", () => {
    const empty = makeEmptyRefForm("global");
    const applied = applyReferenceToEmptyFields(empty, gmRef);
    expect(applied.changed).toBe(true);
    expect(applied.form).toMatchObject({
      source_label: "GM Insights",
      source_url: gmRef.source_url,
      market_geography: "global",
      base_year: "2025",
      base_size_b: "21.4",
      target_year: "2035",
      external_cagr_pct: "4.6",
      external_size_b: "33.49",
    });
    expect(refFormSnapshot(applied.form)).toBe(refFormSnapshot(formFromReference(gmRef)));
  });

  test("applyReferenceToEmptyFields never overwrites user-typed values", () => {
    const current = {
      ...makeEmptyRefForm("global"),
      source_label: "My source",
      target_year: "2031",
      base_size_b: "99",
    };
    const applied = applyReferenceToEmptyFields(current, gmRef, { targetYearTouched: true });
    expect(applied.form.source_label).toBe("My source");
    expect(applied.form.target_year).toBe("2031");
    expect(applied.form.base_size_b).toBe("99");
    expect(applied.form.base_year).toBe("2025");
    expect(applied.form.external_cagr_pct).toBe("4.6");
    expect(refFormSnapshot(applied.form)).not.toBe(refFormSnapshot(formFromReference(gmRef)));
  });

  test("snapshot detects unrecorded edits and ignores trailing whitespace", () => {
    const saved = formFromReference(gmRef);
    expect(refFormSnapshot(makeEmptyRefForm("global"))).not.toBe(refFormSnapshot(saved));
    const spaced = { ...saved, source_label: "  GM Insights  " };
    expect(refFormSnapshot(spaced)).toBe(refFormSnapshot(saved));
    expect(refFormSnapshot({ ...saved, target_year: "2034" })).not.toBe(refFormSnapshot(saved));
  });

  test("DataSourceRequiredNotice loads active reference via GET, shows it, and gates rerun on unrecorded edits", () => {
    const src = readFileSync(
      new URL(`${WEB}/components/stages/market/DataSourceRequiredNotice.tsx`, import.meta.url),
      "utf8",
    );
    expect(src).toContain("useEffect");
    expect(src).toMatch(/api\s*\n?\s*\.get<\{ reference: ExternalReferenceViewLike \| null \}>/);
    expect(src).toContain("/external-reference");
    expect(src).toContain("setActiveReference");
    expect(src).toContain('data-testid="external-reference-active"');
    expect(src).toContain('t("referenceActive"');
    expect(src).toContain('data-testid="reference-prefill-applied"');
    expect(src).toContain('ta("prefillApplied")');
    expect(src).toContain('data-testid="rerun-blocked-unrecorded"');
    expect(src).toContain('t("recordFirstWarning")');
    expect(src).toContain("handleRerun");
    expect(src).toContain("recordedSnapshot");
    expect(src).toContain("refFormSnapshot(refFormRef.current) !== recordedSnapshot");
    expect(src).toContain("// never overwrite a user-entered value");
    expect(src).not.toMatch(/api\.post\([\s\S]{0,200}?\/rerun/);
  });
});

describe("source wiring — D-9/D-10/D-11/D-12", () => {
  const srcOf = (rel: string) => readFileSync(new URL(`${WEB}/${rel}`, import.meta.url), "utf8");

  test("DataSourceRequiredNotice mounts the existing external-reference PUT form and no direct /rerun POST", () => {
    const src = srcOf("components/stages/market/DataSourceRequiredNotice.tsx");
    expect(src).toContain("/api/market-overview/industry/");
    expect(src).toContain("/external-reference");
    expect(src).toContain("api.put(");
    expect(src).toContain("source_label");
    expect(src).toContain("source_url");
    expect(src).toContain("market_geography");
    expect(src).toContain("base_year");
    expect(src).toContain("base_size_b");
    expect(src).toContain("target_year");
    expect(src).toContain("external_cagr_pct");
    expect(src).toContain("external_size_b");
    expect(src).not.toContain("REQUIRED_MATERIAL_FIELDS");
    expect(src).not.toContain("checklistTitle");
    expect(src).not.toContain("checklistScope");
    expect(src).toContain("searchDiagnostics");
    expect(src).toContain("SearchDiagnosticsPanel");
    expect(src).toContain("SearchAssistSection");
    expect(src).toContain('role="status"');
    expect(src).toContain('aria-live="polite"');
    expect(src).toContain('type="button"');
    expect(src).toContain("onRerun");
    expect(src).toContain("reference_incoherent");
    expect(src).not.toMatch(/api\.post\([\s\S]{0,200}?\/rerun/);
  });

  test("search assist posts to the search-assist route, prefills empty fields only, and never auto-saves or auto-reruns", () => {
    const hook = srcOf("components/stages/market/useSearchAssist.ts");
    expect(hook).toContain("/search-assist");
    expect(hook).toContain("api.post<");
    expect(hook).toContain('body.mode === "keywords"');
    expect(hook).toContain("reference_prefill");
    expect(hook).toContain("429");
    expect(hook).toContain('ta("rateLimited")');
    expect(hook).not.toContain("/rerun");
    expect(hook).not.toContain("api.put");
    const section = srcOf("components/stages/market/SearchAssistSection.tsx");
    expect(section).toContain("publicOnlyNotice");
    expect(section).toContain("extraQueries");
    expect(section).toContain("MAX_KEYWORDS = 3");
    expect(section).toContain("MAX_KEYWORD_LENGTH = 120");
    expect(section).toContain("quoteVerified");
    expect(section).toContain("quoteUnverified");
    expect(section).not.toContain("api.post");
    expect(section).not.toContain("api.put");
    const notice = srcOf("components/stages/market/DataSourceRequiredNotice.tsx");
    expect(notice).toContain("prefillApplied");
    expect(notice).toContain("// never overwrite a user-entered value");
  });

  test("MarketReport passes search_diagnostics and extra_queries to the shared rerun modal path", () => {
    const src = srcOf("components/stages/market/MarketReport.tsx");
    expect(src).toContain("<DataSourceRequiredNotice");
    expect(src).toContain('mode="empty"');
    expect(src).toContain('mode="retained"');
    expect(src).toContain("data_state");
    expect(src).toContain("sourceEligibilityBlockingCode");
    expect(src).not.toContain("isDataSourceRequiredMessage");
    expect(src).toContain("has_grounded_versions");
    expect(src).toContain("latest_grounded_version_no");
    expect(src).toContain("search_diagnostics");
    expect(src).toContain("extraQueries");
    expect(src).toContain("analysisRefreshKey");
    expect(src).toContain("!dataSourceEmpty && matrix &&");
    expect(src).toContain("onRequestRerun(analysisId");
    expect(src).not.toMatch(/api\.post\([\s\S]{0,200}?\/rerun/);
  });

  test("MarketReport fallback treats failed rows with a source-eligibility blocking code as data-required (empty notice, nullable diagnostics)", () => {
    const src = srcOf("components/stages/market/MarketReport.tsx");
    expect(src).toContain("sourceEligibilityBlockingCode(currentAnalysis.status, currentAnalysis.error_message)");
    expect(src).toContain('mode="empty"');
    expect(src).toContain("searchDiagnostics={currentAnalysis.search_diagnostics ?? null}");
    const panel = srcOf("components/stages/market/DataSourceRequiredNotice.tsx");
    expect(panel).toContain("searchDiagnostics = null");
    expect(panel).toContain("diagnostics={searchDiagnostics ?? null}");
  });

  test("MarketAnalysisStage passes the overview revision token, search diagnostics and the shared rerun modal callback", () => {
    const src = srcOf("components/stages/market/MarketAnalysisStage.tsx");
    expect(src).toContain("analysisRefreshKey={analysisRefreshKey}");
    expect(src).toContain("void openLinkModal(detail.industry.name_ko, rid");
    expect(src).toContain("extraQueries: opts?.extraQueries");
    const linking = srcOf("components/stages/market/useMarketLinking.ts");
    expect(linking).toContain("extra_queries: linkModal.extraQueries");
  });

  test("types.ts carries data_source_required status, search_diagnostics and assist response contracts", () => {
    const src = srcOf("components/stages/market/types.ts");
    expect(src).toContain('"data_source_required"');
    expect(src).toContain("interface AnalysisDataState");
    expect(src).toContain("has_grounded_versions: boolean;");
    expect(src).toContain("latest_grounded_version_no: number | null;");
    expect(src).toContain("required_materials: readonly string[];");
    expect(src).toContain("data_state?: AnalysisDataState");
    expect(src).toContain("search_diagnostics?: SearchDiagnosticsView | null;");
    expect(src).toContain("interface SearchAssistResponse");
    expect(src).not.toContain("invalidated_at");
  });

  test("list status filter/counts include a data_source_required bucket", () => {
    const list = srcOf("components/stages/market/useMarketList.ts");
    expect(list).toContain("data_source_required");
    expect(list).toContain("isDataSourceRequiredMessage");
    const data = srcOf("components/stages/market/useMarketData.ts");
    expect(data).toContain('"data_source_required"');
    const section = srcOf("components/stages/market/IndustryListSection.tsx");
    expect(section).toContain('["data_source_required", t("dataSourceRequired")]');
  });

  test("IndustryTable imports the shared predicate and keeps the legacy alert before the data-needed notice", () => {
    const src = srcOf("components/stages/market/IndustryTable.tsx");
    expect(src).toContain("isDataSourceRequiredMessage");
    expect(src).toContain("dataSourceRequiredChip");
    expect(src).toContain("dataSourceRequiredRetainedChip");
    expect(src.indexOf("legacy-reference-error-")).toBeGreaterThan(-1);
    expect(src.indexOf("dataSourceRequiredOpenReport")).toBeGreaterThan(src.indexOf("legacyReferenceRetireAndRerun"));
    const report = srcOf("components/stages/market/MarketReport.tsx");
    expect(report).not.toContain("api.post(");
  });
});
