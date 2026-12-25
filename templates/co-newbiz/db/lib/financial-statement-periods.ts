// @version 1.0.0
/**
 * Deterministic overseas period construction (design §4.4, OV-F-03).
 * Uses ONLY XBRL start/end values — never the DART calendar-year helpers.
 * 52/53-week fiscal years keep their actual calendar dates (364/371 days).
 */
export type PeriodKind = "instant" | "duration";
export type FiscalPeriodCode = "FY" | "Q1" | "Q2" | "Q3" | "Q4" | "H1" | "H2";
export type MdPeriodType = "date" | "month" | "quarter" | "year";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidIsoDate(value: string | null | undefined): value is string {
  if (typeof value !== "string") return false;
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function toUtcMs(iso: string): number {
  const m = ISO_DATE.exec(iso);
  if (!m) throw new Error(`invalid ISO date: ${iso}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Inclusive day count: days(end) - days(start) + 1. */
export function computeDurationDays(start: string, end: string): number {
  if (!isValidIsoDate(start) || !isValidIsoDate(end)) throw new Error("invalid period dates");
  const days = Math.floor((toUtcMs(end) - toUtcMs(start)) / 86_400_000) + 1;
  if (days <= 0) throw new Error("period end precedes start");
  return days;
}

export function addDaysIso(iso: string, days: number): string {
  const dt = new Date(toUtcMs(iso) + days * 86_400_000);
  return dt.toISOString().slice(0, 10);
}

export function normalizeFiscalPeriod(fp: string | null | undefined): FiscalPeriodCode | null {
  if (typeof fp !== "string") return null;
  const v = fp.trim().toUpperCase();
  return (["FY", "Q1", "Q2", "Q3", "Q4", "H1", "H2"] as const).includes(v as FiscalPeriodCode)
    ? (v as FiscalPeriodCode)
    : null;
}

/** Accepts `--MM-DD`, `MM-DD`, or a full date; returns `MM-DD` or null. */
export function normalizeFiscalYearEnd(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  let v = value.trim();
  if (v.startsWith("--")) v = v.slice(2);
  const m = /^(\d{2})-(\d{2})$/.exec(v);
  if (m) {
    const month = Number(m[1]);
    const day = Number(m[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return `${m[1]}-${m[2]}`;
    return null;
  }
  const full = /^\d{4}-(\d{2})-(\d{2})$/.exec(v);
  if (full) return `${full[1]}-${full[2]}`;
  return null;
}

export function deriveFiscalYear(periodEnd: string, fy?: number | null): number {
  if (typeof fy === "number" && Number.isInteger(fy) && fy > 0) return fy;
  return Number(periodEnd.slice(0, 4));
}

export interface PeriodClassification {
  periodType: MdPeriodType;
  isHalfYear: boolean;
  durationDays: number | null;
}

/**
 * duration_days 350–380 → year (52/53-week 364/371 included),
 * 80–100 → quarter, 170–190 → half-year (md_period has no 'half'; stored under
 * 'year' with fiscal_period H1/H2 and duration_days so consumers can exclude it),
 * instant → date.
 */
export function classifyPeriod(
  periodKind: PeriodKind,
  durationDays: number | null,
  fiscalPeriod?: FiscalPeriodCode | null,
): PeriodClassification {
  if (periodKind === "instant") {
    return { periodType: "date", isHalfYear: false, durationDays: null };
  }
  if (durationDays === null) throw new Error("duration period requires durationDays");
  if (durationDays >= 350 && durationDays <= 380) {
    return { periodType: "year", isHalfYear: false, durationDays };
  }
  if (durationDays >= 80 && durationDays <= 100) {
    if (fiscalPeriod === "H1" || fiscalPeriod === "H2") {
      return { periodType: "quarter", isHalfYear: true, durationDays };
    }
    return { periodType: "quarter", isHalfYear: false, durationDays };
  }
  if (durationDays >= 170 && durationDays <= 190) {
    return { periodType: "year", isHalfYear: true, durationDays };
  }
  if (durationDays > 190 && durationDays < 350) {
    // 9-month YTD (e.g. Q3 cumulative ~273 days) → quarter type for md_period.
    return { periodType: "quarter", isHalfYear: false, durationDays };
  }
  return { periodType: durationDays < 80 ? "month" : "year", isHalfYear: false, durationDays };
}

export interface PeriodSpec {
  periodKind: PeriodKind;
  periodStart: string;
  periodEnd: string;
  fiscalYear: number;
  fiscalPeriod?: FiscalPeriodCode | null;
  fiscalYearEnd?: string | null;
  durationDays?: number | null;
}

export interface CanonicalPeriod {
  id: string;
  periodType: MdPeriodType;
  startDate: string;
  endDate: string;
  fiscalYear: number;
  durationDays: number | null;
  fiscalPeriod: FiscalPeriodCode | null;
  fiscalYearEnd: string | null;
}

/** Canonical period key: `p_<period_type>_<start_date>_<end_date>` (§4.4). */
export function buildPeriodKey(periodType: MdPeriodType, startDate: string, endDate: string): string {
  return `p_${periodType}_${startDate}_${endDate}`;
}

export function buildCanonicalPeriod(spec: PeriodSpec): CanonicalPeriod {
  if (!isValidIsoDate(spec.periodStart) || !isValidIsoDate(spec.periodEnd)) {
    throw new Error("invalid period dates");
  }
  const durationDays =
    spec.periodKind === "instant" ? null : (spec.durationDays ?? computeDurationDays(spec.periodStart, spec.periodEnd));
  const fiscalPeriod = normalizeFiscalPeriod(spec.fiscalPeriod);
  const classification = classifyPeriod(spec.periodKind, durationDays, fiscalPeriod);
  const fiscalYearEnd = normalizeFiscalYearEnd(spec.fiscalYearEnd) ?? normalizeFiscalYearEnd(spec.periodEnd.slice(5));
  const fiscalYear = deriveFiscalYear(spec.periodEnd, spec.fiscalYear);
  return {
    id: buildPeriodKey(classification.periodType, spec.periodStart, spec.periodEnd),
    periodType: classification.periodType,
    startDate: spec.periodStart,
    endDate: spec.periodEnd,
    fiscalYear,
    durationDays,
    fiscalPeriod,
    fiscalYearEnd,
  };
}

/** Row shape for md_period (existing columns; fiscal_year_end lives on the fact row). */
export function toMdPeriodRow(p: CanonicalPeriod) {
  return {
    id: p.id,
    period_type: p.periodType,
    start_date: p.startDate,
    end_date: p.endDate,
    fiscal_year: p.fiscalYear,
  };
}

/** Two duration facts are the same period definition when start/end/duration match. */
export function samePeriodDefinition(
  a: { periodStart: string; periodEnd: string; durationDays: number | null },
  b: { periodStart: string; periodEnd: string; durationDays: number | null },
): boolean {
  return a.periodStart === b.periodStart && a.periodEnd === b.periodEnd && a.durationDays === b.durationDays;
}
