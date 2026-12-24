// Agent workspace scope resolver (design 2026-12-21-agents-full-domain-workspace-design,
// ADR-0239). Single gate for every agent query and context lookup:
//   - global: shared knowledge only (library/wiki/glossary/strategy/flows/stages)
//   - opportunity: unpromoted opportunities are shared pre-project intelligence;
//     promoted opportunities require visibility of their project
//   - project: active project membership + wall_group + MNPI insider check
// Non-visible, unknown, admin and MNPI-non-insider contexts all resolve to the
// same `context_not_found` error (no existence oracle).
import type { Database } from "bun:sqlite";
import { getDb } from "../../../../db/client.ts";
import { logDataAccess } from "../../../../db/lib/access-control.ts";
import type { AuthContext } from "../auth.ts";
import { listVisibleProjectsFor, visibleProject } from "../project-visibility.ts";
import { STAGE_META, type StageMetaId } from "../stage-meta.ts";
import { catalogText } from "../localization/prose.ts";
import { PM_CATALOG } from "../pm-catalog.generated.ts";
import { evaluateProcess } from "../process-flow.ts";

export type AgentScopeKind = "global" | "opportunity" | "project";

export interface AgentScopeInput {
  kind: AgentScopeKind;
  opportunityId?: string;
  projectId?: string;
  stageId?: string;
}

export interface ResolvedProjectScope {
  id: string;
  project_no: string;
  project_name: string | null;
  track: string | null;
  status: string;
  mnpi: boolean;
}

export interface ResolvedOpportunityScope {
  id: string;
  name: string;
  market_scope: string | null;
  status: string;
  rationale: string | null;
  attractiveness_score: number | null;
  synergy_score: number | null;
  project_id: string | null;
}

export interface ResolvedScope {
  kind: AgentScopeKind;
  stageId?: StageMetaId;
  opportunityId?: string;
  projectId?: string;
  opportunity?: ResolvedOpportunityScope;
  project?: ResolvedProjectScope;
}

export class AgentScopeError extends Error {
  constructor(
    readonly code: "context_not_found" | "invalid_request",
    readonly status: 404 | 400,
    message: string,
  ) {
    super(message);
    this.name = "AgentScopeError";
  }
}

const STAGE_IDS = new Set<string>(STAGE_META.map((s) => s.id));

export function isStageId(value: unknown): value is StageMetaId {
  return typeof value === "string" && STAGE_IDS.has(value);
}

function contextNotFound(): AgentScopeError {
  return new AgentScopeError("context_not_found", 404, "This context is unavailable.");
}

function isActiveInsider(db: Database, projectId: string, userId: string): boolean {
  const row = db
    .query("SELECT 1 FROM insider_list WHERE project_id = ? AND user_id = ? AND removed_at IS NULL LIMIT 1")
    .get(projectId, userId);
  return !!row;
}

function isMnpiProject(db: Database, projectId: string): boolean {
  try {
    const row = db
      .query("SELECT mnpi_flag FROM project_classification WHERE project_id = ? LIMIT 1")
      .get(projectId) as { mnpi_flag: number } | null;
    return row?.mnpi_flag === 1;
  } catch {
    // Fail closed: an unreadable classification must not expose an MNPI project.
    return true;
  }
}

/**
 * Resolve a visible project for the caller, applying membership, wall_group,
 * admin block (visibleProject returns null for admins), MNPI insider check and
 * data-access logging. Returns null when the caller must not see the project.
 */
