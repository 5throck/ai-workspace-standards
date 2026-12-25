// @version 1.0.0
// target-costing — the computation + persistence behind FS procedures
// greenfield-fs 6.96 / brownfield-fs 7.96 (design
// 2026-09-18-s8-business-case-evaluation REQ-W2-1..3, output_type
// target_cost_gap, skill target-costing-analysis).
//
// Method (skill target-costing-analysis §Method): anchor the market price →
// allowable_cost = price × (1 − target_margin) → record the gap against the
// estimated unit cost. Deterministic and pure: identical inputs produce an
// identical gap. A gap beyond GAP_THRESHOLD feeds the downside scenario's
// opex driver at generation time (REQ-W2-3) — see
// business-case-generator.ts's resolveTargetCostWiring.

import type { getDb } from "../../../db/client.ts";
import { ulid } from "../../../db/lib/ulid.ts";
import {
  IdempotencyResourceGoneError,
  hashRequest,
  lookupIdempotency,
  purgeExpired,
  storeIdempotency,
} from "../../../db/lib/request-idempotency.ts";

/** Default materiality threshold — a gap beyond +10% of allowable cost is
 *  a downside-scenario input, not a footnote (REQ-W2-3). */
export const GAP_THRESHOLD = 0.1;

/** The adopted web-search proposal, preserved verbatim for the fs gate
 *  (design 2026-09-18-target-costing-price-anchor §4). source_url is
 *  mandatory — evidence without a citation is never stored. */
export interface PriceEvidence {
  unit_price: number;
  currency: string;
  unit: string;
  source_url: string;
  source_name?: string | null;
  quote?: string | null;
  searched_at?: string | null;
}

export interface TargetCostInput {
  marketPrice: number;
  targetMargin: number;
  estimatedUnitCost: number;
  levers?: string[];
  source?: "user" | "peer_benchmark";
  rationale?: string | null;
  priceEvidence?: PriceEvidence | null;
}

export interface TargetCostGap {
  marketPrice: number;
  targetMargin: number;
  allowableCost: number;
  estimatedUnitCost: number;
  gap: number;
  /** gap / allowable_cost — the threshold metric. */
  gapRatio: number;
  thresholdExceeded: boolean;
  levers: string[];
  source: "user" | "peer_benchmark";
  rationale: string | null;
  priceEvidence: PriceEvidence | null;
}

export class TargetCostValidationError extends Error {}

/** Pure gap computation — exported for tests and the UI preview. */
export function computeTargetCostGap(input: TargetCostInput): TargetCostGap {
  const { marketPrice, targetMargin, estimatedUnitCost } = input;
  for (const [label, value] of [
    ["market_price", marketPrice],
    ["target_margin", targetMargin],
    ["estimated_unit_cost", estimatedUnitCost],
  ] as const) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new TargetCostValidationError(`${label} must be a finite number.`);
    }
  }
  // gap_ratio is NOT NULL (migration 0115) and undefined when allowable cost is 0,
  // so a zero price is rejected here rather than failing at the INSERT.
  if (marketPrice <= 0) throw new TargetCostValidationError("market_price must be > 0.");
  if (targetMargin < 0 || targetMargin >= 1)
    throw new TargetCostValidationError("target_margin must be in the [0, 1) range.");
  if (estimatedUnitCost < 0) throw new TargetCostValidationError("estimated_unit_cost must be >= 0.");

  const allowableCost = marketPrice * (1 - targetMargin);
  const gap = estimatedUnitCost - allowableCost;
  const gapRatio = allowableCost > 0 ? gap / allowableCost : null;
  return {
    marketPrice,
    targetMargin,
    allowableCost,
    estimatedUnitCost,
    gap,
    gapRatio: gapRatio ?? Number.POSITIVE_INFINITY,
    thresholdExceeded: gapRatio !== null && gapRatio > GAP_THRESHOLD,
    levers: input.levers ?? [],
    source: input.source ?? "user",
    rationale: input.rationale?.trim() || null,
    priceEvidence: validateEvidence(input.priceEvidence),
  };
}

/** Evidence without a citation is never stored (design §2 rule 3). */
function validateEvidence(evidence: PriceEvidence | null | undefined): PriceEvidence | null {
  if (!evidence) return null;
  const urlOk = typeof evidence.source_url === "string" && /^https?:\/\//.test(evidence.source_url);
  const priceOk = Number.isFinite(Number(evidence.unit_price)) && Number(evidence.unit_price) > 0;
  if (!urlOk || !priceOk) return null;
  return evidence;
}

export interface TargetCostRow extends TargetCostGap {
  id: string;
  created_by: string;
  created_at: string;
}

