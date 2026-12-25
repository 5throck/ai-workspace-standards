// S9–S12 multilingual localization wave regression (design 2026-12-19-
// multilingual-coverage §8 rows S9–S12): read overlays over localized_content
// for DD findings/interviews/risk ledger, S10 deal structure/financing/
// incentives/sites/permits, S11 IC package/gate decisions/review steps, and
// S12 milestones/partners/transition decisions; class-3 human fields keep
// their content_locale metadata and are never machine-translated; explicit
// ja data rows overlay through the same read path.
import { testDataPath } from "../helpers/test-data-path.ts";
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-multilingual-s9-s12-routes.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
// Deterministic route tests: never call the live LLM configured in the root
// .env (the gate-brief and monitoring-brief routes otherwise take the LLM
// path, making responses nondeterministic and slow).
const LLM_ENV_KEYS = [
  "CO_NEWBIZ_LLM_PROVIDER",
  "CO_NEWBIZ_LLM_API_KEY",
  "CO_NEWBIZ_LLM_MODEL",
  "CO_NEWBIZ_LLM_BASE_URL",
] as const;
const PREV_LLM_ENV = Object.fromEntries(LLM_ENV_KEYS.map((key) => [key, process.env[key]]));
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
process.env.CO_NEWBIZ_LLM_API_KEY = "";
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
): void {
  db.run(
    `INSERT INTO localized_content
      (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
       source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
     VALUES (?,?,?,?,?,?,0,'machine_translated','fresh',?,?,'i18n.localize_fields',NULL,'localization-job',?,NULL,NULL)`,
    [
      ulid(),
      entityType,
      entityId,
      fieldPath,
      locale,
      content,
      `src-${fieldPath}-${locale}`,
      `out-${fieldPath}-${locale}`,
      NOW,
    ],
  );
}

function seedProject(name: string, track: string | null = null): string {
  const id = ulid();
  db.run("INSERT INTO md_project (id, project_no, project_name, created_at, track) VALUES (?,?,?,?,?)", [
    id,
    `P-S912-${++seq}`,
    name,
    NOW,
    track,
  ]);
  db.run(
    "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
    [id, "s912-locale", "lead", "s912-locale", NOW, "s9-s12 localization test"],
  );
  return id;
}

function req(path: string, init: RequestInit = {}) {
  return nextRequest(path, init);
}

