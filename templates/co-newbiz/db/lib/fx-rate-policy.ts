// @version 1.0.0
/**
 * FX rate-type policy and per-run rate snapshot (ADR-0041, migration 0205).
 *
 * ADR-0041 asks for two things the schema declared (fx_policy, migration 0011)
 * but no code ever provided:
 *
 *   1. a declared rate TYPE per item category - period-average for P&L items,
 *      period-end for balance-sheet items, transaction(contract)-date for
 *      transaction consideration - so a valuation never silently picks one;
 *   2. a per-run SNAPSHOT of the rate actually applied, with its source, so a
 *      later reference-rate change cannot rewrite what an earlier run used.
 *
 * Relationship to the shipped ADR-0181 model (recorded in the ADR-0041
 * amendment, 2026-12-09): the opportunity-level entry_market_fx reference
 * rate is authoritative for the S1 -> S8 translation seam and carries no
 * rate-type dimension. That seam snapshots its applied rate as
 * `transaction_date`, because a person-set reference rate IS a dated spot
 * rate. This module's per-category policy governs item-category translation
 * of financial-statement values (P&L / balance sheet / consideration) and is
 * the surface a statement translator consumes; it does not change the S1->S8
 * numbers.
 *
 * Runs are immutable (ADR-0005): recordFxRateSnapshot refuses to overwrite a
 * different rate for the same (run, currency, rate_type); the identical write
 * is a no-op so a retried job is safe.
 */
import type { Database } from "bun:sqlite";
import { appendAudit } from "./access-control.ts";
import { ulid } from "./ulid.ts";

export const FX_RATE_TYPES = ["transaction_date", "period_average", "period_end"] as const;
export type FxRateType = (typeof FX_RATE_TYPES)[number];

/**
 * Item-category vocabulary. `pl` = profit-and-loss / revenue items,
 * `balance_sheet` = period-end balances, `consideration` = transaction
 * consideration at its contract date. The rate_type default per category is
 * the ADR-0041 decision; an fx_policy row overrides it.
 */
export const FX_SCOPES = ["pl", "balance_sheet", "consideration"] as const;
export type FxScope = (typeof FX_SCOPES)[number];

export const DEFAULT_RATE_TYPE_BY_SCOPE: Readonly<Record<FxScope, FxRateType>> = {
  pl: "period_average",
  balance_sheet: "period_end",
  consideration: "transaction_date",
};

export class FxPolicyError extends Error {
  constructor(
    public readonly code: "invalid_request" | "unknown_scope" | "fx_snapshot_conflict",
    message: string,
  ) {
    super(message);
  }
}

export interface FxRateTypeResolution {
  scope: string;
  rate_type: FxRateType;
  /** 'policy' = an fx_policy row assigned it; 'default' = the ADR-0041 category default. */
  source: "policy" | "default";
  source_series_id: string | null;
}

/** The rate type declared for an item category (fx_policy row first, the ADR-0041 default otherwise). */
export function resolveFxRateType(db: Database, scope: string): FxRateTypeResolution {
  const key = scope.trim();
  if (!key) throw new FxPolicyError("invalid_request", "scope is required (pl | balance_sheet | consideration).");
  const row = db
    .query("SELECT rate_type, source_series_id FROM fx_policy WHERE scope = ? ORDER BY created_at DESC LIMIT 1")
    .get(key) as { rate_type: FxRateType; source_series_id: string | null } | undefined;
  if (row) {
    if (!(FX_RATE_TYPES as readonly string[]).includes(row.rate_type)) {
      throw new FxPolicyError(
        "unknown_scope",
        `fx_policy '${key}' carries an unsupported rate_type '${row.rate_type}'.`,
      );
    }
    return { scope: key, rate_type: row.rate_type, source: "policy", source_series_id: row.source_series_id };
  }
  const fallback = DEFAULT_RATE_TYPE_BY_SCOPE[key as FxScope];
  if (!fallback) {
    throw new FxPolicyError(
      "unknown_scope",
      `unknown item category '${key}' - declare it in fx_policy or use ${FX_SCOPES.join(" | ")}.`,
    );
  }
  return { scope: key, rate_type: fallback, source: "default", source_series_id: null };
}

export interface RecordFxRateSnapshotInput {
  runId: string;
  currency: string;
  rateType: FxRateType;
  rate: number;
  /** Provenance, never blank: 'person' | 'default' | a rate-series identifier. */
  source: string;
  sourceRef?: string | null;
  actor: string;
  now: string;
}

