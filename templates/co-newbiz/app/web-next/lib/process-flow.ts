// Process engine — docs/process-flow.md. Computes the derived process state
// for an Opportunity (S1→S7) or a promoted Project (S8→S12, ADR-0095) from
// persisted artifacts and gate decisions. current_stage is NEVER stored: UI and
// (future) agent orchestrators both call evaluateProcess().
//
// Opportunity는 S1~S7 라이프사이클 캐리어다 (ADR-0094) — 승격(promotion,
// ADR-0095) 이후 project가 S8~S12 캐리어가 되며, S5~S7 화면·API는 모두
// opportunityId 기준으로 동작한다. 비적용 단계(brownfield의 S5, greenfield의
// S6/S7)는 'skipped'로 표시된다.
import { getDb } from "../../../db/client.ts";
import { effectiveGateVerdict, effectiveState, type CountersignState } from "../../../db/lib/gate-effective.ts";
import { hasScreeningEvidence, listTargets, longListCandidateGaps, screeningSummary } from "./brownfield-targets.ts";
import { countSourcedCapabilityRows } from "./capability-gap.ts";
import { AGENT_KEYS } from "./agent-registry.generated.ts";
import { latestPmiKickoff, pmiKickoffApplies } from "./pmi-kickoff.ts";
import { resolveS8Staleness } from "./business-case.ts";
import { adoptedModelId, executionBaselineS11Check } from "./greenfield-execution.ts";
import { ddCompletionSummary } from "./dd-checklist-tailor.ts";
import { establishmentProgress, reopenedAfterGate } from "./establishment.ts";
import { isFreshReviewCycle } from "./portfolio.ts";
import { s11ConditionBlockers } from "./gate-conditions.ts";
import { blocker, blockerKeyForLabel, blockerMessageKey } from "./process-blocker-keys.ts";
import { s10M1Checks, s10M1Grandfathered } from "./s10-checks.ts";
import { checklistStageBlockers } from "./checklist-gate-consumers.ts";
import { latestCompletedS1 } from "./s1-reference.ts";

export type StageId = "S1" | "S2" | "S3" | "S4" | "S5" | "S6" | "S7" | "S8" | "S9" | "S10" | "S11" | "S12";
export type GateId = "screening" | "pre_fs" | "target_screening" | "fs" | "dd" | "entity_ic" | "group_ic";
export type GateVerdict = "pending" | "go" | "hold" | "kill";

export interface StageDefinition {
  id: StageId;
  name: string;
  sequence: number;
  objective: string;
  applicableTracks: Array<"greenfield" | "brownfield" | "all">;
  gateIds: GateId[];
  requiredArtifacts: string[]; // human-readable artifact identifiers
}

// The STAGES list mirrors process/flow.spec.yaml verbatim (id, name, objective,
// gates, requiredArtifacts). The raw spec Korean lives in the JSON mirror so this
// file carries no Korean literals; localized display copy is resolved separately
// through payload.stage_defs.* in localizedStage().
export const STAGES: StageDefinition[] = (
  stageMirror as Array<{
    id: StageId;
    name: string;
    sequence: number;
    objective: string;
    gateIds: GateId[];
    requiredArtifacts: string[];
  }>
).map((s) => ({
  id: s.id,
  name: s.name,
  sequence: s.sequence,
  objective: s.objective,
  applicableTracks: ["all"] as StageDefinition["applicableTracks"],
  gateIds: s.gateIds,
  requiredArtifacts: s.requiredArtifacts,
}));
// applicableTracks per spec: S5 greenfield-only, S6/S7 brownfield-only; all others both.
STAGES.find((s) => s.id === "S5")!.applicableTracks = ["greenfield"];
STAGES.find((s) => s.id === "S6")!.applicableTracks = ["brownfield"];
STAGES.find((s) => s.id === "S7")!.applicableTracks = ["brownfield"];

/** S12 포트폴리오 전환 결정 어휘 5종 (flow.spec S12, portfolio-venture-monitoring). */
export const PORTFOLIO_TRANSITIONS = [
  "next_tranche_released",
  "held_evidence_incomplete",
  "graduate_to_core",
  "reduce_or_divest",
  "kill_with_learning_captured",
] as const;

/**
 * ADR-0151 migration date — decisions with decided_at >= this date must carry
 * their transition's dedicated record column (tranche_condition /
 * core_handoff / divest_plan; learning_capture for kills, unchanged). Earlier
 * ledger rows are grandfathered: a non-empty rationale suffices. No backfill
 * (ADR-0151 Accepted decision 2).
 */
export const ADR_0151_MIGRATION_DATE = "2026-10-02";

/**
 * ADR-0180 predicate date — the flow.spec v2.9.0 S2 completion criterion
 * (entry-market S1 link + person-set target scope) applies only to
 * opportunities created on/after this date; earlier opportunities keep the
 * legacy predicate (ADR-0151 precedent — a tightening never retroactively
 * un-completes in-flight work).
 */
export const ADR_0180_PREDICATE_DATE = "2026-10-17";

/**
 * ADR-0192 predicate date — the tightened S3 "strategic fit judgement"
 * criterion (the opportunity's synergy assessment must be human-confirmed
 * via synergy_score_confirmed_at AND carry a non-empty synergy_rationale,
 * the field the 2026-09-15 fit-verdict removal kept as the S3 judgement)
 * applies only to opportunities created on/after this date. Earlier
 * opportunities keep the legacy predicate (a non-empty attractiveness
 * `rationale`). No backfill (ADR-0151 precedent — a tightening never
 * retroactively un-completes in-flight work).
 */
export const ADR_0192_PREDICATE_DATE = "2026-11-06";

/**
 * Wave F-6 migration date (migrations 0125/0126). The F4 predicate tightenings
 * (S1 confidence grade, S3 capability list, S6 per-candidate source/attributes,
 * S7 per-candidate screening evidence, S11 PMI kickoff + human reviewer record)
 * apply only to entities created on/after this date. Earlier entities keep
 * the legacy predicates — design §9, ADR-0151 precedent: tightening a
 * predicate never retroactively un-completes in-flight work.
 *  - opportunity: opportunity.created_at
 *  - project: the earliest project_policy_pin.pinned_at (the policy version
 *    the project was pinned to when it entered the pipeline), falling back to
 *    md_project.created_at when it has no pin.
 */
export { WAVE_F_PREDICATE_DATE, PRE_FS_S6_GATE_DATE } from "./wave-f-date.ts";
import { WAVE_F_PREDICATE_DATE, PRE_FS_S6_GATE_DATE } from "./wave-f-date.ts";
import { readTargetScope } from "../../../db/repositories/entry-market.repository.ts";
import { cleanList, holdBlockerText } from "./review/review-display.ts";
import { resolveTrack } from "./project-track.ts";
import { gateIntegrityMode } from "./gate-integrity-flags.ts";
import { resolveWaccConfirmation, type WaccMissingItem } from "../../../db/lib/wacc-confirmation.ts";
import { defaultLocale, isLocale } from "../i18n/config.ts";
import { catalogText, prose } from "./localization/prose.ts";
import stageMirror from "./process-flow-stages.json";
import { translateProseRef } from "./localization/server-prose.ts";

/** Map a registered blocker label to its catalog text in the requested locale. */
function pfBlockerLabel(label: string, locale?: string | null, stage?: string): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  if (loc === defaultLocale) return label;
  const key = blockerMessageKey(label, stage);
  if (!key) return label;
  return translateProseRef(prose(key, {}), loc);
}

/** Stage metadata localized for the viewer locale (STAGES stays the Korean
 * spec mirror; catalogs under payload.stage_defs hold the display copy). */
function localizedStage<T extends StageDefinition>(stage: T, locale?: string | null): T {
  if (!locale || (isLocale(locale) && locale === defaultLocale)) return stage;
  const loc = isLocale(locale) ? locale : defaultLocale;
  const tr = (suffix: string): string | null => {
    const code = `payload.stage_defs.${stage.id}.${suffix}`;
    const value = translateProseRef(prose(code, {}), loc);
    return value === code ? null : value;
  };
  const name = tr("name") ?? stage.name;
  const objective = tr("objective") ?? stage.objective;
  const requiredArtifacts = stage.requiredArtifacts.map((a, i) => tr(`artifact_${i}`) ?? a);
  return { ...stage, name, objective, requiredArtifacts };
}

/** Catalog text for process-flow blockers/progress (payload.process_flow.*).
 * Default locale is ko so existing callers keep their Korean wording. */
function pf(
  locale: string | null | undefined,
  suffix: string,
  params: Record<string, string | number | boolean> = {},
): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  return translateProseRef(prose(`payload.process_flow.${suffix}`, params), loc);
}

function pfStageName(id: StageId, locale: string | null | undefined): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  if (loc === defaultLocale) return STAGES.find((s) => s.id === id)?.name ?? id;
  return translateProseRef(prose(`payload.stage_names.${id}`, {}), loc);
}

/** Wave F-6 predicate cut (design 2026-11-21-s67-completion-visibility §API C
 * reuses this exact engine rule so per-target `gaps` and the S6 predicate can
 * never disagree about grandfathering on the same screen). */
export function opportunityGrandfathered(opp: { created_at: string | null }): boolean {
  return (opp.created_at ?? "") < WAVE_F_PREDICATE_DATE;
}

/** ADR-0205: opportunities created before PRE_FS_S6_GATE_DATE never get the
 * `s6.pre_fs_go` blocker. Same comparison semantics as opportunityGrandfathered,
 * against its own cut-off (WAVE_F_PREDICATE_DATE is already past). */
export function opportunityPreFsS6Grandfathered(opp: { created_at: string | null }): boolean {
  return (opp.created_at ?? "") < PRE_FS_S6_GATE_DATE;
}

function projectGrandfathered(project: { id: string; created_at: string | null }): boolean {
  const pin = getDb()
    .query("SELECT MIN(pinned_at) AS at FROM project_policy_pin WHERE project_id = ?")
    .get(project.id) as { at: string | null };
  return (pin.at ?? project.created_at ?? "") < WAVE_F_PREDICATE_DATE;
}

export type ProcessEntity = { type: "opportunity"; id: string } | { type: "project"; id: string };

