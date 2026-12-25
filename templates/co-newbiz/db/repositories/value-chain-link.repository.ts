// value-chain-link repository — ADR-0116 Phase 5. The FIRST writer for
// value_chain_link (created by 0011, zero writers until now; quant-methodologist
// skills describe producing rows but had no landing path, and ADR-0011's
// REST-only rule means agents need this REST surface too).
//
// Governance: a link is a JUDGED claim (elasticity, switching cost, threat
// grades) — the caller must be an analyst and every row carries its evidence
// ref + assessed_at. Statistical numbers (β/R²) belong to proxy_link via
// calibrate.ts, NOT here (ADR-0025: the two answer different questions).
import { getDb } from "../../db/client.ts";
import { ulid } from "../../db/lib/ulid.ts";
import { appendAudit } from "../../db/lib/access-control.ts";
import { isValidEvidenceRef } from "../lib/evidence-ref.ts";
import { findClosingPath } from "../lib/value-chain-cycle.ts";
import { LIVE_LINK_PREDICATE, loadLiveLinkEdges } from "../lib/value-chain-link-live.ts";
import {
  IdempotencyResourceGoneError,
  hashRequest,
  lookupIdempotency,
  purgeExpired,
  storeIdempotency,
} from "../lib/request-idempotency.ts";

export interface ValueChainLinkRow {
  id: string;
  project_id: string;
  from_industry_id: string;
  to_industry_id: string;
  direction: "upstream" | "downstream";
  elasticity: number | null;
  lag_months: number | null;
  correlation: number | null;
  r2: number | null;
  pass_through_rate: number | null;
  pass_through_lag_months: number | null;
  concentration_hhi: number | null;
  switching_cost_grade: string | null;
  substitution_threat: string | null;
  evidence_ref: string | null;
  assessed_at: string;
  /** User id that recorded the row (migration 0206; NULL only on legacy rows). */
  assessed_by: string | null;
  /** NULL = live. Successor id = revised. Own id = retired (ADR-0210 D1, ADR-0056 signature). */
  superseded_by: string | null;
  superseded_at: string | null;
  superseded_actor: string | null;
  supersede_reason: string | null;
}

export { LIVE_LINK_PREDICATE };

export interface CreateLinkInput {
  project_id: string;
  from_industry_id: string;
  to_industry_id: string;
  direction: "upstream" | "downstream";
  elasticity?: number | null;
  lag_months?: number | null;
  correlation?: number | null;
  r2?: number | null;
  pass_through_rate?: number | null;
  pass_through_lag_months?: number | null;
  concentration_hhi?: number | null;
  switching_cost_grade?: string | null;
  substitution_threat?: string | null;
  evidence_ref?: string | null;
  assessed_by: string;
}

const GRADES = new Set(["negligible", "low", "moderate", "high", "very_high"]);

/** Validate a link payload; returns an error message or null. Numeric sanity:
 *  r2/correlation ranges, non-negative lags, grades in enum, evidence_ref in
 *  doc:/src:/https:// form when present (ADR-0058). */
export function validateLinkInput(input: CreateLinkInput): string | null {
  if (input.from_industry_id === input.to_industry_id) {
    return "from_industry_id와 to_industry_id가 동일합니다.";
  }
  for (const [name, v, lo, hi] of [
    ["r2", input.r2, 0, 1],
    ["correlation", input.correlation, -1, 1],
    ["pass_through_rate", input.pass_through_rate, 0, 1],
  ] as const) {
    if (v != null && (!Number.isFinite(v) || v < lo || v > hi)) {
      return `${name} 값이 허용 범위 [${lo}, ${hi}]를 벗어납니다.`;
    }
  }
  if (input.lag_months != null && (!Number.isInteger(input.lag_months) || input.lag_months < 0)) {
    return "lag_months는 0 이상 정수여야 합니다.";
  }
  if (input.pass_through_lag_months != null && (!Number.isInteger(input.pass_through_lag_months) || input.pass_through_lag_months < 0)) {
    return "pass_through_lag_months는 0 이상 정수여야 합니다.";
  }
  if (input.concentration_hhi != null && (!Number.isFinite(input.concentration_hhi) || input.concentration_hhi < 0)) {
    return "concentration_hhi는 0 이상이어야 합니다.";
  }
  if (input.switching_cost_grade != null && !GRADES.has(input.switching_cost_grade)) {
    return `switching_cost_grade는 negligible|low|moderate|high|very_high 중 하나입니다.`;
  }
  if (input.substitution_threat != null && !GRADES.has(input.substitution_threat)) {
    return `substitution_threat는 negligible|low|moderate|high|very_high 중 하나입니다.`;
  }
  if (input.evidence_ref != null && input.evidence_ref.trim() !== "" && !isValidEvidenceRef(input.evidence_ref)) {
    return "evidence_ref는 doc:<id> · src:<code> · https://… 형식이어야 합니다 (ADR-0058).";
  }
  return null;
}

