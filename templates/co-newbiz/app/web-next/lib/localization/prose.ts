// Deterministic-text code references (ADR-0230 / design 2026-12-16-llm-output-locale §8).
//
// Code-generated prose is persisted as `{ code, params }` (a ProseRef), never as
// localized prose. Catalogs under `payload.<stage>.*` own the text in every
// locale; UI components render with next-intl `t(code, params)` and non-UI
// consumers render server-side (see server-prose.ts).
//
// Legacy versions stored prose only. Fixed legacy constants are mapped to their
// codes at read time by an exact-match recognizer (design §8 "Legacy versions");
// parameterized legacy prose stays as stored and is listed in the manifest's
// legacyProseFields for the PR-10 backfill.
import ko from "../../locales/ko.json";
import en from "../../locales/en.json";
import ja from "../../locales/ja.json";
import { defaultLocale, defaultLocaleConfig, masterLocale } from "../../i18n/config.ts";
import legacyExact from "./legacy-prose.json";

export type ProseParam = string | number | boolean;
export type ProseParams = Record<string, ProseParam>;

/** A persisted reference to deterministic prose in the locale catalogs. */
export interface ProseRef {
  code: string;
  params: ProseParams;
}

/** New writes store ProseRef; legacy payloads may still hold the stored string. */
export type ProseValue = string | ProseRef;

export type ProseTranslator = (key: string, params?: Record<string, unknown>) => string;

/** Adapt a next-intl translator (root `useTranslations()` / `createTranslator`)
 * to the ProseTranslator shape without leaking its narrow value type. */
export function proseT(t: unknown): ProseTranslator {
  const fn = t as (key: string, values?: Record<string, unknown>) => string;
  return (key, params) => fn(key, params);
}

export interface LegacyProseEntry {
  text: string;
  code: string;
  params?: ProseParams;
}

