// 국내/해외 분해의 표시 계층 (design 2026-12-14-s1-geographic-splits) — 두 언어로
// 실제 렌더해 고정한다. 이 파일이 보는 것:
//
//  1. 그룹이 **진짜 제목 요소**로 그려진다(h4 국내/해외/미분류, h5 권역) — 스크린
//     리더가 지리를 따라 이동할 수 있어야 한다. 각 그룹은 aria-label을 가진
//     landmark이고, 표의 aria-label은 그룹마다 다르다(같은 이름의 표가 여럿이면
//     어느 표인지 알 수 없다).
//  2. 개수가 제목에 실리고, 순서는 국내 → 해외(권역) → 미분류(마지막)이며, 항목이
//     없는 권역은 그리지 않는다.
//  3. 지리 표식이 없는 레거시 버전은 그룹을 만들지 않는다 — 한 줄 안내 + 오늘과
//     같은 평면 표 1개. 없는 분해를 있는 척하지 않는다.
//  4. 키보드 스크롤 래퍼(.table-scroll, role=region, tabIndex=0)가 그룹마다 유지된다.
import { describe, expect, test } from "bun:test";
import { stripTags } from "../../app/web-next/lib/text-sanitize.ts";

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
const { SizingPipelineTab, SizingRegulationTab } = (await import(
  `${WEB}/components/stages/market/SizingAnalysisTabs.tsx`
)) as { SizingPipelineTab: unknown; SizingRegulationTab: unknown };

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

