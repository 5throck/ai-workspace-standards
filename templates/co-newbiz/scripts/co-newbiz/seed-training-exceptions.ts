// @version 1.0.0
// Training showcase exception module (design 2026-12-19-training-demo-scenarios
// §5.7): secondary deals carrying the ten negative/exception states so the main
// showcase chain stays clean. Every inserted row is captured by the engine's
// ownership triggers and retained/excluded by the ledger on removal.
import type { Database } from "bun:sqlite";
import { appendAudit } from "../../db/lib/access-control.ts";
import { decideWaiver } from "../../db/lib/compliance.ts";
import { countersignState } from "../../db/lib/gate-effective.ts";
import { ulid } from "../../db/lib/ulid.ts";
import { insertKillOverride } from "../../db/repositories/kill-override.repository.ts";
import { upsertEvidenceReview } from "../../app/web-next/lib/s1-evidence-review-store.ts";
import { clearSnapshotCache, previewGateSnapshot } from "../../app/web-next/lib/gate-snapshot.ts";
import exceptionNames from "../../app/web-next/lib/training/exceptions.json";
import * as contract from "./seed-demo-gate-contract.ts";

type ExceptionLocale = "ko" | "en" | "ja";
const EXCEPTION_NAMES = exceptionNames as Record<string, Record<ExceptionLocale, string>>;
function exceptionName(key: string, locale: ExceptionLocale): string {
  return EXCEPTION_NAMES[key]?.[locale] ?? EXCEPTION_NAMES[key]?.ko ?? key;
}

export interface TrainingExceptionIds {
  holdOpportunityId: string;
  killOpportunityId: string;
  nogoProjectId: string;
  conditionalProjectId: string;
  killCriteriaProjectId: string;
  ragCapIndustryId: string;
  ragCapAnalysisId: string;
  ragCapVersionId: string;
  ragCapProjectId: string;
  staleOpportunityId: string;
  pendingCountersignProjectId: string;
  waiverProjectId: string;
  waiverId: string;
  evidenceStandardAnalysisId: string;
  evidenceLightweightAnalysisId: string;
  dataConfidenceUnknownIndustryId: string;
  dataConfidenceUnknownAnalysisId: string;
  dataConfidenceUnknownVersionId: string;
  dataConfidenceUnknownOpportunityId: string;
}

export function trainingExceptionIds(track: "brownfield" | "greenfield", prefix: string): TrainingExceptionIds {
  void track;
  return {
    holdOpportunityId: `${prefix}-hold-opportunity`,
    killOpportunityId: `${prefix}-kill-opportunity`,
    nogoProjectId: `${prefix}-nogo-project`,
    conditionalProjectId: `${prefix}-conditional-project`,
    killCriteriaProjectId: `${prefix}-kill-criteria-project`,
    ragCapIndustryId: `${prefix}-ragcap-industry`,
    ragCapAnalysisId: `${prefix}-ragcap-analysis`,
    ragCapVersionId: `${prefix}-ragcap-analysis-v1`,
    ragCapProjectId: `${prefix}-ragcap-project`,
    staleOpportunityId: `${prefix}-stale-opportunity`,
    pendingCountersignProjectId: `${prefix}-pending-countersign-project`,
    waiverProjectId: `${prefix}-waiver-project`,
    waiverId: `${prefix}-rejected-waiver`,
    evidenceStandardAnalysisId: `${prefix}-evidence-standard-analysis`,
    evidenceLightweightAnalysisId: `${prefix}-evidence-lightweight-analysis`,
    dataConfidenceUnknownIndustryId: `${prefix}-dcu-industry`,
    dataConfidenceUnknownAnalysisId: `${prefix}-dcu-analysis`,
    dataConfidenceUnknownVersionId: `${prefix}-dcu-analysis-v1`,
    dataConfidenceUnknownOpportunityId: `${prefix}-dcu-opportunity`,
  };
}

function insertOpportunity(db: Database, id: string, name: string, actor: string, now: string): void {
  db.run(
    `INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at)
     VALUES (?, ?, 'industry', 'identified', ?, ?)`,
    [id, name, actor, now],
  );
}

function insertProject(
  db: Database,
  opts: {
    id: string;
    projectNo: string;
    track: "brownfield" | "greenfield";
    name: string;
    now: string;
  },
): void {
  db.run(
    `INSERT INTO md_project (id, project_no, created_at, origin, track, project_name, status)
     VALUES (?, ?, ?, ?, ?, ?, 'open')`,
    [opts.id, opts.projectNo, opts.now, opts.track === "brownfield" ? "external" : "internal", opts.track, opts.name],
  );
}

