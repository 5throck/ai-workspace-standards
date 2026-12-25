// Linked-industry queue selection and payload helpers (design
// 2026-12-15-s1-new-analysis-geography-value-chain-design D-1..D-12; rerun
// geography step revision 2026-12-15-s1-region-total-label-and-rerun-geography-design D-3..D-7).
// Pure, React-free module — unit tested by tests/unit/link-analysis-queue.test.ts.
import { KO_DATA } from "./ko-data-values.ts";

export const LINKED_RELATIONS = [
  KO_DATA.relationDown,
  KO_DATA.relationDown2,
  KO_DATA.relationUp,
  KO_DATA.relationUp2,
] as const;
export type LinkedRelation = (typeof LINKED_RELATIONS)[number];

/** Red-team guardrail — the waiting-queue cap for newly queued non-locked candidates. */
export const MAX_QUEUE_SELECTIONS = 5;

export type MarketGeographyValue = "domestic" | "global";
export type LinkModalStep = "geography" | "candidates";
export type RerunGeographyMode = "inherit" | "declare" | "change";

export function isQueueableRelation(r: string): r is LinkedRelation {
  return (LINKED_RELATIONS as readonly string[]).includes(r);
}

/**
 * New analysis (rerunAnalysisId === null) never uses the geography step — the
 * form already confirmed the geography and the modal opens at "candidates".
 * Re-analysis always opens at "geography" (stored value preselected, legacy
 * NULL left empty and required) so the scope can be kept or changed (D-3).
 */
export function initialLinkModalStep(
  rerunAnalysisId: string | null,
  _storedGeography: MarketGeographyValue | null,
): LinkModalStep {
  if (rerunAnalysisId !== null) return "geography";
  return "candidates";
}

/** New-analysis form submit gate: name required + geography selected. */
export function canSubmitNewAnalysisForm(name: string, geography: "" | MarketGeographyValue): boolean {
  return name.trim().length > 0 && geography !== "";
}

/** 1단계 선택 게이트(신규·공통): 범위 선택 필수. */
export function canProceedFromGeographyStep(geo: "" | MarketGeographyValue): boolean {
  return geo !== "";
}

/** 저장 범위와 다른 범위를 고른 경우(변경 모드)인가. */
export function isRerunGeographyChange(
  chosen: "" | MarketGeographyValue,
  stored: MarketGeographyValue | null,
): boolean {
  return chosen !== "" && stored !== null && chosen !== stored;
}

/** 재분석 1단계 `다음` 게이트: 범위 선택 + (변경 모드이면) 사유 비어 있지 않음. */
export function canProceedFromRerunGeographyStep(
  chosen: "" | MarketGeographyValue,
  stored: MarketGeographyValue | null,
  reason: string,
): boolean {
  if (!canProceedFromGeographyStep(chosen)) return false;
  if (isRerunGeographyChange(chosen, stored)) return reason.trim() !== "";
  return true;
}

export type RerunGeographyRequest =
  | { ok: false; reason: "geography_required" | "reason_required" }
  | { ok: true; mode: RerunGeographyMode; payload: Record<string, unknown> };

export type RerunEvidenceMode = "standard" | "lightweight";
export type RerunEvidenceModeRequest =
  | { ok: false; reason: "reason_required" }
  | { ok: true; mode: RerunEvidenceMode; payload: Record<string, unknown> };

/**
 * Default evidence acquisition mode for a rerun (ADR-0235): standard unless
 * the caller explicitly opts into lightweight with a non-empty reason.
 */
export function resolveRerunEvidenceModeRequest(input: {
  mode: RerunEvidenceMode;
  reason: string;
}): RerunEvidenceModeRequest {
  if (input.mode === "standard") return { ok: true, mode: "standard", payload: {} };
  const trimmed = input.reason.trim().slice(0, 500);
  if (trimmed === "") return { ok: false, reason: "reason_required" };
  return {
    ok: true,
    mode: "lightweight",
    payload: { evidence_mode: "lightweight", evidence_mode_reason: trimmed },
  };
}

/** 재분석 본문 지리 필드를 단일 규칙으로 만든다(D-7). */
export function resolveRerunGeographyRequest(input: {
  chosen: "" | MarketGeographyValue;
  stored: MarketGeographyValue | null;
  reason: string;
}): RerunGeographyRequest {
  const { chosen, stored, reason } = input;
  if (chosen === "") return { ok: false, reason: "geography_required" };
  if (stored === null) {
    return { ok: true, mode: "declare", payload: { market_geography: chosen } };
  }
  if (chosen === stored) {
    return { ok: true, mode: "inherit", payload: {} };
  }
  const trimmed = reason.trim();
  if (trimmed === "") return { ok: false, reason: "reason_required" };
  return {
    ok: true,
    mode: "change",
    payload: {
      market_geography_change: chosen,
      confirm_scope_change: true,
      reason: trimmed,
    },
  };
}

export interface QueueCandidate {
  name_ko: string;
  locked: boolean;
  relation: string;
}

/**
 * Names selected in this submission that actually get newly queued, in
 * candidate-list order: non-locked, not the primary, and whitelisted relation.
 * Locked candidates are preselected in `selected` but never consume the cap (Q-3).
 */
export function queueableLinkedNames(
  selected: ReadonlySet<string>,
  candidates: ReadonlyArray<QueueCandidate>,
  primaryName: string,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    if (seen.has(c.name_ko)) continue;
    if (!selected.has(c.name_ko)) continue;
    if (c.locked || c.name_ko === primaryName || !isQueueableRelation(c.relation)) continue;
    seen.add(c.name_ko);
    out.push(c.name_ko);
  }
  return out;
}

/**
 * Toggle permission: deselecting an already selected item is always allowed;
 * a locked candidate is pinned (selection and deselection both refused); a new
 * item is allowed only while the queueable count is below MAX_QUEUE_SELECTIONS.
 */
export function canToggleQueueSelection(
  selected: ReadonlySet<string>,
  candidates: ReadonlyArray<QueueCandidate>,
  primaryName: string,
  name: string,
): boolean {
  const candidate = candidates.find((c) => c.name_ko === name);
  if (!candidate) return false;
  if (candidate.locked) return false;
  if (selected.has(name)) return true;
  if (name === primaryName || !isQueueableRelation(candidate.relation)) return false;
  return queueableLinkedNames(selected, candidates, primaryName).length < MAX_QUEUE_SELECTIONS;
}

export interface LinkedQueuePayload {
  name_ko: string;
  after_analysis_id: string;
  linked_relation: LinkedRelation;
  market_geography: MarketGeographyValue;
}

/** Payloads for POST /api/market-overview/analyses — candidate-list order, same geography. */
export function buildLinkedQueuePayloads(input: {
  primaryName: string;
  anchorAnalysisId: string;
  marketGeography: MarketGeographyValue;
  candidates: ReadonlyArray<QueueCandidate>;
  selected: ReadonlySet<string>;
}): LinkedQueuePayload[] {
  const names = new Set(queueableLinkedNames(input.selected, input.candidates, input.primaryName));
  const out: LinkedQueuePayload[] = [];
  const seen = new Set<string>();
  for (const c of input.candidates) {
    if (seen.has(c.name_ko) || !names.has(c.name_ko)) continue;
    if (!isQueueableRelation(c.relation)) continue;
    seen.add(c.name_ko);
    out.push({
      name_ko: c.name_ko,
      after_analysis_id: input.anchorAnalysisId,
      linked_relation: c.relation,
      market_geography: input.marketGeography,
    });
  }
  return out;
}
