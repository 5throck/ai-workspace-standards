// i18n catalog parity (design 2026-10-23-i18n-ui-adoption §5.1; registry-driven
// since ADR-0230 / design 2026-12-16-llm-output-locale §3.2, §11.4; guard
// hardening batch E) — the project-runnable form of the workspace i18n-audit
// skill's parity methodology. Every resolvable locale in
// app/web-next/i18n/locales.json must:
//   1. mirror the master catalog's key tree (missing and extra keys fail) and
//      carry a non-empty string for every leaf;
//   2. keep the same ICU placeholder names per key;
//   3. keep the same rich-text tag structure;
//   4. keep the same ICU structure (select option sets exact; plural presence
//      and exact `=N` branches; plural category branches follow each locale's
//      CLDR plural rules, so ko `other` vs en `one/other` is valid);
//   5. contain no Hangul outside the endonym allowlist;
//   6. not duplicate the master value unless the value is language-neutral
//      (symbols/acronyms/placeholder-only templates) or allowlisted.
// The third-locale test proves a new registry entry is enforced with no code
// edit. Allowlisted legacy catalogue-quality exceptions live in
// scripts/co-newbiz/i18n-parity-allowlist.json and must shrink over time.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { IntlMessageFormat } from "../../app/web-next/node_modules/intl-messageformat";
import {
  createLocaleConfig,
  defaultLocaleConfig,
  type LocaleConfig,
  type LocaleEntry,
  type LocaleRegistry,
  activeLocales,
  locales,
  masterLocale,
  previewLocaleEntries,
} from "../../app/web-next/i18n/config.ts";
import { renderFragment, renderPrompt, renderSystemPrompt } from "../../app/web-next/lib/prompts.ts";

type Catalog = Record<string, unknown>;

const LOCALES_DIR = join(import.meta.dirname, "../../app/web-next/locales");
const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;

export interface ParityAllowlistEntry {
  key: string;
  reason: string;
}

export interface ParityAllowlist {
  hangulNonMaster: ParityAllowlistEntry[];
  identicalValues: ParityAllowlistEntry[];
  icuShape: ParityAllowlistEntry[];
}

function loadAllowlist(): ParityAllowlist {
  return JSON.parse(
    readFileSync(join(import.meta.dirname, "../../scripts/co-newbiz/i18n-parity-allowlist.json"), "utf8"),
  ) as ParityAllowlist;
}

export const PARITY_ALLOWLIST: ParityAllowlist = loadAllowlist();

function allowlistSet(entries: readonly ParityAllowlistEntry[]): Set<string> {
  return new Set(entries.map((entry) => entry.key));
}

function keyTree(obj: Catalog, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v !== null && typeof v === "object" ? keyTree(v as Catalog, path) : [path];
  });
}

function loadCatalog(locale: string): Catalog {
  return JSON.parse(readFileSync(join(LOCALES_DIR, `${locale}.json`), "utf8")) as Catalog;
}

function valueAt(catalog: Catalog, key: string): unknown {
  return key.split(".").reduce<unknown>((acc, k) => (acc as Catalog | undefined)?.[k], catalog);
}

// ── ICU AST helpers (same engine next-intl uses) ───────────────────────────

interface IcuNode {
  type?: number;
  value?: unknown;
  children?: IcuNode[];
  options?: Record<string, { value?: IcuNode[] }>;
}

interface ParsedIcu {
  ast?: IcuNode[];
  error?: string;
}

function parseIcu(value: string, locale: string): ParsedIcu {
  try {
    const formatter = new IntlMessageFormat(value, locale);
    return { ast: formatter.getAst() as IcuNode[] };
  } catch (error) {
    return { error: String(error) };
  }
}

const ARG_TYPES = new Set([1, 2, 3, 4, 5, 6]);
const ARG_KINDS: Record<number, string> = {
  1: "arg",
  2: "number",
  3: "date",
  4: "time",
  5: "select",
  6: "plural",
};
const TAG_TYPE = 8;