/** The edge already exists (ADR-0209 D1: key = project, from, to; direction is not part of it). */
export class DuplicateLinkError extends Error {
  constructor(
    readonly existingLinkId: string,
    readonly existingDirection: "upstream" | "downstream",
    readonly existingAssessedAt: string,
  ) {
    super("duplicate_link");
    this.name = "DuplicateLinkError";
  }
}

/** The new edge would close a cycle in the project's links (design 2026-12-09 D1). */
export class LinkCycleError extends Error {
  constructor(readonly cycleIndustryIds: string[], readonly cycleLinkIds: string[]) {
    super("link_cycle");
    this.name = "LinkCycleError";
  }
}

export interface RegisterLinkResult {
  link: ValueChainLinkRow;
  /** true when an Idempotency-Key matched an earlier request by the same actor. */
  replayed: boolean;
}

/** The normalized input that is hashed for the idempotency check (assessed_by is the key scope, not input). */
function linkHashInput(input: CreateLinkInput): Record<string, unknown> {
  return {
    from_industry_id: input.from_industry_id,
    to_industry_id: input.to_industry_id,
    direction: input.direction,
    elasticity: input.elasticity ?? null,
    lag_months: input.lag_months ?? null,
    correlation: input.correlation ?? null,
    r2: input.r2 ?? null,
    pass_through_rate: input.pass_through_rate ?? null,
    pass_through_lag_months: input.pass_through_lag_months ?? null,
    concentration_hhi: input.concentration_hhi ?? null,
    switching_cost_grade: input.switching_cost_grade ?? null,
    substitution_threat: input.substitution_threat ?? null,
    evidence_ref: input.evidence_ref ?? null,
  };
}

/** The LIVE row on the edge (ADR-0210: superseded or retired rows never block a new live row). */
function findEdge(
  db: ReturnType<typeof getDb>,
  edge: { project_id: string; from_industry_id: string; to_industry_id: string },
): DuplicateLinkError | null {
  const row = db
    .query(`SELECT id, direction, assessed_at FROM value_chain_link WHERE project_id = ? AND from_industry_id = ? AND to_industry_id = ? AND ${LIVE_LINK_PREDICATE} ORDER BY assessed_at, id LIMIT 1`)
    .get(edge.project_id, edge.from_industry_id, edge.to_industry_id) as { id: string; direction: "upstream" | "downstream"; assessed_at: string } | null;
  return row ? new DuplicateLinkError(row.id, row.direction, row.assessed_at) : null;
}

/**
 * Register a judged link — ADR-0209. One immediate write transaction: purge
 * expired idempotency rows, replay lookup (before validation, so a replay never
 * re-validates against changed master data), validation, duplicate-edge check,
 * cycle check (LinkCycleError), insert + audit entry (atomic, fixes the old two-statement pair), key row.
 * Replays, duplicates and key misuse write nothing and no audit row.
 *
 * Throws DuplicateLinkError / LinkCycleError / IdempotencyKeyReusedError /
 * IdempotencyResourceGoneError (typed, mapped by the route); validation
 * failures stay plain `value_chain_link_write_rejected` Errors.
 */
