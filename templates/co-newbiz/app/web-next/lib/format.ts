/**
 * Shared formatting utilities for KRW-millions money fields (ADR-0061).
 * All monetary quantities in the system are INTEGER KRW millions; this
 * module renders them with explicit unit labels so the UI never shows a
 * bare number without context.
 *
 * Locale-aware helpers (design 2026-10-23-i18n-ui-adoption §3.4): every
 * helper takes an optional locale (default "ko") and renders through Intl
 * with the BCP 47 tag from i18n/config. The ko rendering of every helper is
 * byte-identical to the pre-centralization `toLocaleString("ko-KR", …)`
 * call sites — pinned by unit tests.
 */

import { defaultLocale, intlTag, isLocale } from "../i18n/config.ts";
import { catalogText } from "./localization/prose.ts";

export type { Locale } from "../i18n/config.ts";
import type { Locale } from "../i18n/config.ts";

/**
 * Locale inputs accept plain strings (next-intl's useLocale()/getLocale()
 * return string) and fail closed to the registry default locale for anything
 * outside the active set — same direction as request-time negotiation.
 */
function asLocale(locale: Locale | string): Locale {
  return isLocale(locale) ? locale : defaultLocale;
}

/** Thousand-grouped number (ko convention == the old `toLocaleString("ko-KR", opts)` sites). */
export function formatNumber(
  value: number,
  locale: Locale | string = "ko",
  opts: Intl.NumberFormatOptions = {},
): string {
  return new Intl.NumberFormat(intlTag(asLocale(locale)), opts).format(value);
}

/** Thousand-grouped whole number (rounding to Intl's default half-expand, like `maximumFractionDigits: 0`). */
export function formatInteger(value: number, locale: Locale | string = "ko"): string {
  return new Intl.NumberFormat(intlTag(asLocale(locale)), { maximumFractionDigits: 0 }).format(value);
}

/** Fixed-decimal number in the viewer's locale (e.g. formatFixed(1.5, 2, "ko") → "1.50"). */
export function formatFixed(
  value: number,
  decimals: number,
  locale: Locale | string = "ko",
  opts: Intl.NumberFormatOptions = {},
): string {
  return new Intl.NumberFormat(intlTag(asLocale(locale)), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    ...opts,
  }).format(value);
}

/** Locale currency amount via Intl currency style (never the browser default locale). */
export function formatCurrency(
  value: number,
  currency: string,
  locale: Locale | string = "ko",
  opts: Intl.NumberFormatOptions = {},
): string {
  return new Intl.NumberFormat(intlTag(asLocale(locale)), { style: "currency", currency, ...opts }).format(value);
}

/** Per-locale display-name collator (Intl.Collator on the registry's BCP 47 tag).
 * Cached per locale + options; id/key/date sorts stay on plain comparison. */
const COLLATOR_CACHE = new Map<string, Intl.Collator>();
export function localeCollator(locale: Locale | string = "ko", opts: Intl.CollatorOptions = {}): Intl.Collator {
  const tag = intlTag(asLocale(locale));
  const key = `${tag}|${JSON.stringify(opts)}`;
  let collator = COLLATOR_CACHE.get(key);
  if (!collator) {
    collator = new Intl.Collator(tag, opts);
    COLLATOR_CACHE.set(key, collator);
  }
  return collator;
}

/** Compare two user-visible strings with the viewer's locale collator. */
export function compareLocalizedText(
  a: string | null | undefined,
  b: string | null | undefined,
  locale: Locale | string = "ko",
  opts: Intl.CollatorOptions = {},
): number {
  return localeCollator(locale, opts).compare(a ?? "", b ?? "");
}

/**
 * Ratio (0.07) → percent string ("7%") via Intl percent style; the format
 * options apply to the scaled value, matching the old `(v * 100).toLocaleString(…) + "%"` sites.
 */
export function formatPercent(
  value: number,
  locale: Locale | string = "ko",
  opts: Intl.NumberFormatOptions = {},
): string {
  return new Intl.NumberFormat(intlTag(asLocale(locale)), { style: "percent", ...opts }).format(value);
}