interface IcuShape {
  argNames: string[];
  tagStructure: string[];
  argKinds: Map<string, string>;
  selectOptions: Map<string, string[]>;
  pluralExactOptions: Map<string, string[]>;
  pluralMissingOther: string[];
}

function collectIcuShape(ast: IcuNode[]): IcuShape {
  const argNames: string[] = [];
  const tagStructure: string[] = [];
  const argKinds = new Map<string, string>();
  const selectOptions = new Map<string, string[]>();
  const pluralExactOptions = new Map<string, string[]>();
  const pluralMissingOther: string[] = [];

  const visit = (nodes: IcuNode[]): void => {
    for (const node of nodes) {
      const type = node.type ?? -1;
      if (ARG_TYPES.has(type) && typeof node.value === "string") {
        const name = node.value;
        argNames.push(name);
        const kind = ARG_KINDS[type] ?? "arg";
        argKinds.set(name, kind);
        const optionKeys = Object.keys(node.options ?? {}).sort();
        if (type === 5) selectOptions.set(name, optionKeys);
        if (type === 6) {
          pluralExactOptions.set(name, optionKeys.filter((k) => k.startsWith("=")).sort());
          if (!optionKeys.includes("other")) pluralMissingOther.push(name);
        }
        for (const option of Object.values(node.options ?? {})) {
          if (Array.isArray(option?.value)) visit(option.value);
        }
      }
      if (type === TAG_TYPE && typeof node.value === "string") {
        tagStructure.push(`<${node.value}>`);
        visit(node.children ?? []);
        tagStructure.push(`</${node.value}>`);
        continue;
      }
      if (Array.isArray(node.children)) visit(node.children);
    }
  };
  visit(ast);
  return {
    argNames: argNames.sort(),
    tagStructure,
    argKinds,
    selectOptions,
    pluralExactOptions,
    pluralMissingOther,
  };
}

/** Literal (non-argument, non-ICU-syntax) text of a message, used to tell a
 * language-neutral identical value (symbols, acronyms, placeholder-only
 * templates) from an untranslated sentence. */
function literalText(ast: IcuNode[]): string {
  let out = "";
  const visit = (nodes: IcuNode[]): void => {
    for (const node of nodes) {
      if (node.type === 0 && typeof node.value === "string") out += node.value;
      for (const option of Object.values(node.options ?? {})) {
        if (Array.isArray(option?.value)) visit(option.value);
      }
      if (Array.isArray(node.children)) visit(node.children);
    }
  };
  visit(ast);
  return out;
}

/** True when an identical master/non-master value carries natural-language
 * words that should normally have been translated (a lowercase Latin word of
 * two or more letters outside ICU placeholders). Acronyms (WACC, CAGR, ID),
 * symbols and placeholder-only templates are language-neutral and pass. */