/**
 * design 2026-11-21-s67-completion-visibility §API A — per-stage `missing` is
 * the predicate's output translated to STABLE blocker keys (`s6.longlist_coverage`,
 * not its Korean label): the s67 criteria strip keys row state off these keys and
 * pairs the prose from the index-aligned `blockers`. The predicate internals stay
 * label-based (they feed top-level `requiredArtifacts`, which stays
 * byte-identical); every predicate and delegated module pushes through
 * `blocker(key)`, so the label→key lookup is total — the `?? label` fallback only
 * guards a future free-form push. Index alignment is preserved (same positions).
 */
function stageMissingKeys(stageId: StageId, labels: string[]): string[] {
  return labels.map((l) => blockerKeyForLabel(l, stageId) ?? l);
}

export interface ProcessEvaluation {
  entity: ProcessEntity;
  currentStage: StageId | null;
  completedStages: StageId[];
  blockedStages: StageId[];
  nextStage: StageId | null;
  blockers: string[];
  requiredArtifacts: string[];
  gateStatus: Partial<Record<GateId, GateVerdict>>;
  track: "greenfield" | "brownfield" | null;
  subTrack: string | null;
  terminated: boolean; // KILL recorded — process ends
  stages: Array<
    StageDefinition & {
      status: "complete" | "current" | "blocked" | "locked" | "skipped" | "terminated";
      /**
       * design 2026-11-21-s67-completion-visibility §API A — per-stage predicate
       * output, INDEX-ALIGNED (blockers[i] is the Korean prose for missing[i]).
       * `missing` carries STABLE blocker keys (lib/process-blocker-keys.ts), the
       * predicates' labels resolved via blockerKeyForLabel. Present for stages
       * whose predicate was evaluated (`complete` | `current`); `[]` for `locked`
       * / `skipped` / `terminated` (the sequential-entry loop does not evaluate
       * those — this field does not change that). Top-level `blockers` stays the
       * current-stage (plus HOLD) values, byte-identical.
       */
      blockers: string[];
      missing: string[];
      /** ADR-0205 — true only when grandfathering skipped a blocker for this stage (S6 `s6.pre_fs_go`
       * on an opportunity created before PRE_FS_S6_GATE_DATE); false elsewhere. Server-decided: clients
       * must not compare created_at themselves, so "exempt" is never confused with "met". */
      exempt?: boolean;
    }
  >;
  /** opportunity 전용 — 이미 프로젝트로 추진(승격)됐다면 그 project id. 승격
   * 후에는 팀 배정 등 세부 내용을 다시 노출하지 않고 이 값만으로 판단한다. */
  projectId: string | null;
  /** opportunity 전용 — 트랙 최종 단계(S5|S7)까지 완료(또는 트랙 skip)했지만
   * 아직 승격된 프로젝트가 없다. 캐리어 스코프(S1~S7, ADR-0094)가 끝났음을
   * 나타내는 명시적 마커다 — evaluateProcess는 기회도 S8~S12를 함께 걷기 때문에
   * currentStage가 프로젝트 전용 단계 S8로 읽힐 수 있고, 이 마커 없이는
   * "승격 대기"와 "S8 작업 중"을 구분할 수 없다. project 엔티티에서는 항상
   * false (프로젝트의 캐리어는 프로젝트 자신이다). */
  carrierScopeFinished: boolean;
  /** project 전용 (ADR-0186 D6) — 기록은 되었으나 아직 부서 검토자의 승인(countersign)을 기다리는 IC GO 게이트. gateStatus에는 maker/checker 강제 시 pending으로 보인다. */
  awaitingCountersign?: GateId[];
  /** project 전용 — 설립 실행 단계가 최근 유효한 dd/entity_ic/group_ic GO 이후 재개되었는지 (ADR-0165 addendum). opportunity에서는 생략. */
  reopenedAfterGate?: boolean;
}

export interface LatestGateDecision {
  /** Effective verdict: an IC GO awaiting its countersign reads `pending` when family maker_checker = enforce (ADR-0186 D6). */
  decision: GateVerdict;
  missing: string[] | null;
  rationale: string;
  judgementConfirmations: string[];
  /** The decision as recorded (before maker/checker mapping). */
  rawDecision: GateVerdict;
  id: string;
  decidedBy: string;
  /** Countersign state of the recorded decision (IC gates; `not_applicable` elsewhere). */
  countersign: CountersignState;
  /** True when the recorded GO is not (yet) effective - labels / inbox, whatever the flag mode. */
  awaitingCountersign: boolean;
}

/**
 * Latest non-stale decision per gate - THE reader of "what is the state of this gate" for the process engine, the
 * pipeline, the ladder, S11/S12, the IC package and the panels (ADR-0186 design 3.15). With `raw: true` the
 * recorded verdict is returned unmapped (history surfaces, the gate-decisions GET, which carry
 * `awaitingCountersign` themselves); every other caller gets the effective verdict.
 */
export function latestGateDecisions(
  entityType: "opportunity" | "project",
  entityId: string,
  opts: {
    raw?: boolean /** Force the maker/checker mapping on or off; default = family maker_checker is enforce. */;
    strict?: boolean;
  } = {},
): Map<GateId, LatestGateDecision> {
  const db = getDb();
  const rows = db
    .query(
      `SELECT id, gate, decision, decided_by, missing_artifacts_json, rationale, judgement_confirmations_json FROM (
         SELECT id, gate, decision, decided_by, missing_artifacts_json, rationale, judgement_confirmations_json,
                ROW_NUMBER() OVER (PARTITION BY gate ORDER BY decided_at DESC, id DESC) AS rn
         FROM gate_decision g WHERE g.entity_type = ? AND g.entity_id = ?
           AND NOT EXISTS (SELECT 1 FROM gate_decision_stale s WHERE s.decision_id = g.id)
       ) WHERE rn = 1`,
    )
    .all(entityType, entityId) as Array<{
    id: string;
    gate: GateId;
    decision: GateVerdict;
    decided_by: string;
    missing_artifacts_json: string | null;
    rationale: string;
    judgement_confirmations_json: string | null;
  }>;
  return new Map(
    rows.map((r) => {
      let judgementConfirmations: string[] = [];
      try {
        judgementConfirmations = r.judgement_confirmations_json
          ? (JSON.parse(r.judgement_confirmations_json) as string[])
          : [];
      } catch {
        /* corrupt json → none */
      }
      const eff =
        entityType === "project"
          ? effectiveState(
              db,
              entityId,
              { id: r.id, gate: r.gate, decision: r.decision, decided_by: r.decided_by },
              { strict: opts.strict },
            )
          : { verdict: r.decision as GateVerdict, state: "not_applicable" as CountersignState, awaiting: false };
      return [
        r.gate,
        {
          decision: opts.raw ? r.decision : (eff.verdict as GateVerdict),
          missing: r.missing_artifacts_json ? JSON.parse(r.missing_artifacts_json) : null,
          rationale: r.rationale,
          judgementConfirmations,
          rawDecision: r.decision,
          id: r.id,
          decidedBy: r.decided_by,
          countersign: eff.state,
          awaitingCountersign: eff.awaiting,
        },
      ];
    }),
  );
}
// Latest gate_decision per gate is shared by the process engine and the
// gate-decisions API so the tie-breaking rule cannot drift between surfaces.
// A decision marked stale (ADR-0157: the S8 selection changed after the dd
// decision) is kept in history but no longer counts — the gate must be re-judged.
// ADR-0135: 프로세스 엔진이 읽는 "현재 진출방식 결정"은 is_current=1 권위 행이다 —
// decided_at 최신순이 아니다. ADR-0124 초안(draft)은 결정이 아니므로 초안 행의
// decided_at이 final보다 새더라도 이 함수의 결과가 되지 않는다(초안 행은 0101의
// 부분 유니크 인덱스 아래 is_current=1을 가질 수 없다). S5 저장 가드
// (greenfield/[oppId] — 409 not_applicable_track)와 resolveTrack
// (project-track.ts)이 읽는 행과 동일해야 TrackGate(렌더 게이트)와 저장 가드가
// 같은 결정을 본다 — 초안 트랙 오염으로 인한 트랙 불일치 409 재발 방지.

export function latestRouteDecision(
  opportunityId: string,
):
  | { id: string; track: "greenfield" | "brownfield"; sub_track: string | null; alternatives_considered: string | null }
  | undefined {
  return getDb()
    .query(
      "SELECT id, track, sub_track, alternatives_considered FROM route_decision WHERE opportunity_id = ? AND is_current = 1 LIMIT 1",
    )
    .get(opportunityId) as
    | {
        id: string;
        track: "greenfield" | "brownfield";
        sub_track: string | null;
        alternatives_considered: string | null;
      }
    | undefined;
}

// ── Stage completion predicate registry ──────────────────────────────────
// Each stage's completion predicate is REGISTERED here, keyed by stage id,
// instead of living in an if/else chain inside the evaluator body. A new
// stage or case type adds its own entry (and the evaluator falls back to the
// documented default for unmapped stages) — the engine body stays untouched.
// Entries return the full evaluation (blockers/missing included) so early
// returns behave identically to the original inline branches.
type StageEvaluation = {
  complete: boolean;
  blockers: string[];
  missing: string[];
  /** True when a grandfathering rule skipped a blocker the stage would otherwise carry (S6 `s6.pre_fs_go`, ADR-0205). */
  exempt?: boolean;
};
interface OpportunityStageArgs {
  opp: OpportunityRow;
  locale?: string | null;
}
interface ProjectStageArgs {
  project: ProjectRowLite;
  gateStatus: Partial<Record<GateId, GateVerdict>>;
  locale?: string | null;
}