export function registerValueChainLink(
  db: ReturnType<typeof getDb>,
  input: CreateLinkInput,
  idempotencyKey: string | null = null,
  now: string = new Date().toISOString(),
): RegisterLinkResult {
  const requestHash = idempotencyKey ? hashRequest(input.project_id, linkHashInput(input)) : "";
  const operation = "value_chain_link.create" as const;
  return db.transaction((): RegisterLinkResult => {
    purgeExpired(db, now);
    if (idempotencyKey) {
      const hit = lookupIdempotency(db, { actor: input.assessed_by, operation, key: idempotencyKey, requestHash });
      if (hit.kind === "replay") {
        // Resolve regardless of liveness (ADR-0210 D7): a create whose row was later revised replays that row.
        const link = getLinkById(db, input.project_id, hit.resourceId);
        if (!link) throw new IdempotencyResourceGoneError(operation);
        return { link, replayed: true };
      }
    }
    const err = validateLinkInput(input);
    if (err) throw new Error(`value_chain_link_write_rejected: ${err}`);
    // Both endpoint industries must exist — FK enforces it, but the friendly
    // error here avoids a raw SQLiteError bubbling to the UI.
    for (const [label, id] of [["from", input.from_industry_id], ["to", input.to_industry_id]] as const) {
      if (!db.query("SELECT id FROM md_industry WHERE id = ?").get(id)) {
        throw new Error(`value_chain_link_write_rejected: ${label} 산업 '${id}'를 md_industry에서 찾을 수 없습니다.`);
      }
    }
    const existing = findEdge(db, input);
    if (existing) throw existing;
    // Live edges only (design link-write-path-protection D1, ADR-0210 interaction): a superseded
    // or retired B -> A never blocks A -> B.
    const closing = findClosingPath(loadLiveLinkEdges(db, input.project_id), input.from_industry_id, input.to_industry_id);
    if (closing) throw new LinkCycleError(closing.industryIds, closing.linkIds);
    const id = ulid();
    try {
      db.run(
        `INSERT INTO value_chain_link (id, project_id, from_industry_id, to_industry_id, direction,
           elasticity, lag_months, correlation, r2, pass_through_rate, pass_through_lag_months,
           concentration_hhi, switching_cost_grade, substitution_threat, evidence_ref, assessed_at, assessed_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, input.project_id, input.from_industry_id, input.to_industry_id, input.direction,
          input.elasticity ?? null, input.lag_months ?? null, input.correlation ?? null, input.r2 ?? null,
          input.pass_through_rate ?? null, input.pass_through_lag_months ?? null, input.concentration_hhi ?? null,
          input.switching_cost_grade ?? null, input.substitution_threat ?? null, input.evidence_ref ?? null, now,
          input.assessed_by],
      );
    } catch (e) {
      // Backstop (ux_value_chain_link_edge_live, migration 0206; was 0204's index) for any other writer.
      if (e instanceof Error && /UNIQUE constraint failed: value_chain_link\./.test(e.message)) {
        const raced = findEdge(db, input);
        if (raced) throw raced;
      }
      throw e;
    }
    appendAudit(db, { actor: input.assessed_by, action: "value_chain_link_create", target: `${input.project_id}:${id}`, now });
    if (idempotencyKey) {
      storeIdempotency(db, { actor: input.assessed_by, operation, key: idempotencyKey, projectId: input.project_id, requestHash, resourceId: id, now });
    }
    return { link: getLinkById(db, input.project_id, id)!, replayed: false };
  }).immediate();
}

export function createValueChainLink(db: ReturnType<typeof getDb>, input: CreateLinkInput): ValueChainLinkRow {
  return registerValueChainLink(db, input).link;
}

/**
 * The project's links. Live rows only by default (ADR-0210 D9); `history: true`
 * returns every version, ordered by edge then assessed_at (design 4.1).
 */
export function listLinks(
  db: ReturnType<typeof getDb>,
  projectId: string,
  opts: { history?: boolean } = {},
): ValueChainLinkRow[] {
  if (opts.history) {
    return db
      .query(
        `SELECT v.*, fi.name_ko AS from_industry_ko, ti.name_ko AS to_industry_ko
         FROM value_chain_link v
         LEFT JOIN md_industry fi ON fi.id = v.from_industry_id
         LEFT JOIN md_industry ti ON ti.id = v.to_industry_id
         WHERE v.project_id = ? ORDER BY v.from_industry_id, v.to_industry_id, v.assessed_at, v.id`,
      )
      .all(projectId) as ValueChainLinkRow[];
  }
  return db
    .query(`SELECT * FROM value_chain_link WHERE project_id = ? AND ${LIVE_LINK_PREDICATE} ORDER BY assessed_at DESC, id DESC`)
    .all(projectId) as ValueChainLinkRow[];
}

/** One link of the project by id, regardless of liveness (replays, revise/retire targets). */
export function getLinkById(db: ReturnType<typeof getDb>, projectId: string, linkId: string): ValueChainLinkRow | null {
  return (db.query("SELECT * FROM value_chain_link WHERE id = ? AND project_id = ?").get(linkId, projectId) as ValueChainLinkRow | null) ?? null;
}

// ---------------------------------------------------------------------------
// Supersede path (ADR-0210, design 2026-12-09-value-chain-link-supersede-design 4.3)
// ---------------------------------------------------------------------------

/** The link id is unknown in this project (also for another project's id, so ids never confirm existence). */
export class LinkNotFoundError extends Error {
  constructor(readonly linkId: string) {
    super("link_not_found");
    this.name = "LinkNotFoundError";
  }
}

/** The target is no longer live; `currentLinkId` is the live row on the same edge, or null when retired. */
export class LinkSupersededError extends Error {
  constructor(readonly linkId: string, readonly currentLinkId: string | null) {
    super("link_superseded");
    this.name = "LinkSupersededError";
  }
}

/** A revision named endpoints that differ from the target's (changing an endpoint is retire + create). */
export class EdgeImmutableError extends Error {
  constructor() {
    super("edge_immutable");
    this.name = "EdgeImmutableError";
  }
}

/** A revise or retire without a non-empty reason. */
export class SupersedeReasonRequiredError extends Error {
  constructor() {
    super("supersede_reason_required");
    this.name = "SupersedeReasonRequiredError";
  }
}

/** A revision whose value fields equal the live row's. */
export class RevisionUnchangedError extends Error {
  constructor(readonly linkId: string) {
    super("revision_unchanged");
    this.name = "RevisionUnchangedError";
  }
}

/** Full replacement of the value fields (design 4.2): an omitted value field is stored as NULL. */
export interface ReviseLinkInput {
  project_id: string;
  /** The row the caller saw (optimistic-concurrency token). */
  link_id: string;
  /** Optional; when present each must equal the target's endpoint (else EdgeImmutableError). */
  from_industry_id?: string;
  to_industry_id?: string;
  direction: "upstream" | "downstream";
  elasticity?: number | null;
  lag_months?: number | null;
  correlation?: number | null;
  r2?: number | null;
  pass_through_rate?: number | null;
  pass_through_lag_months?: number | null;
  concentration_hhi?: number | null;
  switching_cost_grade?: string | null;
  substitution_threat?: string | null;
  evidence_ref?: string | null;
  reason: string;
  /** The calling user (agents act with the caller's permissions; no agent identity). */
  actor: string;
}

export interface RetireLinkInput {
  project_id: string;
  link_id: string;
  reason: string;
  actor: string;
}

export interface ReviseLinkResult {
  /** The successor (the stored successor on a replay, whatever its liveness now). */
  link: ValueChainLinkRow;
  superseded_link_id: string;
  replayed: boolean;
}

export interface RetireLinkResult {
  /** The retired row. */
  link: ValueChainLinkRow;
  replayed: boolean;
}

const VALUE_FIELDS = [
  "direction", "elasticity", "lag_months", "correlation", "r2", "pass_through_rate", "pass_through_lag_months",
  "concentration_hhi", "switching_cost_grade", "substitution_threat", "evidence_ref",
] as const;

function normalizedValues(input: ReviseLinkInput): Record<(typeof VALUE_FIELDS)[number], unknown> {
  const out = {} as Record<(typeof VALUE_FIELDS)[number], unknown>;
  for (const f of VALUE_FIELDS) out[f] = input[f] ?? null;
  return out;
}

/** Load the target in the project and require it live; returns the row. */
function liveTarget(db: ReturnType<typeof getDb>, projectId: string, linkId: string): ValueChainLinkRow {
  const row = getLinkById(db, projectId, linkId);
  if (!row) throw new LinkNotFoundError(linkId);
  if (row.superseded_by !== null) {
    const current = findEdge(db, row);
    throw new LinkSupersededError(linkId, current ? current.existingLinkId : null);
  }
  return row;
}

function requireReason(reason: string | null | undefined): string {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (r === "") throw new SupersedeReasonRequiredError();
  return r;
}

/** A unique-index failure on the supersede path means a concurrent writer made another row live first. */
function isUniqueViolation(e: unknown): boolean {
  return e instanceof Error && /UNIQUE constraint failed: value_chain_link\./.test(e.message);
}

/**
 * Revise a live link — ADR-0210 D5. One immediate transaction: purge, replay
 * lookup (resolves the stored successor regardless of liveness), load target by
 * id AND project (LinkNotFoundError), live check (LinkSupersededError), endpoint
 * immutability, reason, validation, unchanged check, defensive cycle check over
 * the live edges without the target, then the ADR-0056 three-step order the
 * partial live index forces: successor born non-live (superseded_by = own id),
 * predecessor superseded, successor goes live. Audit and key row last.
 * Failures roll back everything; replays and refusals write no audit row.
 */
export function reviseValueChainLink(
  db: ReturnType<typeof getDb>,
  input: ReviseLinkInput,
  idempotencyKey: string | null = null,
  now: string = new Date().toISOString(),
): ReviseLinkResult {
  const operation = "value_chain_link.revise" as const;
  const requestHash = idempotencyKey
    ? hashRequest(input.project_id, {
        link_id: input.link_id,
        from_industry_id: input.from_industry_id ?? null,
        to_industry_id: input.to_industry_id ?? null,
        ...normalizedValues(input),
        reason: typeof input.reason === "string" ? input.reason.trim() : null,
      })
    : "";
  return db.transaction((): ReviseLinkResult => {
    purgeExpired(db, now);
    if (idempotencyKey) {
      const hit = lookupIdempotency(db, { actor: input.actor, operation, key: idempotencyKey, requestHash });
      if (hit.kind === "replay") {
        const link = getLinkById(db, input.project_id, hit.resourceId);
        if (!link) throw new IdempotencyResourceGoneError(operation);
        return { link, superseded_link_id: input.link_id, replayed: true };
      }
    }
    const old = liveTarget(db, input.project_id, input.link_id);
    if ((input.from_industry_id != null && input.from_industry_id !== old.from_industry_id)
      || (input.to_industry_id != null && input.to_industry_id !== old.to_industry_id)) {
      throw new EdgeImmutableError();
    }
    const reason = requireReason(input.reason);
    const values = normalizedValues(input);
    if (values.direction !== "upstream" && values.direction !== "downstream") {
      throw new Error("value_chain_link_write_rejected: direction은 upstream|downstream 중 하나입니다.");
    }
    const err = validateLinkInput({
      ...(values as Omit<CreateLinkInput, "project_id" | "from_industry_id" | "to_industry_id" | "assessed_by">),
      project_id: old.project_id,
      from_industry_id: old.from_industry_id,
      to_industry_id: old.to_industry_id,
      assessed_by: input.actor,
    });
    if (err) throw new Error(`value_chain_link_write_rejected: ${err}`);
    if (VALUE_FIELDS.every((f) => values[f] === (old[f] ?? null))) throw new RevisionUnchangedError(old.id);
    // Endpoints are immutable, so a revision cannot change the topology; this only refuses to
    // add a version on a project that already holds a cycle through this edge (retire is the fix).
    const others = loadLiveLinkEdges(db, old.project_id).filter((e) => e.id !== old.id);
    const closing = findClosingPath(others, old.from_industry_id, old.to_industry_id);
    if (closing) throw new LinkCycleError(closing.industryIds, closing.linkIds);

    const id = ulid();
    try {
      // Step 1: successor born non-live (superseded_by = own id, superseded_at NULL so the trigger allows step 3).
      db.run(
        `INSERT INTO value_chain_link (id, project_id, from_industry_id, to_industry_id, direction,
           elasticity, lag_months, correlation, r2, pass_through_rate, pass_through_lag_months,
           concentration_hhi, switching_cost_grade, substitution_threat, evidence_ref, assessed_at, assessed_by,
           superseded_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, old.project_id, old.from_industry_id, old.to_industry_id, values.direction as string,
          values.elasticity as number | null, values.lag_months as number | null, values.correlation as number | null,
          values.r2 as number | null, values.pass_through_rate as number | null, values.pass_through_lag_months as number | null,
          values.concentration_hhi as number | null, values.switching_cost_grade as string | null,
          values.substitution_threat as string | null, values.evidence_ref as string | null, now, input.actor, id],
      );
      // Step 2: predecessor superseded (guarded on liveness, so a raced writer cannot be overwritten).
      const res = db.run(
        `UPDATE value_chain_link SET superseded_by = ?, superseded_at = ?, superseded_actor = ?, supersede_reason = ?
          WHERE id = ? AND ${LIVE_LINK_PREDICATE}`,
        [id, now, input.actor, reason, old.id],
      );
      if (res.changes !== 1) throw new LinkSupersededError(old.id, findEdge(db, old)?.existingLinkId ?? null);
      // Step 3: successor goes live.
      db.run("UPDATE value_chain_link SET superseded_by = NULL WHERE id = ?", [id]);
    } catch (e) {
      if (isUniqueViolation(e)) throw new LinkSupersededError(old.id, findEdge(db, old)?.existingLinkId ?? null);
      throw e;
    }
    appendAudit(db, { actor: input.actor, action: "value_chain_link_revise", target: `${old.project_id}:${old.id}->${id}`, now });
    if (idempotencyKey) {
      storeIdempotency(db, { actor: input.actor, operation, key: idempotencyKey, projectId: old.project_id, requestHash, resourceId: id, now });
    }
    return { link: getLinkById(db, old.project_id, id)!, superseded_link_id: old.id, replayed: false };
  }).immediate();
}