/** Persist one analysis run (the target_cost_gap artifact). */
export function recordTargetCostAnalysis(
  db: ReturnType<typeof getDb>,
  projectId: string,
  input: TargetCostInput,
  userId: string,
  now = new Date().toISOString(),
): TargetCostRow {
  const gap = computeTargetCostGap(input);
  const id = ulid();
  db.run(
    `INSERT INTO target_costing_analysis
       (id, project_id, market_price, target_margin, allowable_cost, estimated_unit_cost,
        gap, gap_ratio, threshold_exceeded, levers_json, source, rationale, created_by, created_at, price_evidence_json)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      projectId,
      gap.marketPrice,
      gap.targetMargin,
      gap.allowableCost,
      gap.estimatedUnitCost,
      gap.gap,
      gap.gapRatio === Number.POSITIVE_INFINITY ? null : gap.gapRatio,
      gap.thresholdExceeded ? 1 : 0,
      gap.levers.length > 0 ? JSON.stringify(gap.levers) : null,
      gap.source,
      gap.rationale,
      userId,
      now,
      gap.priceEvidence ? JSON.stringify(gap.priceEvidence) : null,
    ],
  );
  return { id, created_by: userId, created_at: now, ...gap };
}

interface TargetCostDbRow {
  id: string;
  project_id: string;
  market_price: number;
  target_margin: number;
  allowable_cost: number;
  estimated_unit_cost: number;
  gap: number;
  gap_ratio: number | null;
  threshold_exceeded: number;
  levers_json: string | null;
  source: string;
  rationale: string | null;
  created_by: string;
  created_at: string;
  price_evidence_json: string | null;
}

const TARGET_COST_COLUMNS = `id, project_id, market_price, target_margin, allowable_cost, estimated_unit_cost,
              gap, gap_ratio, threshold_exceeded, levers_json, source, rationale, created_by, created_at, price_evidence_json`;

function mapTargetCostRow(row: TargetCostDbRow): TargetCostRow {
  return {
    id: row.id,
    marketPrice: row.market_price,
    targetMargin: row.target_margin,
    allowableCost: row.allowable_cost,
    estimatedUnitCost: row.estimated_unit_cost,
    gap: row.gap,
    gapRatio: row.gap_ratio ?? Number.POSITIVE_INFINITY,
    thresholdExceeded: row.threshold_exceeded === 1,
    levers: row.levers_json ? (JSON.parse(row.levers_json) as string[]) : [],
    source: row.source as "user" | "peer_benchmark",
    rationale: row.rationale,
    priceEvidence: row.price_evidence_json
      ? validateEvidence(JSON.parse(row.price_evidence_json) as PriceEvidence)
      : null,
    created_by: row.created_by,
    created_at: row.created_at,
  };
}

/** The latest recorded analysis for a project (drives the S8 card). */
export function latestTargetCostAnalysis(db: ReturnType<typeof getDb>, projectId: string): TargetCostRow | null {
  const row = db
    .query(
      `SELECT ${TARGET_COST_COLUMNS} FROM target_costing_analysis WHERE project_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    )
    .get(projectId) as TargetCostDbRow | undefined;
  return row ? mapTargetCostRow(row) : null;
}

/** One recorded analysis by id (idempotent replay re-reads the stored row). */
export function targetCostAnalysisById(
  db: ReturnType<typeof getDb>,
  projectId: string,
  id: string,
): TargetCostRow | null {
  const row = db
    .query(`SELECT ${TARGET_COST_COLUMNS} FROM target_costing_analysis WHERE project_id = ? AND id = ?`)
    .get(projectId, id) as TargetCostDbRow | undefined;
  return row ? mapTargetCostRow(row) : null;
}

export interface RecordTargetCostResult {
  row: TargetCostRow;
  /** true when an Idempotency-Key matched an earlier request by the same actor. */
  replayed: boolean;
}

/** The normalized input that is hashed: exactly what the route passes to the recorder. */
function targetCostHashInput(input: TargetCostInput): Record<string, unknown> {
  return {
    market_price: input.marketPrice,
    target_margin: input.targetMargin,
    estimated_unit_cost: input.estimatedUnitCost,
    levers: input.levers ?? null,
    source: input.source ?? "user",
    rationale: input.rationale ?? null,
    price_evidence: input.priceEvidence ?? null,
  };
}

/**
 * Persist one analysis run under an optional Idempotency-Key (ADR-0209 D2).
 * There is NO business key on this table (append-only history by design):
 * without a key every call inserts a row; with a key the same actor + input
 * replays the stored row, a different input throws IdempotencyKeyReusedError.
 * One immediate transaction: purge expired -> replay lookup -> insert -> key row.
 * A validation failure throws inside the transaction and rolls it back, so it
 * writes nothing; a replay skips validation (design D4 replay precedence).
 */
export function recordTargetCostAnalysisIdempotent(
  db: ReturnType<typeof getDb>,
  projectId: string,
  input: TargetCostInput,
  userId: string,
  idempotencyKey: string | null,
  now = new Date().toISOString(),
): RecordTargetCostResult {
  const operation = "target_costing.record" as const;
  const requestHash = idempotencyKey ? hashRequest(projectId, targetCostHashInput(input)) : "";
  return db
    .transaction((): RecordTargetCostResult => {
      purgeExpired(db, now);
      if (idempotencyKey) {
        const hit = lookupIdempotency(db, { actor: userId, operation, key: idempotencyKey, requestHash });
        if (hit.kind === "replay") {
          const stored = targetCostAnalysisById(db, projectId, hit.resourceId);
          if (!stored) throw new IdempotencyResourceGoneError(operation);
          return { row: stored, replayed: true };
        }
      }
      const row = recordTargetCostAnalysis(db, projectId, input, userId, now);
      if (idempotencyKey) {
        storeIdempotency(db, {
          actor: userId,
          operation,
          key: idempotencyKey,
          projectId,
          requestHash,
          resourceId: row.id,
          now,
        });
      }
      return { row, replayed: false };
    })
    .immediate();
}

/** Downside wiring (REQ-W2-3): when the latest analysis breaches the
 *  threshold, the downside scenario's opex driver is uplifted by the gap
 *  ratio (capped at 2x) and the fact is reported for the snapshot warnings. */
export function resolveDownsideOpexUplift(
  db: ReturnType<typeof getDb>,
  projectId: string,
): { uplift: number; gapRatio: number } | null {
  const latest = latestTargetCostAnalysis(db, projectId);
  if (!latest?.thresholdExceeded) return null;
  const uplift = Math.min(1 + Math.max(latest.gapRatio, 0), 2);
  return { uplift, gapRatio: latest.gapRatio === Number.POSITIVE_INFINITY ? 0 : latest.gapRatio };
}