function s6DataEvaluation(opp: OpportunityRow, locale?: string | null): { blockers: string[]; missing: string[] } {
  const blockers: string[] = [];
  const missing: string[] = [];
  // flow.spec S6 (brownfield only): Target Universe 정의 + Long List 최소 커버리지.
  let universe: { min_long_list?: number } | null = null;
  try {
    universe = opp.target_universe_json ? (JSON.parse(opp.target_universe_json) as { min_long_list?: number }) : null;
  } catch {
    /* treat as undefined */
  }
  if (!universe) {
    blockers.push(pf(locale, "blockers.target_universe_needed"));
    missing.push(blocker("s6.target_universe"));
    return { blockers, missing };
  }
  const minLongList =
    typeof universe.min_long_list === "number" && universe.min_long_list > 0 ? universe.min_long_list : 3;
  // Coverage measures how many candidates the Long List DISCOVERED — all
  // registered rows regardless of status. Exclusions are the legitimate
  // OUTCOME of S7 screening; counting only non-excluded made every
  // post-screening exclusion retroactively regress S6 and re-lock S7+.
  const longList = (
    getDb().query("SELECT COUNT(*) c FROM brownfield_target WHERE opportunity_id = ?").get(opp.id) as { c: number }
  ).c;
  // Wave F-6: only candidates that carry the required attributes AND a source
  // count toward coverage (brownfield-target-identification procedure).
  // Grandfathered opportunities keep the raw row count.
  let covered = longList;
  if (!opportunityGrandfathered(opp)) {
    const candidates = listTargets(opp.id);
    const incomplete = candidates.filter((t) => longListCandidateGaps(t).length > 0);
    covered = candidates.length - incomplete.length;
    if (incomplete.length > 0) {
      blockers.push(
        pf(locale, "blockers.longlist_incomplete", {
          count: incomplete.length,
          names: incomplete
            .slice(0, 3)
            .map((t) => t.company_name)
            .join(", "),
          more: incomplete.length > 3 ? pf(locale, "suffix.more") : "",
        }),
      );
      missing.push(blocker("s6.longlist_attributes"));
    }
  }
  if (covered < minLongList) {
    blockers.push(
      pf(locale, "blockers.longlist_coverage", {
        covered,
        min: minLongList,
        note: covered !== longList ? pf(locale, "blockers.longlist_coverage_note") : "",
      }),
    );
    missing.push(blocker("s6.longlist_coverage"));
  }
  return { blockers, missing };
}

/** S6 data blockers (target_universe, longlist_attributes, longlist_coverage) - the part of S6 a person can
 * satisfy before the Pre-FS gate. gateGoPrerequisiteGaps("pre_fs") uses this (ADR-0205 circularity fix). */
export function s6DataBlockers(opp: OpportunityRow, locale?: string | null): { blockers: string[]; missing: string[] } {
  return s6DataEvaluation(opp, locale);
}

/** S6 = data blockers + `s6.pre_fs_go`, always LAST, also after the no-Universe early return, so
 * blockers[] and missing[] stay index-aligned (ADR-0205). The effective verdict is read (not raw), and the
 * blocker is skipped for opportunities created before PRE_FS_S6_GATE_DATE. */
function evaluateS6(opp: OpportunityRow, locale?: string | null): StageEvaluation {
  const { blockers, missing } = s6DataEvaluation(opp, locale);
  let exempt = false;
  if (opportunityPreFsS6Grandfathered(opp)) {
    exempt = true;
  } else {
    const latest = latestGateDecisions("opportunity", opp.id).get("pre_fs");
    if (latest?.decision !== "go") {
      blockers.push(pf(locale, latest?.decision === "hold" ? "blockers.pre_fs_hold" : "blockers.pre_fs_go_needed"));
      missing.push(blocker("s6.pre_fs_go"));
    }
  }
  return { complete: missing.length === 0, blockers, missing, exempt };
}

const OPPORTUNITY_STAGE_COMPLETION: Partial<Record<StageId, (args: OpportunityStageArgs) => StageEvaluation>> = {
  S1: ({ opp, locale }) => {
    const blockers: string[] = [];
    const missing: string[] = [];
    let complete = false;
    // S1 산출물은 산업 단위 시장분석(market-sizing 매트릭스·가치사슬 연계)이다.
    // 기회가 분석된 산업(market_scope)에서 파생된 경우 산업 산출물로
    // 완료기준을 대체 충족한다 — 개별 기회 필드는 S2 평가 입력으로 보완된다.
    // Wave F-6: the industry is the opportunity's real FK (migration 0126), not
    // a market_scope = name_ko string join.
    const industry = opp.industry_id ? { id: opp.industry_id } : undefined;
    const latestS1 = industry ? latestCompletedS1(getDb(), industry.id) : null;
    const hasMatrix = !!latestS1;
    const hasChain =
      !!industry &&
      !!getDb()
        .query("SELECT id FROM proxy_link WHERE from_industry_id = ? OR to_industry_id = ? LIMIT 1")
        .get(industry.id, industry.id);
    if (opp.market_size_krw_m === null || opp.growth_rate === null) {
      if (hasMatrix) {
        blockers.push(pf(locale, "blockers.s1_matrix_substitute"));
      } else {
        blockers.push(pf(locale, "blockers.s1_market_needed"));
        missing.push(blocker("s1.market_size_growth"));
      }
    }
    if (!opp.value_chain_node) {
      if (hasChain || hasMatrix) {
        blockers.push(pf(locale, "blockers.s1_chain_substitute"));
      } else {
        blockers.push(pf(locale, "blockers.s1_chain_needed"));
        missing.push(blocker("s1.value_chain_structure"));
      }
    }
    // flow.spec S1 completionCriteria — 최신 완료 버전 매트릭스에 경쟁 구조
    // (집중도 요약·주요 플레이어)가 기록되어야 한다. v2.4.0 도입 당시에는 기존
    // 완료 분석 다수가 경쟁 구조 이전 버전이라 소프트 권고로 유지했으나, 그
    // 전환기는 종료했다(2026-09-18 스펙-엔진 정합): 미기록이면 완료를 막고
    // requiredArtifacts 누락으로 요구한다. 재분석으로 보강한다.
    if (hasMatrix && industry) {
      const hasCompetitive =
        !!latestS1 &&
        (() => {
          try {
            return Boolean(
              (JSON.parse(latestS1.payload) as { matrix?: { competitive?: unknown } }).matrix?.competitive,
            );
          } catch {
            return false;
          }
        })();
      if (!hasCompetitive) {
        blockers.push(pf(locale, "blockers.s1_competitive_missing"));
        missing.push(blocker("s1.competitive_structure"));
      }
    }
    // flow.spec S1 completionCriteria 3: "데이터 신뢰도 등급이 기록되었다"
    // (Wave F-6; the grade is persisted per sizing version by migration 0125).
    // Grandfathered opportunities keep the legacy predicate.
    if (!opportunityGrandfathered(opp)) {
      const graded = latestS1 ? { g: latestS1.data_confidence_grade } : undefined;
      if (!graded?.g) {
        blockers.push(pf(locale, "blockers.s1_grade_missing"));
        missing.push(blocker("s1.data_confidence_grade"));
      }
    }
    complete = !missing.length; // blockers에 권고 문구가 있어도 산출물이 있으면 완료
    return { complete, blockers, missing };
  },
  S2: ({ opp, locale }) => {
    const blockers: string[] = [];
    const missing: string[] = [];
    let complete = false;
    if (opp.attractiveness_score === null) {
      blockers.push(pf(locale, "blockers.s2_attractiveness_needed"));
      missing.push(blocker("s2.attractiveness_assessment"));
    }
    // flow.spec S2 completionCriteria (v2.9.0, ADR-0180): the entry-market
    // surface must have been used — this opportunity carries the S1 sizing
    // link AND a person-set target scope. ADR-0181 slice 1: the scope reads
    // through the entry-market repository (0151 tables first, frozen JSON
    // fallback), so newly-saved scopes are seen regardless of the frozen
    // column. The DERIVATION CHAIN is deliberately NOT required: it is
    // decision support and never blocks (ADR-0179, 경계 #2/#4). Grandfathered
    // like every predicate tightening (ADR-0151 precedent): opportunities
    // created before the ADR date keep the legacy predicate — in-flight work
    // is never retroactively un-completed.
    if ((opp.created_at ?? "") >= ADR_0180_PREDICATE_DATE) {
      if (!opp.sizing_version_id) {
        blockers.push(pf(locale, "blockers.s2_entry_link"));
        missing.push(blocker("s2.entry_market"));
      } else if (!readTargetScope(getDb(), opp.id)) {
        blockers.push(pf(locale, "blockers.s2_entry_scope"));
        missing.push(blocker("s2.entry_market"));
      }
    }
    complete = blockers.length === 0;
    return { complete, blockers, missing };
  },
  S3: ({ opp, locale }) => {
    const blockers: string[] = [];
    const missing: string[] = [];
    let complete = false;
    if (opp.synergy_score === null) {
      blockers.push(pf(locale, "blockers.s3_synergy_needed"));
      missing.push(blocker("s3.synergy_assessment"));
    }
    // ADR-0192 (option A): the strategic-fit judgement is the confirmed
    // synergy assessment — synergy_score_confirmed_at set AND non-empty
    // synergy_rationale. Grandfathered: opportunities created before
    // ADR_0192_PREDICATE_DATE keep the legacy `opp.rationale` check (that
    // field is the S2 attractiveness rationale).
    if ((opp.created_at ?? "") >= ADR_0192_PREDICATE_DATE) {
      if (opp.synergy_score_confirmed_at === null || !(opp.synergy_rationale ?? "").trim()) {
        blockers.push(pf(locale, "blockers.s3_fit_confirmed"));
        missing.push(blocker("s3.strategic_fit_judgement"));
      }
    } else if (!opp.rationale) {
      blockers.push(pf(locale, "blockers.s3_rationale_needed"));
      missing.push(blocker("s3.strategic_fit_judgement"));
    }
    // flow.spec S3 / Wave F-6: the required-capability list must exist with a
    // recorded source per row (grandfathered opportunities exempt).
    if (!opportunityGrandfathered(opp) && countSourcedCapabilityRows(opp.capability_gap_json) === 0) {
      blockers.push(pf(locale, "blockers.s3_capability_needed"));
      missing.push(blocker("s3.capability_register"));
    }
    // flow.spec S3 completionCriteria: 최소 1개 기회가 selected. 이 기회 자체가
    // 진출 검토 대상으로 선택되지 않았으면 S4로 진행할 수 없다.
    if (opp.status === "dropped") {
      blockers.push(pf(locale, "blockers.s3_dropped"));
      missing.push(blocker("s3.opportunity_selected"));
    } else if (opp.status !== "selected") {
      blockers.push(pf(locale, "blockers.s3_selected_needed"));
      missing.push(blocker("s3.opportunity_selected"));
    }
    complete = missing.length === 0;
    return { complete, blockers, missing };
  },
  S4: ({ opp, locale }) => {
    const blockers: string[] = [];
    const missing: string[] = [];
    let complete = false;
    // flow.spec S4 completionCriteria: route_decision 존재(트랙 필수).
    // brownfield는 sub_track(7 라우트 중 1)을 요구하고, 5-criteria 채점은
    // 양 트랙 모두 의무다 (스펙 v2.2.0+ "Greenfield인 경우에도 5criteria 채점
    // 결과를 기록한다" — ADR-0104 트랙 간 비교 가능성). 검토한 대안은
    // requiredArtifacts이므로 완료 검사에 포함한다 (v2.4.1 정합 — S5 선례와
    // 동일한 비어 있지 않은 문자열 검사).
    const decision = latestRouteDecision(opp.id);
    if (!decision) {
      blockers.push(pf(locale, "blockers.s4_route_needed"));
      missing.push(blocker("s4.route_decision"));
    } else {
      if (decision.track === "brownfield" && !decision.sub_track) {
        blockers.push(pf(locale, "blockers.s4_subtrack_needed"));
        missing.push(blocker("s4.brownfield_sub_track"));
      }
      const scoreCount = (
        getDb().query("SELECT COUNT(*) c FROM route_decision_score WHERE decision_id = ?").get(decision.id) as {
          c: number;
        }
      ).c;
      if (scoreCount < 5) {
        blockers.push(pf(locale, "blockers.s4_five_criteria", { count: scoreCount }));
        missing.push(blocker("s4.five_criteria_scores"));
      }
      if (!decision.alternatives_considered?.trim()) {
        blockers.push(pf(locale, "blockers.alternatives_needed"));
        missing.push(blocker("s4.alternatives_considered"));
      }
    }
    // ADR-0187 P3 (finding H9): chk-legal-regulatory is a Screening-gate requirement
    // (compliance-engine semantics, lib/checklist-gate-consumers.ts) - off / shadow /
    // enforce by CO_NEWBIZ_CHECKLIST_CONSUMERS, opportunities before the P3 date exempt.
    {
      const lr = checklistStageBlockers(getDb(), opp, "S4", decision?.track ?? null, undefined, locale);
      blockers.push(...lr.blockers);
      missing.push(...lr.missing);
    }
    complete = missing.length === 0;
    return { complete, blockers, missing };
  },
  S5: ({ opp, locale }) => {
    const blockers: string[] = [];
    const missing: string[] = [];
    let complete = false;
    // flow.spec S5 (greenfield only): 역량 격차+해소 방식, 진출전략, 검토한 대안.
    // ADR-0136: 역량 격차 건수는 S3 레지스터(opportunity.capability_gap_json)에서
    // 센다 — greenfield_assessment.capability_gaps_json은 더 이상 채워지지 않는다.
    let gapCount = 0;
    try {
      gapCount = opp.capability_gap_json
        ? ((JSON.parse(opp.capability_gap_json) as { rows?: unknown[] }).rows ?? []).length
        : 0;
    } catch {
      /* unparseable = empty */
    }
    const a = getDb()
      .query(
        "SELECT entry_strategy, alternatives_considered FROM greenfield_assessment WHERE opportunity_id = ? ORDER BY updated_at DESC LIMIT 1",
      )
      .get(opp.id) as { entry_strategy: string | null; alternatives_considered: string | null } | undefined;
    if (gapCount === 0) {
      blockers.push(pf(locale, "blockers.s5_gap_needed"));
      missing.push(blocker("s5.capability_gap_register"));
    }
    if (!a) {
      blockers.push(pf(locale, "blockers.s5_assessment_needed"));
      missing.push(blocker("s5.capability_assessment"));
    } else {
      if (!a.entry_strategy) {
        blockers.push(pf(locale, "blockers.s5_strategy_needed"));
        missing.push(blocker("s5.entry_strategy"));
      }
      if (!a.alternatives_considered) {
        blockers.push(pf(locale, "blockers.alternatives_needed"));
        missing.push(blocker("s5.alternatives_considered"));
      }
    }
    // ADR-0187 P3 (finding H9): chk-greenfield-feasibility and chk-site-selection are
    // Pre-FS requirements (S5 is greenfield only) - same flag and cut-over as S4.
    {
      const gf = checklistStageBlockers(getDb(), opp, "S5", "greenfield", undefined, locale);
      blockers.push(...gf.blockers);
      missing.push(...gf.missing);
    }
    complete = missing.length === 0;
    return { complete, blockers, missing };
  },
  S6: ({ opp, locale }) => evaluateS6(opp, locale),
  S7: ({ opp, locale }) => {
    const blockers: string[] = [];
    const missing: string[] = [];
    let complete = false;
    // flow.spec S7 (brownfield only): 전 후보가 shortlisted(스크리닝 근거 포함) 또는
    // exclusion_reason 보유. Kill criterion: knock-out 통과 후보 0건 → KILL 검토.
    const targets = listTargets(opp.id);
    if (targets.length === 0) {
      blockers.push(pf(locale, "blockers.s7_targets_needed"));
      missing.push(blocker("s7.candidate_screening"));
      return { complete, blockers, missing };
    }
    const unresolved = targets.filter(
      (t) => t.status !== "shortlisted" && !(t.status === "excluded" && t.exclusion_reason),
    );
    if (unresolved.length > 0) {
      blockers.push(pf(locale, "blockers.s7_unresolved", { count: unresolved.length }));
      missing.push(blocker("s7.candidate_verdict"));
    }
    // Wave F-6: a shortlisted candidate needs screening evidence (an excluded
    // one is covered by its explicit exclusion_reason above). Grandfathered
    // opportunities exempt.
    if (!opportunityGrandfathered(opp)) {
      const noEvidence = targets.filter((t) => t.status === "shortlisted" && !hasScreeningEvidence(t));
      if (noEvidence.length > 0) {
        blockers.push(
          pf(locale, "blockers.s7_no_evidence", {
            count: noEvidence.length,
            names: noEvidence
              .slice(0, 3)
              .map((t) => t.company_name)
              .join(", "),
            more: noEvidence.length > 3 ? pf(locale, "suffix.more") : "",
          }),
        );
        missing.push(blocker("s7.candidate_evidence"));
      }
    }
    const koPassed = targets.filter((t) => t.status === "shortlisted" && screeningSummary(t).knockOutsPassed);
    if (koPassed.length === 0) {
      blockers.push(pf(locale, "blockers.s7_ko_none"));
      missing.push(blocker("s7.knockout_shortlist"));
    }
    complete = missing.length === 0;
    return { complete, blockers, missing };
  },
};

