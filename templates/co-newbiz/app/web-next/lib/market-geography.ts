// Market geography axis (domestic = Korea KR, global = world) — input
// validation and the one-time legacy NULL declaration (design 2026-12-14
// s1-single-source-pinning §7.1, §7.3, D-17/D-18/D-20, R-10/R-14).
import type { Database } from "bun:sqlite";
import { appendAudit } from "../../../db/lib/access-control.ts";
import type { MarketGeography } from "./market-pinning.ts";

export type { MarketGeography };

export type MarketGeographyParse =
  | { ok: true; value: MarketGeography }
  | { ok: false; code: "market_geography_required" | "invalid_market_geography"; message: string };

/**
 * Parse a market_geography input value.
 *  - missing / null / "" → 400 market_geography_required
 *  - "both" / array / any other value → 400 invalid_market_geography (D-20)
 */
export function parseMarketGeographyInput(raw: unknown): MarketGeographyParse {
  if (raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "")) {
    return {
      ok: false,
      code: "market_geography_required",
      message: "market_geography is required: 'domestic' or 'global'.",
    };
  }
  if (Array.isArray(raw) || typeof raw !== "string") {
    return {
      ok: false,
      code: "invalid_market_geography",
      message: "market_geography must be a single value: 'domestic' or 'global' (no 'both', no arrays).",
    };
  }
  const v = raw.trim().toLowerCase();
  if (v === "domestic" || v === "global") return { ok: true, value: v };
  return {
    ok: false,
    code: "invalid_market_geography",
    message: "market_geography must be 'domestic' or 'global' (no 'both', no arrays).",
  };
}

/** Present one stored market_external_reference.market_geography value. */
export function presentReferenceGeography(raw: string | null | undefined): MarketGeography | "unspecified" {
  if (raw === "domestic" || raw === "global") return raw;
  return "unspecified";
}

export interface AnalysisGeographyRow {
  id: string;
  market_geography: string | null;
  market_geography_declared_at?: string | null;
  market_geography_declared_by?: string | null;
}

export interface ResolvedAnalysisGeography {
  geography: MarketGeography;
  /** True when the row was a legacy NULL and was declared as global on this read. */
  declaredLegacy: boolean;
}

/**
 * Read an analysis's market geography. A legacy NULL row is read as `global`
 * and records a ONE-TIME declaration in market_geography_declared_at/by plus
 * the audit `market_sizing_analysis.scope_declared` (target
 * `${id}#market-geography:legacy_default_global`). Stored versions are never
 * rewritten (D-18, R-10).
 */
export function resolveAnalysisGeography(
  db: Database,
  analysisId: string,
  opts: { actor?: string; now?: string } = {},
): ResolvedAnalysisGeography {
  const row = db
    .query(
      "SELECT id, market_geography, market_geography_declared_at, market_geography_declared_by FROM market_sizing_analysis WHERE id = ?",
    )
    .get(analysisId) as AnalysisGeographyRow | null;
  if (!row) return { geography: "global", declaredLegacy: false };
  if (row.market_geography === "domestic" || row.market_geography === "global") {
    return { geography: row.market_geography, declaredLegacy: false };
  }
  const now = opts.now ?? new Date().toISOString();
  const declaredBy = opts.actor ?? "legacy_default_global";
  if (!row.market_geography_declared_at) {
    db.run(
      "UPDATE market_sizing_analysis SET market_geography_declared_at = ?, market_geography_declared_by = ? WHERE id = ? AND market_geography IS NULL AND market_geography_declared_at IS NULL",
      [now, declaredBy, analysisId],
    );
    const updated = db
      .query("SELECT market_geography_declared_at FROM market_sizing_analysis WHERE id = ?")
      .get(analysisId) as { market_geography_declared_at: string | null } | null;
    // Only the read that actually stamped the declaration writes the audit row.
    if (updated?.market_geography_declared_at === now) {
      appendAudit(db, {
        actor: declaredBy,
        action: "market_sizing_analysis.scope_declared",
        target: `${analysisId}#market-geography:legacy_default_global`,
        now,
      });
    }
  }
  return { geography: "global", declaredLegacy: true };
}