function insertIndustry(
  db: Database,
  opts: { id: string; ksicCode: string; nameKo: string; nameEn: string; now: string },
): void {
  db.run(
    `INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at, pinned)
     VALUES (?, ?, ?, ?, ?, 1)`,
    [opts.id, opts.ksicCode, opts.nameKo, opts.nameEn, opts.now],
  );
}

function insertGateDecision(
  db: Database,
  opts: {
    id: string;
    entityType: "opportunity" | "project";
    entityId: string;
    gate: string;
    decision: "go" | "hold" | "kill";
    rationale: string;
    actor: string;
    now: string;
  },
): void {
  db.run(
    `INSERT INTO gate_decision (id, entity_type, entity_id, gate, decision, rationale, decided_by, decided_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [opts.id, opts.entityType, opts.entityId, opts.gate, opts.decision, opts.rationale, opts.actor, opts.now],
  );
}

function minimalMatrix(label: string): Record<string, unknown> {
  return {
    industryLabel: label,
    provenance: "llm-estimate",
    chainGrade: { grade: "C", statisticalHops: 2, note: "training exception: two statistical hops" },
    chainDirection: { position: "midstream", note: "training exception module", relatedIndustries: [] },
    qualitative: { opportunityFactors: [], riskFactors: [] },
    limitations: ["Training exception module data — not a real market analysis."],
    competitive: { structure: "Training exception module", players: [] },
    crossValidation: [],
  };
}

/** Seed the ten exception-path features for one showcase run prefix. */
export function seedTrainingExceptions(
  db: Database,
  opts: { track: "brownfield" | "greenfield"; prefix: string; locale?: string; actor?: string; now?: string },
): TrainingExceptionIds {
  const { track, prefix } = opts;
  const ids = trainingExceptionIds(track, prefix);
  const now = opts.now ?? new Date().toISOString();
  const L: ExceptionLocale = opts.locale === "en" || opts.locale === "ja" ? opts.locale : "ko";
  const clock = contract.makeClock();
  contract.ensureDemoReviewers(db, clock());
  const MAKER = contract.DEMO_MAKER;
  const ENTITY = contract.DEMO_ENTITY_REVIEWER;
  const GROUP = contract.DEMO_GROUP_REVIEWER;

  contract.withEnforcedContract(() => {
    // 1. HOLD gate decision at pre_fs with missing artifacts populated.
    insertOpportunity(db, ids.holdOpportunityId, exceptionName("holdOpportunity", L), MAKER, clock());
    contract.recordStep(
      db,
      {
        entityType: "opportunity",
        entityId: ids.holdOpportunityId,
        gate: "pre_fs",
        decision: "hold",
        rationale: "Training exception: pre_fs decision is held until the missing supporting evidence is supplied.",
        missing: ["Supplementary market evidence", "Updated capability-gap note"],
      },
      clock,
    );

    // 2. KILL / NO-GO: killed opportunity with learning capture + closure record,
    // and a second project whose IC chain decision is rejected with no GO.
    insertOpportunity(db, ids.killOpportunityId, exceptionName("killOpportunity", L), MAKER, clock());
    const killDecisionId = contract.recordStep(
      db,
      {
        entityType: "opportunity",
        entityId: ids.killOpportunityId,
        gate: "screening",
        decision: "kill",
        rationale: "Training exception: market size is below the minimum threshold and no entry rationale holds.",
        learning:
          "Training exception: summing only sub-segments overstated the market. Next time use only figures with two independent sources.",
      },
      clock,
    );
    const killRow = db.query("SELECT learning_capture FROM gate_decision WHERE id = ?").get(killDecisionId) as {
      learning_capture: string | null;
    };
    db.run(
      `INSERT INTO closure_record
         (id, entity_type, entity_id, closure_type, basis_table, basis_id, closure_reason, learning_capture, closed_by, closed_at)
       VALUES (?, 'opportunity', ?, 'killed_at_gate', 'gate_decision', ?, ?, ?, ?, ?)`,
      [
        `${prefix}-kill-closure`,
        ids.killOpportunityId,
        killDecisionId,
        "Training exception: opportunity killed at screening with learning capture.",
        killRow.learning_capture,
        MAKER,
        clock(),
      ],
    );
    insertProject(db, {
      id: ids.nogoProjectId,
      projectNo: `${prefix.toUpperCase()}-NOGO`,
      track,
      name: exceptionName("nogoProject", L),
      now: clock(),
    });
    db.run(
      `INSERT INTO approval_chain
         (id, project_id, level, gate, sequence, approver_role, status, decision, decided_at, decision_reason, created_at, updated_at, recorded_by, decided_by)
       VALUES (?, ?, 'entity', 'entity_ic', 1, 'entity_ic', 'rejected', 'rejected', ?, ?, ?, ?, ?, ?)`,
      [
        `${prefix}-nogo-chain`,
        ids.nogoProjectId,
        clock(),
        "Training exception: Entity IC rejected the proposal; no GO is recorded.",
        clock(),
        clock(),
        MAKER,
        ENTITY,
      ],
    );

    // 3. Conditional approval + one open condition precedent.
    insertProject(db, {
      id: ids.conditionalProjectId,
      projectNo: `${prefix.toUpperCase()}-COND`,
      track,
      name: exceptionName("conditionalProject", L),
      now: clock(),
    });
    const condDecisionId = `${prefix}-conditional-entity-ic`;
    insertGateDecision(db, {
      id: condDecisionId,
      entityType: "project",
      entityId: ids.conditionalProjectId,
      gate: "entity_ic",
      decision: "go",
      rationale: "Training exception: Entity IC GO awaiting a conditional countersign.",
      actor: MAKER,
      now: clock(),
    });
    db.run(
      `INSERT INTO approval_chain
         (id, project_id, level, gate, sequence, approver_role, status, decision, decided_at, conditions, decision_reason, created_at, updated_at, gate_decision_id, recorded_by, decided_by)
       VALUES (?, ?, 'entity', 'entity_ic', 1, 'entity_ic', 'conditional', 'conditional', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `${prefix}-conditional-chain`,
        ids.conditionalProjectId,
        clock(),
        "Training exception: provide the updated customer consent before group review.",
        "Training exception: conditional approval with one open condition precedent.",
        clock(),
        clock(),
        condDecisionId,
        MAKER,
        ENTITY,
      ],
    );
    db.run(
      `INSERT INTO condition_precedent
         (id, project_id, source_decision_id, gate, text, clear_by, origin, status, created_by, created_at)
       VALUES (?, ?, ?, 'entity_ic', ?, 'group_ic', 'recorder', 'open', ?, ?)`,
      [
        `${prefix}-conditional-condition`,
        ids.conditionalProjectId,
        condDecisionId,
        "Training exception: provide the updated customer consent before group review.",
        MAKER,
        clock(),
      ],
    );

    // 4. Kill-criteria trigger + active Group IC override.
    insertProject(db, {
      id: ids.killCriteriaProjectId,
      projectNo: `${prefix.toUpperCase()}-KILLCRIT`,
      track,
      name: exceptionName("killCriteriaProject", L),
      now: clock(),
    });
    const killOverrideKey =
      track === "brownfield"
        ? {
            procedureKey: "brownfield-dd",
            criterionId: "any_of_six_ma_validators_missing_at_dd_exit",
            gate: "dd" as const,
          }
        : {
            procedureKey: "greenfield-dd",
            criterionId: "wastewater_capacity_insufficient_and_no_mitigation",
            gate: "dd" as const,
          };
    if (track === "greenfield") {
      db.run(
        `INSERT INTO site_candidate
           (id, project_id, name, region_code, wastewater_capacity_sufficient, power_capacity_sufficient, industrial_water_sufficient, logistics_access_sufficient, infrastructure_mitigation_documented)
         VALUES (?, ?, ?, 'KR', 0, 1, 1, 1, 0)`,
        [`${prefix}-killcrit-site`, ids.killCriteriaProjectId, exceptionName("killCriteriaSite", L)],
      );
    }
    contract.ensureDemoMembers(db, ids.killCriteriaProjectId, clock());
    insertKillOverride(db, {
      entityType: "project",
      entityId: ids.killCriteriaProjectId,
      procedureKey: killOverrideKey.procedureKey,
      criterionId: killOverrideKey.criterionId,
      reason:
        "Training exception: Group IC reviewer overrides the binding halt criterion to demonstrate the override record and ACK path.",
      issuedBy: GROUP,
      now: clock(),
    });
    clearSnapshotCache();
    const killSnap = previewGateSnapshot(
      {
        entityType: "project",
        entityId: ids.killCriteriaProjectId,
        gate: killOverrideKey.gate,
        actor: MAKER,
        db,
      },
      { fresh: true },
    );
    const killOverrideAck = killSnap.snapshot.required_acks.some((a) => a.kind === "kill_override");
    const killTriggeredWithOverride = killSnap.snapshot.kill.triggered.some((t) => t.override_id !== null);
    if (!killOverrideAck || !killTriggeredWithOverride) {
      throw new Error(
        `training exceptions: kill override ACK not present at ${killOverrideKey.procedureKey}:${killOverrideKey.criterionId}`,
      );
    }

    // 5. RAG capped by data confidence (two statistical proxy hops, grade C).
    const up1 = `${prefix}-ragcap-up1-industry`;
    const up2 = `${prefix}-ragcap-up2-industry`;
    insertIndustry(db, {
      id: ids.ragCapIndustryId,
      ksicCode: `${prefix.toUpperCase()}-RAGCAP`,
      nameKo: exceptionName("ragCapIndustry", "ko"),
      nameEn: exceptionName("ragCapIndustry", "en"),
      now: clock(),
    });
    insertIndustry(db, {
      id: up1,
      ksicCode: `${prefix.toUpperCase()}-RAGCAP-UP1`,
      nameKo: exceptionName("ragCapUp1", "ko"),
      nameEn: exceptionName("ragCapUp1", "en"),
      now: clock(),
    });
    insertIndustry(db, {
      id: up2,
      ksicCode: `${prefix.toUpperCase()}-RAGCAP-UP2`,
      nameKo: exceptionName("ragCapUp2", "ko"),
      nameEn: exceptionName("ragCapUp2", "en"),
      now: clock(),
    });
    const link1 = `${prefix}-ragcap-link-1`;
    const link2 = `${prefix}-ragcap-link-2`;
    db.run(
      `INSERT INTO proxy_link
         (id, from_industry_id, to_industry_id, hop_type, beta, r2, lag_months, evidence_ref, calibrated_at, source, status)
       VALUES (?, ?, ?, 'statistical', 0.55, 0.62, 6, 'training:exception:proxy-link-1', ?, 'approved', 'active')`,
      [link1, up1, ids.ragCapIndustryId, clock()],
    );
    db.run(
      `INSERT INTO proxy_link
         (id, from_industry_id, to_industry_id, hop_type, beta, r2, lag_months, evidence_ref, calibrated_at, source, status)
       VALUES (?, ?, ?, 'statistical', 0.48, 0.58, 6, 'training:exception:proxy-link-2', ?, 'approved', 'active')`,
      [link2, up2, up1, clock()],
    );
    db.run(
      `INSERT INTO proxy_chain
         (id, target_industry_id, hop_ids, reliability_grade, grade_rationale, compounded_ci_low, compounded_ci_high, calibrated_at)
       VALUES (?, ?, ?, 'C', ?, 0.3, 0.9, ?)`,
      [
        `${prefix}-ragcap-chain`,
        ids.ragCapIndustryId,
        JSON.stringify([link1, link2]),
        "Training exception: two statistical hops cap the chain reliability at C.",
        clock(),
      ],
    );
    db.run(
      `INSERT INTO market_sizing_analysis
         (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at)
       VALUES (?, ?, 'completed', 6, 'training-exception', ?, ?, ?)`,
      [ids.ragCapAnalysisId, ids.ragCapIndustryId, MAKER, clock(), clock()],
    );
    db.run(
      `INSERT INTO market_sizing_version
         (id, analysis_id, version_no, payload, changelog, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis)
       VALUES (?, ?, 1, ?, 'Training exception: RAG cap baseline', ?, ?, 'C', 2, 'training exception: two statistical hops cap data confidence at C')`,
      [
        ids.ragCapVersionId,
        ids.ragCapAnalysisId,
        JSON.stringify({ matrix: minimalMatrix("Training exception RAG-cap industry") }),
        MAKER,
        clock(),
      ],
    );
    insertProject(db, {
      id: ids.ragCapProjectId,
      projectNo: `${prefix.toUpperCase()}-RAGCAP`,
      track,
      name: exceptionName("ragCapProject", L),
      now: clock(),
    });
    const ragRunId = `${prefix}-ragcap-run`;
    db.run(
      `INSERT INTO run (id, project_id, label, input_hash, created_by, created_at)
       VALUES (?, ?, 'training exception rag', ?, ?, ?)`,
      [ragRunId, ids.ragCapProjectId, `${prefix}-ragcap`, MAKER, clock()],
    );
    for (const [dimension, grade] of [
      ["financial", "green"],
      ["market", "green"],
      ["data_confidence", "amber"],
      ["overall", "amber"],
    ] as const) {
      db.run(
        `INSERT INTO rag_assessment (id, run_id, project_id, dimension, grade, triggered_rules, rationale, assessed_at)
         VALUES (?, ?, ?, ?, ?, '[]', ?, ?)`,
        [
          `${prefix}-ragcap-rag-${dimension}`,
          ragRunId,
          ids.ragCapProjectId,
          dimension,
          grade,
          "Training exception: data confidence grade C caps the overall grade at amber.",
          clock(),
        ],
      );
    }

    // 6. Stale gate decision: a superseded decision row with a stale marker.
    insertOpportunity(db, ids.staleOpportunityId, exceptionName("staleOpportunity", L), MAKER, clock());
    const staleDecisionId = `${prefix}-stale-screening-go`;
    insertGateDecision(db, {
      id: staleDecisionId,
      entityType: "opportunity",
      entityId: ids.staleOpportunityId,
      gate: "screening",
      decision: "go",
      rationale: "Training exception: earlier screening GO superseded by a changed target scope.",
      actor: MAKER,
      now: clock(),
    });
    db.run(
      `INSERT INTO gate_decision_stale (decision_id, stale_at, stale_reason)
       VALUES (?, ?, ?)`,
      [staleDecisionId, clock(), "Training exception: the selected target scope changed after this decision."],
    );

    // 7. Pending countersign: entity_ic GO recorded with no countersign chain row.
    insertProject(db, {
      id: ids.pendingCountersignProjectId,
      projectNo: `${prefix.toUpperCase()}-PENDING`,
      track,
      name: exceptionName("pendingCountersignProject", L),
      now: clock(),
    });
    insertGateDecision(db, {
      id: `${prefix}-pending-entity-ic`,
      entityType: "project",
      entityId: ids.pendingCountersignProjectId,
      gate: "entity_ic",
      decision: "go",
      rationale: "Training exception: Entity IC GO recorded and awaiting a second reviewer countersign.",
      actor: MAKER,
      now: clock(),
    });

    // 8. Rejected waiver (requester and rejecting reviewer are different fixtures).
    insertProject(db, {
      id: ids.waiverProjectId,
      projectNo: `${prefix.toUpperCase()}-WAIVER`,
      track,
      name: exceptionName("waiverProject", L),
      now: clock(),
    });
    let doc = db.query("SELECT id FROM governance_doc WHERE key = 'neb-policy' LIMIT 1").get() as { id: string } | null;
    if (!doc) {
      db.run(
        `INSERT OR IGNORE INTO governance_doc
           (id, layer, key, title, scope, version, enforceability, owner_agent, doc_path, effective_from)
         VALUES ('demo-govdoc-neb-policy','policy','neb-policy','Group New Business Review Policy (demo reference)','shared','1.0.0','mandatory','process-governance-manager','policies/group/neb-policy.md',?)`,
        [clock()],
      );
      doc = { id: "demo-govdoc-neb-policy" };
    }
    const waiverExpires = new Date(Date.parse(now) + 60 * 86_400_000).toISOString();
    db.run(
      `INSERT INTO waiver
         (id, project_id, governance_doc_id, clause_ref, reason, requested_by, approver_role, expires_at, status, created_at)
       VALUES (?, ?, ?, 'training-exception-waiver-item', ?, ?, 'entity-ic-reviewer', ?, 'pending', ?)`,
      [
        ids.waiverId,
        ids.waiverProjectId,
        doc.id,
        "Training exception: waiver requested without the required supporting evidence.",
        MAKER,
        waiverExpires,
        clock(),
      ],
    );
    appendAudit(db, {
      actor: MAKER,
      action: "waiver.request",
      target: `${ids.waiverProjectId}:${doc.id}:training-exception-waiver-item`,
      now: clock(),
    });
    decideWaiver(db, { id: ids.waiverId, decision: "reject", decidedBy: ENTITY, now: clock() });
    appendAudit(db, {
      actor: ENTITY,
      action: "waiver.reject",
      target: `${ids.waiverProjectId}:${ids.waiverId}`,
      now: clock(),
    });

    // 9. S1 evidence acquisition review states (pending standard + rejected lightweight).
    const stdIndustry = `${prefix}-evidence-standard-industry`;
    const lwIndustry = `${prefix}-evidence-lightweight-industry`;
    insertIndustry(db, {
      id: stdIndustry,
      ksicCode: `${prefix.toUpperCase()}-EVID-STD`,
      nameKo: exceptionName("evidenceStandardIndustry", "ko"),
      nameEn: exceptionName("evidenceStandardIndustry", "en"),
      now: clock(),
    });
    insertIndustry(db, {
      id: lwIndustry,
      ksicCode: `${prefix.toUpperCase()}-EVID-LW`,
      nameKo: exceptionName("evidenceLightweightIndustry", "ko"),
      nameEn: exceptionName("evidenceLightweightIndustry", "en"),
      now: clock(),
    });
    db.run(
      `INSERT INTO market_sizing_analysis
         (id, industry_id, status, current_step, methodology_version, created_by, created_at, evidence_mode, evidence_mode_reason, evidence_review_state)
       VALUES (?, ?, 'evidence_review_required', 8, 'training-exception', ?, ?, 'standard', ?, 'pending')`,
      [
        ids.evidenceStandardAnalysisId,
        stdIndustry,
        MAKER,
        clock(),
        "Training exception: standard evidence review is pending.",
      ],
    );
    upsertEvidenceReview(db, {
      analysisId: ids.evidenceStandardAnalysisId,
      state: "pending",
      mode: "standard",
      baseVersionNo: 0,
      payload: {
        base_version_no: 0,
        mode: "standard",
        run_id: null,
        evidence_digest: null,
        draft_id: null,
        model_digest: null,
        coverage_summary: null,
        comparability: null,
        supporting_candidates: [],
        supporting_source_ids: [],
        reasons: ["training exception: standard evidence review pending"],
        limits: [],
        budget_state: null,
        missing_actions: [],
      },
      actor: MAKER,
      now: clock(),
    });
    db.run(
      `INSERT INTO market_sizing_analysis
         (id, industry_id, status, current_step, methodology_version, created_by, created_at, evidence_mode, evidence_mode_reason, evidence_review_state)
       VALUES (?, ?, 'evidence_review_required', 8, 'training-exception', ?, ?, 'lightweight', ?, 'rejected')`,
      [
        ids.evidenceLightweightAnalysisId,
        lwIndustry,
        MAKER,
        clock(),
        "Training exception: lightweight evidence review was rejected.",
      ],
    );
    upsertEvidenceReview(db, {
      analysisId: ids.evidenceLightweightAnalysisId,
      state: "rejected",
      mode: "lightweight",
      baseVersionNo: 0,
      payload: {
        base_version_no: 0,
        mode: "lightweight",
        run_id: null,
        evidence_digest: null,
        draft_id: null,
        model_digest: null,
        coverage_summary: null,
        comparability: null,
        supporting_candidates: [],
        supporting_source_ids: [],
        reasons: ["training exception: lightweight evidence review rejected"],
        limits: [],
        budget_state: null,
        missing_actions: [],
        rejected_reason: "Training exception: evidence does not support the claimed market size.",
      },
      actor: MAKER,
      now: clock(),
    });

    // 10. Data confidence U (no proxy chain, non-frozen provenance).
    insertIndustry(db, {
      id: ids.dataConfidenceUnknownIndustryId,
      ksicCode: `${prefix.toUpperCase()}-DCU`,
      nameKo: exceptionName("dataConfidenceUnknownIndustry", "ko"),
      nameEn: exceptionName("dataConfidenceUnknownIndustry", "en"),
      now: clock(),
    });
    db.run(
      `INSERT INTO market_sizing_analysis
         (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at)
       VALUES (?, ?, 'completed', 6, 'training-exception', ?, ?, ?)`,
      [ids.dataConfidenceUnknownAnalysisId, ids.dataConfidenceUnknownIndustryId, MAKER, clock(), clock()],
    );
    db.run(
      `INSERT INTO market_sizing_version
         (id, analysis_id, version_no, payload, changelog, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis)
       VALUES (?, ?, 1, ?, 'Training exception: unknown data confidence baseline', ?, ?, 'U', NULL, 'training exception: no proxy chain and non-frozen provenance')`,
      [
        ids.dataConfidenceUnknownVersionId,
        ids.dataConfidenceUnknownAnalysisId,
        JSON.stringify({ matrix: minimalMatrix("Training exception data-confidence U industry") }),
        MAKER,
        clock(),
      ],
    );
    db.run(
      `INSERT INTO opportunity
         (id, name, market_scope, status, created_by, created_at, industry_id, sizing_version_id)
       VALUES (?, ?, 'industry', 'assessed', ?, ?, ?, ?)`,
      [
        ids.dataConfidenceUnknownOpportunityId,
        exceptionName("dataConfidenceUnknownOpportunity", L),
        MAKER,
        clock(),
        ids.dataConfidenceUnknownIndustryId,
        ids.dataConfidenceUnknownVersionId,
      ],
    );
  });

  return ids;
}

