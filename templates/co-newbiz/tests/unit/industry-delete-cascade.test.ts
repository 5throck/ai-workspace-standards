/**
 * DELETE /api/market-overview/industry/:industryId — expanded S1 industry
 * deletion cascade (design 2026-09-14, revision 2026-12-15).
 *
 * Covers:
 *  - an S1-only industry deletes with no hidden FK blocker;
 *  - an industry with unpromoted S2 opportunities (matched by industry_id OR
 *    legacy market_scope name) and transitive S2/S3 child rows, plus all
 *    industry-scoped S1 tables added after 2026-09-14, deletes 200, removes
 *    every child row, records cascade counts in audit_log, and leaves
 *    PRAGMA foreign_key_check empty;
 *  - a promoted project / confirmed downstream artifact using the S1 baseline
 *    fails closed with 409 industry_in_use and a usage list, without deleting
 *    any rows.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-industry-delete-cascade.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");

const NOW = "2026-12-15T00:00:00.000Z";

function run(sql: string, params: Array<string | number | null> = []) {
  db.run(sql, params as never);
}

function insertIndustry(id: string, nameKo: string) {
  run(
    "INSERT INTO md_industry (id, ksic_code, naics_code, isic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?,?,?)",
    [id, null, null, null, nameKo, nameKo, NOW],
  );
}

function insertAnalysis(id: string, industryId: string) {
  run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
    [id, industryId, "completed", 8, "1.1.0", "analyst1", NOW],
  );
}

function insertVersion(id: string, analysisId: string, versionNo: number) {
  run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
    [id, analysisId, versionNo, "{}", "analyst1", NOW],
  );
}

let analystCookie: string;

async function loginCookie(): Promise<string> {
  const res = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: "analyst1", password: testPassword("analyst-12345") }),
  });
  const setCookie = res.headers.getSetCookie()[0] ?? "";
  return setCookie.split(";")[0];
}

beforeAll(async () => {
  await createUser(db, {
    userId: "analyst1",
    role: "analyst",
    password: testPassword("analyst-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "analyst1", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  analystCookie = await loginCookie();
});

afterAll(async () => {
  resetDb();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
});

describe("DELETE /api/market-overview/industry/:industryId — cascade", () => {
  test("S1-only industry (no S2 usage) deletes, clearing analyses/versions/external references", async () => {
    insertIndustry("ind-s1-only", "S2 미사용 산업");
    insertAnalysis("an-s1-only", "ind-s1-only");
    insertVersion("ver-s1-only", "an-s1-only", 1);
    run(
      `INSERT INTO market_external_reference
         (id, industry_id, version_no, source_label, target_year, external_cagr_pct, captured_from, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      ["mer-s1-only", "ind-s1-only", 1, "source", 2030, 5.5, "user", "analyst1", NOW],
    );

    const res = await nextRequest("/api/market-overview/industry/ind-s1-only", {
      method: "DELETE",
      headers: { cookie: analystCookie },
    });
    expect(res.status).toBe(200);

    const remaining = db
      .query(
        `SELECT
           (SELECT COUNT(*) FROM md_industry WHERE id = 'ind-s1-only') +
           (SELECT COUNT(*) FROM market_sizing_analysis WHERE industry_id = 'ind-s1-only') +
           (SELECT COUNT(*) FROM market_sizing_version WHERE id = 'ver-s1-only') +
           (SELECT COUNT(*) FROM market_external_reference WHERE industry_id = 'ind-s1-only') AS n`,
      )
      .get() as { n: number };
    expect(remaining.n).toBe(0);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  test("unpromoted S2 opportunities + all S1/S2/S3 dependent rows cascade; counts audited; FK check clean", async () => {
    const industryId = "ind-cascade";
    const industryName = "수처리 운영·정비(MRO) 산업";
    insertIndustry(industryId, industryName);
    insertAnalysis("an-cascade", industryId);
    insertVersion("ver-cascade-1", "an-cascade", 1);
    insertVersion("ver-cascade-2", "an-cascade", 2);

    // industry-scoped / analysis-scoped / version-scoped S1 rows added after 2026-09-14
    run(
      `INSERT INTO market_external_reference
         (id, industry_id, version_no, source_label, target_year, external_cagr_pct, captured_from, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      ["mer-cascade-1", industryId, 1, "source", 2030, 5.5, "user", "analyst1", NOW],
    );
    run(
      `INSERT INTO market_external_reference
         (id, industry_id, version_no, source_label, target_year, external_cagr_pct, captured_from, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      ["mer-cascade-2", industryId, 2, "source2", 2031, 6.5, "user", "analyst1", NOW],
    );
    run("UPDATE market_external_reference SET superseded_by = 'mer-cascade-2' WHERE id = 'mer-cascade-1'");
    run(
      `INSERT INTO market_sizing_run_failure
         (id, industry_id, analysis_id, version_attempt, code, route, detail_json, as_of, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      ["msrf-cascade", industryId, "an-cascade", 1, "ERR", "pipeline", "{}", NOW, NOW],
    );
    run(
      `INSERT INTO market_sizing_waiver
         (id, industry_id, analysis_id, scope, subject_key, actor, reason, dec_id, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      ["msw-cascade", industryId, "an-cascade", "source_coherence", "subject", "analyst1", "reason", "DEC-1", NOW],
    );
    run(
      `INSERT INTO market_sizing_propagation_batch
         (id, created_by, created_at, industry_count, item_count, estimated_llm_calls, cost_cap_llm_calls)
       VALUES (?,?,?,?,?,?,?)`,
      ["mpb-cascade", "analyst1", NOW, 1, 1, 1, 1],
    );
    run(
      `INSERT INTO market_sizing_propagation_batch_item
         (id, batch_id, analysis_id, industry_id, job_id, item_ids_json, created_at)
       VALUES (?,?,?,?,?,?,?)`,
      ["mpbi-cascade", "mpb-cascade", "an-cascade", industryId, "job-1", "[]", NOW],
    );
    run(
      `INSERT INTO market_sizing_propagation
         (id, industry_id, analysis_id, root_change_id, root_industry_id, relation, depth, summary_json, state, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ["msp-cascade", industryId, "an-cascade", "rc-1", industryId, "전방", 1, "{}", "open", NOW],
    );
    run(
      `INSERT INTO industry_driver_calibration
         (id, industry_id, version_id, driver, direction, impact_pct, rationale, status, proposed_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ["idc-cascade", industryId, "ver-cascade-1", "driver", "upside", 1.0, "r", "proposed", "analyst1", NOW],
    );
    run(
      `INSERT INTO calibration_sweep_result
         (id, industry_id, version_no, needed_uplift_pct, sample_count, plausible_ratio, p10_gap_pct, p50_gap_pct,
          p90_gap_pct, feasible_ratio, per_driver_quantiles_json, device, seed, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ["csr-cascade", industryId, 1, 1.0, 1, 1.0, 0, 0, 0, 1.0, "{}", "cpu", 1, "analyst1", NOW],
    );
    run(
      `INSERT INTO calibration_escalation
         (id, industry_id, version_id, method, base_our_cagr_pct, external_cagr_pct, scaled_cagr_pct,
          residual_gap_pct, rationale, decided_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      ["ce-cascade", industryId, "ver-cascade-1", "deterministic_scaling", 1, 1, 1, 0, "r", "analyst1", NOW],
    );
    const unitCode = (db.query("SELECT code FROM md_unit LIMIT 1").get() as { code: string }).code;
    run(
      `INSERT INTO fact_market_country_observation
         (id, industry_id, analysis_id, matrix_version_id, iso_code, metric, value, unit_code, basis, year,
          market_geography, value_status, source_label, captured_from, raw_country_label, label_map, capture_batch, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        "fmco-cascade",
        industryId,
        "an-cascade",
        "ver-cascade-1",
        "US",
        "size",
        1.0,
        unitCode,
        "anchor",
        2026,
        "domestic",
        "stated",
        "src",
        "user",
        "US",
        "{}",
        "batch-1",
        NOW,
      ],
    );
    run(
      `INSERT INTO market_country_label_unresolved
         (id, industry_id, analysis_id, matrix_version_id, source_label, raw_country_label, capture_batch, reason, payload_json, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ["mclu-cascade", industryId, "an-cascade", "ver-cascade-1", "s", "r", "batch-1", "r", "{}", NOW],
    );
    run(
      `INSERT INTO segment_axis_remap
         (id, analysis_id, from_version_id, from_version_no, to_version_id, to_version_no, mapping_json,
          unmapped_json, unmapped_policy, changes_json, affected_opportunities, applied_by, applied_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        "sar-cascade",
        "an-cascade",
        "ver-cascade-1",
        1,
        "ver-cascade-2",
        2,
        "[]",
        "[]",
        "none",
        "[]",
        0,
        "analyst1",
        NOW,
      ],
    );

    // unpromoted S2 opportunity matched by industry_id + legacy market_scope='industry'
    run(
      `INSERT INTO opportunity
         (id, name, market_scope, industry_id, sizing_analysis_id, sizing_version_id, status, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      ["opp-cascade-1", "기회 1", "industry", industryId, "an-cascade", "ver-cascade-1", "identified", "analyst1", NOW],
    );
    // second unpromoted opportunity matched only by market_scope = industry name
    run(
      `INSERT INTO opportunity
         (id, name, market_scope, industry_id, sizing_analysis_id, sizing_version_id, status, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      ["opp-cascade-2", "기회 2", industryName, null, "an-cascade", "ver-cascade-1", "identified", "analyst1", NOW],
    );

    // S2/S3 child rows (direct + transitive)
    run(
      `INSERT INTO route_decision
         (id, opportunity_id, track, decided_by, decided_at, s1_sizing_version_id, status, is_current)
       VALUES (?,?,?,?,?,?,?,?)`,
      ["rd-cascade", "opp-cascade-1", "greenfield", "analyst1", NOW, "ver-cascade-1", "final", 0],
    );
    run(
      `INSERT INTO route_decision_score
         (id, decision_id, intent, criterion, score, evidence_note, created_at)
       VALUES (?,?,?,?,?,?,?)`,
      ["rds-cascade", "rd-cascade", "integration", "control_need", 2, "note", NOW],
    );
    run(
      `INSERT INTO brownfield_target
         (id, opportunity_id, company_name, status, created_at, updated_at, discovery_source, s1_sizing_version_id)
       VALUES (?,?,?,?,?,?,?,?)`,
      ["bt-cascade", "opp-cascade-1", "Target Co", "pending", NOW, NOW, "manual", "ver-cascade-1"],
    );
    run("INSERT INTO brownfield_target_evidence (id, target_id, kind, title, created_at) VALUES (?,?,?,?,?)", [
      "bte-cascade",
      "bt-cascade",
      "note",
      "evidence",
      NOW,
    ]);
    run(
      `INSERT INTO brownfield_eval_criterion
         (id, opportunity_id, category, source, label, is_mandatory, is_deletable, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      ["bec-cascade", "opp-cascade-1", "financial", "builtin", "criterion", 0, 1, "analyst1", NOW],
    );
    run(
      `INSERT INTO brownfield_target_eval_state
         (id, brownfield_target_id, criterion_id, status, assessed_by, assessed_at)
       VALUES (?,?,?,?,?,?)`,
      ["btes-cascade", "bt-cascade", "bec-cascade", "pending", "analyst1", NOW],
    );
    run("INSERT INTO md_company (id, name_ko, created_at) VALUES (?,?,?)", ["comp-cascade", "테스트 회사", NOW]);
    run(
      `INSERT INTO synergy_analysis
         (id, company_id, status, current_step, created_by, created_at, opportunity_id)
       VALUES (?,?,?,?,?,?,?)`,
      ["syn-cascade", "comp-cascade", "completed", 0, "analyst1", NOW, "opp-cascade-1"],
    );
    run(
      "INSERT INTO synergy_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      ["sv-cascade", "syn-cascade", 1, "{}", "analyst1", NOW],
    );
    run(
      `INSERT INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at)
       VALUES (?,?,?,?,?)`,
      ["em-cascade", "opp-cascade-1", "ver-cascade-1", "analyst1", NOW],
    );
    run(
      `INSERT INTO entry_market_step (id, entry_market_id, seq, base, factor, source, as_of)
       VALUES (?,?,?,?,?,?,?)`,
      ["ems-cascade", "em-cascade", 0, "s1_anchor", 1.0, "source", NOW],
    );
    run(
      `INSERT INTO entry_market_fx (id, entry_market_id, currency, rate, set_by, set_at)
       VALUES (?,?,?,?,?,?)`,
      ["emfx-cascade", "em-cascade", "USD", 1400, "analyst1", NOW],
    );
    run(
      `INSERT INTO entry_market_competitive (id, entry_market_id, player, set_by, set_at)
       VALUES (?,?,?,?,?)`,
      ["emc-cascade", "em-cascade", "Player", "analyst1", NOW],
    );
    run(`INSERT INTO opportunity_target_scope (id, opportunity_id, set_by, set_at) VALUES (?,?,?,?)`, [
      "ots-cascade",
      "opp-cascade-1",
      "analyst1",
      NOW,
    ]);
    run("INSERT INTO target_scope_region (id, scope_id, code, position) VALUES (?,?,?,?)", [
      "tsr-cascade",
      "ots-cascade",
      "KR",
      0,
    ]);
    run("INSERT INTO target_scope_segment (id, scope_id, code, position) VALUES (?,?,?,?)", [
      "tss-cascade",
      "ots-cascade",
      "seg",
      0,
    ]);
    run("INSERT INTO target_scope_country (id, scope_id, code, position) VALUES (?,?,?,?)", [
      "tsc-cascade",
      "ots-cascade",
      "US",
      0,
    ]);
    run(
      `INSERT INTO opportunity_sketch_version
         (id, opportunity_id, version_no, sketch_json, created_by, created_at, s1_sizing_version_id)
       VALUES (?,?,?,?,?,?,?)`,
      ["osv-cascade", "opp-cascade-1", 1, "{}", "analyst1", NOW, "ver-cascade-1"],
    );
    run(
      `INSERT INTO entity_establishment_step
         (id, opportunity_id, step_no, status, origin, owner, updated_at)
       VALUES (?,?,?,?,?,?,?)`,
      ["ees-cascade", "opp-cascade-1", 1, "pending", "internal", "analyst1", NOW],
    );
    run(
      `INSERT INTO deal_intake (id, opportunity_id, source, created_by, created_at)
       VALUES (?,?,?,?,?)`,
      ["di-cascade", "opp-cascade-1", "board_new_deal", "analyst1", NOW],
    );
    run(
      `INSERT INTO greenfield_assessment (id, opportunity_id, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?)`,
      ["ga-cascade", "opp-cascade-1", "analyst1", NOW, NOW],
    );
    run(
      `INSERT INTO investment_decision (id, opportunity_id, decided_by, decided_at)
       VALUES (?,?,?,?)`,
      ["id-cascade", "opp-cascade-1", "analyst1", NOW],
    );
    run(
      `INSERT INTO portfolio_entry (id, opportunity_id, quarter, created_by, created_at)
       VALUES (?,?,?,?,?)`,
      ["pe-cascade", "opp-cascade-1", "2026-Q1", "analyst1", NOW],
    );

    const res = await nextRequest(`/api/market-overview/industry/${industryId}`, {
      method: "DELETE",
      headers: { cookie: analystCookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { deleted: string; name_ko: string } };
    expect(body.data).toEqual({ deleted: industryId, name_ko: industryName });

    // every seeded row is gone
    const checks: Array<[string, string]> = [
      ["md_industry", "id = 'ind-cascade'"],
      ["market_sizing_analysis", "industry_id = 'ind-cascade'"],
      ["market_sizing_version", "analysis_id = 'an-cascade'"],
      ["market_external_reference", "industry_id = 'ind-cascade'"],
      ["market_sizing_run_failure", "industry_id = 'ind-cascade'"],
      ["market_sizing_waiver", "industry_id = 'ind-cascade'"],
      ["market_sizing_propagation_batch_item", "industry_id = 'ind-cascade'"],
      ["market_sizing_propagation", "industry_id = 'ind-cascade'"],
      ["industry_driver_calibration", "industry_id = 'ind-cascade'"],
      ["calibration_sweep_result", "industry_id = 'ind-cascade'"],
      ["calibration_escalation", "industry_id = 'ind-cascade'"],
      ["fact_market_country_observation", "industry_id = 'ind-cascade'"],
      ["market_country_label_unresolved", "industry_id = 'ind-cascade'"],
      ["segment_axis_remap", "analysis_id = 'an-cascade'"],
      ["opportunity", "id IN ('opp-cascade-1','opp-cascade-2')"],
      ["route_decision", "id = 'rd-cascade'"],
      ["route_decision_score", "id = 'rds-cascade'"],
      ["brownfield_target", "id = 'bt-cascade'"],
      ["brownfield_target_evidence", "id = 'bte-cascade'"],
      ["brownfield_eval_criterion", "id = 'bec-cascade'"],
      ["brownfield_target_eval_state", "id = 'btes-cascade'"],
      ["synergy_analysis", "id = 'syn-cascade'"],
      ["synergy_version", "id = 'sv-cascade'"],
      ["entry_market", "id = 'em-cascade'"],
      ["entry_market_step", "id = 'ems-cascade'"],
      ["entry_market_fx", "id = 'emfx-cascade'"],
      ["entry_market_competitive", "id = 'emc-cascade'"],
      ["opportunity_target_scope", "id = 'ots-cascade'"],
      ["target_scope_region", "id = 'tsr-cascade'"],
      ["target_scope_segment", "id = 'tss-cascade'"],
      ["target_scope_country", "id = 'tsc-cascade'"],
      ["opportunity_sketch_version", "id = 'osv-cascade'"],
      ["entity_establishment_step", "id = 'ees-cascade'"],
      ["deal_intake", "id = 'di-cascade'"],
      ["greenfield_assessment", "id = 'ga-cascade'"],
      ["investment_decision", "id = 'id-cascade'"],
      ["portfolio_entry", "id = 'pe-cascade'"],
    ];
    for (const [table, where] of checks) {
      const row = db.query(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number };
      expect({ table, n: row.n }).toEqual({ table, n: 0 });
    }
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

    const audit = db
      .query(
        "SELECT actor_user_id, target FROM audit_log WHERE action = 'industry_delete' ORDER BY created_at DESC LIMIT 1",
      )
      .get() as { actor_user_id: string; target: string } | null;
    if (!audit) throw new Error("expected an industry_delete audit row");
    expect(audit.actor_user_id).toBe("analyst1");
    const cascadeJson = audit.target.slice(audit.target.indexOf("cascade=") + "cascade=".length);
    const cascade = JSON.parse(cascadeJson) as Record<string, number>;
    expect(cascade.opportunity).toBe(2);
    expect(cascade.market_sizing_version).toBe(2);
    expect(cascade.market_sizing_analysis).toBe(1);
    expect(cascade.market_external_reference).toBe(2);
    expect(cascade.market_sizing_run_failure).toBe(1);
    expect(cascade.market_sizing_waiver).toBe(1);
    expect(cascade.market_sizing_propagation_batch_item).toBe(1);
    expect(cascade.market_sizing_propagation).toBe(1);
    expect(cascade.industry_driver_calibration).toBe(1);
    expect(cascade.calibration_sweep_result).toBe(1);
    expect(cascade.calibration_escalation).toBe(1);
    expect(cascade.fact_market_country_observation).toBe(1);
    expect(cascade.market_country_label_unresolved).toBe(1);
    expect(cascade.segment_axis_remap).toBe(1);
    expect(cascade.route_decision).toBe(1);
    expect(cascade.route_decision_score).toBe(1);
    expect(cascade.brownfield_target).toBe(1);
    expect(cascade.brownfield_target_evidence).toBe(1);
    expect(cascade.brownfield_eval_criterion).toBe(1);
    expect(cascade.brownfield_target_eval_state).toBe(1);
    expect(cascade.synergy_analysis).toBe(1);
    expect(cascade.synergy_version).toBe(1);
    expect(cascade.entry_market).toBe(1);
    expect(cascade.entry_market_step).toBe(1);
    expect(cascade.entry_market_fx).toBe(1);
    expect(cascade.entry_market_competitive).toBe(1);
    expect(cascade.opportunity_target_scope).toBe(1);
    expect(cascade.target_scope_region).toBe(1);
    expect(cascade.target_scope_segment).toBe(1);
    expect(cascade.target_scope_country).toBe(1);
    expect(cascade.opportunity_sketch_version).toBe(1);
    expect(cascade.entity_establishment_step).toBe(1);
    expect(cascade.deal_intake).toBe(1);
    expect(cascade.greenfield_assessment).toBe(1);
    expect(cascade.investment_decision).toBe(1);
    expect(cascade.portfolio_entry).toBe(1);
  });

  test("promoted opportunity / confirmed business case blocks deletion fail-closed with usage details", async () => {
    const industryId = "ind-promoted";
    const industryName = "승격 사용 산업";
    insertIndustry(industryId, industryName);
    insertAnalysis("an-promoted", industryId);
    insertVersion("ver-promoted", "an-promoted", 1);
    run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", ["proj-promoted", "NP-PROMOTED", NOW]);
    run(
      `INSERT INTO opportunity
         (id, project_id, name, market_scope, industry_id, sizing_analysis_id, sizing_version_id, status, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        "opp-promoted",
        "proj-promoted",
        "승격 기회",
        industryName,
        industryId,
        "an-promoted",
        "ver-promoted",
        "selected",
        "analyst1",
        NOW,
      ],
    );
    run("UPDATE md_project SET source_opportunity_id = 'opp-promoted' WHERE id = 'proj-promoted'");
    run(
      `INSERT INTO business_case_model
         (id, project_id, kind, name, created_by, created_at, s1_sizing_version_id)
       VALUES (?,?,?,?,?,?,?)`,
      ["bcm-promoted", "proj-promoted", "valuation", "사업성 모델", "analyst1", NOW, "ver-promoted"],
    );

    const res = await nextRequest(`/api/market-overview/industry/${industryId}`, {
      method: "DELETE",
      headers: { cookie: analystCookie },
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as {
      error: {
        code: string;
        details?: { reason?: string; usage?: Record<string, string[]> };
      };
    };
    expect(body.error.code).toBe("industry_in_use");
    expect(body.error.details?.reason).toBe("promoted_usage");
    expect(body.error.details?.usage?.promoted_opportunities).toEqual(["opp-promoted"]);
    expect(body.error.details?.usage?.projects).toEqual(["proj-promoted"]);
    expect(body.error.details?.usage?.business_case_models).toEqual(["bcm-promoted"]);

    // nothing deleted / unlinked
    const still = db
      .query(
        `SELECT
           (SELECT COUNT(*) FROM md_industry WHERE id = ?) AS industry,
           (SELECT COUNT(*) FROM market_sizing_analysis WHERE industry_id = ?) AS analyses,
           (SELECT COUNT(*) FROM market_sizing_version WHERE id = 'ver-promoted') AS versions,
           (SELECT COUNT(*) FROM opportunity WHERE id = 'opp-promoted' AND industry_id = ? AND market_scope = ?) AS opp`,
      )
      .get(industryId, industryId, industryId, industryName) as {
      industry: number;
      analyses: number;
      versions: number;
      opp: number;
    };
    expect(still).toEqual({ industry: 1, analyses: 1, versions: 1, opp: 1 });
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    const audit = db
      .query("SELECT 1 FROM audit_log WHERE action = 'industry_delete' AND target LIKE '승격 사용 산업%' LIMIT 1")
      .get();
    expect(audit).toBeNull();
  });
});
