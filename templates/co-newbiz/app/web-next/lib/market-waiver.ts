// Uniform human waiver record + append-only store (design 2026-12-14
// s1-single-source-pinning §8.3, D-7, R-11; migration
// 0214_market_sizing_waiver.sql).
//
// Every waiver has ONE shape: { actor, reason, at, decId, scope, expiresAt? }.
// A waiver never turns a failure into "pass"; it records why a blocked run was
// allowed to proceed and keeps the state degraded / the label visible.
import type { Database } from "bun:sqlite";
import { ulid } from "../../../db/lib/ulid.ts";

export type WaiverScope = "source_coherence" | "reference_conflict" | "country_reconciliation";
export const WAIVER_SCOPES: readonly WaiverScope[] = [
  "source_coherence",
  "reference_conflict",
  "country_reconciliation",
];

export interface MarketSizingWaiver {
  actor: string;
  reason: string;
  at: string;
  decId: string;
  scope: WaiverScope;
  expiresAt?: string;
}

export interface WaiverRow {
  id: string;
  industry_id: string;
  analysis_id: string | null;
  scope: WaiverScope;
  subject_key: string;
  actor: string;
  reason: string;
  dec_id: string;
  created_at: string;
  expires_at: string | null;
}

export interface WaiverRecord extends MarketSizingWaiver {
  id: string;
  industryId: string;
  analysisId: string | null;
  subjectKey: string;
}

export const DEC_ID_PATTERN = /^DEC-\d{8}-\d{2}$/;

export interface WaiverInputParse {
  ok: true;
  value: { reason: string; decId: string; scope: WaiverScope; subjectKey: string; expiresAt?: string; at?: string };
}
export interface WaiverInputError {
  ok: false;
  code:
    | "waiver_fields_required"
    | "waiver_reason_required"
    | "dec_id_required"
    | "invalid_waiver_scope"
    | "invalid_waiver_expiry";
  message: string;
}

/** Parse the POST /waivers body (camelCase or snake_case keys). */
export function parseWaiverBody(body: unknown): WaiverInputParse | WaiverInputError {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, code: "waiver_fields_required", message: "Waiver fields are required." };
  }
  const b = body as Record<string, unknown>;
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  if (!reason) return { ok: false, code: "waiver_reason_required", message: "A non-empty waiver reason is required." };
  const rawDec = typeof b.decId === "string" ? b.decId : typeof b.dec_id === "string" ? b.dec_id : "";
  const decId = rawDec.trim();
  if (!decId || !DEC_ID_PATTERN.test(decId)) {
    return { ok: false, code: "dec_id_required", message: "decId is required and must match DEC-YYYYMMDD-NN." };
  }
  const rawScope = typeof b.scope === "string" ? b.scope.trim() : "";
  if (!WAIVER_SCOPES.includes(rawScope as WaiverScope)) {
    return {
      ok: false,
      code: "invalid_waiver_scope",
      message: "scope must be one of source_coherence | reference_conflict | country_reconciliation.",
    };
  }
  const rawSubject =
    typeof b.subjectKey === "string" ? b.subjectKey : typeof b.subject_key === "string" ? b.subject_key : "";
  const subjectKey = rawSubject.trim();
  if (!subjectKey) return { ok: false, code: "waiver_fields_required", message: "subjectKey is required." };
  const rawExp =
    typeof b.expiresAt === "string" ? b.expiresAt : typeof b.expires_at === "string" ? b.expires_at : undefined;
  let expiresAt: string | undefined;
  if (rawExp !== undefined && rawExp !== null && String(rawExp).trim() !== "") {
    const parsed = new Date(rawExp);
    if (Number.isNaN(parsed.getTime())) {
      return { ok: false, code: "invalid_waiver_expiry", message: "expiresAt must be a valid ISO timestamp." };
    }
    expiresAt = parsed.toISOString();
  }
  const rawAt = typeof b.at === "string" ? b.at : undefined;
  return {
    ok: true,
    value: {
      reason,
      decId,
      scope: rawScope as WaiverScope,
      subjectKey,
      ...(expiresAt ? { expiresAt } : {}),
      ...(rawAt ? { at: rawAt } : {}),
    },
  };
}