// 탭 컴포넌트는 ctx의 tab·matrix(와 레거시 지리 폴백 analysisMarketGeography)를 읽는다.
const ctxOf = (tab: string, matrix: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  ({ tab, matrix, ...extra }) as never;

const pipeline = (entries: Array<Record<string, unknown>>) => ({ demandPipeline: entries });
const regulation = (entries: Array<Record<string, unknown>>) => ({ regulatoryComparison: entries });

const domesticProject = (project: string) => ({
  tier: 1,
  project,
  status: "착공 확정",
  scope: "domestic",
});
const overseasProject = (project: string, region: string) => ({
  tier: 2,
  project,
  status: "승인 대기",
  scope: "overseas",
  region,
});
const legacyProject = (project: string) => ({ tier: 3, project, status: "검토 중" });

const headingTexts = (html: string, tag: "h4" | "h5") =>
  [...html.matchAll(new RegExp(`<${tag}[^>]*>(.*?)</${tag}>`, "g"))].map((m) => stripTags(m[1], "", 1).trim());

describe("4-B 수요 파이프라인 — 국내 → 해외(권역별) → 미분류", () => {
  const entries = [
    domesticProject("한국 조선소 프로젝트"),
    overseasProject("텍사스 프로젝트", "north_america"),
    overseasProject("독일 프로젝트", "europe"),
    { ...legacyProject("지리 미확인 프로젝트") },
  ];

  test("ko — h4 그룹 제목 + 개수, h5 권역 제목, 카탈로그 순서", () => {
    const html = render(createElement(SizingPipelineTab, { ctx: ctxOf("pipeline", pipeline(entries)) }));
    expect(headingTexts(html, "h4")).toEqual(["국내 (1)", "해외 (2)", "미분류 (1)"]);
    // 권역은 카탈로그 순서(north_america → europe)이고, 항목 없는 권역은 없다.
    expect(headingTexts(html, "h5")).toEqual(["북미 (1)", "유럽 (1)"]);
    expect(html).not.toContain("geography-region-china");
    expect(html).not.toContain("geography-region-latam_row");
  });

  test("en — the same groups and counts in English", () => {
    const html = render(createElement(SizingPipelineTab, { ctx: ctxOf("pipeline", pipeline(entries)) }), "en");
    expect(headingTexts(html, "h4")).toEqual(["Domestic (1)", "Overseas (2)", "Unclassified (1)"]);
    expect(headingTexts(html, "h5")).toEqual(["North America (1)", "Europe (1)"]);
  });

  test("a11y — 그룹 landmark aria-label, 그룹별로 다른 표 aria-label", () => {
    const html = render(createElement(SizingPipelineTab, { ctx: ctxOf("pipeline", pipeline(entries)) }));
    expect(html).toContain('aria-label="국내 그룹 (1)"');
    expect(html).toContain('aria-label="해외 그룹 (2)"');
    expect(html).toContain('aria-label="미분류 그룹 (1)"');
    expect(html).toContain('aria-label="국내 표"');
    expect(html).toContain('aria-label="북미 표"');
    expect(html).toContain('aria-label="유럽 표"');
    expect(html).toContain('aria-label="미분류 표"');
    // 표가 그룹마다 하나씩 — 4개 항목이 4개 표(국내·북미·유럽·미분류)로 나뉜다.
    expect(html.match(/<table/g)?.length).toBe(4);
    // 섹션 제목(h3) 아래 h4, 그 아래 h5 — 문서 개요가 실제로 계층이다.
    expect(html.indexOf("<h3")).toBeLessThan(html.indexOf("<h4"));
    expect(html.indexOf("<h4")).toBeLessThan(html.indexOf("<h5"));
  });

  test("그룹 순서와 마지막 그룹이 미분류다", () => {
    const html = render(createElement(SizingPipelineTab, { ctx: ctxOf("pipeline", pipeline(entries)) }));
    const domestic = html.indexOf('data-testid="geography-domestic"');
    const overseas = html.indexOf('data-testid="geography-overseas"');
    const unclassified = html.indexOf('data-testid="geography-unclassified"');
    expect(domestic).toBeGreaterThan(-1);
    expect(domestic).toBeLessThan(overseas);
    expect(overseas).toBeLessThan(unclassified);
  });

  test("미분류가 비면 그 그룹을 그리지 않는다", () => {
    const html = render(
      createElement(SizingPipelineTab, {
        ctx: ctxOf("pipeline", pipeline([domesticProject("한국 A"), overseasProject("독일 B", "europe")])),
      }),
    );
    expect(html).toContain('data-testid="geography-domestic"');
    expect(html).not.toContain('data-testid="geography-unclassified"');
    expect(headingTexts(html, "h4")).toEqual(["국내 (1)", "해외 (1)"]);
  });

  test("레거시 버전 — 한 줄 안내 + 평면 표 1개, 그룹 없음", () => {
    const html = render(
      createElement(SizingPipelineTab, {
        ctx: ctxOf("pipeline", pipeline([legacyProject("옛 A"), legacyProject("옛 B")])),
      }),
    );
    expect(html).toContain("이 버전에는 국내·해외 구분 정보가 없습니다");
    expect(html).not.toContain('data-testid="geography-groups"');
    expect(html.match(/<table/g)?.length).toBe(1);
    expect(html.match(/<h4/g)).toBeNull();
    // 평면 표에는 두 항목이 그대로 있다.
    expect(html).toContain("옛 A");
    expect(html).toContain("옛 B");
  });

  test("키보드 스크롤 래퍼가 표마다 남는다", () => {
    const html = render(createElement(SizingPipelineTab, { ctx: ctxOf("pipeline", pipeline(entries)) }));
    const wrappers = html.match(/class="table-scroll" role="region"/g)?.length ?? 0;
    expect(wrappers).toBe(4);
    expect(html).toContain('tabindex="0"');
  });

  test("데이터가 없으면 기존 빈 상태 문구만 그린다", () => {
    const html = render(createElement(SizingPipelineTab, { ctx: ctxOf("pipeline", { demandPipeline: [] }) }));
    expect(html).toContain("수요 파이프라인 데이터가 없습니다");
    expect(html).not.toContain('data-testid="geography-groups"');
  });
});

describe("전역(global) 분석 — 레거시 행도 지역별로 묶고 한국 전용 행은 숨긴다", () => {
  const legacyGlobalPipeline = [
    domesticProject("한국 조선소 프로젝트"),
    legacyProject("Ontario rail signalling programme"),
    legacyProject("Sydney metro upgrade"),
    legacyProject("Toulouse line B extension"),
    legacyProject("Chennai signalling contract"),
    legacyProject("Project Nucleus"),
  ];

  test("4-B — matrix.marketGeography=global: 한국 행 제외 + 레거시 키워드로 권역 그룹", () => {
    const html = render(
      createElement(SizingPipelineTab, {
        ctx: ctxOf("pipeline", { ...pipeline(legacyGlobalPipeline), marketGeography: "global" }),
      }),
    );
    expect(headingTexts(html, "h4")).toEqual(["해외 (4)", "미분류 (1)"]);
    expect(headingTexts(html, "h5")).toEqual(["아시아(중국 제외) (2)", "북미 (1)", "유럽 (1)"]);
    expect(html).toContain('data-testid="geography-groups"');
    expect(html).not.toContain('data-testid="geography-domestic"');
    expect(html).not.toContain("한국 조선소 프로젝트");
    expect(html).toContain("Ontario rail signalling programme");
    expect(html).toContain("Toulouse line B extension");
  });

  test("4-B — scope: global인데 region이 없는 v3 행도 텍스트로 추론해 그룹", () => {
    const html = render(
      createElement(SizingPipelineTab, {
        ctx: ctxOf("pipeline", {
          ...pipeline([{ tier: 1, project: "텍사스 교통 신호 프로젝트", status: "착공 확정", scope: "global" }]),
          marketGeography: "global",
        }),
      }),
    );
    expect(headingTexts(html, "h4")).toEqual(["해외 (1)"]);
    expect(headingTexts(html, "h5")).toEqual(["북미 (1)"]);
    expect(html).not.toContain("이 버전에는 국내·해외 구분 정보가 없습니다");
  });

  test("5-B — 레거시 버전은 analysisMarketGeography(global) 폴백으로 묶고 한국을 제외", () => {
    const html = render(
      createElement(SizingRegulationTab, {
        ctx: ctxOf(
          "regulation",
          regulation([
            { jurisdiction: "한국", item: "인허가", status: "완료", confirmedDirectly: true },
            { jurisdiction: "미국", item: "인증", status: "진행", confirmedDirectly: false },
            { jurisdiction: "EU", item: "인증", status: "진행", confirmedDirectly: false },
            { jurisdiction: "일본", item: "수입 허가", status: "미확인", confirmedDirectly: false },
            { jurisdiction: "중국", item: "인증", status: "진행", confirmedDirectly: false },
          ]),
          { analysisMarketGeography: "global" },
        ),
      }),
    );
    expect(headingTexts(html, "h4")).toEqual(["해외 (4)"]);
    expect(headingTexts(html, "h5")).toEqual(["중국 (1)", "아시아(중국 제외) (1)", "북미 (1)", "유럽 (1)"]);
    expect(html).not.toContain('data-testid="geography-domestic"');
    expect(html).not.toContain('<td class="font-semibold">한국</td>');
    expect(html).toContain('<td class="font-semibold" data-i18n-exempt="user-data">미국</td>');
  });

  test("5-B — 한국+다른 관할권 행은 남기고, 한국 전용만 모두 지워지면 빈 상태 문구", () => {
    const mixed = render(
      createElement(SizingRegulationTab, {
        ctx: ctxOf("regulation", {
          ...regulation([
            { jurisdiction: "한국·미국", item: "인증", status: "진행", confirmedDirectly: false },
            { jurisdiction: "한국", item: "인허가", status: "완료", confirmedDirectly: true },
          ]),
          marketGeography: "global",
        }),
      }),
    );
    expect(headingTexts(mixed, "h4")).toEqual(["해외 (1)"]);
    expect(headingTexts(mixed, "h5")).toEqual(["북미 (1)"]);
    expect(mixed).toContain("한국·미국");

    const onlyKorea = render(
      createElement(SizingRegulationTab, {
        ctx: ctxOf("regulation", {
          ...regulation([{ jurisdiction: "한국", item: "인허가", status: "완료", confirmedDirectly: true }]),
          marketGeography: "global",
        }),
      }),
    );
    expect(onlyKorea).toContain("규제 비교 데이터가 없습니다");
    expect(onlyKorea).not.toContain('data-testid="geography-groups"');
  });

  test("전역인데 전부 미분류면 레거시 평면 표가 아니라 미분류 그룹만 그린다", () => {
    const html = render(
      createElement(SizingPipelineTab, {
        ctx: ctxOf("pipeline", { ...pipeline([legacyProject("Project Nucleus")]), marketGeography: "global" }),
      }),
    );
    expect(headingTexts(html, "h4")).toEqual(["미분류 (1)"]);
    expect(html).toContain('data-testid="geography-groups"');
    expect(html).toContain('data-testid="geography-unclassified"');
    expect(html).not.toContain("이 버전에는 국내·해외 구분 정보가 없습니다");
  });

  test("국내 분석은 기존 동작 그대로 — 추론 없이 레거시 평면 표", () => {
    const html = render(
      createElement(SizingPipelineTab, {
        ctx: ctxOf("pipeline", {
          ...pipeline([legacyProject("Ontario rail signalling programme"), legacyProject("Sydney metro upgrade")]),
          marketGeography: "domestic",
        }),
      }),
    );
    expect(html).toContain("이 버전에는 국내·해외 구분 정보가 없습니다");
    expect(html).not.toContain('data-testid="geography-groups"');
    expect(html.match(/<table/g)?.length).toBe(1);
  });
});

describe("5-B 규제 환경 — 같은 그룹핑, 다른 열", () => {
  const entries = [
    { jurisdiction: "대한민국", item: "인허가", status: "완료", confirmedDirectly: true, scope: "domestic" },
    {
      jurisdiction: "미국",
      item: "인증",
      status: "진행",
      confirmedDirectly: false,
      scope: "overseas",
      region: "north_america",
    },
    { jurisdiction: "일본", item: "수입 허가", status: "미확인", confirmedDirectly: false, scope: "overseas" },
  ];

  test("ko — 국내/해외/미분류와 개수", () => {
    const html = render(createElement(SizingRegulationTab, { ctx: ctxOf("regulation", regulation(entries)) }));
    expect(headingTexts(html, "h4")).toEqual(["국내 (1)", "해외 (1)", "미분류 (1)"]);
    expect(headingTexts(html, "h5")).toEqual(["북미 (1)"]);
    // 관할권 텍스트가 한국어여도 scope가 없으면 국내로 올리지 않는다.
    expect(html).toContain("일본");
    expect(html.indexOf("일본")).toBeGreaterThan(html.indexOf('data-testid="geography-unclassified"'));
  });

  test("en — 그룹·권역 라벨이 영어 카탈로그에서 온다", () => {
    const html = render(createElement(SizingRegulationTab, { ctx: ctxOf("regulation", regulation(entries)) }), "en");
    expect(headingTexts(html, "h4")).toEqual(["Domestic (1)", "Overseas (1)", "Unclassified (1)"]);
    expect(headingTexts(html, "h5")).toEqual(["North America (1)"]);
  });

  test("레거시 — 관할권만 있는 옛 버전은 평면 표와 안내 한 줄", () => {
    const html = render(
      createElement(SizingRegulationTab, {
        ctx: ctxOf(
          "regulation",
          regulation([
            { jurisdiction: "대한민국", item: "인허가", status: "완료", confirmedDirectly: true },
            { jurisdiction: "미국", item: "인증", status: "진행", confirmedDirectly: false },
          ]),
        ),
      }),
    );
    expect(html).toContain("이 버전에는 국내·해외 구분 정보가 없습니다");
    expect(html).not.toContain('data-testid="geography-groups"');
    expect(html.match(/<table/g)?.length).toBe(1);
  });
});

// design 2026-12-15-s1-geography-table-column-alignment — 권역마다 표가 나뉘어도 같은 열이 같은
// x 위치에 오도록 모든 그룹 표가 같은 고정 레이아웃 + 같은 <colgroup>을 쓴다.
describe("권역 표 열 정렬 — 섹션 안의 모든 표가 같은 colgroup", () => {
  const colgroupOf = (html: string) => [...html.matchAll(/<colgroup>.*?<\/colgroup>/g)].map((m) => m[0]);
  const widthsOf = (cg: string) => [...cg.matchAll(/width:([\d.]+)%/g)].map((m) => Number(m[1]));

  const pipelineEntries = [
    domesticProject("한국 조선소 프로젝트"),
    overseasProject("텍사스 프로젝트", "north_america"),
    overseasProject("독일 프로젝트", "europe"),
    overseasProject("싱가포르 프로젝트", "apac_ex_china"),
    legacyProject("지리 미확인 프로젝트"),
  ];
  const regulationEntries = [
    { jurisdiction: "한국", item: "인허가", status: "완료", confirmedDirectly: true, scope: "domestic" },
    {
      jurisdiction: "미국",
      item: "인증",
      status: "진행",
      confirmedDirectly: false,
      scope: "overseas",
      region: "north_america",
    },
    { jurisdiction: "EU", item: "인증", status: "진행", confirmedDirectly: false, scope: "overseas", region: "europe" },
    {
      jurisdiction: "싱가포르",
      item: "인허가",
      status: "진행",
      confirmedDirectly: true,
      scope: "overseas",
      region: "apac_ex_china",
    },
  ];

  for (const locale of ["ko", "en"] as const) {
    test(`4-B (${locale}) — 모든 그룹 표가 같은 fixed-pct 표 + 같은 colgroup(합 100, 열 5개)`, () => {
      const html = render(
        createElement(SizingPipelineTab, { ctx: ctxOf("pipeline", pipeline(pipelineEntries)) }),
        locale,
      );
      const tables = html.match(/<table[^>]*>/g) ?? [];
      expect(tables.length).toBe(5); // 국내 1 + 해외 3권역 + 미분류 1
      for (const tag of tables) expect(tag).toContain("table-fixed-pct");
      const cgs = colgroupOf(html);
      expect(cgs.length).toBe(5);
      expect(new Set(cgs).size).toBe(1);
      const w = widthsOf(cgs[0]);
      expect(w.length).toBe(5);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 5);
    });

    test(`5-B (${locale}) — 모든 그룹 표가 같은 fixed-pct 표 + 같은 colgroup(합 100, 열 5개)`, () => {
      const html = render(
        createElement(SizingRegulationTab, { ctx: ctxOf("regulation", regulation(regulationEntries)) }),
        locale,
      );
      const tables = html.match(/<table[^>]*>/g) ?? [];
      expect(tables.length).toBe(4);
      for (const tag of tables) expect(tag).toContain("table-fixed-pct");
      const cgs = colgroupOf(html);
      expect(cgs.length).toBe(4);
      expect(new Set(cgs).size).toBe(1);
      const w = widthsOf(cgs[0]);
      expect(w.length).toBe(5);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 5);
    });
  }

  test("표 의미 보존 — 열 머리글은 scope=col, 키보드 스크롤 래퍼·캡션 유지, 긴 문장은 줄바꿈(말줄임 없음)", () => {
    const long = "아주 긴 상태 문장 ".repeat(20);
    const html = render(
      createElement(SizingPipelineTab, {
        ctx: ctxOf("pipeline", pipeline([{ ...domesticProject("한국 프로젝트"), status: long }])),
      }),
    );
    const heads = html.match(/<th(?=[\s>])[^>]*>/g) ?? [];
    expect(heads.length).toBe(5);
    for (const th of heads) expect(th).toContain('scope="col"');
    expect(html).toContain('class="table-scroll"');
    expect(html).toContain("<caption");
    expect(html).not.toContain("cell-truncate");
    expect(html).not.toContain("cell-clamp");
    expect(html).toContain(long.trim());
  });
});
