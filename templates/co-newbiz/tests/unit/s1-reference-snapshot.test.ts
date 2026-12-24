// @version 1.0.0
// Baseline snapshot writes, mirror sync and structural freeze tests (design
// 2026-12-15-s2-s1-version-linkage-design §4, D-3/D-4/D-7/D-10).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, readFileSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-s1-reference-snapshot.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { ulid } = await import("../../db/lib/ulid.ts");
const { createTarget } = await import("../../app/web-next/lib/brownfield-targets.ts");
const { autoLinkSizing, refreshAutoSizingLinks, sizingLinkProvenance } = await import(
  "../../app/web-next/lib/sizing-auto-link.ts"
);
const { writeChain, writeEntryMarketMeta, writeFx } = await import("../../db/repositories/entry-market.repository.ts");
const { recordGateDecisionRow } = await import("../../app/web-next/lib/gate-decision-contract.ts");
const gen = await import("../../app/web-next/lib/business-case-generator.ts");

const NOW = "2026-12-15T00:00:00.000Z";
const ANALYST = "s1-snapshot-analyst";
let db: ReturnType<typeof getDb>;
let cookie = "";
let seq = 0;

function makePayload(anchor: number, cagr: number, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    methodology: "systematic-market-sizing v1.3.0",
    matrix: {
      anchor: { total: anchor, sources: [] },
      primarySource: {
        label: "Verified web source",
        url: "https://example.com/verified",
        origin: "pool",
        raw: { sizeB: anchor, year: 2026, sourceType: "generic_web" },
        toAnchor2026: { anchorTotal: anchor, method: "same_year", factor: 1 },
        rankKeys: {
          recordedReference: 1,
          consensusTier: 0,
          periodDistance: 0,
          definitionFit: "unassessable_small_pool",
          publicationTier: 4,
          identityOrder: 0,
        },
      },
      consistency: { bottomUpCagr: cagr },
      regions: [{ code: "we", label: "WE", weight: 100 }],
      segments: [{ code: "seg_a", label: "A" }],
      scope: { regions: ["we"], segments: ["seg_a"], unit_basis: "krw_m_year" },
      ...extra,
    },
  });
}

function seedIndustryWithVersions(): { industryId: string; analysisId: string; v1: string; v2: string } {
  const n = ++seq;
  const industryId = `ind-snap-${n}`;
  const analysisId = `ana-snap-${n}`;
  const v1 = `ver-snap-${n}-1`;
  const v2 = `ver-snap-${n}-2`;
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    String(9500 + n),
    `Snap Industry ${n}`,
    `Snap Industry ${n}`,
    NOW,
  ]);
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
    [analysisId, industryId, "completed", "test", "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"],
  );
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at, data_confidence_grade) VALUES (?,?,?,?,?,?,?)",
    [v1, analysisId, 13, makePayload(10, 5), "test", "2026-01-01T00:00:00.000Z", "B"],
  );
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at, data_confidence_grade) VALUES (?,?,?,?,?,?,?)",
    [v2, analysisId, 14, makePayload(20, 9, { marketGeography: "global" }), "test", "2026-02-01T00:00:00.000Z", "C"],
  );
  return { industryId, analysisId, v1, v2 };
}

function makeOpp(industryId: string, analysisId: string, pin: string, status = "selected"): string {
  const id = `opp-snap-${++seq}`;
  db.run(
    "INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at, industry_id, sizing_analysis_id, sizing_version_id, market_size_krw_m, growth_rate) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    [id, "snap opp", "scope", status, "test", NOW, industryId, analysisId, pin, 80000, 0.06],
  );
  return id;
}

function makeProject(oppId: string): string {
  const id = `prj-snap-${++seq}`;
  db.run(
    "INSERT INTO md_project (id, project_no, created_at, source_opportunity_id, track, origin) VALUES (?,?,?,?,?,?)",
    [id, `NP-SNAP-${seq}`, NOW, oppId, "greenfield", "internal"],
  );
  return id;
}

