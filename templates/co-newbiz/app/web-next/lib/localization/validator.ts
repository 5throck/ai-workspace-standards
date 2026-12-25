// Translation validator (ADR-0230 / design 2026-12-16-llm-output-locale §9.3).
//
// Runs BEFORE any localized_content row is written. Deterministic checks:
//  - same key set (no missing, extra or renamed keys);
//  - every value is a string;
//  - identical multisets of numbers, marker tokens, URLs, citation tags and
//    machine-contract code tokens per field;
//  - no text added outside the source (length / sentence heuristic);
//  - target-script plausibility (for example en rejects long Hangul runs).
import { type Locale, type LocaleConfig, defaultLocaleConfig } from "../../i18n/config.ts";

export type TranslationViolationCode =
  | "invalid_json"
  | "key_set"
  | "value_type"
  | "empty"
  | "numbers"
  | "markers"
  | "urls"
  | "citations"
  | "code_tokens"
  | "added_text"
  | "script_plausibility";

export interface TranslationViolation {
  code: TranslationViolationCode;
  path?: string;
  message: string;
}

export interface ValidateTranslationResult {
  ok: boolean;
  violations: TranslationViolation[];
  /** Normalized target map when every value is a string (even if other checks failed). */
  target?: Record<string, string>;
}

export interface ValidateTranslationArgs {
  source: Record<string, string>;
  target: unknown;
  targetLocale: Locale;
  config?: LocaleConfig;
}

/** Max consecutive Hangul characters tolerated in an English value (proper nouns). */
export const EN_MAX_HANGUL_RUN = 4;
/** Max total Hangul characters tolerated in an English value (proper nouns). */
export const EN_MAX_HANGUL_TOTAL = 12;

