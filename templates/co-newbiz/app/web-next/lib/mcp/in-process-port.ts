// @version 1.4.0
// InProcessRestPort — ADR-0154 §1, design §3.1.
//
// Runs the existing Next.js route handlers directly (no network hop) as the
// OAuth-delegated human, so the remote MCP transport executes exactly the
// same permission checks, audit writes, and MNPI exclusions as the REST API.
// The principal is passed through principal-context.ts; it is never a
// system role and never elevated beyond the token's live scopes.
//
// The route table is explicit (Next.js bundles route modules statically, so
// there is no filesystem discovery at runtime). A path the table does not
// know returns a typed not_found envelope; tests/unit/mcp-oauth.test.ts
// asserts every registry tool resolves.

import type { RestPort, RestRequestOptions } from "../../../../mcp/co-newbiz/shared/rest-port.ts";
import type { Envelope } from "../../../../mcp/co-newbiz/shared/rest-client.ts";
import { runAsPrincipal, type DelegatedPrincipal } from "./principal-context.ts";

type Ctx = { params: Promise<Record<string, string>> };
interface RouteModule {
  GET?(request: Request, ctx: Ctx): Promise<Response> | Response;
  POST?(request: Request, ctx: Ctx): Promise<Response> | Response;
  PUT?(request: Request, ctx: Ctx): Promise<Response> | Response;
  PATCH?(request: Request, ctx: Ctx): Promise<Response> | Response;
  DELETE?(request: Request, ctx: Ctx): Promise<Response> | Response;
}

interface RouteEntry {
  pattern: string;
  load: () => Promise<RouteModule>;
}

