import { getRequestConfig } from "next-intl/server";
import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, defaultLocaleConfig, masterLocale } from "./config.ts";
import { createI18nErrorLogger } from "./diagnostics.ts";
import { negotiateLocale } from "./negotiate.ts";

type Messages = Record<string, unknown>;

/**
 * D2 fail-closed merge: the active locale's messages are laid over the ko
 * master catalog, so a key missing from the active catalog resolves to the
 * ko string — never to a raw key or an empty string. For a preview/fallback
 * chain (ja -> en -> ko) the registry fallback entries are merged in order so
 * a missing preview key falls back to en first, then ko.
 */
function isPlainObject(v: unknown): v is Messages {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function deepMerge(master: Messages, override: Messages): Messages {
  const out: Messages = { ...master };
  for (const [k, v] of Object.entries(override)) {
    const m = out[k];
    out[k] = isPlainObject(m) && isPlainObject(v) ? deepMerge(m, v) : v;
  }
  return out;
}

async function loadCatalog(locale: string): Promise<Messages> {
  try {
    const mod = (await import(`../locales/${locale}.json`)) as { default: Messages };
    return mod.default ?? {};
  } catch {
    // A preview locale may not have a catalog file yet; fall through to its
    // registry fallback chain (en -> ko).
    return {};
  }
}

export default getRequestConfig(async () => {
  // D3: cookie -> Accept-Language -> defaultLocale. No [locale] route segment;
  // every URL is unchanged. Negotiation itself is pure (i18n/negotiate.ts).
  const cookieValue = (await cookies()).get(LOCALE_COOKIE)?.value;
  const headerValue = (await headers()).get("accept-language");
  const locale = negotiateLocale({ cookie: cookieValue, acceptLanguage: headerValue });

  const config = defaultLocaleConfig;
  const chain: string[] = [];
  const add = (code: string | null | undefined): void => {
    if (typeof code !== "string" || !config.isLocale(code) || chain.includes(code)) return;
    chain.push(code);
  };
  add(locale);
  const entry = config.getLocaleEntry(locale);
  for (const fb of entry?.fallback ?? []) {
    const fbEntry = config.getLocaleEntry(fb);
    if (fbEntry && fbEntry.status === "active") add(fb);
  }
  add(defaultLocaleConfig.defaultLocale);
  add(masterLocale);

  // Merge lowest-precedence first (master/default -> fallbacks -> requested).
  let messages: Messages = {};
  for (const code of [...chain].reverse()) {
    messages = deepMerge(messages, await loadCatalog(code));
  }

  return {
    locale,
    messages,
    // The deep merge pre-fills every ko key, so MISSING_MESSAGE only fires
    // for keys absent from both catalogs — a bug, but never a render breaker.
    // Log one structured warning per key instead of swallowing it silently.
    onError: createI18nErrorLogger(locale),
    getMessageFallback({ namespace, key }: { namespace?: string; key: string }) {
      return [namespace, key].filter(Boolean).join(".");
    },
  };
});
