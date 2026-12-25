// Pure locale negotiation (ADR-0230 decision 4, design 2026-12-16-llm-output-locale §4.1;
// preview semantics ADR-0236 / design 2026-12-19-multilingual-coverage §4.1.1).
// Precedence: explicit -> cookie -> profile -> Accept-Language -> defaultLocale.
// next-intl's request config and route handlers both call this, so the order
// lives in one place.
//
// Preview vs active:
//   - explicit ?locale=/body locale and the NEXT_LOCALE cookie may name a
//     preview locale (review/QA access);
//   - Accept-Language and app_user.preferred_locale only resolve active locales;
//     a stored preview preferred_locale is treated as the default locale.

import { type Locale, type LocaleConfig, defaultLocaleConfig } from "./config.ts";

export interface NegotiateLocaleInput {
  /** Explicit `locale` in the body or query (API/MCP callers). */
  explicit?: string | null;
  /** `NEXT_LOCALE` cookie value. */
  cookie?: string | null;
  /** `app_user.preferred_locale` (stored profile). */
  profile?: string | null;
  /** `Accept-Language` header value. */
  acceptLanguage?: string | null;
}

/** Accept-Language with q-values, matched against the active locale set
 * (exact tag first, then language subtag). */
function negotiateAcceptLanguage(header: string, locales: readonly Locale[]): Locale | null {
  const entries = header
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      let q = 1;
      for (const p of params) {
        const m = p.trim().match(/^q=([^\s]+)$/);
        if (m) q = Number.parseFloat(m[1]);
      }
      return { tag: tag.trim(), q: Number.isFinite(q) ? q : 1 };
    })
    .filter((e) => e.tag.length > 0 && e.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of entries) {
    const exact = locales.find((l) => l.toLowerCase() === tag.toLowerCase());
    if (exact) return exact;
    const base = (tag.split("-")[0] ?? tag).toLowerCase();
    const byBase = locales.find((l) => l.toLowerCase() === base);
    if (byBase) return byBase;
  }
  return null;
}

type NegotiateConfig = Pick<
  LocaleConfig,
  "locales" | "activeLocales" | "defaultLocale" | "isLocale" | "getLocaleEntry"
>;

/** Resolves the requested locale from explicit, cookie, profile, Accept-Language
 * and finally the registry default. Unknown or retired codes are skipped; a
 * preview locale resolves only through explicit/cookie and is never negotiated
 * from Accept-Language or a stored profile. */
export function negotiateLocale(input: NegotiateLocaleInput, config: NegotiateConfig = defaultLocaleConfig): Locale {
  const { explicit, cookie, profile, acceptLanguage } = input;
  // Explicit request values and the reviewer-set cookie may select a preview locale.
  if (config.isLocale(explicit)) return explicit;
  if (config.isLocale(cookie)) return cookie;
  // Stored profile: active locales resolve; a stored preview locale is treated as
  // the default locale; unknown/retired values are skipped.
  if (typeof profile === "string") {
    const entry = config.getLocaleEntry(profile);
    if (entry?.status === "active") return profile;
    if (entry?.status === "preview") return config.defaultLocale;
  }
  if (acceptLanguage) {
    const negotiated = negotiateAcceptLanguage(acceptLanguage, config.activeLocales);
    if (negotiated) return negotiated;
  }
  return config.defaultLocale;
}