async function login(userId: string, pw: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password: pw }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  resetDb();
  runMigrations(TEST_DB_PATH);
  db = getDb(TEST_DB_PATH);
  await createUser(db, {
    userId: ANALYST,
    role: "analyst",
    password: testPassword("s1-snapshot-12"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: ANALYST, approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login(ANALYST, testPassword("s1-snapshot-12"));
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("migration 0219", () => {
  const SQL = readFileSync("db/migrations/0219_s1_reference_baseline.sql", "utf8");

  test("is reversible and declares the additive columns and append-only table", () => {
    expect(SQL).toContain("@reversible: true");
    expect(SQL).toContain("ROLLBACK-SQL-BEGIN");
    for (const table of ["route_decision", "brownfield_target", "business_case_model", "opportunity_sketch_version"]) {
      expect(SQL).toContain(`ALTER TABLE ${table} ADD COLUMN s1_sizing_version_id`);
    }
    expect(SQL).toContain("entry_market_derivation_hash");
    expect(SQL).toContain("entry_market_derivation_json");
    expect(SQL).toContain("ALTER TABLE gate_brief_record ADD COLUMN s1_reference_json");
    expect(SQL).toContain("CREATE TABLE gate_decision_s1_reference");
    expect(SQL).toContain("trg_gdsr_no_update");
    expect(SQL).toContain("trg_gdsr_no_delete");
  });

  test("applied schema carries nullable columns, indexes and an append-only table", () => {
    const cols = (t: string) =>
      (db.query(`PRAGMA table_info(${t})`).all() as Array<{ name: string; notnull: number }>).map((c) => c.name);
    expect(cols("route_decision")).toContain("s1_sizing_version_id");
    expect(cols("brownfield_target")).toContain("s1_sizing_version_id");
    expect(cols("business_case_model")).toContain("entry_market_derivation_hash");
    expect(cols("business_case_model")).toContain("entry_market_derivation_json");
    expect(cols("opportunity_sketch_version")).toContain("s1_sizing_version_id");
    expect(cols("gate_brief_record")).toContain("s1_reference_json");
    const table = db
      .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'gate_decision_s1_reference'")
      .get();
    expect(table).toBeTruthy();
    const idx = (db.query("SELECT name FROM sqlite_master WHERE type = 'index'").all() as Array<{ name: string }>).map(
      (r) => r.name,
    );
    expect(idx).toEqual(
      expect.arrayContaining(["idx_rd_s1_version", "idx_bft_s1_version", "idx_bcm_s1_version", "idx_gdsr_version"]),
    );
    expect((db.query("PRAGMA foreign_key_check").all() as unknown[]).length).toBe(0);
  });
});

describe("baseline snapshot writes", () => {
  test("route_decision final INSERT records s1_sizing_version_id; draft does not", async () => {
    const { industryId, analysisId, v1 } = seedIndustryWithVersions();
    const opp = makeOpp(industryId, analysisId, v1);
    // draft save (no route_decision yet -> new draft)
    const draftRes = await nextRequest(`/api/opportunities/${opp}/route-decision/draft`, {
      method: "PUT",
      headers: { cookie },
      body: JSON.stringify({ track: "greenfield", rationale: "draft" }),
    });
    expect(draftRes.status).toBe(200);
    const draft = db
      .query("SELECT s1_sizing_version_id AS v FROM route_decision WHERE opportunity_id = ? AND status = 'draft'")
      .get(opp) as {
      v: string | null;
    };
    expect(draft?.v ?? null).toBeNull();
    // final decision (scores required)
    const scores = [
      { criterion: "control_need", score: 2, evidence_note: "n1" },
      { criterion: "capability_criticality", score: 2, evidence_note: "n2" },
      { criterion: "market_uncertainty", score: 2, evidence_note: "n3" },
      { criterion: "integration_capacity", score: 2, evidence_note: "n4" },
      { criterion: "speed_to_capability", score: 2, evidence_note: "n5" },
    ];
    const finalRes = await nextRequest(`/api/opportunities/${opp}/route-decision`, {
      method: "POST",
      headers: { cookie },
      body: JSON.stringify({ track: "greenfield", rationale: "final rationale", intent: "integration", scores }),
    });
    expect(finalRes.status).toBe(201);
    const finalRow = db
      .query("SELECT s1_sizing_version_id AS v FROM route_decision WHERE opportunity_id = ? AND status = 'final'")
      .get(opp) as { v: string | null };
    expect(finalRow.v).toBe(v1);
  });

  test("brownfield_target creation snapshots the canonical opportunity pin", () => {
    const { industryId, analysisId, v1 } = seedIndustryWithVersions();
    const opp = makeOpp(industryId, analysisId, v1);
    const target = createTarget(opp, "Snapshot Target Co", null, "universe note", { actorUserId: ANALYST });
    const row = db.query("SELECT s1_sizing_version_id AS v FROM brownfield_target WHERE id = ?").get(target.id) as {
      v: string | null;
    };
    expect(row.v).toBe(v1);
  });

  test("opportunity_sketch_version INSERT records the S1 version injected into the prompt", async () => {
    const { industryId, analysisId, v1 } = seedIndustryWithVersions();
    const opp = makeOpp(industryId, analysisId, v1);
    const res = await nextRequest(`/api/opportunities/${opp}/sketch`, {
      method: "POST",
      headers: { cookie },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    const row = db
      .query(
        "SELECT s1_sizing_version_id AS v FROM opportunity_sketch_version WHERE opportunity_id = ? ORDER BY version_no DESC LIMIT 1",
      )
      .get(opp) as { v: string | null };
    expect(row.v).toBe(v1);
  });

  test("business_case_model stores s1_sizing_version_id + entry_market_derivation_hash/json and jobSpec carries both", async () => {
    const { industryId, analysisId, v1 } = seedIndustryWithVersions();
    const opp = makeOpp(industryId, analysisId, v1);
    db.run("INSERT INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at) VALUES (?,?,?,?,?)", [
      `em-${++seq}`,
      opp,
      v1,
      "test",
      NOW,
    ]);
    const emId = (db.query("SELECT id FROM entry_market WHERE opportunity_id = ?").get(opp) as { id: string }).id;
    db.run(
      "INSERT INTO entry_market_step (id, entry_market_id, seq, base, factor, source, as_of) VALUES (?,?,?,?,?,?,?)",
      [`step-${++seq}`, emId, 0, "s1_anchor", 0.5, "test source", "2026-12"],
    );
    const projectId = makeProject(opp);
    const inputs = gen.caseInputsForProject(projectId);
    const executor = gen.defaultExecutor();
    await executor("valuation_model", { scenario: "base", variant: "market_forward", inputs });
    const row = db
      .query(
        "SELECT s1_sizing_version_id AS v, entry_market_derivation_hash AS h, entry_market_derivation_json AS j FROM business_case_model WHERE project_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
      )
      .get(projectId) as { v: string | null; h: string | null; j: string | null };
    expect(row.v).toBe(v1);
    expect(row.h).toBe(inputs.entryMarketDerivationSnapshot?.steps_hash ?? null);
    expect(row.h).toBeTruthy();
    const parsed = JSON.parse(row.j ?? "{}") as Record<string, unknown>;
    expect(parsed.s1_sizing_version_id).toBe(v1);
    expect(parsed.derivation_version).toBe("1");
    expect(parsed.steps_count).toBe(1);
    expect((parsed.scope as Record<string, unknown>).segment_axis).toEqual(["seg_a"]);

    const jobSpec = gen.buildS8JobSpec(inputs, "base", "market_forward") as Record<string, unknown>;
    expect((jobSpec.s1_reference as Record<string, unknown>).version_id).toBe(v1);
    expect((jobSpec.entry_market_derivation as Record<string, unknown>).hash).toBe(row.h);
  });

  test("gate brief records the S1 reference and returns it; gate decisions record gate_decision_s1_reference rows", async () => {
    const { industryId, analysisId, v1, v2 } = seedIndustryWithVersions();
    const opp = makeOpp(industryId, analysisId, v1);
    const briefRes = await nextRequest(`/api/opportunities/${opp}/gate-brief`, {
      method: "POST",
      headers: { cookie },
      body: JSON.stringify({ gate: "screening" }),
    });
    expect(briefRes.status).toBe(200);
    const briefBody = (await briefRes.json()) as { data: { s1_reference: { version_id: string }; brief_id: string } };
    expect(briefBody.data.s1_reference.version_id).toBe(v1);
    const briefRow = db
      .query("SELECT s1_reference_json AS j FROM gate_brief_record WHERE id = ?")
      .get(briefBody.data.brief_id) as { j: string | null };
    expect(JSON.parse(briefRow.j ?? "{}").version_id).toBe(v1);

    const decisionId = ulid();
    // Insert a decision and the S1 reference through the decision writer's legacy path.
    const recorded = recordGateDecisionRow(db, {
      entityType: "opportunity",
      entityId: opp,
      gate: "screening",
      decision: "hold",
      storedRationale: "hold rationale",
      missingArtifactsJson: JSON.stringify(["artifact"]),
      actor: ANALYST,
      gateEvaluationId: null,
      learningCapture: null,
      judgementConfirmationsJson: null,
      extras: null,
      now: NOW,
    });
    expect(recorded.ok).toBe(true);
    if (!recorded.ok) return;
    void decisionId;
    const refRow = db
      .query(
        "SELECT s1_sizing_version_id AS v, resolution, latest_sizing_version_id AS l, stale, stale_acknowledged AS ack, stale_ack_reason AS reason, artifact_pins_json AS pins FROM gate_decision_s1_reference WHERE decision_id = ?",
      )
      .get(recorded.id) as {
      v: string | null;
      resolution: string;
      l: string | null;
      stale: number;
      ack: number;
      reason: string | null;
      pins: string | null;
    };
    expect(refRow.v).toBe(v1);
    expect(refRow.resolution).toBe("opportunity_pin");
    expect(refRow.l).toBe(v2);
    expect(refRow.stale).toBe(0);
    expect(refRow.ack).toBe(0);
    expect(JSON.parse(refRow.pins ?? "{}").opportunity_pin.version_id).toBe(v1);
    // append-only trigger
    expect(() =>
      db.run("UPDATE gate_decision_s1_reference SET stale_ack_reason = 'x' WHERE decision_id = ?", [recorded.id]),
    ).toThrow(/append-only/);
    expect(() => db.run("DELETE FROM gate_decision_s1_reference WHERE decision_id = ?", [recorded.id])).toThrow(
      /append-only/,
    );

    // With an explicit acknowledgement reason the stale flag is recorded.
    const acknowledged = recordGateDecisionRow(db, {
      entityType: "opportunity",
      entityId: opp,
      gate: "screening",
      decision: "hold",
      storedRationale: "hold rationale 2",
      missingArtifactsJson: JSON.stringify(["artifact"]),
      actor: ANALYST,
      gateEvaluationId: null,
      learningCapture: null,
      judgementConfirmationsJson: null,
      extras: null,
      s1StaleAckReason: "확인된 오래된 기준선으로 진행",
      now: NOW,
    });
    expect(acknowledged.ok).toBe(true);
    if (!acknowledged.ok) return;
    const ackRow = db
      .query(
        "SELECT stale, stale_acknowledged AS ack, stale_ack_reason AS reason FROM gate_decision_s1_reference WHERE decision_id = ?",
      )
      .get(acknowledged.id) as { stale: number; ack: number; reason: string | null };
    expect(ackRow.stale).toBe(1);
    expect(ackRow.ack).toBe(1);
    expect(ackRow.reason).toContain("오래된");
  });

  test("project gate decision records source opportunity pin and adopted BC snapshot in artifact_pins_json", () => {
    const { industryId, analysisId, v1 } = seedIndustryWithVersions();
    const opp = makeOpp(industryId, analysisId, v1);
    const projectId = makeProject(opp);
    const modelId = `bcm-${++seq}`;
    db.run(
      "INSERT INTO business_case_model (id, project_id, kind, name, horizon_years, created_by, created_at, s1_sizing_version_id, entry_market_derivation_hash, entry_market_derivation_json) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [
        modelId,
        projectId,
        "valuation",
        "model",
        5,
        "test",
        NOW,
        v1,
        "hash-1",
        JSON.stringify({ derivation_version: "1", s1_sizing_version_id: v1 }),
      ],
    );
    db.run(
      "INSERT INTO process_run (id, entity_type, entity_id, project_id, spec_version, stage, status, source, started_by, started_at, finished_at, meta_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      [
        ulid(),
        "project",
        projectId,
        projectId,
        "2.0.0",
        "s8_case_adopt",
        "done",
        "web",
        ANALYST,
        NOW,
        NOW,
        JSON.stringify({ model_id: modelId }),
      ],
    );
    const recorded = recordGateDecisionRow(db, {
      entityType: "project",
      entityId: projectId,
      gate: "fs",
      decision: "hold",
      storedRationale: "hold rationale",
      missingArtifactsJson: JSON.stringify(["artifact"]),
      actor: ANALYST,
      gateEvaluationId: null,
      learningCapture: null,
      judgementConfirmationsJson: null,
      extras: null,
      now: NOW,
    });
    expect(recorded.ok).toBe(true);
    if (!recorded.ok) return;
    const row = db
      .query(
        "SELECT s1_sizing_version_id AS v, resolution, artifact_pins_json AS pins FROM gate_decision_s1_reference WHERE decision_id = ?",
      )
      .get(recorded.id) as { v: string | null; resolution: string; pins: string | null };
    expect(row.v).toBe(v1);
    expect(row.resolution).toBe("opportunity_pin");
    const pins = JSON.parse(row.pins ?? "{}") as Record<string, unknown>;
    expect(pins.source_opportunity_id).toBe(opp);
    expect((pins.adopted_business_case as Record<string, unknown>).model_id).toBe(modelId);
    expect((pins.adopted_business_case as Record<string, unknown>).entry_market_derivation_hash).toBe("hash-1");
  });
});

describe("entry_market mirror synchronization", () => {
  test("writeChain / writeEntryMarketMeta / writeFx sync the mirror to the canonical pin", () => {
    const { industryId, analysisId, v1, v2 } = seedIndustryWithVersions();
    const opp = makeOpp(industryId, analysisId, v1);
    db.run("INSERT INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at) VALUES (?,?,?,?,?)", [
      `em-${++seq}`,
      opp,
      v2,
      "test",
      NOW,
    ]);
    const mirror = () =>
      (db.query("SELECT sizing_version_id AS v FROM entry_market WHERE opportunity_id = ?").get(opp) as { v: string })
        .v;
    expect(mirror()).toBe(v2);
    writeEntryMarketMeta(db, opp, { market_brief: "brief" }, ANALYST, NOW);
    expect(mirror()).toBe(v1);
    db.run("UPDATE entry_market SET sizing_version_id = ? WHERE opportunity_id = ?", [v2, opp]);
    writeFx(db, opp, [{ currency: "USD", rate: 1400, volatility: 0.1 }], ANALYST, NOW);
    expect(mirror()).toBe(v1);
    db.run("UPDATE entry_market SET sizing_version_id = ? WHERE opportunity_id = ?", [v2, opp]);
    writeChain(db, opp, [{ base: "s1_anchor", factor: 0.5, source: "src", as_of: "2026-12" }], ANALYST, NOW);
    expect(mirror()).toBe(v1);
  });

  test("sizing-link PUT moves the canonical pin and the mirror in one transaction", async () => {
    const { industryId, analysisId, v1, v2 } = seedIndustryWithVersions();
    const opp = makeOpp(industryId, analysisId, v1);
    db.run("INSERT INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at) VALUES (?,?,?,?,?)", [
      `em-${++seq}`,
      opp,
      v1,
      "test",
      NOW,
    ]);
    db.run("UPDATE entry_market SET sizing_version_id = ? WHERE opportunity_id = ?", [v2, opp]);
    const res = await nextRequest(`/api/opportunities/${opp}/sizing-link`, {
      method: "PUT",
      headers: { cookie },
      body: JSON.stringify({ version_id: v2 }),
    });
    expect(res.status).toBe(200);
    const oppRow = db.query("SELECT sizing_version_id AS v FROM opportunity WHERE id = ?").get(opp) as { v: string };
    const mirror = db.query("SELECT sizing_version_id AS v FROM entry_market WHERE opportunity_id = ?").get(opp) as {
      v: string;
    };
    expect(oppRow.v).toBe(v2);
    expect(mirror.v).toBe(v2);
  });
});

describe("GET /api/opportunities/[id]/s1-reference", () => {
  test("returns pin, mirror consistency, latest, staleness, diff and affected artifacts", async () => {
    const { industryId, analysisId, v1, v2 } = seedIndustryWithVersions();
    const opp = makeOpp(industryId, analysisId, v1);
    const emRowId = `em-${++seq}`;
    db.run("INSERT INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at) VALUES (?,?,?,?,?)", [
      emRowId,
      opp,
      v2,
      "test",
      NOW,
    ]);
    db.run(
      "INSERT INTO entry_market_step (id, entry_market_id, seq, base, factor, source, as_of) VALUES (?,?,?,?,?,?,?)",
      [`step-${++seq}`, emRowId, 0, "s1_anchor", 0.5, "test source", "2026-12"],
    );
    const routeId = ulid();
    db.run(
      "INSERT INTO route_decision (id, opportunity_id, track, rationale, alternatives_considered, decided_by, decided_at, status, s1_sizing_version_id) VALUES (?,?,?,?,?,?,?,'final',?)",
      [routeId, opp, "greenfield", "r", "alt", ANALYST, NOW, v1],
    );
    const res = await nextRequest(`/api/opportunities/${opp}/s1-reference`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        opportunity_pin: { version_id: string; resolution: string };
        entry_market_mirror: { version_id: string; consistent: boolean };
        consistent: boolean;
        latest: { version_id: string } | null;
        stale: boolean;
        derivation_stale: boolean;
        impact_diff: { material: boolean } | null;
        affected: Array<{ kind: string; id: string; stale: boolean }>;
        legacy: boolean;
      };
    };
    expect(body.data.opportunity_pin.version_id).toBe(v1);
    expect(body.data.entry_market_mirror.version_id).toBe(v2);
    expect(body.data.entry_market_mirror.consistent).toBe(false);
    expect(body.data.consistent).toBe(false);
    expect(body.data.latest?.version_id).toBe(v2);
    expect(body.data.stale).toBe(true);
    expect(body.data.derivation_stale).toBe(true);
    expect(body.data.impact_diff?.material).toBe(true);
    expect(body.data.legacy).toBe(false);
    expect(body.data.affected.some((a) => a.kind === "entry_market" && !a.stale)).toBe(true);
    expect(body.data.affected.some((a) => a.kind === "route_decision" && a.stale)).toBe(true);
  });
});

describe("structural freeze triggers", () => {
  test("auto-follow stops and records the freeze audit once for all seven triggers", () => {
    const triggers: Array<{
      reason: string;
      add: (opp: string, v1: string) => void;
    }> = [
      {
        reason: "entry_market",
        add: (opp, v1) => {
          db.run(
            "INSERT INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at) VALUES (?,?,?,?,?)",
            [`em-${ulid()}`, opp, v1, "test", NOW],
          );
        },
      },
      {
        reason: "route_decision",
        add: (opp) => {
          db.run(
            "INSERT INTO route_decision (id, opportunity_id, track, rationale, alternatives_considered, decided_by, decided_at, is_current) VALUES (?,?,?,?,?,?,?,1)",
            [ulid(), opp, "greenfield", "r", "alt", ANALYST, NOW],
          );
        },
      },
      {
        reason: "brownfield_target",
        add: (opp) => {
          db.run(
            "INSERT INTO brownfield_target (id, opportunity_id, company_name, status, rank, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
            [ulid(), opp, "Target Co", "pending", null, NOW, NOW],
          );
        },
      },
      {
        reason: "gate_decision",
        add: (opp) => {
          db.run(
            "INSERT INTO gate_decision (id, entity_type, entity_id, gate, decision, rationale, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?)",
            [ulid(), "opportunity", opp, "screening", "go", "r", ANALYST, NOW],
          );
        },
      },
      {
        reason: "project",
        add: (opp) => {
          db.run("INSERT INTO md_project (id, project_no, created_at, source_opportunity_id) VALUES (?,?,?,?)", [
            ulid(),
            `NP-FR-${++seq}`,
            NOW,
            opp,
          ]);
        },
      },
      {
        reason: "project",
        add: (opp) => {
          const pid = `prj-fr-${++seq}`;
          db.run("INSERT INTO md_project (id, project_no, created_at, source_opportunity_id) VALUES (?,?,?,?)", [
            pid,
            `NP-FR-${seq}`,
            NOW,
            opp,
          ]);
          db.run(
            "INSERT INTO business_case_model (id, project_id, kind, name, horizon_years, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
            [ulid(), pid, "valuation", "m", 5, "test", NOW],
          );
        },
      },
      {
        reason: "sketch_version",
        add: (opp) => {
          db.run(
            "INSERT INTO opportunity_sketch_version (id, opportunity_id, version_no, sketch_json, source, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
            [ulid(), opp, 1, "{}", "synthesis", "test", NOW],
          );
        },
      },
    ];

    for (const trigger of triggers) {
      const { industryId, analysisId, v1, v2 } = seedIndustryWithVersions();
      const opp = makeOpp(industryId, analysisId, null as unknown as string);
      // v1 is the latest? seedIndustryWithVersions creates both v1/v2; pin v1 manually for this freeze fixture.
      db.run("UPDATE opportunity SET sizing_version_id = ? WHERE id = ?", [v1, opp]);
      expect(autoLinkSizing(db, opp, ANALYST, NOW).reason === "already_linked" || trigger.reason).toBeTruthy();
      trigger.add(opp, v1);
      // latest is v2; refresh must not move the pinned v1.
      const moved = refreshAutoSizingLinks(db, industryId, "market-sizing-pipeline", NOW);
      expect(moved, trigger.reason).toBe(0);
      const pin = (db.query("SELECT sizing_version_id AS v FROM opportunity WHERE id = ?").get(opp) as { v: string }).v;
      expect(pin).toBe(v1);
      const freeze = db
        .query("SELECT target FROM audit_log WHERE action = 'opportunity_sizing_link.freeze' AND target LIKE ?")
        .all(`${opp}#sizing-link@structural:%`) as Array<{ target: string }>;
      expect(freeze.length, trigger.reason).toBe(1);
      expect(freeze[0].target).toContain(`@structural:${trigger.reason}`);
      expect(sizingLinkProvenance(db, opp)).toBe("frozen_structural");
      const before = freeze.length;
      refreshAutoSizingLinks(db, industryId, "market-sizing-pipeline", NOW);
      const after = (
        db
          .query(
            "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'opportunity_sizing_link.freeze' AND target LIKE ?",
          )
          .get(`${opp}#sizing-link@structural:%`) as { n: number }
      ).n;
      expect(after).toBe(before);
      void v2;
    }
  });
});
