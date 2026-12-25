// @version 1.0.1
import { describe, expect, test } from "bun:test";
import { feedbackFor, nextFeedback } from "../../app/web-next/lib/wacc-confirm-feedback.ts";
import { stripTags } from "../../app/web-next/lib/text-sanitize.ts";

describe("wacc confirm feedback state", () => {
  test("seq increments even for an identical repeated error", () => {
    const a = nextFeedback(0, { form: "capm", kind: "error", text: "x" });
    const b = nextFeedback(a.seq, { form: "capm", kind: "error", text: "x" });
    expect(b.seq).toBe(a.seq + 1);
  });
  test("feedback is scoped to its form", () => {
    const a = nextFeedback(0, { form: "capm", kind: "success", text: "ok", warningsCount: 2 });
    expect(feedbackFor(a, "direct")).toBeNull();
    expect(feedbackFor(a, "capm")?.warningsCount).toBe(2);
    expect(feedbackFor(null, "capm")).toBeNull();
  });
});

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
const { AuthProvider } = (await import(`${WEB}/lib/auth-client.tsx`)) as { AuthProvider: unknown };
const ko = (await import(`${WEB}/locales/ko.json`)).default;
const en = (await import(`${WEB}/locales/en.json`)).default;
const { ConfirmFeedback } = (await import(`${WEB}/components/wacc/WaccPanel.tsx`)) as { ConfirmFeedback: unknown };

const render = (locale: "ko" | "en", props: Record<string, unknown>) =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      createElement(AuthProvider, null, createElement(ConfirmFeedback, props)),
    ),
  );

describe("ConfirmFeedback render", () => {
  const err = nextFeedback(0, { form: "capm", kind: "error", text: "boom" });
  const ok = nextFeedback(1, { form: "capm", kind: "success", text: "Saved — run r1", warningsCount: 2 });
  test("error is role=alert with icon; status region always mounted", () => {
    const h = render("ko", { form: "capm", feedback: err, pending: false });
    expect(h).toContain('role="alert"');
    expect(h).toContain("✕");
    expect(h).toContain('role="status"');
    expect(render("ko", { form: "capm", feedback: null, pending: false })).toContain('role="status"');
  });
  test("success shows check, warnings line, and no approval wording in either locale", () => {
    for (const l of ["ko", "en"] as const) {
      const h = render(l, { form: "capm", feedback: ok, pending: false });
      expect(h).toContain("✓");
      expect(h).toContain("⚠");
      expect(/승인|approved|PASS|검증 완료|verified/i.test(stripTags(h, "", 1))).toBe(false);
    }
  });
  test("other form's feedback is hidden", () => {
    expect(render("en", { form: "direct", feedback: err, pending: false })).not.toContain("boom");
  });
});
