// @version 1.20.0
// Idempotent S1→S12 demo chain seeds — BROWNFIELD (seedS1ToS12Demo) and
// GREENFIELD (seedGreenfieldS1ToS12Demo), one full lifecycle per track.
//
// The operational DB is intentionally gitignored, so a fresh/local database
// can pass schema checks while still lacking a deal that demonstrates
// the full S1-S12 lifecycle. Each seed creates one compact, clearly-labelled
// demo chain that satisfies the process-flow predicates without fabricating it
// as production data. v1.11.0 also seeds the predicate-optional demo surfaces
// the S9/S11/S12 tool cards read (T-20261022-042): DD tool rows, PMI
// monitoring (brownfield), and the milestone register (both tracks). v1.12.0 (ADR-0186 O-5) records the gate ladder THROUGH the
// contract (seed-demo-gate-contract.ts): snapshots + acknowledgements, six validators, user-confirmed WACC, countersigned IC
// GOs, a cleared condition precedent, HOLD, KILL with learning capture and a waiver; option gateDecisions:false skips it. v1.13.0 (ADR-0187 P3,
// M1): every demo funding source carries evidence_kind / evidence_ref, as the S10 funding-evidence check requires. v1.14.0 (ADR-0187 P5, M14): greenfield site / pre-IC permit / incentive-with-clawback
// evidence (stage_captured, adopted by the S11 baseline by id) and non-pass DD rows (an optional item that fails with its reason, one
// not-applicable with its note). v1.16.0 (ADR-0194 item A): both demo opportunities carry human-recorded S4 deal-shape verdicts
// (opportunity_deal_shape_evaluation, ADR-0201: one viable shape row with its rationale) so kill criterion #9 reads clean at pre_fs.
// v1.17.0 (ADR-0194 item B): the greenfield demo project carries a human-recorded site announcement (site_announcement) and a reviewed
// infra.plan_finalized = 'yes' with effective_on on or before the announcement date (dimension_input), so kill criterion #5 reads clean at fs.
// v1.17.2 (design 2026-12-12-comp-parity-cost-direction-design): the two demo comp_benchmark rows carry per-side headcounts
// (acquirer_headcount + target_headcount, migration 0207), and their gap_pct signs are corrected to compMedianGapPct's convention
// (positive = the acquirer pays more) — the rows had stored the inverted sign since the demo chain was written.
// v1.18.0 adds SeedOptions idPrefix + checkpoint ("S4" | "S11") for scenario-namespaced practice deals/checkpoint truncation and unique practice project_no/company names (defaults unchanged).
// v1.19.0 adds practice checkpoint truncation "S5" (greenfield assessment open) and "S8" (WACC unconfirmed) plus the per-copy prefixes callers derive for per-learner deal copies.
// v1.17.3: CLI main() requires an explicit --db-path <path> or --allow-live flag before seeding the default live DB, so a bare
// `bun run seed:s1-s12-demo` cannot accidentally reseed live operational data. Library functions are unchanged (tests/demo.ts
// pass a temp dbPath).
//
// Usage:
//   bun scripts/co-newbiz/seed-s1-s12-demo.ts --db-path <path>
//   bun scripts/co-newbiz/seed-s1-s12-demo.ts --allow-live   # explicitly seed the default live DB
import { getDb } from "../../db/client.ts";
import { writeTargetScope } from "../../db/repositories/entry-market.repository.ts";
import type { SizingMatrix } from "../../app/web-next/lib/market-sizing.ts";
import { runMigrations } from "../../db/migrate.ts";
import { ulid } from "../../db/lib/ulid.ts";
import { DD_WORKSPACE_CHECKLISTS, SUB_TRACK_DD_CHECKLISTS, getChecklistItems } from "../../app/web-next/lib/library.ts";
import { currentReviewCycle } from "../../app/web-next/lib/portfolio.ts";
import { screeningItems } from "../../app/web-next/lib/brownfield-targets.ts";
import { appendAudit } from "../../db/lib/access-control.ts";
import * as contract from "./seed-demo-gate-contract.ts";

type DemoIds = {
  prefix: string;
  inputsSnapshot: Record<string, unknown>;
  industryId: string;
  companyId: string;
  oppId: string;
  projectId: string;
  analysisId: string;
  versionId: string;
  routeId: string;
  modelId: string;
  runId: string;
  selectionRunId: string;
  targetId: string;
  adoptionRunId: string;
  structureId: string;
};

function brownfieldDemo(prefix = "demo-s1-s12"): DemoIds {
  return {
    prefix,
    /** Realistic job-spec snapshot so the S8 params panel shows the real
     *  execution contract instead of a legacy placeholder. */
    inputsSnapshot: {
      job_id: `s8:${prefix}-project:base:market_forward`,
      seed_policy: { base: `${prefix}-project`, hash: "fnv1a" },
      device: "cpu",
      iterations: 2000,
      horizon_years: 5,
      discount_rate: { value: 0.09, subject: "target", source: "user" },
      cases: [
        {
          case_id: "base:market_forward",
          drivers: {
            revenue_y1: { dist: "constant", value: 15000, unit: "KRW_M", source: "시장규모 × 시장점유율 0.5%" },
            ramp_up: { dist: "constant", value: [0.4, 0.7, 0.9, 1.0, 1.0], source: "기본값" },
            revenue_growth: { dist: "normal", mean: 0.08, sigma: 0.05, unit: "ratio", source: "시장 성장률" },
            opex_ratio: { dist: "constant", value: 0.6, unit: "ratio", source: "기본값" },
            capex_ratio: { dist: "constant", value: 0.1, unit: "ratio", source: "기본값" },
            initial_investment: { dist: "constant", value: 7500, unit: "KRW_M", source: "ADR-0106" },
          },
        },
      ],
    },
    industryId: `${prefix}-industry`,
    companyId: `${prefix}-company`,
    oppId: `${prefix}-opportunity`,
    projectId: `${prefix}-project`,
    analysisId: `${prefix}-analysis`,
    versionId: `${prefix}-analysis-v1`,
    routeId: `${prefix}-route`,
    modelId: `${prefix}-business-case`,
    runId: `${prefix}-run`,
    selectionRunId: `${prefix}-selection-run`,
    targetId: `${prefix}-target-1`,
    adoptionRunId: `${prefix}-adoption-run`,
    structureId: `${prefix}-structure`,
  };
}