export interface CreateWaiverInput {
  industryId: string;
  analysisId?: string | null;
  scope: WaiverScope;
  subjectKey: string;
  actor: string;
  reason: string;
  decId: string;
  at?: string;
  expiresAt?: string;
}

export function createWaiver(db: Database, input: CreateWaiverInput): WaiverRecord {
  const id = ulid();
  const at = input.at ?? new Date().toISOString();
  const reason = input.reason.trim();
  if (!reason) throw new Error("waiver reason is required");
  if (!DEC_ID_PATTERN.test(input.decId)) throw new Error("waiver decId must match DEC-YYYYMMDD-NN");
  if (!WAIVER_SCOPES.includes(input.scope)) throw new Error("invalid waiver scope");
  if (!input.subjectKey.trim()) throw new Error("waiver subjectKey is required");
  db.run(
    `INSERT INTO market_sizing_waiver
       (id, industry_id, analysis_id, scope, subject_key, actor, reason, dec_id, created_at, expires_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      input.industryId,
      input.analysisId ?? null,
      input.scope,
      input.subjectKey.trim(),
      input.actor,
      reason,
      input.decId,
      at,
      input.expiresAt ?? null,
    ],
  );
  return {
    id,
    industryId: input.industryId,
    analysisId: input.analysisId ?? null,
    subjectKey: input.subjectKey.trim(),
    actor: input.actor,
    reason,
    at,
    decId: input.decId,
    scope: input.scope,
    ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
  };
}

export function waiverFromRow(row: WaiverRow): WaiverRecord {
  return {
    id: row.id,
    industryId: row.industry_id,
    analysisId: row.analysis_id,
    subjectKey: row.subject_key,
    actor: row.actor,
    reason: row.reason,
    at: row.created_at,
    decId: row.dec_id,
    scope: row.scope,
    ...(row.expires_at ? { expiresAt: row.expires_at } : {}),
  };
}

/** Uniform record shape stored in sourcePinning.waiver (§3.5). */
export function uniformWaiverOf(record: WaiverRecord): MarketSizingWaiver {
  return {
    actor: record.actor,
    reason: record.reason,
    at: record.at,
    decId: record.decId,
    scope: record.scope,
    ...(record.expiresAt ? { expiresAt: record.expiresAt } : {}),
  };
}

export function isWaiverActive(
  record: { expiresAt?: string | null; expires_at?: string | null },
  now: string,
): boolean {
  const exp = record.expiresAt ?? record.expires_at ?? null;
  if (!exp) return true;
  return exp > now;
}

/**
 * Find the latest active waiver matching (industry, scope, subject_key). Rows
 * expired at `now` (expires_at <= now) are kept but not matched; analysis_id
 * may be null (industry-level waiver) or equal the analysis.
 */
export function findActiveWaiver(
  db: Database,
  input: { industryId: string; scope: WaiverScope; subjectKey: string; analysisId?: string | null; now?: string },
): WaiverRecord | null {
  const now = input.now ?? new Date().toISOString();
  const rows = db
    .query(
      `SELECT * FROM market_sizing_waiver
       WHERE industry_id = ? AND scope = ? AND subject_key = ?
         AND (analysis_id IS NULL OR analysis_id = ?)
       ORDER BY created_at DESC, id DESC`,
    )
    .all(input.industryId, input.scope, input.subjectKey, input.analysisId ?? null) as WaiverRow[];
  for (const row of rows) {
    const rec = waiverFromRow(row);
    if (isWaiverActive(row, now)) return rec;
  }
  return null;
}

export function listWaivers(db: Database, analysisId: string): WaiverRecord[] {
  const rows = db
    .query("SELECT * FROM market_sizing_waiver WHERE analysis_id = ? ORDER BY created_at DESC, id DESC")
    .all(analysisId) as WaiverRow[];
  return rows.map(waiverFromRow);
}
