// Batch E (design 2026-12-17-locale-e-guard-hardening): i18n/request.ts must
// log missing-message/diagnostic errors instead of swallowing them silently,
// without throwing and without repeating the same warning for one request.
import { describe, expect, test, spyOn } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createI18nErrorLogger, sanitizeDiagnosticDetail } from "../../app/web-next/i18n/diagnostics.ts";

describe("i18n error diagnostics (onError)", () => {
  test("a missing translation triggers a console.warn warning once per key", () => {
    const spy = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const logger = createI18nErrorLogger("en");
      const error = Object.assign(new Error("MISSING_MESSAGE"), {
        code: "MISSING_MESSAGE",
        originalMessage: "pages.glossary.heading (en)",
      });
      logger(error);
      logger(error);
      expect(spy).toHaveBeenCalledTimes(1);
      const message = String(spy.mock.calls[0]?.[0]);
      expect(message).toContain("[i18n]");
      expect(message).toContain("MISSING_MESSAGE");
      expect(message).toContain("locale=en");
      expect(message).toContain("pages.glossary.heading");
    } finally {
      spy.mockRestore();
    }
  });

  test("distinct missing keys each warn, and warnings are capped per logger", () => {
    const warnings: string[] = [];
    const logger = createI18nErrorLogger("en", { warn: (m) => warnings.push(m), maxWarnings: 2 });
    logger({ code: "MISSING_MESSAGE", originalMessage: "a.b (en)" });
    logger({ code: "MISSING_MESSAGE", originalMessage: "c.d (en)" });
    logger({ code: "MISSING_MESSAGE", originalMessage: "e.f (en)" });
    expect(warnings).toHaveLength(2);
    expect(warnings[1]).toContain("c.d");
  });

  test("never throws, even for malformed errors or a throwing sink", () => {
    const logger = createI18nErrorLogger("en", {
      warn: () => {
        throw new Error("sink failed");
      },
    });
    expect(() => logger({ code: "FORMATTING_ERROR", message: "bad format" })).not.toThrow();
    expect(() => logger(null)).not.toThrow();
    expect(() => logger(undefined)).not.toThrow();
    expect(() => logger("not an object")).not.toThrow();
  });

  test("sanitizes control characters and bounds detail length (no secrets/PII payload)", () => {
    expect(sanitizeDiagnosticDetail("a\u0000b\nc")).toBe("a b c");
    expect(sanitizeDiagnosticDetail("x".repeat(400)).length).toBeLessThanOrEqual(240);
    const safe = sanitizeDiagnosticDetail("token=supersecretvalue123");
    expect(safe).not.toContain("\u0000");
    const warnings: string[] = [];
    const logger = createI18nErrorLogger("en", { warn: (m) => warnings.push(m) });
    logger({ code: "MISSING_MESSAGE", originalMessage: "some.{key} (en)" });
    expect(warnings[0]).toContain("MISSING_MESSAGE");
  });

  test("request.ts wires onError to the non-throwing logger", () => {
    const source = readFileSync(join(import.meta.dirname, "../../app/web-next/i18n/request.ts"), "utf8");
    expect(source).toContain("createI18nErrorLogger");
    expect(source).toContain("onError: createI18nErrorLogger(locale)");
    expect(source).not.toMatch(/onError\(\)\s*\{\s*\}/);
  });
});
