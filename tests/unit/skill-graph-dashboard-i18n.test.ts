import { test, expect, describe } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// ── Multilingual UI (i18n) support ───────────────────────────────────────────

const UI = join(import.meta.dir, "..", "..", "scripts", "skill-graph-dashboard-ui");
const html = readFileSync(join(UI, "index.html"), "utf-8");
const js = readFileSync(join(UI, "app.js"), "utf-8");
const serverTs = readFileSync(join(import.meta.dir, "..", "..", "scripts", "skill-graph-dashboard-server.ts"), "utf-8");
const i18n = require(join(UI, "i18n.js")) as {
  LANGS: string[];
  MESSAGES: Record<string, Record<string, string>>;
  STATUS_LABELS: Record<string, Record<string, string>>;
  normalizeLang: (v: unknown) => string | null;
  detectLang: (o: { explicit?: unknown; stored?: unknown; navigatorLang?: unknown }) => string;
  t: (lang: string, key: string, params?: Record<string, unknown>) => string;
  statusLabel: (lang: string, value: unknown) => string;
  hasKey: (lang: string, key: string) => boolean;
};

function placeholders(str: string): string[] {
  return [...str.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
}

describe("i18n dictionaries", () => {
  test("en and ko have identical key sets with matching placeholders and non-empty values", () => {
    const en = Object.keys(i18n.MESSAGES.en).sort();
    const ko = Object.keys(i18n.MESSAGES.ko).sort();
    expect(ko).toEqual(en);
    expect(en.length).toBeGreaterThan(80);
    for (const key of en) {
      const e = i18n.MESSAGES.en[key]!;
      const k = i18n.MESSAGES.ko[key]!;
      expect(typeof e).toBe("string");
      expect(typeof k).toBe("string");
      expect(e.trim().length).toBeGreaterThan(0);
      expect(k.trim().length).toBeGreaterThan(0);
      expect(placeholders(k)).toEqual(placeholders(e));
    }
  });

  test("t() interpolates params, falls back to English, then to the key", () => {
    expect(i18n.t("en", "badge.snapshot.value", { id: "sg-1" })).toBe("snapshot: sg-1");
    expect(i18n.t("ko", "badge.snapshot.value", { id: "sg-1" })).toBe("스냅샷: sg-1");
    expect(i18n.t("ko", "no.such.key")).toBe("no.such.key");
    // missing in a language falls back to English
    expect(i18n.t("ko", "app.title")).toBe("스킬 그래프 대시보드");
    expect(i18n.hasKey("ko", "app.title")).toBe(true);
    expect(i18n.hasKey("en", "no.such.key")).toBe(false);
  });

  test("detectLang precedence: explicit > stored > navigator > en", () => {
    expect(i18n.detectLang({ explicit: "ko", stored: "en", navigatorLang: "en-US" })).toBe("ko");
    expect(i18n.detectLang({ explicit: "en", stored: "ko", navigatorLang: "ko-KR" })).toBe("en");
    expect(i18n.detectLang({ stored: "ko", navigatorLang: "en-US" })).toBe("ko");
    expect(i18n.detectLang({ navigatorLang: "ko-KR" })).toBe("ko");
    expect(i18n.detectLang({ navigatorLang: "en-GB" })).toBe("en");
    expect(i18n.detectLang({ navigatorLang: "fr-FR" })).toBe("en"); // unsupported → default en
    expect(i18n.detectLang({ explicit: "bogus", stored: "nope", navigatorLang: null })).toBe("en");
    expect(i18n.detectLang({})).toBe("en");
    expect(i18n.normalizeLang("ko_KR")).toBe("ko");
    expect(i18n.normalizeLang("EN-us")).toBe("en");
    expect(i18n.normalizeLang("de")).toBeNull();
  });

  test("statusLabel localizes short enum values and passes unknowns through", () => {
    expect(i18n.statusLabel("en", "present")).toBe("present");
    expect(i18n.statusLabel("ko", "present")).toBe("있음");
    expect(i18n.statusLabel("ko", "evidenced")).toBe("근거 있음");
    expect(i18n.statusLabel("ko", "loaded")).toBe("로드됨");
    expect(i18n.statusLabel("ko", "expired-detailed")).toBe("상세 만료");
    expect(i18n.statusLabel("ko", "custom-status")).toBe("custom-status");
    expect(i18n.statusLabel("ko", null)).toBe("");
  });
});

describe("i18n wiring", () => {
  test("index.html static markup uses data-i18n keys that all exist in the dictionary", () => {
    const keys = new Set<string>();
    for (const m of html.matchAll(/data-i18n="([^"]+)"/g)) keys.add(m[1]!);
    for (const m of html.matchAll(/data-i18n-attr="([^"]+)"/g)) {
      for (const pair of m[1]!.split(",")) {
        const key = pair.slice(pair.indexOf(":") + 1).trim();
        keys.add(key);
      }
    }
    expect(keys.size).toBeGreaterThan(40);
    for (const key of keys) {
      expect(i18n.hasKey("en", key)).toBe(true);
      expect(i18n.hasKey("ko", key)).toBe(true);
    }
  });

  test("every T() call in app.js references a defined dictionary key", () => {
    const used = new Set<string>();
    for (const m of js.matchAll(/\bT\("([^"]+)"/g)) used.add(m[1]!);
    expect(used.size).toBeGreaterThan(50);
    for (const key of used) {
      expect(i18n.hasKey("en", key)).toBe(true);
      expect(i18n.hasKey("ko", key)).toBe(true);
    }
  });

  test("language selector, persistence and deep-link round-trip are wired", () => {
    expect(html).toContain('id="lang-select"');
    expect(html).toMatch(/<option value="en"[^>]*>English<\/option>/);
    expect(html).toMatch(/<option value="ko"[^>]*>한국어<\/option>/);
    // i18n.js loads before app.js
    const i18nIdx = html.indexOf('src="/i18n.js"');
    const appIdx = html.indexOf('src="/app.js"');
    expect(i18nIdx).toBeGreaterThan(-1);
    expect(appIdx).toBeGreaterThan(i18nIdx);
    // server serves the module
    expect(serverTs).toContain('"/i18n.js": { file: "i18n.js"');
    // persistence + hash round-trip + document lang updates
    expect(js).toContain('localStorage.getItem("sgd-lang")');
    expect(js).toContain('localStorage.setItem("sgd-lang"');
    expect(js).toMatch(/p\.set\("lang", state\.lang\)/);
    expect(js).toMatch(/I18N\.normalizeLang\(p\.get\("lang"\)\)/);
    expect(js).toContain('document.documentElement.lang = state.lang');
    expect(js).toContain('$("lang-select").addEventListener("change"');
    expect(js).toContain("function applyStaticI18n()");
  });
});
