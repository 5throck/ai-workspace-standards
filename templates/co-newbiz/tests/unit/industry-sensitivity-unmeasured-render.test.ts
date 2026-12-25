/**
 * 성장률 파생 민감도 패널의 "미측정" 렌더 (design
 * 2026-12-13-forward-demand-growth-weighted-mean §10 — 후속 통일).
 *
 * 라우트가 가중할 2026 셀이 없을 때 `sensitivity: null`을 보내므로, 화면은 그 자리에
 * `0%` 막대를 그리지 않고 문구를 보여야 한다. `Math.abs(null)`은 0이라 예전 집계는
 * 미측정을 0% 막대로 그렸다 — 이 테스트가 그 회귀를 막는다.
 *
 * 렌더 시임: `SensitivityViews.tsx`의 순수 함수·순수 뷰(StepSensitivityChart가 쓰는
 * 바로 그 두 개). ECharts를 마운트하지 않고 문구와 막대 데이터만 고정한다
 * (`GrowthBannerViews` 패턴과 동일).
 */
import { describe, expect, test } from "bun:test";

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
const { sensitivityBars, UnmeasuredSensitivityNote } = (await import(
  `${WEB}/components/stages/market/SensitivityViews.tsx`
)) as {
  sensitivityBars: (s: Array<{ driver_label: string; sensitivity: number | null }>) => {
    labels: string[];
    values: number[];
    unmeasuredLabels: string[];
  };
  UnmeasuredSensitivityNote: unknown;
};

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

/** 서버 응답 행의 최소 형태 — 이 패널이 읽는 두 필드만. */
const row = (driver_label: string, sensitivity: number | null) => ({ driver_label, sensitivity });

describe("sensitivityBars — 미측정은 막대가 아니다", () => {
  test("null 민감도는 0 막대를 만들지 않고 미측정 라벨로 간다", () => {
    const bars = sensitivityBars([row("수요산업: A", null)]);
    expect(bars.values).toEqual([]);
    expect(bars.labels).toEqual([]);
    expect(bars.unmeasuredLabels).toEqual(["수요산업: A"]);
  });

  test("측정된 드라이버와 미측정 드라이버가 함께 있으면 측정된 것만 막대가 된다", () => {
    const bars = sensitivityBars([row("측정됨", 0.39), row("미측정", null)]);
    expect(bars.labels).toEqual(["측정됨"]);
    expect(bars.values).toEqual([0.39]);
    expect(bars.unmeasuredLabels).toEqual(["미측정"]);
    // 0 은 실제 측정된 0%다 — null 과 섞이지 않는다(같은 라벨의 두 행도 마찬가지).
    const zero = sensitivityBars([row("실제 0", 0), row("미측정", null)]);
    expect(zero.values).toEqual([0]);
    expect(zero.labels).toEqual(["실제 0"]);
  });

  test("한 드라이버에 측정 행이 하나라도 있으면 그 드라이버는 미측정이 아니다", () => {
    const bars = sensitivityBars([row("혼합", null), row("혼합", 0.5)]);
    expect(bars.labels).toEqual(["혼합"]);
    expect(bars.values).toEqual([0.5]);
    expect(bars.unmeasuredLabels).toEqual([]);
  });

  test("비유한 값도 미측정으로 취급한다", () => {
    const bars = sensitivityBars([row("NaN", Number.NaN), row("Inf", Number.POSITIVE_INFINITY)]);
    expect(bars.values).toEqual([]);
    expect(bars.unmeasuredLabels).toEqual(["NaN", "Inf"]);
  });
});

describe("UnmeasuredSensitivityNote — 문구 렌더", () => {
  test("ko 는 '미측정'을, en 은 'Not measured'를 드라이버 이름과 함께 보여준다", () => {
    const html = render(createElement(UnmeasuredSensitivityNote, { labels: ["수요산업: A", "수요 규모 (광산)"] }));
    expect(html).toContain("미측정");
    expect(html).toContain("수요산업: A");
    expect(html).toContain("수요 규모 (광산)");
    expect(html).toContain("0%가 아닙니다");
    const enHtml = render(createElement(UnmeasuredSensitivityNote, { labels: ["Demand: A"] }), "en");
    expect(enHtml).toContain("Not measured");
    expect(enHtml).toContain("Demand: A");
  });

  test("미측정이 없으면 아무것도 렌더하지 않는다", () => {
    expect(render(createElement(UnmeasuredSensitivityNote, { labels: [] }))).toBe("");
  });
});
