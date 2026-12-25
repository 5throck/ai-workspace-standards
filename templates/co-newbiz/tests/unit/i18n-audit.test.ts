// T6 (design 2026-10-23-i18n-ui-adoption §5): the project-runnable form of the
// workspace i18n-audit skill (skills/i18n-audit steps 1–4), adapted for the two
// documented project deviations — the master locale is ko (ADR-0184 /
// DEC-20261023-02), and the glossary termbase is YAML (glossary/*.yaml) rather
// than docs/glossary.md / glossary.json.
//
// What this locks in, beyond tests/unit/i18n-parity.test.ts (which stays the
// en-mirror guard of design §5.1):
//   1. Master key sync generalized to every locale declared in i18n/config.ts —
//      adding ja.json later is a catalog file plus a config entry, and this
//      test starts enforcing it with no edit here.
//   2. ICU {param} parity: every key's interpolation set must equal the ko
//      master's, per locale.
//   3. ICU validity: every catalog value parses with the same engine next-intl
//      uses (intl-messageformat), and the `''{param}''` quoting discipline is
//      one-way — no value may carry the broken `'{param}'` single-quote-wrapped
//      form (ICU would render the braces literally and drop the parameter).
//   4. Hangul must not leak into en values except the endonym allowlist
//      (common.locale.ko, pages.library.langKo — "한국어" is correct in en).
//   5. Glossary adherence with a recorded drift baseline: the drift count may
//      only ratchet DOWN — lowering the constant is the mechanism, raising it
//      is forbidden by the assertion below.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import * as yaml from "js-yaml";
// intl-messageformat (the engine inside next-intl) is hoisted under
// app/web-next/node_modules only; a path import is the established pattern
// (tests/scenarios/_support/browser.ts resolves axe-core the same way).
import { IntlMessageFormat } from "../../app/web-next/node_modules/intl-messageformat";
import { defaultLocaleConfig, locales, masterLocale } from "../../app/web-next/i18n/config.ts";

type Catalog = Record<string, unknown>;

const REPO_ROOT = join(import.meta.dirname, "../..");

/** Master catalog, loaded from the registry's masterLocale — adding a locale
 * needs no edit here (ADR-0230 §3.2). */
const master = ((await import(`../../app/web-next/locales/${masterLocale}.json`)) as { default: Catalog }).default;

/** Flat dot-path → string-value leaves of a nested catalog. */
function leaves(obj: Catalog, prefix = ""): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object") out.push(...leaves(v as Catalog, path));
    else if (typeof v === "string") out.push([path, v]);
  }
  return out;
}

function dotValue(obj: Catalog, key: string): unknown {
  return key.split(".").reduce<unknown>((acc, k) => (acc as Catalog | undefined)?.[k], obj);
}

/** ICU argument names used by a message, read from the formatjs AST so that
 * select/plural branch literals (`{cited ...}`) are not mistaken for arguments.
 * Braces inside single-quoted literals are already literal AST text. */
function icuParams(value: string): string[] {
  const names: string[] = [];
  const walk = (nodes: Array<{ type?: number; value?: unknown; options?: Record<string, { value?: unknown[] }> }>) => {
    for (const node of nodes) {
      if (typeof node.value === "string" && typeof node.type === "number" && node.type >= 1 && node.type <= 6) {
        names.push(node.value);
      }
      if (node.options) {
        for (const option of Object.values(node.options)) {
          if (Array.isArray(option?.value))
            walk(
              option.value as Array<{
                type?: number;
                value?: unknown;
                options?: Record<string, { value?: unknown[] }>;
              }>,
            );
        }
      }
    }
  };
  walk(new IntlMessageFormat(value, masterLocale).getAst() as Parameters<typeof walk>[0]);
  return names;
}

/** The broken quoting form: a SINGLE-quoted `{param}` renders the braces
 * literally (ICU treats '…' as a literal run). The correct form doubles the
 * quotes — `''{param}''` — so a match must reject quote-adjacent braces. */
const BROKEN_QUOTED_PARAM = /(?<!')'\{[^{}]*\}'(?!')/;

const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;

/** en values allowed to contain Hangul: endonym labels (rendered identically
 * in every locale — a language's name in its own script is not a leak). */
