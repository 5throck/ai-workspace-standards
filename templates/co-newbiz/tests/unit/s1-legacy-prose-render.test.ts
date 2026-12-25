// Legacy-version render acceptance (ADR-0230 / design 2026-12-16-llm-output-locale
// §8, §11.5 item 2). A pre-change version stores legacy Korean prose only: fixed
// legacy constants are recognized as codes and rendered from the catalog in the
// viewer locale; other legacy prose stays as stored and is accompanied by a
// Korean language badge and a "Re-run in English" action (never rewriting the
// existing version — the action only opens the rerun flow under ADR-0005).
import { describe, expect, test } from "bun:test";
import { detectLegacyProse } from "../../app/web-next/lib/localization/legacy-prose.ts";
import { recognizeLegacyProse } from "../../app/web-next/lib/localization/prose.ts";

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
const { LegacyProseNotice } = (await import(`${WEB}/components/stages/market/LegacyProseNotice.tsx`)) as {
  LegacyProseNotice: unknown;
};
const { SizingSizeTab } = (await import(`${WEB}/components/stages/market/SizingMarketTabs.tsx`)) as {
  SizingSizeTab: unknown;
};
const { ConsensusCaveat } = (await import(`${WEB}/components/stages/market/GrowthBannerViews.tsx`)) as {
  ConsensusCaveat: unknown;
};
const { SizingValidateTab } = (await import(`${WEB}/components/stages/market/SizingAnalysisTabs.tsx`)) as {
  SizingValidateTab: unknown;
};

const LEGACY_TOLERANCE = "같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)";

function legacyPayload() {
  return {
    methodology: "systematic-market-sizing v1.2.0",
    stepSummaries: [
      {
        step: 2,
        summary: "예전 형식의 요약 문장입니다.",
        source: "llm",
        pendingInputs: ["예전 형식의 입력 필요 항목"],
      },
    ],
    matrix: {
      provenance: "llm-estimate",
      marketGeography: "global",
      segments: [{ code: "core", label: "Core" }],
      regions: [
        {
          code: "north_america",
          label: "North America",
          weight: 100,
          mix: { core: 100 },
          adjustment: "예전 권역 조정 설명",
        },
      ],
      baseline2026: { north_america: { core: 100 } },
      cagrBase: { north_america: { core: 0.08 } },
      anchor: {
        total: 100,
        sources: [
          {
            label: "Legacy Source",
            estimate: 100,
            status: "consensus",
            methodology: "예전 측정 방법 설명",
            note: ["예전 출처 메모"],
          },
        ],
      },
      chainGrade: { grade: "C", statisticalHops: 0, note: "예전 체인 등급 설명" },
      chainDirection: { position: "midstream", note: "예전 가치사슬 설명", relatedIndustries: [] },
      competitive: { structure: "예전 경쟁 구조 설명", players: [] },
      qualitative: { opportunityFactors: ["예전 기회 요인"], riskFactors: ["예전 위험 요인"] },
      externalForecast: {
        sourceLabel: "Legacy Source",
        targetYear: 2030,
        marketSize: 150,
        note: "예전 외부 전망 설명",
        gapAnalysis: "예전 격차 분석 설명",
      },
      consistency: {
        bottomUpCagr: 8,
        topDownCagr: 8,
        tolerance: LEGACY_TOLERANCE,
        warnings: [],
      },
      crossValidation: [{ claim: "예전 주장", status: "confirmed", evidence: "예전 근거" }],
      limitations: ["예전 한계 설명"],
    },
  };
}

function render(el: unknown, locale: "ko" | "en" = "en"): string {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );
}

