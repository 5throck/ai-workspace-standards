// S8 multilingual localization wave regression (ADR-0230, design
// 2026-12-19-multilingual-coverage §8 S8): read overlays over
// localized_content for business-case model/line/simulation notes,
// target-costing rationale/levers, WACC component/subject rationale,
// financial-analysis rationale, business-goals/target-check reason basis,
// explicit ja data-row support, and write-path locale capture.
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-multilingual-s8-routes.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const NOW = new Date().toISOString();
let cookie = "";
let projectId = "";
let seq = 0;

async function login(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

function insertLocalized(
  entityType: string,
  entityId: string,
  fieldPath: string,
  locale: string,
  content: string,
  opts: { isSource?: number; provenance?: string; sourceHash?: string } = {},
): void {
  db.run(
    `INSERT INTO localized_content
      (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
       source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
     VALUES (?,?,?,?,?,?,?,?, 'fresh', ?,?,NULL,NULL,'test-localizer',?,NULL,NULL)`,
    [
      ulid(),
      entityType,
      entityId,
      fieldPath,
      locale,
      content,
      opts.isSource ?? 0,
      opts.provenance ?? "machine_translated",
      opts.sourceHash ?? `src-${fieldPath}-${locale}`,
      `out-${fieldPath}-${locale}`,
      NOW,
    ],
  );
}

function seedProject(name: string): string {
  const id = ulid();
  db.run("INSERT INTO md_project (id, project_no, project_name, created_at) VALUES (?,?,?,?)", [
    id,
    `P-S8-${++seq}`,
    name,
    NOW,
  ]);
  db.run(
    "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
    [id, "s8-locale", "lead", "s8-locale", NOW, "s8 localization test"],
  );
  return id;
}

function seedCase(pid: string): { modelId: string; lineId: string; simId: string } {
  const modelId = ulid();
  const lineId = ulid();
  const simId = ulid();
  db.run(
    "INSERT INTO business_case_model (id, project_id, kind, name, horizon_years, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
    [modelId, pid, "valuation", "기준 시나리오 모델", 5, "business-case-generator", NOW],
  );
  db.run(
    "INSERT INTO business_case_line (id, model_id, category, name, annual_amount_krw_m, start_year, growth_rate, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [lineId, modelId, "revenue", "매출", 10000, 1, 0.05, "시장 점유율 기준", "business-case-generator", NOW],
  );
  db.run(
    "INSERT INTO valuation_simulation (id, project_id, model_id, scenario, percentile, npv_krw_m, irr, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    [simId, pid, modelId, "base", "p50", 40000, 0.12, "seed=1; iterations=100; 낙관 편향 점검", NOW],
  );
  return { modelId, lineId, simId };
}

function seedTargetCost(pid: string): string {
  const id = ulid();
  db.run(
    `INSERT INTO target_costing_analysis
      (id, project_id, market_price, target_margin, allowable_cost, estimated_unit_cost, gap, gap_ratio,
       threshold_exceeded, levers_json, source, rationale, created_by, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      pid,
      12000,
      0.15,
      10200,
      11800,
      1600,
      0.1569,
      1,
      JSON.stringify(["설계-to-cost", "소싱 단가 협상"]),
      "user",
      "허용원가 초과",
      "tester",
      NOW,
    ],
  );
  return id;
}

beforeAll(async () => {
  await createUser(db, {
    userId: "s8-locale",
    role: "analyst",
    password: testPassword("s8-locale-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "s8-locale", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login("s8-locale", testPassword("s8-locale-123"));
  projectId = seedProject("S8 다국어 테스트");
});

afterAll(() => {
  resetDb();
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("S8 business-case read overlays", () => {
  test("GET /business-case overlays case name, line name/note and simulation note in en", async () => {
    const pid = seedProject("S8 overlay en");
    const { modelId, lineId, simId } = seedCase(pid);
    insertLocalized("business_case_model", modelId, "/name", "en", "Base scenario model");
    insertLocalized("business_case_line", lineId, "/name", "en", "Revenue");
    insertLocalized("business_case_line", lineId, "/note", "en", "Based on market share");
    insertLocalized("valuation_simulation", simId, "/note", "en", "seed=1; iterations=100; optimism bias check");

    const res = await nextRequest(`/api/projects/${pid}/business-case?locale=en`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { cases: Array<Record<string, any>> } };
    const c = body.data.cases.find((x) => x.id === modelId)!;
    expect(c.name).toBe("Base scenario model");
    expect(c._localization?.requested).toBe("en");
    expect(c._localization?.served["/name"]).toBe("en");
    const line = c.lines.find((l: { id: string }) => l.id === lineId);
    expect(line.name).toBe("Revenue");
    expect(line.note).toBe("Based on market share");
    expect(line._localization?.served["/note"]).toBe("en");
    const sim = c.simulations.find((s: { id: string }) => s.id === simId);
    expect(sim.note).toBe("seed=1; iterations=100; optimism bias check");
    expect(sim._localization?.requested).toBe("en");
  });

  test("ja data rows overlay through the same read path; missing translations fall back with metadata", async () => {
    const pid = seedProject("S8 overlay ja");
    const { modelId, lineId, simId } = seedCase(pid);
    insertLocalized("business_case_model", modelId, "/name", "ja", "基準シナリオモデル");
    insertLocalized("business_case_line", lineId, "/note", "ja", "市場シェア基準");
    insertLocalized("valuation_simulation", simId, "/note", "ja", "seed=1; iterations=100; 楽観バイアス点検");

    const res = await nextRequest(`/api/projects/${pid}/business-case?locale=ja`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { cases: Array<Record<string, any>> } };
    const c = body.data.cases.find((x) => x.id === modelId)!;
    expect(c.name).toBe("基準シナリオモデル");
    expect(c._localization?.served["/name"]).toBe("ja");
    const line = c.lines.find((l: { id: string }) => l.id === lineId);
    expect(line.note).toBe("市場シェア基準");
    expect(line.name).toBe("매출"); // no ja row -> source fallback
    expect(line._localization?.fallbacks).toContain("/name");
    expect(line._localization?.served["/name"]).toBe("ko");
    expect(c.simulations.find((s: { id: string }) => s.id === simId).note).toBe(
      "seed=1; iterations=100; 楽観バイアス点検",
    );
  });

  test("POST /business-case captures the writer locale in source rows", async () => {
    const pid = seedProject("S8 manual write");
    const res = await nextRequest(`/api/projects/${pid}/business-case`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        name: "Manual English case",
        kind: "valuation",
        locale: "en",
        lines: [{ category: "revenue", name: "English revenue", annual_amount_krw_m: 5000, note: "English note" }],
      }),
    });
    expect(res.status).toBe(201);
    const { id: modelId } = ((await res.json()) as { data: { id: string } }).data;
    const modelRows = db
      .query(
        "SELECT entity_type, entity_id, field_path, locale, is_source, content FROM localized_content WHERE entity_type = 'business_case_model' AND entity_id = ?",
      )
      .all(modelId) as Array<Record<string, unknown>>;
    expect(modelRows).toMatchObject([
      {
        entity_type: "business_case_model",
        entity_id: modelId,
        field_path: "/name",
        locale: "en",
        is_source: 1,
        content: "Manual English case",
      },
    ]);
    const lineRow = db
      .query(
        "SELECT lc.field_path, lc.locale, lc.is_source, lc.content FROM localized_content lc JOIN business_case_line l ON l.id = lc.entity_id WHERE l.model_id = ? ORDER BY lc.field_path",
      )
      .all(modelId) as Array<Record<string, unknown>>;
    expect(lineRow.map((r) => [r.field_path, r.locale, r.is_source, r.content])).toEqual([
      ["/name", "en", 1, "English revenue"],
      ["/note", "en", 1, "English note"],
    ]);
  });

  test("GET /business-case/generate/[runId] overlays cases too", async () => {
    const pid = seedProject("S8 run overlay");
    const { modelId } = seedCase(pid);
    insertLocalized("business_case_model", modelId, "/name", "en", "Run status case");
    const runId = ulid();
    db.run(
      `INSERT INTO process_run (id, entity_type, entity_id, project_id, spec_version, stage, status, source, started_by, started_at, finished_at, meta_json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [runId, "project", pid, pid, "2.2.0", "s8_generation_run", "done", "web", "s8-locale", NOW, NOW, "{}"],
    );
    const res = await nextRequest(`/api/projects/${pid}/business-case/generate/${runId}?locale=en`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { cases: Array<Record<string, any>> } };
    expect(body.data.cases.find((c) => c.id === modelId)?.name).toBe("Run status case");
  });
});

