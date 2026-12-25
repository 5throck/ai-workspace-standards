// Localization monthly budget caps (ADR-0237 / design 2026-12-19-multilingual-coverage §12.2).
//
// Caps are evaluated before enqueue and before job execution:
//   - priced rows (cost_usd NOT NULL) count against LOCALIZATION_MONTHLY_USD_CAP
//     (default 25 USD/month);
//   - unpriced rows (cost_usd IS NULL, e.g. a model with no llm-pricing.yaml entry)
//     count their tokens against LOCALIZATION_MONTHLY_TOKEN_CAP (default 2,000,000/month).
// Only i18n.localize_fields calls (agent i18n-specialist) in the current UTC
// calendar month count. No price is ever guessed.
import type { Database } from "bun:sqlite";

export const DEFAULT_LOCALIZATION_MONTHLY_USD_CAP = 25;
export const DEFAULT_LOCALIZATION_MONTHLY_TOKEN_CAP = 2_000_000;
export const LOCALIZATION_LEDGER_AGENT = "i18n-specialist";

export interface LocalizationMonthlyCaps {
  usdCap: number;
  tokenCap: number;
}

export interface LocalizationBudgetStatus {
  month: string;
  usdSpent: number;
  unpricedTokens: number;
  usdCap: number;
  tokenCap: number;
  exhausted: boolean;
  reason: "usd_cap" | "token_cap" | null;
}

export class LocalizationBudgetExhaustedError extends Error {
  readonly status: LocalizationBudgetStatus;
  constructor(status: LocalizationBudgetStatus) {
    super(
      `localization monthly budget exhausted (${status.reason}): ` +
        `month=${status.month} usd_spent=${status.usdSpent}/${status.usdCap} ` +
        `unpriced_tokens=${status.unpricedTokens}/${status.tokenCap}`,
    );
    this.name = "LocalizationBudgetExhaustedError";
    this.status = status;
  }
}

export function isLocalizationBudgetExhaustedError(err: unknown): err is LocalizationBudgetExhaustedError {
  return err instanceof LocalizationBudgetExhaustedError;
}

function capFromEnv(name: string, fallback: number, env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return fallback;
  return value;
}

export function localizationMonthlyCaps(env: NodeJS.ProcessEnv = process.env): LocalizationMonthlyCaps {
  return {
    usdCap: capFromEnv("LOCALIZATION_MONTHLY_USD_CAP", DEFAULT_LOCALIZATION_MONTHLY_USD_CAP, env),
    tokenCap: capFromEnv("LOCALIZATION_MONTHLY_TOKEN_CAP", DEFAULT_LOCALIZATION_MONTHLY_TOKEN_CAP, env),
  };
}

export function localizationBudgetMonth(now: Date | string = new Date()): string {
  const date = typeof now === "string" ? new Date(now) : now;
  const valid = Number.isFinite(date.getTime()) ? date : new Date();
  return valid.toISOString().slice(0, 7);
}

/** Read the current month's localization ledger spend and cap state.
 * Missing ledger table (minimal fixtures) means zero spend, never a crash. */
export function localizationBudgetStatus(
  db: Database,
  opts: { now?: Date | string; env?: NodeJS.ProcessEnv } = {},
): LocalizationBudgetStatus {
  const month = localizationBudgetMonth(opts.now ?? new Date());
  const caps = localizationMonthlyCaps(opts.env ?? process.env);
  let usdSpent = 0;
  let unpricedTokens = 0;
  try {
    const row = db
      .query(
        `SELECT
           COALESCE(SUM(CASE WHEN cost_usd IS NOT NULL THEN cost_usd ELSE 0 END), 0) AS usd_spent,
           COALESCE(SUM(CASE WHEN cost_usd IS NULL
             THEN COALESCE(input_tokens, 0) + COALESCE(output_tokens, 0) +
                  COALESCE(cache_read_tokens, 0) + COALESCE(cache_write_tokens, 0)
             ELSE 0 END), 0) AS unpriced_tokens
         FROM llm_call_log
         WHERE agent_key = ? AND substr(created_at, 1, 7) = ?`,
      )
      .get(LOCALIZATION_LEDGER_AGENT, month) as { usd_spent?: number | null; unpriced_tokens?: number | null } | null;
    usdSpent = Number(row?.usd_spent ?? 0);
    unpricedTokens = Number(row?.unpriced_tokens ?? 0);
  } catch {
    // Minimal fixture DBs may not have llm_call_log yet — zero spend is the honest state.
  }
  const reason = usdSpent >= caps.usdCap ? "usd_cap" : unpricedTokens >= caps.tokenCap ? "token_cap" : null;
  return {
    month,
    usdSpent,
    unpricedTokens,
    usdCap: caps.usdCap,
    tokenCap: caps.tokenCap,
    exhausted: reason !== null,
    reason,
  };
}

export function localizationBudgetExhausted(
  db: Database,
  opts: { now?: Date | string; env?: NodeJS.ProcessEnv } = {},
): boolean {
  return localizationBudgetStatus(db, opts).exhausted;
}