function argValue(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function nowIso(): string {
  return new Date().toISOString();
}

function json(value: unknown): string {
  return JSON.stringify(value);
}

/** Demo S3 provenance: a completed synergy analysis linked to the opportunity so
 *  the S3 list agrees with the confirmed score on the opportunity (without it the
 *  list says "no synergy analysis" while S2/S4 show a confirmed score — D-15). */
interface NonPassRow {
  status: "fail" | "na";
  note: string;
}

/** First optional (non-mandatory) item of a checklist, or null. */
function firstOptionalItem(checklistId: string): string | null {
  return (getChecklistItems(checklistId) ?? []).find((i) => !i.mandatory)?.id ?? null;
}

/** ADR-0187 P5 (M14): the demo's two honest non-pass rows - a fail carrying its reason and a not-applicable carrying its note. */
function nonPassDdRows(failChecklist: string, naChecklist: string): Map<string, NonPassRow> {
  const out = new Map<string, NonPassRow>();
  const failItem = firstOptionalItem(failChecklist);
  if (failItem)
    out.set(`${failChecklist}:${failItem}`, {
      status: "fail",
      note: "Demo: optional item not met - the supporting evidence was not provided by the counterparty; residual risk accepted by the reviewer and carried to the IC memo (demo seed).",
    });
  const naItem = firstOptionalItem(naChecklist);
  if (naItem)
    out.set(`${naChecklist}:${naItem}`, {
      status: "na",
      note: "Demo: not applicable to this deal shape - no workforce transfers under this structure (demo seed).",
    });
  return out;
}

function seedSynergyAnalysis(
  db: ReturnType<typeof getDb>,
  id: string,
  oppId: string,
  oppName: string,
  score: number,
  now: string,
  actor: string,
): void {
  db.run(
    `INSERT OR IGNORE INTO synergy_analysis
     (id, company_id, status, current_step, created_by, created_at, completed_at, opportunity_id)
     VALUES (?, 'md-synergy-registry-sentinel', 'completed', 3, ?, ?, ?, ?)`,
    [id, actor, now, now, oppId],
  );
  db.run(
    `INSERT OR IGNORE INTO synergy_version (id, analysis_id, version_no, payload, changelog, created_by, created_at)
     VALUES (?, ?, 1, ?, 'S1-S12 demo synergy baseline', ?, ?)`,
    [
      `${id}-v1`,
      id,
      json({
        company: { name: oppName, dartCorpCode: null },
        acquirer: null,
        dartFinancials: { available: false },
        researchSources: [],
        financialStrengths: [],
        financialWeaknesses: [],
        businessAssessment: "데모 시드 — 실제 분석이 아닙니다.",
        marketLinkage: { marketSummaries: [], synergyAreas: [] },
        shortList: [],
        stepSummaries: [],
        opportunity: { id: oppId, name: oppName },
        synergyScore: score,
        synergyRationale: "demo seed",
      }),
      actor,
      now,
    ],
  );
}

/** Demo operating policy so the timeline page shows SLA targets (an unset policy renders "정책 미설정"). */
function seedStageSla(db: ReturnType<typeof getDb>, now: string, actor: string): void {
  const targets: Array<[string, number]> = [
    ["S1", 14],
    ["S2", 7],
    ["S3", 14],
    ["S4", 7],
    ["S5", 14],
    ["S6", 21],
    ["S7", 14],
    ["S8", 21],
    ["S9", 45],
    ["S10", 14],
    ["S11", 60],
    ["S12", 90],
  ];
  for (const [stage, days] of targets) {
    db.run("INSERT OR IGNORE INTO stage_sla (stage_id, target_days, updated_by, updated_at) VALUES (?, ?, ?, ?)", [
      stage,
      days,
      actor,
      now,
    ]);
  }
}

export interface SeedOptions {
  /** Default true: also write the human gate decisions and the S12 transition
   *  decision. The E2E harness passes false so those human acts are performed
   *  through the UI instead of being pre-seeded. */
  humanDecisions?: boolean;
  /** Default true: pre-judge the M&A sub-track DD checklists (brownfield
   *  feasibility + M&A special topics). The E2E passes false to judge them in
   *  the DD workspace UI. */
  subTrackDd?: boolean;
  /** Default true (with humanDecisions): record the gate ladder through the ADR-0186 contract (snapshots, acknowledgements,
   *  countersigns, validators, WACC, waiver, HOLD/KILL). Fixtures that need a deal with NO gate decisions pass false. */
  gateDecisions?: boolean;
  /** Entity-id prefix override (defaults "demo-s1-s12" / "demo-gf"). Practice
   *  scenarios pass their own scenario namespace so concurrent runs never collide. */
  idPrefix?: string;
  /** Practice checkpoint truncation: "S4" stops after S1-S3 artifacts (opportunity only);
   *  "S5" (greenfield) stops before the S5 assessment and records the screening gate only;
   *  "S8" seeds S8 data but leaves WACC confirmation and the fs gate open;
   *  "S11" seeds through S10 and records gates only through dd so IC acts stay open. */
  checkpoint?: "S4" | "S5" | "S8" | "S11";
}

/** Small, clearly demo-labelled but structurally complete matrix: the S1 report UI dereferences every field below. */
const DEMO_MATRIX: SizingMatrix = {
  industryLabel: "S1-S12 데모 산업 (데모 데이터)",
  provenance: "llm-estimate",
  synthesized: true,
  primarySource: {
    label: "데모 앵커 (실제 출처 아님)",
    url: "https://example.com/demo-source",
    origin: "pool",
    raw: { sizeB: 0.9, year: 2026, sourceType: "generic_web" },
    toAnchor2026: { anchorTotal: 0.9, method: "same_year", factor: 1 },
    rankKeys: {
      recordedReference: 1,
      consensusTier: 0,
      periodDistance: 0,
      definitionFit: "unassessable_small_pool",
      publicationTier: 4,
      identityOrder: 0,
    },
    definitionFitMethod: "demo_seed",
  },
  anchor: {
    sources: [
      {
        label: "데모 앵커 (실제 출처 아님)",
        estimate: 0.9,
        status: "consensus",
        note: ["demo seed — not a real estimate"],
      },
    ],
    total: 0.9,
  },
  segments: [
    { code: "demo_core", label: "핵심 수요처 (데모)" },
    { code: "demo_aftermarket", label: "애프터마켓 (데모)" },
  ],
  regions: [
    {
      code: "KR",
      label: "한국 (데모)",
      weight: 60,
      mix: { demo_core: 70, demo_aftermarket: 30 },
      adjustment: "demo seed",
    },
    {
      code: "ROW",
      label: "기타 지역 (데모)",
      weight: 40,
      mix: { demo_core: 60, demo_aftermarket: 40 },
      adjustment: "demo seed",
    },
  ],
  baseline2026: { KR: { demo_core: 0.4, demo_aftermarket: 0.2 }, ROW: { demo_core: 0.2, demo_aftermarket: 0.1 } },
  cagrBase: { KR: { demo_core: 0.13, demo_aftermarket: 0.1 }, ROW: { demo_core: 0.1, demo_aftermarket: 0.08 } },
  chainGrade: { grade: "B", statisticalHops: 0, note: "demo seed: no statistical hop, llm-estimate source cap" },
  chainDirection: {
    position: "midstream",
    note: "demo seed",
    relatedIndustries: [{ relation: "전방", name: "데모 수요 산업" }],
  },
  qualitative: { opportunityFactors: ["데모 기회 요인"], riskFactors: ["데모 위험 요인"] },
  consistency: { bottomUpCagr: 13, topDownCagr: 13, tolerance: "demo seed" }, // percent, like the pipeline (market-sizing-pipeline stores *100)
  crossValidation: [],
  limitations: ["데모 시드 데이터 — 실제 시장 분석이 아닙니다."],
  competitive: {
    structure: "데모 경쟁 구조 — 과점 (실제 데이터 아님)",
    players: [
      { name: "S1-S12 데모 대상회사", tier: "leader", note: "demo seed" },
      { name: "대체 후보 A", tier: "challenger", note: "demo seed" },
      { name: "대체 후보 B", tier: "niche", note: "demo seed" },
    ],
  },
};

/** ADR-0194 item A / ADR-0201: demo deal-shape verdict (one viable shape row, written as the demo actor) so #9 reads clean at the opportunity pre_fs gate. */
function seedDealShapeVerdicts(
  db: ReturnType<typeof getDb>,
  idPrefix: string,
  oppId: string,
  verdicts: ReadonlyArray<{ shape: string; intent: string; viable: 0 | 1; rationale: string }>,
  now: string,
  actor: string,
): void {
  for (const v of verdicts) {
    db.run(
      `INSERT OR IGNORE INTO opportunity_deal_shape_evaluation
       (id, opportunity_id, shape, intent, viable, rationale, evidence_ref, evaluated_by, evaluated_at, superseded_by)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL)`,
      [`${idPrefix}-${v.shape}`, oppId, v.shape, v.intent, v.viable, v.rationale, actor, now],
    );
  }
}

export function seedS1ToS12Demo(dbPath?: string, opts: SeedOptions = {}): { opportunityId: string; projectId: string } {
  const humanDecisions = opts.humanDecisions ?? true;
  const contractOn = humanDecisions && (opts.gateDecisions ?? true);
  const subTrackDd = opts.subTrackDd ?? true;
  const P = opts.idPrefix ?? "demo-s1-s12";
  const DEMO = brownfieldDemo(P);
  const projectNo = P === "demo-s1-s12" ? "DEMO-S1-S12" : P.toUpperCase();
  const ksicCode = P === "demo-s1-s12" ? "DEMO-S1S12" : P.toUpperCase();
  const targetCompanyName = P === "demo-s1-s12" ? "S1-S12 데모 대상회사" : `${P} 데모 대상회사`;
  let stoppedAtS4 = false;
  runMigrations(dbPath);
  const db = getDb(dbPath);
  const now = nowIso();
  const actor = "demo-seed";

  db.transaction(() => {
    db.run(
      `INSERT OR IGNORE INTO md_industry (id, ksic_code, name_ko, name_en, created_at, pinned)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [DEMO.industryId, ksicCode, "S1-S12 데모 산업", "S1-S12 Demo Industry", now],
    );
    db.run(
      `INSERT OR IGNORE INTO md_company (id, dart_corp_code, name_ko, name_en, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [DEMO.companyId, null, targetCompanyName, "S1-S12 Demo Target Co.", now],
    );
    db.run(
      `INSERT OR IGNORE INTO market_sizing_analysis
       (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at)
       VALUES (?, ?, 'completed', 6, '${P}', ?, ?, ?)`,
      [DEMO.analysisId, DEMO.industryId, actor, now, now],
    );
    db.run(
      `INSERT OR IGNORE INTO market_sizing_version
       (id, analysis_id, version_no, payload, changelog, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis)
       VALUES (?, ?, 1, ?, 'S1-S12 demo market sizing baseline', ?, ?, 'B', 0, 'demo seed: no statistical hop, llm-estimate source cap (Wave F-5)')`,
      [
        DEMO.versionId,
        DEMO.analysisId,
        json({
          matrix: DEMO_MATRIX,
        }),
        actor,
        now,
      ],
    );

    db.run(
      `INSERT OR IGNORE INTO opportunity
       (id, project_id, name, market_scope, value_chain_node, market_size_krw_m, growth_rate,
        attractiveness_score, synergy_score, status, rationale, decided_by, decided_at, created_by, created_at,
        target_universe_json, capability_gap_json, synergy_rationale, synergy_score_confirmed_at, synergy_score_confirmed_by, industry_id, sizing_version_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'selected', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        DEMO.oppId,
        null,
        "S1-S12 데모 Brownfield 기회",
        "S1-S12 데모 산업",
        "핵심 부품/서비스 밸류체인 노드",
        1200000, // 백만원 = 1.2조원 ≈ $0.9B (matches the S1 anchor at ~1,350 KRW/USD)
        0.13,
        82,
        88,
        "시장성·시너지·실행 가능성을 모두 갖춘 end-to-end 데모 기회",
        actor,
        now,
        actor,
        now,
        json({
          definition: "핵심 역량과 기존 고객 접점을 가진 국내외 Brownfield 후보",
          criteria: ["기술/IP 보유", "상업화 고객 기반", "실사 가능성"],
          min_long_list: 3,
        }),
        json({
          rows: [
            { capability: "핵심 기술/IP", source: "manual", held: { status: "partial" }, mitigation: "인수 후 통합" },
            { capability: "레퍼런스 고객", source: "manual", held: { status: "partial" }, mitigation: "채널 결합" },
          ],
        }),
        "핵심 부품 역량과의 시너지를 사람이 확정한 데모 근거 (ADR-0192)",
        now,
        actor,
        DEMO.industryId,
        DEMO.versionId,
      ],
    );
    // ADR-0181 slice 1 — the target scope lives in the 0151 FK tables.
    writeTargetScope(
      db,
      DEMO.oppId,
      { regions: ["KR"], segments: ["demo_core"], unit_basis: "usd_m_year" },
      actor,
      now,
    );

    db.run(
      `INSERT OR IGNORE INTO md_project
       (id, project_no, created_at, current_stage_gate, company_id, origin, source_opportunity_id, track,
        project_name, charter_json, charter_confirmed_at, status, subject_company_rationale)
       VALUES (?, ?, ?, 'group_ic', ?, 'external', ?, 'brownfield', ?, ?, ?, 'open', ?)`,
      [
        DEMO.projectId,
        projectNo,
        now,
        DEMO.companyId,
        DEMO.oppId,
        "S1-S12 데모 Brownfield 프로젝트",
        json({ milestones: ["LOI", "SPA", "PMI Day-1"], owner: actor, note: "S1-S12 demo charter baseline" }),
        now,
        "Short List 1순위 후보와 기회 역량갭이 직접 연결됨",
      ],
    );
    db.run("UPDATE opportunity SET project_id = ?, promoted_at = COALESCE(promoted_at, ?) WHERE id = ?", [
      DEMO.projectId,
      now,
      DEMO.oppId,
    ]);
    seedSynergyAnalysis(db, `${P}-synergy`, DEMO.oppId, "S1-S12 데모 Brownfield 기회", 88, now, actor);
    if (opts.checkpoint === "S4") {
      stoppedAtS4 = true;
      return;
    }
    seedStageSla(db, now, actor);

    db.run(
      `INSERT OR IGNORE INTO route_decision
       (id, opportunity_id, project_id, track, sub_track, rationale, alternatives_considered, decided_by, decided_at,
        intent, total_score, status, updated_at, is_current)
       VALUES (?, ?, ?, 'brownfield', 'm_and_a', ?, ?, ?, ?, 'capability_access', 13, 'final', ?, 1)`,
      [
        DEMO.routeId,
        DEMO.oppId,
        DEMO.projectId,
        "역량 확보 속도가 핵심이므로 M&A형 Brownfield로 진행",
        "greenfield/JV 검토 후 속도·IP 확보 측면에서 후순위",
        actor,
        now,
        now,
      ],
    );
    const criteria = [
      "control_need",
      "capability_criticality",
      "market_uncertainty",
      "integration_capacity",
      "speed_to_capability",
    ];
    for (const [idx, criterion] of criteria.entries()) {
      db.run(
        `INSERT OR IGNORE INTO route_decision_score
         (id, decision_id, intent, criterion, score, evidence_note, created_at)
         VALUES (?, ?, 'capability_access', ?, ?, ?, ?)`,
        [
          `${P}-route-score-${criterion}`,
          DEMO.routeId,
          criterion,
          idx === 3 ? 2 : 3,
          "S1-S12 demo route scoring evidence",
          now,
        ],
      );
    }

    seedDealShapeVerdicts(
      db,
      `${P}-dealshape`,
      DEMO.oppId,
      [
        {
          shape: "majority_stake",
          intent: "capability_access",
          viable: 1,
          rationale: "S1-S12 demo: 과반 지분 인수가 역량 확보 속도와 통제력 기준을 충족",
        },
      ],
      now,
      actor,
    );

    const screeningStates = Object.fromEntries(screeningItems().map((item) => [item.id, "pass"]));
    for (let i = 1; i <= 3; i++) {
      db.run(
        `INSERT OR IGNORE INTO brownfield_target
         (id, opportunity_id, company_name, dart_corp_code, universe_note, status, rank, exclusion_reason, screening_json, created_at, updated_at, discovery_source, proposal_accepted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?)`,
        [
          `${P}-target-${i}`,
          DEMO.oppId,
          i === 1 ? targetCompanyName : `S1-S12 대체 후보 ${i - 1}`,
          // 데모 대상(1번)에 가짜 DART 고유번호를 심지 않는다 — 코드가 있으면 상세
          // 화면의 DART 재무 자동동기화 POST가 발사되는데, 캡처 하네스의 읽기전용
          // 락(manual-capture.ts)이 이를 abort해 "Failed to fetch" 배너가 캡처에
          // 남는다(bf-01). 회사 연결은 상세 라우트의 이름 매치 폴백으로 유지된다.
          i === 1 ? null : `DEMO000${i}`,
          "Target Universe 기준 충족",
          i === 1 ? "shortlisted" : "excluded",
          i === 1 ? 1 : null,
          i === 1 ? null : "상대적 적합도 낮음 — 데모 제외",
          json(screeningStates),
          now,
          now,
          now,
        ],
      );
      // Wave F-6: per-candidate source (S6) and, for the shortlisted
      // candidate, screening evidence (S7) — the same rows createTarget /
      // the screening save route write in the live app.
      db.run(
        `INSERT OR IGNORE INTO brownfield_target_evidence (id, target_id, kind, title, detail, source_kind, created_by, created_at)
         VALUES (?, ?, 'discovery', '후보 등록 — 직접 등록', 'Target Universe 기준 충족', 'manual', ?, ?)`,
        [`${P}-target-${i}-discovery`, `${P}-target-${i}`, actor, now],
      );
      if (i === 1) {
        db.run(
          `INSERT OR IGNORE INTO brownfield_target_evidence (id, target_id, kind, title, detail, source_kind, created_by, created_at)
           VALUES (?, ?, 'screening', '스크리닝 판정 저장', 'S1-S12 demo knock-out checklist evidence', 'manual', ?, ?)`,
          [`${P}-target-${i}-screening`, `${P}-target-${i}`, actor, now],
        );
      }
    }

    db.run(
      `INSERT OR IGNORE INTO project_member
       (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis)
       VALUES (?, 'admin', 'lead', ?, ?, 'S1-S12 demo owner')`,
      [DEMO.projectId, actor, now],
    );
    db.run(
      `INSERT OR IGNORE INTO project_classification
       (project_id, sensitivity, mnpi_flag, wall_group, classified_by, classified_at)
       VALUES (?, 'internal', 0, NULL, ?, ?)`,
      [DEMO.projectId, actor, now],
    );

    db.run(
      `INSERT OR IGNORE INTO business_case_model
       (id, project_id, kind, name, horizon_years, created_by, created_at, variant, target_id, inputs_json)
       VALUES (?, ?, 'investment_return', 'S1-S12 demo base case', 5, ?, ?, 'market_forward', ?, ?)`,
      [DEMO.modelId, DEMO.projectId, actor, now, DEMO.targetId, JSON.stringify(DEMO.inputsSnapshot)],
    );
    for (const [id, category, name, amount] of [
      ["revenue", "revenue", "Year-1 revenue", 15000],
      ["opex", "opex", "Integration opex", -4200],
      ["capex", "capex", "Acquisition/integration capex", -7200],
    ] as const) {
      db.run(
        `INSERT OR IGNORE INTO business_case_line
         (id, model_id, category, name, annual_amount_krw_m, start_year, growth_rate, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, 1, 0.08, ?, ?)`,
        [`${P}-bcl-${id}`, DEMO.modelId, category, name, amount, actor, now],
      );
    }
    for (const [scenario, percentile, npv, irr] of [
      ["downside", "p50", 1800, 0.09],
      ["base", "p50", 6200, 0.17],
      ["upside", "p50", 11800, 0.24],
    ] as const) {
      db.run(
        `INSERT OR IGNORE INTO valuation_simulation
         (id, project_id, model_id, scenario, percentile, npv_krw_m, irr, note, created_at, bep_year, payback_discounted_years)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'S1-S12 demo valuation percentile', ?, ?, ?)`,
        [
          `${P}-val-${scenario}-${percentile}`,
          DEMO.projectId,
          DEMO.modelId,
          scenario,
          percentile,
          npv,
          irr,
          now,
          2.5,
          2.5,
        ],
      );
    }
    // ADR-0143: brownfield S8 requires the human target-selection record
    // BEFORE case adoption (adoption is constrained to the selected target).
    // The S8 practice checkpoint leaves target selection and adoption open.
    if (opts.checkpoint !== "S8") {
      db.run(
        `INSERT OR IGNORE INTO process_run
         (id, entity_type, entity_id, project_id, spec_version, stage, status, source, started_by, started_at, finished_at, meta_json)
         VALUES (?, 'project', ?, ?, '${P}', 's8_target_select', 'done', 'human', ?, ?, ?, ?)`,
        [
          DEMO.selectionRunId,
          DEMO.projectId,
          DEMO.projectId,
          actor,
          now,
          now,
          json({ target_id: DEMO.targetId, rationale: "S1-S12 demo — 유일한 Short List 생존 대상 선정" }),
        ],
      );
      db.run(
        `INSERT OR IGNORE INTO process_run
         (id, entity_type, entity_id, project_id, spec_version, stage, status, source, started_by, started_at, finished_at, meta_json)
         VALUES (?, 'project', ?, ?, '${P}', 's8_case_adopt', 'done', 'human', ?, ?, ?, ?)`,
        [DEMO.adoptionRunId, DEMO.projectId, DEMO.projectId, actor, now, now, json({ model_id: DEMO.modelId })],
      );
    }

    // Wave F-6: brownfield M&A S11 requires the human-recorded PMI kickoff.
    db.run(
      `INSERT OR IGNORE INTO process_run
       (id, entity_type, entity_id, project_id, spec_version, stage, status, source, started_by, started_at, finished_at, meta_json)
       VALUES ('${P}-pmi-kickoff', 'project', ?, ?, '${P}', 's11_pmi_kickoff', 'done', 'human', ?, ?, ?, ?)`,
      [
        DEMO.projectId,
        DEMO.projectId,
        actor,
        now,
        now,
        json({ owner: actor, plan_note: "S1-S12 demo — Day-1 통합 계획 기준선: 인력·시스템·고객 이관 순서 확정" }),
      ],
    );

    db.run(
      `INSERT OR IGNORE INTO project_checklist_item_custom
       (id, project_id, domain, item_label, rationale, source_reliability, proposed_by_agent, status, approved_by, approved_at, created_at)
       VALUES ('${P}-dd-custom', ?, 'commercial', 'S1-S12 demo DD required item', 'Demo DD coverage', 'C', ?, 'approved', ?, ?, ?)`,
      [DEMO.projectId, actor, actor, now, now],
    );
    const bfCustomState = db.run(
      `INSERT OR IGNORE INTO project_checklist_item_state
       (id, project_id, checklist_id, item_id, status, note, evidence_ref, assessed_by, assessed_at)
       VALUES ('${P}-dd-state', ?, 'custom:commercial', '${P}-dd-custom', 'pass', 'Demo DD completed', 'demo:s1-s12-dd', ?, ?)`,
      [DEMO.projectId, actor, now],
    );
    if (bfCustomState.changes > 0) {
      appendAudit(db, {
        actor,
        action: "dd_checklist_state.record",
        target: `${DEMO.projectId}:custom:commercial:demo-s1-s12-dd-custom`,
        now,
      });
    }
    // ADR-0148: a fresh project completes S9 only when every standard DD item is judged.
    // ADR-0186 O-5: with the human decisions on, the validator-derived / WACC / certification items (bf-01..bf-03) are NOT
    // blanket-passed - they are written after the underlying records exist (see seed-demo-gate-contract.ts) - and one
    // waiver-eligible item is waived through the waiver path instead of passed.
    const ownFamily = contractOn ? new Set(["bf-01", "bf-02", "bf-03"]) : new Set<string>();
    const waiverTarget = contractOn ? contract.waiverItemFor(DD_WORKSPACE_CHECKLISTS.commercial) : null;
    // ADR-0187 P5 (M14): not every judged row is a pass - one optional commercial item fails with its reason and one optional
    // legal item is not applicable with a note (optional items only: a mandatory non-pass would block S9 by design).
    const nonPass = humanDecisions
      ? nonPassDdRows(DD_WORKSPACE_CHECKLISTS.commercial, DD_WORKSPACE_CHECKLISTS.legal)
      : new Map<string, NonPassRow>();
    for (const checklistId of [
      ...Object.values(DD_WORKSPACE_CHECKLISTS),
      ...(subTrackDd ? (SUB_TRACK_DD_CHECKLISTS.m_and_a ?? []) : []),
    ]) {
      for (const item of getChecklistItems(checklistId) ?? []) {
        if (
          ownFamily.has(item.id) ||
          (waiverTarget && checklistId === DD_WORKSPACE_CHECKLISTS.commercial && item.id === waiverTarget)
        )
          continue;
        const np = nonPass.get(`${checklistId}:${item.id}`);
        const inserted = db.run(
          `INSERT OR IGNORE INTO project_checklist_item_state
           (id, project_id, checklist_id, item_id, status, note, assessed_by, assessed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `${P}-dd-${checklistId}-${item.id}`,
            DEMO.projectId,
            checklistId,
            item.id,
            np?.status ?? "pass",
            np?.note ?? "Demo DD completed",
            actor,
            now,
          ],
        );
        if (inserted.changes > 0) {
          appendAudit(db, {
            actor,
            action: "dd_checklist_state.record",
            target: `${DEMO.projectId}:${checklistId}:${item.id}`,
            now,
          });
        }
      }
    }

    // ── T-20261022-042 — predicate-optional demo surfaces ────────────────────
    // The S9 DD tool cards (contracts·compensation·interviews — the
    // tool_counts block of GET /api/projects/[id]/dd), the S11 PMI monitoring
    // tables and the S12 milestone register are predicate-optional: the
    // 2026-10-22 review (finding M5) noted a fresh DB leaves them empty,
    // weakening the smoke-test claim in this file's header. The rows below are
    // demo-labelled, stable-id INSERT OR IGNORE — purely additive, never a
    // gate input. PMI rows exist on the brownfield track only (ADR-0161).
    // S9 tool card — expert interviews (commercial-dd cdd-07 shape): two key
    // claims × two independent sources each, so the workspace triangulation
    // summary shows TRIANGULATED claims, not pending ones.
    for (const [idx, [claim, topic, interviewee, summary, ref]] of [
      [
        "데모 대상회사의 상위 고객 리텐션이 지배권 변경 조건에 민감하다",
        "고객 계약 지배권 변경(CoC) 조항 실태",
        "데모 전문가 A — 유통업계 사업개발 임원",
        "상위 고객 계약 다수에 CoC 해지 조항이 있어 인수 후 계약 유지 협상이 관건이라고 진술",
        "demo:dd-interview:1",
      ],
      [
        "데모 대상회사의 상위 고객 리텐션이 지배권 변경 조건에 민감하다",
        "고객 계약 지배권 변경(CoC) 조항 실태",
        "데모 전문가 B — 전략 컨설팅 파트너",
        "고객 이탈은 계약 조항보다 서비스 연속성 커뮤니케이션으로 방어한다고 진술",
        "demo:dd-interview:2",
      ],
      [
        "데모 대상회사의 핵심 생산 설비는 5년 내 교체 주기에 도달한다",
        "설비 수명과 교체 자본지출",
        "데모 전문가 C — 설비 정비 책임자",
        "주요 라인 설비가 10년 이상 운용돼 5년 내 단계 교체가 필요하다고 진술",
        "demo:dd-interview:3",
      ],
      [
        "데모 대상회사의 핵심 생산 설비는 5년 내 교체 주기에 도달한다",
        "설비 수명과 교체 자본지출",
        "데모 전문가 D — 산업 리서치 애널리스트",
        "동종 설비 교체 주기 벤치마크상 4~6년 내 자본지출이 합리적이라고 진술",
        "demo:dd-interview:4",
      ],
    ].entries()) {
      db.run(
        `INSERT OR IGNORE INTO dd_interview
         (id, project_id, interviewee, topic, response_summary, disagreement, follow_up, evidence_ref, claim, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)`,
        [`${P}-dd-interview-${idx + 1}`, DEMO.projectId, interviewee, topic, summary, ref, claim, actor, now, now],
      );
    }
    // S9 tool card — customer/supplier contract change-of-control
    // (customer-retention). Row 1 plots on the card (concentration >= 30).
    for (const [id, counterparty, direction, coc, clause, conc, exitLoss, ref] of [
      [
        `${P}-coc-1`,
        "데모 주요 고객사 A",
        "customer",
        1,
        "지배권 변경 시 60일 내 계약 해지 가능 (데모)",
        35,
        1200,
        "demo:contract-coc:1",
      ],
      [`${P}-coc-2`, "데모 주요 고객사 B", "customer", 0, null, 18, null, "demo:contract-coc:2"],
      [
        `${P}-coc-3`,
        "데모 주요 협력사 C",
        "supplier",
        1,
        "지배권 변경 시 가격 재협약 조항 (데모)",
        22,
        400,
        "demo:contract-coc:3",
      ],
    ] as const) {
      db.run(
        `INSERT OR IGNORE INTO contract_coc
         (id, project_id, counterparty, direction, coc_clause_present, clause_summary, concentration_pct, est_exit_loss, evidence_ref, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, DEMO.projectId, counterparty, direction, coc, clause, conc, exitLoss, ref, actor, now, now],
      );
    }
    // S9 tool card — compensation (hr-integration). executive_ref/role_ref are
    // POSITION surrogates (ADR-0039 PII guard): never a real name. base_pay and
    // coc_payout_estimate are integer KRW won; value_impact is KRW millions
    // (day-one CoC cash outflow, bf-04).
    for (const [
      id,
      execRef,
      title,
      basePay,
      cocTrigger,
      payout,
      vesting,
      ncMonths,
      ncEnf,
      retention,
      flight,
      impact,
    ] of [
      [`${P}-mgmt-1`, "TARGET-CEO-01", "대표이사 (데모)", 250000000, 1, 800000000, 0, 24, 1, 600000000, "high", 800],
      [
        `${P}-mgmt-2`,
        "TARGET-CFO-01",
        "재무담당 임원 (데모)",
        180000000,
        1,
        450000000,
        1,
        12,
        1,
        400000000,
        "medium",
        400,
      ],
      [`${P}-mgmt-3`, "TARGET-CTO-01", "기술책임 임원 (데모)", 200000000, 0, null, 0, 12, 0, 500000000, "medium", 300],
    ] as const) {
      db.run(
        `INSERT OR IGNORE INTO management_package
         (id, project_id, executive_ref, role_title, base_pay, coc_trigger, coc_payout_estimate, accelerated_vesting, non_compete_months, non_compete_enforceable, retention_plan_cost, flight_risk, value_impact, evidence_ref)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          DEMO.projectId,
          execRef,
          title,
          basePay,
          cocTrigger,
          payout,
          vesting,
          ncMonths,
          ncEnf,
          retention,
          flight,
          impact,
          `demo:management-package:${execRef}`,
        ],
      );
    }
    // Per-side headcounts since migration 0207 (design 2026-12-12-comp-parity-cost-direction-design):
    // the harmonization cost is a full-population figure, so a demo row carries both sides. gap_pct is
    // `compMedianGapPct`'s signed metric — positive = the acquirer pays more — so both rows are negative
    // (the target pays more in each): 2026-12-13 corrects the inverted signs this seed had carried
    // since the demo chain was written.
    for (const [id, family, grade, acquirerHeadcount, targetHeadcount, targetMedian, acquirerMedian, gapPct, delta] of [
      [`${P}-comp-1`, "생산운영", "P4", 12, 8, 85000000, 78000000, -8.97, 84000000],
      [`${P}-comp-2`, "품질관리", "P3", 6, 8, 72000000, 70000000, -2.86, 12000000],
    ] as const) {
      db.run(
        `INSERT OR IGNORE INTO comp_benchmark
         (id, project_id, job_family, grade, acquirer_headcount, target_headcount, target_median, acquirer_median, gap_pct, annual_cost_delta, evidence_ref)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          DEMO.projectId,
          family,
          grade,
          acquirerHeadcount,
          targetHeadcount,
          targetMedian,
          acquirerMedian,
          gapPct,
          delta,
          `demo:comp-benchmark:${family}`,
        ],
      );
    }
    // S11 PMI monitoring (brownfield M&A only — ADR-0161): key-talent rows are
    // ROLE references (one retired from the register, exit dated) and two
    // signed cost-synergy certifications (run_rate_bp is basis points of the
    // committed run-rate; certified_by is a person, as the API route enforces).
    for (const [id, roleRef, status, exitDate] of [
      [`${P}-talent-1`, "C-OP-001", "active", null],
      [`${P}-talent-2`, "C-FN-001", "active", null],
      [`${P}-talent-3`, "T-RD-002", "departed_planned", "2027-06-30"],
    ] as const) {
      db.run(
        `INSERT OR IGNORE INTO pmi_key_talent (id, project_id, role_ref, status, exit_date, locked_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, DEMO.projectId, roleRef, status, exitDate, now, now],
      );
    }
    for (const [id, runRateBp, quarters] of [
      [`${P}-syn-cert-1`, 7500, 2],
      [`${P}-syn-cert-2`, 6000, 4],
    ] as const) {
      db.run(
        `INSERT OR IGNORE INTO pmi_synergy_certification (id, project_id, run_rate_bp, sustained_quarters, certified_by, baseline_locked_at, signed_at, created_at)
         VALUES (?, ?, ?, ?, 'admin', ?, ?, ?)`,
        [id, DEMO.projectId, runRateBp, quarters, now, now, now],
      );
    }
    // S12 milestone register — the charter's promised milestones (LOI done,
    // SPA/PMI Day-1 open) so the schedule surface shows the derived-status
    // range. Status is computed from due_date/done_at and never stored.
    for (const [id, title, category, dueDate, doneAt, notes] of [
      [
        `${P}-milestone-loi`,
        "LOI 체결 (데모)",
        "contract",
        "2027-03-31",
        now,
        "S1-S12 데모 차터 마일스톤 — 완료 상태 데모",
      ],
      [`${P}-milestone-spa`, "SPA 체결 (데모)", "contract", "2027-06-30", null, "S1-S12 데모 차터 마일스톤"],
      [`${P}-milestone-pmi-day1`, "PMI Day-1 (데모)", "custom", "2027-09-30", null, "S1-S12 데모 차터 마일스톤"],
    ] as const) {
      db.run(
        `INSERT OR IGNORE INTO project_milestone (id, project_id, title, category, due_date, owner, source, done_at, notes, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, 'admin', 'manual', ?, ?, ?, ?)`,
        [id, DEMO.projectId, title, category, dueDate, doneAt, notes, actor, now],
      );
    }
    // ── end T-20261022-042 demo surfaces ────────────────────────────────────

    db.run(
      `INSERT OR IGNORE INTO run (id, project_id, label, input_hash, created_by, created_at)
       VALUES (?, ?, 'S1-S12 demo scorecard run', ?, ?, ?)`,
      [DEMO.runId, DEMO.projectId, `${P}-input-hash`, actor, now],
    );
    db.run(
      `INSERT OR IGNORE INTO deal_structure_hypothesis
       (id, project_id, run_id, asset_or_stock, stake_type, instrument_mix, vehicle, commercialization_path,
        tax_structure_note, liability_isolation_note, financing_leverage_note, exit_structure_note,
        four_axis_review_completed, hypothesized_by, hypothesized_at, rationale)
       VALUES (?, ?, ?, 'stock', 'majority', 'mixed', 'spc', 'build', ?, ?, ?, ?, 1, ?, ?, ?)`,
      [
        DEMO.structureId,
        DEMO.projectId,
        DEMO.runId,
        "SPC 취득 후 세무 효율 검토 완료",
        "SPC를 통한 책임 격리",
        "인수금융과 자기자본 혼합",
        "3~5년 내 전략적 통합 또는 partial exit 가능",
        actor,
        now,
        "S10 four-axis demo structure completed",
      ],
    );
    for (const [id, kind, name, amount] of [
      ["equity", "source", "Equity contribution", 7000],
      ["debt", "source", "Acquisition debt", 5000],
      ["purchase", "use", "Purchase price", 10000],
      ["integration", "use", "Integration reserve", 2000],
    ] as const) {
      // ADR-0187 P3 (M1): every source carries funding-certainty evidence.
      db.run(
        `INSERT OR IGNORE INTO financing_sources_uses
         (id, project_id, kind, name, amount_krw_m, note, created_by, created_at, evidence_kind, evidence_ref)
         VALUES (?, ?, ?, ?, ?, 'S1-S12 demo balanced plan', ?, ?, ?, ?)`,
        [
          `${P}-fin-${id}`,
          DEMO.projectId,
          kind,
          name,
          amount,
          actor,
          now,
          kind === "source" ? (id === "debt" ? "term_sheet" : "internal_approval") : null,
          kind === "source" ? `demo-evidence/${id}` : null,
        ],
      );
    }

    // Gate decisions: recorded after this transaction through the ADR-0186 contract (seedBrownfieldGateContract below).

    const cycle = currentReviewCycle();
    for (const [section, measure, target, actual] of [
      ["financial", "revenue_growth", ">=10%", "13%"],
      ["strategic", "integration_milestone", "Day-1 readiness", "on-track"],
    ] as const) {
      db.run(
        `INSERT OR IGNORE INTO venture_scorecard
         (id, run_id, project_id, source_procedure, review_cycle, venture_class, section, measure_key,
          target_value, actual_value, status, evidence_ref, observed_at, created_at)
         VALUES (?, ?, ?, 'portfolio-venture-monitoring', ?, 'driving', ?, ?, ?, ?, 'on_target', ?, ?, ?)`,
        [
          `${P}-score-${section}-${measure}`,
          DEMO.runId,
          DEMO.projectId,
          cycle,
          section,
          measure,
          target,
          actual,
          `demo:s1-s12-scorecard:${measure}`,
          now,
          now,
        ],
      );
    }

    // ADR-0150 criterion 2 — S12 now also requires a human transition decision
    // (decided_by CHECK-pinned to 'venture-portfolio-ic') in the latest review
    // cycle. The demo records a graduate_to_core decision carrying its
    // dedicated hand-off record (criterion 4 — ADR-0151 column, required for
    // decisions recorded from the 2026-10-02 migration date onward).
    if (humanDecisions)
      db.run(
        `INSERT OR IGNORE INTO venture_transition_decision
         (id, run_id, project_id, review_cycle, decision, decided_by, decided_at, rationale, learning_capture, core_handoff, created_at)
       VALUES (?, ?, ?, ?, 'graduate_to_core', 'venture-portfolio-ic', ?, ?, ?, ?, ?)`,
        [
          `${P}-transition`,
          DEMO.runId,
          DEMO.projectId,
          cycle,
          now,
          "S1-S12 demo — 핵심사업 인계: 사업부 운영으로 이관하고 별도 트랜치 투자를 종료한다",
          null,
          "핵심사업 인계: 사업부 운영으로 이관하고 별도 트랜치 투자를 종료한다 (ADR-0151 core_handoff)",
          now,
        ],
      );
  })();

  if (stoppedAtS4) return { opportunityId: DEMO.oppId, projectId: DEMO.projectId };

  const bfStopAfterGate = opts.checkpoint === "S8" ? "target_screening" : opts.checkpoint === "S11" ? "dd" : undefined;
  if (contractOn) seedBrownfieldGateContract(db, DEMO, { stopAfterGate: bfStopAfterGate });

  return { opportunityId: DEMO.oppId, projectId: DEMO.projectId };
}