beforeAll(async () => {
  await createUser(db, {
    userId: "s912-locale",
    role: "analyst",
    password: testPassword("s912-locale-123"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "s912-locale", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login("s912-locale", testPassword("s912-locale-123"));
});

afterAll(() => {
  resetDb();
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  for (const key of LLM_ENV_KEYS) {
    const prev = PREV_LLM_ENV[key];
    if (prev === undefined) delete process.env[key];
    else process.env[key] = prev;
  }
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("S9 DD findings, interviews and risk ledger overlays", () => {
  test("GET /dd overlays a model-generated finding in en and ja", async () => {
    const pid = seedProject("S9 finding overlay");
    const fid = ulid();
    db.run(
      "INSERT INTO dd_finding (id, project_id, category, description, value_impact, created_at, target_id) VALUES (?,?,?,?,?,?,NULL)",
      [fid, pid, "commercial", "고객 집중도 위험", -500, NOW],
    );
    insertLocalized("dd_finding", fid, "/description", "en", "Customer concentration risk");
    insertLocalized("dd_finding", fid, "/description", "ja", "顧客集中リスク");

    const en = await req(`/api/projects/${pid}/dd?locale=en`, { headers: { cookie } });
    expect(en.status).toBe(200);
    const enFinding = ((await en.json()) as any).data.findings.find((f: any) => f.id === fid);
    expect(enFinding.description).toBe("Customer concentration risk");
    expect(enFinding._localization?.served["/description"]).toBe("en");

    const ja = await req(`/api/projects/${pid}/dd?locale=ja`, { headers: { cookie } });
    const jaFinding = ((await ja.json()) as any).data.findings.find((f: any) => f.id === fid);
    expect(jaFinding.description).toBe("顧客集中リスク");
    expect(jaFinding._localization?.served["/description"]).toBe("ja");
  });

  test("POST /dd/findings records content_locale and human text is not claimed translated", async () => {
    const pid = seedProject("S9 finding write");
    const created = await req(`/api/projects/${pid}/dd/findings`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ category: "legal", description: "English finding text", locale: "en" }),
    });
    expect(created.status).toBe(201);
    const createdData = (await created.json()) as any;
    expect(createdData.data.content_locale).toBe("en");
    const row = db
      .query("SELECT content_locale, description FROM dd_finding WHERE id = ?")
      .get(createdData.data.id) as {
      content_locale: string;
      description: string;
    };
    expect(row).toEqual({ content_locale: "en", description: "English finding text" });

    const ja = await req(`/api/projects/${pid}/dd?locale=ja`, { headers: { cookie } });
    const finding = ((await ja.json()) as any).data.findings.find((f: any) => f.id === createdData.data.id);
    expect(finding.description).toBe("English finding text");
    expect(finding._localization?.served["/description"]).toBe("en");
    expect(finding._localization?.provenance["/description"]).toBe("human_edited");
  });

  test("POST /interviews captures content_locale and GET returns human-text metadata", async () => {
    const pid = seedProject("S9 interview");
    const created = await req(`/api/projects/${pid}/interviews`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        interviewee: "Expert A",
        topic: "Pricing",
        response_summary: "English interview summary",
        evidence_ref: "log#1",
        locale: "en",
      }),
    });
    expect(created.status).toBe(201);
    const ja = await req(`/api/projects/${pid}/interviews?locale=ja`, { headers: { cookie } });
    expect(ja.status).toBe(200);
    const row = ((await ja.json()) as any).data.interviews[0];
    expect(row.response_summary).toBe("English interview summary");
    expect(row.content_locale).toBe("en");
    expect(row._localization?.provenance["/response_summary"]).toBe("human_edited");
    expect(row._localization?.served["/response_summary"]).toBe("en");
  });

  test("risk-heatmap overlays the assessment mitigation and its metadata", async () => {
    const pid = seedProject("S9 risk heatmap");
    const fid = "heat-finding";
    db.run(
      "INSERT INTO dd_finding (id, project_id, category, description, value_impact, created_at, target_id) VALUES (?,?,?,?,?,?,NULL)",
      [fid, pid, "commercial", "고객 집중도", -100, NOW],
    );
    const rid = ulid();
    db.run(
      `INSERT INTO risk_assessment_ledger (id, project_id, item_key, likelihood, impact, mitigation, recorded_by, recorded_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      [rid, pid, `dd:${fid}`, 2, 3, "보증보험 가입", "s912-locale", NOW],
    );
    insertLocalized("risk_assessment_ledger", rid, "/mitigation", "en", "Purchase a surety bond");
    const res = await req(`/api/projects/${pid}/risk-heatmap?locale=en`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const item = ((await res.json()) as any).data.items.find((i: any) => i.key === `dd:${fid}`);
    expect(item.mitigation).toBe("Purchase a surety bond");
    expect(item._localization?.served["/mitigation"]).toBe("en");
  });

  test("risk-assessment GET overlays ledger mitigation from localized_content", async () => {
    const pid = seedProject("S9 risk ledger");
    const rid = ulid();
    db.run(
      `INSERT INTO risk_assessment_ledger (id, project_id, item_key, likelihood, impact, mitigation, recorded_by, recorded_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      [rid, pid, "dd:1", 2, 3, "보증보험 가입", "s912-locale", NOW],
    );
    insertLocalized("risk_assessment_ledger", rid, "/mitigation", "en", "Purchase a surety bond");
    insertLocalized("risk_assessment_ledger", rid, "/mitigation", "ja", "保証保険に加入");
    for (const [loc, expected] of [
      ["en", "Purchase a surety bond"],
      ["ja", "保証保険に加入"],
    ] as const) {
      const res = await req(`/api/projects/${pid}/risk-assessment?locale=${loc}`, { headers: { cookie } });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.data.overrides["dd:1"].mitigation).toBe(expected);
      expect(data.data.overrides["dd:1"]._localization?.served["/mitigation"]).toBe(loc);
      expect(data.data.history[0].mitigation).toBe(expected);
      expect(data.data.history[0]._localization?.served["/mitigation"]).toBe(loc);
    }
  });
});

