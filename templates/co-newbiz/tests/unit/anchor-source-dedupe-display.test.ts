// 읽기 시점 앵커 소스 중복 표시 제거 (design 2026-12-15) — 저장된 v12형
// 페이로드에서 같은 URL 문서를 가리키는 synthetic external_reference 행과
// "외부 참조 일치" 배지를 숨긴다. 헬퍼는 순수 함수이며 저장 페이로드를 바꾸지
// 않는다. 실제 distinct-reference synthetic 행은 그대로 보인다.
import { describe, expect, test } from "bun:test";
import {
  isSyntheticExternalReferenceSource,
  visibleAnchorSources,
  visibleExternalReferenceMatch,
} from "../../app/web-next/lib/anchor-source-evidence.ts";
import { hostMatchesDomain } from "../../app/web-next/lib/s1-source-domains.ts";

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
const { SizingSizeTab } = (await import(`${WEB}/components/stages/market/SizingMarketTabs.tsx`)) as {
  SizingSizeTab: unknown;
};

type Source = {
  label: string;
  estimate: number;
  status: "consensus" | "excluded";
  methodology?: string;
  sourceUrl?: string;
  note?: string;
};

const PRIMARY_URL = "https://www.precedenceresearch.com/hydrogen-market";

const v12Sources = (): Source[] => [
  {
    label: "LLM 선험 소스",
    estimate: 300,
    status: "excluded",
    methodology: "모델 기억",
    note: "recollection",
  },
  {
    label: "Hydrogen Market Companies, Size & Trends 2026-2035 (검증 전 제안) — $304.73B",
    estimate: 304.73,
    status: "consensus",
    methodology: "웹 검색 발췌 추출 (기준 2026년)",
    sourceUrl: PRIMARY_URL,
    note: "웹 검색 발췌",
  },
  {
    label: "Hydrogen Market Companies, Size & Trends 2026-2035 (검증 전 제안) — $594.97B",
    estimate: 594.97,
    status: "excluded",
    methodology: "웹 검색 발췌 추출 (기준 2035년)",
    sourceUrl: "https://www.precedenceresearch.com/hydrogen-market?utm_source=dup",
    note: "동일 소스 중복 — 통합",
  },
  {
    label: "Hydrogen Market Companies, Size & Trends 2026-2035 (검증 전 제안)",
    estimate: 594.97,
    status: "consensus",
    methodology: "external_reference — 기록 참조 2035년 규모 (격차 +19.80%)",
    sourceUrl: PRIMARY_URL,
    note: "기록된 외부 참조와 규모 일치 — external_reference 기원",
  },
];

describe("visibleAnchorSources — 읽기 시점 synthetic 중복 제거", () => {
  test("같은 URL 문서를 가리키는 synthetic external_reference 행을 숨긴다 (v12 페이로드)", () => {
    const sources = v12Sources();
    const frozen = sources.map((s) => Object.freeze({ ...s }));
    Object.freeze(frozen);
    const visible = visibleAnchorSources(frozen);
    expect(visible).toHaveLength(3);
    expect(visible.some((s) => isSyntheticExternalReferenceSource(s))).toBe(false);
    // 원본(저장 페이로드)은 변경하지 않는다.
    expect((frozen as Source[]).some((s) => isSyntheticExternalReferenceSource(s))).toBe(true);
    expect(frozen).toHaveLength(4);
    // 기본 웹 소스와 기존 dedup_loser 줄은 그대로 남는다.
    expect(
      visible.filter((s) => s.sourceUrl && hostMatchesDomain(new URL(s.sourceUrl).hostname, "precedenceresearch.com")),
    ).toHaveLength(2);
    expect(visible[0].label).toBe("LLM 선험 소스");
    expect(visible[1].estimate).toBe(304.73);
  });

  test("서로 다른 참조 URL의 synthetic 행은 그대로 보인다", () => {
    const sources: Source[] = [
      {
        label: "웹 primary",
        estimate: 12,
        status: "consensus",
        methodology: "웹 검색 발췌 추출",
        sourceUrl: PRIMARY_URL,
      },
      {
        label: "기록 전망 보고서",
        estimate: 14,
        status: "consensus",
        methodology: "external_reference — 기록 참조 2030년 규모 (격차 +13.8%)",
        sourceUrl: "https://example.com/recorded",
      },
    ];
    const visible = visibleAnchorSources(sources);
    expect(visible).toHaveLength(2);
    expect(visible[1].label).toBe("기록 전망 보고서");
  });

  test("일반 행은 모두 그대로 남는다 (URL 중복·URL 누락·excluded 포함)", () => {
    const sources: Source[] = [
      { label: "A", estimate: 1, status: "consensus", sourceUrl: "https://example.com/a/" },
      { label: "B", estimate: 2, status: "excluded", sourceUrl: "http://www.example.com/a" },
      { label: "C", estimate: 3, status: "consensus" },
      { label: "D", estimate: 4, status: "consensus", sourceUrl: "" },
    ];
    expect(visibleAnchorSources(sources)).toEqual(sources);
  });

  test("URL 없는 synthetic 행은 보수적으로 유지한다", () => {
    const sources: Source[] = [
      { label: "웹 primary", estimate: 12, status: "consensus", sourceUrl: PRIMARY_URL },
      {
        label: "웹 primary",
        estimate: 14,
        status: "consensus",
        methodology: "external_reference — 기록 참조 2030년 규모",
      },
    ];
    const visible = visibleAnchorSources(sources);
    expect(visible).toHaveLength(2);
  });

  test("같은 URL의 synthetic 행이 둘이면 첫 행만 남긴다", () => {
    const sources: Source[] = [
      {
        label: "ref 1",
        estimate: 14,
        status: "consensus",
        methodology: "external_reference — 기록 참조 2030년 규모",
        sourceUrl: PRIMARY_URL,
      },
      {
        label: "ref 2",
        estimate: 15,
        status: "consensus",
        methodology: "external_reference — 기록 참조 2030년 규모",
        sourceUrl: PRIMARY_URL,
      },
    ];
    const visible = visibleAnchorSources(sources);
    expect(visible).toHaveLength(1);
    expect(visible[0].label).toBe("ref 1");
  });
});