/**
 * Unmapped opportunity stages default to not-complete (no blockers recorded).
 * For S8–S12 (project-carrier stages, ADR-0095) this is what makes an
 * un-promoted opportunity read as "current on S8" — ProcessEvaluation's
 * carrierScopeFinished is the sanctioned signal that the S1–S7 carrier scope
 * is actually done and awaiting promotion, not working on S8.
 */
/** Single-stage predicate evaluation for an opportunity row — used by
 * evaluateProcess and by unit tests that target one stage's completion
 * criteria directly (e.g. the ADR-0192 S3 fit-judgement predicate). */
export function opportunityStageCompletion(
  stageId: StageId,
  opp: OpportunityRow,
  locale?: string | null,
): StageEvaluation {
  const stage = STAGES.find((s) => s.id === stageId);
  return stage ? evaluateOpportunityStage(stage, opp, locale) : { complete: false, blockers: [], missing: [] };
}

function evaluateOpportunityStage(
  stage: StageDefinition,
  opp: OpportunityRow,
  locale?: string | null,
): StageEvaluation {
  const predicate = OPPORTUNITY_STAGE_COMPLETION[stage.id];
  return predicate ? predicate({ opp, locale }) : { complete: false, blockers: [], missing: [] };
}

interface ProjectRowLite {
  id: string;
  project_no: string;
  origin: string | null;
  track: "greenfield" | "brownfield" | null;
  source_opportunity_id: string | null;
  created_at: string | null;
}

/**
 * Project stage completion (S8–S12), registered per stage id in
 * PROJECT_STAGE_COMPLETION below (same registry pattern as the opportunity
 * stages — a new project stage registers a predicate instead of editing the
 * evaluator body). Each check is deliberately a SIMPLE existing-schema probe —
 * Phase 3 (FS), Phase 4 (DD), Phase 5 (IC/설립) and Phase 6 (포트폴리오)
 * refine each one against their own richer artifacts; this skeleton
 * (ADR-0095) only pins the type and the spec port. Every check is now a real
 * predicate: S8 = ADR-0098, S9 = ADR-0099, S11 = ADR-0100, S12 = ADR-0101
 * (latest-cycle freshness) — no REFINEMENT markers remain.
 */