describe("S10 deal structure, financing, incentives, sites and permits overlays", () => {
  test("POST /deal-structure records content_locale and GET returns class-3 metadata", async () => {
    const pid = seedProject("S10 hypothesis");
    const created = await req(`/api/projects/${pid}/deal-structure`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        action: "hypothesize",
        vehicle: "spc",
        tax_structure_note: "English tax note",
        liability_isolation_note: "English isolation note",
        financing_leverage_note: "English leverage note",
        exit_structure_note: "English exit note",
        rationale: "English structure rationale",
        locale: "en",
      }),
    });
    expect(created.status).toBe(201);
    const createdData = (await created.json()) as any;
    expect(createdData.data.content_locale).toBe("en");
    const ja = await req(`/api/projects/${pid}/deal-structure?locale=ja`, { headers: { cookie } });
    expect(ja.status).toBe(200);
    const hyp = ((await ja.json()) as any).data.hypotheses[0];
    expect(hyp.rationale).toBe("English structure rationale");
    expect(hyp._localization?.provenance["/rationale"]).toBe("human_edited");
    expect(hyp._localization?.served["/rationale"]).toBe("en");
  });

  test("financing entries, incentives, sites and permits overlay localized rows", async () => {
    const pid = seedProject("S10 registers");
    const entryId = ulid();
    db.run(
      `INSERT INTO financing_sources_uses (id, project_id, kind, name, amount_krw_m, note, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      [entryId, pid, "source", "자기자본", 500, "내부 승인", "s912-locale", NOW],
    );
    insertLocalized("financing_sources_uses", entryId, "/name", "en", "Equity");
    insertLocalized("financing_sources_uses", entryId, "/note", "en", "Internal approval");
    insertLocalized("financing_sources_uses", entryId, "/name", "ja", "自己資本");

    const incId = ulid();
    db.run(
      `INSERT INTO incentive (id, project_id, direction, type, program_name, clawback_rule, status)
       VALUES (?,?,?,?,?,?,?)`,
      [incId, pid, "prospective", "region_subsidy", "지원금", "3년 내 이전 시 환수", "prospective"],
    );
    insertLocalized("incentive", incId, "/clawback_rule", "en", "Clawback if relocated within 3 years");

    const siteId = ulid();
    db.run(
      `INSERT INTO site (id, project_id, name, note, infra_notes, labor_notes, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [siteId, pid, "A site", "후보지 메모", "전력 확보", "인력 풀", "s912-locale", NOW, NOW],
    );
    insertLocalized("site", siteId, "/note", "en", "Candidate site note");
    insertLocalized("site", siteId, "/infra_notes", "en", "Power secured");

    const permitId = ulid();
    db.run("INSERT INTO permit (id, project_id, name, agency, statutory_days, status) VALUES (?,?,?,?,?,?)", [
      permitId,
      pid,
      "건축허가",
      "시청",
      30,
      "not_started",
    ]);
    insertLocalized("permit", permitId, "/name", "en", "Building permit");
    const certId = ulid();
    db.run("INSERT INTO certification (id, project_id, name, agency, status) VALUES (?,?,?,?,?)", [
      certId,
      pid,
      "ISO 9001",
      "인증기관",
      "not_started",
    ]);
    insertLocalized("certification", certId, "/agency", "ja", "認証機関");

    const dealEn = await req(`/api/projects/${pid}/deal-structure?locale=en`, { headers: { cookie } });
    const entry = ((await dealEn.json()) as any).data.financing.entries.find((e: any) => e.id === entryId);
    expect(entry.name).toBe("Equity");
    expect(entry.note).toBe("Internal approval");
    expect(entry._localization?.served["/name"]).toBe("en");

    const dealJa = await req(`/api/projects/${pid}/deal-structure?locale=ja`, { headers: { cookie } });
    const entryJa = ((await dealJa.json()) as any).data.financing.entries.find((e: any) => e.id === entryId);
    expect(entryJa.name).toBe("自己資本");
    expect(entryJa._localization?.served["/name"]).toBe("ja");

    const inc = await req(`/api/projects/${pid}/incentives?locale=en`, { headers: { cookie } });
    const incRow = ((await inc.json()) as any).data.incentives.find((r: any) => r.id === incId);
    expect(incRow.clawback_rule).toBe("Clawback if relocated within 3 years");
    expect(incRow._localization?.served["/clawback_rule"]).toBe("en");

    const sites = await req(`/api/projects/${pid}/sites?locale=en`, { headers: { cookie } });
    const siteRow = ((await sites.json()) as any).data.sites.find((r: any) => r.id === siteId);
    expect(siteRow.note).toBe("Candidate site note");
    expect(siteRow.infra_notes).toBe("Power secured");
    expect(siteRow.labor_notes).toBe("인력 풀");
    expect(siteRow._localization?.served["/labor_notes"]).toBe("ko");

    const permitsEn = await req(`/api/projects/${pid}/permits?locale=en`, { headers: { cookie } });
    const permitData = (await permitsEn.json()) as any;
    expect(permitData.data.permits.find((r: any) => r.id === permitId).name).toBe("Building permit");
    const permitsJa = await req(`/api/projects/${pid}/permits?locale=ja`, { headers: { cookie } });
    const certRow = ((await permitsJa.json()) as any).data.certifications.find((r: any) => r.id === certId);
    expect(certRow.agency).toBe("認証機関");
    expect(certRow._localization?.served["/agency"]).toBe("ja");
  });
});

