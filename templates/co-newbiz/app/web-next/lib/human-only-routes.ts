// @version 1.0.1
// Human-only mutations (ADR-0154 §5, boundary #2): each records a human decision
// or approval, so it is exercised from a human web session only. Two callers
// enforce this list: authenticate() refuses every bearer credential (personal API
// token or delegated MCP principal) on it, and the in-process MCP port refuses it
// before loading a handler. authenticate() also refuses every bearer DELETE, so
// DELETE routes need no entry for the token rule. Admin writes need none either:
// an admin API token never holds the write scope (db/lib/api-tokens.ts). Body-conditional entries
// (bodyField) are enforced by the handler itself. Kept in step with
// mcp-coverage.exclusions.yaml by tests/unit/mcp-stage-tools.test.ts.
// Dependency-free on purpose: lib/auth.ts imports it.
interface HumanOnlyRule {
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  pattern: string;
  bodyField?: { field: string; value: string };
}
export const HUMAN_ONLY_ROUTES: readonly HumanOnlyRule[] = [
  { method: "POST", pattern: "/api/opportunities/:id/gate-decisions" },
  { method: "POST", pattern: "/api/projects/:id/gate-decisions" },
  { method: "POST", pattern: "/api/opportunities/:id/route-decision" },
  { method: "POST", pattern: "/api/opportunities/:id/deal-shapes" },
  { method: "POST", pattern: "/api/brownfield/:oppId/targets/:targetId/exclude" },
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
  // Other human judgements, approvals and account or policy acts (bearer audit, 2026-12-26).
  { method: "PUT", pattern: "/api/opportunities/:id" },
  { method: "PUT", pattern: "/api/opportunities/:id/driver-links" },
  { method: "POST", pattern: "/api/opportunities/:id/checklist-screening" },
  { method: "POST", pattern: "/api/opportunities/:id/committee-sessions/:sessionId/positions" },
  { method: "POST", pattern: "/api/projects/:id/committee-sessions/:sessionId/positions" },
  { method: "POST", pattern: "/api/opportunities/:id/review-acks" },
  { method: "POST", pattern: "/api/projects/:id/review-acks" },
  { method: "POST", pattern: "/api/reviews/:id/audit-sample" },
  { method: "POST", pattern: "/api/brownfield/:oppId/targets/:targetId" },
  { method: "POST", pattern: "/api/brownfield/:oppId/target-proposals/ignore" },
  { method: "POST", pattern: "/api/companies/:companyId/competitors/:competitorId/exclude" },
  { method: "POST", pattern: "/api/companies/:companyId/competitors/:competitorId/restore" },
  { method: "POST", pattern: "/api/our-company/members/:memberId/competitors/:competitorId/exclude" },
  { method: "POST", pattern: "/api/our-company/members/:memberId/competitors/:competitorId/restore" },
  { method: "POST", pattern: "/api/companies/:companyId/financial-sources/choose" },
  { method: "POST", pattern: "/api/our-company/members/:memberId/profile/overrides" },
  { method: "POST", pattern: "/api/our-company/groups/:id/business-targets" },
  { method: "PUT", pattern: "/api/our-company/groups/:id/business-targets" },
  { method: "PUT", pattern: "/api/synergy/analyses/:id/shortlist-items" },
  { method: "POST", pattern: "/api/synergy/analyses/:id/linkage-items" },
  { method: "PATCH", pattern: "/api/market-overview/industry/:industryId/chain-links/:linkId" },
  { method: "POST", pattern: "/api/market-overview/industry/:industryId/calibration/:rowId" },
  { method: "PATCH", pattern: "/api/market-overview/propagation/:itemId" },
  { method: "POST", pattern: "/api/market-overview/analyses/:id/corrections" },
  { method: "POST", pattern: "/api/market-overview/analyses/:id/segment-remap" },
  { method: "POST", pattern: "/api/market-overview/analyses/:id/waivers" },
  { method: "POST", pattern: "/api/projects/:id/value-chain-links" },
  { method: "POST", pattern: "/api/projects/:id/value-chain-links/:linkId/retire" },
  { method: "POST", pattern: "/api/projects/:id/value-chain-links/:linkId/revisions" },
  { method: "PUT", pattern: "/api/projects/:id/business-case" },
  { method: "PUT", pattern: "/api/projects/:id/capability-dd" },
  { method: "POST", pattern: "/api/projects/:id/dd-domain-adopt" },
  { method: "PUT", pattern: "/api/projects/:id/risk-assessment" },
  { method: "PUT", pattern: "/api/projects/:id/dd/findings" },
  { method: "PUT", pattern: "/api/projects/:id/partners/:partnerId" },
  { method: "PUT", pattern: "/api/projects/:id/partners/:partnerId/findings/:findingId" },
  { method: "POST", pattern: "/api/projects/:id/comp-parity/packages" },
  { method: "POST", pattern: "/api/projects/:id/share-links" },
  { method: "POST", pattern: "/api/interpretations" },
];

export function isHumanOnly(method: string, pathname: string, body: unknown): boolean {
  const segs = pathname.split("/").filter(Boolean).map(decodeSegment);
  return HUMAN_ONLY_ROUTES.some((r) => {
    if (r.method !== method) return false;
    const pat = r.pattern.split("/").filter(Boolean);
    if (pat.length !== segs.length || !pat.every((seg, i) => seg.startsWith(":") || seg === segs[i])) return false;
    return !r.bodyField || (body as Record<string, unknown> | null)?.[r.bodyField.field] === r.bodyField.value;
  });
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
