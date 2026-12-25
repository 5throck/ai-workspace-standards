// @version 1.0.0
/**
 * Glossary locale maps (design 2026-12-19-multilingual-coverage §10, ADR-0236):
 * all 118 terms carry non-empty ko/en/ja definitions and why-it-matters, the
 * validator enforces active=error / preview=warning and registry-valid locale
 * keys, the resolver walks registry fallback without fabricating text, and
 * the admin write input accepts locale maps or legacy ko-only fields.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as yaml from "js-yaml";
import { localeRequirements, validateTerm } from "../../glossary/_validate.ts";
import { resolveGlossaryTerm, resolveLocalizedValue, type GlossaryTerm } from "../../app/web-next/lib/glossary.ts";
import { GLOSSARY_TERMS } from "../../app/web-next/lib/glossary-data.generated.ts";
import { GlossaryWriteError, normalizeTermInput } from "../../app/web-next/lib/glossary-write.ts";
import locales from "../../app/web-next/i18n/locales.json";

const REPO = resolve(import.meta.dirname, "../..");
const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;

interface RawTerm {
  ko?: string;
  en?: string;
  definition?: Record<string, string>;
  why_it_matters?: Record<string, string>;
}

function loadAllTerms(): Array<{ key: string; file: string; term: RawTerm }> {
  const out: Array<{ key: string; file: string; term: RawTerm }> = [];
  for (const f of readdirSync(join(REPO, "glossary"))
    .filter((n) => n.endsWith(".yaml") && !n.startsWith("_"))
    .sort()) {
    const doc = yaml.load(readFileSync(join(REPO, "glossary", f), "utf8"), { schema: yaml.JSON_SCHEMA }) as {
      terms: Record<string, RawTerm>;
    };
    for (const [key, term] of Object.entries(doc.terms)) out.push({ key, file: f, term });
  }
  return out;
}

describe("glossary locale map data", () => {
  const all = loadAllTerms();

  test("all 118 terms have non-empty ko, en, and ja definition and why_it_matters", () => {
    expect(all.length).toBe(118);
    for (const { key, term } of all) {
      for (const field of ["definition", "why_it_matters"] as const) {
        const map = term[field];
        expect(map, `${key}.${field}`).toBeDefined();
        for (const locale of ["ko", "en", "ja"]) {
          const value = map?.[locale];
          expect(typeof value, `${key}.${field}.${locale}`).toBe("string");
          expect(value?.trim().length, `${key}.${field}.${locale}`).toBeGreaterThan(0);
        }
      }
    }
  });

  test("en and ja values contain no Hangul", () => {
    const leaks: string[] = [];
    for (const { key, term } of all) {
      for (const field of ["definition", "why_it_matters"] as const) {
        for (const locale of ["en", "ja"]) {
          if (HANGUL.test(term[field]?.[locale] ?? "")) leaks.push(`${key}.${field}.${locale}`);
        }
      }
    }
    expect(leaks).toEqual([]);
  });

  test("generated projection preserves all three locales for every term", () => {
    expect(GLOSSARY_TERMS.length).toBe(118);
    for (const term of GLOSSARY_TERMS) {
      for (const locale of ["ko", "en", "ja"]) {
        expect(term.definition[locale]?.length, `${term.key}.definition.${locale}`).toBeGreaterThan(0);
        expect(term.why_it_matters[locale]?.length, `${term.key}.why_it_matters.${locale}`).toBeGreaterThan(0);
      }
    }
  });
});

describe("glossary validator locale rules", () => {
  const req = localeRequirements(
    locales as { masterLocale?: string; locales?: Array<{ code?: string; status?: string }> },
  );

  const base = {
    ko: "테스트",
    en: "Test",
    definition: { ko: "정의", en: "Definition" },
    why_it_matters: { ko: "중요성", en: "Why" },
    category: "business",
    owner: "glossary-curator",
  };

  test("required set = master + active; preview set = preview", () => {
    expect([...req.required].sort()).toEqual(["en", "ja", "ko"]);
    expect(req.preview.size).toBe(0);
  });

  test("missing preview locale is only a warning (does not fail) — injected preview fixture", () => {
    const previewReq = localeRequirements({
      masterLocale: "ko",
      locales: [
        { code: "ko", status: "active" },
        { code: "en", status: "active" },
        { code: "ja", status: "preview" },
      ],
    });
    expect(previewReq.preview.has("ja")).toBe(true);
    const issues = validateTerm(
      "business.yaml",
      "Test",
      { ...base, definition: { ko: "정의", en: "Def" }, why_it_matters: { ko: "중요", en: "Why" } },
      previewReq,
    );
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(issues.filter((i) => i.severity === "warn").map((i) => i.field)).toEqual([
      "definition.ja",
      "why_it_matters.ja",
    ]);
  });

  test("missing active locale is an error", () => {
    const issues = validateTerm(
      "business.yaml",
      "Test",
      { ...base, definition: { ko: "정의" }, why_it_matters: { ko: "중요", en: "Why", ja: "理由" } },
      req,
    );
    expect(issues.some((i) => i.severity === "error" && i.field === "definition.en")).toBe(true);
  });

  test("unknown locale code and empty present preview value are errors", () => {
    const issues = validateTerm(
      "business.yaml",
      "Test",
      {
        ...base,
        definition: { ko: "정의", en: "Def", ja: "", "xx-XX": "Unknown" },
        why_it_matters: { ko: "중요", en: "Why", ja: "理由" },
      },
      req,
    );
    const errors = issues.filter((i) => i.severity === "error");
    expect(errors.some((i) => i.field === "definition.xx-XX")).toBe(true);
    expect(errors.some((i) => i.field === "definition.ja")).toBe(true);
  });

  test("legacy _ko fields are rejected with a conversion hint", () => {
    const legacy = {
      ko: "테스트",
      en: "Test",
      definition_ko: "정의",
      why_it_matters_ko: "중요",
      category: "business",
      owner: "glossary-curator",
    };
    const issues = validateTerm("business.yaml", "Test", legacy, req);
    expect(issues.some((i) => i.severity === "error" && i.field === "definition")).toBe(true);
    expect(issues.some((i) => i.severity === "error" && i.field === "definition_ko")).toBe(true);
  });
});

describe("glossary locale resolution", () => {
  const term: GlossaryTerm = {
    key: "WACC",
    ko: "가중평균자본비용",
    en: "Weighted Average Cost of Capital",
    definition: { ko: "한국어 정의", en: "English definition", ja: "日本語の定義" },
    why_it_matters: { ko: "한국어 이유", en: "English why", ja: "日本語の理由" },
    definition_ko: "한국어 정의",
    why_it_matters_ko: "한국어 이유",
    category: "financial",
  };

  test("resolves requested locale directly", () => {
    const passed = resolveGlossaryTerm(term, "en");
    expect(passed).toEqual({
      requested: "en",
      definition: { value: "English definition", locale: "en", isFallback: false },
      why_it_matters: { value: "English why", locale: "en", isFallback: false },
    });
  });

  test("walks ja -> en -> ko fallback and marks isFallback", () => {
    const noJa = resolveGlossaryTerm({ ...term, definition: { ko: "한국어 정의", en: "English definition" } }, "ja");
    expect(noJa.definition).toEqual({ value: "English definition", locale: "en", isFallback: true });
    const onlyKo = resolveGlossaryTerm(
      { ...term, definition: { ko: "한국어 정의" }, why_it_matters: { ko: "한국어 이유" } },
      "ja",
    );
    expect(onlyKo.definition).toEqual({ value: "한국어 정의", locale: "ko", isFallback: true });
    expect(onlyKo.why_it_matters.locale).toBe("ko");
  });

  test("never fabricates a value when no locale entry exists", () => {
    expect(resolveLocalizedValue({}, "en")).toEqual({ value: "", locale: "en", isFallback: false });
  });

  test("unsupported requested locale falls back to default locale", () => {
    const fallback = resolveGlossaryTerm(term, "zz");
    expect(fallback.requested).toBe("ko");
    expect(fallback.definition.value).toBe("한국어 정의");
  });
});

describe("glossary write input accepts locale maps and legacy fields", () => {
  const base = {
    key: "Test Term",
    ko: "테스트 용어",
    en: "Test Term",
    category: "business",
    owner: "glossary-curator",
  };

  test("locale maps normalize into maps and compatibility fields", () => {
    const { entry, maps } = normalizeTermInput({
      ...base,
      definition: { ko: "정의", en: "Definition", ja: "定義" },
      why_it_matters: { ko: "중요성", en: "Why", ja: "重要性" },
    });
    expect(maps.definition).toEqual({ ko: "정의", en: "Definition", ja: "定義" });
    expect(entry.definition_ko).toBe("정의");
    expect(entry.why_it_matters_ko).toBe("중요성");
  });

  test("legacy singular fields are accepted as ko-only maps", () => {
    const { entry } = normalizeTermInput({ ...base, definition_ko: "정의", why_it_matters_ko: "중요성" });
    expect(entry.definition).toEqual({ ko: "정의" });
    expect(entry.why_it_matters).toEqual({ ko: "중요성" });
    expect(entry.definition_ko).toBe("정의");
  });

  test("locale map missing an active locale or using an unknown locale is rejected", () => {
    expect(() =>
      normalizeTermInput({
        ...base,
        definition: { ko: "정의" },
        why_it_matters: { ko: "중요", en: "Why" },
      }),
    ).toThrow(/definition\.en/);
    try {
      normalizeTermInput({
        ...base,
        definition: { ko: "정의", en: "Def", "xx-XX": "x" },
        why_it_matters: { ko: "중요", en: "Why" },
      });
      throw new Error("expected failure");
    } catch (err) {
      expect(err).toBeInstanceOf(GlossaryWriteError);
      expect((err as GlossaryWriteError).code).toBe("invalid_locale");
    }
  });

  test("why_it_matters is still mandatory with its stable error code", () => {
    try {
      normalizeTermInput({ ...base, definition: { ko: "정의", en: "Def", ja: "定義" } });
      throw new Error("expected failure");
    } catch (err) {
      expect(err).toBeInstanceOf(GlossaryWriteError);
      expect((err as GlossaryWriteError).code).toBe("why_it_matters_required");
    }
  });
});
