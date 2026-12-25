// @version 1.0.0
/**
 * Notification locale resolution and message lookup (ADR-0230 / design
 * 2026-12-16-llm-output-locale §4.2, §8; Q7 default ko).
 *
 * Recipient locale comes from `app_user.preferred_locale` (persisted server-side
 * by PUT /api/me/preferences), validated against the locale registry SSOT
 * `app/web-next/i18n/locales.json`; missing/unknown/retired values fall back to
 * the registry defaultLocale (ko). Jobs never read the browser cookie.
 *
 * Layering: db/lib does not import app/web-next/lib or scripts/. This module
 * imports the registry and the shared locale JSON catalogs as data only, so
 * the same catalogs keep ko/en parity under tests/unit/i18n-parity.test.ts.
 */
import registryJson from "../../../app/web-next/i18n/locales.json";
import { defaultLocaleConfig } from "../../../app/web-next/i18n/config.ts";
import koCatalog from "../../../app/web-next/locales/ko.json";
import enCatalog from "../../../app/web-next/locales/en.json";

type Catalog = Record<string, unknown>;

export interface NotifyLocaleRegistryEntry {
  code: string;
  status?: string;
  fallback?: string[];
}

export interface NotifyLocaleRegistry {
  defaultLocale?: string;
  locales?: NotifyLocaleRegistryEntry[];
}

const REGISTRY = registryJson as unknown as NotifyLocaleRegistry;
// Static catalog map (bundled JSON): every shipped catalog is imported here;
// the registry validates which codes are selectable. Adding a locale imports
// its catalog here alongside the registry entry + catalog file.
const CATALOGS: Record<string, Catalog> = {
  ko: koCatalog as Catalog,
  en: enCatalog as Catalog,
};
const FALLBACK_CATALOG: Catalog =
  CATALOGS[defaultLocaleConfig.defaultLocale] ?? CATALOGS[defaultLocaleConfig.masterLocale] ?? {};

/** Q7: callers with no preference (or an invalid one) use the registry default (ko). */
export function defaultNotifyLocale(registry: NotifyLocaleRegistry = REGISTRY): string {
  return typeof registry.defaultLocale === "string" && registry.defaultLocale !== ""
    ? registry.defaultLocale
    : defaultLocaleConfig.defaultLocale;
}

/** Validate a stored/requested locale against the registry; retired or unknown
 * values fall back to the registry default (ko). */
export function resolveNotifyLocale(locale: unknown, registry: NotifyLocaleRegistry = REGISTRY): string {
  const fallback = defaultNotifyLocale(registry);
  if (typeof locale !== "string" || locale === "") return fallback;
  const entry = (registry.locales ?? []).find((item) => item.code === locale);
  if (!entry || entry.status === "retired") return fallback;
  return entry.code;
}

function catalogFor(locale: string, registry: NotifyLocaleRegistry = REGISTRY): Catalog {
  const byCode = new Map((registry.locales ?? []).map((entry) => [entry.code, entry]));
  const fallback = defaultNotifyLocale(registry);
  const seen = new Set<string>();
  let current: string | null = locale;
  while (current && !seen.has(current)) {
    seen.add(current);
    if (CATALOGS[current]) return CATALOGS[current] as Catalog;
    const entry = byCode.get(current);
    const next: string | null =
      entry?.fallback?.find((code) => !seen.has(code)) ?? (current === fallback ? null : fallback);
    current = next;
  }
  return (CATALOGS[fallback] ?? FALLBACK_CATALOG) as Catalog;
}

function lookup(catalog: Catalog, key: string): string | undefined {
  let current: unknown = catalog;
  for (const segment of key.split(".")) {
    if (current === null || typeof current !== "object" || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return typeof current === "string" ? current : undefined;
}

/** Fill `{name}` placeholders with string/number params. Simple interpolation
 * (no ICU) keeps this module usable from db/lib and CLI jobs without next-intl. */
export function formatNotifyMessage(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (_match, name: string) =>
    params[name] === undefined ? "" : String(params[name]),
  );
}

/** Resolve a dotted catalog key in the requested locale, falling back along
 * the registry chain and then to the master catalog; missing keys return the
 * key itself (never throw inside an email send). */
export function notifyMessage(
  locale: string | null | undefined,
  key: string,
  params: Record<string, string | number> = {},
  registry: NotifyLocaleRegistry = REGISTRY,
): string {
  const resolved = resolveNotifyLocale(locale, registry);
  const template =
    lookup(catalogFor(resolved, registry), key) ??
    lookup(catalogFor(defaultNotifyLocale(registry), registry), key) ??
    key;
  return formatNotifyMessage(template, params);
}

export type NotifySeverity = "opportunity" | "warning" | "urgent" | "info" | "ops";

/** Severity label from the catalog; unknown values pass through as raw codes. */
export function notifySeverityLabel(
  severity: string,
  locale: string | null | undefined,
  registry: NotifyLocaleRegistry = REGISTRY,
): string {
  if (!severity) return severity;
  const key = `notifications.severity.${severity}`;
  const label = notifyMessage(locale, key, {}, registry);
  return label === key ? severity : label;
}

/** Read `app_user.preferred_locale` and resolve it (missing column/user/error
 * and invalid or retired values all fall back to the default ko). */
export function resolveRecipientLocale(db: any, userId: string | null | undefined): string {
  if (!userId) return defaultNotifyLocale();
  try {
    const row = db.query("SELECT preferred_locale FROM app_user WHERE user_id = ?").get(userId) as
      | { preferred_locale?: string | null }
      | undefined;
    return resolveNotifyLocale(row?.preferred_locale);
  } catch {
    return defaultNotifyLocale();
  }
}