const PROJECT_STAGE_COMPLETION: Partial<Record<StageId, (args: ProjectStageArgs) => StageEvaluation>> = {
  S8: ({ project, locale }) => {
    const blockers: string[] = [];
    const missing: string[] = [];
    const db = getDb();
    // ADR-0098 (Phase 3): "민감도가 포함된 정량 평가가 존재한다 (시뮬레이션
    // 또는 밸류에이션 범위)" — mechanically checkable: ≥1 business_case_model
    // for the project AND ≥1 valuation_simulation row (the persisted NPV
    // percentiles). Both write paths (automatic generation and manual CRUD)
    // land in the same tables, so this check is write-path-agnostic. The
    // ADR-0095 placeholder ("REFINEMENT (Phase 3)" latest-model probe) is
    // paid off here; S9~S12 keep theirs.
    // ADR-0143 (flow.spec S8 subjectScope): brownfield의 분석 주체는 Short
    // List의 각 대상이다 — 전 대상이 각각 분석(모델 + p50 BEP + 입력 스냅샷)
    // 되어야 하고, 대상 비교와 사람의 대상 선정 기록(s8_target_select)까지
    // 완료 산물이다. greenfield는 프로젝트 자체가 주체 — 기존 술어 그대로.
    // T-20261022-036: the subjectScope branch follows the ONE live resolver
    // (project-track.ts), not the promotion-time md_project.track snapshot —
    // a post-promotion reclassification must move S8 with S11/S12, not split
    // the engine across two resolvers. Conflict/unresolved ⇒ not brownfield
    // here; S11's classification_conflict blocker surfaces the ambiguity.
    if (resolveTrack(project.id, db).track === "brownfield") {
      if (!project.source_opportunity_id) {
        blockers.push(pf(locale, "blockers.s8_source_opp_needed"));
        missing.push(blocker("s8.business_case_per_target"));
        return { complete: false, blockers, missing };
      }
      const targets = db
        .query(
          `SELECT id, company_name FROM brownfield_target
           WHERE opportunity_id = ? AND status = 'shortlisted'
           ORDER BY rank IS NULL, rank, created_at`,
        )
        .all(project.source_opportunity_id) as Array<{ id: string; company_name: string }>;
      if (targets.length === 0) {
        blockers.push(pf(locale, "blockers.s8_targets_none"));
        missing.push(blocker("s8.business_case_per_target"));
        return { complete: false, blockers, missing };
      }
      for (const target of targets) {
        // Gate-primary only (ADR-0117/0143): judge the market_forward model's
        // base-scenario p50 — a historical-variant model is comparison
        // evidence and must never satisfy the completion probe.
        const model = db
          .query(
            `SELECT m.id, m.inputs_json FROM business_case_model m
             WHERE m.project_id = ? AND m.archived_at IS NULL AND m.target_id = ? AND COALESCE(m.variant, 'market_forward') = 'market_forward'
               AND EXISTS (SELECT 1 FROM valuation_simulation v WHERE v.model_id = m.id AND v.scenario = 'base' AND v.percentile = 'p50')
             ORDER BY m.created_at DESC, m.id DESC LIMIT 1`,
          )
          .get(project.id, target.id) as { id: string; inputs_json: string | null } | undefined;
        if (!model) {
          blockers.push(pf(locale, "blockers.s8_target_case_needed", { name: target.company_name }));
          missing.push(blocker("s8.business_case_per_target"));
          continue;
        }
        const p50 = db
          .query(
            `SELECT bep_year FROM valuation_simulation
             WHERE model_id = ? AND scenario = 'base' AND percentile = 'p50' ORDER BY created_at DESC LIMIT 1`,
          )
          .get(model.id) as { bep_year: number | null } | undefined;
        if (!p50 || p50.bep_year == null || model.inputs_json == null) {
          blockers.push(pf(locale, "blockers.s8_target_bep_needed", { name: target.company_name }));
          missing.push(blocker("s8.bep_input_snapshot"));
        }
      }
      // ADR-0143: the recorded selection must still point at a SHORTLISTED
      // target — a later exclusion invalidates it (re-selection required).
      const selection = db
        .query(
          `SELECT r.meta_json FROM process_run r
           WHERE r.entity_type = 'project' AND r.entity_id = ? AND r.stage = 's8_target_select' AND r.status = 'done'
           ORDER BY r.started_at DESC, r.id DESC LIMIT 1`,
        )
        .get(project.id) as { meta_json: string | null } | undefined;
      if (!selection?.meta_json) {
        blockers.push(pf(locale, "blockers.s8_selection_needed"));
        missing.push(blocker("s8.target_selection_record"));
      } else {
        let selectedTargetId: string | null = null;
        try {
          selectedTargetId = (JSON.parse(selection.meta_json) as { target_id?: string }).target_id ?? null;
        } catch {
          /* malformed meta — treated as unselected */
        }
        if (selectedTargetId) {
          const sel = db
            .query("SELECT status FROM brownfield_target WHERE id = ? AND opportunity_id = ?")
            .get(selectedTargetId, project.source_opportunity_id ?? "") as { status: string } | undefined;
          if (sel?.status !== "shortlisted") {
            blockers.push(pf(locale, "blockers.s8_selected_excluded"));
            missing.push(blocker("s8.target_selection_record"));
          }
        }
      }
      return { complete: missing.length === 0, blockers, missing };
    }
    // D5 (2026-10-28): S8 completion keys on the ADOPTED case; before any adoption, on the BASE
    // scenario model - never on "the latest created model", which is the downside scenario whose
    // BEP can legitimately be null (not reached within the horizon) and would hold S8 open forever.
    // Non-regression: a project the old rule (latest-created model) already completed stays complete.
    type S8Model = { id: string; kind: string; inputs_json: string | null };
    const gateModels = `FROM business_case_model m WHERE m.project_id = ? AND m.archived_at IS NULL AND COALESCE(m.variant, 'market_forward') = 'market_forward'`;
    const latest = db
      .query(`SELECT m.id, m.kind, m.inputs_json ${gateModels} ORDER BY m.created_at DESC LIMIT 1`)
      .get(project.id) as S8Model | undefined;
    const adoptedId = adoptedModelId(project.id, db);
    const adoptedModel = adoptedId
      ? (db.query(`SELECT m.id, m.kind, m.inputs_json ${gateModels} AND m.id = ?`).get(project.id, adoptedId) as
          | S8Model
          | undefined)
      : undefined;
    const baseModel = db
      .query(
        `SELECT m.id, m.kind, m.inputs_json ${gateModels}
           AND EXISTS (SELECT 1 FROM valuation_simulation v WHERE v.model_id = m.id AND v.scenario = 'base')
         ORDER BY m.created_at DESC LIMIT 1`,
      )
      .get(project.id) as S8Model | undefined;
    const model = adoptedModel ?? baseModel ?? latest;
    const bepOk = (m: S8Model | undefined) => {
      if (!m || m.inputs_json == null) return false;
      const row = db
        .query(
          "SELECT bep_year FROM valuation_simulation WHERE project_id = ? AND model_id = ? AND percentile = 'p50' ORDER BY created_at DESC LIMIT 1",
        )
        .get(project.id, m.id) as { bep_year: number | null } | undefined;
      return !!row && row.bep_year != null;
    };
    if (!model) {
      blockers.push(pf(locale, "blockers.s8_model_needed"));
      missing.push(blocker("s8.business_case"));
    } else {
      const simsOf = (id: string) =>
        (
          db
            .query("SELECT COUNT(*) c FROM valuation_simulation WHERE project_id = ? AND model_id = ?")
            .get(project.id, id) as { c: number }
        ).c;
      // Same non-regression OR as the BEP check: the old rule (latest-created model) never un-completes.
      if (simsOf(model.id) === 0 && !(latest && simsOf(latest.id) > 0)) {
        blockers.push(pf(locale, "blockers.s8_npv_needed"));
        missing.push(blocker("s8.npv_quantiles"));
      }
      // 2026-09-18 spec update: BEP year + input snapshot are completion
      // artifacts too - both land on the judged model's p50 row / inputs_json.
      if (!bepOk(model) && !bepOk(latest)) {
        const scenarioLabel = pf(locale, adoptedModel ? "scenario_adopted" : "scenario_base");
        blockers.push(pf(locale, "blockers.s8_bep_needed", { scenario: scenarioLabel }));
        missing.push(blocker("s8.bep_input_snapshot"));
      }
    }
    return { complete: missing.length === 0, blockers, missing };
  },
  S9: ({ project, locale }) => {
    const blockers: string[] = [];
    const missing: string[] = [];
    // 적용 체크리스트 범위·필수 미충족 0건 검사
    // (ADR-0099 §5 — completion summary is the single source of the counts).
    // ADR-0157: the selected/legacy scope only (target_id IS NULL) — rows on an
    // opened comparison target can never move this predicate.
    const state = ddCompletionSummary(project.id, { targetId: null });
    if (state.total === 0 && state.unassessed === 0) {
      blockers.push(pf(locale, "blockers.s9_dd_needed"));
      missing.push(blocker("s9.dd_checklist_judgement"));
    } else {
      if (state.unassessed > 0) {
        blockers.push(pf(locale, "blockers.s9_unassessed", { count: state.unassessed }));
        missing.push(blocker("s9.dd_checklist_judgement"));
      }
      if (state.pending > 0) {
        blockers.push(pf(locale, "blockers.s9_pending", { count: state.pending }));
        missing.push(blocker("s9.dd_checklist_judgement"));
      }
      if (state.mandatoryUnmet > 0) {
        blockers.push(pf(locale, "blockers.s9_mandatory", { count: state.mandatoryUnmet }));
        missing.push(blocker("s9.dd_mandatory_resolved"));
      }
    }
    return { complete: missing.length === 0, blockers, missing };
  },
  S10: ({ project, locale }) => {
    const blockers: string[] = [];
    const missing: string[] = [];
    const db = getDb();
    // 투자구조 설계 (flow.spec v2.2.0): 4축 검토 완료 + sources & uses 균형.
    const latest = db
      .query(
        `SELECT id, four_axis_review_completed FROM deal_structure_hypothesis
         WHERE project_id = ? ORDER BY hypothesized_at DESC, id DESC LIMIT 1`,
      )
      .get(project.id) as { id: string; four_axis_review_completed: number } | undefined;
    if (!latest) {
      blockers.push(pf(locale, "blockers.s10_hypothesis_needed"));
      missing.push(blocker("s10.deal_structure_hypothesis"));
    } else if (latest.four_axis_review_completed !== 1) {
      blockers.push(pf(locale, "blockers.s10_four_axis_needed"));
      missing.push(blocker("s10.deal_structure_hypothesis"));
    }
    const fin = db
      .query(
        `SELECT
           COALESCE(SUM(CASE WHEN kind = 'source' THEN amount_krw_m END), 0) AS sources,
           COALESCE(SUM(CASE WHEN kind = 'use' THEN amount_krw_m END), 0) AS uses
         FROM financing_sources_uses WHERE project_id = ?`,
      )
      .get(project.id) as { sources: number; uses: number };
    if (fin.sources <= 0 || fin.uses <= 0 || Math.abs(fin.sources - fin.uses) > 0.001) {
      blockers.push(pf(locale, "blockers.s10_balance_needed", { sources: fin.sources, uses: fin.uses }));
      missing.push(blocker("s10.sources_uses_balance"));
    }
    // ADR-0187 P3 (finding M1, flow.spec 2.16.0 S10 completionCriteria 2-4): uses
    // reconcile to the S8 adopted investment, downside DSCR headroom, funding
    // evidence per source. Grandfathered projects keep the legacy predicate.
    if (!s10M1Grandfathered(db, project)) {
      const m1 = s10M1Checks(db, project.id, locale);
      blockers.push(...m1.blockers, ...m1.advisories);
      missing.push(...m1.missing);
    }
    return { complete: missing.length === 0, blockers, missing };
  },
  S11: ({ project, gateStatus, locale }) => {
    const blockers: string[] = [];
    const missing: string[] = [];
    const db = getDb();
    // IC 승인은 진행 기록으로만 판단한다 (사람 최종 승인, ADR-0053).
    // ADR-0186 D6: a recorded IC GO still awaiting its second-reviewer countersign is named as such (not "missing").
    const awaiting = (gate: "entity_ic" | "group_ic") => effectiveGateVerdict(db, project.id, gate)?.awaiting === true;
    if (gateStatus.entity_ic !== "go") {
      blockers.push(pf(locale, awaiting("entity_ic") ? "blockers.s11_entity_awaiting" : "blockers.s11_entity_needed"));
      missing.push(blocker("s11.entity_ic_approval"));
    }
    if (gateStatus.group_ic !== "go") {
      blockers.push(pf(locale, awaiting("group_ic") ? "blockers.s11_group_awaiting" : "blockers.s11_group_needed"));
      missing.push(blocker("s11.group_ic_approval"));
    }
    // 스펙 requiredArtifacts 정합 (flow.spec S11): 채택된 Business Case(투자심의 자료의
    // 정량 축 — latestAdoption과 동일 키: process_run s8_case_adopt/done)와
    // 추진계획(차터) 기준선 확정 — 0074 charter_json/charter_confirmed_at.
    const adoption = db
      .query(
        `SELECT id FROM process_run
         WHERE entity_type = 'project' AND entity_id = ? AND stage = 's8_case_adopt' AND status = 'done'
         ORDER BY started_at DESC, id DESC LIMIT 1`,
      )
      .get(project.id) as { id: string } | undefined;
    // ADR-0206: an adoption whose target left the Short List is no longer a usable IC input - same missing key, stated reason.
    if (adoption && resolveS8Staleness(project.id).adoption !== null) {
      blockers.push(
        "The adopted Business Case belongs to a target no longer on the Short List - re-select the target and re-adopt a case in S8 (ADR-0206)",
      );
      missing.push(blocker("s11.adopted_business_case"));
    }
    if (!adoption) {
      blockers.push(pf(locale, "blockers.s11_adoption_needed"));
      missing.push(blocker("s11.adopted_business_case"));
    }
    const charter = db
      .query("SELECT charter_json, charter_confirmed_at FROM md_project WHERE id = ?")
      .get(project.id) as { charter_json: string | null; charter_confirmed_at: string | null } | undefined;
    if (!charter?.charter_json || !charter.charter_confirmed_at) {
      blockers.push(pf(locale, "blockers.s11_charter_needed"));
      missing.push(blocker("s11.charter_baseline"));
    }
    // Wave F-6 (grandfathered projects exempt):
    //  - 사람 최종 승인(reviewer 기록): the latest GO of each IC gate must be
    //    recorded by a person — decided_by present and not an agent persona id.
    //  - brownfield M&A/JV/전략적 투자: a human-recorded PMI kickoff (spec
    //    activity pmi-kickoff) — the integration-plan baseline.
    if (!projectGrandfathered(project)) {
      const reviewers = db
        .query(
          `SELECT gate, decided_by FROM (
             SELECT gate, decided_by, ROW_NUMBER() OVER (PARTITION BY gate ORDER BY decided_at DESC, id DESC) rn
             FROM gate_decision WHERE entity_type = 'project' AND entity_id = ? AND gate IN ('entity_ic','group_ic')
           ) WHERE rn = 1`,
        )
        .all(project.id) as Array<{ gate: string; decided_by: string }>;
      const unreviewed = reviewers.filter((r) => !r.decided_by?.trim() || AGENT_KEYS.has(r.decided_by));
      if (unreviewed.length > 0) {
        blockers.push(pf(locale, "blockers.s11_reviewer_needed", { gates: unreviewed.map((r) => r.gate).join(", ") }));
        missing.push(blocker("s11.human_reviewer_record"));
      }
      if (resolveTrack(project.id, db).track === "brownfield") {
        const sub = project.source_opportunity_id
          ? (latestRouteDecision(project.source_opportunity_id)?.sub_track ?? null)
          : null;
        if (pmiKickoffApplies("brownfield", sub) && !latestPmiKickoff(db, project.id)) {
          blockers.push(pf(locale, "blockers.s11_pmi_needed"));
          missing.push(blocker("s11.pmi_kickoff"));
        }
      }
    }
    // 설립 실행 기록은 project_id 키로 직접 조회한다 (0070 백필, ADR-0100 §5);
    // 백필 이전 행만 source_opportunity_id 백링크로 대체 조회한다.
    if (project.origin === "internal" || project.origin === "joint") {
      const est = establishmentS11Check(project.id, locale);
      blockers.push(...est.blockers);
      missing.push(...est.missing);
    }
    // ADR-0186 D4: open establishment / closing condition precedents keep S11 incomplete (family `validators` = enforce).
    {
      const cp = s11ConditionBlockers(project.id, db);
      blockers.push(...cp.blockers);
      missing.push(...cp.missing);
    }
    // ADR-0161 (Q2 retroactive): greenfield execution baseline confirmation —
    // blocking while S11 is not yet completed; recommended (never reopening the
    // stage) when S11 was already completed before the rule. Brownfield and
    // unclassified projects are untouched here.
    // Review R1-R4: a track-classification CONFLICT blocks with its own text; no
    // signal at all never blocks (warning on the execution-baseline surface only,
    // so brownfield output stays byte-identical); reconfirm_required blocks only
    // while S11 is not otherwise complete.
    {
      const gx = executionBaselineS11Check(project.id, { otherCriteriaMet: missing.length === 0 }, undefined, locale);
      if (gx.blocks && gx.blocker) {
        blockers.push(gx.blocker);
        missing.push(
          gx.requirement === "classification_conflict"
            ? blocker("s11.classification_conflict")
            : blocker("s11.execution_baseline"),
        );
      }
    }
    return { complete: missing.length === 0, blockers, missing };
  },
  S12: ({ project, locale }) => {
    const blockers: string[] = [];
    const missing: string[] = [];
    const db = getDb();
    // ADR-0150 기준 1 (기존 ADR-0101 §4 술어 유지): "리뷰 주기별로 스코어카드
    // 검토가 존재한다"를 기계적으로 검사한다 — 프로젝트의 MAX(review_cycle)가
    // 존재하고 그 주기가 신선해야 한다 (현재 분기 또는 직전 분기;
    // lib/portfolio.ts의 isFreshReviewCycle 참고 — 분기 단위 cadence라 직전
    // 분기 스코어카드도 현 분기 투자심의의 정당한 근거다). 어긋나면 낡은 주기를
    // 이름으로 지적한다.
    //
    // The DEMAND is keyed on the shared track resolver (project-track.ts) —
    // the same resolver the only sanctioned write path (POST
    // post-management/scorecard, greenfield-only) gates on. The venture
    // scorecard is the S12 record of record for GREENFIELD only; brownfield
    // monitors through integration/partnership (ADR-0161 — recommended,
    // never blocking) and has no sanctioned venture_scorecard write path, so
    // demanding the artifact from every track made brownfield S12
    // completable only by direct DB writes (2026-10-22 review C1).
    const latest = db
      .query("SELECT MAX(review_cycle) AS c FROM venture_scorecard WHERE project_id = ?")
      .get(project.id) as { c: string | null };
    if (resolveTrack(project.id, db).track === "greenfield") {
      if (!latest.c) {
        blockers.push(pf(locale, "blockers.s12_scorecard_needed"));
        missing.push(blocker("s12.venture_scorecard"));
      } else if (!isFreshReviewCycle(latest.c)) {
        blockers.push(pf(locale, "blockers.s12_scorecard_stale", { cycle: latest.c }));
        missing.push(blocker("s12.scorecard_refresh"));
      }
    }
    // ADR-0150 기준 2: 최신 리뷰 주기에 사람 전환 결정이 근거(rationale)와 함께
    // 기록되어 있어야 한다 (venture_transition_decision 원장, 0071). decided_by는
    // 스키마에서 인간 역할 'venture-portfolio-ic'로 CHECK 고정되지만(설계 경계 2),
    // 술어는 이를 다시 단언한다 (fail-closed, ADR-0053 사람 최종 승인).
    // 트랙 무관하게 적용한다 — 전환 결정 기록 경로(POST transition-decision)는
    // 트랙 제한이 없고, 기록된 주기에는 그 결정이 따라야 한다 (어느 트랙이든).
    if (latest.c) {
      const decision = db
        .query(
          `SELECT decision, decided_by, decided_at, rationale, learning_capture,
                  tranche_condition, core_handoff, divest_plan
           FROM venture_transition_decision
           WHERE project_id = ? AND review_cycle = ?
           ORDER BY decided_at DESC, id DESC LIMIT 1`,
        )
        .get(project.id, latest.c) as
        | {
            decision: string;
            decided_by: string;
            decided_at: string;
            rationale: string;
            learning_capture: string | null;
            tranche_condition: string | null;
            core_handoff: string | null;
            divest_plan: string | null;
          }
        | undefined;
      if (!decision) {
        blockers.push(pf(locale, "blockers.s12_transition_needed", { cycle: latest.c }));
        missing.push(blocker("s12.transition_decision"));
      } else {
        if (!decision.decided_by || decision.rationale.trim() === "") {
          blockers.push(pf(locale, "blockers.s12_transition_invalid"));
          missing.push(blocker("s12.transition_decision"));
        }
        // ADR-0150 기준 3~6 — 전환별 결정 부속 기록. 술어는 5개 전환을 모두
        // 요구하지 않는다: 기록된 결정(최신 1건)이 무엇이든 그 결정에 맞는
        // 부속 기록만 요구한다.
        // ADR-0151 (마이그레이션 0121, 2026-10-02): 기준 3~5의 전용 컬럼
        // (tranche_condition·core_handoff·divest_plan)이 0071에 추가되었다.
        // 백필은 없다(Accepted 결정 2) — decided_at이 마이그레이션 날짜 이후인
        // 결정만 전용 컬럼을 요구하고, 그 이전 rationale-only 원장 행은
        // 그랜드파더링되어 rationale-only로 유효하다. 중단 경로(기준 6)는
        // 변함없다.
        const grandfathered = decision.decided_at < ADR_0151_MIGRATION_DATE;
        if (!grandfathered) {
          if (
            (decision.decision === "next_tranche_released" || decision.decision === "held_evidence_incomplete") &&
            (decision.tranche_condition ?? "").trim() === ""
          ) {
            blockers.push(pf(locale, "blockers.s12_tranche_condition", { decision: decision.decision }));
            missing.push(blocker("s12.tranche_condition"));
          }
          if (decision.decision === "graduate_to_core" && (decision.core_handoff ?? "").trim() === "") {
            blockers.push(pf(locale, "blockers.s12_core_handoff"));
            missing.push(blocker("s12.core_handoff"));
          }
          if (decision.decision === "reduce_or_divest" && (decision.divest_plan ?? "").trim() === "") {
            blockers.push(pf(locale, "blockers.s12_divest_plan"));
            missing.push(blocker("s12.divest_plan"));
          }
        }
        if (decision.decision === "kill_with_learning_captured" && (decision.learning_capture ?? "").trim() === "") {
          blockers.push(pf(locale, "blockers.s12_learning"));
          missing.push(blocker("s12.learning_capture"));
        }
      }
    }
    return { complete: missing.length === 0, blockers, missing };
  },
};