/**
 * Percentage precision — the project display standard (user decision, 2026-12-14):
 * EVERY percentage shows TWO decimals. A CAGR, a growth rate, a region weight, a
 * segment mix, a market share or 점유율, a gap percentage, a "%p" deviation, a
 * calibration percentage, a scenario band, the correction preview and the change
 * history, the propagation panel pairs, a growth chart's axis ticks and its
 * tooltips — all of them, from this one constant.
 *
 * Why one number: one stored quantity can appear as a rate on one screen and as a
 * comparison on another, and two precisions for it make two views of the same
 * number look like different numbers. Two decimals also keep the digit a reader
 * needs — a region share's second decimal is where two regions stop looking
 * identical, and a CAGR's is often the difference between two tabs' figures — so
 * no display earns a per-surface exception.
 *
 * So percentages NEVER use an inline `toFixed`: call `formatPct` (or `pctPoints`
 * for a "%p" difference, which carries the same precision and only changes the
 * suffix). No caller passes its own precision — the constant below is the only
 * place it lives, so changing it moves the whole product together.
 */
export const PCT_DECIMALS = 2;

/** What a null / non-finite percentage renders as. */
export const PCT_EMPTY = "—";

export interface PctFormatOptions {
  /** "ratio" scales ×100 (0.0584 → "5.84%"); "percent" formats as given (5.84 → "5.84%"). */
  unit?: "ratio" | "percent";
  /** Prefix "+" on positive values (for signed differences). Zero stays unsigned. */
  signed?: boolean;
  /** Suffix: "%" (default for a rate or share), "%p" for percentage points, "" when the catalog owns the unit. */
  suffix?: "%" | "%p" | "";
  /** Viewer/request locale (default "ko"); decimal separator and digits use that locale's Intl number format. */
  locale?: Locale | string;
}

/**
 * Fixed-decimal percentage — the ONE helper behind every percentage the product
 * shows. Null, undefined, NaN and ±Infinity render as PCT_EMPTY instead of
 * "NaN%"; a value that rounds to zero renders "0.00%", never "-0.00%".
 *
 * `unit` exists because stored data carries two conventions: computed ratios
 * (weights, mixes, CAGR bases, scenario bands) are FRACTIONS (0.0584), while
 * most stored `*_pct` fields are already percentages (5.84). Mixing them up
 * prints 0.06% or 584.00%, so the caller states which it holds.
 *
 * `suffix` distinguishes what the number IS, not how precise it is: "%" for a
 * rate or share, "%p" for the difference between two percentages (prefer
 * `pctPoints`), "" when a catalog sentence already carries the unit.
 */
export function formatPct(value: number | null | undefined, opts: PctFormatOptions = {}): string {
  const { unit = "ratio", signed = false, suffix = "%", locale = "ko" } = opts;
  if (value === null || value === undefined || !Number.isFinite(value)) return PCT_EMPTY;
  const scaled = unit === "ratio" ? value * 100 : value;
  // Intl owns the rounding and the locale's decimal separator, so a raw binary
  // float (5.839999999999999) never reaches the string. A value that rounds to
  // zero is normalised away from "-0.00" — a negative sign on a zero measurement
  // reads as a real negative. Grouping stays off: percentages are short and the
  // pre-locale toFixed rendering had no thousands separator.
  const halfUnit = 0.5 * 10 ** -PCT_DECIMALS;
  const normalized = Math.abs(scaled) < halfUnit ? 0 : scaled;
  const body = new Intl.NumberFormat(intlTag(asLocale(locale)), {
    minimumFractionDigits: PCT_DECIMALS,
    maximumFractionDigits: PCT_DECIMALS,
    useGrouping: false,
  }).format(normalized);
  return `${signed && normalized > 0 ? "+" : ""}${body}${suffix}`;
}

/**
 * Percentage POINTS ("%p") — the difference between two percentages. Same
 * precision as `formatPct` (PCT_DECIMALS); only the suffix differs.
 */
export function pctPoints(value: number | null | undefined, opts: Omit<PctFormatOptions, "suffix"> = {}): string {
  return formatPct(value, { ...opts, suffix: "%p" });
}

