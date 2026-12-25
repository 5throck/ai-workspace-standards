// Output-locale capture helpers (ADR-0230, design 2026-12-16-llm-output-locale §4.2).
//
// Background / detached work captures the requester's locale at request or
// enqueue time; workers never guess. When there is no requester (scheduled /
// catch-up runs), the refreshed artifact's previous source locale is reused if
// it is still supported, otherwise the registry default.
import type { Database } from "bun:sqlite";
import { defaultLocale, isLocale, type Locale } from "../i18n/config.ts";

/** Returns the value when it is a resolvable locale code (active or preview), else null. */
export function normalizeOutputLocale(value: unknown): Locale | null {
  return isLocale(value) ? value : null;
}

/** Scheduled / catch-up rule (§4.2): previous source locale when still
 * supported, else `defaultLocale` (ko today, per ADR-0184 D2 / Q7). */
export function scheduledOutputLocale(previousSourceLocale?: string | null): Locale {
  return isLocale(previousSourceLocale) ? previousSourceLocale : defaultLocale;
}

/** Previous source locale stored on an S1 analysis row (its output_locale).
 * Missing column / missing row resolve to null so the caller can apply the
 * scheduled-run fallback. */
export function analysisStoredOutputLocale(db: Database, analysisId: string): string | null {
  try {
    const row = db.query("SELECT output_locale FROM market_sizing_analysis WHERE id = ?").get(analysisId) as
      | { output_locale?: string | null }
      | undefined;
    return row?.output_locale ?? null;
  } catch {
    return null;
  }
}