// ADR-0186 D8 (family `wacc` = enforce): S8 is not complete until the WACC application subject is set (bf-13 for
// brownfield: the target) and the WACC and the hurdle IRR are user-confirmed (neb-policy 2.2, bf-02). Wraps the stage
// predicate above so its own artifact checks stay untouched; off and shadow leave S8 exactly as before.
const s8ArtifactCompletion = PROJECT_STAGE_COMPLETION.S8 as (args: ProjectStageArgs) => StageEvaluation;
const WACC_MISSING_TEXT: Record<WaccMissingItem, string> = {
  wacc_subject: "the WACC application subject (wacc_subject; the target for brownfield, bf-13)",
  wacc: "the WACC (kind=user)",
  hurdle_irr: "the hurdle IRR (kind=user)",
};
// (WACC blocker text is English developer text on purpose; localize the wrapper sentence below.)
PROJECT_STAGE_COMPLETION.S8 = (args) => {
  const base = s8ArtifactCompletion(args);
  if (gateIntegrityMode("wacc") !== "enforce") return base;
  const c = resolveWaccConfirmation(getDb(), args.project.id);
  if (c.confirmed) return base;
  const blockers = [
    ...base.blockers,
    `The discount rate is not human-confirmed: ${c.missing.map((m) => WACC_MISSING_TEXT[m]).join(", ")} must be confirmed in the WACC session (neb-policy 2.2, bf-02)`,
  ];
  const missing = [...base.missing, blocker("s8.wacc_hurdle_confirmed")];
  return { complete: false, blockers, missing };
};