const NUMBER_RE = /\d+(?:[.,]\d+)*/g;
const MARKER_TOKEN_RE = /\[\[[a-z][a-z0-9_]*\]\]/g;
const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+/g;
const CITATION_TAG_RE = /\[[A-Z]{1,2}\d*\]/g;
const SNAKE_CASE_RE = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g;
const ALNUM_ID_RE = /\b[A-Za-z]{1,6}\d+[A-Za-z0-9_-]*\b/g;
const BACKTICK_RE = /`[^`]+`/g;
const HANGUL_RUN_RE = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]+/g;
const SENTENCE_END_RE = /[.!?。！？]/g;

function matches(text: string, re: RegExp): string[] {
  const out = text.match(re);
  return out ? out.map((value) => value.trim()) : [];
}

function stripTrailingPunctuation(url: string): string {
  return url.replace(/[.,;:]+$/g, "");
}

export function extractNumbers(text: string): string[] {
  return matches(text, NUMBER_RE);
}

export function extractMarkerTokens(text: string): string[] {
  return matches(text, MARKER_TOKEN_RE);
}

export function extractUrls(text: string): string[] {
  return matches(text, URL_RE).map(stripTrailingPunctuation);
}

export function extractCitationTags(text: string): string[] {
  return matches(text, CITATION_TAG_RE);
}

/** Machine-contract code-like tokens: snake_case vocabulary values, ids with
 * embedded digits (KSIC codes, I1, U1) and backticked spans. */
export function extractContractTokens(text: string): string[] {
  return [...matches(text, SNAKE_CASE_RE), ...matches(text, ALNUM_ID_RE), ...matches(text, BACKTICK_RE)];
}

function sameMultiset(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((value, index) => value === sb[index]);
}

function sentenceCount(text: string): number {
  return matches(text, SENTENCE_END_RE).length;
}

function maxHangulRun(text: string): { maxRun: number; total: number } {
  const runs = text.match(HANGUL_RUN_RE) ?? [];
  let maxRun = 0;
  let total = 0;
  for (const run of runs) {
    maxRun = Math.max(maxRun, run.length);
    total += run.length;
  }
  return { maxRun, total };
}

/** Per-locale script plausibility limits (data, not a locale union/comparison). */
const SCRIPT_HANGUL_LIMITS: Readonly<Record<string, { maxRun: number; maxTotal: number }>> = {
  en: { maxRun: EN_MAX_HANGUL_RUN, maxTotal: EN_MAX_HANGUL_TOTAL },
};

function scriptPlausibilityViolations(path: string, text: string, locale: Locale): TranslationViolation[] {
  const out: TranslationViolation[] = [];
  const limit = SCRIPT_HANGUL_LIMITS[locale];
  if (limit) {
    const { maxRun, total } = maxHangulRun(text);
    if (maxRun > limit.maxRun || total > limit.maxTotal) {
      out.push({
        code: "script_plausibility",
        path,
        message: `target ${locale} text contains Hangul beyond the proper-noun threshold (run ${maxRun}, total ${total})`,
      });
    }
  }
  return out;
}

function addedTextViolations(path: string, source: string, target: string): TranslationViolation[] {
  const out: TranslationViolation[] = [];
  if (source.trim() !== "" && target.trim() === "") {
    out.push({ code: "empty", path, message: "target value is empty while the source value is not" });
    return out;
  }
  const maxLength = source.length * 3 + 120;
  if (target.length > maxLength) {
    out.push({
      code: "added_text",
      path,
      message: `target length ${target.length} exceeds the source-length allowance ${maxLength}`,
    });
  }
  const sourceSentences = sentenceCount(source);
  const targetSentences = sentenceCount(target);
  if (targetSentences > sourceSentences * 2 + 2) {
    out.push({
      code: "added_text",
      path,
      message: `target has ${targetSentences} sentence terminators vs ${sourceSentences} in the source`,
    });
  }
  return out;
}

function compareMultiset(
  path: string,
  source: string,
  target: string,
  code: TranslationViolationCode,
  label: string,
  extract: (text: string) => string[],
): TranslationViolation | null {
  const a = extract(source);
  const b = extract(target);
  if (sameMultiset(a, b)) return null;
  return { code, path, message: `${label} multiset differs (source ${a.length}, target ${b.length})` };
}

/** Validate a reply map against its source map. Pure; never throws on bad input. */
export function validateTranslation(args: ValidateTranslationArgs): ValidateTranslationResult {
  const { source, target, targetLocale } = args;
  const config = args.config ?? defaultLocaleConfig;
  const violations: TranslationViolation[] = [];
  if (!target || typeof target !== "object" || Array.isArray(target)) {
    return {
      ok: false,
      violations: [{ code: "invalid_json", message: "target reply is not a JSON object map" }],
    };
  }
  const record = target as Record<string, unknown>;
  const sourceKeys = Object.keys(source);
  const targetKeys = Object.keys(record);
  const missing = sourceKeys.filter((key) => !Object.hasOwn(record, key));
  const extra = targetKeys.filter((key) => !Object.hasOwn(source, key));
  if (missing.length > 0 || extra.length > 0) {
    violations.push({
      code: "key_set",
      message: `key set differs (missing ${missing.length}, extra ${extra.length})`,
    });
  }

  const normalized: Record<string, string> = {};
  for (const key of sourceKeys) {
    if (!Object.hasOwn(record, key)) continue;
    const value = record[key];
    if (typeof value !== "string") {
      violations.push({ code: "value_type", path: key, message: "target value is not a string" });
      continue;
    }
    normalized[key] = value;
    const sourceText = source[key];
    const checks: Array<TranslationViolation | null> = [
      compareMultiset(key, sourceText, value, "numbers", "number", extractNumbers),
      compareMultiset(key, sourceText, value, "markers", "marker token", extractMarkerTokens),
      compareMultiset(key, sourceText, value, "urls", "URL", extractUrls),
      compareMultiset(key, sourceText, value, "citations", "citation tag", extractCitationTags),
      compareMultiset(key, sourceText, value, "code_tokens", "contract code token", extractContractTokens),
    ];
    for (const check of checks) if (check) violations.push(check);
    violations.push(...addedTextViolations(key, sourceText, value));
    if (config.isLocale(targetLocale)) {
      violations.push(...scriptPlausibilityViolations(key, value, targetLocale));
    }
  }
  return { ok: violations.length === 0, violations: violations.slice(0, 50), target: normalized };
}