/**
 * Retire a live link without successor — ADR-0210 D5. Same guards as revise,
 * then one UPDATE setting superseded_by to the row's own id (ADR-0056 retire
 * signature) with time, actor and reason; the row is frozen from then on.
 */
export function retireValueChainLink(
  db: ReturnType<typeof getDb>,
  input: RetireLinkInput,
  idempotencyKey: string | null = null,
  now: string = new Date().toISOString(),
): RetireLinkResult {
  const operation = "value_chain_link.retire" as const;
  const requestHash = idempotencyKey
    ? hashRequest(input.project_id, { link_id: input.link_id, reason: typeof input.reason === "string" ? input.reason.trim() : null })
    : "";
  return db.transaction((): RetireLinkResult => {
    purgeExpired(db, now);
    if (idempotencyKey) {
      const hit = lookupIdempotency(db, { actor: input.actor, operation, key: idempotencyKey, requestHash });
      if (hit.kind === "replay") {
        const link = getLinkById(db, input.project_id, hit.resourceId);
        if (!link) throw new IdempotencyResourceGoneError(operation);
        return { link, replayed: true };
      }
    }
    const old = liveTarget(db, input.project_id, input.link_id);
    const reason = requireReason(input.reason);
    const res = db.run(
      `UPDATE value_chain_link SET superseded_by = id, superseded_at = ?, superseded_actor = ?, supersede_reason = ?
        WHERE id = ? AND ${LIVE_LINK_PREDICATE}`,
      [now, input.actor, reason, old.id],
    );
    if (res.changes !== 1) throw new LinkSupersededError(old.id, findEdge(db, old)?.existingLinkId ?? null);
    appendAudit(db, { actor: input.actor, action: "value_chain_link_retire", target: `${old.project_id}:${old.id}`, now });
    if (idempotencyKey) {
      storeIdempotency(db, { actor: input.actor, operation, key: idempotencyKey, projectId: old.project_id, requestHash, resourceId: old.id, now });
    }
    return { link: getLinkById(db, old.project_id, old.id)!, replayed: false };
  }).immediate();
}
