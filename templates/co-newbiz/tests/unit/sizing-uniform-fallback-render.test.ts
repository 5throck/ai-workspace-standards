// 균등 폴백 배너의 표시 계층 (design 2026-12-12-s1-consistency Amendment 2026-12-14
// §11) — ko·en 카탈로그로 실제 렌더해 두 언어 모두에서 그려지는지 고정한다. 서버
// 감지는 sizing-uniform-fallback.test.ts가 맡고, 이 파일은 표시만 본다.
//
// 배너의 요점은 "조용한 칩이 아니라 경고"다: role="alert" + data-testid로 화면
// 구조를 고정하고, 공유 가중치(16.66)와 권역 수가 문장에 실제로 실리는지 본다 —
// 숫자가 빠지면 "무언가 이상하다"만 말하고 무엇이 이상한지는 말하지 않는 배너가 된다.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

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
const { UniformFallbackNotice } = (await import(`${WEB}/components/stages/market/UniformFallbackNotice.tsx`)) as {
  UniformFallbackNotice: unknown;
};

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

// 프로덕션 v11과 같은 6권역·16.66%·4세그먼트 서명.
const FINDING = {
  code: "UNIFORM_FALLBACK_STRUCTURE" as const,
  equalWeight: 16.66,
  regions: ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"],
  segments: ["construction_commissioni", "hyperscale_operations", "enterprise_operations", "colocation_operations"],
};

describe("UniformFallbackNotice — 두 언어 모두 경고 배너로 그려진다", () => {
  test("ko — role=alert 배너, 공유 가중치·권역 수, 재분석 버튼", () => {
    const html = render(
      createElement(UniformFallbackNotice, {
        finding: FINDING,
        analysisId: "an-1",
        canRerun: true,
        onRequestRerun: () => {},
      }),
    );
    expect(html).toContain('data-testid="uniform-fallback-banner"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("이 버전은 균등 폴백 산출물입니다");
    expect(html).toContain("분석에 사용하지 마세요");
    expect(html).toContain("6개 권역");
    expect(html).toContain("16.66");
    expect(html).toContain("재분석");
    // 칩이 아니라 배너다 — 칩 마크업(span.chip)으로 그리지 않는다.
    expect(html).not.toContain('class="chip');
  });

  test("en — the same banner in English, same numbers", () => {
    const html = render(
      createElement(UniformFallbackNotice, {
        finding: FINDING,
        analysisId: "an-1",
        canRerun: true,
        onRequestRerun: () => {},
      }),
      "en",
    );
    expect(html).toContain('data-testid="uniform-fallback-banner"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("uniform-fallback artifact");
    expect(html).toContain("6 regions");
    expect(html).toContain("16.66");
    expect(html).toContain("Re-analyze");
  });

  test("재분석 권한이 없거나 콜백이 없으면 문장만 남고 버튼은 그리지 않는다", () => {
    const html = render(
      createElement(UniformFallbackNotice, { finding: FINDING, analysisId: "an-1", canRerun: false }),
    );
    expect(html).toContain("분석에 사용하지 마세요");
    expect(html).not.toContain("<button");
    const noCallback = render(
      createElement(UniformFallbackNotice, { finding: FINDING, analysisId: "an-1", canRerun: true }),
    );
    expect(noCallback).not.toContain("<button");
  });
});

describe("배너 배선 — 서버 필드 → 리포트 상단", () => {
  test("GET 라우트가 버전마다 uniformFallback을 싣는다", () => {
    const src = readFileSync("app/web-next/app/api/market-overview/analyses/[id]/route.ts", "utf8");
    expect(src).toContain("uniformFallback: uniformFallbackOf(payload)");
    expect(src).toContain("detectUniformFallback(");
  });

  test("MarketReport가 최신 버전의 서명을 읽어 배너를 매트릭스 분기 앞에 그린다", () => {
    const src = readFileSync("app/web-next/components/stages/market/MarketReport.tsx", "utf8");
    expect(src).toContain("versions[0]?.uniformFallback");
    const banner = src.indexOf("<UniformFallbackNotice");
    const report = src.indexOf("<SizingReport");
    expect(banner).toBeGreaterThan(-1);
    // 배너는 리포트(배분 표·파이)보다 위에 있다 — 숫자를 읽기 전에 읽힌다.
    expect(report).toBeGreaterThan(banner);
    // 직접 POST·legacyGeography 분기 없이 항상 공유 모달 콜백으로 간다.
    expect(src).not.toContain("legacyGeography");
    expect(src).not.toMatch(/api\.post\([\s\S]{0,200}?\/rerun/);
  });

  test("AnalysisDetail 버전 타입이 필드를 안다 — 화면이 조용히 undefined를 읽지 않는다", () => {
    const src = readFileSync("app/web-next/components/stages/market/types.ts", "utf8");
    expect(src).toContain("uniformFallback?: UniformFallbackFinding | null;");
  });
});
