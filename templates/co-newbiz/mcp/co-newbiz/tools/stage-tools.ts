// @version 1.0.4 (ADR-0201: deal-shape record/get are overall-viability-first with live_token). 1.0.3: (deal-shape tools re-homed to the S7 deal-shape-evaluation activity; record write refused with 409 deal_shape_not_open before S7 / off brownfield). 1.0.2: ADR-0187 P0: S3 synergy-red-team and capability-register-* activity ids mapped onto existing tools
/**
 * Stage tools S1-S12 — ADR-0154 §4, design §5 (Wave M M-2).
 *
 * Every entry wraps ONE existing REST route through the RestPort (routeTool);
 * none carries business logic. `activities` are flow.spec activity ids and
 * `artifacts` are `stage:S#:N` (1-based index into the stage's
 * requiredArtifacts); scripts/co-newbiz/mcp-coverage.ts fails when either is
 * uncovered by the registry.
 *
 * Deliberately NOT here (human-only, listed in mcp-coverage.exclusions.yaml,
 * enforced by the coverage script and the in-process route guard):
 *  - decision routes (gate decision, route decision, case adoption, target
 *    selection, transition decision) and human approvals (charter confirm,
 *    DD checklist judgment, four-axis completion) — propose_* tools instead
 *  - closure (POST close), PMI kickoff, synergy score confirmation, candidate
 *    rerank, waiver decisions, DD tailoring review, opportunity promotion
 */

import type { RegistryTool } from "../define.ts";
import { routeTool, type RouteToolSpec } from "./route-tool.ts";

const BODY = "JSON body forwarded unchanged to the REST route; the route validates it.";

