// @version 1.0.0
/**
 * S1–S12 localization manifest expansion (ADR-0236, design
 * 2026-12-19-multilingual-coverage §7.2, §8). Proves stage coverage, exact
 * entity scope, class-3 human-only exclusions, representative path extraction,
 * ProseRef skipping, existing 10 manifests unchanged, prompt-key mappings and
 * overlay/resolve integration for the new entity types.
 */
import { describe, expect, test } from "bun:test";
import {
  LOCALIZATION_MANIFEST,
  legacyProseFields,
  localizedFields,
  manifestFor,
  promptKeyForField,
} from "../../app/web-next/lib/localization/manifest.ts";
import { overlayLocalized, resolveLocalized } from "../../app/web-next/lib/localization/read.ts";
import { insertLocalizedSourceRows } from "../../app/web-next/lib/localization/source-writes.ts";
import { localizationMemoryDb, LOCALIZATION_TEST_NOW } from "./helpers/localization-db.ts";

const ORIGINAL_TEN = [
  "market_sizing_version",
  "committee_minutes",
  "opportunity_factors",
  "opportunity_sketch_version",
  "synergy_version",
  "company_profile_version",
  "opportunity_target_universe",
  "opportunity_deal_shape_evaluation",
  "project_checklist_item_custom",
  "brownfield_eval_draft_version",
] as const;

const STAGE_MANIFESTS: Record<string, readonly string[]> = {
  S1: ["market_sizing_version"],
  S2: ["opportunity", "opportunity_factors", "opportunity_sketch_version", "entry_market", "entry_market_step"],
  S3: ["synergy_version", "company_profile_version", "synergy_linkage_item", "opportunity_capability_gap"],
  S4: ["route_decision", "route_decision_score"],
  S5: ["greenfield_assessment", "entry_market", "entry_market_step"],
  S6: ["opportunity_target_universe", "brownfield_target"],
  S7: ["opportunity_deal_shape_evaluation", "brownfield_target", "brownfield_eval_draft_version"],
  S8: [
    "business_case_model",
    "business_case_line",
    "valuation_simulation",
    "target_costing_analysis",
    "wacc_component",
  ],
  S9: [
    "project_checklist_item_custom",
    "dd_finding",
    "risk_assessment_ledger",
    "project_checklist_item_state",
    "brownfield_eval_draft_version",
  ],
  S10: ["financing_sources_uses", "incentive", "site", "permit", "certification"],
  S11: ["committee_minutes", "ic_review_step_record"],
  S12: ["venture_transition_decision"],
};

/** Human-only class-3 tables from design §7.1.3 with no model-narrative write
 * path: no narrative manifest is declared; their fields use content_locale. */
const HUMAN_ONLY_CLASS3_TABLES = [
  "gate_decision",
  "waiver",
  "closure_record",
  "project_business_goal",
  "project_milestone",
  "portfolio_entry",
  "partner_dd_finding",
  "dd_interview",
  "deal_structure_hypothesis",
] as const;

const HUMAN_ONLY_FIELDS = [
  "divergence_reason",
  "closure_reason",
  "source_note",
  "tax_structure_note",
  "liability_isolation_note",
  "financing_leverage_note",
  "exit_structure_note",
  "topic",
  "response_summary",
  "disagreement",
  "follow_up",
  "item_label",
  "response",
] as const;

