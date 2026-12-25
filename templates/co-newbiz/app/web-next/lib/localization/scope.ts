// Localization policy guards (ADR-0237 decision 8 / design 2026-12-19-multilingual-coverage §12.3):
//   - MNPI-flagged projects (project_classification.mnpi_flag = 1) are excluded
//     from eager enqueue, on-demand requests and backfill; they stay source-locale.
//   - A real user requester must still be an active project member for the
//     entity's project (same repository-layer membership visibility as reads).
// Service/pipeline/script actors (no app_user row, e.g. "market-sizing-pipeline"
// or "script:localize-backfill") are scope-checked for MNPI but not membership.
import type { Database, SQLQueryBindings } from "bun:sqlite";

export type LocalizationPolicyReason = "mnpi_refused" | "membership_required";

export class LocalizationPolicyError extends Error {
  readonly reason: LocalizationPolicyReason;
  constructor(reason: LocalizationPolicyReason, message?: string) {
    super(message ?? `localization refused: ${reason}`);
    this.name = "LocalizationPolicyError";
    this.reason = reason;
  }
}

export function isLocalizationPolicyError(err: unknown): err is LocalizationPolicyError {
  return err instanceof LocalizationPolicyError;
}

export interface LocalizationScope {
  projectId: string | null;
  opportunityId: string | null;
}

export interface LocalizationPolicyResult {
  allowed: boolean;
  reason: LocalizationPolicyReason | null;
  projectId: string | null;
  opportunityId: string | null;
}

type Db = Database;

function one<T>(db: Db, sql: string, ...params: SQLQueryBindings[]): T | null {
  try {
    return (db.query(sql).get(...params) as T | null) ?? null;
  } catch {
    return null; // minimal/fixture schemas without this relation
  }
}

function opportunityScope(db: Db, opportunityId: string | null): LocalizationScope {
  if (!opportunityId) return { projectId: null, opportunityId: null };
  const row = one<{ project_id: string | null }>(
    db,
    `SELECT COALESCE(o.project_id, p.id) AS project_id
     FROM opportunity o
     LEFT JOIN md_project p ON p.source_opportunity_id = o.id
     WHERE o.id = ?
     LIMIT 1`,
    opportunityId,
  );
  return { projectId: row?.project_id ?? null, opportunityId };
}

function tableProjectScope(db: Db, table: string, entityId: string): LocalizationScope {
  const row = one<{ project_id: string | null }>(db, `SELECT project_id FROM ${table} WHERE id = ? LIMIT 1`, entityId);
  return { projectId: row?.project_id ?? null, opportunityId: null };
}

/** Resolve the owning project/opportunity for any manifest entity type.
 * Unknown or unresolved entities yield null scope (allowed); every lookup is
 * parameterized and wrapped so partial fixture schemas do not crash. */