/**
 * ADR-0186 O-5: the brownfield demo ladder recorded through the gate contract (family flags forced to enforce): six
 * validator records, a user-confirmed WACC session, snapshots with acknowledgements, a divergence reason, IC GOs
 * countersigned by a second grant-holder, a condition precedent created and cleared, a HOLD before a GO, a waiver and a
 * KILL with learning capture on a second (demo) opportunity.
 */
function seedBrownfieldGateContract(
  db: ReturnType<typeof getDb>,
  DEMO: DemoIds,
  opts: { stopAfterGate?: "target_screening" | "dd" } = {},
): void {
  const P = DEMO.prefix;
  const clock = contract.makeClock();
  contract.withEnforcedContract(() => {
    contract.ensureDemoReviewers(db, clock());
    const T = "opportunity" as const;
    const PRJ = "project" as const;
    const step = (s: Parameters<typeof contract.recordStep>[1]) => contract.recordStep(db, s, clock);
    // Opportunity ladder: a HOLD precedes the screening GO.
    step({
      entityType: T,
      entityId: DEMO.oppId,
      gate: "screening",
      decision: "hold",
      rationale: "스크리닝 근거 자료가 부족해 시장 규모 근거를 보완한 뒤 다시 판단하기로 함",
      missing: ["시장 규모 근거 보완"],
    });
    step({
      entityType: T,
      entityId: DEMO.oppId,
      gate: "screening",
      decision: "go",
      rationale: "시장 규모 근거가 보완되었고 전략 적합성이 확인되어 사전 타당성 단계로 진행함",
    });
    step({
      entityType: T,
      entityId: DEMO.oppId,
      gate: "pre_fs",
      decision: "go",
      rationale: "사전 타당성 검토에서 인증 승계 쟁점과 목표 회사 후보가 정리되어 다음 단계로 진행함",
    });
    step({
      entityType: T,
      entityId: DEMO.oppId,
      gate: "target_screening",
      decision: "go",
      rationale: "후보 대상 스크리닝에서 유일한 생존 대상이 확인되어 본 타당성 검토로 진행함",
    });
    if (opts.stopAfterGate === "target_screening") return;
    // Project: the discount rate is human-confirmed before the fs GO; the six validators before the dd GO.
    contract.recordDemoWacc(db, DEMO.projectId, { subject: "target", subjectCompanyId: DEMO.companyId, clock });
    step({
      entityType: PRJ,
      entityId: DEMO.projectId,
      gate: "fs",
      decision: "go",
      rationale: "재무 타당성 검토에서 기본 시나리오의 수익성이 허들 수준을 넘어 DD 단계로 진행함",
      briefRecommended: "hold",
      divergence:
        "AI 권고는 보류였으나 확정된 할인율 기준 기본 시나리오가 허들을 넘고 DD로 위험을 추가 검증할 수 있어 진행함",
    });
    contract.recordDemoValidators(db, DEMO.projectId, clock);
    contract.recordHonestFeasibilityRows(db, DEMO.projectId, clock);
    contract.recordDemoWaiver(db, DEMO.projectId, DD_WORKSPACE_CHECKLISTS.commercial, clock);
    step({
      entityType: PRJ,
      entityId: DEMO.projectId,
      gate: "dd",
      decision: "hold",
      rationale: "법무 실사 보고서가 아직 도착하지 않아 결정을 보류하고 보고서를 받은 뒤 다시 판단함",
      missing: ["법무 DD 보고서"],
    });
    step({
      entityType: PRJ,
      entityId: DEMO.projectId,
      gate: "dd",
      decision: "go",
      rationale: "여섯 가지 M&A 검증이 모두 기록되었고 실사 결과가 허용 범위여서 투자심의 단계로 진행함",
    });
    if (opts.stopAfterGate === "dd") return;
    const entity = step({
      entityType: PRJ,
      entityId: DEMO.projectId,
      gate: "entity_ic",
      decision: "go",
      rationale: "법인 투자심의에서 사업계획과 위험 요인을 검토했고 그룹 심의 전 조건 이행을 전제로 승인함",
      conditions: [
        { text: "그룹 심의 전에 핵심 고객 계약의 지배구조 변경 조항 회신을 확보한다", clear_by: "group_ic" },
      ],
    });
    contract.countersign(
      db,
      DEMO.projectId,
      entity,
      contract.DEMO_ENTITY_REVIEWER,
      "법인 투자심의 결정과 근거를 확인했고 조건 이행을 전제로 승인함",
      clock,
    );
    contract.clearGroupIcConditions(db, DEMO.projectId, contract.DEMO_GROUP_REVIEWER, clock);
    const group = step({
      entityType: PRJ,
      entityId: DEMO.projectId,
      gate: "group_ic",
      decision: "go",
      rationale: "그룹 투자심의에서 전체 포트폴리오 적합성과 자금 구조를 확인했고 조건 이행이 끝나 승인함",
    });
    contract.countersign(
      db,
      DEMO.projectId,
      group,
      contract.DEMO_GROUP_REVIEWER,
      "그룹 투자심의 결정과 조건 이행 기록을 확인하고 승인함",
      clock,
    );
    // KILL path (learning capture): a second demo opportunity stopped at screening.
    contract.seedKilledOpportunity(db, `${P}-killed-opportunity`, "S1-S12 데모: 중단된 후보 기회", clock);
    step({
      entityType: T,
      entityId: `${P}-killed-opportunity`,
      gate: "screening",
      decision: "kill",
      rationale: "시장 규모가 최소 기준에 못 미치고 진입 근거가 없어 이 기회는 중단함",
      learning:
        "시장 규모 추정에 하위 시장 합산만 사용해 과대 평가했다. 다음 스크리닝에서는 근거 출처가 둘 이상인 값만 사용한다.",
    });
  });
}