export interface FxRateSnapshotRow {
  id: string;
  run_id: string;
  currency: string;
  rate_type: FxRateType;
  rate: number;
  source: string;
  source_ref: string | null;
  captured_at: string;
  captured_by: string;
}

/**
 * Persist the rate a run actually applied. The identical write is idempotent;
 * a different rate for the same (run, currency, rate_type) throws
 * `fx_snapshot_conflict` - a run's applied rate is not editable after the fact.
 */
export function recordFxRateSnapshot(db: Database, input: RecordFxRateSnapshotInput): FxRateSnapshotRow {
  const currency = input.currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new FxPolicyError("invalid_request", `currency must be a 3-letter ISO code, got '${input.currency}'.`);
  }
  if (!(FX_RATE_TYPES as readonly string[]).includes(input.rateType)) {
    throw new FxPolicyError("invalid_request", `rate_type must be one of ${FX_RATE_TYPES.join(" | ")}.`);
  }
  if (typeof input.rate !== "number" || !Number.isFinite(input.rate) || input.rate <= 0 || input.rate > 1_000_000) {
    throw new FxPolicyError("invalid_request", "rate must be a finite number in (0, 1000000].");
  }
  const source = input.source?.trim() ?? "";
  if (!source) throw new FxPolicyError("invalid_request", "source is required - an unsourced rate is never recorded.");

  const existing = db
    .query("SELECT * FROM fx_rate_snapshot WHERE run_id = ? AND currency = ? AND rate_type = ?")
    .get(input.runId, currency, input.rateType) as FxRateSnapshotRow | undefined;
  if (existing) {
    if (existing.rate === input.rate && existing.source === source) return existing;
    throw new FxPolicyError(
      "fx_snapshot_conflict",
      `run ${input.runId} already snapshot ${currency}/${input.rateType} at ${existing.rate} (${existing.source}); ` +
        `it is immutable (ADR-0005) and cannot be rewritten to ${input.rate} (${source}).`,
    );
  }

  const run = db.query("SELECT id FROM run WHERE id = ?").get(input.runId);
  if (!run) throw new FxPolicyError("invalid_request", `run '${input.runId}' not found.`);

  const row: FxRateSnapshotRow = {
    id: ulid(),
    run_id: input.runId,
    currency,
    rate_type: input.rateType,
    rate: input.rate,
    source,
    source_ref: input.sourceRef?.trim() || null,
    captured_at: input.now,
    captured_by: input.actor,
  };
  db.run(
    `INSERT INTO fx_rate_snapshot (id, run_id, currency, rate_type, rate, source, source_ref, captured_at, captured_by)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      row.id,
      row.run_id,
      row.currency,
      row.rate_type,
      row.rate,
      row.source,
      row.source_ref,
      row.captured_at,
      row.captured_by,
    ],
  );
  appendAudit(db, {
    actor: input.actor,
    action: "fx_rate_snapshotted",
    target: `${row.run_id}:${row.currency}:${row.rate_type}:${row.rate}:${row.source}`,
    now: input.now,
  });
  return row;
}

/** Record the applied rate for an item category, resolving its rate type from fx_policy. */
export function recordFxRateSnapshotForScope(
  db: Database,
  input: Omit<RecordFxRateSnapshotInput, "rateType"> & { scope: string },
): FxRateSnapshotRow & { scope: string } {
  const resolved = resolveFxRateType(db, input.scope);
  const row = recordFxRateSnapshot(db, { ...input, rateType: resolved.rate_type });
  return { ...row, scope: resolved.scope };
}

export function getFxRateSnapshot(
  db: Database,
  runId: string,
  currency: string,
  rateType: FxRateType,
): FxRateSnapshotRow | null {
  return (
    (db
      .query("SELECT * FROM fx_rate_snapshot WHERE run_id = ? AND currency = ? AND rate_type = ?")
      .get(runId, currency.trim().toUpperCase(), rateType) as FxRateSnapshotRow | undefined) ?? null
  );
}

export function listFxRateSnapshotsForRun(db: Database, runId: string): FxRateSnapshotRow[] {
  return db
    .query("SELECT * FROM fx_rate_snapshot WHERE run_id = ? ORDER BY currency, rate_type")
    .all(runId) as FxRateSnapshotRow[];
}