type Catalog = Record<string, unknown>;
const CATALOGS: Record<string, Catalog> = {
  ko: ko as Catalog,
  en: en as Catalog,
  ja: ja as Catalog,
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** `{ code, params }` exactly (no extra keys) — payload objects such as
 * `degradation: { code, detail }` are not prose refs. */
export function isProseRef(v: unknown): v is ProseRef {
  if (!isPlainObject(v)) return false;
  const keys = Object.keys(v);
  if (keys.some((k) => k !== "code" && k !== "params")) return false;
  if (typeof v.code !== "string" || v.code.trim() === "") return false;
  return v.params === undefined || isPlainObject(v.params);
}

/** Build a persisted prose reference. */
export function prose(code: string, params: ProseParams = {}): ProseRef {
  return { code, params };
}

/** Look up a dotted catalog key along the registry chain (requested -> active
 * fallback entries -> default/master); preview partial values fall through. */
export function catalogMessage(locale: string, key: string): string | undefined {
  const chain: string[] = [];
  const add = (code: string | null | undefined): void => {
    if (typeof code === "string" && defaultLocaleConfig.isLocale(code) && !chain.includes(code)) chain.push(code);
  };
  add(locale);
  const entry = defaultLocaleConfig.getLocaleEntry(locale);
  for (const fb of entry?.fallback ?? []) {
    if (defaultLocaleConfig.isActiveLocale(fb)) add(fb);
  }
  add(defaultLocale);
  add(masterLocale);
  for (const code of chain) {
    const catalog = CATALOGS[code];
    if (!catalog) continue;
    let cur: unknown = catalog;
    for (const seg of key.split(".")) {
      if (!isPlainObject(cur)) {
        cur = undefined;
        break;
      }
      cur = cur[seg];
    }
    if (typeof cur === "string") return cur;
  }
  return undefined;
}

function formatSimplePlaceholders(template: string, params: ProseParams): string {
  return template.replace(/\{(\w+)\}/g, (_m, name: string) => {
    const v = params[name];
    return v === undefined ? _m : String(v);
  });
}

/** Tiny ICU subset for the pure legacy helpers: simple `{name}` and plural
 * blocks `{name, plural, =0 {..} other {..}}` with `#`. Full ICU rendering uses
 * next-intl in server-prose.ts and the UI translator. */
function formatTemplate(template: string, params: ProseParams): string {
  let out = "";
  let i = 0;
  while (i < template.length) {
    const open = template.indexOf("{", i);
    if (open === -1) {
      out += template.slice(i);
      break;
    }
    out += template.slice(i, open);
    let depth = 0;
    let close = open;
    for (; close < template.length; close++) {
      if (template[close] === "{") depth += 1;
      else if (template[close] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    if (close >= template.length) {
      out += template.slice(open);
      break;
    }
    const body = template.slice(open + 1, close);
    const plural = body.match(/^\s*(\w+)\s*,\s*plural\s*,([\s\S]*)$/);
    if (plural) {
      const name = plural[1];
      const branches = plural[2].trim();
      const value = Number(params[name] ?? 0);
      const branch = parseBranches(branches);
      const chosen =
        branch.get(`=${value}`) ?? (value === 1 ? branch.get("one") : undefined) ?? branch.get("other") ?? "";
      out += formatTemplate(chosen.replace(/#/g, String(value)), params);
    } else {
      const simple = body.match(/^\s*(\w+)\s*$/);
      if (simple) {
        const v = params[simple[1]];
        out += v === undefined ? `{${body}}` : String(v);
      } else {
        out += `{${body}}`;
      }
    }
    i = close + 1;
  }
  return out;
}

function parseBranches(src: string): Map<string, string> {
  const out = new Map<string, string>();
  let i = 0;
  while (i < src.length) {
    while (i < src.length && /\s/.test(src[i])) i++;
    if (i >= src.length) break;
    const keyStart = i;
    while (i < src.length && !/\s/.test(src[i]) && src[i] !== "{") i++;
    const key = src.slice(keyStart, i);
    while (i < src.length && /\s/.test(src[i])) i++;
    if (src[i] !== "{") break;
    let depth = 0;
    const start = i;
    for (; i < src.length; i++) {
      if (src[i] === "{") depth += 1;
      else if (src[i] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    out.set(key, src.slice(start + 1, i));
    i += 1;
  }
  return out;
}

/** Render catalog text directly in one locale without next-intl (legacy helper
 * compatibility and unit tests). Full UI/server rendering goes through
 * next-intl so plural/select ICU is handled by the library. */
export function catalogText(locale: string, code: string, params: ProseParams = {}): string {
  const template = catalogMessage(locale, code);
  if (template === undefined) return code;
  return formatTemplate(template.replace(/''/g, "'"), params);
}

/** Korean master-locale text for a catalog code — used only by legacy helper
 * functions that keep returning a string to old callers. New code paths store
 * the ProseRef instead. */
export function legacyKoText(code: string, params: ProseParams = {}): string {
  return catalogText("ko", code, params);
}

/** Exact-match recognizer for fixed legacy constants (design §8). */
export const LEGACY_PROSE_EXACT: readonly LegacyProseEntry[] = legacyExact as LegacyProseEntry[];

export function recognizeLegacyProse(text: string): ProseRef | null {
  if (typeof text !== "string" || text === "") return null;
  const hit = LEGACY_PROSE_EXACT.find((entry) => entry.text === text);
  return hit ? prose(hit.code, hit.params ?? {}) : null;
}

/** Render one ProseValue with a translator (UI `t`, test fake, or server
 * translator wrapper). Stored legacy fixed constants are recognized on read. */
export function renderProseValue(value: ProseValue | null | undefined, t: ProseTranslator): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") {
    const legacy = recognizeLegacyProse(value);
    return legacy ? t(legacy.code, legacy.params) : value;
  }
  if (isProseRef(value)) return t(value.code, value.params);
  return String(value);
}

export function renderProseList(
  values: ReadonlyArray<ProseValue> | null | undefined,
  t: ProseTranslator,
  separator = "",
): string {
  if (!Array.isArray(values)) return "";
  return values.map((v) => renderProseValue(v, t)).join(separator);
}

/** Render a step-summary record: LLM narrative plus its deterministic code
 * clauses as one space-separated string (new writes keep the clauses in
 * `summaryCodes`, never concatenated into the narrative field). */
export function renderSummaryValue(
  record: { summary?: string; summaryCodes?: ReadonlyArray<ProseValue> } | null | undefined,
  t: ProseTranslator,
): string {
  if (!record) return "";
  const base = (record.summary ?? "").trim();
  const codes = (record.summaryCodes ?? []).map((code) => renderProseValue(code, t).trim()).filter(Boolean);
  return [base, ...codes].filter(Boolean).join(" ");
}

/** Legacy payload readers help: a string field that is either a ProseRef
 * object or a stored string. */
export function readProseValue(raw: unknown): ProseValue {
  if (isProseRef(raw)) return raw;
  return typeof raw === "string" ? raw : "";
}

/** Parse a ProseRef encoded into a TEXT column (changelog / confidence_basis).
 * Legacy prose columns return null so readers fall back to the stored prose. */
export function parseStoredProseRef(raw: string | null | undefined): ProseRef | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (isProseRef(parsed)) return parsed;
    } catch {
      /* legacy prose that happens to start with "{" — not a prose ref */
    }
  }
  if (trimmed.startsWith("payload.")) return prose(trimmed, {});
  return recognizeLegacyProse(raw);
}

export function encodeProseRef(ref: ProseRef): string {
  return JSON.stringify(ref);
}
