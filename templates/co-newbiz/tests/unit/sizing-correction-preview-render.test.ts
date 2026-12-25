// 보정 미리보기의 표시 계층 (design 2026-12-12-s1-consistency §5.5) — 순수
// 뷰(CorrectionPreviewView)를 ko·en 카탈로그로 렌더해 네 가지 표(전체 요약 ·
// 권역 배분 · 셀 · 정합 점검)와 두 표식(재정규화 칩, 위반 목록)이 실제로
// 그려지는지 고정한다. 서버 계산은 sizing-correction.test.ts가 맡는다.
import { describe, expect, test } from "bun:test";
import type { CorrectionPreview } from "../../app/web-next/lib/market-sizing.ts";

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
const { CorrectionPreviewView } = (await import(`${WEB}/components/stages/market/SizingCorrectionPreview.tsx`)) as {
  CorrectionPreviewView: unknown;
};

const SEGMENTS = [
  { code: "seg_a", label: "세그먼트A" },
  { code: "seg_b", label: "세그먼트B" },
];

const preview = (over: Partial<CorrectionPreview> = {}): CorrectionPreview => ({
  base_version_no: 1,
  new_version_no: 2,
  anchor: { from: 4, to: 4 },
  regions: [
    {
      code: "china",
      label: "중국",
      weightFrom: 50,
      weightTo: 60,
      renormalized: false,
      total2026From: 2,
      total2026To: 2.4,
      shareTo: 60,
    },
    {
      code: "apac_ex_china",
      label: "아시아(중국 제외)",
      weightFrom: 50,
      weightTo: 40,
      renormalized: true,
      total2026From: 2,
      total2026To: 1.6,
      shareTo: 40,
    },
  ],
  segments: SEGMENTS,
  cells: [
    { region: "china", segment: "seg_a", from: 1, to: 1.2, cagr: 0.05, proj2030From: 1.215, proj2030To: 1.459 },
    { region: "china", segment: "seg_b", from: 1, to: 1.2, cagr: 0.05, proj2030From: 1.215, proj2030To: 1.459 },
  ],
  summary: {
    total2026From: 4,
    total2026To: 4,
    total2030From: 4.86,
    total2030To: 4.86,
    bottomUpCagrFrom: 5,
    bottomUpCagrTo: 5,
    externalGapFrom: 12.3,
    externalGapTo: 8.1,
    calibrationTriggeredFrom: true,
    calibrationTriggeredTo: false,
    loopStateChanged: true,
  },
  changes: [{ kind: "weight", region: "china", from: 50, to: 60 }],
  consistency: [],
  ...over,
});

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

const view = (p: CorrectionPreview) => createElement(CorrectionPreviewView, { preview: p, segments: SEGMENTS });

describe("보정 미리보기 — 렌더 (§5.5)", () => {
  test("전체 요약·배분 표·셀 표가 전 → 후로 그려지고 바뀐 값이 보인다", () => {
    const html = render(view(preview()));
    // 전체 요약 4카드 — 앵커 2026 합계, 2030 합계, 바텀업 CAGR, 외부 참조 격차.
    expect(html).toContain("2026 합계 ($B)");
    expect(html).toContain("2030 합계 ($B, 기본 시나리오)");
    expect(html).toContain("4 → 4");
    // Two decimals like every other stored CAGR in the app (project percentage
    // standard, lib/format.ts PCT_DECIMALS).
    expect(html).toContain("5.00%");
    expect(html).toContain("</span> → <span>");
    expect(html).toContain("12.3 → 8.1");
    // 배분 표 — 가중치 전 → 후, 권역 합계 전 → 후, 셀 기준 점유율.
    expect(html).toContain("권역 배분 (전 → 후)");
    expect(html).toContain("50 → <strong>60</strong>");
    expect(html).toContain("2.000 → <strong>2.400</strong>");
    expect(html).toContain("60.00%");
    // 셀 표 — 세그먼트 라벨은 축에서, CAGR은 %로.
    expect(html).toContain("셀 (권역 × 세그먼트, 전 → 후)");
    expect(html).toContain("세그먼트A");
    expect(html).toContain("5.00%");
    // 두 표는 가로 스크롤 영역 안에 있다(넓은 표 규칙).
    expect(html.match(/class="table-scroll"/g)?.length).toBe(2);
  });

  test("재정규화로 움직인 권역은 다른 표식으로 보인다 — 조용한 재스케일 금지", () => {
    const html = render(view(preview()));
    expect(html).toContain("재정규화");
    // 표식은 재정규화된 권역 행에만 있다 — 행 수만큼 늘지 않는다.
    expect(html.match(/재정규화/g)?.length).toBe(1);
  });

  test("정합이면 한 줄, 위반이면 코드·권역·문장이 목록으로 보인다", () => {
    const ok = render(view(preview()));
    expect(ok).toContain("정합 — 위반 없음. 저장할 수 있습니다.");
    const bad = render(
      view(
        preview({
          consistency: [
            { code: "CELL_SUM", detail: "셀 합계 4.04 ≠ 앵커 4.000 (허용 0.002)" },
            { code: "REGION_SHARE", region: "china", detail: "셀 기준 점유율 61.0% ≠ 저장 가중치 60.000%" },
          ],
        }),
      ),
    );
    expect(bad).toContain("CELL_SUM: 셀 합계 4.04 ≠ 앵커 4.000 (허용 0.002)");
    expect(bad).toContain("REGION_SHARE china: 셀 기준 점유율 61.0% ≠ 저장 가중치 60.000%");
    expect(bad).not.toContain("정합 — 위반 없음");
  });

  test("보정 루프 상태가 바뀌면 미수렴 안내가 보인다", () => {
    expect(render(view(preview()))).toContain("미수렴 상태로 바뀝니다");
    expect(render(view(preview({ summary: { ...preview().summary, loopStateChanged: false } })))).not.toContain(
      "미수렴 상태로 바뀝니다",
    );
  });

  test("영어 카탈로그에도 같은 표와 표식이 있다(ko가 마스터)", () => {
    const html = render(view(preview()), "en");
    expect(html).toContain("Region allocation (before → after)");
    expect(html).toContain("Cells (region × segment, before → after)");
    expect(html).toContain("Consistent — no violations. You can save.");
    expect(html).toContain("renormalized");
  });
});