const EN_HANGUL_ALLOWLIST = new Set(["common.locale.ko", "pages.library.langKo"]);

// --- Glossary adherence (skill step 3, YAML adaptation) ----------------------
//
// Matching rules (fixed by the 2026-10-24 audit, recorded in
// docs/audits/2026-10-24-i18n-audit.md):
//   - A glossary term "applies" to a key when the ko master value contains the
//     term's ko form as a whole word: no adjacent same-script character
//     (Hangul terms get Hangul boundaries; Latin/digit terms get
//     [A-Za-z0-9_] boundaries) — 확정 inside 확정일자 is not a match.
//   - The en counterpart adheres when it contains, case-insensitively and as a
//     whole word (optional plural -s), the term's en rendering OR the term
//     name (acronym terms: the UI legitimately says "DSCR", not the full
//     "Debt Service Coverage Ratio"), or the common-noun form greenfield /
//     brownfield for Green Field / Brown Field (T5 review note).
//   - Everything else is drift. The dominant drift class is terminological
//     granularity, not mistranslation: generic 확정 ("confirmed", the verb)
//     and 게이트 ("gate") cannot literally carry "Confirmed Status" /
//     "Stage Gate" — that split is a glossary-curator referral (report §5).

/** Glossary drift at audit time (2026-10-24: 271; 2026-10-29: 217 after the owner Korean term decisions and the 인도 disambiguation). Ratchet: lower this constant
 * after fixing entries; the test fails if drift grows back toward it. */
const GLOSSARY_DRIFT_BASELINE = 217;

interface GlossaryTerm {
  name: string;
  ko: string;
  en: string;
  /** Disambiguation (glossary/_schema.yaml): phrases removed before matching. */
  excludePhrases: string[];
  /** Disambiguation: locale-key prefixes where the term never applies. */
  excludePaths: string[];
}

function loadGlossaryTerms(): GlossaryTerm[] {
  const dir = join(REPO_ROOT, "glossary");
  const terms: GlossaryTerm[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".yaml") && f !== "_schema.yaml")) {
    const doc = yaml.load(readFileSync(join(dir, file), "utf8")) as {
      terms?: Record<string, { ko?: string; en?: string; exclude_phrases?: string[]; exclude_paths?: string[] }>;
    };
    for (const [name, term] of Object.entries(doc.terms ?? {})) {
      if (term?.ko && term?.en) {
        terms.push({
          name,
          ko: term.ko,
          en: term.en,
          excludePhrases: term.exclude_phrases ?? [],
          excludePaths: term.exclude_paths ?? [],
        });
      }
    }
  }
  return terms;
}

function koTermMatcher(term: string): RegExp {
  const wordClass = /^[A-Za-z0-9_]/.test(term) ? "A-Za-z0-9_" : "\uAC00-\uD7A3";
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![${wordClass}])${escaped}(?![${wordClass}])`, "i");
}

function enWordRegex(phrase: string): RegExp {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9_])${escaped}s?($|[^A-Za-z0-9_])`, "i");
}

function enAdheresToTerm(enValue: string, term: GlossaryTerm): boolean {
  const allowedForms = term.en === term.name ? [term.en] : [term.en, term.name];
  for (const form of allowedForms) {
    if (enWordRegex(form).test(enValue)) return true;
  }
  // Task-named common-noun allowances (T5 note).
  for (const form of allowedForms) {
    const lower = form.toLowerCase();
    if (lower === "green field" && enWordRegex("greenfield").test(enValue)) return true;
    if (lower === "brown field" && enWordRegex("brownfield").test(enValue)) return true;
  }
  return false;
}

interface GlossaryDrift {
  key: string;
  term: string;
  enTerm: string;
  enValue: string;
}