const SPECS: readonly RouteToolSpec[] = [
  // ── Cross-cutting reads ──────────────────────────────────────────────
  {
    name: "get_opportunity",
    kind: "read",
    method: "GET",
    path: "/api/opportunities/{opportunityId}",
    description: "One opportunity (S1-S7 carrier) with its history.",
  },
  {
    name: "get_project_process",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/process",
    description:
      "Derived process state (S8-S12) for a promoted project — currentStage, completedStages, gateStatus, requiredArtifacts.",
  },
  {
    name: "get_project_gate_decisions",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/gate-decisions",
    description:
      "Gate decision records (GO/HOLD/KILL) for a project (fs, dd, entity_ic, group_ic). latest[].decision is the EFFECTIVE verdict: an entity_ic / group_ic GO that still awaits its second-reviewer countersign reads pending once maker/checker is enforced; recorded_decision, awaiting_countersign and countersign_state say what was recorded (ADR-0186). Countersigning is a human act, never a tool.",
  },

  // ── S1 market analysis ───────────────────────────────────────────────
  {
    name: "list_market_analyses",
    kind: "read",
    method: "GET",
    path: "/api/market-overview/analyses",
    query: true,
    activities: ["market-research"],
    description: "Recent industry market-sizing analyses.",
  },
  {
    name: "get_market_analysis",
    kind: "read",
    method: "GET",
    path: "/api/market-overview/analyses/{analysisId}",
    activities: ["market-research", "competitive-intelligence", "value-chain-analysis", "data-source-acquisition"],
    artifacts: ["stage:S1:1", "stage:S1:2", "stage:S1:3"],
    description:
      "One market-sizing analysis — size and growth, competitive structure, value-chain structure, data-confidence grade. Sourced regional versions include matrix.sourcedRegionalReconciliation (world/region/segment totals and deltas, value-level provenance and recorded adjustments). Each version carries server-derived evidenceAcquisition metadata (tier standard|limited|manual_curated; legacy versions read as legacy_unknown without rewriting); top-level evidence_review and awaiting_evidence_review expose pending human evidence review and missing actions.",
  },
  {
    name: "generate_market_sizing_draft",
    kind: "generate",
    method: "POST",
    path: "/api/market-overview/analyses",
    body: "required",
    bodyHint: BODY,
    activities: ["market-research", "competitive-intelligence", "value-chain-analysis", "data-source-acquisition"],
    artifacts: ["stage:S1:1", "stage:S1:2", "stage:S1:3"],
    description:
      "Start an industry market-sizing analysis (the systematic-market-sizing pipeline runs asynchronously with the default standard evidence acquisition workflow). Output is a draft for human review; when publisher evidence is acquired the analysis pauses in evidence_review_required until a person approves the exact draft digest and publishes.",
  },
  {
    name: "rerun_market_analysis",
    kind: "generate",
    method: "POST",
    path: "/api/market-overview/analyses/{analysisId}/rerun",
    body: "optional",
    bodyHint:
      '{"evidence_mode":"standard|lightweight (default standard; lightweight requires evidence_mode_reason)","evidence_mode_reason":"required for lightweight","extra_queries":["optional"]}. Standard refreshes/reuses prior publisher evidence and model and pauses at human evidence review; it never silently downgrades to legacy_default. Lightweight is an explicit limited opt-in.',
    activities: ["market-research", "data-source-acquisition"],
    description:
      "Re-run an existing market-sizing analysis; the prior version is kept. Standard evidence mode refreshes/reuses prior publisher evidence and pauses at human review; lightweight requires a reason and is labelled limited. Provider quota/config failures preserve the prior version.",
  },
  {
    name: "inspect_market_publisher_series",
    kind: "generate",
    method: "POST",
    path: "/api/market-overview/analyses/{analysisId}/search-assist/publisher-series",
    body: "required",
    bodyHint:
      '{"url":"Public same-edition publisher report URL (supported adapter family for the analysis geography)"}',
    activities: ["data-source-acquisition"],
    description:
      "Inspect a supported bounded publisher adapter family (TC8139 pilot, a second global publisher adapter and a Korean domestic public-source adapter) and same-edition linked pages. The adapter must match the analysis market geography. Returns public source excerpts, table rows and per-page coverage diagnostics for review; evidence runs and supporting-source candidates never publish or write active references/supporting sources automatically.",
  },
  {
    name: "get_market_publisher_evidence",
    kind: "read",
    method: "GET",
    path: "/api/market-overview/analyses/{analysisId}/search-assist/publisher-series",
    query: true,
    activities: ["data-source-acquisition"],
    description:
      "List saved publisher evidence runs; set query.run_id for an exact snapshot, its review drafts and the pending/current evidence_review coverage, comparability and supporting-source candidates.",
  },
  {
    name: "draft_market_publisher_model",
    kind: "generate",
    method: "POST",
    path: "/api/market-overview/analyses/{analysisId}/search-assist/publisher-series/{runId}/review",
    body: "required",
    bodyHint:
      '{"sourced_regional_model":{...}} using the same model shape as seed_market_analysis. Returns a digest-bound preview for human review, including reconciliation and provenance.',
    activities: ["data-source-acquisition", "market-research"],
    description: "Generate a publisher-evidence sizing preview for a human decision in the web app.",
  },
  {
    name: "seed_market_analysis",
    kind: "write",
    method: "POST",
    path: "/api/market-overview/analyses/{analysisId}/seed",
    body: "required",
    bodyHint:
      'An agent-researched SizingMatrix, or {"sourced_regional_model":{"base_version_no":11,"publisher_evidence_run_id":"optional; approved browser review required","anchor_source_key":"key","global_cagr":0.135,"world_forecast_usd_b":"optional explicit world forecast at normalization_year","normalization_year":2031,"sources":[{"key":"key","label":"...","url":"https://...","disposition":"adopted|comparison|excluded","scope":"...","reason":"...","estimate_usd_b":19.9,"estimate_year":2026,"supporting_source_id":"optional"}],"segments":[{"code":"...","label":"...","share_pct":28,"forecast_cagr":0.13}],"regions":[{"code":"...","label":"...","allocation":"fixed|relative","residual":false,"scope_countries":["KR"],"base_terms":[{"source_key":"key","year":2026,"usd_b":1,"operation":"add|subtract"}],"forecast_terms":[{"source_key":"key","year":2031,"usd_b":2,"operation":"add|subtract"}],"forecast_year":2031,"mix_priors":[{"segment_code":"...","share_pct":33,"source_key":"key","year":2026,"basis":"reported|derived","rationale":"..."}],"forecast_mix_priors":[{"segment_code":"...","share_pct":40,"source_key":"key","year":2031,"basis":"reported|derived","rationale":"..."}],"rationale":"..."}]}}. Optional geographic_observations entries link each publisher geography and scope to source_key: {id,source_key,geography,market_scope,basis:"reported|calculated",currency?:"USD",market_definition?,segment_code?,base_year,base_usd_b,reported_base_share_pct?,forecast_year?,forecast_usd_b?,reported_cagr?,cagr_period_start?,cagr_period_end?,conflict_group?,model_region_code?,note?}. The adopted world anchor is the SSOT; a comparable linked observation supplies its regional margin (non-2026 values are converted when a CAGR or endpoint-pair rate exists) and adding segment_code fixes that region×segment cell. Only unconfirmed cross cells are RAS/IPF-estimated, preserving world, regional and segment base/forecast margins and growth rates. The response returns reconciliation and value-level provenance. Use exactly one adopted 2026 world anchor, document all considered sources and one explicit relative residual, and enter CAGR as a fraction; mismatches above tolerance fail with explicit validation errors.',
    activities: ["market-research"],
    description: "Land an agent-researched matrix or build a sourced regional model as a new analysis version.",
  },
  {
    name: "update_market_industry",
    kind: "write",
    method: "PATCH",
    path: "/api/market-overview/industry/{industryId}",
    body: "required",
    bodyHint:
      '{"name_ko":"...","name_en":"Operational technology (OT) security"|null,"ksic_code":"28121"|null,"pinned":true|false} — send only the fields to change; ksic_code can be set alone; name_en null requests an automatic English-name suggestion',
    activities: ["market-research"],
    description:
      "Update an industry's Korean name, English name, KSIC code, or S1 list pinning (partial update; send only the fields to change). name_en is the English term S1 uses for English-language searches: an explicit string (1-120 chars, no Hangul; 400 invalid_name_en otherwise) is stored as given and wins; null asks the server to suggest one from the Korean name. When name_ko changes and name_en is omitted, the server re-suggests the English name only if the stored value was never human-set (empty, equal to the old Korean name, containing Hangul, or the previous automatic suggestion); a person-set English name is kept, and an unavailable suggestion leaves it unchanged. KSIC code format validation (400 invalid_ksic_code) and duplicate code rejection (409 code_in_use) come from the route; the call is audited as an MCP tool call.",
  },
  {
    name: "record_market_external_reference",
    kind: "write",
    method: "PUT",
    path: "/api/market-overview/industry/{industryId}/external-reference",
    body: "required",
    bodyHint:
      '{"source_label":"publisher + report title (required, max 300 chars)","source_url":"https://..." (http(s) only, max 2048)|null,"market_geography":"domestic"|"global" (required),"target_year":2030 (required, > 2026),"external_cagr_pct":6.5,"external_size_b":120.0,"base_year":2024,"base_size_b":90.0} — at least one of external_cagr_pct (> 0) / external_size_b / base_size_b is required; size figures are billions; base_year is 1900-2026 and not after target_year',
    activities: ["market-research", "data-source-acquisition"],
    description:
      'Register a user-supplied market data source (label, URL, figures) for an industry as an external reference. The record is a human-recorded reference attributed to the calling user (captured_from "user"), not an agent finding; it is appended as a new version that supersedes the industry\'s current active reference (earlier rows are kept, never deleted), and the write is audited (market_external_reference.set) under the calling user. Route validation answers 400 source_required / source_label_too_long (> 300 chars) / invalid_source_url (must start with http:// or https://) / source_url_too_long (> 2048 chars) / market_geography_required / invalid_market_geography / year_required / invalid_cagr / invalid_size / invalid_base_size / invalid_base_year / size_or_cagr_required, 422 reference_incoherent when base/target size and the stated CAGR disagree by more than 1.5pp/yr, and 404 for an unknown industry. Next step: call rerun_market_analysis so the recorded reference is used by the next analysis version. Retiring a reference is not exposed here.',
  },
  {
    name: "list_market_supporting_sources",
    kind: "read",
    method: "GET",
    path: "/api/market-overview/industry/{industryId}/supporting-sources",
    activities: ["data-source-acquisition"],
    description:
      "List independently recorded supporting external sources, including their market scope and metric provenance.",
  },
  {
    name: "record_market_supporting_source",
    kind: "write",
    method: "POST",
    path: "/api/market-overview/industry/{industryId}/supporting-sources",
    body: "required",
    bodyHint:
      '{"source_label":"Publisher and report","source_url":"https://...","reference_year":2025,"geography":"...","market_scope":"...","metrics":[{"label":"...","value":1,"unit":"USD billion","basis":"reported"}],"limitations":"optional","analysis_version_id":"optional version ID"}; calculated metrics require calculation text',
    activities: ["data-source-acquisition"],
    description:
      "Record an audited supporting source independently of the active external reference and S1 versions. Retrying the same validated payload returns the existing source.",
  },
  {
    name: "get_value_chain_graph",
    kind: "read",
    method: "GET",
    path: "/api/market-overview/value-chain-graph",
    query: true,
    activities: ["value-chain-analysis"],
    artifacts: ["stage:S1:3"],
    description: "The upstream/downstream value-chain graph.",
  },
  {
    name: "record_chain_link",
    kind: "write",
    method: "POST",
    path: "/api/market-overview/industry/{industryId}/chain-links",
    body: "required",
    bodyHint: BODY,
    activities: ["value-chain-analysis"],
    artifacts: ["stage:S1:3"],
    description: "Add a proxy/value-chain link for an industry.",
  },
  {
    name: "add_competitor",
    kind: "write",
    method: "POST",
    path: "/api/our-company/members/{memberId}/competitors",
    body: "required",
    bodyHint: BODY,
    activities: ["competitive-intelligence"],
    artifacts: ["stage:S1:2"],
    description: "Register a competitor for one of our group members.",
  },
  {
    name: "generate_competitor_proposals",
    kind: "generate",
    method: "POST",
    path: "/api/our-company/members/{memberId}/competitor-proposals/web-search",
    body: "optional",
    activities: ["competitive-intelligence"],
    description: "Web-search competitor candidates (proposals only; a person confirms).",
  },

  // ── S2 opportunity discovery ─────────────────────────────────────────
  {
    name: "discover_opportunities",
    kind: "generate",
    method: "POST",
    path: "/api/opportunities/discover",
    body: "required",
    bodyHint: BODY,
    activities: ["opportunity-discovery"],
    description: "Draft opportunity candidates along an industry value chain.",
  },
  {
    name: "recommend_attractiveness",
    kind: "generate",
    method: "POST",
    path: "/api/opportunities/{opportunityId}/attractiveness-recommendation",
    body: "optional",
    activities: ["opportunity-discovery"],
    description: "Recommend an attractiveness score with its rationale (a recommendation, not a decision).",
  },
  {
    name: "record_opportunity_factor",
    kind: "write",
    method: "POST",
    path: "/api/opportunities/{opportunityId}/factors",
    body: "optional",
    bodyHint: BODY,
    activities: ["opportunity-discovery"],
    description: "Derive the opportunity's evaluation factors.",
  },
  {
    name: "generate_business_model_sketch",
    kind: "generate",
    method: "POST",
    path: "/api/opportunities/{opportunityId}/sketch",
    body: "optional",
    activities: ["business-model-sketch"],
    description: "Generate a one-page business-model sketch from the linked S1 analysis.",
  },
  {
    name: "get_business_model_sketch",
    kind: "read",
    method: "GET",
    path: "/api/opportunities/{opportunityId}/sketch",
    activities: ["business-model-sketch"],
    description: "The persisted business-model sketch.",
  },
  {
    name: "get_entry_market_derivation",
    kind: "read",
    method: "GET",
    path: "/api/opportunities/{opportunityId}/entry-market-derivation",
    activities: ["entry-market-sizing"],
    artifacts: ["stage:S2:2"],
    description:
      "The S2 entry-market derivation state — linked S1 anchor, person-set target scope, ratio-factor chain (read-only; every write on this surface is human-only, ADR-0180).",
  },

  // ── S3 synergy and strategic fit ─────────────────────────────────────
  {
    name: "get_opportunity_screening",
    kind: "read",
    method: "GET",
    path: "/api/opportunities/{opportunityId}/screening",
    activities: ["strategic-fit-screening"],
    description:
      "Screening view — judgment inputs plus the deterministic Go/Hold/Kill recommendation (a recommendation only).",
  },
  {
    name: "start_synergy_analysis",
    kind: "generate",
    method: "POST",
    path: "/api/synergy/analyses",
    body: "required",
    bodyHint: BODY,
    activities: ["synergy-analysis", "synergy-red-team"],
    artifacts: ["stage:S3:1"],
    description: "Run a synergy analysis. The synergy score is a recommendation; a person confirms it in the web app.",
  },
  {
    name: "rerun_synergy_analysis",
    kind: "generate",
    method: "POST",
    path: "/api/synergy/analyses/{analysisId}/rerun",
    body: "optional",
    activities: ["synergy-analysis", "synergy-red-team"],
    description: "Re-run a synergy analysis.",
  },
  {
    name: "record_capability_list",
    kind: "write",
    method: "PUT",
    path: "/api/opportunities/{opportunityId}/capability-gap",
    body: "required",
    bodyHint: BODY,
    activities: [
      "strategic-fit-screening",
      "capability-register-greenfield",
      "capability-register-brownfield",
      "capability-assessment",
    ],
    artifacts: ["stage:S5:1"],
    description: "Save the required-capability list and gap register (S3 list, S5 gap assessment).",
  },
  {
    name: "draft_capability_gap",
    kind: "generate",
    method: "POST",
    path: "/api/opportunities/{opportunityId}/capability-gap/llm-draft",
    body: "optional",
    activities: ["capability-assessment"],
    description:
      "Requirement-side draft (nothing is saved): proposes extra capability rows from synergy areas (or, without a synergy analysis, the S2 sketch and S1 factors; each row's source says which) and fills EMPTY necessity (essential|partial_essential|optional) and required-level narrative with a basis each. Always detects rows with a missing necessity or required level and reports how many cells were filled and how many remain missing (batched LLM calls, per-item validation). Never touches holding fields; a person reviews and saves.",
  },
  {
    name: "check_capability_holding",
    kind: "generate",
    method: "POST",
    path: "/api/opportunities/{opportunityId}/capability-gap/holding-check",
    body: "optional",
    activities: ["capability-assessment"],
    description:
      "Holding-side draft (nothing is saved): proposes holding status, holding-level narrative and holding evidence (no holders; ADR-0172 amendment 2026-10-14 (2)) for unjudged or empty rows from group/affiliate profiles plus bounded external web search, with citations required (unsupported rows stay unjudged). Web text is untrusted data. Optional body {rows, webSearch:false, includeGroupMembers:true (adds up to 8 other members of the same group as evidence; default false)}. Rows left unevaluated come back with a short reason (unevaluatedReasons). Unverified (LLM-guessed) profile text is not citable. A person reviews and saves.",
  },
  {
    name: "draft_capability_judgement",
    kind: "generate",
    method: "POST",
    path: "/api/opportunities/{opportunityId}/capability-attainability/ai-draft",
    body: "optional",
    activities: ["capability-assessment"],
    description:
      "S5 judgement proposal (nothing is saved, nothing is confirmed): proposes resolution (build|partner|hire|invest), expected level, cost (KRW million) and months as ESTIMATES only when defensible, attainability grade, a short rationale, and the investment category (labor|opex|capex: 인건비/운영비/설비투자) for the linked investment line, each with a basis, for rows that are stale, unjudged or lack a resolution or expected level. Optional body {rowIds (max 12 rows per call), includeEvidence:false}. Fills only fields that are empty; unsupported fields stay empty with a reason (unfilled). Offline: stored S3 data and company profiles plus the LLM, no web search. A person reviews, edits and saves; confirming is a separate human-only act and has no tool.",
  },
  {
    name: "get_our_company_profile",
    kind: "read",
    method: "GET",
    path: "/api/our-company/members/{memberId}/profile",
    activities: ["our-company-profile"],
    description: "A group member's company profile.",
  },
  {
    name: "analyze_our_company_member",
    kind: "generate",
    method: "POST",
    path: "/api/our-company/members/{memberId}/analyze",
    body: "optional",
    activities: ["our-company-profile"],
    description: "Refresh the company-profile analysis for a group member.",
  },

  // ── S4 entry route (deal-shape tools below belong to the S7 deal-shape-evaluation activity since 2026-11-08) ──
  {
    name: "get_route_decisions",
    kind: "read",
    method: "GET",
    path: "/api/opportunities/{opportunityId}/route-decision",
    activities: ["route-strategy"],
    description: "Route decisions (and the open draft) for an opportunity.",
  },
  {
    name: "save_route_decision_draft",
    kind: "write",
    method: "PUT",
    path: "/api/opportunities/{opportunityId}/route-decision/draft",
    body: "required",
    bodyHint: BODY,
    activities: ["route-strategy"],
    description:
      "Save the route-decision DRAFT. The decision itself is a proposal a person confirms (propose_route_decision).",
  },
  {
    name: "get_deal_shape_evaluations",
    kind: "read",
    method: "GET",
    path: "/api/opportunities/{opportunityId}/deal-shapes",
    activities: ["deal-shape-evaluation"],
    artifacts: ["stage:S7:4"],
    description:
      "The opportunity-scope S7 deal-shape evaluation (brownfield only; hosted by target screening), overall viability first: verdict (unassessed | not_viable | viable), the live overall row or the live viable shape rows, superseded history, unselected shapes, the live_token a record call must echo, and the live viable count that kill criterion #9 reads (null = nothing recorded, which reads unassessed; an overall not-viable verdict reads 0). Call this BEFORE record_deal_shape_evaluation to get live_token.",
  },
  {
    name: "record_deal_shape_evaluation",
    kind: "write",
    method: "POST",
    path: "/api/opportunities/{opportunityId}/deal-shapes",
    body: "required",
    bodyHint:
      "Not viable: {viable: false, rationale: string (required), evidence_ref?: string, live_token: string} (no shape, no intent). Viable: {viable: true, intent: integration | capability_access, shapes: [{shape: full_acquisition | majority_stake | spv | holdco_route | joint_venture | minority_stake | license_in | co_development, rationale: string (required), evidence_ref?: string}] (1-8 unique shapes), live_token: string}. live_token comes from get_deal_shape_evaluations.",
    activities: ["deal-shape-evaluation"],
    artifacts: ["stage:S7:4"],
    description:
      "Record the overall deal-shape verdict on the opportunity's S7 deal-shape evaluation as the calling user - it is the data source of kill criterion #9 (brownfield only). Overall viability comes first: not viable needs one rationale only; viable needs the shape(s), the one intent and a rationale per shape. A write REPLACES the whole live set (history is kept), so call get_deal_shape_evaluations first and echo its live_token; a stale or missing token is refused with 409 deal_shape_stale. The write is also refused with 409 deal_shape_not_open before the opportunity reaches S7 or when its current route decision is not brownfield. Record only the overall verdict the user has explicitly given you and, for viable, only the shapes the user named, with the intent and rationales as they stated them; never infer viability from scores, route recommendations, advisory output, the recommend route or your own draft, and never add shapes the user did not select.",
  },
  {
    name: "get_route_advisory",
    kind: "read",
    method: "GET",
    path: "/api/opportunities/{opportunityId}/route-advisory",
    activities: ["route-advisory"],
    description: "Track advisor votes and the staging recommendation.",
  },
  {
    name: "generate_route_recommendation",
    kind: "generate",
    method: "POST",
    path: "/api/opportunities/{opportunityId}/route-recommendation",
    body: "optional",
    activities: ["route-strategy", "route-advisory"],
    description: "Recommend the entry route with reasoning (a recommendation, not a decision).",
  },

  // ── S5 greenfield entry ──────────────────────────────────────────────
  {
    name: "get_greenfield_assessment",
    kind: "read",
    method: "GET",
    path: "/api/greenfield/{opportunityId}",
    activities: ["capability-assessment", "entry-strategy", "business-case-lines"],
    description: "The greenfield self-entry assessment.",
  },
  {
    name: "record_greenfield_assessment",
    kind: "write",
    method: "POST",
    path: "/api/greenfield/{opportunityId}",
    body: "required",
    bodyHint: BODY,
    activities: ["capability-assessment", "entry-strategy", "business-case-lines"],
    artifacts: ["stage:S5:1", "stage:S5:2"],
    description:
      "Save the capability-gap resolutions, entry strategy (Build/Partner/Hire/Invest), and investment lines.",
  },
  {
    name: "generate_entry_strategy_recommendation",
    kind: "generate",
    method: "POST",
    path: "/api/greenfield/{opportunityId}/recommendation",
    body: "optional",
    activities: ["entry-strategy", "business-case-lines"],
    description: "Recommend investment-review items and entry strategy (amounts stay human inputs).",
  },
  {
    name: "draft_entry_strategy",
    kind: "generate",
    method: "POST",
    path: "/api/greenfield/{opportunityId}/entry-strategy-draft",
    body: "optional",
    activities: ["entry-strategy"],
    description:
      "S5 entry-strategy proposal (nothing is saved, nothing is decided): proposes the entry modes (build|partner|hire|invest, exactly one main) with a reason each, a rationale (max 600) and the considered-but-rejected alternatives (max 600), from stored S3 register, S4 decision record, opportunity context and company profile/disclosure data plus the LLM; no web search. A person fills only empty fields on the page and saves (record_greenfield_assessment). Without a configured LLM: 200 with an empty proposal.",
  },

  // ── S6 target universe and long list (brownfield) ────────────────────
  {
    name: "draft_universe_criteria",
    kind: "generate",
    method: "POST",
    path: "/api/brownfield/{opportunityId}/universe-criteria-draft",
    body: "optional",
    activities: ["target-universe-definition"],
    description: "Draft the target-universe criteria.",
  },
  {
    name: "record_universe_criterion",
    kind: "write",
    method: "POST",
    path: "/api/brownfield/{opportunityId}/eval-criteria",
    body: "required",
    bodyHint: BODY,
    activities: ["target-universe-definition"],
    artifacts: ["stage:S6:1"],
    description: "Add a target-universe / evaluation criterion.",
  },
  {
    name: "list_candidates",
    kind: "read",
    method: "GET",
    path: "/api/brownfield/{opportunityId}/targets",
    activities: ["target-longlist"],
    artifacts: ["stage:S7:1"],
    description:
      "The target-company long list and short list (read-only: Short List promotion is a human-only act, ADR-0200).",
  },
  {
    name: "add_candidate",
    kind: "write",
    method: "POST",
    path: "/api/brownfield/{opportunityId}/targets",
    body: "required",
    bodyHint: BODY,
    activities: ["target-longlist"],
    artifacts: ["stage:S6:2"],
    description: "Add a target company to the long list.",
  },
  {
    name: "generate_target_candidates",
    kind: "generate",
    method: "POST",
    path: "/api/brownfield/{opportunityId}/target-proposals/web-search",
    body: "optional",
    activities: ["target-longlist"],
    description: "Web-search target candidates (proposals only).",
  },

  // ── S7 target screening ──────────────────────────────────────────────
  {
    name: "get_candidate_eval_state",
    kind: "read",
    method: "GET",
    path: "/api/brownfield/{opportunityId}/targets/{targetId}/eval-state",
    activities: ["target-screening"],
    description: "Per-criterion evaluation state for one target.",
  },
  {
    name: "draft_candidate_screening",
    kind: "generate",
    method: "POST",
    path: "/api/brownfield/{opportunityId}/targets/{targetId}/screening-draft",
    body: "optional",
    activities: ["target-screening", "ownership-regulatory-screening"],
    description: "Draft the screening evidence for one target (draft only).",
  },
  {
    name: "record_candidate_screening",
    kind: "write",
    method: "PUT",
    path: "/api/brownfield/{opportunityId}/targets/{targetId}/eval-state/{criterionId}",
    body: "required",
    bodyHint: BODY,
    activities: ["target-screening", "ownership-regulatory-screening", "target-ranking"],
    artifacts: ["stage:S7:2"],
    description:
      "Record one criterion finding for a target. Stored as an unreviewed AI verdict (ai_draft); it never overwrites a person's verdict (409 human_verdict_locked) and cannot set na/waived. A person reviews it on the candidate detail screen. Scores feed the ranking; Short List promotion and the final rank order are human acts (neither is exposed).",
  },
  {
    name: "exclude_candidate",
    kind: "write",
    method: "POST",
    path: "/api/brownfield/{opportunityId}/targets/{targetId}/exclude",
    body: "required",
    bodyHint: BODY,
    activities: ["target-screening"],
    artifacts: ["stage:S7:3"],
    description: "Exclude a target and record the exclusion reason.",
  },

  // ── S8 business case and valuation ───────────────────────────────────
  {
    name: "get_business_case",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/business-case",
    activities: ["business-case-modeling"],
    description: "Business-case models, lines, and simulations for a project.",
  },
  {
    name: "save_business_case",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/business-case",
    body: "required",
    bodyHint: BODY,
    activities: ["business-case-modeling"],
    artifacts: ["stage:S8:1"],
    description: "Create a business-case model (manual cost/revenue lines or valuation).",
  },
  {
    name: "set_business_case_params",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/business-case/params",
    body: "required",
    bodyHint: BODY,
    activities: ["valuation", "quant-methods"],
    description:
      "Set the business-case generation parameters. The EV/Revenue band is human-only and cannot be set here.",
  },
  {
    name: "generate_business_case",
    kind: "generate",
    method: "POST",
    path: "/api/projects/{projectId}/business-case/generate",
    body: "optional",
    bodyHint: BODY,
    activities: ["business-case-modeling", "valuation", "quant-methods"],
    artifacts: ["stage:S8:1", "stage:S8:2", "stage:S8:3"],
    description:
      "Start business-case generation (NPV quantile simulation, BEP) in the background: answers 202 with a runId; follow it with get_business_case_run. 409 already_running returns the in-flight runId. Flags a RECOMMENDED case; adoption is a proposal a person confirms.",
  },
  {
    name: "get_business_case_run",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/business-case/generate/{runId}",
    activities: ["business-case-modeling"],
    description:
      "Status of a business-case generation run: per-activity progress (waiting/running/done/failed) while it runs, then the resulting cases.",
  },
  {
    name: "recommend_case_adoption",
    kind: "generate",
    method: "POST",
    path: "/api/projects/{projectId}/business-case/adoption-recommendation",
    body: "optional",
    activities: ["target-comparison"],
    artifacts: ["stage:S8:4"],
    description:
      "Compare cases/targets and recommend one (a recommendation; propose_case_adoption records the proposal).",
  },
  {
    name: "record_wacc",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/wacc",
    body: "required",
    bodyHint: BODY,
    activities: ["valuation", "wacc-hurdle-confirmation"],
    description: "Record WACC inputs for a project.",
  },
  {
    name: "record_target_costing",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/target-costing",
    body: "required",
    bodyHint: BODY,
    activities: ["valuation"],
    description: "Record target-costing analysis inputs.",
  },
  {
    name: "calibrate_proxy_chain",
    kind: "generate",
    method: "POST",
    path: "/api/projects/{projectId}/proxy-chain/calibrate",
    body: "optional",
    activities: ["quant-methods"],
    description: "Calibrate the project's proxy chain statistically.",
  },
  {
    name: "get_target_check",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/target-check",
    activities: ["target-comparison"],
    description:
      "Business-goal check for the adopted case: project goals (set by analysts, ADR-0159) plus affiliate/group standards, resolved project > affiliate > group per metric. Each entry has source (project|affiliate|group), shadowed, rationale and status; scope is null when the standards scope is unresolved but project goals still apply. Read only.",
  },

  // ── S9 due diligence ─────────────────────────────────────────────────
  {
    name: "tailor_dd_checklist",
    kind: "generate",
    method: "POST",
    path: "/api/projects/{projectId}/dd-checklist/tailor",
    body: "optional",
    bodyHint:
      "{domains?: [commercial|technical|legal], target_id?: string} — target_id (ADR-0157) must be a target whose DD a person already opened; omitted = the selected target. A write to an unopened target fails with 409.",
    activities: ["commercial-dd", "technical-dd", "legal-dd"],
    description:
      "Run the industry-tailored DD checklist chain. Writes PROPOSED custom items only; a person reviews them. Optional body.target_id scopes it to an opened comparison target.",
  },
  {
    name: "record_dd_finding",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/partners/{partnerId}/findings",
    body: "required",
    bodyHint: BODY,
    activities: ["commercial-dd", "legal-dd"],
    description: "Record a DD finding against a partner candidate (with its value impact).",
  },
  {
    name: "record_customer_coc",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/customer-coc",
    body: "required",
    bodyHint: BODY,
    activities: ["commercial-dd", "customer-retention-dd"],
    description: "Record a customer change-of-control clause finding.",
  },
  {
    name: "record_interview",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/interviews",
    body: "required",
    bodyHint: BODY,
    activities: ["commercial-dd"],
    description: "Record an expert/customer interview.",
  },
  {
    name: "record_antitrust_screen",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/antitrust",
    body: "required",
    bodyHint: BODY,
    activities: ["legal-dd", "antitrust-dd"],
    description: "Record the ownership/antitrust screening numbers (filing decisions stay human).",
  },
  {
    name: "record_site_assessment",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/sites",
    body: "required",
    bodyHint: BODY,
    activities: ["technical-dd"],
    description: "Record site/facility assessment scores.",
  },
  {
    name: "get_site_announcements",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/site-announcement",
    description:
      "The project's recorded site-announcement events (live row per kind, superseded history, kinds not yet recorded) and earliest_announced_on - the reference date kill criterion #5 compares the infrastructure plan's finalization date with (null = nothing recorded, which reads unassessed).",
  },
  {
    name: "record_site_announcement",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/site-announcement",
    body: "required",
    bodyHint:
      "{announced_on: YYYY-MM-DD (not in the future), announcement_kind: board_resolution | public_announcement | mou_signing | regulatory_filing, evidence_ref: doc:<id> | src:<code> | https://<url> (the announcement itself), site_id?: string}",
    description:
      "Record ONE site-announcement event (its date, kind and evidence citation) as the calling user - it is the reference date of kill criterion #5. Record only a date the user has explicitly given you, or one the user read verbatim from the cited announcement document; never infer, estimate or copy a date from recording times, gate dates, document timestamps or search results. Re-recording a kind corrects that kind's row (audited); a different kind is a separate event and the earliest date counts.",
  },
  {
    name: "get_dimension_inputs",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/dimension-inputs",
    query: true,
    description:
      "The project's judged-variable assertions (live and superseded, with reviewed_by and effective_on) and the list of assertable variables. Only a live AND reviewed assertion counts as evidence; query var_key narrows to one variable.",
  },
  {
    name: "record_dimension_input",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/dimension-inputs",
    body: "required",
    bodyHint:
      "{var_key: an assertable variable (e.g. infra.plan_finalized), value: string | number | boolean per the variable's type (infra.plan_finalized: 'yes' | 'no'), evidence_ref: doc:<id> | src:<code> | https://<url>, rationale: string (required), effective_on?: YYYY-MM-DD (REQUIRED for infra.plan_finalized = 'yes': the date of the finalized plan document; refused for 'no'), observed_at?: ISO, run_id?: string}",
    description:
      "Record ONE judged-variable assertion as the calling user; it lands UNREVIEWED and counts only after a different person reviews it in the web app (there is no tool for the review). Record only a value the user has explicitly given you; for infra.plan_finalized = 'yes' the effective_on date must be the one the user stated or read verbatim from the cited finalized plan document - never infer, estimate or copy a date from recording times, gate dates or document timestamps. Re-recording a variable supersedes its live assertion and resets its review.",
  },
  {
    name: "record_permit",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/permits",
    body: "required",
    bodyHint: BODY,
    activities: ["legal-dd"],
    description: "Record a permit or certification (tracked separately).",
  },
  {
    name: "request_dd_waiver",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/waivers",
    body: "required",
    bodyHint:
      "Waiver request fields (governance_doc_id, clause_ref = '<checklist_id> <item_id>' or dd_item, reason, approver_role = entity-ic-reviewer | group-ic-reviewer, expires_at); optional target_id (ADR-0157) scopes it to an opened comparison target — 409 when DD was never opened there. A waiver on one target never applies to another. Do NOT send approved_by: it never grants authority (ignored and logged; rejected once the compatibility window ends). A mandatory non-waiver-eligible item is 422 not_waivable; the reason must state the actual reasoning (422 rationale_insufficient). A request is always pending until a different human holding the approver role approves it in the web app (ADR-0186).",
    activities: ["dd-waiver-review"],
    description:
      "File a waiver REQUEST (always pending). Approval is a separate human act in the web app by a different person holding the approver human role (ADR-0186); no MCP tool can approve.",
  },

  // ── S10 investment structure ─────────────────────────────────────────
  {
    name: "get_deal_structure",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/deal-structure",
    activities: ["deal-structure-hypothesis", "financing-plan"],
    description: "Deal-structure hypotheses and the financing plan (sources and uses).",
  },
  {
    name: "record_deal_structure",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/deal-structure",
    body: "required",
    bodyHint:
      "{action: hypothesize | add_financing_entry | remove_financing_entry, ...fields}. complete_four_axis is a human approval (propose_approval).",
    blockBody: { field: "action", values: ["complete_four_axis"] },
    activities: ["deal-structure-hypothesis", "financing-plan"],
    artifacts: ["stage:S10:2"],
    description:
      "Hypothesize a deal structure or edit financing lines. The four-axis completion is a human approval, not available here.",
  },
  {
    name: "recommend_deal_structure",
    kind: "generate",
    method: "POST",
    path: "/api/projects/{projectId}/deal-structure-recommendation",
    body: "optional",
    activities: ["deal-structure-hypothesis"],
    description: "Recommend a deal structure (a recommendation only).",
  },

  // ── S11 investment review and execution ──────────────────────────────
  {
    name: "generate_gate_brief",
    kind: "generate",
    method: "POST",
    path: "/api/projects/{projectId}/gate-brief",
    body: "optional",
    activities: ["ic-preparation", "risk-review", "group-review"],
    description:
      "Compose the gate brief for entity_ic / group_ic (on demand, nothing decided). The result carries brief_id (pass it to propose_gate_decision so the AI recommendation is recorded beside the human decision) and the deterministic kill-criteria evaluation.",
  },
  {
    name: "get_charter",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/charter",
    activities: ["charter-baseline"],
    description: "The project charter with version history.",
  },
  {
    name: "record_charter_amendment",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/charter",
    body: "required",
    bodyHint: BODY,
    activities: ["charter-baseline"],
    artifacts: ["stage:S11:2"],
    description:
      "Append a charter amendment (new version). Confirming the baseline is a human approval (propose_approval).",
  },
  {
    name: "record_jv_term",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/jv-terms",
    body: "required",
    bodyHint: BODY,
    activities: ["investment-structuring"],
    description: "Record a JV term (equity structure, governance, exit clauses).",
  },
  {
    name: "record_incentive",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/incentives",
    body: "required",
    bodyHint: BODY,
    activities: ["investment-structuring", "incentive-dd"],
    description: "Record a regional incentive for the investment structure.",
  },
  {
    name: "run_rag_recompute",
    kind: "generate",
    method: "POST",
    path: "/api/projects/{projectId}/rag/recompute",
    body: "optional",
    activities: ["risk-review"],
    description: "Recompute the AI-PROPOSED RAG grade (idempotent; capped by data confidence; never a decision).",
  },
  {
    name: "record_establishment",
    kind: "write",
    method: "PUT",
    path: "/api/projects/{projectId}/establishment",
    body: "required",
    blockBody: { field: "status", values: ["done"] },
    activities: ["entity-establishment-execution"],
    artifacts: ["stage:S11:4"],
    bodyHint:
      "{ step_no: 1-5, status: in_progress | halted | escalated, origin: internal | joint, mode?: new_entity | business_unit, note?, evidence_url? }",
    description:
      "Record an establishment step status (in_progress / halted / escalated) with a note, for the project's CURRENT establishment mode (new_entity = entity-formation steps, business_unit = new-business-unit steps; read the current mode and step titles from get_project_process or the establishment record). mode is optional and only a consistency check — it can never set the mode (409 mode_mismatch); if the mode is not chosen yet (409 mode_not_chosen) use propose_establishment_mode. Completion (done), assignment, reopen and choosing the mode are human-only: tell the user to do it in the web UI.",
  },
  {
    name: "record_pmi_key_talent",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/pmi/key-talent",
    body: "required",
    bodyHint: BODY,
    description:
      "PMI planning draft: a key-talent retention entry (status: active | departed_regretted | departed_planned). (PMI kickoff itself is not exposed.)",
  },
  {
    name: "record_pmi_synergy_certification",
    kind: "write",
    method: "POST",
    path: "/api/projects/{projectId}/pmi/synergy-certifications",
    body: "required",
    bodyHint: BODY,
    description: "PMI planning draft: a synergy-certification entry. (PMI kickoff itself is not exposed.)",
  },

  // ── S12 post-investment monitoring ───────────────────────────────────
  {
    name: "generate_monitoring_brief",
    kind: "generate",
    method: "POST",
    path: "/api/projects/{projectId}/monitoring-brief",
    body: "optional",
    activities: ["portfolio-monitoring"],
    description: "Compose the portfolio monitoring brief (read-only analysis).",
  },
];

export const STAGE_TOOLS: readonly RegistryTool[] = SPECS.map(routeTool);