/**
 * Unmapped project stages default to NOT-complete (fail-closed) — mirrors the
 * opportunity branch. A future S8–S12 stage added to STAGES without a predicate
 * must surface as incomplete, never silently auto-complete (2026-09-12: the
 * previous default-complete fall-through would have shipped an unguarded gate).
 */
function evaluateProjectStage(
  stage: StageDefinition,
  project: ProjectRowLite,
  gateStatus: Partial<Record<GateId, GateVerdict>>,
  locale?: string | null,
): StageEvaluation {
  const predicate = PROJECT_STAGE_COMPLETION[stage.id];
  return predicate ? predicate({ project, gateStatus, locale }) : { complete: false, blockers: [], missing: [] };
}

export interface OpportunityRow {
  id: string;
  name: string;
  market_scope: string | null;
  market_size_krw_m: number | null;
  growth_rate: number | null;
  value_chain_node: string | null;
  attractiveness_score: number | null;
  synergy_score: number | null;
  rationale: string | null;
  synergy_score_confirmed_at: string | null;
  synergy_rationale: string | null;
  status: string;
  target_universe_json: string | null;
  capability_gap_json: string | null;
  project_id: string | null;
  industry_id: string | null;
  created_at: string | null;
  sizing_version_id: string | null;
  target_scope_json: string | null;
}

/**
 * S11 establishment completion check (ADR-0167), for origin internal/joint
 * projects only: the step set follows the project's establishment mode. A Green
 * Field project that has not chosen a mode is blocked with its own reason
 * ("establishment mode not chosen") instead of silently assuming new_entity.
 */
export function establishmentS11Check(
  projectId: string,
  locale?: string | null,
): { blockers: string[]; missing: string[] } {
  const progress = establishmentProgress(projectId);
  if (progress.mode === null) {
    return {
      blockers: [pf(locale, "blockers.establishment_mode_needed")],
      missing: [blocker("s11.establishment_mode")],
    };
  }
  if (progress.done >= 5) return { blockers: [], missing: [] };
  return progress.mode === "business_unit"
    ? {
        blockers: [pf(locale, "blockers.business_unit_progress", { done: progress.done })],
        missing: [blocker("s11.business_unit_execution")],
      }
    : {
        blockers: [pf(locale, "blockers.entity_establishment_progress", { done: progress.done })],
        missing: [blocker("s11.entity_establishment_execution")],
      };
}

