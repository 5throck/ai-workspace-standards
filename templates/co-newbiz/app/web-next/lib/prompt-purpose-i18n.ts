// Prompt-purpose display localization (ADR-0230 / design 2026-12-16-llm-output-locale
// §5.5 / §12 row 16). `prompts.json` purpose strings are the stable identity
// stored in llm_call_log.purpose and matched against PM_CATALOG — never
// rewrite them. The Flow Console renders the human-readable purpose through
// `promptPurposes.*` in the viewer locale, keyed by the raw purpose string.
import purposeMap from "./prompt-purpose-map.json";
import { catalogText } from "./localization/prose.ts";
import { defaultLocale, isLocale } from "../i18n/config.ts";

const PURPOSE_KEY_BY_PURPOSE = purposeMap as Record<string, string>;

/** Catalog key (`promptPurposes.<slug>`) for a catalog purpose string, or null when unmapped. */
export function promptPurposeKey(purpose: string | null | undefined): string | null {
  return purpose ? (PURPOSE_KEY_BY_PURPOSE[purpose] ?? null) : null;
}

/** Human-readable prompt purpose in the requested locale; unknown purposes pass through as stored. */
export function promptPurposeText(purpose: string | null | undefined, locale?: string | null): string {
  if (!purpose) return "";
  const key = PURPOSE_KEY_BY_PURPOSE[purpose];
  if (!key) return purpose;
  return catalogText(isLocale(locale) ? locale : defaultLocale, key);
}