// ── Greenfield twin (2026-10-10) — S1→S12 with the track-appropriate stages ──
// Same lifecycle shape as the brownfield seed, but through the greenfield
// branch: S4 routes to 자체 진출, S5 carries the entry-strategy evidence
// (NO S6/S7 target axis), S8 runs the REAL generator (project-level,
// market-capture anchor — no DART company anchor, no acquisition pricing),
// S11 records the 설립 실행 5단계 instead of the brownfield PMI kickoff,
// and the gate set drops target_screening (brownfield-only).

type GreenfieldIds = {
  prefix: string;
  industryId: string;
  companyId: string;
  oppId: string;
  projectId: string;
  analysisId: string;
  versionId: string;
  routeId: string;
  assessmentId: string;
  adoptionRunId: string;
  runId: string;
  structureId: string;
};

function greenfieldIds(prefix = "demo-gf"): GreenfieldIds {
  return {
    prefix,
    industryId: `${prefix}-industry`,
    companyId: `${prefix}-company`,
    oppId: `${prefix}-opportunity`,
    projectId: `${prefix}-project`,
    analysisId: `${prefix}-analysis`,
    versionId: `${prefix}-analysis-v1`,
    routeId: `${prefix}-route`,
    assessmentId: `${prefix}-assessment`,
    adoptionRunId: `${prefix}-adoption-run`,
    runId: `${prefix}-run`,
    structureId: `${prefix}-structure`,
  };
}