export function evaluateProcess(entity: ProcessEntity, locale?: string | null): ProcessEvaluation {
  const db = getDb();
  const stages: ProcessEvaluation["stages"] = [];
  const completedStages: StageId[] = [];
  const blockedStages: StageId[] = [];
  let blockers: string[] = [];
  let currentStage: StageId | null = null;
  let requiredArtifacts: string[] = [];
  let terminated = false;
  let gateStatus: Partial<Record<GateId, GateVerdict>> = {};
  let track: "greenfield" | "brownfield" | null = null;
  let subTrack: string | null = null;
  let projectId: string | null = null;
  let carrierScopeFinished = false;
  let awaitingCountersign: GateId[] = [];

  if (entity.type === "opportunity") {
    const opp = db.query("SELECT * FROM opportunity WHERE id = ?").get(entity.id) as OpportunityRow | undefined;
    if (!opp) throw new Error(`opportunity ${entity.id} not found`);
    projectId = opp.project_id;
    const gates = latestGateDecisions("opportunity", entity.id);
    gateStatus = Object.fromEntries([...gates.entries()].map(([g, v]) => [g, v.decision]));
    terminated = [...gates.values()].some((g) => g.decision === "kill");

    // 트랙은 S4 route_decision에서 도출한다 (S4 이전에는 unknown → S5~S7 locked).
    const routeDecision = latestRouteDecision(entity.id);
    track = routeDecision?.track ?? null;
    subTrack = routeDecision?.sub_track ?? null;

    let priorComplete = true;
    for (const stage of STAGES) {
      if (terminated) {
        stages.push({ ...stage, status: "terminated", blockers: [], missing: [] });
        continue;
      }
      // 트랙 비적용 단계는 skipped — 완료·차단 어느 쪽도 아니며 다음 단계 진행을 막지 않는다.
      if (track !== null && !stage.applicableTracks.includes("all") && !stage.applicableTracks.includes(track)) {
        stages.push({ ...stage, status: "skipped", blockers: [], missing: [] });
        continue;
      }
      if (!priorComplete) {
        // Sequential entry: a stage cannot be current/complete before its
        // predecessors complete (entry criteria, process-flow.md §3).
        blockedStages.push(stage.id);
        stages.push({ ...stage, status: "locked", blockers: [], missing: [] });
        continue;
      }
      const res = evaluateOpportunityStage(stage, opp, locale);
      if (res.complete) {
        completedStages.push(stage.id);
        stages.push({
          ...stage,
          status: "complete",
          blockers: res.blockers,
          missing: stageMissingKeys(stage.id, res.missing),
          exempt: res.exempt === true,
        });
      } else {
        priorComplete = false;
        if (currentStage === null) {
          currentStage = stage.id;
          requiredArtifacts = res.missing;
          blockers = res.blockers;
          // HOLD blocks re-evaluation of the stage's gate, not the work itself.
          stages.push({
            ...stage,
            status: "current",
            blockers: res.blockers,
            missing: stageMissingKeys(stage.id, res.missing),
            exempt: res.exempt === true,
          });
        } else {
          blockedStages.push(stage.id);
          stages.push({ ...stage, status: "locked", blockers: [], missing: [] });
        }
      }
    }
    // HOLD 진행은 재평가를 막을 뿐 작업 자체를 막지 않는다 — current 단계의
    // 모든 진행(flow.spec S4는 screening+pre_fs 둘 다 보유)에 대해 HOLD 기록이
    // 있으면 블로커로 노출한다. S4에서 pre_fs HOLD가 조용히 무시되던 결함 수정.
    if (!terminated && currentStage !== null) {
      const current = STAGES.find((s) => s.id === currentStage);
      for (const g of current?.gateIds ?? []) {
        const verdict = gates.get(g);
        if (verdict?.decision === "hold") {
          blockers.push(holdBlockerText(g, verdict.missing, locale));
          {
            // A HOLD with a blank/empty `missing` list must not blank out the stage's own required artifacts.
            const heldMissing = cleanList(verdict.missing);
            if (heldMissing.length > 0) requiredArtifacts = heldMissing;
          }
        }
      }
    }

    // 캐리어 스코프(S1~S7)가 끝났지만 아직 승격 전임을 명시한다. currentStage는
    // 이 상태에서 프로젝트 전용 단계 S8로 읽힌다 — 소비자는 S8 해석 대신 이
    // 마커를 봐야 한다 (pipeline 승격 규칙·PromotionPanel 준비 표시가 이를 쓴다).
    carrierScopeFinished =
      !terminated &&
      track !== null &&
      projectId === null &&
      stages.filter((s) => s.sequence <= 7).every((s) => s.status === "complete" || s.status === "skipped");
  } else if (entity.type === "project") {
    // S8~S12 캐리어 (ADR-0095). S1~S7은 opportunity 캐리어에서 완료된 선행
    // 단계다 — 승격 전제조건(promoteOpportunity)이 트랙별 선행 산출(S5 또는 S7
    // Short List)을 이미 검증했으므로 프로젝트 평가에서는 모두 complete로 표시한다.
    const project = db
      .query("SELECT id, project_no, origin, track, source_opportunity_id, created_at FROM md_project WHERE id = ?")
      .get(entity.id) as ProjectRowLite | undefined;
    if (!project) throw new Error(`project ${entity.id} not found`);
    const gates = latestGateDecisions("project", entity.id);
    gateStatus = Object.fromEntries([...gates.entries()].map(([g, v]) => [g, v.decision]));
    awaitingCountersign = [...gates.entries()].filter(([, v]) => v.awaitingCountersign).map(([g]) => g);
    terminated = [...gates.values()].some((g) => g.decision === "kill");
    // T-20261022-036 (ADR-0076 addendum): the live resolver owns post-promotion
    // track semantics — case_type → route → md_project.track fallback, conflict
    // ⇒ null (fail-closed; S11's classification_conflict blocker surfaces it).
    // md_project.track stays a promotion-time display snapshot only.
    track = resolveTrack(project.id, db).track;
    subTrack = project.source_opportunity_id
      ? (latestRouteDecision(project.source_opportunity_id)?.sub_track ?? null)
      : null;

    let priorComplete = true;
    for (const stage of STAGES) {
      if (terminated) {
        stages.push({ ...stage, status: "terminated", blockers: [], missing: [] });
        continue;
      }
      if (track !== null && !stage.applicableTracks.includes("all") && !stage.applicableTracks.includes(track)) {
        stages.push({ ...stage, status: "skipped", blockers: [], missing: [] });
        continue;
      }
      // 선행 opportunity 캐리어 단계(S1~S7): 승격된 프로젝트에서는 완료로 단정한다.
      // (the predicate is not re-run here — §API A carries empty arrays)
      if (stage.sequence <= 7) {
        if (!priorComplete) {
          blockedStages.push(stage.id);
          stages.push({ ...stage, status: "locked", blockers: [], missing: [] });
          continue;
        }
        completedStages.push(stage.id);
        stages.push({ ...stage, status: "complete", blockers: [], missing: [] });
        continue;
      }
      if (!priorComplete) {
        blockedStages.push(stage.id);
        stages.push({ ...stage, status: "locked", blockers: [], missing: [] });
        continue;
      }
      const res = evaluateProjectStage(stage, project, gateStatus, locale);
      if (res.complete) {
        completedStages.push(stage.id);
        stages.push({
          ...stage,
          status: "complete",
          blockers: res.blockers,
          missing: stageMissingKeys(stage.id, res.missing),
        });
      } else {
        priorComplete = false;
        if (currentStage === null) {
          currentStage = stage.id;
          requiredArtifacts = res.missing;
          blockers = res.blockers;
          stages.push({
            ...stage,
            status: "current",
            blockers: res.blockers,
            missing: stageMissingKeys(stage.id, res.missing),
          });
        } else {
          blockedStages.push(stage.id);
          stages.push({ ...stage, status: "locked", blockers: [], missing: [] });
        }
      }
    }
    // HOLD 진행은 재평가를 막을 뿐 작업 자체를 막지 않는다 — current 단계의
    // 진행에 HOLD 기록이 있으면 블로커로 노출한다 (기회 평가와 동일 규칙).
    if (!terminated && currentStage !== null) {
      const current = STAGES.find((s) => s.id === currentStage);
      for (const g of current?.gateIds ?? []) {
        const verdict = gates.get(g);
        if (verdict?.decision === "hold") {
          blockers.push(holdBlockerText(g, verdict.missing, locale));
          {
            // A HOLD with a blank/empty `missing` list must not blank out the stage's own required artifacts.
            const heldMissing = cleanList(verdict.missing);
            if (heldMissing.length > 0) requiredArtifacts = heldMissing;
          }
        }
      }
    }
  }

  // 다음 단계는 currentStage 바로 다음이 아니라, 트랙 비적용(skipped) 단계를
  // 건너뛴 첫 실제 단계다 (brownfield S4 → nextStage S6, S5는 skip).
  const currentSequence = currentStage ? (STAGES.find((s) => s.id === currentStage)?.sequence ?? 0) : 0;
  const nextStage =
    currentStage && !terminated
      ? (stages.find((s) => s.sequence > currentSequence && s.status !== "skipped")?.id ?? null)
      : null;

  // Deduplicate blockers — the same blocker can be pushed by multiple stage
  // evaluations; show it once.
  const uniqueBlockers = [...new Set(blockers)];

  return {
    entity,
    currentStage,
    completedStages,
    blockedStages,
    nextStage,
    blockers: uniqueBlockers,
    requiredArtifacts:
      locale && !(isLocale(locale) && locale === defaultLocale)
        ? requiredArtifacts.map((label) => pfBlockerLabel(label, locale, currentStage ?? undefined))
        : requiredArtifacts,
    gateStatus,
    track,
    subTrack,
    terminated,
    stages: stages.map((st) => ({
      ...localizedStage(st, locale),
      exempt: st.exempt === true,
    })),
    projectId,
    carrierScopeFinished,
    ...(entity.type === "project"
      ? { reopenedAfterGate: reopenedAfterGate(entity.id).reopened_after_gate, awaitingCountersign }
      : {}),
  };
}

/**
 * Wave C-3 (pilot-009 D-4): the stages that must be complete before a GO can be
 * recorded on a gate. HOLD and KILL are never gated. Only NEW writes are
 * checked; rows already in the ledger are untouched (grandfathered).
 *  - screening        S1–S3
 *  - pre_fs           S4 + S5 (greenfield) | S6 (brownfield)
 *  - target_screening brownfield track + S7
 *  - fs / dd          S8 / S9
 *  - entity_ic / group_ic  S10 (S11 itself is completed BY the IC approvals)
 */
/**
 * ADR-0202 (owner decision 2026-11-17, N1): at the brownfield pre_fs and target_screening
 * gates, S6 target-evaluation verdicts still marked `ai_draft` (a person has not reviewed
 * them) count as INCOMPLETE review items and are reported as gate prerequisite gaps — the
 * GO is refused (409 gate_prerequisites_incomplete) instead of silently passing.
 *
 * The gap is a machine-readable token, NOT localized text: gateGoPrerequisiteGaps strings
 * are already user-facing, but the i18n rules forbid new Korean in .ts files, so the UI
 * (GateDecisionPanel) translates `ai_draft_review:<n>` via the locale JSON key
 * `components.gateDecision.gapAiDraftReview` and falls back to the raw token elsewhere.
 *
 * The gap does NOT auto-clear: only a person's save (recordEvalVerdict, human) or the
 * accept-rule flow makes the verdict `human`. `auto_rule` verdicts are deterministic
 * checks and never block.
 *
 * Returns null when the count is 0 (no gap).
 */
export const AI_DRAFT_REVIEW_GAP_PREFIX = "ai_draft_review:";

export function pushAiDraftReviewGap(opportunityId: string, gaps: string[], db = getDb()): void {
  const row = db
    .query(
      `SELECT COUNT(*) AS n
         FROM brownfield_target_eval_state s
         JOIN brownfield_target t ON t.id = s.brownfield_target_id
        WHERE t.opportunity_id = ?
          AND s.verdict_source = 'ai_draft'
          AND s.status <> 'pending'
          AND t.status <> 'excluded'`,
    )
    .get(opportunityId) as { n: number } | null;
  const n = row?.n ?? 0;
  if (n > 0) gaps.push(`${AI_DRAFT_REVIEW_GAP_PREFIX}${n}`);
}

export function gateGoPrerequisiteGaps(entity: ProcessEntity, gate: GateId, locale?: string | null): string[] {
  const ev = evaluateProcess(entity, locale);
  const stageName = (id: StageId) => `${id} ${pfStageName(id, locale)}`.trim();
  const gaps: string[] = [];
  const need = (ids: StageId[]) => {
    for (const id of ids)
      if (!ev.completedStages.includes(id)) gaps.push(pf(locale, "gaps.stage_incomplete", { stage: stageName(id) }));
  };
  if (ev.terminated) return [pf(locale, "gaps.killed")];
  switch (gate) {
    case "screening":
      need(["S1", "S2", "S3"]);
      break;
    case "pre_fs":
      need(["S4"]);
      if (ev.track === "greenfield") need(["S5"]);
      else if (ev.track === "brownfield") {
        // ADR-0205: S6 itself now requires the pre_fs GO, so the prerequisite is the S6 DATA blockers only.
        if (entity.type === "opportunity") {
          const opp = getDb().query("SELECT * FROM opportunity WHERE id = ?").get(entity.id) as
            | OpportunityRow
            | undefined;
          if (opp) {
            for (const label of s6DataBlockers(opp, locale).missing)
              gaps.push(pf(locale, "gaps.s6_data_incomplete", { label: pfBlockerLabel(label, locale, "S6") }));
          }
        } else need(["S6"]);
        // ADR-0202: live AI-draft verdicts a person has not reviewed are INCOMPLETE review items.
        // auto_rule verdicts are deterministic checks and never block (ADR-0200 §4.1).
        pushAiDraftReviewGap(entity.id, gaps);
      }
      break;
    case "target_screening":
      if (ev.track !== "brownfield") gaps.push(pf(locale, "gaps.brownfield_track_needed"));
      need(["S7"]);
      // ADR-0202: re-checked here — S7 consumes the S6 verdicts.
      if (ev.track === "brownfield") pushAiDraftReviewGap(entity.id, gaps);
      break;
    case "fs":
      need(["S8"]);
      break;
    case "dd":
      need(["S8", "S9"]);
      break;
    case "entity_ic":
    case "group_ic":
      need(["S8", "S9", "S10"]);
      break;
  }
  return gaps;
}