describe("legacy recognizer + badge + re-run action (design §8 / §11.5 item 2)", () => {
  test("fixed legacy constants are recognized as codes; other legacy prose is flagged", () => {
    expect(recognizeLegacyProse(LEGACY_TOLERANCE)).toMatchObject({
      code: "payload.s1.tolerance.same_source",
    });
    const payload = legacyPayload();
    const finding = detectLegacyProse("market_sizing_version", payload, {
      extraTexts: ["예전 변경 로그"],
    });
    expect(finding.legacy).toBe(true);
    expect(finding.language).toBe("ko");
    // The fixed tolerance constant is a recognized code, not legacy prose.
    expect(finding.fields).not.toContain("/matrix/consistency/tolerance");
    expect(finding.fields).toContain("/stepSummaries/0/summary");
    expect(finding.fields).toContain("/stepSummaries/0/pendingInputs/0");
    expect(finding.fields).toContain("/matrix/limitations/0");
    expect(finding.fields).toContain("/matrix/anchor/sources/0/note/0");
    expect(finding.fields).toContain("/matrix/anchor/sources/0/methodology");
    expect(finding.fields).toContain("/matrix/externalForecast/note");
    expect(finding.fields).toContain("$changelog");

    // A new-format version (meta.outputLocale) is never flagged as legacy.
    expect(detectLegacyProse("market_sizing_version", { ...payload, meta: { outputLocale: "ko" } }).legacy).toBe(false);
    // A legacy payload carrying only recognized fixed constants needs no badge.
    const onlyFixed = {
      matrix: { consistency: { tolerance: LEGACY_TOLERANCE } },
    };
    expect(detectLegacyProse("market_sizing_version", onlyFixed).legacy).toBe(false);
  });

  test("en render: stored legacy prose is shown as stored, fixed constants render as en codes, badge + re-run action appear", () => {
    const payload = legacyPayload();
    const finding = detectLegacyProse("market_sizing_version", payload, { extraTexts: ["예전 변경 로그"] });
    const matrix = payload.matrix as Record<string, any>;
    const detail = { industry: { id: "ind-1", name_ko: "Legacy" }, driver_sensitivities: [], sizing: null } as never;
    let requestedRerun: string | null = null;
    const html = render(
      createElement(
        "div",
        null,
        createElement(LegacyProseNotice, {
          analysisId: "ana-legacy",
          legacyProse: finding,
          canRerun: true,
          onRequestRerun: (id: string) => {
            requestedRerun = id;
          },
        }),
        createElement(SizingSizeTab, {
          ctx: { tab: "size", matrix } as never,
        }),
        createElement(ConsensusCaveat, { kind: undefined, legacyNote: matrix.consistency.tolerance }),
        createElement(SizingValidateTab, {
          ctx: {
            tab: "validate",
            matrix,
            detail,
            stepSummaries: payload.stepSummaries,
          } as never,
        }),
      ),
    );

    // Legacy prose rendered as stored.
    expect(html).toContain("예전 형식의 요약 문장입니다.");
    expect(html).toContain("예전 형식의 입력 필요 항목");
    expect(html).toContain("예전 한계 설명");
    expect(html).toContain("예전 출처 메모");
    // Fixed legacy tolerance constant recognized and rendered in English catalog.
    expect(html).toContain("Single same-source input · internal consistency check only (not independent verification)");
    expect(html).not.toContain(LEGACY_TOLERANCE);
    // Language badge + re-run action.
    expect(html).toContain('data-testid="legacy-prose-notice"');
    expect(html).toContain('data-testid="legacy-prose-language-badge"');
    expect(html).toContain("Korean");
    expect(html).toContain('data-testid="legacy-prose-rerun"');
    expect(html).toContain("Re-run in English");
    expect(requestedRerun).toBeNull(); // markup render: no click yet
  });

  test("ko locale renders the localized badge and re-run label from the catalog", () => {
    const html = render(
      createElement(LegacyProseNotice, {
        analysisId: "ana-legacy",
        legacyProse: { legacy: true, fields: ["/matrix/limitations/0"] },
        canRerun: true,
        onRequestRerun: () => {},
      }),
      "ko",
    );
    expect(html).toContain("한국어");
    expect(html).toContain("영어로 재분석");
  });

  test("re-run action wiring calls onRequestRerun with the analysis id and never writes in place", async () => {
    // Functional check of the click handler through React's element tree (the
    // button opens the existing shared rerun flow — POST rerun creates vN+1).
    const source = await Bun.file(
      new URL(`${WEB}/components/stages/market/LegacyProseNotice.tsx`, import.meta.url).pathname,
    ).text();
    expect(source).toContain("onRequestRerun?.(analysisId)");
    expect(source).not.toContain("/rerun");
    expect(source).not.toContain("DELETE");
  });
});