function requiresTranslation(ast: IcuNode[]): boolean {
  const words = literalText(ast).match(/[A-Za-z]{2,}/g) ?? [];
  return words.some((word) => /[a-z]/.test(word) && !/^[A-Z]+$/.test(word));
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export interface CatalogParityOptions {
  allowlist?: ParityAllowlist;
}

export interface CatalogParityReport {
  /** Errors: active locales must be complete; preview present data must be valid. */
  errors: string[];
  /** Warnings: preview-only missing data (ADR-0236 §2 / design §4.1.1, §4.5). */
  warnings: string[];
}

/** Pure parity report implementing preview vs active semantics: active locales
 * mirror the complete master key tree; preview locales may be partial but every
 * present key must exist in master and satisfy all value/ICU/Hangul guards. */
export function catalogParityReport(
  config: LocaleConfig,
  catalogs: Map<string, Catalog>,
  options: CatalogParityOptions = {},
): CatalogParityReport {
  const allowlist = options.allowlist ?? PARITY_ALLOWLIST;
  const hangulAllowed = allowlistSet(allowlist.hangulNonMaster);
  const identicalAllowed = allowlistSet(allowlist.identicalValues);
  const icuShapeAllowed = allowlistSet(allowlist.icuShape);
  const issues: string[] = [];
  const warnings: string[] = [];
  const master = catalogs.get(config.masterLocale);
  if (!master) return { errors: [`missing master catalog ${config.masterLocale}`], warnings };
  const masterKeys = keyTree(master).sort();
  const masterKeySet = new Set(masterKeys);
  const masterTag = config.intlTag(config.masterLocale);
  const masterShapes = new Map<string, IcuShape>();
  for (const key of masterKeys) {
    const raw = valueAt(master, key);
    if (typeof raw !== "string") continue;
    const parsed = parseIcu(raw, masterTag);
    if (parsed.ast) masterShapes.set(key, collectIcuShape(parsed.ast));
  }

  for (const locale of config.locales) {
    const active = config.getLocaleEntry(locale)?.status === "active";
    const catalog = catalogs.get(locale);
    if (!catalog) {
      if (active) issues.push(`missing catalog ${locale}`);
      else warnings.push(`missing catalog ${locale}`);
      continue;
    }
    const localeTag = config.intlTag(locale);
    const keys = keyTree(catalog).sort();
    const keySet = new Set(keys);
    if (active) {
      if (!sameList(keys, masterKeys)) {
        const missing = masterKeys.filter((k) => !keySet.has(k));
        const extra = keys.filter((k) => !masterKeySet.has(k));
        issues.push(
          `${locale} key tree differs from ${config.masterLocale}: missing=${missing.join(",")} extra=${extra.join(",")}`,
        );
      }
    } else {
      const extra = keys.filter((k) => !masterKeySet.has(k));
      if (extra.length > 0) {
        issues.push(`${locale} has keys not in ${config.masterLocale}: extra=${extra.join(",")}`);
      }
      const missing = masterKeys.filter((k) => !keySet.has(k));
      if (missing.length > 0) {
        warnings.push(
          `${locale} preview catalog is partial: ${missing.length} missing key(s) allowed until activation`,
        );
      }
    }
    for (const key of keys) {
      const value = valueAt(catalog, key);
      if (typeof value !== "string" || value === "") {
        issues.push(`${locale}.${key} is not a non-empty string`);
        continue;
      }
      const masterValue = valueAt(master, key);
      if (typeof masterValue !== "string") continue;
      const parsed = parseIcu(value, localeTag);
      if (!parsed.ast) {
        issues.push(`${locale}.${key} is not valid ICU: ${parsed.error ?? "unknown error"}`);
        continue;
      }
      const shape = collectIcuShape(parsed.ast);
      for (const missingOther of shape.pluralMissingOther) {
        issues.push(`${locale}.${key} plural {${missingOther}} has no other branch`);
      }
      const masterShape = masterShapes.get(key);
      if (masterShape) {
        if (!sameList(shape.argNames, masterShape.argNames)) {
          issues.push(
            `${locale}.${key} placeholders differ: master=[${masterShape.argNames.join(",")}] locale=[${shape.argNames.join(",")}]`,
          );
        }
        if (!sameList(shape.tagStructure, masterShape.tagStructure)) {
          issues.push(
            `${locale}.${key} rich tags differ: master=[${masterShape.tagStructure.join(",")}] locale=[${shape.tagStructure.join(",")}]`,
          );
        }
        for (const [name, masterKind] of masterShape.argKinds) {
          const localeKind = shape.argKinds.get(name);
          if (!localeKind || localeKind === masterKind) continue;
          const nonStructured = (kind: string): boolean =>
            kind === "arg" || kind === "number" || kind === "date" || kind === "time";
          const legacyArgVsPlural =
            icuShapeAllowed.has(key) &&
            ((nonStructured(masterKind) && localeKind === "plural") ||
              (masterKind === "plural" && nonStructured(localeKind)));
          if (!legacyArgVsPlural) {
            issues.push(
              `${locale}.${key} ICU argument type differs for {${name}}: master=${masterKind} locale=${localeKind}`,
            );
          }
        }
        for (const [name, masterOptions] of masterShape.selectOptions) {
          const localeOptions = shape.selectOptions.get(name);
          if (localeOptions && !sameList(localeOptions, masterOptions)) {
            issues.push(
              `${locale}.${key} select options differ for {${name}}: master=[${masterOptions.join(",")}] locale=[${localeOptions.join(",")}]`,
            );
          }
        }
        for (const [name, masterExact] of masterShape.pluralExactOptions) {
          const localeExact = shape.pluralExactOptions.get(name);
          if (localeExact && !sameList(localeExact, masterExact)) {
            issues.push(
              `${locale}.${key} plural branches differ for {${name}}: master=[${masterExact.join(",")}] locale=[${localeExact.join(",")}]`,
            );
          }
        }
      }
      if (locale !== config.masterLocale) {
        if (HANGUL.test(value) && !hangulAllowed.has(key)) {
          issues.push(`${locale}.${key} contains Hangul outside the endonym allowlist`);
        }
        if (value === masterValue && !identicalAllowed.has(key)) {
          const masterParsed = parseIcu(masterValue, masterTag);
          if (masterParsed.ast && requiresTranslation(masterParsed.ast)) {
            issues.push(
              `${locale}.${key} is identical to the master value and needs translation (or an allowlist entry)`,
            );
          }
        }
      }
    }
  }
  return { errors: issues, warnings };
}

/** Error-only wrapper kept for callers/tests; preview missing data is a warning. */
export function catalogParityIssues(
  config: LocaleConfig,
  catalogs: Map<string, Catalog>,
  options: CatalogParityOptions = {},
): string[] {
  return catalogParityReport(config, catalogs, options).errors;
}

const productionCatalogs = new Map(locales.map((locale) => [locale, loadCatalog(locale)]));

describe("i18n catalog parity (registry-driven)", () => {
  test("every registry locale passes key-tree, placeholder, tag, ICU, Hangul and identical-value guards", () => {
    const issues = catalogParityIssues(defaultLocaleConfig, productionCatalogs);
    expect(issues).toEqual([]);
  });

  test("every registry locale value is a non-empty string", () => {
    for (const locale of locales) {
      const catalog = productionCatalogs.get(locale);
      expect(catalog, `locales/${locale}.json`).toBeDefined();
      for (const key of keyTree(catalog as Catalog)) {
        const v = valueAt(catalog as Catalog, key);
        expect(typeof v, `${locale}.${key}`).toBe("string");
        expect(v as string, `${locale}.${key}`).not.toBe("");
      }
    }
  });

  test("registry declares ko, en and ja active today", () => {
    expect([...locales].sort()).toEqual(["en", "ja", "ko"]);
    expect([...activeLocales].sort()).toEqual(["en", "ja", "ko"]);
    expect(previewLocaleEntries).toEqual([]);
    expect(masterLocale).toBe("ko");
  });

  test("allowlist entries are well-formed, live keys with a reason (shrink-only hygiene)", () => {
    const allKeys = new Set(keyTree(productionCatalogs.get(masterLocale) as Catalog));
    for (const group of ["hangulNonMaster", "identicalValues", "icuShape"] as const) {
      const seen = new Set<string>();
      for (const entry of PARITY_ALLOWLIST[group]) {
        expect(entry.key.length, `${group} key`).toBeGreaterThan(0);
        expect(entry.reason.length, `${group}:${entry.key} reason`).toBeGreaterThanOrEqual(10);
        expect(allKeys.has(entry.key), `${group}:${entry.key} exists in master`).toBe(true);
        expect(seen.has(entry.key), `${group}:${entry.key} duplicate`).toBe(false);
        seen.add(entry.key);
      }
    }
  });
});

describe("parity guard fixtures", () => {
  // Fixture-level ko/en checks use a two-locale active config so the expected
  // issue lists stay single-locale; active ja parity is covered by the
  // production catalog tests above.
  const fixtureRegistry = JSON.parse(
    readFileSync(join(import.meta.dirname, "../../app/web-next/i18n/locales.json"), "utf8"),
  ) as LocaleRegistry;
  const config = createLocaleConfig({
    ...fixtureRegistry,
    locales: fixtureRegistry.locales.filter((entry) => entry.code !== "ja"),
  });
  const baseMaster = "신규사업 검토";
  const clean = { common: { appName: baseMaster } };

  function issues(master: Catalog, en: Catalog, allowlist?: ParityAllowlist): string[] {
    return catalogParityIssues(
      config,
      new Map([
        ["ko", master],
        ["en", en],
      ]),
      allowlist ? { allowlist } : {},
    );
  }
  const emptyAllowlist: ParityAllowlist = { hangulNonMaster: [], identicalValues: [], icuShape: [] };

  test("passes a clean mirrored catalog", () => {
    expect(issues(clean, { common: { appName: "New Business Review" } }, emptyAllowlist)).toEqual([]);
  });

  test("detects a renamed or dropped placeholder", () => {
    const master = { a: "안녕 {name}", b: "값 {count}" };
    const en = { a: "Hello {user}", b: "Value" };
    const found = issues(master, en, emptyAllowlist);
    expect(found.some((i) => i.includes("placeholders differ") && i.startsWith("en.a"))).toBe(true);
    expect(found.some((i) => i.includes("placeholders differ") && i.startsWith("en.b"))).toBe(true);
  });

  test("detects rich-text tag differences", () => {
    const master = { a: "<b>{name}</b> 안내" };
    const en = { a: "{name} notice" };
    const found = issues(master, en, emptyAllowlist);
    expect(found.some((i) => i.includes("rich tags differ"))).toBe(true);
  });

  test("detects ICU select option differences and plural/simple shape drift", () => {
    const master = {
      s: "{kind, select, one {하나} other {기타}}",
      p: "{count, plural, other {#건}}",
    };
    const en = {
      s: "{kind, select, different {One} other {Other}}",
      p: "{count} items",
    };
    const found = issues(master, en, emptyAllowlist);
    expect(found.some((i) => i.includes("select options differ"))).toBe(true);
    expect(found.some((i) => i.includes("ICU argument type differs") && i.includes("{count}"))).toBe(true);
  });

  test("plural category branches may differ by locale (ko other vs en one/other) but =N branches must match", () => {
    const allowed = issues(
      { p: "{count, plural, other {#건}}" },
      { p: "{count, plural, one {# item} other {# items}}" },
      emptyAllowlist,
    );
    expect(allowed).toEqual([]);
    const exact = issues(
      { p: "{count, plural, =0 {없음} other {#건}}" },
      { p: "{count, plural, =1 {one} other {# items}}" },
      emptyAllowlist,
    );
    expect(exact.some((i) => i.includes("plural branches differ"))).toBe(true);
  });

  test("detects Hangul leaks and identical untranslated values unless allowlisted", () => {
    const founder = issues({ a: baseMaster, b: "검토" }, { a: "New Business Review", b: "검토" }, emptyAllowlist);
    expect(founder.some((i) => i.includes("contains Hangul"))).toBe(true);
    const same = issues({ a: "검토 pending" }, { a: "검토 pending" }, emptyAllowlist);
    expect(same.some((i) => i.includes("contains Hangul"))).toBe(true);
    expect(same.some((i) => i.includes("identical to the master value"))).toBe(true);
    const allow = issues(
      { a: "검토 pending" },
      { a: "검토 pending" },
      {
        hangulNonMaster: [{ key: "a", reason: "fixture endonym allowed" }],
        identicalValues: [{ key: "a", reason: "fixture endonym allowed" }],
        icuShape: [],
      },
    );
    expect(allow).toEqual([]);
  });

  test("language-neutral identical values (acronyms, symbols, placeholder-only) pass without allowlist", () => {
    const master = { a: "WACC", b: "—", c: "{p1} / {p2}" };
    const en = { a: "WACC", b: "—", c: "{p1} / {p2}" };
    expect(issues(master, en, emptyAllowlist)).toEqual([]);
  });
});

describe("ja active catalog seam + preview/fourth-locale extensibility (design §4.1.1, §11.4)", () => {
  const baseRegistry = JSON.parse(
    readFileSync(join(import.meta.dirname, "../../app/web-next/i18n/locales.json"), "utf8"),
  ) as LocaleRegistry;
  // A preview variant of the registry is used to exercise preview-subset rules
  // (present data must be valid; missing data is warning-only).
  const previewRegistry = createLocaleConfig({
    ...baseRegistry,
    locales: baseRegistry.locales.map((entry) =>
      entry.code === "ja" ? { ...entry, status: "preview" as const } : entry,
    ),
  });
  const jaCatalog = structuredClone(productionCatalogs.get("en") as Catalog);

  test("registry declares ja as active with its report font and derived semantics", () => {
    const ja = defaultLocaleConfig.getLocaleEntry("ja")!;
    expect(ja.status).toBe("active");
    expect(defaultLocaleConfig.isLocale("ja")).toBe(true);
    expect(defaultLocaleConfig.isActiveLocale("ja")).toBe(true);
    expect(defaultLocaleConfig.activeLocaleEntries.map((e) => e.code)).toEqual(["ko", "en", "ja"]);
    expect(defaultLocaleConfig.previewLocaleEntries).toEqual([]);
    expect(defaultLocaleConfig.locales).toContain("ja");
    expect(defaultLocaleConfig.intlTag("ja")).toBe("ja-JP");
    expect(ja.fallback).toEqual(["en", "ko"]);
    expect(ja.eagerLocalization).toBe(false);
    expect(defaultLocaleConfig.eagerLocalizationLocales).toEqual([]);
    expect(ja.typography?.reportFont).toEqual({
      family: "Noto Sans JP",
      regular: "NotoSansJP-Regular.ttf",
      bold: "NotoSansJP-Bold.ttf",
      license: "OFL",
    });
  });

  test("a partial preview catalog passes and missing preview data is warning-only", () => {
    const partial = new Map(productionCatalogs);
    partial.set("ja", { common: { appName: "新規事業検討" } });
    const report = catalogParityReport(previewRegistry, partial);
    expect(report.errors).toEqual([]);
    expect(report.warnings.some((w) => w.includes("ja preview catalog is partial"))).toBe(true);

    const absent = new Map(productionCatalogs);
    absent.delete("ja");
    const missing = catalogParityReport(previewRegistry, absent);
    expect(missing.errors).toEqual([]);
    expect(missing.warnings).toContain("missing catalog ja");
  });

  test("present preview keys are still validated (placeholders, tags, ICU, Hangul, identical)", () => {
    const run = (mutate: (catalog: Catalog) => void): string[] => {
      const catalog = structuredClone(jaCatalog);
      mutate(catalog);
      return catalogParityIssues(previewRegistry, new Map([...productionCatalogs, ["ja", catalog]]));
    };
    expect(
      run((c) => ((c.common as Record<string, unknown>).appName = "JA {wrong}")).some((i) =>
        i.startsWith("ja.common.appName placeholders differ"),
      ),
    ).toBe(true);
    const section = (catalog: Catalog, key: string): Record<string, unknown> => catalog[key] as Record<string, unknown>;
    expect(
      run((c) => ((section(c, "pages").glossary as Record<string, unknown>).detailAria = "<b>{name}</b>")).some((i) =>
        i.startsWith("ja.pages.glossary.detailAria rich tags differ"),
      ),
    ).toBe(true);
    expect(
      run((c) => ((section(c, "components").layout as Record<string, unknown>).count = "{count}")).some(
        (i) => i.startsWith("ja.components.layout.count") && i.includes("ICU argument type differs"),
      ),
    ).toBe(true);
    expect(run((c) => (section(c, "common").appName = "신규사업")).some((i) => i.includes("contains Hangul"))).toBe(
      true,
    );
    expect(
      run((c) => ((section(c, "admin").ops as Record<string, unknown>).cronLabel = "cron 식")).some((i) =>
        i.includes("identical to the master value"),
      ),
    ).toBe(true);
    // Unknown keys are rejected even in a preview catalog.
    expect(
      run((c) => ((c.common as Record<string, unknown>).notARealKey = "x")).some((i) => i.includes("not in ko")),
    ).toBe(true);
  });

  test("an active locale is still held to full parity while a preview fourth locale is partial", () => {
    const partialEn = new Map(productionCatalogs);
    const brokenEn = structuredClone(productionCatalogs.get("en") as Catalog);
    delete brokenEn.common;
    partialEn.set("en", brokenEn);
    expect(catalogParityIssues(defaultLocaleConfig, partialEn).some((i) => i.startsWith("en key tree differs"))).toBe(
      true,
    );

    const fourth: LocaleEntry = {
      code: "de",
      status: "preview",
      intlTag: "de-DE",
      direction: "ltr",
      endonym: "Deutsch",
      englishName: "German",
      llmLanguageName: "German",
      fallback: ["en", "ko"],
      eagerLocalization: false,
    };
    const withDe = createLocaleConfig({ ...baseRegistry, locales: [...baseRegistry.locales, fourth] });
    expect(withDe.isLocale("de")).toBe(true);
    expect(withDe.isActiveLocale("de")).toBe(false);
    expect(withDe.locales).toContain("de");
    const deCatalogs = new Map(productionCatalogs);
    deCatalogs.set("de", { common: { appName: "Neue Geschäftsprüfung" } });
    const report = catalogParityReport(withDe, deCatalogs);
    expect(report.errors).toEqual([]);
    expect(report.warnings.some((w) => w.includes("de preview catalog is partial"))).toBe(true);

    const activeDe = createLocaleConfig({
      ...baseRegistry,
      locales: [...baseRegistry.locales, { ...fourth, status: "active", eagerLocalization: true }],
    });
    const activeReport = catalogParityReport(activeDe, deCatalogs);
    expect(activeReport.errors.some((e) => e.startsWith("de key tree differs"))).toBe(true);
    expect(activeReport.warnings.some((w) => w.includes("de preview catalog"))).toBe(false);
    // A complete active fourth catalog passes with no production code edit.
    const fullDe = new Map(deCatalogs);
    fullDe.set("de", structuredClone(productionCatalogs.get("en") as Catalog));
    // Some keys are identical to the ko master only for language-neutral values,
    // so reuse the en catalog shape; de registered active now mirrors the tree.
    expect(catalogParityIssues(activeDe, fullDe)).toEqual([]);
  });

  test("renderPrompt uses Japanese for the active ja locale with no code change", () => {
    const rendered = renderPrompt("s11.report_narration", { outputLocale: "ja" });
    expect(rendered.messages[0].content).toContain("Write every narrative value in Japanese.");
    expect(rendered.messages[0].content).not.toContain("Write every narrative value in Korean.");
    expect(rendered.agent.detail?.outputLocale).toBe("ja");
    expect(renderSystemPrompt("s2.discover", "ja")).toContain("Write every narrative value in Japanese.");
    expect(renderFragment("_shared.language_directive", { outputLocale: "ja" })).toStartWith(
      "Write every narrative value in Japanese.",
    );
    // fixed:<code> still pins its own language regardless of the requested locale.
    const fixed = renderPrompt("s1.industry_name_translate", { outputLocale: "ja" });
    expect(fixed.messages[0].content).toContain("Write every narrative value in English.");
  });
});