describe("S8 target-costing and WACC overlays", () => {
  test("GET /target-costing overlays rationale and levers in en/ja", async () => {
    const pid = seedProject("S8 target costing");
    const tcId = seedTargetCost(pid);
    insertLocalized("target_costing_analysis", tcId, "/rationale", "en", "Estimated unit cost exceeds allowable cost");
    insertLocalized("target_costing_analysis", tcId, "/levers/0", "en", "Design-to-cost");
    insertLocalized("target_costing_analysis", tcId, "/levers/1", "en", "Sourcing price negotiation");
    insertLocalized("target_costing_analysis", tcId, "/rationale", "ja", "許容原価を超過");
    insertLocalized("target_costing_analysis", tcId, "/levers/0", "ja", "設計コスト");
    insertLocalized("target_costing_analysis", tcId, "/levers/1", "ja", "調達単価交渉");

    const en = await nextRequest(`/api/projects/${pid}/target-costing?locale=en`, { headers: { cookie } });
    expect(en.status).toBe(200);
    const enBody = (await en.json()) as { data: { latest: Record<string, any> } };
    expect(enBody.data.latest.rationale).toBe("Estimated unit cost exceeds allowable cost");
    expect(enBody.data.latest.levers).toEqual(["Design-to-cost", "Sourcing price negotiation"]);
    expect(enBody.data.latest._localization?.requested).toBe("en");
    expect(enBody.data.latest._localization?.served["/levers/0"]).toBe("en");

    const ja = await nextRequest(`/api/projects/${pid}/target-costing?locale=ja`, { headers: { cookie } });
    const jaBody = (await ja.json()) as { data: { latest: Record<string, any> } };
    expect(jaBody.data.latest.rationale).toBe("許容原価を超過");
    expect(jaBody.data.latest.levers).toEqual(["設計コスト", "調達単価交渉"]);

    const ko = await nextRequest(`/api/projects/${pid}/target-costing?locale=ko`, { headers: { cookie } });
    const koBody = (await ko.json()) as { data: { latest: Record<string, any> } };
    expect(koBody.data.latest.rationale).toBe("허용원가 초과");
    expect(koBody.data.latest.levers).toEqual(["설계-to-cost", "소싱 단가 협상"]);
  });

  test("POST /target-costing writes source rows in the request locale", async () => {
    const pid = seedProject("S8 target costing write");
    const res = await nextRequest(`/api/projects/${pid}/target-costing`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        market_price: 1000,
        target_margin: 0.1,
        estimated_unit_cost: 950,
        levers: ["English lever"],
        rationale: "English target-cost rationale",
        locale: "en",
      }),
    });
    expect(res.status).toBe(201);
    const analysis = ((await res.json()) as { data: { analysis: { id: string; rationale: string; levers: string[] } } })
      .data.analysis;
    expect(analysis.rationale).toBe("English target-cost rationale");
    const rows = db
      .query(
        "SELECT field_path, locale, is_source, content FROM localized_content WHERE entity_type = 'target_costing_analysis' AND entity_id = ? ORDER BY field_path",
      )
      .all(analysis.id) as Array<Record<string, unknown>>;
    expect(rows.map((r) => [r.field_path, r.locale, r.is_source, r.content])).toEqual([
      ["/levers/0", "en", 1, "English lever"],
      ["/rationale", "en", 1, "English target-cost rationale"],
    ]);
  });

  test("GET /wacc overlays component rationale and exposes subject rationale fallback metadata", async () => {
    const pid = seedProject("S8 wacc overlay");
    const runId = ulid();
    const compId = ulid();
    db.run("INSERT INTO run (id, project_id, input_hash, created_by, created_at) VALUES (?,?,?,?,?)", [
      runId,
      pid,
      "hash-wacc-s8",
      "tester",
      NOW,
    ]);
    db.run(
      `INSERT INTO assumption (id, run_id, assumption_key, kind, value, rationale, as_of)
       VALUES (?,?,?,?,?,?,?)`,
      [compId, runId, "wacc.risk_free", "live", 0.0335, "국고채 3년 기준", "2026-09-10"],
    );
    insertLocalized("wacc_component", compId, "/rationale", "en", "3-year government bond basis");
    db.run(
      "UPDATE md_project SET wacc_subject = 'project_newco', wacc_subject_rationale = '신설 법인 기준', wacc_subject_decided_by = 's8-locale', wacc_subject_decided_at = ? WHERE id = ?",
      [NOW, pid],
    );

    const res = await nextRequest(`/api/projects/${pid}/wacc?locale=en`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const data = (await res.json()).data as {
      components: Array<Record<string, any>>;
      subject: Record<string, any>;
    };
    const comp = data.components.find((c) => c.key === "wacc.risk_free")!;
    expect(comp.rationale).toBe("3-year government bond basis");
    expect(comp._localization?.requested).toBe("en");
    expect(data.subject.rationale).toBe("신설 법인 기준");
    expect(data.subject._localization?.requested).toBe("en");
    expect(data.subject._localization?.fallbacks).toContain("/rationale");
    expect(data.subject._localization?.served["/rationale"]).toBe("ko");
  });

  test("POST /wacc captures component rationale source locale", async () => {
    const pid = seedProject("S8 wacc write");
    const components = [
      {
        key: "wacc.risk_free",
        value: 0.0335,
        kind: "live",
        source_label: "BOK ECOS",
        rationale: "Bond basis",
        as_of: "2026-09-10",
      },
      {
        key: "wacc.erp",
        value: 0.063,
        kind: "live",
        source_label: "Damodaran",
        rationale: "Equity premium",
        as_of: "2026-01",
      },
      {
        key: "wacc.size_premium",
        value: 0.015,
        kind: "user",
        source_label: "Internal",
        rationale: "Size premium basis",
      },
      { key: "wacc.beta_levered", value: 1.35, kind: "derived", rationale: "Regression beta" },
      { key: "wacc.beta_r2", value: 0.68, kind: "derived", rationale: "Regression R2" },
      { key: "wacc.beta_vol_asset", value: 0.284, kind: "derived", rationale: "Asset volatility" },
      { key: "wacc.beta_vol_market", value: 0.172, kind: "derived", rationale: "Market volatility" },
      { key: "wacc.observed_de", value: 0.9, kind: "live", source_label: "DART", rationale: "Observed D/E" },
      { key: "wacc.debt_spread", value: 0.021, kind: "live", source_label: "KIS", rationale: "Spread basis" },
      { key: "wacc.target_de", value: 0.6, kind: "user", source_label: "Plan", rationale: "Target D/E" },
      { key: "wacc.tax_rate", value: 0.22, kind: "user", source_label: "Law", rationale: "Statutory tax" },
    ];
    const { assembleDerivation } = await import("../../db/lib/wacc-components.ts");
    const wacc = assembleDerivation(components).computed.wacc!;
    const res = await nextRequest(`/api/projects/${pid}/wacc`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ wacc, mode: "capm", components, rationale: "English CAPM session", locale: "en" }),
    });
    expect(res.status).toBe(201);
    const { run_id: runId } = ((await res.json()) as { data: { run_id: string } }).data;
    const sourceRows = db
      .query(
        `SELECT lc.entity_type, lc.field_path, lc.locale, lc.is_source, lc.content
         FROM localized_content lc JOIN assumption a ON a.id = lc.entity_id
         WHERE a.run_id = ? AND lc.entity_type = 'wacc_component' ORDER BY a.assumption_key, lc.field_path`,
      )
      .all(runId) as Array<Record<string, unknown>>;
    expect(sourceRows.length).toBeGreaterThan(0);
    for (const row of sourceRows) {
      expect(row.entity_type).toBe("wacc_component");
      expect(row.field_path).toBe("/rationale");
      expect(row.locale).toBe("en");
      expect(row.is_source).toBe(1);
    }
    expect(sourceRows.some((r) => String(r.content).includes("Bond basis"))).toBe(true);
  });
});