function computeGlossaryDrift(): GlossaryDrift[] {
  const koLeaves = leaves(master);
  const enByKey = new Map(leaves(catalogs.get("en") ?? master));
  const drift: GlossaryDrift[] = [];
  for (const term of loadGlossaryTerms()) {
    const matcher = koTermMatcher(term.ko);
    for (const [key, koValue] of koLeaves) {
      if (term.excludePaths.some((prefix) => key.startsWith(prefix))) continue;
      const scanned = term.excludePhrases.reduce((acc, phrase) => acc.split(phrase).join(" "), koValue);
      if (!matcher.test(scanned)) continue;
      const enValue = enByKey.get(key) ?? "";
      if (!enAdheresToTerm(enValue, term)) {
        drift.push({ key, term: term.name, enTerm: term.en, enValue });
      }
    }
  }
  return drift.sort((a, b) => a.term.localeCompare(b.term) || a.key.localeCompare(b.key));
}

// --- Audit checks -------------------------------------------------------------

const nonMasterLocales = locales.filter((l) => l !== masterLocale);

/** Non-master catalogs, loaded by config declaration — a future ja.json is
 * picked up here with no edit to this file. */
const catalogs = new Map<string, Catalog>(
  await Promise.all(
    nonMasterLocales.map(async (locale) => {
      const mod = (await import(`../../app/web-next/locales/${locale}.json`)) as { default: Catalog };
      return [locale, mod.default] as const;
    }),
  ),
);

describe("i18n audit (skills/i18n-audit, project-runnable form)", () => {
  test("step 1+2 — active locales mirror the master key tree; preview locales are subsets", () => {
    expect(locales.length).toBeGreaterThanOrEqual(2);
    const masterKeys = leaves(master)
      .map(([k]) => k)
      .sort();
    for (const [locale, catalog] of catalogs) {
      const keys = leaves(catalog)
        .map(([k]) => k)
        .sort();
      const active = defaultLocaleConfig.isActiveLocale(locale);
      if (active) {
        expect(keys, `locales/${locale}.json key tree`).toEqual(masterKeys);
      } else {
        // Preview subset rule (design §4.1.1 / §4.5): missing keys are allowed,
        // every present key must exist in the master tree.
        const extra = keys.filter((key) => !masterKeys.includes(key));
        expect(extra, `locales/${locale}.json extra keys`).toEqual([]);
      }
    }
  });

  test("ICU param parity — every present locale value's {param} set per key equals the master's", () => {
    const masterParams = new Map(leaves(master).map(([k, v]) => [k, icuParams(v)]));
    for (const key of masterParams.keys()) {
      const expected = [...(masterParams.get(key) ?? [])].sort().join(",");
      for (const [locale, catalog] of catalogs) {
        const value = dotValue(catalog, key);
        if (typeof value !== "string") continue; // missing preview key allowed
        const actual = icuParams(value).sort().join(",");
        expect(actual, `${locale}.${key}`).toBe(expected);
      }
    }
  });

  test("ICU validity — every value in every catalog parses with intl-messageformat", () => {
    const unparseable: string[] = [];
    for (const [locale, catalog] of [[masterLocale, master] as const, ...catalogs]) {
      for (const [key, value] of leaves(catalog)) {
        try {
          new IntlMessageFormat(value, locale);
        } catch (error) {
          unparseable.push(`${locale}.${key}: ${String(error).slice(0, 80)}`);
        }
      }
    }
    expect(unparseable).toEqual([]);
  });

  test("quote discipline — no value wraps a param in single quotes ('{p}'), the literal-brace form", () => {
    const broken = [...leaves(master), ...[...catalogs.values()].flatMap((catalog) => leaves(catalog))].filter(
      ([, v]) => BROKEN_QUOTED_PARAM.test(v),
    );
    expect(broken.map(([k]) => k)).toEqual([]);
  });

  test("non-master values contain no Hangul outside the endonym allowlist", () => {
    const leaked = [...catalogs].flatMap(([locale, catalog]) =>
      leaves(catalog)
        .filter(([key, value]) => HANGUL.test(value) && !EN_HANGUL_ALLOWLIST.has(key))
        .map(([key]) => `${locale}.${key}`),
    );
    expect(leaked).toEqual([]);
  });

  test(`glossary adherence — drift count ${GLOSSARY_DRIFT_BASELINE} is a ceiling that only ratchets down`, () => {
    const drift = computeGlossaryDrift();
    expect(drift.length).toBeLessThanOrEqual(GLOSSARY_DRIFT_BASELINE);
  });
});