function fixturePayloads(): Record<string, unknown> {
  return {
    opportunity: { id: "opp-1", rationale: "시장 근거", synergy_rationale: "시너지 근거" },
    opportunity_capability_gap: {
      rows: [
        {
          capability: "정밀 가공",
          requiredNote: "필수 공정",
          requiredLevel: "높음",
          currentLevel: "중간",
          note: "보완 필요",
          attainability: { rationale: "외부 조달 가능", expectedLevel: "중상" },
        },
      ],
      technicalLens: {
        subjects: {
          project: { items: { T1: { rationale: "TRL 6 수준" } }, verification: { T1: { observed: "확인됨" } } },
        },
      },
    },
    entry_market: { id: "em-1", market_brief: "진입 시장 개요" },
    entry_market_step: { id: "ems-1", note: "지역 비중 근거" },
    synergy_linkage_item: {
      id: "sli-1",
      area: "공급망 시너지",
      rationale: "물류 공유",
      opportunity: "원가 절감",
      risk: "통합 비용",
    },
    route_decision: { id: "rd-1", rationale: "직접 진출", alternatives_considered: "JV 검토" },
    route_decision_score: { id: "rds-1", evidence_note: "통제 필요성 근거" },
    greenfield_assessment: {
      id: "gf-1",
      entry_strategy: "직접 구축",
      rationale: "역량 확보",
      alternatives_considered: "파트너십",
      capability_gaps: [{ note: "장비 투자 필요" }],
    },
    brownfield_target: { id: "bt-1", universe_note: "전략 적합", exclusion_reason: "규제 장벽" },
    business_case_model: { id: "bcm-1", name: "기준 시나리오 모델" },
    business_case_line: { id: "bcl-1", name: "매출", note: "시장 점유율 기준" },
    valuation_simulation: { id: "vs-1", note: "시뮬레이션 기준" },
    target_costing_analysis: { id: "tca-1", rationale: "허용원가 초과" },
    wacc_component: { id: "wa-1", rationale: "국고채 기준" },
    dd_finding: { id: "ddf-1", description: "고객 집중도 위험" },
    risk_assessment_ledger: { id: "ral-1", mitigation: "계약상 해지 조항 검토" },
    project_checklist_item_state: { id: "pcis-1", note: "증빙 확인 완료" },
    financing_sources_uses: { id: "fsu-1", name: "자기자금", note: "내부 승인 근거" },
    incentive: { id: "inc-1", clawback_rule: "3년 내 이전 시 환수" },
    site: { id: "site-1", note: "후보지", infra_notes: "전력 확보", labor_notes: "인력 풀" },
    venture_transition_decision: {
      id: "vtd-1",
      rationale: "다음 트랜치 집행",
      learning_capture: "학습 기록",
      tranche_condition: "마일스톤 달성",
      core_handoff: "인수인계",
      divest_plan: "매각 계획",
    },
  };
}

describe("S1–S12 manifest coverage", () => {
  test("every stage has at least one declared manifest and all referenced entity types exist", () => {
    for (const stage of ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10", "S11", "S12"]) {
      const entities = STAGE_MANIFESTS[stage];
      expect(entities, stage).toBeDefined();
      expect(entities.length, `${stage} has no manifest`).toBeGreaterThan(0);
      for (const entity of entities) expect(manifestFor(entity), `${stage}:${entity}`).toBeDefined();
    }
    // Every manifest entity type is placed in at least one stage map.
    const mapped = new Set(Object.values(STAGE_MANIFESTS).flat());
    for (const entity of Object.keys(LOCALIZATION_MANIFEST)) expect(mapped.has(entity), entity).toBe(true);
  });

  test("existing 10 entity manifests are unchanged in scope", () => {
    for (const key of ORIGINAL_TEN) expect(manifestFor(key), key).toBe(LOCALIZATION_MANIFEST[key]);
    expect(LOCALIZATION_MANIFEST.opportunity_factors.narrativeFields).toEqual(["/opportunity/*", "/risk/*"]);
    expect(LOCALIZATION_MANIFEST.opportunity_deal_shape_evaluation.narrativeFields).toEqual(["/rationale"]);
    expect(LOCALIZATION_MANIFEST.opportunity_target_universe.narrativeFields).toEqual([
      "/definition",
      "/criteria/*",
      "/scope",
      "/financial_criteria",
    ]);
    expect(LOCALIZATION_MANIFEST.project_checklist_item_custom.storage).toBe("inline");
    expect(LOCALIZATION_MANIFEST.committee_minutes.storage).toBe("inline");
    expect(LOCALIZATION_MANIFEST.market_sizing_version.legacyProseFields).toContain("/matrix/consistency/tolerance");
    expect(LOCALIZATION_MANIFEST.business_case_model).not.toBe(LOCALIZATION_MANIFEST.market_sizing_version);
  });

  test("new entity types carry owning table/id metadata and only narrative-capable storage", () => {
    const payloads = fixturePayloads();
    for (const [entity, payload] of Object.entries(payloads)) {
      const manifest = manifestFor(entity);
      expect(manifest, entity).toBeDefined();
      if (!manifest) continue;
      expect(manifest.table, `${entity}.table`).toBeTruthy();
      expect(manifest.idField, `${entity}.idField`).toBe("id");
      expect(manifest.storage, `${entity}.storage`).toBeTruthy();
      expect(localizedFields(entity, payload).length, entity).toBeGreaterThan(0);
    }
  });
});