export function resolveLocalizationScope(db: Db, entityType: string, entityId: string): LocalizationScope {
  switch (entityType) {
    case "market_sizing_version": {
      const row = one<{ opportunity_id: string | null; project_id: string | null }>(
        db,
        `SELECT o.id AS opportunity_id, COALESCE(o.project_id, p.id) AS project_id
         FROM market_sizing_version v
         LEFT JOIN opportunity o ON o.sizing_version_id = v.id OR o.sizing_analysis_id = v.analysis_id
         LEFT JOIN md_project p ON p.source_opportunity_id = o.id
         WHERE v.id = ?
         ORDER BY CASE WHEN o.project_id IS NOT NULL OR p.id IS NOT NULL THEN 0 ELSE 1 END, o.id
         LIMIT 1`,
        entityId,
      );
      return { projectId: row?.project_id ?? null, opportunityId: row?.opportunity_id ?? null };
    }
    case "opportunity":
    case "opportunity_factors":
    case "opportunity_target_universe":
    case "opportunity_capability_gap":
      return opportunityScope(db, entityId);
    case "opportunity_sketch_version": {
      const row = one<{ opportunity_id: string | null }>(
        db,
        "SELECT opportunity_id FROM opportunity_sketch_version WHERE id = ? LIMIT 1",
        entityId,
      );
      return opportunityScope(db, row?.opportunity_id ?? null);
    }
    case "synergy_version": {
      const row = one<{ opportunity_id: string | null }>(
        db,
        `SELECT sa.opportunity_id
         FROM synergy_version v
         LEFT JOIN synergy_analysis sa ON sa.id = v.analysis_id
         WHERE v.id = ?
         LIMIT 1`,
        entityId,
      );
      return opportunityScope(db, row?.opportunity_id ?? null);
    }
    case "opportunity_deal_shape_evaluation": {
      const row = one<{ opportunity_id: string | null }>(
        db,
        "SELECT opportunity_id FROM opportunity_deal_shape_evaluation WHERE id = ? LIMIT 1",
        entityId,
      );
      if (row?.opportunity_id) return opportunityScope(db, row.opportunity_id);
      return opportunityScope(db, entityId);
    }
    case "brownfield_eval_draft_version": {
      const row = one<{ opportunity_id: string | null }>(
        db,
        `SELECT t.opportunity_id
         FROM brownfield_eval_draft_version v
         LEFT JOIN brownfield_target t ON t.id = v.brownfield_target_id
         WHERE v.id = ?
         LIMIT 1`,
        entityId,
      );
      return opportunityScope(db, row?.opportunity_id ?? null);
    }
    case "entry_market": {
      const row = one<{ opportunity_id: string | null }>(
        db,
        "SELECT opportunity_id FROM entry_market WHERE id = ? LIMIT 1",
        entityId,
      );
      return opportunityScope(db, row?.opportunity_id ?? null);
    }
    case "entry_market_step": {
      const row = one<{ opportunity_id: string | null }>(
        db,
        `SELECT m.opportunity_id
         FROM entry_market_step s
         LEFT JOIN entry_market m ON m.id = s.entry_market_id
         WHERE s.id = ?
         LIMIT 1`,
        entityId,
      );
      return opportunityScope(db, row?.opportunity_id ?? null);
    }
    case "synergy_linkage_item": {
      const row = one<{ opportunity_id: string | null }>(
        db,
        `SELECT sa.opportunity_id
         FROM synergy_linkage_item i
         LEFT JOIN synergy_analysis sa ON sa.id = i.analysis_id
         WHERE i.id = ?
         LIMIT 1`,
        entityId,
      );
      return opportunityScope(db, row?.opportunity_id ?? null);
    }
    case "route_decision": {
      const row = one<{ opportunity_id: string | null; project_id: string | null }>(
        db,
        `SELECT COALESCE(project_id, o.project_id) AS project_id, opportunity_id
         FROM route_decision
         LEFT JOIN opportunity o ON o.id = route_decision.opportunity_id
         WHERE route_decision.id = ?
         LIMIT 1`,
        entityId,
      );
      return { projectId: row?.project_id ?? null, opportunityId: row?.opportunity_id ?? null };
    }
    case "route_decision_score": {
      const row = one<{ opportunity_id: string | null; project_id: string | null }>(
        db,
        `SELECT d.opportunity_id, COALESCE(d.project_id, o.project_id) AS project_id
         FROM route_decision_score s
         LEFT JOIN route_decision d ON d.id = s.decision_id
         LEFT JOIN opportunity o ON o.id = d.opportunity_id
         WHERE s.id = ?
         LIMIT 1`,
        entityId,
      );
      return { projectId: row?.project_id ?? null, opportunityId: row?.opportunity_id ?? null };
    }
    case "greenfield_assessment":
    case "brownfield_target": {
      const row = one<{ opportunity_id: string | null }>(
        db,
        `SELECT opportunity_id FROM ${entityType} WHERE id = ? LIMIT 1`,
        entityId,
      );
      return opportunityScope(db, row?.opportunity_id ?? null);
    }
    case "business_case_line": {
      const row = one<{ project_id: string | null }>(
        db,
        `SELECT m.project_id
         FROM business_case_line l
         LEFT JOIN business_case_model m ON m.id = l.model_id
         WHERE l.id = ?
         LIMIT 1`,
        entityId,
      );
      return { projectId: row?.project_id ?? null, opportunityId: null };
    }
    case "wacc_component": {
      const row = one<{ project_id: string | null }>(
        db,
        `SELECT COALESCE(p.id, pr.project_id, m.project_id) AS project_id
         FROM assumption a
         LEFT JOIN md_project p ON p.id = a.run_id
         LEFT JOIN process_run pr ON pr.id = a.run_id
         LEFT JOIN business_case_model m ON m.id = a.run_id
         WHERE a.id = ?
         LIMIT 1`,
        entityId,
      );
      return { projectId: row?.project_id ?? null, opportunityId: null };
    }
    case "committee_minutes": {
      const row = one<{ project_id: string | null }>(
        db,
        "SELECT project_id FROM process_run WHERE id = ? LIMIT 1",
        entityId,
      );
      return { projectId: row?.project_id ?? null, opportunityId: null };
    }
    case "project_checklist_item_custom":
    case "dd_finding":
    case "risk_assessment_ledger":
    case "project_checklist_item_state":
    case "financing_sources_uses":
    case "incentive":
    case "site":
    case "permit":
    case "certification":
    case "ic_review_step_record":
    case "venture_transition_decision":
    case "business_case_model":
    case "valuation_simulation":
    case "target_costing_analysis":
      return tableProjectScope(db, entityType, entityId);
    // Default includes company-level version entities such as
    // company_profile_version: they are not project/opportunity scoped by
    // design (no project classification or project membership to check), so
    // they stay allowed for business actors and MNPI/membership enforcement
    // applies to project-scoped artifacts.
    default:
      return { projectId: null, opportunityId: null };
  }
}

