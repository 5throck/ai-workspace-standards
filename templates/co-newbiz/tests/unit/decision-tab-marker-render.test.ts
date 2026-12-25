// S8 decision tab — AI draft strings carry marker tokens from the prompt
// registry (`[[needs_verification]]`, `[[estimate_needs_verification]]`,
// `[[insufficient_evidence]]`). GateBriefBody and AdoptionRecoBody must render
// them as localized marker chips through renderMarkers, never as raw tokens.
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
const { GateBriefBody } = (await import(`${WEB}/components/GateDecisionPanel.tsx`)) as {
  GateBriefBody: unknown;
};
const { AdoptionRecoBody } = (await import(`${WEB}/components/AiJudgementSupport.tsx`)) as {
  AdoptionRecoBody: unknown;
};

const catalogs = { ko, en } as const;

const renderWithLocale = (locale: "ko" | "en", element: unknown): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: catalogs[locale], now: new Date(), timeZone: "Asia/Seoul" },
      element as never,
    ),
  );

const markerLabel = (locale: "ko" | "en", code: string): string => {
  const common = catalogs[locale].common as { markers: Record<string, string> };
  return common.markers[code];
};

const RAW_TOKENS = ["[[needs_verification]]", "[[estimate_needs_verification]]", "[[insufficient_evidence]]"];

const briefData = {
  brief_id: "br-marker",
  source: "llm" as const,
  provider: "test",
  note: "참고 [[needs_verification]]",
  manifest: ["stage:S6"],
  gate: "fs",
  brief: {
    recommendation: "go" as const,
    confidence: "medium",
    rationale_draft: "근거 초안 [[needs_verification]] 확인 필요",
    key_evidence: ["근거 A [[insufficient_evidence]]", "근거 B"],
    cautions: ["추정 [[estimate_needs_verification]]", "추가 확인 [[needs_verification]]"],
  },
};

const reco = {
  source: "llm" as const,
  provider: "test",
  note: "권고 참고 [[needs_verification]]",
  manifest: ["stage:S8"],
  recommendation: {
    recommended_model_id: "case-1",
    rationale_draft: "시장 성장률은 확인됐지만 점유율 가정은 [[needs_verification]]입니다.",
    what_would_change: "점유율 가정이 확인되면 [[needs_verification]]",
    key_evidence: [],
    cautions: ["추가 확인 필요 [[needs_verification]]", "추정 [[estimate_needs_verification]]"],
  },
};

describe("GateBriefBody marker rendering (S8 decision tab)", () => {
  for (const locale of ["ko", "en"] as const) {
    test(`renders localized marker chips instead of raw tokens (${locale})`, () => {
      const html = renderWithLocale(
        locale,
        createElement(GateBriefBody, { briefData, currentGate: "fs", onApply: () => {} }),
      );
      for (const token of RAW_TOKENS) expect(html).not.toContain(token);
      expect(html).toContain('data-marker="needs_verification"');
      expect(html).toContain('data-marker="estimate_needs_verification"');
      expect(html).toContain('data-marker="insufficient_evidence"');
      for (const code of ["needs_verification", "estimate_needs_verification", "insufficient_evidence"]) {
        expect(html).toContain(markerLabel(locale, code));
      }
      // Evidence list items and the " / " caution separator survive rendering.
      expect(html).toContain("근거 A");
      expect(html).toContain("근거 B");
      expect(html).toContain(" / ");
    });
  }

  test("ordinary text renders unchanged with no marker chip", () => {
    const plain = {
      ...briefData,
      note: "참고",
      brief: {
        ...briefData.brief,
        rationale_draft: "일반 문장입니다.",
        key_evidence: ["근거 A"],
        cautions: [],
      },
    };
    const html = renderWithLocale(
      "ko",
      createElement(GateBriefBody, { briefData: plain, currentGate: "fs", onApply: () => {} }),
    );
    expect(html).not.toContain("data-marker=");
    expect(html).toContain("일반 문장입니다.");
  });
});

describe("AdoptionRecoBody marker rendering (S8 decision tab)", () => {
  for (const locale of ["ko", "en"] as const) {
    test(`renders localized marker chips instead of raw tokens (${locale})`, () => {
      const html = renderWithLocale(
        locale,
        createElement(AdoptionRecoBody, { reco, cases: [{ id: "case-1", name: "Base case" }] }),
      );
      for (const token of RAW_TOKENS) expect(html).not.toContain(token);
      // note + rationale_draft + what_would_change + one caution carry needs_verification.
      expect(html.match(/data-marker="needs_verification"/g)?.length).toBe(4);
      expect(html).toContain('data-marker="estimate_needs_verification"');
      expect(html).toContain(markerLabel(locale, "needs_verification"));
      expect(html).toContain(markerLabel(locale, "estimate_needs_verification"));
      expect(html).toContain("Base case");
      expect(html).toContain(" / ");
    });
  }

  test("ordinary text renders unchanged with no marker chip", () => {
    const plain = {
      ...reco,
      note: null,
      recommendation: {
        ...reco.recommendation,
        rationale_draft: "근거가 확인된 문장입니다.",
        what_would_change: "변화 없음",
        cautions: [],
      },
    };
    const html = renderWithLocale(
      "ko",
      createElement(AdoptionRecoBody, { reco: plain, cases: [{ id: "case-1", name: "Base case" }] }),
    );
    expect(html).not.toContain("data-marker=");
    expect(html).toContain("근거가 확인된 문장입니다.");
  });
});