/** Verify every exception-path expected fact (design §5.7). */
export function verifyTrainingExceptions(
  db: Database,
  opts: { track: "brownfield" | "greenfield"; prefix: string },
): { issues: string[]; facts: Record<string, unknown> } {
  const { track, prefix } = opts;
  const ids = trainingExceptionIds(track, prefix);
  const issues: string[] = [];
  const facts: Record<string, unknown> = {};

  // 1. HOLD
  const hold = db
    .query(
      "SELECT decision, missing_artifacts_json FROM gate_decision WHERE entity_type = 'opportunity' AND entity_id = ? AND gate = 'pre_fs' ORDER BY decided_at DESC LIMIT 1",
    )
    .get(ids.holdOpportunityId) as { decision: string; missing_artifacts_json: string | null } | null;
  if (hold?.decision !== "hold" || !hold.missing_artifacts_json) {
    issues.push("exception hold: missing pre_fs hold decision or missing artifacts");
  }
  facts["exceptions.hold.decision"] = hold?.decision ?? null;

  // 2. KILL / NO-GO
  const kill = db
    .query(
      "SELECT id, decision, learning_capture FROM gate_decision WHERE entity_type = 'opportunity' AND entity_id = ? ORDER BY decided_at DESC LIMIT 1",
    )
    .get(ids.killOpportunityId) as { id: string; decision: string; learning_capture: string | null } | null;
  const closure = db
    .query("SELECT 1 FROM closure_record WHERE entity_type = 'opportunity' AND entity_id = ? LIMIT 1")
    .get(ids.killOpportunityId);
  if (kill?.decision !== "kill" || !kill.learning_capture || !closure) {
    issues.push("exception kill: missing KILL decision, learning capture or closure record");
  }
  facts["exceptions.kill.learning_capture"] = kill?.learning_capture ?? null;
  const nogo = db
    .query("SELECT decision FROM approval_chain WHERE project_id = ? AND decision IS NOT NULL LIMIT 1")
    .get(ids.nogoProjectId) as { decision: string } | null;
  const nogoGo = db
    .query("SELECT 1 FROM gate_decision WHERE entity_type = 'project' AND entity_id = ? AND decision = 'go' LIMIT 1")
    .get(ids.nogoProjectId);
  if (nogo?.decision !== "rejected" || nogoGo) {
    issues.push("exception nogo: approval chain decision is not rejected or a GO exists");
  }
  facts["exceptions.nogo.approval"] = nogo?.decision ?? null;

  // 3. Conditional approval + condition precedent
  const cond = db
    .query("SELECT decision FROM approval_chain WHERE project_id = ? AND decision IS NOT NULL LIMIT 1")
    .get(ids.conditionalProjectId) as { decision: string } | null;
  const openConditions = Number(
    (
      db
        .query("SELECT COUNT(*) AS n FROM condition_precedent WHERE project_id = ? AND status = 'open'")
        .get(ids.conditionalProjectId) as { n: number }
    ).n,
  );
  if (cond?.decision !== "conditional" || openConditions !== 1) {
    issues.push(`exception conditional: decision=${cond?.decision ?? "none"} open_conditions=${openConditions}`);
  }
  facts["exceptions.conditional.open_conditions"] = openConditions;

  // 4. Kill-criteria override
  const overrideCount = Number(
    (
      db
        .query(
          "SELECT COUNT(*) AS n FROM kill_criteria_override WHERE entity_type = 'project' AND entity_id = ? AND revoked_at IS NULL",
        )
        .get(ids.killCriteriaProjectId) as { n: number }
    ).n,
  );
  if (overrideCount !== 1) issues.push(`exception kill_override: active override count ${overrideCount}`);
  facts["exceptions.kill_override.active"] = overrideCount;

  // 5. RAG capped by data confidence
  const ragVersion = db
    .query("SELECT data_confidence_grade, chain_hops FROM market_sizing_version WHERE id = ?")
    .get(ids.ragCapVersionId) as { data_confidence_grade: string | null; chain_hops: number | null } | null;
  const ragChain = db
    .query("SELECT reliability_grade, hop_ids FROM proxy_chain WHERE target_industry_id = ? LIMIT 1")
    .get(ids.ragCapIndustryId) as { reliability_grade: string; hop_ids: string } | null;
  const ragDims = db
    .query("SELECT dimension, grade FROM rag_assessment WHERE project_id = ?")
    .all(ids.ragCapProjectId) as Array<{ dimension: string; grade: string }>;
  const ragConfidence = ragDims.find((d) => d.dimension === "data_confidence")?.grade ?? null;
  const ragOverall = ragDims.find((d) => d.dimension === "overall")?.grade ?? null;
  if (
    ragVersion?.data_confidence_grade !== "C" ||
    ragVersion.chain_hops !== 2 ||
    ragChain?.reliability_grade !== "C" ||
    JSON.parse(ragChain.hop_ids).length !== 2 ||
    ragConfidence !== "amber" ||
    ragOverall !== "amber"
  ) {
    issues.push("exception rag_cap: grade C / two-hop chain / capped RAG assessment missing");
  }
  facts["exceptions.rag_cap.grade"] = ragVersion?.data_confidence_grade ?? null;

  // 6. Stale gate
  const stale = db
    .query(
      `SELECT COUNT(*) AS n FROM gate_decision_stale s
         JOIN gate_decision g ON g.id = s.decision_id
        WHERE g.entity_type = 'opportunity' AND g.entity_id = ? AND TRIM(s.stale_reason) != ''`,
    )
    .get(ids.staleOpportunityId) as { n: number };
  if (Number(stale.n) !== 1) issues.push(`exception stale: stale rows ${stale.n}`);
  facts["exceptions.stale.rows"] = Number(stale.n);

  // 7. Pending countersign
  const pending = db
    .query(
      "SELECT id, gate, decision, decided_by FROM gate_decision WHERE entity_type = 'project' AND entity_id = ? AND gate = 'entity_ic' ORDER BY decided_at DESC LIMIT 1",
    )
    .get(ids.pendingCountersignProjectId) as { id: string; gate: string; decision: string; decided_by: string } | null;
  const pendingState = pending
    ? countersignState(db, ids.pendingCountersignProjectId, {
        id: pending.id,
        gate: pending.gate,
        decision: pending.decision,
        decided_by: pending.decided_by,
      })
    : null;
  if (pendingState !== "pending_countersign") {
    issues.push(`exception pending_countersign: state ${pendingState ?? "none"}`);
  }
  facts["exceptions.pending_countersign.state"] = pendingState;

  // 8. Waiver rejection
  const waiver = db.query("SELECT status, requested_by FROM waiver WHERE id = ?").get(ids.waiverId) as {
    status: string;
    requested_by: string;
  } | null;
  const rejectAudit = db
    .query("SELECT actor_user_id FROM audit_log WHERE action LIKE '%waiver.reject' AND target LIKE ? LIMIT 1")
    .get(`%${ids.waiverId}`) as { actor_user_id: string } | null;
  if (waiver?.status !== "rejected" || !rejectAudit) {
    issues.push("exception waiver: rejected waiver or rejecting reviewer audit missing");
  }
  facts["exceptions.waiver.rejected"] = waiver?.status === "rejected" ? 1 : 0;

  // 9. S1 evidence acquisition review
  const evStd = db
    .query(
      `SELECT a.status, a.evidence_mode, a.evidence_review_state, r.state AS review_state
         FROM market_sizing_analysis a JOIN s1_evidence_review r ON r.analysis_id = a.id WHERE a.id = ?`,
    )
    .get(ids.evidenceStandardAnalysisId) as {
    status: string;
    evidence_mode: string;
    evidence_review_state: string;
    review_state: string;
  } | null;
  const evLw = db
    .query(
      `SELECT a.status, a.evidence_mode, a.evidence_review_state, r.state AS review_state
         FROM market_sizing_analysis a JOIN s1_evidence_review r ON r.analysis_id = a.id WHERE a.id = ?`,
    )
    .get(ids.evidenceLightweightAnalysisId) as {
    status: string;
    evidence_mode: string;
    evidence_review_state: string;
    review_state: string;
  } | null;
  const reviewStates = [evStd?.review_state, evLw?.review_state].sort();
  if (
    evStd?.status !== "evidence_review_required" ||
    evStd.evidence_mode !== "standard" ||
    evLw?.status !== "evidence_review_required" ||
    evLw.evidence_mode !== "lightweight" ||
    evLw.evidence_review_state !== "rejected" ||
    reviewStates.join(",") !== "pending,rejected"
  ) {
    issues.push("exception s1_evidence_review: pending/rejected review states missing");
  }
  facts["exceptions.s1_evidence_review.states"] = reviewStates.join(",");

  // 10. Data confidence U
  const dcu = db
    .query("SELECT data_confidence_grade FROM market_sizing_version WHERE id = ?")
    .get(ids.dataConfidenceUnknownVersionId) as { data_confidence_grade: string | null } | null;
  const dcuChain = db
    .query("SELECT 1 FROM proxy_chain WHERE target_industry_id = ? LIMIT 1")
    .get(ids.dataConfidenceUnknownIndustryId);
  if (dcu?.data_confidence_grade !== "U" || dcuChain) {
    issues.push("exception data_confidence: unknown grade U or proxy chain absence not met");
  }
  facts["exceptions.data_confidence.unknown"] = dcu?.data_confidence_grade === "U" ? 1 : 0;

  return { issues, facts };
}