export function resolveVisibleProjectForAgent(
  ctx: AuthContext,
  projectId: string,
  db: Database,
  opts: { includeClosed?: boolean; includeDeleted?: boolean; log?: boolean } = {},
): ResolvedProjectScope | null {
  if (!projectId) return null;
  const row = visibleProject(ctx, projectId, {
    includeClosed: opts.includeClosed ?? false,
    includeDeleted: opts.includeDeleted ?? false,
  });
  if (!row) return null;
  const mnpi = isMnpiProject(db, projectId);
  if (mnpi && !isActiveInsider(db, projectId, ctx.userId)) return null;
  if (opts.log !== false) {
    try {
      logDataAccess(db, {
        userId: ctx.userId,
        tableKey: "md_project",
        recordRef: projectId,
        projectId,
        action: "read",
        at: new Date().toISOString(),
      });
    } catch {
      // access log failure must not widen access; ignore only the log write
    }
  }
  return {
    id: row.id,
    project_no: row.project_no,
    project_name: row.project_name ?? null,
    track: row.track ?? null,
    status: row.status ?? "open",
    mnpi,
  };
}

interface OpportunityRow {
  id: string;
  name: string;
  market_scope: string | null;
  status: string;
  rationale: string | null;
  attractiveness_score: number | null;
  synergy_score: number | null;
  project_id: string | null;
}

