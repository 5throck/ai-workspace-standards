// GET /api/agents/contexts — scope selector options for /agents (design
// 2026-12-21-agents-full-domain-workspace-design §2.1). The ONLY source for
// project/opportunity selector options: projects come from listVisibleProjectsFor
// (membership + wall_group + MNPI exclusion for machine principals, MNPI insider
// check for cookies), opportunities are unpromoted (shared) or promoted to a
// visible project. Admin is blocked by requireBusinessActor (ADR-0146).
import { getDb } from "../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../lib/auth.ts";
import { ok } from "../../../../lib/envelope.ts";
import { resolveRequestLocale } from "../../../../lib/request-locale.ts";
import { listAgentContexts } from "../../../../lib/agent-context/scope.ts";

export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db });
  const contexts = listAgentContexts(auth.auth, db, locale);
  return ok(contexts, 200, {
    projects: contexts.projects.length,
    opportunities: contexts.opportunities.length,
  });
}
