// GET /api/agents/history — the caller's own agent queries/chains, with
// visibility re-checked at read time (design 2026-12-21-agents-full-domain-
// workspace-design §3 rule 9). Audit targets carry scope ids only (no raw query
// text); a revoked membership or hidden project returns a neutral restricted row
// without id or name.
import { getDb } from "../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../lib/auth.ts";
import { ok } from "../../../../lib/envelope.ts";
import { resolveVisibleProjectForAgent } from "../../../../lib/agent-context/scope.ts";

export interface AgentHistoryEntry {
  action: "agent_query" | "agent_chain_run";
  agentKey: string;
  kind: "global" | "opportunity" | "project" | "restricted";
  ref?: string;
  label?: string;
  restricted?: true;
  createdAt: string;
}

export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  const denied = requireBusinessActor(ctx, "read");
  if (denied) return denied;
  const db = getDb();
  const url = new URL(request.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 50), 1), 100);
  const rows = db
    .query(
      `SELECT action, target, created_at FROM audit_log
        WHERE actor_user_id = ? AND action IN ('agent_query', 'agent_chain_run')
        ORDER BY created_at DESC, id DESC LIMIT ?`,
    )
    .all(ctx.userId, limit) as Array<{ action: "agent_query" | "agent_chain_run"; target: string; created_at: string }>;

  const entries: AgentHistoryEntry[] = [];
  for (const row of rows) {
    if (row.action === "agent_chain_run") {
      const oppId = row.target.split(":")[1] ?? "";
      const opp = oppId
        ? (db
            .query("SELECT id, name, project_id FROM opportunity WHERE id = ? AND deleted_at IS NULL LIMIT 1")
            .get(oppId) as { id: string; name: string; project_id: string | null } | undefined)
        : undefined;
      if (!opp) {
        entries.push({
          action: row.action,
          agentKey: "opportunity_evaluation",
          kind: "restricted",
          restricted: true,
          createdAt: row.created_at,
        });
        continue;
      }
      if (opp.project_id) {
        const project = resolveVisibleProjectForAgent(ctx, opp.project_id, db, {
          includeClosed: true,
          includeDeleted: true,
          log: false,
        });
        if (!project) {
          entries.push({
            action: row.action,
            agentKey: "opportunity_evaluation",
            kind: "restricted",
            restricted: true,
            createdAt: row.created_at,
          });
          continue;
        }
        entries.push({
          action: row.action,
          agentKey: "opportunity_evaluation",
          kind: "opportunity",
          ref: opp.id,
          label: opp.name,
          createdAt: row.created_at,
        });
      } else {
        entries.push({
          action: row.action,
          agentKey: "opportunity_evaluation",
          kind: "opportunity",
          ref: opp.id,
          label: opp.name,
          createdAt: row.created_at,
        });
      }
      continue;
    }
    const parts = row.target.split(":");
    const kind = parts[0];
    const ref = parts[1] ?? "";
    const agentKey = parts[2] ?? "pm";
    if (kind === "global" || ref === "global") {
      entries.push({ action: row.action, agentKey, kind: "global", createdAt: row.created_at });
      continue;
    }
    if (kind === "project") {
      const project = resolveVisibleProjectForAgent(ctx, ref, db, {
        includeClosed: true,
        includeDeleted: true,
        log: false,
      });
      if (!project) {
        entries.push({
          action: row.action,
          agentKey,
          kind: "restricted",
          restricted: true,
          createdAt: row.created_at,
        });
        continue;
      }
      entries.push({
        action: row.action,
        agentKey,
        kind: "project",
        ref: project.id,
        label: project.project_name ?? project.project_no,
        createdAt: row.created_at,
      });
      continue;
    }
    if (kind === "opportunity") {
      const opp = db
        .query("SELECT id, name, project_id FROM opportunity WHERE id = ? AND deleted_at IS NULL LIMIT 1")
        .get(ref) as { id: string; name: string; project_id: string | null } | undefined;
      if (!opp) {
        entries.push({ action: row.action, agentKey, kind: "restricted", restricted: true, createdAt: row.created_at });
        continue;
      }
      if (opp.project_id) {
        const project = resolveVisibleProjectForAgent(ctx, opp.project_id, db, {
          includeClosed: true,
          includeDeleted: true,
          log: false,
        });
        if (!project) {
          entries.push({
            action: row.action,
            agentKey,
            kind: "restricted",
            restricted: true,
            createdAt: row.created_at,
          });
          continue;
        }
      }
      entries.push({
        action: row.action,
        agentKey,
        kind: "opportunity",
        ref: opp.id,
        label: opp.name,
        createdAt: row.created_at,
      });
      continue;
    }
    entries.push({ action: row.action, agentKey, kind: "restricted", restricted: true, createdAt: row.created_at });
  }
  return ok(entries, 200, { count: entries.length });
}