/** Full SizingMatrix — the S1 report UI dereferences every field below
 *  (the E2E greenfield fixture's compact payload is NOT enough for the demo). */
const GF_MATRIX: SizingMatrix = {
  industryLabel: "S1-S12 데모 신설 산업 (데모 데이터)",
  provenance: "llm-estimate",
  synthesized: true,
  primarySource: {
    label: "데모 앵커 (실제 출처 아님)",
    url: "https://example.com/demo-source",
    origin: "pool",
    raw: { sizeB: 0.8, year: 2026, sourceType: "generic_web" },
    toAnchor2026: { anchorTotal: 0.8, method: "same_year", factor: 1 },
    rankKeys: {
      recordedReference: 1,
      consensusTier: 0,
      periodDistance: 0,
      definitionFit: "unassessable_small_pool",
      publicationTier: 4,
      identityOrder: 0,
    },
    definitionFitMethod: "demo_seed",
  },
  anchor: {
    sources: [
      {
        label: "데모 앵커 (실제 출처 아님)",
        estimate: 0.8,
        status: "consensus",
        note: ["demo seed — not a real estimate"],
      },
    ],
    total: 0.8,
  },
  segments: [
    { code: "demo_gf_core", label: "핵심 수요처 (데모)" },
    { code: "demo_gf_service", label: "연계 서비스 (데모)" },
  ],
  regions: [
    {
      code: "KR",
      label: "한국 (데모)",
      weight: 70,
      mix: { demo_gf_core: 75, demo_gf_service: 25 },
      adjustment: "demo seed",
    },
    {
      code: "ROW",
      label: "기타 지역 (데모)",
      weight: 30,
      mix: { demo_gf_core: 65, demo_gf_service: 35 },
      adjustment: "demo seed",
    },
  ],
  baseline2026: {
    KR: { demo_gf_core: 0.35, demo_gf_service: 0.15 },
    ROW: { demo_gf_core: 0.15, demo_gf_service: 0.05 },
  },
  cagrBase: { KR: { demo_gf_core: 0.2, demo_gf_service: 0.16 }, ROW: { demo_gf_core: 0.18, demo_gf_service: 0.14 } },
  chainGrade: { grade: "B", statisticalHops: 0, note: "demo seed: no statistical hop, llm-estimate source cap" },
  chainDirection: {
    position: "upstream",
    note: "demo seed",
    relatedIndustries: [{ relation: "후방", name: "데모 소재 산업" }],
  },
  qualitative: { opportunityFactors: ["데모 기회 요인 — 신규 수요"], riskFactors: ["데모 위험 요인 — 진입 지연"] },
  consistency: { bottomUpCagr: 18, topDownCagr: 17, tolerance: "demo seed" }, // percent; >=15 reads as high growth in the route advisory
  crossValidation: [],
  limitations: ["데모 시드 데이터 — 실제 시장 분석이 아닙니다."],
  competitive: {
    structure: "데모 경쟁 구조 — 분산 (실제 데이터 아님)",
    players: [
      { name: "데모 경쟁사 A", tier: "leader", note: "demo seed" },
      { name: "데모 경쟁사 B", tier: "challenger", note: "demo seed" },
    ],
  },
};

