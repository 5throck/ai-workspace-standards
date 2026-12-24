// Stage deterministic-prose helpers (ADR-0230 / design 2026-12-16-llm-output-locale
// §8, §12 rows 13-15). Code-built narrative prose for the S2-S5 route-level
// builders lives under `payload.s2.*` / `payload.s3.*` / `payload.s4.*` /
// `payload.s5.*` in the ko/en catalogs. Stored payload fields keep a ProseRef
// (`{ code, params }`); ephemeral response notes are rendered server-side in
// the request's output locale so no raw code object leaks.
import { defaultLocale, getLocaleEntry, isLocale, type Locale } from "../i18n/config.ts";
import { prose, type ProseParams, type ProseRef } from "./localization/prose.ts";
import { translateProseValue } from "./localization/server-prose.ts";

export type StageNamespace = "s1" | "s2" | "s3" | "s4" | "s5" | "s6" | "s7" | "s8" | "s9" | "s10" | "s11" | "s12";

/** Catalog key under `payload.<stage>.*`. */
export function stageCode(stage: StageNamespace, suffix: string): string {
  return `payload.${stage}.${suffix}`;
}

/** Persisted deterministic prose reference for a stage catalog entry. */
export function stageProse(stage: StageNamespace, suffix: string, params: ProseParams = {}): ProseRef {
  return prose(stageCode(stage, suffix), params);
}

/** Render a stage catalog entry server-side in one locale (default ko fallback). */
export function stageText(
  locale: string | null | undefined,
  stage: StageNamespace,
  suffix: string,
  params: ProseParams = {},
): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  return translateProseValue(stageProse(stage, suffix, params), loc);
}

/** Resolve a request/job output locale with the registry default fallback. */
export function resolveOutputLocale(locale: string | null | undefined): Locale {
  if (isLocale(locale)) return locale;
  return defaultLocale;
}

/** Output locale captured on a stored payload (`payload.meta.outputLocale`). */
export function payloadOutputLocale(payload: unknown): Locale | null {
  if (!payload || typeof payload !== "object") return null;
  const meta = (payload as { meta?: { outputLocale?: unknown } }).meta;
  const value = meta && typeof meta === "object" ? meta.outputLocale : undefined;
  if (typeof value === "string" && isLocale(value)) return value;
  if (typeof value === "string") {
    const entry = getLocaleEntry(value);
    return entry?.code ?? null;
  }
  return null;
}