function parseIso(iso: string | number | Date): Date | null {
  const d = iso instanceof Date ? iso : new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Locale date ("2026. 10. 23." for ko). An unparseable input renders as-is. */
export function formatDate(iso: string | number | Date, locale: Locale | string = "ko"): string {
  const d = parseIso(iso);
  return d ? new Intl.DateTimeFormat(intlTag(asLocale(locale)), { dateStyle: "medium" }).format(d) : String(iso);
}

/** Locale date+time, default Intl style — byte-identical to the old `new Date(iso).toLocaleString(locale)` sites. */
export function formatDateTime(iso: string | number | Date, locale: Locale | string = "ko"): string {
  const d = parseIso(iso);
  return d ? new Intl.DateTimeFormat(intlTag(asLocale(locale))).format(d) : String(iso);
}

/**
 * Locale date + 24h time to the minute ("2026. 11. 20. 21:25" for ko) — for records whose clock time
 * matters (e.g. when a committee was convened). Rendered in the viewer's time zone, or `timeZone` when
 * given (server-rendered text pins Asia/Seoul). An unparseable
 * input renders as-is. (`formatDateTime` above renders the date only.)
 */
export function formatDateTimeHm(
  iso: string | number | Date,
  locale: Locale | string = "ko",
  timeZone?: string,
): string {
  const d = parseIso(iso);
  if (!d) return String(iso);
  const loc = asLocale(locale);
  const fmt = new Intl.DateTimeFormat(intlTag(loc), {
    ...(timeZone ? { timeZone } : {}),
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  // Bun 1.5 on Linux renders the ko pattern with "/" date separators; assemble
  // the documented Korean form from formatToParts so every runtime matches it.
  if (intlTag(loc).toLowerCase().startsWith("ko")) {
    const part = (type: Intl.DateTimeFormatPartTypes) => fmt.formatToParts(d).find((p) => p.type === type)?.value ?? "";
    return `${part("year")}. ${part("month")}. ${part("day")}. ${part("hour")}:${part("minute")}`;
  }
  return fmt.format(d);
}

/** Unit label for raw KRW-millions columns (npv_krw_m etc.); put it in the column header. */
export const KRW_MILLIONS_UNIT = catalogText("ko", "components.format.krwMillionsUnit");

const KRW_MILLIONS_UNITS: Record<Locale, string> = {
  ko: catalogText("ko", "components.format.krwMillionsUnit"),
  en: "KRW millions",
};

/** Localized unit label for KRW-millions columns (ko value == KRW_MILLIONS_UNIT). */
export function krwMillionsUnit(locale: Locale | string = "ko"): string {
  return KRW_MILLIONS_UNITS[asLocale(locale)];
}

/** Format a KRW-millions integer for display: ko keeps the 조/억/백만 convention
 * (15,000 → "150억"); en uses compact notation ("KRW 1.2B" / "KRW 340M" / "KRW 5.0M"). */
export function formatKrwMillions(value: number | null | undefined, locale: Locale | string = "ko"): string {
  if (value === null || value === undefined) return "-";
  if (intlTag(asLocale(locale)).toLowerCase().startsWith("ko")) {
    if (value === 0) return "0 백만원";
    const abs = Math.abs(value);
    if (abs >= 10_000) return `${formatNumber(value / 10_000, "ko")}조`;
    if (abs >= 100) return `${formatNumber(value / 100, "ko")}억`;
    return `${formatNumber(value, "ko")}백만`;
  }
  if (value === 0) return "KRW 0M";
  // Compact magnitude of the underlying KRW amount; two significant digits,
  // with a lone-digit mantissa padded to one decimal ("5M" → "5.0M").
  const compact = new Intl.NumberFormat(intlTag(asLocale(locale)), {
    notation: "compact",
    maximumSignificantDigits: 2,
  }).format(value * 1_000_000);
  return `KRW ${compact.replace(/^(-?\d)([A-Za-z]*)$/, "$1.0$2")}`;
}

/**
 * Format a basis-point value (e.g. run_rate_bp 9200 → "92.00%").
 * Basis points are hundredths of a percent, so the value is a percent already
 * scaled — `unit: "percent"` after the /100, never `ratio`.
 */
export function formatBp(value: number | null | undefined, locale: Locale | string = "ko"): string {
  if (value === null || value === undefined) return PCT_EMPTY;
  return formatPct(value / 100, { unit: "percent", locale });
}

/** Full-precision KRW-millions number for table cells whose header carries KRW_MILLIONS_UNIT. */
export function formatKrwMillionsPlain(value: number, locale: Locale | string = "ko"): string {
  return formatNumber(Math.round(value), asLocale(locale));
}