export async function seedGreenfieldS1ToS12Demo(
  dbPath?: string,
  opts: SeedOptions = {},
): Promise<{ opportunityId: string; projectId: string }> {
  const humanDecisions = opts.humanDecisions ?? true;
  const contractOn = humanDecisions && (opts.gateDecisions ?? true);
  const P = opts.idPrefix ?? "demo-gf";
  const GF = greenfieldIds(P);
  const projectNo = P === "demo-gf" ? "DEMO-GF" : P.toUpperCase();
  const ksicCode = P === "demo-gf" ? "DEMO-GF" : P.toUpperCase();
  let stoppedAtS4 = false;
  let stoppedAtS5 = false;
  runMigrations(dbPath);
  const db = getDb(dbPath);
  const now = nowIso();
  const actor = "demo-seed";

  db.transaction(() => {
    db.run(
      `INSERT OR IGNORE INTO md_industry (id, ksic_code, name_ko, name_en, created_at, pinned)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [GF.industryId, ksicCode, "S1-S12 데모 신설 산업", "S1-S12 Demo Greenfield Industry", now],
    );
    db.run(
      `INSERT OR IGNORE INTO md_company (id, dart_corp_code, name_ko, name_en, created_at)
       VALUES (?, NULL, ?, ?, ?)`,
      [GF.companyId, "S1-S12 데모 신설 법인", "S1-S12 Demo NewCo", now],
    );
    db.run(
      `INSERT OR IGNORE INTO market_sizing_analysis
       (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at)
       VALUES (?, ?, 'completed', 6, '${P}', ?, ?, ?)`,
      [GF.analysisId, GF.industryId, actor, now, now],
    );
    db.run(
      `INSERT OR IGNORE INTO market_sizing_version
       (id, analysis_id, version_no, payload, changelog, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis)
       VALUES (?, ?, 1, ?, 'S1-S12 greenfield demo market sizing baseline', ?, ?, 'B', 0, 'demo seed: no statistical hop, llm-estimate source cap')`,
      [GF.versionId, GF.analysisId, json({ matrix: GF_MATRIX }), actor, now],
    );

    db.run(
      `INSERT OR IGNORE INTO opportunity
       (id, project_id, name, market_scope, value_chain_node, market_size_krw_m, growth_rate,
        attractiveness_score, synergy_score, status, rationale, decided_by, decided_at, created_by, created_at,
        capability_gap_json, synergy_rationale, synergy_score_confirmed_at, synergy_score_confirmed_by, industry_id,
        sizing_version_id)
       VALUES (?, ?, ?, ?, ?, 1080000, 0.18, 75, 55, 'selected', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        GF.oppId,
        null,
        "S1-S12 데모 Greenfield 기회",
        "S1-S12 데모 신설 산업",
        "직접 진출 밸류체인 노드 (신설)",
        "시장 성장·자체 역량 조합에서 직접 진출 기회가 명확함",
        actor,
        now,
        actor,
        now,
        json({
          rows: [
            {
              capability: "핵심 생산 설비 운영",
              source: "manual",
              held: { status: "none" },
              mitigation: "신규 채용 + 설비 도입",
            },
            {
              capability: "품질 인증 체계",
              source: "manual",
              held: { status: "partial" },
              mitigation: "Build — 내재화",
            },
          ],
        }),
        "자사 생산·품질 역량과의 시너지를 사람이 확정한 데모 근거 (ADR-0192)",
        now,
        actor,
        GF.industryId,
        GF.versionId,
      ],
    );
    writeTargetScope(db, GF.oppId, { regions: ["KR"], segments: ["demo_core"], unit_basis: "usd_m_year" }, actor, now);

    db.run(
      `INSERT OR IGNORE INTO md_project
       (id, project_no, created_at, current_stage_gate, company_id, origin, source_opportunity_id, track,
        project_name, charter_json, charter_confirmed_at, status, subject_company_rationale, establishment_mode)
       VALUES (?, ?, ?, 'group_ic', ?, 'internal', ?, 'greenfield', ?, ?, ?, 'open', ?, 'new_entity')`,
      [
        GF.projectId,
        projectNo,
        now,
        GF.companyId,
        GF.oppId,
        "S1-S12 데모 Greenfield 프로젝트",
        json({
          milestones: ["법인 설립", "설비 가동", "흑자 전환"],
          owner: actor,
          note: "S1-S12 greenfield demo charter baseline",
        }),
        now,
        "자체 역량 격차를 Build/Hire로 해소해 직접 진출",
      ],
    );
    db.run("UPDATE opportunity SET project_id = ?, promoted_at = COALESCE(promoted_at, ?) WHERE id = ?", [
      GF.projectId,
      now,
      GF.oppId,
    ]);
    seedSynergyAnalysis(db, `${P}-synergy`, GF.oppId, "S1-S12 데모 Greenfield 기회", 55, now, actor);
    if (opts.checkpoint === "S4") {
      stoppedAtS4 = true;
      return;
    }
    seedStageSla(db, now, actor);

    db.run(
      `INSERT OR IGNORE INTO route_decision
       (id, opportunity_id, project_id, track, sub_track, rationale, alternatives_considered, decided_by, decided_at,
        intent, total_score, status, updated_at, is_current)
       VALUES (?, ?, ?, 'greenfield', NULL, ?, ?, ?, ?, 'integration', 13, 'final', ?, 1)`,
      [
        GF.routeId,
        GF.oppId,
        GF.projectId,
        "통제력과 내재화가 핵심이므로 자체 신설(Greenfield)로 진행",
        "M&A/JV 검토 후 통제력·역량 내재화 측면에서 후순위",
        actor,
        now,
        now,
      ],
    );
    for (const [idx, criterion] of [
      "control_need",
      "capability_criticality",
      "market_uncertainty",
      "integration_capacity",
      "speed_to_capability",
    ].entries()) {
      db.run(
        `INSERT OR IGNORE INTO route_decision_score
         (id, decision_id, intent, criterion, score, evidence_note, created_at)
         VALUES (?, ?, 'integration', ?, ?, ?, ?)`,
        [
          `${P}-route-score-${criterion}`,
          GF.routeId,
          criterion,
          idx === 3 ? 2 : 3,
          "S1-S12 greenfield demo route scoring evidence",
          now,
        ],
      );
    }

    seedDealShapeVerdicts(
      db,
      `${P}-dealshape`,
      GF.oppId,
      [
        {
          shape: "spv",
          intent: "integration",
          viable: 1,
          rationale: "S1-S12 greenfield demo: 신설 SPV가 통제력과 내재화 기준을 충족",
        },
      ],
      now,
      actor,
    );

    if (opts.checkpoint === "S5") {
      stoppedAtS5 = true;
      return;
    }

    // S5 — 역량 격차 평가 + 진출전략 (greenfield 전용 단계의 필수 산출물).
    db.run(
      `INSERT OR IGNORE INTO greenfield_assessment
       (id, opportunity_id, entry_strategy, alternatives_considered, rationale, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        GF.assessmentId,
        GF.oppId,
        "신설 법인 설립 + 설비 투자 후 단계적 가동 (Build + Hire)",
        "JV·M&A 대안 검토 후 통제력·내재화 우선으로 제외",
        "S1-S12 greenfield demo 진출전략 — 격차는 채용·내재화로 해소",
        actor,
        now,
        now,
      ],
    );

    db.run(
      `INSERT OR IGNORE INTO project_classification
       (project_id, sensitivity, mnpi_flag, wall_group, classified_by, classified_at)
       VALUES (?, 'internal', 0, NULL, ?, ?)`,
      [GF.projectId, actor, now],
    );
    // The execution-baseline confirmation (ADR-0161) is a PROJECT-LEAD-only
    // human act — the demo lead doubles as the confirming person below.
    db.run(
      `INSERT OR IGNORE INTO project_member
       (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis)
       VALUES (?, 'admin', 'lead', ?, ?, 'S1-S12 greenfield demo owner')`,
      [GF.projectId, actor, now],
    );

    // S9 — greenfield sub_track은 없으므로 표준 DD만 (SUB_TRACK_DD_CHECKLISTS 미적용).
    db.run(
      `INSERT OR IGNORE INTO project_checklist_item_custom
       (id, project_id, domain, item_label, rationale, source_reliability, proposed_by_agent, status, approved_by, approved_at, created_at)
       VALUES ('${P}-dd-custom', ?, 'technical', 'S1-S12 greenfield demo DD required item', 'Demo DD coverage', 'C', ?, 'approved', ?, ?, ?)`,
      [GF.projectId, actor, actor, now, now],
    );
    const gfCustomState = db.run(
      `INSERT OR IGNORE INTO project_checklist_item_state
       (id, project_id, checklist_id, item_id, status, note, evidence_ref, assessed_by, assessed_at)
       VALUES ('${P}-dd-state', ?, 'custom:technical', '${P}-dd-custom', 'pass', 'Demo DD completed', 'demo:gf-dd', ?, ?)`,
      [GF.projectId, actor, now],
    );
    if (gfCustomState.changes > 0) {
      appendAudit(db, {
        actor,
        action: "dd_checklist_state.record",
        target: `${GF.projectId}:custom:technical:demo-gf-dd-custom`,
        now,
      });
    }
    // ADR-0187 P5 (M14): one optional technical item fails with its reason, one optional HR item is not applicable with a note.
    const gfNonPass = humanDecisions
      ? nonPassDdRows(DD_WORKSPACE_CHECKLISTS.technical, DD_WORKSPACE_CHECKLISTS.hr)
      : new Map<string, NonPassRow>();
    for (const checklistId of Object.values(DD_WORKSPACE_CHECKLISTS)) {
      for (const item of getChecklistItems(checklistId) ?? []) {
        const np = gfNonPass.get(`${checklistId}:${item.id}`);
        const inserted = db.run(
          `INSERT OR IGNORE INTO project_checklist_item_state
           (id, project_id, checklist_id, item_id, status, note, assessed_by, assessed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `${P}-dd-${checklistId}-${item.id}`,
            GF.projectId,
            checklistId,
            item.id,
            np?.status ?? "pass",
            np?.note ?? "Demo DD completed",
            actor,
            now,
          ],
        );
        if (inserted.changes > 0) {
          appendAudit(db, {
            actor,
            action: "dd_checklist_state.record",
            target: `${GF.projectId}:${checklistId}:${item.id}`,
            now,
          });
        }
      }
    }

    // S10 — 투자 구조·자금조달 (greenfield: 자산 중심 build).
    db.run(
      `INSERT OR IGNORE INTO run (id, project_id, label, input_hash, created_by, created_at)
       VALUES (?, ?, 'S1-S12 greenfield demo scorecard run', '${P}-input-hash', ?, ?)`,
      [GF.runId, GF.projectId, actor, now],
    );
    seedSiteAnnouncementEvidence(db, now, actor, GF);
    db.run(
      `INSERT OR IGNORE INTO deal_structure_hypothesis
       (id, project_id, run_id, asset_or_stock, stake_type, instrument_mix, vehicle, commercialization_path,
        tax_structure_note, liability_isolation_note, financing_leverage_note, exit_structure_note,
        four_axis_review_completed, hypothesized_by, hypothesized_at, rationale)
       VALUES (?, ?, ?, 'asset', 'full', 'primary', 'direct', 'build', ?, ?, ?, ?, 1, ?, ?, ?)`,
      [
        GF.structureId,
        GF.projectId,
        GF.runId,
        "신설 법인 세무 검토 완료",
        "신설 법인 자체로 책임 격리",
        "자기자본 중심 — 초기 부담 최소화",
        "단계적 증설 확장 (exit 아님)",
        actor,
        now,
        "S10 four-axis greenfield demo structure completed",
      ],
    );
    for (const [id, kind, name, amount] of [
      ["equity", "source", "Equity contribution", 9000],
      ["debt", "source", "Facility loan", 3000],
      ["plant", "use", "Plant & equipment", 10000],
      ["wc", "use", "Working capital", 2000],
    ] as const) {
      db.run(
        `INSERT OR IGNORE INTO financing_sources_uses
         (id, project_id, kind, name, amount_krw_m, note, created_by, created_at, evidence_kind, evidence_ref)
         VALUES (?, ?, ?, ?, ?, 'S1-S12 greenfield demo balanced plan', ?, ?, ?, ?)`,
        [
          `${P}-fin-${id}`,
          GF.projectId,
          kind,
          name,
          amount,
          actor,
          now,
          kind === "source" ? (id === "debt" ? "term_sheet" : "internal_approval") : null,
          kind === "source" ? `demo-evidence/${id}` : null,
        ],
      );
    }

    // S11 — greenfield 실행은 설립 5단계 (entity-establishment-execution,
    // ADR-0085). 완료확인(5단계)은 1~4 완료 후에만 유효한 순서로 기록.
    for (const stepNo of [1, 2, 3, 4, 5]) {
      db.run(
        `INSERT OR IGNORE INTO entity_establishment_step
         (id, opportunity_id, project_id, step_no, status, origin, checklist_item, evidence_url, note, owner, updated_at)
         VALUES (?, ?, ?, ?, 'done', 'internal', NULL, NULL, ?, ?, ?)`,
        [
          `${P}-est-${stepNo}`,
          GF.oppId,
          GF.projectId,
          stepNo,
          `S1-S12 greenfield demo 설립 ${stepNo}/5 완료`,
          actor,
          now,
        ],
      );
    }

    // T-20261022-042 — S12 milestone register (predicate-optional demo
    // surface): the charter's promised milestones, 법인 설립 marked done to
    // match the 5/5 establishment record above. Manual source only — the
    // execution-baseline import path (source='execution_baseline') stays the
    // sanctioned writer for baseline-derived rows.
    for (const [id, title, category, dueDate, doneAt, notes] of [
      [
        `${P}-milestone-establish`,
        "법인 설립 완료 (데모)",
        "custom",
        "2027-03-31",
        now,
        "S1-S12 greenfield 데모 차터 마일스톤 — 설립 5단계 완료와 연동",
      ],
      [`${P}-milestone-plant`, "설비 가동 (데모)", "capex", "2027-09-30", null, "S1-S12 greenfield 데모 차터 마일스톤"],
      [
        `${P}-milestone-breakeven`,
        "흑자 전환 (데모)",
        "custom",
        "2028-06-30",
        null,
        "S1-S12 greenfield 데모 차터 마일스톤",
      ],
    ] as const) {
      db.run(
        `INSERT OR IGNORE INTO project_milestone (id, project_id, title, category, due_date, owner, source, done_at, notes, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, 'admin', 'manual', ?, ?, ?, ?)`,
        [id, GF.projectId, title, category, dueDate, doneAt, notes, actor, now],
      );
    }

    // Gate decisions: recorded after the S8 generation below through the ADR-0186 contract (seedGreenfieldGateContract).

    const cycle = currentReviewCycle();
    // S12 venture scorecard is NOT raw-inserted here: the sanctioned write path is
    // recordGreenfieldScorecardFromRequest (the POST post-management/scorecard
    // service, greenfield-only) — recorded after the S8 block below.
    if (humanDecisions)
      db.run(
        `INSERT OR IGNORE INTO venture_transition_decision
         (id, run_id, project_id, review_cycle, decision, decided_by, decided_at, rationale, learning_capture, core_handoff, created_at)
       VALUES (?, ?, ?, ?, 'graduate_to_core', 'venture-portfolio-ic', ?, ?, ?, ?, ?)`,
        [
          `${P}-transition`,
          GF.runId,
          GF.projectId,
          cycle,
          now,
          "S1-S12 greenfield demo — 핵심사업 인계: 설립 법인을 사업부 운영으로 이관한다",
          null,
          "핵심사업 인계: 설립 법인을 사업부 운영으로 이관한다 (ADR-0151 core_handoff)",
          now,
        ],
      );
  })();

  if (stoppedAtS4) return { opportunityId: GF.oppId, projectId: GF.projectId };
  if (stoppedAtS5) {
    if (contractOn) seedGreenfieldGateContract(db, GF, { stopAfterGate: "screening" });
    return { opportunityId: GF.oppId, projectId: GF.projectId };
  }

  // S8 — run the REAL generator (greenfield path: project-level subjects,
  // market-capture anchor, no target axis). Guarded for idempotency: only
  // when the project has no cases yet, so re-running the seed against a
  // persistent DB does not stack models.
  const existing = db.query("SELECT id FROM business_case_model WHERE project_id = ? LIMIT 1").get(GF.projectId);
  if (!existing) {
    const { generateBusinessCases } = await import("../../app/web-next/lib/business-case-generator.ts");
    // source must satisfy the process_run CHECK ('web'|'claude-desktop'|'cli'|
    // 'system'|'agent'|'human') — a seed-driven run is 'system'.
    const result = await generateBusinessCases(GF.projectId, { actor, source: "system" });
    if (result.status !== "done") throw new Error(`greenfield demo S8 generation failed (run ${result.processRunId})`);
    const adopted = db
      .query(
        `SELECT m.id FROM business_case_model m
         WHERE m.project_id = ? AND COALESCE(m.variant, 'market_forward') = 'market_forward' AND m.target_id IS NULL
         ORDER BY m.created_at ASC LIMIT 1`,
      )
      .get(GF.projectId) as { id: string } | undefined;
    if (adopted) {
      db.run(
        `INSERT OR IGNORE INTO process_run
         (id, entity_type, entity_id, project_id, spec_version, stage, status, source, started_by, started_at, finished_at, meta_json)
         VALUES (?, 'project', ?, ?, '${P}', 's8_case_adopt', 'done', 'human', ?, ?, ?, ?)`,
        [GF.adoptionRunId, GF.projectId, GF.projectId, actor, now, now, json({ model_id: adopted.id })],
      );

      // ADR-0187 P3 (M1): the S10 plan's uses reconcile to the adopted case investment
      // (capex total, +/-5%). The generated case fixes that total, so the demo plan is
      // re-cut to it once, keeping sources = uses (rows seeded above, same ids).
      const { adoptedCaseCapex } = await import("../../app/web-next/lib/greenfield-execution.ts");
      const investment = adoptedCaseCapex(GF.projectId, db).total;
      if (investment !== null && investment > 0) {
        const r3 = (n: number) => Math.round(n * 1000) / 1000;
        const plant = r3(investment * 0.8);
        const equity = r3(investment * 0.75);
        for (const [id, amount] of [
          ["plant", plant],
          ["wc", r3(investment - plant)],
          ["equity", equity],
          ["debt", r3(investment - equity)],
        ] as const) {
          db.run("UPDATE financing_sources_uses SET amount_krw_m = ? WHERE id = ?", [amount, `${P}-fin-${id}`]);
        }
      }
    }
  }

  const gfStopAfterGate = opts.checkpoint === "S8" ? "pre_fs" : opts.checkpoint === "S11" ? "dd" : undefined;
  if (contractOn) seedGreenfieldGateContract(db, GF, { stopAfterGate: gfStopAfterGate });

  if (humanDecisions && opts.checkpoint !== "S8") {
    // ── S12 — record the venture scorecard through the ONLY sanctioned write
    // path (the POST post-management/scorecard service, greenfield-only).
    const geo = await import("../../app/web-next/lib/greenfield-execution.ts");
    const cycle = currentReviewCycle();
    const alreadyRecorded = db
      .query("SELECT 1 FROM venture_scorecard WHERE project_id = ? AND review_cycle = ? LIMIT 1")
      .get(GF.projectId, cycle);
    if (!alreadyRecorded) {
      const sc = geo.recordGreenfieldScorecardFromRequest(
        {
          projectId: GF.projectId,
          actor: "admin", // human lead (AGENT_KEYS fail-closed)
          now,
          body: {
            review_cycle: cycle,
            measures: [
              {
                measure_key: "revenue_vs_case",
                target_value: 100,
                value: 105,
                status: "on_target",
                evidence_ref: "src:demo-gf",
              },
              {
                measure_key: "headcount_vs_plan",
                target_value: 10,
                value: 11,
                status: "on_target",
                evidence_ref: "src:demo-gf",
              },
            ],
          },
        },
        db,
      );
      if (!sc.ok) throw new Error(`greenfield demo S12 scorecard failed (${sc.code}): ${sc.message}`);
    }

    // ── S11 — greenfield execution baseline (ADR-0161): record the entries and
    // confirm them through the same service functions the execution-baseline
    // route uses (recordBaselineEntries + confirmExecutionBaseline). Idempotent:
    // an already-confirmed baseline is never re-recorded (a fresh entries row
    // would supersede the confirmation).
    if (!geo.latestConfirmedBaseline(GF.projectId, db)) {
      // ADR-0187 P5 (M14, H11): site assessment plus pre-IC permit / incentive candidates (stage_captured S5 / S8) exist
      // BEFORE the baseline; the S11 baseline below adopts them by id instead of re-entering them.
      const pre = await import("../../app/web-next/lib/pre-ic-capture.ts");
      seedGreenfieldEvidence(db, pre, now, GF);
      const recorded = geo.recordBaselineEntries(
        {
          projectId: GF.projectId,
          actor: "admin", // record: any person; confirm below: project lead only
          now,
          entries: {
            permit_milestones: [],
            certification_milestones: [
              {
                name: "ISO 9001 품질경영 인증 (데모)",
                issuer: "데모 인증기관",
                target_date: "2027-06-30",
                gates_ref: null,
                certification_id: null,
              },
            ],
            hiring_plan: [
              { role_family: "생산운영", quarter: "2027-Q1", headcount: 12 },
              { role_family: "품질관리", quarter: "2027-Q2", headcount: 4 },
            ],
            kpi_targets: [{ metric_key: "revenue_vs_case", target_value: 100, unit: "ratio", due: "2027-Q4" }],
            incentive_obligations: [],
          },
        },
        db,
      );
      if (!recorded.ok)
        throw new Error(`greenfield demo execution baseline entries failed (${recorded.code}): ${recorded.message}`);
      const caps = pre.listPreIcCaptures(GF.projectId, db);
      if (caps.permits.length || caps.incentives.length) {
        const adopted = pre.adoptPreIcCaptures(
          {
            projectId: GF.projectId,
            permitTargetDates: Object.fromEntries(caps.permits.map((p) => [p.id, "2027-04-30"])),
            actor: "admin",
            now,
          },
          db,
        );
        if (!adopted.ok)
          throw new Error(`greenfield demo pre-IC adoption failed (${adopted.code}): ${adopted.message}`);
      }
      // A confirmation must acknowledge every open reconciliation finding (R3) —
      // the demo carries no capex tranches, so the findings (if any) are the
      // tranche-comparison notes a human would judge.
      const findings = geo.trancheReconciliation(GF.projectId, db).findings;
      const confirmed = geo.confirmExecutionBaseline(
        {
          projectId: GF.projectId,
          actor: "admin", // project lead (see project_member above)
          now,
          rationale:
            "S1-S12 greenfield demo — 설립 실행 기준선(트랜치·인증·채용·KPI)을 프로젝트 lead가 확인했다 (데모 시드).",
          acknowledgedFindings: findings.map((f) => ({
            code: f.code,
            rationale: "S1-S12 greenfield demo — 데모 시드에서 인지한 대조 결과이다.",
          })),
        },
        db,
      );
      if (!confirmed.ok)
        throw new Error(`greenfield demo execution baseline confirm failed (${confirmed.code}): ${confirmed.message}`);
    }
  }

  return { opportunityId: GF.oppId, projectId: GF.projectId };
}