// Every REST route a registry tool wraps (generated from the registry's
// `routes` metadata; tests/unit/mcp-stage-tools.test.ts fails when a tool route
// does not resolve here). Closure, PMI kickoff, and the decision/approval
// execution routes are deliberately NOT listed or are refused below.
export const ROUTE_TABLE: readonly RouteEntry[] = [
  {
    pattern: "/api/brownfield/:oppId/eval-criteria",
    load: () => import("../../app/api/brownfield/[oppId]/eval-criteria/route.ts"),
  },
  {
    pattern: "/api/brownfield/:oppId/target-proposals/web-search",
    load: () => import("../../app/api/brownfield/[oppId]/target-proposals/web-search/route.ts"),
  },
  {
    pattern: "/api/brownfield/:oppId/targets",
    load: () => import("../../app/api/brownfield/[oppId]/targets/route.ts"),
  },
  {
    pattern: "/api/brownfield/:oppId/targets/:targetId/eval-state",
    load: () => import("../../app/api/brownfield/[oppId]/targets/[targetId]/eval-state/route.ts"),
  },
  {
    pattern: "/api/brownfield/:oppId/targets/:targetId/eval-state/:criterionId",
    load: () => import("../../app/api/brownfield/[oppId]/targets/[targetId]/eval-state/[criterionId]/route.ts"),
  },
  {
    pattern: "/api/brownfield/:oppId/targets/:targetId/exclude",
    load: () => import("../../app/api/brownfield/[oppId]/targets/[targetId]/exclude/route.ts"),
  },
  {
    pattern: "/api/brownfield/:oppId/targets/:targetId/screening-draft",
    load: () => import("../../app/api/brownfield/[oppId]/targets/[targetId]/screening-draft/route.ts"),
  },
  {
    pattern: "/api/brownfield/:oppId/targets/:targetId/shortlist",
    load: () => import("../../app/api/brownfield/[oppId]/targets/[targetId]/shortlist/route.ts"),
  },
  {
    pattern: "/api/brownfield/:oppId/universe-criteria-draft",
    load: () => import("../../app/api/brownfield/[oppId]/universe-criteria-draft/route.ts"),
  },
  { pattern: "/api/data-changes", load: () => import("../../app/api/data-changes/route.ts") },
  { pattern: "/api/glossary", load: () => import("../../app/api/glossary/route.ts") },
  { pattern: "/api/glossary/:term", load: () => import("../../app/api/glossary/[term]/route.ts") },
  { pattern: "/api/greenfield/:oppId", load: () => import("../../app/api/greenfield/[oppId]/route.ts") },
  {
    pattern: "/api/greenfield/:oppId/recommendation",
    load: () => import("../../app/api/greenfield/[oppId]/recommendation/route.ts"),
  },
  {
    pattern: "/api/greenfield/:oppId/entry-strategy-draft",
    load: () => import("../../app/api/greenfield/[oppId]/entry-strategy-draft/route.ts"),
  },
  { pattern: "/api/interpretations", load: () => import("../../app/api/interpretations/route.ts") },
  { pattern: "/api/market-overview/analyses", load: () => import("../../app/api/market-overview/analyses/route.ts") },
  {
    pattern: "/api/market-overview/analyses/:id",
    load: () => import("../../app/api/market-overview/analyses/[id]/route.ts"),
  },
  {
    pattern: "/api/market-overview/analyses/:id/rerun",
    load: () => import("../../app/api/market-overview/analyses/[id]/rerun/route.ts"),
  },
  {
    pattern: "/api/market-overview/analyses/:id/search-assist/publisher-series",
    load: () => import("../../app/api/market-overview/analyses/[id]/search-assist/publisher-series/route.ts"),
  },
  {
    pattern: "/api/market-overview/analyses/:id/search-assist/publisher-series/:runId/review",
    load: () =>
      import("../../app/api/market-overview/analyses/[id]/search-assist/publisher-series/[runId]/review/route.ts"),
  },
  {
    pattern: "/api/market-overview/analyses/:id/seed",
    load: () => import("../../app/api/market-overview/analyses/[id]/seed/route.ts"),
  },
  {
    pattern: "/api/market-overview/industry/:industryId",
    load: () => import("../../app/api/market-overview/industry/[industryId]/route.ts"),
  },
  {
    pattern: "/api/market-overview/industry/:industryId/external-reference",
    load: () => import("../../app/api/market-overview/industry/[industryId]/external-reference/route.ts"),
  },
  {
    pattern: "/api/market-overview/industry/:industryId/supporting-sources",
    load: () => import("../../app/api/market-overview/industry/[industryId]/supporting-sources/route.ts"),
  },
  {
    pattern: "/api/market-overview/industry/:industryId/chain-links",
    load: () => import("../../app/api/market-overview/industry/[industryId]/chain-links/route.ts"),
  },
  {
    pattern: "/api/market-overview/value-chain-graph",
    load: () => import("../../app/api/market-overview/value-chain-graph/route.ts"),
  },
  { pattern: "/api/notifications", load: () => import("../../app/api/notifications/route.ts") },
  { pattern: "/api/opportunities", load: () => import("../../app/api/opportunities/route.ts") },
  { pattern: "/api/opportunities/:id", load: () => import("../../app/api/opportunities/[id]/route.ts") },
  {
    pattern: "/api/opportunities/:id/attractiveness-recommendation",
    load: () => import("../../app/api/opportunities/[id]/attractiveness-recommendation/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/capability-gap",
    load: () => import("../../app/api/opportunities/[id]/capability-gap/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/capability-gap/llm-draft",
    load: () => import("../../app/api/opportunities/[id]/capability-gap/llm-draft/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/capability-gap/holding-check",
    load: () => import("../../app/api/opportunities/[id]/capability-gap/holding-check/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/capability-attainability/ai-draft",
    load: () => import("../../app/api/opportunities/[id]/capability-attainability/ai-draft/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/committee-sessions",
    load: () => import("../../app/api/opportunities/[id]/committee-sessions/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/committee-sessions/:sessionId",
    load: () => import("../../app/api/opportunities/[id]/committee-sessions/[sessionId]/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/deal-shapes",
    load: () => import("../../app/api/opportunities/[id]/deal-shapes/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/entry-market-derivation",
    load: () => import("../../app/api/opportunities/[id]/entry-market-derivation/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/factors",
    load: () => import("../../app/api/opportunities/[id]/factors/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/gate-decisions",
    load: () => import("../../app/api/opportunities/[id]/gate-decisions/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/pipeline/status",
    load: () => import("../../app/api/opportunities/[id]/pipeline/status/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/process",
    load: () => import("../../app/api/opportunities/[id]/process/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/reviews",
    load: () => import("../../app/api/opportunities/[id]/reviews/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/reviews/ai-2nd",
    load: () => import("../../app/api/opportunities/[id]/reviews/ai-2nd/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/route-advisory",
    load: () => import("../../app/api/opportunities/[id]/route-advisory/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/route-decision",
    load: () => import("../../app/api/opportunities/[id]/route-decision/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/route-decision/draft",
    load: () => import("../../app/api/opportunities/[id]/route-decision/draft/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/route-recommendation",
    load: () => import("../../app/api/opportunities/[id]/route-recommendation/route.ts"),
  },
  {
    pattern: "/api/opportunities/:id/screening",
    load: () => import("../../app/api/opportunities/[id]/screening/route.ts"),
  },
  { pattern: "/api/opportunities/:id/sketch", load: () => import("../../app/api/opportunities/[id]/sketch/route.ts") },
  { pattern: "/api/opportunities/discover", load: () => import("../../app/api/opportunities/discover/route.ts") },
  {
    pattern: "/api/our-company/members/:memberId/analyze",
    load: () => import("../../app/api/our-company/members/[memberId]/analyze/route.ts"),
  },
  {
    pattern: "/api/our-company/members/:memberId/competitor-proposals/web-search",
    load: () => import("../../app/api/our-company/members/[memberId]/competitor-proposals/web-search/route.ts"),
  },
  {
    pattern: "/api/our-company/members/:memberId/competitors",
    load: () => import("../../app/api/our-company/members/[memberId]/competitors/route.ts"),
  },
  {
    pattern: "/api/our-company/members/:memberId/profile",
    load: () => import("../../app/api/our-company/members/[memberId]/profile/route.ts"),
  },
  { pattern: "/api/procedures/resolve", load: () => import("../../app/api/procedures/resolve/route.ts") },
  { pattern: "/api/projects/:id/antitrust", load: () => import("../../app/api/projects/[id]/antitrust/route.ts") },
  {
    pattern: "/api/projects/:id/business-case",
    load: () => import("../../app/api/projects/[id]/business-case/route.ts"),
  },
  {
    pattern: "/api/projects/:id/business-case/adoption-recommendation",
    load: () => import("../../app/api/projects/[id]/business-case/adoption-recommendation/route.ts"),
  },
  {
    pattern: "/api/projects/:id/business-case/generate",
    load: () => import("../../app/api/projects/[id]/business-case/generate/route.ts"),
  },
  {
    pattern: "/api/projects/:id/business-case/generate/:runId",
    load: () => import("../../app/api/projects/[id]/business-case/generate/[runId]/route.ts"),
  },
  {
    pattern: "/api/projects/:id/business-case/params",
    load: () => import("../../app/api/projects/[id]/business-case/params/route.ts"),
  },
  {
    pattern: "/api/projects/:id/financial-analysis",
    load: () => import("../../app/api/projects/[id]/financial-analysis/route.ts"),
  },
  { pattern: "/api/projects/:id/proxy-chain", load: () => import("../../app/api/projects/[id]/proxy-chain/route.ts") },
  { pattern: "/api/projects/:id/comp-parity", load: () => import("../../app/api/projects/[id]/comp-parity/route.ts") },
  {
    pattern: "/api/projects/:id/business-case/bep",
    load: () => import("../../app/api/projects/[id]/business-case/bep/route.ts"),
  },
  {
    pattern: "/api/projects/:id/reports/compose",
    load: () => import("../../app/api/projects/[id]/reports/compose/route.ts"),
  },
  { pattern: "/api/projects/:id/reports", load: () => import("../../app/api/projects/[id]/reports/route.ts") },
  { pattern: "/api/projects/:id/charter", load: () => import("../../app/api/projects/[id]/charter/route.ts") },
  {
    pattern: "/api/projects/:id/customer-coc",
    load: () => import("../../app/api/projects/[id]/customer-coc/route.ts"),
  },
  { pattern: "/api/projects/:id/dd", load: () => import("../../app/api/projects/[id]/dd/route.ts") },
  {
    pattern: "/api/projects/:id/dd-checklist/tailor",
    load: () => import("../../app/api/projects/[id]/dd-checklist/tailor/route.ts"),
  },
  {
    pattern: "/api/projects/:id/deal-structure",
    load: () => import("../../app/api/projects/[id]/deal-structure/route.ts"),
  },
  {
    pattern: "/api/projects/:id/deal-structure-recommendation",
    load: () => import("../../app/api/projects/[id]/deal-structure-recommendation/route.ts"),
  },
  {
    pattern: "/api/projects/:id/establishment",
    load: () => import("../../app/api/projects/[id]/establishment/route.ts"),
  },
  { pattern: "/api/projects/:id/gate-brief", load: () => import("../../app/api/projects/[id]/gate-brief/route.ts") },
  {
    pattern: "/api/projects/:id/gate-decisions",
    load: () => import("../../app/api/projects/[id]/gate-decisions/route.ts"),
  },
  { pattern: "/api/projects/:id/ic-package", load: () => import("../../app/api/projects/[id]/ic-package/route.ts") },
  { pattern: "/api/projects/:id/incentives", load: () => import("../../app/api/projects/[id]/incentives/route.ts") },
  { pattern: "/api/projects/:id/interviews", load: () => import("../../app/api/projects/[id]/interviews/route.ts") },
  { pattern: "/api/projects/:id/jv-terms", load: () => import("../../app/api/projects/[id]/jv-terms/route.ts") },
  {
    pattern: "/api/projects/:id/monitoring-brief",
    load: () => import("../../app/api/projects/[id]/monitoring-brief/route.ts"),
  },
  {
    pattern: "/api/projects/:id/partners/:partnerId/findings",
    load: () => import("../../app/api/projects/[id]/partners/[partnerId]/findings/route.ts"),
  },
  { pattern: "/api/projects/:id/permits", load: () => import("../../app/api/projects/[id]/permits/route.ts") },
  {
    pattern: "/api/projects/:id/dimension-inputs",
    load: () => import("../../app/api/projects/[id]/dimension-inputs/route.ts"),
  },
  {
    pattern: "/api/projects/:id/pmi/key-talent",
    load: () => import("../../app/api/projects/[id]/pmi/key-talent/route.ts"),
  },
  {
    pattern: "/api/projects/:id/pmi/synergy-certifications",
    load: () => import("../../app/api/projects/[id]/pmi/synergy-certifications/route.ts"),
  },
  { pattern: "/api/projects/:id/process", load: () => import("../../app/api/projects/[id]/process/route.ts") },
  {
    pattern: "/api/projects/:id/proxy-chain/calibrate",
    load: () => import("../../app/api/projects/[id]/proxy-chain/calibrate/route.ts"),
  },
  {
    pattern: "/api/projects/:id/rag/recompute",
    load: () => import("../../app/api/projects/[id]/rag/recompute/route.ts"),
  },
  { pattern: "/api/projects/:id/reviews", load: () => import("../../app/api/projects/[id]/reviews/route.ts") },
  {
    pattern: "/api/projects/:id/reviews/ai-2nd",
    load: () => import("../../app/api/projects/[id]/reviews/ai-2nd/route.ts"),
  },
  { pattern: "/api/projects/:id/scorecard", load: () => import("../../app/api/projects/[id]/scorecard/route.ts") },
  {
    pattern: "/api/projects/:id/site-announcement",
    load: () => import("../../app/api/projects/[id]/site-announcement/route.ts"),
  },
  { pattern: "/api/projects/:id/sites", load: () => import("../../app/api/projects/[id]/sites/route.ts") },
  {
    pattern: "/api/projects/:id/target-check",
    load: () => import("../../app/api/projects/[id]/target-check/route.ts"),
  },
  {
    pattern: "/api/projects/:id/target-costing",
    load: () => import("../../app/api/projects/[id]/target-costing/route.ts"),
  },
  { pattern: "/api/projects/:id/wacc", load: () => import("../../app/api/projects/[id]/wacc/route.ts") },
  { pattern: "/api/projects/:id/waivers", load: () => import("../../app/api/projects/[id]/waivers/route.ts") },
  { pattern: "/api/proposals", load: () => import("../../app/api/proposals/route.ts") },
  { pattern: "/api/proposals/:id", load: () => import("../../app/api/proposals/[id]/route.ts") },
  { pattern: "/api/series", load: () => import("../../app/api/series/route.ts") },
  { pattern: "/api/series/:id/observations", load: () => import("../../app/api/series/[id]/observations/route.ts") },
  { pattern: "/api/synergy/analyses", load: () => import("../../app/api/synergy/analyses/route.ts") },
  {
    pattern: "/api/synergy/analyses/:id/rerun",
    load: () => import("../../app/api/synergy/analyses/[id]/rerun/route.ts"),
  },
];

// Human-only mutations (ADR-0154 §5, boundary #2). Even if a tool were ever
// pointed at one of these, the in-process port refuses it: an OAuth-delegated
// agent proposes, the human's own web session executes. Kept in step with
// mcp-coverage.exclusions.yaml by tests/unit/mcp-stage-tools.test.ts.
interface HumanOnlyRule {
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  pattern: string;
  bodyField?: { field: string; value: string };
}
export const HUMAN_ONLY_ROUTES: readonly HumanOnlyRule[] = [
  { method: "POST", pattern: "/api/opportunities/:id/gate-decisions" },
  { method: "POST", pattern: "/api/projects/:id/gate-decisions" },
  { method: "POST", pattern: "/api/opportunities/:id/route-decision" },
  { method: "POST", pattern: "/api/projects/:id/business-case/adopt" },
  { method: "POST", pattern: "/api/projects/:id/business-case/legacy-cleanup" },
  { method: "POST", pattern: "/api/projects/:id/business-case/s5-reimport" },
  { method: "POST", pattern: "/api/projects/:id/business-case/s5-pin" },
  { method: "POST", pattern: "/api/projects/:id/business-case/s5-connect" },
  { method: "POST", pattern: "/api/projects/:id/business-case/s5-disconnect" },
  { method: "POST", pattern: "/api/projects/:id/business-case/ev-band" },
  { method: "POST", pattern: "/api/projects/:id/business-goals" },
  { method: "POST", pattern: "/api/projects/:id/greenfield-scope" },
  { method: "POST", pattern: "/api/projects/:id/greenfield-scope/workspace-opt-in" },
  { method: "POST", pattern: "/api/projects/:id/brownfield-scope/workspace-opt-in" },
  { method: "POST", pattern: "/api/projects/:id/capex-tranches" },
  { method: "POST", pattern: "/api/projects/:id/execution-baseline" },
  // ADR-0187 D4: adopting pre-IC captures writes an execution-baseline entries record (human act, like the route above).
  { method: "POST", pattern: "/api/projects/:id/pre-ic-captures/adopt" },
  { method: "POST", pattern: "/api/projects/:id/post-management/scorecard" },
  { method: "POST", pattern: "/api/projects/:id/policy-migration" },
  { method: "POST", pattern: "/api/projects/:id/target-selection" },
  { method: "POST", pattern: "/api/projects/:id/transition-decision" },
  { method: "POST", pattern: "/api/projects/:id/charter/confirm" },
  { method: "PUT", pattern: "/api/projects/:id/dd-checklist/state" },
  { method: "POST", pattern: "/api/projects/:id/dd-checklist/custom" },
  { method: "POST", pattern: "/api/projects/:id/dd/targets" },
  {
    method: "POST",
    pattern: "/api/projects/:id/deal-structure",
    bodyField: { field: "action", value: "complete_four_axis" },
  },
  { method: "POST", pattern: "/api/projects/:id/close" },
  { method: "PATCH", pattern: "/api/projects/:id/close" },
  { method: "POST", pattern: "/api/opportunities/:id/close" },
  { method: "POST", pattern: "/api/projects/:id/pmi/kickoff" },
  { method: "POST", pattern: "/api/opportunities/:id/synergy-confirm" },
  { method: "DELETE", pattern: "/api/opportunities/:id/synergy-confirm" },
  // ADR-0227: retiring a recorded external reference changes the basis of the next analysis; a person's act (the web UI click).
  { method: "PATCH", pattern: "/api/market-overview/analyses/:id/search-assist/publisher-series/:runId/review" },
  { method: "DELETE", pattern: "/api/market-overview/industry/:industryId/external-reference" },
  { method: "POST", pattern: "/api/brownfield/:oppId/targets/:targetId/rerank" },
  // ADR-0200: Short List promotion and accepting rule verdicts as human verdicts are person's acts (the confirm route A6 is gone).
  { method: "POST", pattern: "/api/brownfield/:oppId/targets/:targetId/shortlist" },
  { method: "POST", pattern: "/api/brownfield/:oppId/targets/:targetId/eval-state/accept-rule" },
  { method: "PATCH", pattern: "/api/projects/:id/waivers/:waiverId" },
  { method: "PUT", pattern: "/api/projects/:id/dd-checklist/tailor/:itemId/review" },
  { method: "POST", pattern: "/api/opportunities/:id/promote" },
  // ADR-0165: completing an establishment step, assigning a person and
  // reopening a done step are human acts; agents may still record
  // in_progress / halted / escalated.
  { method: "PUT", pattern: "/api/projects/:id/establishment", bodyField: { field: "status", value: "done" } },
  { method: "PUT", pattern: "/api/opportunities/:id/establishment", bodyField: { field: "status", value: "done" } },
  { method: "PUT", pattern: "/api/projects/:id/establishment/assignee" },
  { method: "POST", pattern: "/api/projects/:id/establishment/reopen" },
  // ADR-0167: choosing/changing the Green Field establishment mode (new entity
  // vs business unit) is part of the S10 structure decision; agents only propose.
  { method: "PUT", pattern: "/api/projects/:id/establishment-mode" },
  { method: "POST", pattern: "/api/projects/:id/capability-attainability/confirm" },
  // ADR-0171: the Green Field judgement edit surface moved to S5 (opportunity-scoped); confirm stays human-only.
  { method: "POST", pattern: "/api/opportunities/:id/capability-attainability/confirm" },
  // ADR-0171 slice 2: the Brown Field S7 per-target judgement; confirm stays human-only.
  { method: "POST", pattern: "/api/brownfield/targets/:targetId/capability-judgements/confirm" },
  // ADR-0176 slice 3: confirming an S5 investment simulation run (what S8 may consume) is a human act.
  { method: "POST", pattern: "/api/greenfield/:oppId/investment-simulation/confirm" },
  // ADR-0179 slice 1: the structured target scope is a person's input on the
  // opportunity — agents read it but never write it.
  { method: "PUT", pattern: "/api/opportunities/:id/target-scope" },
  // ADR-0179 amendment slice A: pinning/clearing the S1 market-sizing link is
  // a person's act — agents read it but never write it.
  { method: "PUT", pattern: "/api/opportunities/:id/sizing-link" },
  // ADR-0179 amendment slice B: the entry-market derivation chain is a
  // person's input on the opportunity — agents read it but never write it.
  { method: "PUT", pattern: "/api/opportunities/:id/entry-market-derivation" },
  // ADR-0186: human-role grants are exercised from a cookie session only. Countersigning an IC GO, clearing or
  // withdrawing a condition precedent, issuing or revoking a Group IC kill-criteria override, approving a waiver,
  // confirming an `na` and managing the grants themselves are never an agent's act (boundary #1/#2).
  { method: "POST", pattern: "/api/projects/:id/gate-decisions/:decisionId/countersign" },
  { method: "POST", pattern: "/api/projects/:id/conditions/:conditionId/clear" },
  { method: "POST", pattern: "/api/projects/:id/conditions/:conditionId/withdraw" },
  { method: "POST", pattern: "/api/projects/:id/kill-overrides" },
  { method: "POST", pattern: "/api/projects/:id/kill-overrides/:overrideId/revoke" },
  { method: "POST", pattern: "/api/opportunities/:id/kill-overrides" },
  { method: "POST", pattern: "/api/opportunities/:id/kill-overrides/:overrideId/revoke" },
  { method: "POST", pattern: "/api/projects/:id/waivers/:waiverId/approve" },
  // ADR-0194 item B: the cross-domain second review of a recorded assertion (what makes it evidence) is a person's act;
  // agents may record assertions (record_dimension_input) but never review them.
  { method: "POST", pattern: "/api/projects/:id/dimension-inputs/:rowId/review" },
  { method: "POST", pattern: "/api/projects/:id/dd-checklist/state/confirm-na" },
  { method: "POST", pattern: "/api/admin/human-roles" },
  { method: "POST", pattern: "/api/admin/human-roles/:grantId/revoke" },
];

export function isHumanOnly(method: string, pathname: string, body: unknown): boolean {
  const segs = pathname.split("/").filter(Boolean);
  return HUMAN_ONLY_ROUTES.some((r) => {
    if (r.method !== method) return false;
    const pat = r.pattern.split("/").filter(Boolean);
    if (pat.length !== segs.length || !pat.every((seg, i) => seg.startsWith(":") || seg === segs[i])) return false;
    return !r.bodyField || (body as Record<string, unknown> | null)?.[r.bodyField.field] === r.bodyField.value;
  });
}

export function matchRoute(pathname: string): { entry: RouteEntry; params: Record<string, string> } | null {
  const segs = pathname.split("/").filter(Boolean);
  let best: { entry: RouteEntry; params: Record<string, string>; dynamicCount: number } | null = null;
  for (const entry of ROUTE_TABLE) {
    const pat = entry.pattern.split("/").filter(Boolean);
    if (pat.length !== segs.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    let dynamicCount = 0;
    for (let i = 0; i < pat.length; i++) {
      if (pat[i].startsWith(":")) {
        params[pat[i].slice(1)] = decodeURIComponent(segs[i]);
        dynamicCount++;
      } else if (pat[i] !== segs[i]) {
        ok = false;
        break;
      }
    }
    if (ok && (!best || dynamicCount < best.dynamicCount)) best = { entry, params, dynamicCount };
  }
  return best ? { entry: best.entry, params: best.params } : null;
}

function envelopeError<T>(code: string, message: string): Envelope<T> {
  return { data: null as T, meta: {}, error: { code, message } };
}

export class InProcessRestPort implements RestPort {
  constructor(private readonly principal: DelegatedPrincipal) {}

  get<T = unknown>(path: string, opts?: RestRequestOptions): Promise<Envelope<T>> {
    return this.call<T>("GET", path, undefined, opts);
  }
  post<T = unknown>(path: string, body?: unknown, opts?: RestRequestOptions): Promise<Envelope<T>> {
    return this.call<T>("POST", path, body, opts);
  }
  put<T = unknown>(path: string, body?: unknown, opts?: RestRequestOptions): Promise<Envelope<T>> {
    return this.call<T>("PUT", path, body, opts);
  }
  patch<T = unknown>(path: string, body?: unknown, opts?: RestRequestOptions): Promise<Envelope<T>> {
    return this.call<T>("PATCH", path, body, opts);
  }
  delete<T = unknown>(path: string, opts?: RestRequestOptions): Promise<Envelope<T>> {
    return this.call<T>("DELETE", path, undefined, opts);
  }

  private async call<T>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
    opts?: RestRequestOptions,
  ): Promise<Envelope<T>> {
    const url = new URL(path, "http://in-process.invalid");
    if (opts?.locale) url.searchParams.set("locale", opts.locale);
    if (isHumanOnly(method, url.pathname, body)) {
      return envelopeError<T>(
        "human_only",
        "This action is human-only (boundary #2): propose it with a propose_* tool and a person confirms it in the web app.",
      );
    }
    const matched = matchRoute(url.pathname);
    if (!matched) return envelopeError<T>("not_found", `No in-process route for ${url.pathname}.`);
    const mod = await matched.entry.load();
    const handler = mod[method];
    if (!handler) return envelopeError<T>("method_not_allowed", `${method} is not supported on ${url.pathname}.`);
    const request = new Request(url, {
      method,
      ...(opts?.signal ? { signal: opts.signal } : {}),
      headers: {
        "Content-Type": "application/json",
        // ADR-0230 §4.1: the explicit MCP locale reaches the route handler as
        // the query locale (outranking the stored profile), with the header
        // kept for compatibility, exactly like the stdio REST client.
        ...(opts?.locale ? { "Accept-Language": opts.locale } : {}),
      },
      body: body === undefined || method === "GET" ? undefined : JSON.stringify(body),
    });
    return runAsPrincipal(this.principal, async () => {
      const res = await handler.call(mod, request, { params: Promise.resolve(matched.params) });
      try {
        return (await res.json()) as Envelope<T>;
      } catch {
        return envelopeError<T>("invalid_response", `Route returned a non-JSON ${res.status} response.`);
      }
    });
  }
}
