// Server-side deterministic-prose rendering (design §8 read path): non-UI
// consumers (MCP responses, report composer, API projections) render ProseRef
// codes with next-intl `createTranslator` in the viewer/user locale so no raw
// code object leaks.
import { createTranslator } from "next-intl";
import ko from "../../locales/ko.json";
import en from "../../locales/en.json";
import ja from "../../locales/ja.json";
import { defaultLocale, defaultLocaleConfig, isLocale, masterLocale, type Locale } from "../../i18n/config.ts";
import {
  isProseRef,
  parseStoredProseRef,
  recognizeLegacyProse,
  renderProseValue,
  type ProseRef,
  type ProseTranslator,
  type ProseValue,
} from "./prose.ts";

type Messages = Record<string, unknown>;
const CATALOGS: Record<string, Messages> = {
  ko: ko as Messages,
  en: en as Messages,
  ja: ja as Messages,
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Fail-closed merge (same as i18n/request.ts): the active locale is laid over
 * the ko master so a missing key resolves to the ko string, never a raw key. */
function deepMerge(master: Messages, override: Messages): Messages {
  const out: Messages = { ...master };
  for (const [k, v] of Object.entries(override)) {
    const m = out[k];
    out[k] = isPlainObject(m) && isPlainObject(v) ? deepMerge(m, v) : v;
  }
  return out;
}

const translatorCache = new Map<string, ProseTranslator>();

export function resolveProseLocale(locale?: string | null): Locale {
  return isLocale(locale) ? locale : defaultLocale;
}

export function createProseTranslator(locale?: string | null): ProseTranslator {
  const loc = resolveProseLocale(locale);
  const cached = translatorCache.get(loc);
  if (cached) return cached;
  // Registry fallback chain (requested -> active fallbacks -> default/master),
  // so a partial preview catalog resolves each missing key from en then ko.
  const chain: string[] = [];
  const add = (code: string | null | undefined): void => {
    if (typeof code === "string" && defaultLocaleConfig.isLocale(code) && !chain.includes(code)) chain.push(code);
  };
  add(loc);
  const entry = defaultLocaleConfig.getLocaleEntry(loc);
  for (const fb of entry?.fallback ?? []) {
    if (defaultLocaleConfig.isActiveLocale(fb)) add(fb);
  }
  add(defaultLocale);
  add(masterLocale);
  let messages: Messages = {};
  for (const code of [...chain].reverse()) {
    const catalog = CATALOGS[code];
    if (catalog) messages = deepMerge(messages, catalog);
  }
  const t = createTranslator({ locale: loc, messages }) as unknown as (
    key: string,
    params?: Record<string, unknown>,
  ) => string;
  const translator: ProseTranslator = (key, params) => {
    try {
      return t(key, params);
    } catch {
      return key;
    }
  };
  translatorCache.set(loc, translator);
  return translator;
}

/** Render one ProseValue server-side in a locale. Marker tokens in rendered
 * catalog prose or narrative become their localized catalog label (plain text). */
export function translateProseValue(value: ProseValue | null | undefined, locale?: string | null): string {
  if (value === null || value === undefined) return "";
  return renderMarkerTokensPlain(renderProseValue(value, createProseTranslator(locale)), locale);
}

/** Render a ProseRef server-side. */
export function translateProseRef(ref: ProseRef, locale?: string | null): string {
  return renderMarkerTokensPlain(createProseTranslator(locale)(ref.code, ref.params), locale);
}

/** Recursively replace ProseRef objects (and fixed legacy constants held as
 * strings) in a response copy. The stored payload is never mutated. Used at
 * server output boundaries (MCP / API) so raw code objects never leak. Marker
 * tokens in any rendered string become their localized catalog label. */
export function localizeProseDeep<T>(value: T, locale?: string | null): T {
  const t = createProseTranslator(locale);
  const walk = (v: unknown): unknown => {
    if (isProseRef(v)) return renderMarkerTokensPlain(t(v.code, v.params), locale);
    if (typeof v === "string") {
      const legacy = recognizeLegacyProse(v);
      return renderMarkerTokensPlain(legacy ? t(legacy.code, legacy.params) : v, locale);
    }
    if (Array.isArray(v)) return v.map(walk);
    if (isPlainObject(v)) {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v)) out[k] = walk(val);
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

/** Render a TEXT column that may carry a JSON-encoded ProseRef (changelog /
 * confidence_basis) or a legacy prose value. */
export function translateStoredColumn(raw: string | null | undefined, locale?: string | null): string | null {
  if (raw === null || raw === undefined) return null;
  const ref = parseStoredProseRef(raw);
  if (ref) return renderMarkerTokensPlain(createProseTranslator(locale)(ref.code, ref.params), locale);
  return renderMarkerTokensPlain(raw, locale);
}

const MARKER_CODES = ["needs_verification", "estimate_needs_verification", "insufficient_evidence"] as const;

function markerSpellings(): { re: RegExp; codeOf: Map<string, (typeof MARKER_CODES)[number]> } {
  const codeOf = new Map<string, (typeof MARKER_CODES)[number]>();
  for (const code of MARKER_CODES) {
    codeOf.set(`[[${code}]]`, code);
    for (const catalog of Object.values(CATALOGS)) {
      const common = catalog.common;
      const markers =
        isPlainObject(common) && isPlainObject(common.markers)
          ? (common.markers as Record<string, unknown>)
          : undefined;
      const label = markers?.[code];
      if (typeof label === "string" && label.trim() !== "") codeOf.set(label, code);
    }
  }
  const spellings = [...codeOf.keys()].sort((a, b) => b.length - a.length);
  const escaped = spellings.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return { re: new RegExp(escaped.join("|"), "g"), codeOf };
}

let markerMatcherCache: { re: RegExp; codeOf: Map<string, (typeof MARKER_CODES)[number]> } | null = null;
function cachedMarkerSpellings() {
  if (!markerMatcherCache) markerMatcherCache = markerSpellings();
  return markerMatcherCache;
}

/** Server-side pseudolocale-safe marker render: marker tokens / legacy marker
 * text in narrative strings are rendered as their catalog label (plain text) so
 * MCP output never exposes a raw token. UI chips use lib/markers.ts. */
export function renderMarkerTokensPlain(text: string, locale?: string | null): string {
  if (typeof text !== "string" || text === "") return text;
  const t = createProseTranslator(locale);
  const { re, codeOf } = cachedMarkerSpellings();
  re.lastIndex = 0;
  return text.replace(re, (match) => {
    const code = codeOf.get(match);
    return code ? t(`common.markers.${code}`) : match;
  });
}

export function renderProseListServer(
  values: ReadonlyArray<ProseValue> | null | undefined,
  locale?: string | null,
  separator = "",
): string {
  if (!Array.isArray(values)) return "";
  return values.map((v) => translateProseValue(v, locale)).join(separator);
}