describe("visibleExternalReferenceMatch — 같은 문서 match 배지 숨김", () => {
  const match = {
    referenceId: "ref-1",
    sizeB: 594.97,
    deviationPct: 19.8,
    sourceUrl: PRIMARY_URL,
  };

  test("match.sourceUrl이 비-synthetic 앵커 소스 URL과 같은 문서면 배지를 숨긴다", () => {
    expect(visibleExternalReferenceMatch(match, v12Sources())).toBeUndefined();
    // URL 정체성 정규화(www/query/slash 변형)도 같은 문서로 판정한다.
    expect(
      visibleExternalReferenceMatch(
        { ...match, sourceUrl: "http://precedenceresearch.com/hydrogen-market/?utm_source=x" },
        v12Sources(),
      ),
    ).toBeUndefined();
  });

  test("서로 다른 참조 URL의 match 배지는 그대로 보인다", () => {
    const sources: Source[] = [
      {
        label: "웹 primary",
        estimate: 12,
        status: "consensus",
        sourceUrl: PRIMARY_URL,
      },
    ];
    const distinct = { ...match, sourceUrl: "https://example.com/recorded" };
    expect(visibleExternalReferenceMatch(distinct, sources)).toEqual(distinct);
  });

  test("match.sourceUrl이 없거나 비어 있으면 배지를 유지한다 (얼굴 없는 숨김 금지)", () => {
    const sources: Source[] = [{ label: "웹 primary", estimate: 12, status: "consensus", sourceUrl: PRIMARY_URL }];
    expect(visibleExternalReferenceMatch({ ...match, sourceUrl: null }, sources)).toEqual({
      ...match,
      sourceUrl: null,
    });
    expect(visibleExternalReferenceMatch({ ...match, sourceUrl: undefined }, sources)).toEqual({
      ...match,
      sourceUrl: undefined,
    });
    expect(visibleExternalReferenceMatch(undefined, sources)).toBeUndefined();
    expect(visibleExternalReferenceMatch(null, sources)).toBeUndefined();
  });

  test("synthetic 행만 같은 URL이면(비-synthetic 없음) 배지는 숨기지 않는다", () => {
    const sources: Source[] = [
      {
        label: "ref",
        estimate: 594.97,
        status: "consensus",
        methodology: "external_reference — 기록 참조 2035년 규모",
        sourceUrl: PRIMARY_URL,
      },
    ];
    expect(visibleExternalReferenceMatch(match, sources)).toEqual(match);
  });
});