describe("S11 IC package, gate decisions and review steps overlays", () => {
  function seedAdoptedCase(pid: string): string {
    const modelId = ulid();
    db.run(
      "INSERT INTO business_case_model (id, project_id, kind, name, horizon_years, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
      [modelId, pid, "valuation", "기준 시나리오", 5, "s912-locale", NOW],
    );
    const runId = ulid();
    db.run(
      `INSERT INTO process_run (id, entity_type, entity_id, project_id, spec_version, stage, status, source, started_by, started_at, finished_at, meta_json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        runId,
        "project",
        pid,
        pid,
        "2.2.0",
        "s8_case_adopt",
        "done",
        "web",
        "s912-locale",
        NOW,
        NOW,
        JSON.stringify({ model_id: modelId }),
      ],
    );
    return modelId;
  }

  test("GET /ic-package overlays findings, adopted case and hypothesis; human rationale gets metadata", async () => {
    const pid = seedProject("S11 ic package");
    const modelId = seedAdoptedCase(pid);
    insertLocalized("business_case_model", modelId, "/name", "en", "Base scenario");
    insertLocalized("business_case_model", modelId, "/name", "ja", "基準シナリオ");
    const findingId = ulid();
    db.run(
      "INSERT INTO dd_finding (id, project_id, category, description, value_impact, created_at, target_id) VALUES (?,?,?,?,?,?,NULL)",
      [findingId, pid, "commercial", "핵심 고객 위험", -100, NOW],
    );
    insertLocalized("dd_finding", findingId, "/description", "en", "Key customer risk");
    const hypId = ulid();
    db.run(
      `INSERT INTO deal_structure_hypothesis (id, project_id, vehicle, hypothesized_by, hypothesized_at, rationale, content_locale)
       VALUES (?,?,?,?,?,?,?)`,
      [hypId, pid, "spc", "s912-locale", NOW, "English hypothesis rationale", "en"],
    );
    insertLocalized("deal_structure_hypothesis", hypId, "/rationale", "en", "English hypothesis rationale");
    db.run(
      `INSERT INTO gate_decision (id, entity_type, entity_id, gate, decision, rationale, decided_by, decided_at, content_locale)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [ulid(), "project", pid, "entity_ic", "hold", "Hold reason as entered", "s912-locale", NOW, "en"],
    );

    const en = await req(`/api/projects/${pid}/ic-package?locale=en`, { headers: { cookie } });
    expect(en.status).toBe(200);
    const enData = (await en.json()) as any;
    expect(enData.data.dd.findings.find((f: any) => f.id === findingId).description).toBe("Key customer risk");
    expect(enData.data.business_case.adopted.name).toBe("Base scenario");
    expect(enData.data.deal_structure.latest_hypothesis.rationale).toBe("English hypothesis rationale");
    expect(enData.data.deal_structure.latest_hypothesis._localization?.provenance["/rationale"]).toBe("human_edited");
    const gateHistory = enData.data.gates.history.find((h: any) => h.rationale.includes("Hold reason"));
    expect(gateHistory.rationale).toContain("Hold reason as entered");
    expect(gateHistory._localization?.served["/rationale"]).toBe("en");

    const ja = await req(`/api/projects/${pid}/ic-package?locale=ja`, { headers: { cookie } });
    const jaData = (await ja.json()) as any;
    expect(jaData.data.business_case.adopted.name).toBe("基準シナリオ");
  });

  test("gate-brief resolves body locale and uses localized findings in its context", async () => {
    const pid = seedProject("S11 gate brief");
    const fid = ulid();
    db.run(
      "INSERT INTO dd_finding (id, project_id, category, description, value_impact, created_at, target_id) VALUES (?,?,?,?,?,?,NULL)",
      [fid, pid, "commercial", "고객 이탈 위험", -100, NOW],
    );
    insertLocalized("dd_finding", fid, "/description", "en", "Customer attrition risk");
    const res = await req(`/api/projects/${pid}/gate-brief`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ gate: "dd", locale: "en" }),
    });
    expect(res.status).toBe(200);
    const data = ((await res.json()) as any).data;
    expect(data.note).not.toMatch(/[\uAC00-\uD7A3]/);
    expect(data.manifest.join(" ")).not.toMatch(/[\uAC00-\uD7A3]/);
    expect(data.brief.key_evidence.join("\n")).toContain("Customer attrition risk");
  });

  test("gate-decisions POST captures content_locale and GET returns human-text metadata", async () => {
    const pid = seedProject("S11 gate decision");
    const created = await req(`/api/projects/${pid}/gate-decisions`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        gate: "dd",
        decision: "hold",
        rationale: "English hold rationale",
        missing_artifacts: ["missing brief"],
        locale: "en",
      }),
    });
    expect(created.status).toBe(201);
    const row = db
      .query("SELECT content_locale FROM gate_decision WHERE entity_type = 'project' AND entity_id = ?")
      .get(pid) as {
      content_locale: string | null;
    };
    expect(row.content_locale).toBe("en");
    const ja = await req(`/api/projects/${pid}/gate-decisions?locale=ja`, { headers: { cookie } });
    const list = ((await ja.json()) as any).data.history[0];
    expect(list.rationale).toContain("English hold rationale");
    expect(list._localization?.provenance["/rationale"]).toBe("human_edited");
    expect(list._localization?.served["/rationale"]).toBe("en");
  });

  test("ic-review-steps records content_locale and overlays an explicit payload note", async () => {
    const pid = seedProject("S11 steps");
    const created = await req(`/api/projects/${pid}/ic-review-steps`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        action: "record",
        procedure: "entity-ic-review",
        step_id: "3",
        evidence_ref: "memo:1",
        locale: "en",
      }),
    });
    // step 3 is snapshot-only; use a ledger step instead (group review step 2).
    expect([201, 400]).toContain(created.status);
    const rec = await req(`/api/projects/${pid}/ic-review-steps`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        action: "record",
        procedure: "group-investment-review",
        step_id: "2",
        evidence_ref: "doc:overlap",
        payload: { note: "English step note for overlay" },
        locale: "en",
      }),
    });
    expect(rec.status).toBe(201);
    const createdRow = ((await rec.json()) as any).data;
    expect(createdRow.content_locale).toBe("en");
    insertLocalized("ic_review_step_record", createdRow.id, "/payload/note", "en", "Translated step note");
    const en = await req(`/api/projects/${pid}/ic-review-steps?locale=en`, { headers: { cookie } });
    expect(en.status).toBe(200);
    const view = ((await en.json()) as any).data;
    const step = view.group.find((s: any) => s.id === "2");
    expect(step.latest.payload_json).toContain("Translated step note");
    expect(step.latest._localization?.served["/payload/note"]).toBe("en");
  });
});