describe("manifest extraction of representative paths", () => {
  test("narrative paths resolve for every new entity type", () => {
    const payloads = fixturePayloads();
    const paths = (entity: string) => localizedFields(entity, payloads[entity]).map((f) => f.path);

    expect(paths("opportunity")).toEqual(["/rationale", "/synergy_rationale"]);
    expect(paths("opportunity_capability_gap")).toContain("/rows/0/capability");
    expect(paths("opportunity_capability_gap")).toContain("/rows/0/requiredNote");
    expect(paths("opportunity_capability_gap")).toContain("/rows/0/attainability/rationale");
    expect(paths("opportunity_capability_gap")).toContain("/technicalLens/subjects/project/items/T1/rationale");
    expect(paths("opportunity_capability_gap")).toContain("/technicalLens/subjects/project/verification/T1/observed");
    expect(paths("entry_market")).toEqual(["/market_brief"]);
    expect(paths("entry_market_step")).toEqual(["/note"]);
    expect(paths("synergy_linkage_item")).toEqual(["/area", "/rationale", "/opportunity", "/risk"]);
    expect(paths("route_decision")).toEqual(["/rationale", "/alternatives_considered"]);
    expect(paths("route_decision_score")).toEqual(["/evidence_note"]);
    expect(paths("greenfield_assessment")).toEqual([
      "/entry_strategy",
      "/rationale",
      "/alternatives_considered",
      "/capability_gaps/0/note",
    ]);
    expect(paths("brownfield_target")).toEqual(["/universe_note", "/exclusion_reason"]);
    expect(paths("business_case_model")).toEqual(["/name"]);
    expect(paths("business_case_line")).toEqual(["/name", "/note"]);
    expect(paths("valuation_simulation")).toEqual(["/note"]);
    expect(paths("target_costing_analysis")).toEqual(["/rationale"]);
    expect(paths("wacc_component")).toEqual(["/rationale"]);
    expect(paths("dd_finding")).toEqual(["/description"]);
    expect(paths("risk_assessment_ledger")).toEqual(["/mitigation"]);
    expect(paths("project_checklist_item_state")).toEqual(["/note"]);
    expect(paths("financing_sources_uses")).toEqual(["/name", "/note"]);
    expect(paths("incentive")).toEqual(["/clawback_rule"]);
    expect(paths("site")).toEqual(["/note", "/infra_notes", "/labor_notes"]);
    expect(paths("venture_transition_decision")).toEqual([
      "/rationale",
      "/learning_capture",
      "/tranche_condition",
      "/core_handoff",
      "/divest_plan",
    ]);
  });

  test("ProseRef objects and non-string leaves are skipped, not treated as narrative", () => {
    const ref = { code: "payload.s5.entry_strategy.note", params: { mode: "build" } };
    expect(localizedFields("opportunity", { rationale: ref })).toEqual([]);
    expect(localizedFields("business_case_model", { name: { code: "x", params: {} } })).toEqual([]);
    expect(
      localizedFields("opportunity_capability_gap", {
        rows: [{ capability: "역량", note: { code: "payload.s3.gap", params: {} } }],
      }).map((f) => f.path),
    ).toEqual(["/rows/0/capability"]);
    expect(localizedFields("route_decision", { rationale: 123 })).toEqual([]);
    expect(localizedFields("route_decision", { alternatives_considered: "" })).toEqual([]);
  });

  test("legacyProseFields works for new entities and returns fieldKind legacy_prose", () => {
    const fields = legacyProseFields("greenfield_assessment", {
      entry_strategy: "직접 구축",
      capability_gaps: [{ note: "장비 투자" }],
    });
    expect(fields.map((f) => f.path)).toEqual(["/entry_strategy", "/capability_gaps/0/note"]);
    expect(fields.every((f) => f.fieldKind === "legacy_prose")).toBe(true);
    expect(legacyProseFields("venture_transition_decision", { rationale: "판단 근거" })[0]?.path).toBe("/rationale");
  });

  test("human-only class-3 entities and fields are not declared as narrative", () => {
    for (const table of HUMAN_ONLY_CLASS3_TABLES) {
      expect(manifestFor(table), `${table} must not have a narrative manifest`).toBeUndefined();
    }
    const allNarrative = Object.values(LOCALIZATION_MANIFEST).flatMap((m) => [...m.narrativeFields]);
    // `item_label` is the one pre-existing manifest field (project_checklist_item_custom)
    // whose model proposal was already declared by ADR-0230; exclude it from the leak check.
    const humanOnlyFields = HUMAN_ONLY_FIELDS.filter((field) => field !== "item_label");
    for (const field of humanOnlyFields) {
      expect(
        allNarrative.some((path) => new RegExp(`/${field}(?:$|/|\\*)`).test(path)),
        `class-3 field '${field}' leaked into narrativeFields`,
      ).toBe(false);
    }
    // report_snapshot uses compose-locale; gate_brief_record stores no brief text.
    expect(manifestFor("report_snapshot")).toBeUndefined();
    expect(manifestFor("gate_brief_record")).toBeUndefined();
  });
});