describe("SizingSizeTab — 저장된 v12형 페이로드 렌더", () => {
  test("같은 URL synthetic 소스 행과 '외부 참조 일치' 배지가 보이지 않는다", () => {
    const matrix = {
      anchor: {
        sources: v12Sources(),
        total: 304.73,
        distinctVerified: 1,
        externalReferenceMatch: {
          referenceId: "ref-1",
          sizeB: 594.97,
          deviationPct: 19.8,
          sourceUrl: PRIMARY_URL,
        },
      },
    };
    const html = renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "ko", messages: ko, now: new Date(), timeZone: "Asia/Seoul" },
        createElement(SizingSizeTab, { ctx: { tab: "size", matrix } }),
      ),
    );
    expect(html).toContain("$304.73B");
    expect(html).not.toContain("external_reference — 기록 참조 2035년 규모");
    expect(html).not.toContain("기록된 외부 참조와 규모 일치");
    expect(html).not.toContain("외부 참조 일치");
  });

  test("서로 다른 참조 URL의 synthetic 소스와 match 배지는 그대로 렌더된다", () => {
    const matrix = {
      anchor: {
        sources: [
          {
            label: "웹 primary",
            estimate: 12,
            status: "consensus",
            methodology: "웹 검색 발췌 추출 (기준 2026년)",
            sourceUrl: PRIMARY_URL,
            note: "웹 검색 발췌",
          },
          {
            label: "기록 전망 보고서",
            estimate: 14,
            status: "consensus",
            methodology: "external_reference — 기록 참조 2030년 규모 (격차 +13.8%)",
            sourceUrl: "https://example.com/recorded",
            note: "기록된 외부 참조와 규모 일치 — external_reference 기원",
          },
        ],
        total: 12,
        distinctVerified: 1,
        externalReferenceMatch: {
          referenceId: "ref-2",
          sizeB: 14,
          deviationPct: 13.8,
          sourceUrl: "https://example.com/recorded",
        },
      },
    };
    const html = renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "ko", messages: ko, now: new Date(), timeZone: "Asia/Seoul" },
        createElement(SizingSizeTab, { ctx: { tab: "size", matrix } }),
      ),
    );
    expect(html).toContain("기록 전망 보고서");
    expect(html).toContain("external_reference — 기록 참조 2030년 규모");
    expect(html).toContain("외부 참조 일치");
  });
});

test("SizingSizeTab shows only the adopted anchor and links the full source list to External data", () => {
  const sourceDecisions = [
    { key: "anchor", label: "Active publication", disposition: "adopted", estimate_usd_b: 19.9, estimate_year: 2026 },
    { key: "candidate", label: "Regional comparison", disposition: "comparison" },
    { key: "rejected", label: "Narrow report", disposition: "excluded" },
  ].map((source) => ({
    ...source,
    url: `https://example.com/${source.key}`,
    scope: "Reported scope",
    reason: "Scope decision",
  }));
  const matrix = {
    anchor: {
      sources: [{ label: "Active publication", estimate: 19.9, status: "consensus", note: "Adopted" }],
      total: 19.9,
      sourceDecisions,
    },
  };
  let selectedTab = "";
  const html = renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "ko", messages: ko, now: new Date(), timeZone: "Asia/Seoul" },
      createElement(SizingSizeTab, {
        ctx: { tab: "size", matrix, setTab: (next: string) => (selectedTab = next) },
      }),
    ),
  );
  expect(html).toContain("시장 규모 데이터 소스");
  expect(html).toContain("검토한 출처 3건 중 채택 1건, 비교 또는 모형 입력 1건, 제외 1건입니다");
  expect(html).toContain("채택한 기준 출처");
  expect(html).toContain("Active publication");
  expect(html).toContain("채택한 세계 시장 기준값");
  expect(html).toContain("검토한 출처 3건 중 채택한 기준 출처만 표시합니다");
  expect(html).toContain("외부 데이터 전체 보기");
  expect(html).not.toContain("Regional comparison");
  expect(html).not.toContain("Narrow report");
  expect(selectedTab).toBe("");
});