/**
 * ADR-0194 item B: the demo's point-in-time evidence for kill criterion #5 - a recorded public announcement and a reviewed
 * infra.plan_finalized = 'yes' whose effective_on (the finalized plan document's date) is BEFORE the announcement, so the
 * criterion reads clean at fs. Dates are relative to the seed clock (past dates only, B-2). The assertion is recorded by the
 * demo actor and reviewed by the project lead (reviewer differs from asserter). Idempotent: fixed ids, INSERT OR IGNORE.
 */
function seedSiteAnnouncementEvidence(
  db: ReturnType<typeof getDb>,
  now: string,
  actor: string,
  GF: GreenfieldIds,
): void {
  const P = GF.prefix;
  const dayOffset = (days: number) => new Date(Date.parse(now) - days * 86_400_000).toISOString().slice(0, 10);
  const announcedOn = dayOffset(60);
  const planEffectiveOn = dayOffset(90);
  const a = db.run(
    `INSERT OR IGNORE INTO site_announcement (id, project_id, site_id, announced_on, announcement_kind, evidence_ref, recorded_by, recorded_at, superseded_by)
     VALUES (?, ?, NULL, ?, 'public_announcement', 'doc:${P}-site-announcement', ?, ?, NULL)`,
    [`${P}-site-announcement`, GF.projectId, announcedOn, actor, now],
  );
  if (a.changes > 0)
    appendAudit(db, {
      actor,
      action: "project.site_announcement.record",
      target: `${GF.projectId}:public_announcement:${P}-site-announcement announced_on=${announcedOn}`,
      now,
    });
  const p = db.run(
    `INSERT OR IGNORE INTO dimension_input
     (id, run_id, project_id, var_key, value_kind, value_text, value_num, unit, evidence_ref, asserted_by, reviewed_by, rationale, observed_at, effective_on, superseded_by)
     VALUES (?, ?, ?, 'infra.plan_finalized', 'text', 'yes', NULL, NULL, 'doc:${P}-infra-plan', ?, 'admin', ?, ?, ?, NULL)`,
    [
      `${P}-infra-plan-finalized`,
      GF.runId,
      GF.projectId,
      actor,
      "S1-S12 greenfield demo: 전력·용수 인프라 계획이 부지 발표 이전에 확정됨 (데모)",
      now,
      planEffectiveOn,
    ],
  );
  if (p.changes > 0) {
    appendAudit(db, { actor, action: "dimension_input_asserted", target: `${GF.projectId}:infra.plan_finalized`, now });
    appendAudit(db, {
      actor: "admin",
      action: "dimension_input_reviewed",
      target: `${GF.projectId}:infra.plan_finalized:${P}-infra-plan-finalized`,
      now,
    });
  }
}