describe("S12 milestones, partners, transition decisions and execution baseline locale", () => {
  test("milestones capture content_locale and return class-3 metadata", async () => {
    const pid = seedProject("S12 milestones");
    const created = await req(`/api/projects/${pid}/milestones`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        title: "English milestone title",
        due_date: "2027-01-01",
        notes: "English note",
        locale: "en",
      }),
    });
    expect(created.status).toBe(201);
    const createdData = (await created.json()) as any;
    expect(createdData.data.content_locale).toBe("en");
    const ja = await req(`/api/projects/${pid}/milestones?locale=ja`, { headers: { cookie } });
    const milestone = ((await ja.json()) as any).data.milestones[0];
    expect(milestone.title).toBe("English milestone title");
    expect(milestone._localization?.provenance["/title"]).toBe("human_edited");
    expect(milestone._localization?.served["/title"]).toBe("en");
  });

  test("partner findings capture content_locale and GET returns metadata", async () => {
    const pid = seedProject("S12 partners");
    const partnerId = ulid();
    db.run("INSERT INTO partner_candidate (id, project_id, name, partner_type) VALUES (?,?,?,?)", [
      partnerId,
      pid,
      "Partner A",
      "jv",
    ]);
    const created = await req(`/api/projects/${pid}/partners/${partnerId}/findings`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ workstream: "general", severity: "amber", description: "English finding", locale: "en" }),
    });
    expect(created.status).toBe(201);
    const createdData = (await created.json()) as any;
    expect(createdData.data.content_locale).toBe("en");
    const ja = await req(`/api/projects/${pid}/partners?locale=ja`, { headers: { cookie } });
    const partner = ((await ja.json()) as any).data.partners[0];
    expect(partner.findings[0].description).toBe("English finding");
    expect(partner.findings[0]._localization?.provenance["/description"]).toBe("human_edited");
    expect(partner.findings[0]._localization?.served["/description"]).toBe("en");
  });

  test("scorecard overlays transition decision rationale from localized_content", async () => {
    const pid = seedProject("S12 scorecard");
    const runId = ulid();
    db.run("INSERT INTO run (id, project_id, label, input_hash, created_by, created_at) VALUES (?,?,?,?,?,?)", [
      runId,
      pid,
      "recorder",
      "h-s12",
      "s912-locale",
      NOW,
    ]);
    const decisionId = ulid();
    db.run(
      `INSERT INTO venture_transition_decision (id, run_id, project_id, review_cycle, decision, decided_by, decided_at, rationale, learning_capture, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        decisionId,
        runId,
        pid,
        "2026-Q4",
        "next_tranche_released",
        "venture-portfolio-ic",
        NOW,
        "다음 트랜치 집행 근거",
        "학습",
        NOW,
      ],
    );
    insertLocalized("venture_transition_decision", decisionId, "/rationale", "en", "Next tranche release rationale");
    insertLocalized("venture_transition_decision", decisionId, "/rationale", "ja", "次トランシェ実行の根拠");
    for (const [loc, expected] of [
      ["en", "Next tranche release rationale"],
      ["ja", "次トランシェ実行の根拠"],
    ] as const) {
      const res = await req(`/api/projects/${pid}/scorecard?locale=${loc}`, { headers: { cookie } });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.data.decisions.latest.rationale).toBe(expected);
      expect(data.data.decisions.latest._localization?.served["/rationale"]).toBe(loc);
    }
  });

  test("monitoring-brief renders deterministic manifest/note/fallback in en without Hangul", async () => {
    const pid = seedProject("S12 monitoring brief", "greenfield");
    const res = await req(`/api/projects/${pid}/monitoring-brief`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ locale: "en" }),
    });
    expect(res.status).toBe(200);
    const data = ((await res.json()) as any).data;
    expect(data.manifest.join(" ")).not.toMatch(/[\uAC00-\uD7A3]/);
    expect(data.note).not.toMatch(/[\uAC00-\uD7A3]/);
    expect(data.brief.rationale_draft).not.toMatch(/[\uAC00-\uD7A3]/);
    expect(data.manifest.join(" ")).toContain("Portfolio scorecard");
  });

  test("execution-baseline applicability reason and findings follow the request locale", async () => {
    const pid = seedProject("S12 unclassified");
    const en = await req(`/api/projects/${pid}/execution-baseline?locale=en`, { headers: { cookie } });
    expect(en.status).toBe(200);
    const enData = (await en.json()) as any;
    expect(enData.data.applicability.state).toBe("needs_classification");
    expect(enData.data.applicability.reason).not.toMatch(/[\uAC00-\uD7A3]/);
    const ko = await req(`/api/projects/${pid}/execution-baseline?locale=ko`, { headers: { cookie } });
    const koData = (await ko.json()) as any;
    expect(koData.data.applicability.reason).toMatch(/[\uAC00-\uD7A3]/);
  });
});
