/**
 * 세그먼트 축 사상 도구의 화면 (design 2026-12-12-s1-consistency §6.4, §6.8 지연 ⑥) —
 * ko·en 카탈로그로 실제로 그려지는지, 그리고 화면이 "자동 사상 없음"과 "버리기는
 * 명시"를 말하는지 고정한다. 서버 쪽은 segment-axis-remap.test.ts가 맡는다.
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
const { SegmentRemapDialog } = (await import(`${WEB}/components/SegmentRemapDialog.tsx`)) as {
  SegmentRemapDialog: unknown;
};

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

const dialog = () =>
  createElement(SegmentRemapDialog, {
    analysisId: "an-1",
    suggestedFromVersionNo: 3,
    versionOptions: [{ version_no: 3 }, { version_no: 4 }],
    toVersionNo: 4,
    staleCodes: ["construction", "mining"],
    toAxis: [
      { code: "construction_equipment", label: "건설장비" },
      { code: "mining_equipment", label: "광산장비" },
    ],
    onClose: () => {},
    onApplied: () => {},
  });

describe("SegmentRemapDialog — 두 언어 모두 렌더한다", () => {
  test("ko: 제목·안내·낡은 코드·새 축 선택지·버리기 체크박스", () => {
    const html = render(dialog(), "ko");
    expect(html).toContain('data-testid="segment-remap-dialog"');
    expect(html).toContain("세그먼트 축 사상 (옛 코드 → 새 코드)");
    expect(html).toContain("기계가 정하지 않습니다");
    expect(html).toContain("construction");
    expect(html).toContain("mining");
    // 새 축 코드만 선택지로 나온다.
    expect(html).toContain("construction_equipment");
    expect(html).toContain("광산장비");
    expect(html).toContain("매핑하지 않음");
    expect(html).toContain("매핑하지 않은 코드는 버린다(명시)");
    // 적용은 미리보기 전까지 잠겨 있다.
    expect(html).toContain("미리보기");
    expect(html).toContain("적용");
    expect(html).toMatch(/disabled="" data-testid="segment-remap-apply"/);
  });

  test("en: 같은 키가 모두 채워진다(빈 문면·키 누출 없음)", () => {
    const html = render(dialog(), "en");
    expect(html).toContain("Segment-axis mapping (old code → new code)");
    expect(html).toContain("not for a machine to decide");
    expect(html).toContain("Map nothing");
    expect(html).toContain("Drop the codes with no mapping (explicit)");
    expect(html).toContain("Preview");
    expect(html).toContain("Apply");
    // next-intl은 번역 누락 시 키 문자열을 그대로 렌더한다 — 그 흔적이 없어야 한다.
    expect(html).not.toContain("components.segmentRemapDialog.");
    expect(render(dialog(), "ko")).not.toContain("components.segmentRemapDialog.");
  });
});
