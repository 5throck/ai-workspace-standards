// @version 1.1.0
// Stable engine blocker keys (ADR-0187 phase P3, finding H8).
//
// Every artifact an S1-S12 completion predicate (lib/process-flow.ts and the
// modules it delegates to) can report as missing has ONE stable key here. The
// key - not the Korean label - is what process/flow.spec.yaml `blockers:`
// declares and what scripts/co-newbiz/process-ssot-check.ts
// (check-engine-spec-parity) compares. The label stays the exact string the
// engine has always emitted (it is persisted in gate_decision.missing_artifacts_json
// and mirrored by flow.spec requiredArtifacts in STAGES), so no stored record
// and no consumer changes meaning.
//
// v1.1.0 (ADR-0230 / design 2026-12-16-llm-output-locale §8): the legacy
// Korean labels live in the ko catalog under `processBlockerLabels.*` (exact
// legacy strings, key parity with en); user-facing localized labels stay in
// `processBlockers.*`. `blocker` returns the exact legacy string from the ko
// catalog; `blockerMessageKey` resolves a stored label back to its
// `processBlockers.<key>` catalog key.
//
// Display text goes through i18n: every key has a `processBlockers.<key>`
// message in locales/ko.json and locales/en.json (tests/unit/
// process-blocker-keys.test.ts enforces ko/en parity and full coverage).
//
// Key format: `s<stage number>.<snake_case>`; the prefix is the stage the
// blocker belongs to (the parity validator relies on it).

import { catalogText } from "./localization/prose.ts";

const label = (catalogKey: string): string => catalogText("ko", `processBlockerLabels.${catalogKey}`);

export const BLOCKER_LABELS = {
  "s1.market_size_growth": label("s1_market_size_growth"),
  "s1.value_chain_structure": label("s1_value_chain_structure"),
  "s1.competitive_structure": label("s1_competitive_structure"),
  "s1.data_confidence_grade": label("s1_data_confidence_grade"),
  "s2.attractiveness_assessment": label("s2_attractiveness_assessment"),
  "s2.entry_market": label("s2_entry_market"),
  "s3.synergy_assessment": label("s3_synergy_assessment"),
  "s3.strategic_fit_judgement": label("s3_strategic_fit_judgement"),
  "s3.capability_register": label("s3_capability_register"),
  "s3.opportunity_selected": label("s3_opportunity_selected"),
  "s4.route_decision": label("s4_route_decision"),
  "s4.brownfield_sub_track": label("s4_brownfield_sub_track"),
  "s4.five_criteria_scores": label("s4_five_criteria_scores"),
  "s4.alternatives_considered": label("s4_alternatives_considered"),
  "s4.legal_regulatory_screening": label("s4_legal_regulatory_screening"),
  "s5.capability_gap_register": label("s5_capability_gap_register"),
  "s5.capability_assessment": label("s5_capability_assessment"),
  "s5.entry_strategy": label("s5_entry_strategy"),
  "s5.alternatives_considered": label("s5_alternatives_considered"),
  "s5.greenfield_feasibility_checklist": label("s5_greenfield_feasibility_checklist"),
  "s5.site_selection_checklist": label("s5_site_selection_checklist"),
  "s6.target_universe": label("s6_target_universe"),
  "s6.longlist_attributes": label("s6_longlist_attributes"),
  "s6.longlist_coverage": label("s6_longlist_coverage"),
  "s6.pre_fs_go": label("s6_pre_fs_go"),
  "s7.candidate_screening": label("s7_candidate_screening"),
  "s7.candidate_verdict": label("s7_candidate_verdict"),
  "s7.candidate_evidence": label("s7_candidate_evidence"),
  "s7.knockout_shortlist": label("s7_knockout_shortlist"),
  "s8.business_case_per_target": label("s8_business_case_per_target"),
  "s8.business_case": label("s8_business_case"),
  "s8.npv_quantiles": label("s8_npv_quantiles"),
  "s8.bep_input_snapshot": label("s8_bep_input_snapshot"),
  "s8.target_selection_record": label("s8_target_selection_record"),
  "s8.wacc_hurdle_confirmed": label("s8_wacc_hurdle_confirmed"),
  "s9.dd_checklist_judgement": label("s9_dd_checklist_judgement"),
  "s9.dd_mandatory_resolved": label("s9_dd_mandatory_resolved"),
  "s10.deal_structure_hypothesis": label("s10_deal_structure_hypothesis"),
  "s10.sources_uses_balance": label("s10_sources_uses_balance"),
  "s10.uses_reconcile_adopted_investment": label("s10_uses_reconcile_adopted_investment"),
  "s10.downside_covenant_headroom": label("s10_downside_covenant_headroom"),
  "s10.funding_evidence": label("s10_funding_evidence"),
  "s11.entity_ic_approval": label("s11_entity_ic_approval"),
  "s11.group_ic_approval": label("s11_group_ic_approval"),
  "s11.adopted_business_case": label("s11_adopted_business_case"),
  "s11.charter_baseline": label("s11_charter_baseline"),
  "s11.human_reviewer_record": label("s11_human_reviewer_record"),
  "s11.pmi_kickoff": label("s11_pmi_kickoff"),
  "s11.establishment_mode": label("s11_establishment_mode"),
  "s11.business_unit_execution": label("s11_business_unit_execution"),
  "s11.entity_establishment_execution": label("s11_entity_establishment_execution"),
  "s11.condition_precedents": label("s11_condition_precedents"),
  "s11.classification_conflict": label("s11_classification_conflict"),
  "s11.execution_baseline": label("s11_execution_baseline"),
  "s12.venture_scorecard": label("s12_venture_scorecard"),
  "s12.scorecard_refresh": label("s12_scorecard_refresh"),
  "s12.transition_decision": label("s12_transition_decision"),
  "s12.tranche_condition": label("s12_tranche_condition"),
  "s12.core_handoff": label("s12_core_handoff"),
  "s12.divest_plan": label("s12_divest_plan"),
  "s12.learning_capture": label("s12_learning_capture"),
} as const;

export type BlockerKey = keyof typeof BLOCKER_LABELS;

/** The label the engine reports in `missing` / `requiredArtifacts` for a key. */
export function blocker(key: BlockerKey): string {
  return BLOCKER_LABELS[key];
}

/** Stage id ("S3") a key belongs to. */
export function blockerStage(key: BlockerKey): string {
  return key.split(".")[0].toUpperCase();
}

/**
 * Resolve a stored/reported label to its key. Labels are unique within a stage
 * (two stages may share one, e.g. "검토한 대안"), so a caller that knows the
 * stage passes it; without a stage the first match wins.
 */
export function blockerKeyForLabel(label: string, stage?: string): BlockerKey | undefined {
  const keys = Object.keys(BLOCKER_LABELS) as BlockerKey[];
  const hit = keys.filter((k) => BLOCKER_LABELS[k] === label);
  if (stage) return hit.find((k) => blockerStage(k) === stage.toUpperCase());
  return hit[0];
}

/** i18n catalog key (`processBlockers.<key>`) for a reported label, or undefined for free-form text. */
export function blockerMessageKey(label: string, stage?: string): string | undefined {
  const key = blockerKeyForLabel(label, stage);
  return key ? `processBlockers.${key.replace(".", "_")}` : undefined;
}