/**
 * ADR-0187 P5 (M14 residual, H11): the greenfield site / permit / incentive evidence. The site rows follow the
 * POST /api/projects/[id]/sites shape (no service function exists; the route inserts directly) and are audited the same way;
 * the permit and incentive candidates go through the P4 capture service (lib/pre-ic-capture.ts) - the same functions the
 * pre-ic-captures route calls - so they carry stage_captured / captured_by / captured_at and the incentive carries its
 * clawback terms. Idempotent: every row is looked up by its natural key first.
 */
function seedGreenfieldEvidence(
  db: ReturnType<typeof getDb>,
  pre: typeof import("../../app/web-next/lib/pre-ic-capture.ts"),
  now: string,
  GF: GreenfieldIds,
): void {
  const P = GF.prefix;
  const sites = [
    {
      id: `${P}-site-1`,
      name: "S1-S12 데모 후보 부지 A (데모)",
      infra: 4,
      logistics: 4,
      labor: 3,
      lead: 180,
      capex: 1200,
      total: 78,
      rank: 1,
      note: "데모: 산업단지 내 분양 부지 — 인프라 선정비",
    },
    {
      id: `${P}-site-2`,
      name: "S1-S12 데모 후보 부지 B (데모)",
      infra: 3,
      logistics: 3,
      labor: 4,
      lead: 270,
      capex: 1800,
      total: 66,
      rank: 2,
      note: "데모: 개별 입지 — 인프라 신규 투자 필요",
    },
  ];
  for (const t of sites) {
    const r = db.run(
      `INSERT OR IGNORE INTO site (id, project_id, name, region_code, infra_score, logistics_score, labor_score, permit_lead_time_days, infra_capex, total_score, rank, note, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        t.id,
        GF.projectId,
        t.name,
        "KR",
        t.infra,
        t.logistics,
        t.labor,
        t.lead,
        t.capex,
        t.total,
        t.rank,
        t.note,
        "demo-seed",
        now,
        now,
      ],
    );
    if (r.changes > 0)
      appendAudit(db, { actor: "demo-seed", action: "site.create", target: `${GF.projectId}:${t.id}`, now });
  }
  const has = (table: "permit" | "incentive", col: "name" | "program_name", value: string) =>
    !!db
      .query(`SELECT 1 FROM ${table} WHERE project_id = ? AND ${col} = ? AND stage_captured IS NOT NULL`)
      .get(GF.projectId, value);
  const permits: Array<{ stage: "S5" | "S8"; name: string; agency: string; days: number }> = [
    { stage: "S5", name: "환경영향 사전 협의 (데모)", agency: "데모 지방환경청", days: 45 },
    { stage: "S8", name: "산업단지 입주 계약 및 공장설립 승인 (데모)", agency: "데모 산업단지관리공단", days: 60 },
  ];
  for (const p of permits) {
    if (has("permit", "name", p.name)) continue;
    const r = pre.capturePermitCandidate(
      {
        projectId: GF.projectId,
        stage: p.stage,
        name: p.name,
        agency: p.agency,
        statutory_days: p.days,
        actor: "demo-seed",
        now,
      },
      db,
    );
    if (!r.ok) throw new Error(`greenfield demo permit capture failed (${r.code}): ${r.message}`);
  }
  const program = "지방투자 보조금 (데모)";
  if (!has("incentive", "program_name", program)) {
    const r = pre.captureIncentiveCandidate(
      {
        projectId: GF.projectId,
        stage: "S8",
        program_name: program,
        type: "subsidy",
        grantor: "데모 지방자치단체",
        npv_value: 1500,
        clawback_rule: "수령 후 5년 이내 가동 중단·이전 시 보조금 전액 환수 (데모 조건, 실제 약정 아님)",
        application_deadline: "2027-03-31",
        construction_deadline: "2028-06-30",
        evidence_ref: "src:demo-gf",
        actor: "demo-seed",
        now,
      },
      db,
    );
    if (!r.ok) throw new Error(`greenfield demo incentive capture failed (${r.code}): ${r.message}`);
  }
}

/** ADR-0186 O-5: the greenfield demo ladder through the gate contract (confirmed WACC, snapshots, two countersigns, a cleared condition). */
function seedGreenfieldGateContract(
  db: ReturnType<typeof getDb>,
  GF: GreenfieldIds,
  opts: { stopAfterGate?: "screening" | "pre_fs" | "dd" } = {},
): void {
  const P = GF.prefix;
  const clock = contract.makeClock();
  contract.withEnforcedContract(() => {
    contract.ensureDemoReviewers(db, clock());
    const T = "opportunity" as const;
    const PRJ = "project" as const;
    const step = (s: Parameters<typeof contract.recordStep>[1]) => contract.recordStep(db, s, clock);
    step({
      entityType: T,
      entityId: GF.oppId,
      gate: "screening",
      decision: "go",
      rationale: "신설 후보 기회의 시장 규모와 전략 적합성이 확인되어 사전 타당성 단계로 진행함",
    });
    if (opts.stopAfterGate === "screening") return;
    step({
      entityType: T,
      entityId: GF.oppId,
      gate: "pre_fs",
      decision: "go",
      rationale: "사전 타당성 검토에서 진입 전략과 역량 격차 해소 방안이 정리되어 본 타당성 검토로 진행함",
    });
    if (opts.stopAfterGate === "pre_fs") return;
    contract.recordDemoWacc(db, GF.projectId, { subject: "project_newco", subjectCompanyId: null, clock });
    // ADR-0193 14.1: zero_site_clears_infrastructure_minimums is carried from Screening and re-evaluated at fs, the first
    // project gate; its source is site_candidate with a complete four-flag infrastructure assessment (a carried halt that is
    // still unassessed at fs hard-blocks the GO). One demo-labelled candidate that clears all four minimums.
    db.run(
      `INSERT OR IGNORE INTO site_candidate (id, project_id, name, region_code, wastewater_capacity_sufficient, power_capacity_sufficient, industrial_water_sufficient, logistics_access_sufficient, infrastructure_mitigation_documented)
       VALUES (?,?,?,?,1,1,1,1,0)`,
      [`${P}-site-candidate-1`, GF.projectId, "S1-S12 데모 후보 부지 A 인프라 평가 (데모)", "KR"],
    );
    // The entity_ic exit kill criterion (origin_classification_missing_at_entity_ic_exit) needs a live classification.
    contract.ensureDemoMembers(db, GF.projectId, clock());
    if (!db.query("SELECT 1 FROM project_case_classification WHERE project_id = ?").get(GF.projectId)) {
      db.run(
        "INSERT INTO project_case_classification (id, project_id, case_type, origin, technology_track, classified_by, classified_at, rationale) VALUES (?,?,?,?,?,?,?,?)",
        [
          ulid(),
          GF.projectId,
          "greenfield",
          "internal",
          "none",
          contract.DEMO_MAKER,
          clock(),
          "S1-S12 greenfield demo - 자체 신설(내부 기원)로 분류",
        ],
      );
    }
    step({
      entityType: PRJ,
      entityId: GF.projectId,
      gate: "fs",
      decision: "go",
      rationale: "재무 타당성 검토에서 기본 시나리오의 수익성이 확정된 허들을 넘어 DD 단계로 진행함",
    });
    step({
      entityType: PRJ,
      entityId: GF.projectId,
      gate: "dd",
      decision: "go",
      rationale: "실사 결과와 인허가 경로가 허용 범위여서 투자심의 단계로 진행함",
    });
    if (opts.stopAfterGate === "dd") return;
    const entity = step({
      entityType: PRJ,
      entityId: GF.projectId,
      gate: "entity_ic",
      decision: "go",
      rationale: "법인 투자심의에서 설립 계획과 위험 요인을 검토했고 그룹 심의 전 조건 이행을 전제로 승인함",
      conditions: [{ text: "그룹 심의 전에 부지 인허가 일정 확인서를 확보한다", clear_by: "group_ic" }],
    });
    contract.countersign(
      db,
      GF.projectId,
      entity,
      contract.DEMO_ENTITY_REVIEWER,
      "법인 투자심의 결정과 근거를 확인했고 조건 이행을 전제로 승인함",
      clock,
    );
    contract.clearGroupIcConditions(db, GF.projectId, contract.DEMO_GROUP_REVIEWER, clock);
    const group = step({
      entityType: PRJ,
      entityId: GF.projectId,
      gate: "group_ic",
      decision: "go",
      rationale: "그룹 투자심의에서 포트폴리오 적합성과 자금 구조를 확인했고 조건 이행이 끝나 승인함",
    });
    contract.countersign(
      db,
      GF.projectId,
      group,
      contract.DEMO_GROUP_REVIEWER,
      "그룹 투자심의 결정과 조건 이행 기록을 확인하고 승인함",
      clock,
    );
  });
}

/**
 * Record the Brown Field gate ladder after the seed transaction (training engine
 * path: committee sessions are convened between the seed and the gate contract
 * so the IC GOs see real project-scoped committee sessions). Checkpoint stops
 * mirror seedS1ToS12Demo's own contractOn path.
 */
export function seedS1ToS12GateContract(
  dbPath: string | undefined,
  opts: { idPrefix?: string; checkpoint?: "S4" | "S5" | "S8" | "S11" } = {},
): void {
  if (opts.checkpoint === "S4") return;
  const P = opts.idPrefix ?? "demo-s1-s12";
  const db = getDb(dbPath);
  const stopAfterGate = opts.checkpoint === "S8" ? "target_screening" : opts.checkpoint === "S11" ? "dd" : undefined;
  seedBrownfieldGateContract(db, brownfieldDemo(P), { stopAfterGate });
}

/** Green Field gate-contract twin for the training engine path (see seedS1ToS12GateContract). */
export function seedGreenfieldS1ToS12GateContract(
  dbPath: string | undefined,
  opts: { idPrefix?: string; checkpoint?: "S4" | "S5" | "S8" | "S11" } = {},
): void {
  if (opts.checkpoint === "S4") return;
  const P = opts.idPrefix ?? "demo-gf";
  const db = getDb(dbPath);
  const stopAfterGate =
    opts.checkpoint === "S5"
      ? "screening"
      : opts.checkpoint === "S8"
        ? "pre_fs"
        : opts.checkpoint === "S11"
          ? "dd"
          : undefined;
  seedGreenfieldGateContract(db, greenfieldIds(P), { stopAfterGate });
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const dbPath = argValue(argv, "--db-path");
  const allowLive = argv.includes("--allow-live");
  if (!dbPath && !allowLive) {
    console.error(
      "Refusing to seed the default live database. Pass --db-path <path> (e.g. a temp/test DB) or --allow-live to seed db/data/co-newbiz.sqlite explicitly.",
    );
    process.exit(1);
  }
  const bf = seedS1ToS12Demo(dbPath);
  console.log(`S1-S12 demo seed ready: opportunity=${bf.opportunityId}, project=${bf.projectId}`);
  const gf = await seedGreenfieldS1ToS12Demo(dbPath);
  console.log(`S1-S12 greenfield twin seed ready: opportunity=${gf.opportunityId}, project=${gf.projectId}`);
}
