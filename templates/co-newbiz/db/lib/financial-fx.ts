// @version 1.0.0
/**
 * Single FX conversion entrance for overseas statement facts (design
 * 2026-12-15-overseas-financial-sourcing §6, OV-F-07).
 *
 * No conversion-time rate is invented. A conversion requires a RECORDED rate
 * (entry_market_fx, fx_rate_snapshot, an explicit recorded-rate list, or a
 * market-observation series) plus an as-of date. When either is missing the
 * helper refuses with FX_RATE_MISSING — callers never fabricate KRW figures.
 */
import type { Database } from "bun:sqlite";

export interface RecordedFxRate {
  currency: string;
  /** KRW per 1 unit of `currency` (the workspace's entry_market_fx / snapshot convention). */
  rate: number;
  rateDate: string;
  sourceSeriesId: string;
}

export interface ConvertStatementAmountInput {
  amount: number;
  fromCurrency: string;
  toCurrency: string;
  /** Required as-of date (ISO date or datetime). Missing -> FX_RATE_MISSING. */
  asOfDate?: string | null;
  db?: Database;
  opportunityId?: string;
  runId?: string;
  seriesId?: string;
  rateType?: string;
  /** Explicit recorded rates (useful for pure callers/tests). */
  rates?: RecordedFxRate[];
}

export type ConvertStatementAmountResult =
  | {
      ok: true;
      amount: number;
      rate: number;
      rateDate: string;
      sourceSeriesId: string;
      fromCurrency: string;
      toCurrency: string;
    }
  | { ok: false; reasonCode: "FX_RATE_MISSING"; detail: string };

function normalizeCurrency(value: string): string {
  return value.trim().toUpperCase();
}

function isValidRate(rate: unknown): rate is number {
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0 && rate <= 1_000_000;
}

function validAsOf(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return Number.isNaN(Date.parse(trimmed)) ? null : trimmed;
}

function datePart(value: string): string {
  return value.slice(0, 10);
}

function latestRateAtOrBefore(candidates: RecordedFxRate[], currency: string, asOfMs: number): RecordedFxRate | null {
  let best: RecordedFxRate | null = null;
  for (const c of candidates) {
    if (normalizeCurrency(c.currency) !== currency) continue;
    if (!isValidRate(c.rate)) continue;
    const ms = Date.parse(c.rateDate);
    if (Number.isNaN(ms) || ms > asOfMs) continue;
    if (!best || ms > Date.parse(best.rateDate)) best = c;
  }
  return best;
}

function addIfValid(list: RecordedFxRate[], row: RecordedFxRate): void {
  if (isValidRate(row.rate) && row.rateDate) list.push(row);
}

