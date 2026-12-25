// LocaleFallbackBadge render + accessibility (ADR-0230 / design §7.5):
// fallback, machine_translated and stale chips from common.localeFallback.* in
// ko and en, semantic status-chip classes, and the S1 overlay metadata path.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { localizationMemoryDb, seedVersionSourceRows, insertLocalizedRow } from "./helpers/localization-db.ts";
import { overlayLocalized } from "../../app/web-next/lib/localization/read.ts";

const WEB = join(import.meta.dirname, "../../app/web-next");
const { renderToStaticMarkup } = require(`${WEB}/node_modules/react-dom/server.js`) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = require(`${WEB}/node_modules/react/index.js`) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
};
const { NextIntlClientProvider } = require(`${WEB}/node_modules/next-intl`) as { NextIntlClientProvider: unknown };
const ko = JSON.parse(readFileSync(join(WEB, "locales/ko.json"), "utf8")) as Record<string, any>;
const en = JSON.parse(readFileSync(join(WEB, "locales/en.json"), "utf8")) as Record<string, any>;
const { LocaleFallbackBadge, localeDisplayName } = require(`${WEB}/components/LocaleFallbackBadge.tsx`) as {
  LocaleFallbackBadge: unknown;
  localeDisplayName: (code: string, uiLocale: string) => string;
};

function render(locale: "ko" | "en", props: Record<string, unknown>): string {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, timeZone: "Asia/Seoul" },
      createElement(LocaleFallbackBadge, props),
    ),
  );
}

describe("LocaleFallbackBadge", () => {
  test("catalog keys exist in both locales", () => {
    for (const catalog of [ko, en]) {
      expect(typeof catalog.common.localeFallback.regionLabel).toBe("string");
      expect(typeof catalog.common.localeFallback.fallback).toBe("string");
      expect(typeof catalog.common.localeFallback.machineTranslated).toBe("string");
      expect(typeof catalog.common.localeFallback.stale).toBe("string");
    }
    expect(ko.common.localeFallback.fallback).toContain("{served}");
    expect(en.common.localeFallback.fallback).toContain("{served}");
    expect(localeDisplayName("ko", "en")).toBe("Korean");
    expect(localeDisplayName("en", "en")).toBe("English");
    expect(localeDisplayName("ko", "ko")).toBe("한국어");
    expect(localeDisplayName("en", "ko")).toBe("영어");
  });

  test("en: shows the three §7.5 examples as semantic status chips", () => {
    const fallback = render("en", {
      isFallback: true,
      requestedLocale: "en",
      servedLocale: "ko",
      status: "fresh",
      provenance: "generated",
    });
    expect(fallback).toContain("Shown in Korean — English not available yet");
    expect(fallback).toContain('data-locale-badge="fallback"');
    expect(fallback).toContain('role="note"');
    expect(fallback).toContain('aria-label="Translation status"');
    expect(fallback).toContain("status-chip");
    const machine = render("en", { provenance: "machine_translated", status: "fresh" });
    expect(machine).toContain("Machine-translated");
    expect(machine).toContain('data-locale-badge="machine_translated"');
    const stale = render("en", { status: "stale" });
    expect(stale).toContain("Out of date — source changed");
    expect(stale).toContain('data-locale-badge="stale"');
  });

  test("ko: renders the Korean catalog fallback, machine-translated and stale labels", () => {
    const fallback = render("ko", {
      isFallback: true,
      requestedLocale: "en",
      servedLocale: "ko",
      status: "fresh",
      provenance: "generated",
    });
    expect(fallback).toContain("한국어로 표시 — 영어 번역이 아직 없습니다");
    expect(fallback).toContain('aria-label="번역 상태"');
    expect(render("ko", { provenance: "machine_translated" })).toContain("기계 번역");
    expect(render("ko", { status: "stale" })).toContain("최신 아님 — 원문이 변경됨");
  });

  test("renders nothing when no condition applies", () => {
    expect(render("en", { status: "fresh", provenance: "generated" })).toBe("");
    expect(render("en", { isFallback: true, requestedLocale: "en", servedLocale: "en" })).toBe("");
    expect(render("en", { provenance: "human_edited", status: "fresh" })).toBe("");
  });

  test("S1 overlay metadata drives the badge from the read path (ko/en)", () => {
    const db = localizationMemoryDb();
    const { entityId, payload } = seedVersionSourceRows(db);
    const sourceHash = (
      db
        .query("SELECT content_hash FROM localized_content WHERE entity_id = ? AND field_path = ? AND locale = 'ko'")
        .get(entityId, "/stepSummaries/0/summary") as { content_hash: string }
    ).content_hash;
    insertLocalizedRow(db, {
      entityId,
      fieldPath: "/stepSummaries/0/summary",
      locale: "en",
      content: "English summary 12.5% [U1] [[needs_verification]] https://example.com/a — KSIC 2611.",
      sourceHash,
    });
    const overlaid = overlayLocalized(payload, "market_sizing_version", entityId, "en", { db });
    const meta = overlaid._localization!;
    const served = meta.served[meta.fallbacks[0]!] ?? null;
    const enHtml = render("en", {
      isFallback: meta.fallbacks.length > 0,
      requestedLocale: meta.requested,
      servedLocale: served,
      status: meta.stale.length > 0 ? "stale" : "fresh",
      provenance: Object.values(meta.provenance).some((p) => p === "machine_translated")
        ? "machine_translated"
        : "generated",
    });
    expect(enHtml).toContain("Shown in Korean — English not available yet");
    expect(enHtml).toContain("Machine-translated");
    // market report uses the shared explicit request control (no render-time POST)
    const report = readFileSync(join(WEB, "components/stages/market/MarketReport.tsx"), "utf8");
    expect(report).toContain("LocaleFallbackBadge");
    expect(report).toContain("LocalizationRequestControl");
    const control = readFileSync(join(WEB, "components/LocalizationRequestControl.tsx"), "utf8");
    expect(control).toContain("/api/localization/requests");
    expect(control).toContain("localization-request-button");
  });
});
