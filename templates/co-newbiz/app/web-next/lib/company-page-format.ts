// @version 1.0.0
// Pure helpers for /companies/[companyId]: WACC reference value/date formatting
// and sync error/success guidance. No React, no Date parsing of as_of.

import { formatPct } from "./format.ts";
import { catalogText } from "./localization/prose.ts";

export interface SyncGuidance {
  title: string;
  hint: string;
}

function cp(locale: string, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale, `components.companyPageFormat.${suffix}`, params);
}

function guidance(locale: string, key: string): SyncGuidance {
  return { title: cp(locale, `error.${key}.title`), hint: cp(locale, `error.${key}.hint`) };
}

const BY_CODE_KEYS: Record<string, string> = {
  dart_not_configured: "dartNotConfigured",
  corp_code_unresolved: "corpCodeUnresolved",
  dart_retrieval_failed: "dartRetrievalFailed",
  company_not_found: "companyNotFound",
  forbidden: "forbidden",
  unauthorized: "unauthorized",
};

/** Map by envelope code first, then by message substring; append the server message. */
export function mapSyncError(status: number | null, code: string | null, message: string, locale = "ko"): string {
  const key = code ? BY_CODE_KEYS[code] : undefined;
  let g: SyncGuidance | undefined = key ? guidance(locale, key) : undefined;
  if (!g && /DART_HTML_BLOCKED/.test(message)) g = guidance(locale, "htmlBlocked");
  if (!g && /DART_RATE_LIMITED/.test(message)) g = guidance(locale, "rateLimited");
  if (!g && (status === 403 || status === 401)) g = guidance(locale, status === 403 ? "forbidden" : "unauthorized");
  if (!g && status === 404) g = guidance(locale, "companyNotFound");
  const detail = message ? cp(locale, "error.serverMessage", { message }) : "";
  return g ? `${g.title} — ${g.hint}${detail}` : cp(locale, "error.syncFailed", { detail });
}

export function syncSuccessMessage(s: { inserted: number; unchanged: number; years: number[] }, locale = "ko"): string {
  const yrs = s.years.length ? cp(locale, "success.years", { years: s.years.join(", ") }) : "";
  if (s.inserted === 0) {
    return cp(locale, "success.unchanged", { unchanged: s.unchanged, years: yrs });
  }
  return cp(locale, "success.inserted", { inserted: s.inserted, unchanged: s.unchanged, years: yrs });
}

/** ratio -> "2.85%"; multiple -> "0.85x"; null -> "N/A" (never 0). */
export function formatWaccValue(value: number | null, unit: "ratio" | "multiple"): string {
  if (value === null || !Number.isFinite(value)) return "N/A";
  return unit === "ratio" ? formatPct(value) : `${value.toFixed(2)}x`;
}

/** "2026-09" / "2026-09-30" -> "2026년 9월 기준"; "2025" -> "2025 회계연도 기준"; else raw. */
export function formatAsOfLabel(asOf: string | null, locale = "ko"): string | null {
  if (!asOf) return null;
  const m = /^(\d{4})-(\d{2})(?:-\d{2})?/.exec(asOf);
  if (m) return cp(locale, "asOf.yearMonth", { year: m[1], month: Number(m[2]) });
  if (/^\d{4}$/.test(asOf)) return cp(locale, "asOf.fiscalYear", { year: asOf });
  return cp(locale, "asOf.generic", { asOf });
}