describe("S8 financial-analysis, business-goals and target-check", () => {
  test("GET /financial-analysis attaches stored-text metadata for the linking rationale", async () => {
    const pid = seedProject("S8 financial analysis");
    const companyId = ulid();
    db.run("INSERT INTO md_company (id, name_ko, created_at) VALUES (?,?,?)", [companyId, "테스트회사", NOW]);
    db.run("UPDATE md_project SET company_id = ?, subject_company_rationale = '연결 근거' WHERE id = ?", [
      companyId,
      pid,
    ]);
    const res = await nextRequest(`/api/projects/${pid}/financial-analysis?locale=en`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const data = (await res.json()).data as { company: Record<string, any> };
    expect(data.company.rationale).toBe("연결 근거");
    expect(data.company._localization?.requested).toBe("en");
    expect(data.company._localization?.fallbacks).toContain("/rationale");
    expect(data.company._localization?.served["/rationale"]).toBe("ko");
  });

  test("GET /business-goals and POST capture content_locale; goal metadata shows the author locale", async () => {
    const pid = seedProject("S8 business goals");
    const create = await nextRequest(`/api/projects/${pid}/business-goals`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        action: "create",
        metric_key: "npv",
        target_value: 50000,
        rationale: "English goal rationale",
        source_note: "English source note",
        locale: "en",
      }),
    });
    expect(create.status).toBe(201);
    const created = ((await create.json()) as { data: { goal: Record<string, any> } }).data.goal;
    expect(created.content_locale).toBe("en");

    const res = await nextRequest(`/api/projects/${pid}/business-goals?locale=ja`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { goals: Array<Record<string, any>>; presets: Array<Record<string, any>> };
    };
    const goal = body.data.goals.find((g) => g.id === created.id)!;
    expect(goal.content_locale).toBe("en");
    expect(goal._localization?.requested).toBe("ja");
    // Author locale en is not ja -> ja falls back per registry chain (served en).
    expect(goal._localization?.served["/rationale"]).toBe("en");
    expect(goal._localization?.fallbacks).toContain("/rationale");
    expect(body.data.presets.find((p) => p.key === "npv")?.label).toBe("NPV\uFF08採用シナリオ p50\uFF09");

    const en = await nextRequest(`/api/projects/${pid}/business-goals?locale=en`, { headers: { cookie } });
    const enGoal = ((await en.json()) as { data: { goals: Array<Record<string, any>> } }).data.goals.find(
      (g) => g.id === created.id,
    )!;
    expect(enGoal._localization?.fallbacks).toEqual([]);
    expect(enGoal._localization?.served["/rationale"]).toBe("en");
  });

  test("GET /target-check localizes the reason basis and attaches rationale metadata", async () => {
    const pid = seedProject("S8 target check");
    db.run(
      `INSERT INTO project_business_goal (id, project_id, metric_key, direction, target_value, rationale, content_locale, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [ulid(), pid, "npv", "gte", 50000, "English goal rationale", "en", "s8-locale", NOW],
    );
    const en = await nextRequest(`/api/projects/${pid}/target-check?locale=en`, { headers: { cookie } });
    expect(en.status).toBe(200);
    const enBody = (await en.json()) as { data: { entries: Array<Record<string, any>> } };
    const entry = enBody.data.entries.find((e) => e.metric_key === "npv")!;
    expect(entry.actual_basis).not.toMatch(/[\uAC00-\uD7A3]/);
    expect(entry.actual_basis).toContain("No Business Case to judge");
    expect(entry._localization?.requested).toBe("en");
    expect(entry._localization?.served["/rationale"]).toBe("en");

    const ja = await nextRequest(`/api/projects/${pid}/target-check?locale=ja`, { headers: { cookie } });
    const jaBody = (await ja.json()) as { data: { entries: Array<Record<string, any>> } };
    const jaEntry = jaBody.data.entries.find((e) => e.metric_key === "npv")!;
    // ja catalog is preview/partial: registry chain falls back to en then ko; no Hangul leaks.
    expect(jaEntry.actual_basis).not.toMatch(/[\uAC00-\uD7A3]/);
  });
});