test("SizingExternalDataTab groups each source once and nests its geographic observations", async () => {
  const { SizingExternalDataTab } = (await import(`${WEB}/components/stages/market/SizingExternalDataTab.tsx`)) as {
    SizingExternalDataTab: unknown;
  };
  const observation = {
    id: "canada_overview",
    source_key: "canada",
    geography: "Canada",
    market_scope: "Canada overview",
    basis: "reported",
    base_year: 2026,
    base_usd_b: 1.5324,
    forecast_year: 2031,
    forecast_usd_b: 3.1521,
    reported_cagr: 0.155,
    cagr_period_start: 2026,
    cagr_period_end: 2031,
    conflict_group: "canada_totals",
  };
  const sourceDecisions = [
    {
      key: "anchor",
      label: "Active publication",
      url: "https://example.com/anchor",
      disposition: "adopted",
      estimate_usd_b: 19.9,
      estimate_year: 2026,
      scope: "Reported scope",
      reason: "Adopted reason",
    },
    {
      key: "canada",
      label: "Publisher Canada page",
      url: "https://example.com/canada",
      disposition: "comparison",
      scope: "Reported scope",
      reason: "Comparison reason",
    },
    {
      key: "rejected",
      label: "Narrow report",
      url: "https://example.com/rejected",
      disposition: "excluded",
      scope: "Narrow scope",
      reason: "Excluded reason",
    },
  ];
  const matrix = {
    anchor: { total: 19.9, sources: [], sourceDecisions },
    sourcedRegionalModel: {
      normalization_year: 2031,
      sources: [
        {
          key: "canada",
          label: "Publisher Canada page",
          url: "https://example.com/canada",
          disposition: "comparison",
          scope: "Reported scope",
          reason: "Comparison reason",
        },
      ],
      geographic_observations: [
        observation,
        { ...observation, id: "canada_vertical", market_scope: "Canada vertical table", base_usd_b: 2.1824 },
        {
          ...observation,
          id: "china_comparison",
          geography: "China",
          basis: "calculated",
          conflict_group: undefined,
          model_region_code: "china",
          note: "Paired source values.",
        },
        {
          ...observation,
          id: "japan_extra",
          geography: "Japan",
          conflict_group: undefined,
          note: "Supporting context only.",
        },
      ],
    },
    baseline2026: { china: { generation: 2 } },
    cagrBase: { china: { generation: 0.1 } },
  };
  const html = renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "ko", messages: ko, now: new Date(), timeZone: "Asia/Seoul" },
      createElement(SizingExternalDataTab, { ctx: { tab: "external", matrix } }),
    ),
  );
  expect(html).toContain("외부 데이터");
  expect(html).toContain("출처 3 / 3건 · 연결된 관측값 4건");
  expect(html.split("Active publication")).toHaveLength(2);
  expect(html.split("Publisher Canada page")).toHaveLength(2);
  expect(html.split("Narrow report")).toHaveLength(2);
  expect(html).toContain('href="https://example.com/canada"');
  expect(html.indexOf("Publisher Canada page")).toBeLessThan(html.indexOf("Canada overview"));
  expect(html).toContain("Canada overview");
  expect(html).toContain("Canada vertical table");
  expect(html).toContain("Japan");
  expect(html).toContain("$1.5324B");
  expect(html).toContain("$2.1824B");
  expect(html.match(/상충 수치 묶음 1/g)?.length).toBe(2);
  expect(html).toContain("공표 CAGR(2026~2031년) 15.50%");
  expect(html).toContain("종점에서 계산한 CAGR(2026~2031년)");
  expect(html).toContain("공표 자료에서 계산");
  expect(html).toContain("모델 CAGR(2026~2031년) 10.00%");
  expect(html.match(/연결된 관측값 없음/g)?.length).toBe(2);
  expect(html).toContain("관측값 4건");
  expect(html).toContain("상충 수치");
  expect(html).toContain("공표 추정치");
  expect(html).toContain("계산값");
});

test("SizingAllocationTab no longer renders the geographic evidence section", async () => {
  const { SizingAllocationTab } = (await import(`${WEB}/components/stages/market/SizingMarketTabs.tsx`)) as {
    SizingAllocationTab: unknown;
  };
  const matrix = {
    anchor: { total: 19.9, sources: [] },
    segments: [{ code: "generation", label: "Generation" }],
    regions: [{ code: "na", label: "North America", weight: 100, mix: { generation: 100 } }],
    baseline2026: { na: { generation: 19.9 } },
    cagrBase: { na: { generation: 0.1 } },
    sourcedRegionalModel: {
      normalization_year: 2031,
      regions: [],
      sources: [
        {
          key: "canada",
          label: "Publisher Canada page",
          url: "https://example.com/canada",
          disposition: "comparison",
          scope: "Reported scope",
          reason: "Comparison reason",
        },
      ],
      geographic_observations: [
        {
          id: "canada_overview",
          source_key: "canada",
          geography: "Canada",
          market_scope: "Canada overview",
          basis: "reported",
          base_year: 2026,
          base_usd_b: 1.5324,
        },
      ],
    },
  };
  const html = renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "ko", messages: ko, now: new Date(), timeZone: "Asia/Seoul" },
      createElement(SizingAllocationTab, { ctx: { tab: "allocation", matrix } }),
    ),
  );
  expect(html).toContain("권역·세그먼트 배분");
  expect(html).not.toContain("권역·국가별 공표 근거");
  expect(html).not.toContain("Canada overview");
});