function isRealUserActor(db: Db, actor: string | null | undefined): boolean {
  if (!actor || actor.trim() === "") return false;
  const row =
    one<{ ok: number }>(db, "SELECT 1 AS ok FROM app_user WHERE user_id = ? LIMIT 1", actor) ??
    one<{ ok: number }>(db, "SELECT 1 AS ok FROM app_user WHERE id = ? LIMIT 1", actor);
  return Boolean(row);
}

export function localizationPolicyCheck(
  db: Db,
  args: {
    entityType: string;
    entityId: string;
    actor?: string | null;
    projectId?: string | null;
    opportunityId?: string | null;
  },
): LocalizationPolicyResult {
  const resolved =
    args.projectId !== undefined && args.projectId !== null
      ? { projectId: args.projectId, opportunityId: args.opportunityId ?? null }
      : resolveLocalizationScope(db, args.entityType, args.entityId);
  const projectId = resolved.projectId;
  if (projectId) {
    const classification = one<{ mnpi_flag: number }>(
      db,
      "SELECT mnpi_flag FROM project_classification WHERE project_id = ? LIMIT 1",
      projectId,
    );
    if (classification?.mnpi_flag === 1) {
      return { allowed: false, reason: "mnpi_refused", projectId, opportunityId: resolved.opportunityId };
    }
    if (isRealUserActor(db, args.actor)) {
      const membership = one<{ ok: number }>(
        db,
        "SELECT 1 AS ok FROM project_member WHERE project_id = ? AND user_id = ? AND revoked_at IS NULL LIMIT 1",
        projectId,
        args.actor ?? "",
      );
      if (!membership) {
        return { allowed: false, reason: "membership_required", projectId, opportunityId: resolved.opportunityId };
      }
    }
  }
  return { allowed: true, reason: null, projectId, opportunityId: resolved.opportunityId };
}

export function assertLocalizationPolicy(
  db: Db,
  args: {
    entityType: string;
    entityId: string;
    actor?: string | null;
    projectId?: string | null;
    opportunityId?: string | null;
  },
): LocalizationScope {
  const result = localizationPolicyCheck(db, args);
  if (!result.allowed) {
    throw new LocalizationPolicyError(
      result.reason ?? "membership_required",
      result.reason === "mnpi_refused"
        ? "localization refused: MNPI-flagged project content is not machine-translated"
        : "localization refused: requester is not an active member of the project",
    );
  }
  return { projectId: result.projectId, opportunityId: result.opportunityId };
}