function resolveOpportunity(
  ctx: AuthContext,
  opportunityId: string,
  db: Database,
): { opportunity: ResolvedOpportunityScope; projectId: string | null } {
  if (!opportunityId) throw contextNotFound();
  let row: OpportunityRow | null = null;
  try {
    row = (db
      .query(
        `SELECT id, name, market_scope, status, rationale, attractiveness_score, synergy_score, project_id
           FROM opportunity WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      )
      .get(opportunityId) ?? null) as OpportunityRow | null;
  } catch {
    throw contextNotFound();
  }
  if (!row) throw contextNotFound();
  let projectId: string | null = null;
  if (row.project_id) {
    const project = resolveVisibleProjectForAgent(ctx, row.project_id, db, { log: true });
    if (!project) throw contextNotFound();
    projectId = project.id;
  }
  return {
    opportunity: {
      id: row.id,
      name: row.name,
      market_scope: row.market_scope,
      status: row.status,
      rationale: row.rationale,
      attractiveness_score: row.attractiveness_score,
      synergy_score: row.synergy_score,
      project_id: row.project_id,
    },
    projectId,
  };
}

/** Resolve and authorize an agent scope; throws AgentScopeError on any refusal. */
export function resolveAgentScope(
  ctx: AuthContext,
  input: AgentScopeInput,
  db: Database = getDb(),
  opts: { stageId?: string } = {},
): ResolvedScope {
  const stageId = opts.stageId ?? input.stageId;
  if (stageId !== undefined && !isStageId(stageId)) {
    throw new AgentScopeError("invalid_request", 400, "Invalid stageId.");
  }
  const normalizedStage = stageId as StageMetaId | undefined;
  if (input.kind === "global") {
    return { kind: "global", ...(normalizedStage ? { stageId: normalizedStage } : {}) };
  }
  if (input.kind === "project") {
    if (!input.projectId) throw contextNotFound();
    const project = resolveVisibleProjectForAgent(ctx, input.projectId, db, { log: true });
    if (!project) throw contextNotFound();
    return {
      kind: "project",
      projectId: project.id,
      project,
      ...(normalizedStage ? { stageId: normalizedStage } : {}),
    };
  }
  if (input.kind === "opportunity") {
    if (!input.opportunityId) throw contextNotFound();
    const { opportunity, projectId } = resolveOpportunity(ctx, input.opportunityId, db);
    return {
      kind: "opportunity",
      opportunityId: opportunity.id,
      ...(projectId ? { projectId } : {}),
      opportunity,
      ...(normalizedStage ? { stageId: normalizedStage } : {}),
    };
  }
  throw new AgentScopeError("invalid_request", 400, "Invalid scope kind.");
}

export interface AgentContextProject {
  id: string;
  name: string;
  project_no: string;
  track: string | null;
  stage: string | null;
  mnpi: boolean;
}

export interface AgentContextOpportunity {
  id: string;
  name: string;
  status: string;
  stage: string | null;
  project_id: string | null;
}

export interface AgentContextsResponse {
  role: string;
  canQuery: boolean;
  global: {
    stages: Array<{
      id: StageMetaId;
      name: string;
      objective: string;
      applicableTracks: string[];
      agents: string[];
    }>;
    knowledge: string[];
  };
  opportunities: AgentContextOpportunity[];
  projects: AgentContextProject[];
}

function stageName(locale: string, id: StageMetaId): string {
  return catalogText(locale, `payload.stage_names.${id}`);
}

function stageObjective(locale: string, id: StageMetaId): string {
  return catalogText(locale, `payload.stage_objectives.${id}`);
}

/** Context options for the /agents selectors — the ONLY source for project/opportunity lists. */
export function listAgentContexts(ctx: AuthContext, db: Database, locale: string): AgentContextsResponse {
  const visibleProjects = listVisibleProjectsFor(ctx, { includeClosed: false });
  const projects: AgentContextProject[] = [];
  for (const p of visibleProjects) {
    const mnpi = isMnpiProject(db, p.id);
    if (mnpi && !isActiveInsider(db, p.id, ctx.userId)) continue;
    let stage: string | null = null;
    try {
      stage = evaluateProcess({ type: "project", id: p.id }).currentStage ?? null;
    } catch {
      stage = null;
    }
    projects.push({
      id: p.id,
      name: p.project_name ?? p.project_no,
      project_no: p.project_no,
      track: p.track ?? null,
      stage,
      mnpi,
    });
  }
  const visibleProjectIds = new Set(projects.map((p) => p.id));
  let opportunityRows: Array<{
    id: string;
    name: string;
    status: string;
    project_id: string | null;
  }> = [];
  try {
    // Filter visibility in SQL BEFORE the LIMIT so invisible promoted
    // opportunities cannot crowd visible/shared ones out of the selector.
    const visibleIds = [...visibleProjectIds];
    const visibilityClause =
      visibleIds.length > 0
        ? `AND (project_id IS NULL OR project_id IN (${visibleIds.map(() => "?").join(",")}))`
        : "AND project_id IS NULL";
    opportunityRows = db
      .query(
        `SELECT id, name, status, project_id FROM opportunity
          WHERE deleted_at IS NULL ${visibilityClause}
          ORDER BY created_at DESC
          LIMIT 200`,
      )
      .all(...visibleIds) as typeof opportunityRows;
  } catch {
    opportunityRows = [];
  }
  const opportunities: AgentContextOpportunity[] = [];
  for (const o of opportunityRows) {
    if (o.project_id && !visibleProjectIds.has(o.project_id)) continue;
    let stage: string | null = null;
    try {
      stage = evaluateProcess({ type: "opportunity", id: o.id }).currentStage ?? null;
    } catch {
      stage = null;
    }
    opportunities.push({
      id: o.id,
      name: o.name,
      status: o.status,
      stage,
      project_id: o.project_id,
    });
  }
  const agentsByStage = new Map<string, string[]>();
  for (const entry of Object.values(PM_CATALOG)) {
    if (!entry.stageId || !entry.agentKey) continue;
    const list = agentsByStage.get(entry.stageId) ?? [];
    if (!list.includes(entry.agentKey)) list.push(entry.agentKey);
    agentsByStage.set(entry.stageId, list);
  }
  const stages = STAGE_META.map((s) => ({
    id: s.id,
    name: stageName(locale, s.id),
    objective: stageObjective(locale, s.id),
    applicableTracks: [...s.applicableTracks],
    agents: (agentsByStage.get(s.id) ?? []).sort(),
  }));
  return {
    role: ctx.role,
    canQuery: ctx.role !== "admin" && ctx.role !== "viewer",
    global: {
      stages,
      knowledge: ["library", "wiki", "glossary", "strategy", "flows"],
    },
    opportunities,
    projects,
  };
}

/** Localized stage label helper for providers (same catalog keys as stage-meta). */
export function localizedStageMeta(locale: string, id: StageMetaId): { name: string; objective: string } {
  return { name: stageName(locale, id), objective: stageObjective(locale, id) };
}