function collectRecordedRates(input: ConvertStatementAmountInput): RecordedFxRate[] {
  const out: RecordedFxRate[] = [];
  for (const r of input.rates ?? []) {
    addIfValid(out, {
      currency: normalizeCurrency(r.currency),
      rate: r.rate,
      rateDate: r.rateDate,
      sourceSeriesId: r.sourceSeriesId,
    });
  }
  const db = input.db;
  if (!db) return out;

  if (input.runId) {
    try {
      const rows = db
        .query(
          "SELECT currency, rate, rate_type, source, source_ref, captured_at FROM fx_rate_snapshot WHERE run_id = ?",
        )
        .all(input.runId) as Array<{
        currency: string;
        rate: number;
        rate_type: string;
        source: string;
        source_ref: string | null;
        captured_at: string;
      }>;
      for (const r of rows) {
        if (input.rateType && r.rate_type !== input.rateType) continue;
        addIfValid(out, {
          currency: normalizeCurrency(r.currency),
          rate: r.rate,
          rateDate: r.captured_at,
          sourceSeriesId: r.source_ref ?? r.source,
        });
      }
    } catch {
      /* table absent on older DBs — stay precise */
    }
  }

  if (input.opportunityId) {
    try {
      const rows = db
        .query(
          `SELECT f.id, f.currency, f.rate, f.set_at
             FROM entry_market_fx f
             JOIN entry_market em ON em.id = f.entry_market_id
            WHERE em.opportunity_id = ?`,
        )
        .all(input.opportunityId) as Array<{ id: string; currency: string; rate: number; set_at: string }>;
      for (const r of rows) {
        addIfValid(out, {
          currency: normalizeCurrency(r.currency),
          rate: r.rate,
          rateDate: r.set_at,
          sourceSeriesId: `entry_market_fx:${r.id}`,
        });
      }
    } catch {
      /* ignore */
    }
  }

  if (input.seriesId) {
    try {
      const rows = db
        .query(
          `SELECT o.value AS rate, p.start_date, p.end_date
             FROM fact_market_observation o
             JOIN md_period p ON p.id = o.period_id
            WHERE o.series_id = ?
              AND o.revision_no = (SELECT MAX(o2.revision_no) FROM fact_market_observation o2
                                   WHERE o2.series_id = o.series_id AND o2.period_id = o.period_id)
            ORDER BY p.end_date DESC`,
        )
        .all(input.seriesId) as Array<{ rate: number; start_date: string; end_date: string }>;
      for (const r of rows) {
        addIfValid(out, {
          currency: normalizeCurrency(input.fromCurrency),
          rate: r.rate,
          rateDate: r.end_date,
          sourceSeriesId: input.seriesId,
        });
      }
    } catch {
      /* ignore */
    }
  }

  // Fallback: the workspace's recorded rates, when no narrower scope was given.
  if (!input.runId && !input.opportunityId) {
    try {
      const snapshots = db
        .query("SELECT currency, rate, source, source_ref, captured_at FROM fx_rate_snapshot ORDER BY captured_at DESC")
        .all() as Array<{
        currency: string;
        rate: number;
        source: string;
        source_ref: string | null;
        captured_at: string;
      }>;
      for (const r of snapshots) {
        addIfValid(out, {
          currency: normalizeCurrency(r.currency),
          rate: r.rate,
          rateDate: r.captured_at,
          sourceSeriesId: r.source_ref ?? `fx_rate_snapshot:${r.source}`,
        });
      }
    } catch {
      /* ignore */
    }
    try {
      const fxRows = db
        .query("SELECT id, currency, rate, set_at FROM entry_market_fx ORDER BY set_at DESC")
        .all() as Array<{ id: string; currency: string; rate: number; set_at: string }>;
      for (const r of fxRows) {
        addIfValid(out, {
          currency: normalizeCurrency(r.currency),
          rate: r.rate,
          rateDate: r.set_at,
          sourceSeriesId: `entry_market_fx:${r.id}`,
        });
      }
    } catch {
      /* ignore */
    }
  }
  return out;
}

/**
 * Convert a statement amount between currencies using ONLY a recorded rate and
 * an as-of date. Same-currency conversion still requires the as-of date.
 */
export function convertStatementAmount(input: ConvertStatementAmountInput): ConvertStatementAmountResult {
  const from = normalizeCurrency(input.fromCurrency ?? "");
  const to = normalizeCurrency(input.toCurrency ?? "");
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
    return { ok: false, reasonCode: "FX_RATE_MISSING", detail: "invalid currency code" };
  }
  if (!Number.isFinite(input.amount)) {
    return { ok: false, reasonCode: "FX_RATE_MISSING", detail: "invalid amount" };
  }
  const asOf = validAsOf(input.asOfDate);
  if (!asOf) {
    return { ok: false, reasonCode: "FX_RATE_MISSING", detail: "as-of date is required for conversion" };
  }
  if (from === to) {
    return {
      ok: true,
      amount: input.amount,
      rate: 1,
      rateDate: asOf,
      sourceSeriesId: "identity",
      fromCurrency: from,
      toCurrency: to,
    };
  }

  const asOfMs = Date.parse(asOf);
  const recorded = collectRecordedRates(input);
  const resolveToKrw = (currency: string, preferInputRate?: string): RecordedFxRate | null => {
    if (currency === "KRW") return { currency, rate: 1, rateDate: asOf, sourceSeriesId: "identity" };
    return latestRateAtOrBefore(recorded, currency, asOfMs);
  };
  const fromRate = resolveToKrw(from);
  const toRate = resolveToKrw(to);
  if (!fromRate) {
    return { ok: false, reasonCode: "FX_RATE_MISSING", detail: `no recorded rate for ${from} on/before ${asOf}` };
  }
  if (!toRate) {
    return { ok: false, reasonCode: "FX_RATE_MISSING", detail: `no recorded rate for ${to} on/before ${asOf}` };
  }
  const rate = fromRate.rate / toRate.rate;
  const rateDate = fromRate.rateDate >= toRate.rateDate ? datePart(fromRate.rateDate) : datePart(toRate.rateDate);
  const sourceSeriesId =
    fromRate.sourceSeriesId === toRate.sourceSeriesId
      ? fromRate.sourceSeriesId
      : `${fromRate.sourceSeriesId}|${toRate.sourceSeriesId}`;
  return {
    ok: true,
    amount: input.amount * rate,
    rate,
    rateDate,
    sourceSeriesId,
    fromCurrency: from,
    toCurrency: to,
  };
}
