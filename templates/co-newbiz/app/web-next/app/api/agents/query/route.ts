// ADR-0128 / ADR-0239 — runtime PM agent query endpoint. Every query resolves
// an authorized scope first (global / opportunity / project), assembles context
// only from that scope, and runs through the PM router + LLM seam (run ledger
// recorded). Outputs stay proposal-only — decisions are recorded only through
// the existing human gate UI (boundary #2).
import { getDb } from "../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../lib/auth.ts";
import { badRequest, fail, ok } from "../../../../lib/envelope.ts";
import { routeTask } from "../../../../lib/pm-router.ts";
import { resolveRequestLocale } from "../../../../lib/request-locale.ts";
import { runOpportunityEvaluationChain, chainAsk } from "../../../../lib/agent-chains.ts";
import { completeOrFallback } from "../../../../lib/llm.ts";
import { renderPrompt } from "../../../../lib/prompts.ts";
import { prose } from "../../../../lib/localization/prose.ts";
import { translateProseRef } from "../../../../lib/localization/server-prose.ts";
import { AGENT_REGISTRY } from "../../../../lib/agent-registry.generated.ts";
import {
  AgentQueryContractError,
  parseAgentQueryBody,
  type ParsedAgentQuery,
} from "../../../../lib/agent-query-contract.ts";
import { AgentScopeError, resolveAgentScope, type ResolvedScope } from "../../../../lib/agent-context/scope.ts";
import { buildAgentContext } from "../../../../lib/agent-context/providers.ts";
import { checkAgentQueryRateLimit } from "../../../../lib/agent-rate-limit.ts";

export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctxUser = auth.auth;
  const denied = requireBusinessActor(ctxUser, "write", {
    viewerMessage: "Agent queries require the analyst role or higher.",
  });
  if (denied) return denied;

  // Resolve the output locale before the request body is consumed (the resolver
  // reads a cloned body to honor an explicit `locale` value).
  const outputLocale = await resolveRequestLocale(request, { userId: ctxUser.userId });
  const rawBody = await request.json().catch(() => null);
  let parsed: ParsedAgentQuery;
  try {
    parsed = parseAgentQueryBody(rawBody);
  } catch (err) {
    if (err instanceof AgentQueryContractError) return badRequest("invalid_request", err.message);
    throw err;
  }

  // Rate limit before scope resolution so invalid/unauthorized probes are throttled too.
  const rate = checkAgentQueryRateLimit(ctxUser.userId);
  if (!rate.allowed) {
    return fail(429, "rate_limited", "Too many agent queries. Try again later.", {
      retryAfterSeconds: rate.retryAfterSeconds,
    });
  }

  const db = getDb();
  let scope: ResolvedScope;
  try {
    scope = resolveAgentScope(ctxUser, parsed.scopeInput, db, {
      ...(parsed.stageId ? { stageId: parsed.stageId } : {}),
    });
  } catch (err) {
    if (err instanceof AgentScopeError) return fail(err.status, err.code, err.message);
    throw err;
  }

  const context = buildAgentContext(scope, parsed.query, outputLocale, db, parsed.domains);
  const routeCtx = {
    opportunityId: scope.opportunityId,
    projectId: scope.projectId,
    industryName: parsed.industryName,
  };
  const decision = await routeTask(parsed.query, routeCtx, outputLocale);
  const scopeEcho = {
    kind: scope.kind,
    ...(scope.opportunityId ? { id: scope.opportunityId } : {}),
    ...(scope.kind === "project" && scope.projectId ? { id: scope.projectId } : {}),
    ...(scope.stageId ? { stageId: scope.stageId } : {}),
  };

  // ── Chain mode: opportunity comprehensive evaluation ──
  if (decision.mode === "chain" && decision.chain === "opportunity_evaluation") {
    const opp = scope.opportunity;
    if (!opp) {
      return badRequest("context_required", "The opportunity assessment chain requires the opportunity scope.");
    }
    const oppId = opp.id;
    const factorRow = db.query("SELECT factors_json FROM opportunity WHERE id = ?").get(oppId) as
      | { factors_json: string | null }
      | undefined;
    let factors = { opportunity: [] as string[], risk: [] as string[] };
    if (factorRow?.factors_json) {
      try {
        const parsedFactors = JSON.parse(factorRow.factors_json) as { opportunity?: string[]; risk?: string[] };
        factors = { opportunity: parsedFactors.opportunity ?? [], risk: parsedFactors.risk ?? [] };
      } catch {
        /* malformed factors — empty */
      }
    }

    const result = await runOpportunityEvaluationChain(
      {
        opportunityId: opp.id,
        name: opp.name,
        marketScope: opp.market_scope,
        rationale: opp.rationale,
        attractivenessScore: opp.attractiveness_score,
        factors,
      },
      chainAsk,
      { outputLocale },
    );
    appendAudit(db, {
      actor: ctxUser.userId,
      action: "agent_chain_run",
      target: `${decision.chain}:${oppId}`,
      now: new Date().toISOString(),
    });
    return ok(
      {
        mode: "chain" as const,
        chain: result.chain,
        answer: result.answer,
        steps: result.steps,
        proposalOnly: true,
        citations: context.citations,
        scopeEcho,
      },
      200,
    );
  }

  // ── Single-agent mode ──
  const entry = AGENT_REGISTRY.find((a) => a.key === decision.agentKey);
  const contextLines = context.lines.join("\n");
  const rendered = renderPrompt("pm.agent_query", {
    outputLocale,
    agentKey: decision.agentKey ?? "pm",
    params: {
      hasAgent: Boolean(entry),
      agentName: entry?.name ?? "",
      agentKey: entry?.key ?? "",
      agentRole: entry?.role ?? "",
      hasContext: contextLines.length > 0,
      contextLines,
      query: parsed.query,
    },
  });
  const contextType = scope.kind === "opportunity" ? "opportunity" : scope.kind === "project" ? "project" : undefined;
  const contextId =
    scope.kind === "opportunity" ? scope.opportunityId : scope.kind === "project" ? scope.projectId : undefined;
  const res = await completeOrFallback(
    rendered.messages,
    () => translateProseRef(prose("payload.agent_query.fallback"), outputLocale),
    {
      maxTokens: 1400,
      agent: {
        ...rendered.agent,
        ...(contextType ? { contextType } : {}),
        ...(contextId ? { contextId } : {}),
      },
    },
  );

  const scopeId = scope.opportunityId ?? scope.projectId ?? "global";
  appendAudit(db, {
    actor: ctxUser.userId,
    action: "agent_query",
    target: `${scope.kind}:${scopeId}:${decision.agentKey ?? "pm"}`,
    now: new Date().toISOString(),
  });
  return ok(
    {
      mode: "single" as const,
      agentKey: decision.agentKey ?? "pm",
      task: decision.task,
      answer: res.text,
      source: res.source,
      classifiedBy: decision.classifiedBy,
      proposalOnly: true,
      citations: context.citations,
      scopeEcho,
    },
    200,
  );
}