describe("promptKeyForField and read-helper integration", () => {
  test("maps only the newly documented unambiguous prompt keys and leaves the rest null", () => {
    expect(promptKeyForField("entry_market_step", "/note")).toBe("s2.entry_market_draft");
    expect(promptKeyForField("route_decision", "/rationale")).toBe("s4.route_recommendation");
    expect(promptKeyForField("greenfield_assessment", "/entry_strategy")).toBe("s5.entry_strategy_draft");
    expect(promptKeyForField("synergy_linkage_item", "/rationale")).toBe("s3.synergy_synergy");
    expect(promptKeyForField("opportunity", "/rationale")).toBeNull();
    expect(promptKeyForField("target_costing_analysis", "/rationale")).toBeNull();
    expect(promptKeyForField("site", "/note")).toBeNull();
    expect(promptKeyForField("venture_transition_decision", "/rationale")).toBeNull();
    // Existing mappings remain intact.
    expect(promptKeyForField("opportunity_factors", "/opportunity/0")).toBe("s2.opportunity_factors");
    expect(promptKeyForField("opportunity_sketch_version", "/keyRisks/0")).toBe("opportunity.sketch");
  });

  test("new entity types resolve and overlay through localized_content without crashing", () => {
    const db = localizationMemoryDb();
    const payloads = fixturePayloads();
    for (const [entity, payload] of Object.entries(payloads)) {
      const entityId = `${entity}-1`;
      insertLocalizedSourceRows(db, {
        entityType: entity,
        entityId,
        payload,
        locale: "ko",
        createdBy: "test-source",
        createdAt: LOCALIZATION_TEST_NOW,
      });
      const resolved = resolveLocalized(entity, entityId, "en", { db });
      const expectedPaths = localizedFields(entity, payload).map((f) => f.path);
      expect([...resolved.keys()].sort(), entity).toEqual([...expectedPaths].sort());
      const overlaid = overlayLocalized(payload, entity, entityId, "en", { db });
      expect(overlaid._localization?.requested, entity).toBe("en");
      expect(overlaid._localization?.fallbacks.length, entity).toBe(expectedPaths.length);
      expect(JSON.stringify(payload), entity).toBe(JSON.stringify(payloads[entity])); // never mutates input
      // Unknown entity type still degrades safely (no manifest -> no fields).
      expect(localizedFields("unknown_entity", payload)).toEqual([]);
    }
    db.close();
  });

  test("overlay replaces a translated field and keeps ProseRef fields intact", () => {
    const db = localizationMemoryDb();
    const payload = { id: "rd-1", rationale: "직접 진출", alternatives_considered: "JV 검토" };
    insertLocalizedSourceRows(db, {
      entityType: "route_decision",
      entityId: "rd-1",
      payload,
      locale: "ko",
      createdBy: "test-source",
      createdAt: LOCALIZATION_TEST_NOW,
    });
    db.run(
      `INSERT INTO localized_content
        (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
         source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at)
       VALUES ('lc-rd-en','route_decision','rd-1','/rationale','en','Direct entry',0,'machine_translated','fresh',
               'h','h',NULL,NULL,'test',?)`,
      [LOCALIZATION_TEST_NOW],
    );
    const overlaid = overlayLocalized(payload, "route_decision", "rd-1", "en", { db });
    expect(overlaid.rationale).toBe("Direct entry");
    expect(overlaid.alternatives_considered).toBe("JV 검토");
    expect(overlaid._localization?.served["/rationale"]).toBe("en");
    expect(overlaid._localization?.served["/alternatives_considered"]).toBe("ko");
    db.close();
  });
});
