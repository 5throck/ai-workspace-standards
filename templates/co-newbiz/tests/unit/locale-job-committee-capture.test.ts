// Execution-job payload and committee session meta output-locale capture
// (ADR-0230 §4.2, design 2026-12-16-llm-output-locale §4.2):
//  - submitJob writes payload_json.outputLocale (default ko when absent);
//  - calibration-cycle and propagation-batches routes capture the requester;
//  - the market-sizing.rerun handler applies payload outputLocale, else the
//    analysis's previous source locale, else defaultLocale (scheduled rule);
//  - committee session creation persists the convener's locale in
//    process_run.meta_json.outputLocale, and the convene route passes it.
import { testDataPath } from "../helpers/test-data-path.ts";
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-locale-job-committee-capture.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
const PREV_PROVIDER = process.env.CO_NEWBIZ_LLM_PROVIDER;
const PREV_ENGINE = process.env.CO_NEWBIZ_COMMITTEE_ENGINE;
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
process.env.CO_NEWBIZ_COMMITTEE_ENGINE = "rounds";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { ulid } = await import("../../db/lib/ulid.ts");
const { submitJob } = await import("../../app/web-next/lib/execution-jobs.ts");
const { getExecutionJobHandler } = await import("../../app/web-next/lib/execution-job-handlers.ts");
const { createCommitteeSession, runCommitteeSession } = await import("../../app/web-next/lib/committee-session.ts");
const { setCallAgentFactory, deterministicCallAgent } = await import("../../app/web-next/lib/committee-agents.ts");

setCallAgentFactory(() => deterministicCallAgent());

const NOW = new Date().toISOString();
let cookie = "";
let seq = 0;

async function login(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

function seedIndustry(name: string): string {
  const id = ulid();
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [id, name, name, NOW]);
  return id;
}

function seedCompletedAnalysis(industryId: string, outputLocale: string | null = null): string {
  const aid = ulid();
  db.run(
    `INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at, market_geography, output_locale)
     VALUES (?,?,?,?,?,?,?,?)`,
    [aid, industryId, "completed", "job-locale", NOW, NOW, "global", outputLocale],
  );
  db.run(
    `INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, changelog, created_by, created_at)
     VALUES (?,?,?,?,?,?,?)`,
    [ulid(), aid, 1, JSON.stringify({ matrix: {}, stepSummaries: [] }), "v1", "test", NOW],
  );
  return aid;
}

function seedPropagationItem(industryId: string, analysisId: string): string {
  const id = ulid();
  const rootIndustry = seedIndustry(`root-${id.slice(-5)}`);
  db.run(
    `INSERT INTO market_sizing_propagation
       (id, industry_id, analysis_id, root_change_id, root_industry_id, relation, depth, summary_json, state, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      industryId,
      analysisId,
      `root-${id.slice(-5)}`,
      rootIndustry,
      "전방",
      1,
      JSON.stringify({ anchor: { from: 1, to: 2 } }),
      "open",
      NOW,
    ],
  );
  return id;
}

const payloadOf = (jobId: string): Record<string, unknown> =>
  JSON.parse(
    (db.query("SELECT payload_json FROM execution_job WHERE id = ?").get(jobId) as { payload_json: string })
      .payload_json,
  );

const analysisLocaleOf = (analysisId: string): string | null =>
  (
    db.query("SELECT output_locale FROM market_sizing_analysis WHERE id = ?").get(analysisId) as {
      output_locale: string | null;
    }
  ).output_locale;

beforeAll(async () => {
  await createUser(db, {
    userId: "job-locale",
    role: "analyst",
    password: testPassword("job-locale-1234"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "job-locale", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login("job-locale", testPassword("job-locale-1234"));
});

afterAll(async () => {
  setCallAgentFactory(null);
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  if (PREV_PROVIDER === undefined) delete process.env.CO_NEWBIZ_LLM_PROVIDER;
  else process.env.CO_NEWBIZ_LLM_PROVIDER = PREV_PROVIDER;
  if (PREV_ENGINE === undefined) delete process.env.CO_NEWBIZ_COMMITTEE_ENGINE;
  else process.env.CO_NEWBIZ_COMMITTEE_ENGINE = PREV_ENGINE;
  resetDb();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      return;
    } catch {
      await Bun.sleep(50 * (attempt + 1));
    }
  }
});

describe("submitJob outputLocale capture", () => {
  test("writes payload_json.outputLocale while preserving the payload", () => {
    const job = submitJob(db, {
      kind: "test.locale",
      payload: { analysisId: "a1", count: 2 },
      resourceClass: "numeric",
      createdBy: "tester",
      outputLocale: "en",
    });
    expect(payloadOf(job.id)).toEqual({ analysisId: "a1", count: 2, outputLocale: "en" });
  });

  test("defaults to defaultLocale (ko) when no locale is supplied", () => {
    const job = submitJob(db, {
      kind: "test.locale",
      payload: {},
      resourceClass: "numeric",
      createdBy: "tester",
    });
    expect(payloadOf(job.id).outputLocale).toBe("ko");
  });

  test("rejects an unsupported outputLocale", () => {
    expect(() =>
      submitJob(db, {
        kind: "test.locale",
        payload: {},
        resourceClass: "numeric",
        createdBy: "tester",
        outputLocale: "xx",
      }),
    ).toThrow(/invalid outputLocale/);
  });
});

describe("route enqueue capture", () => {
  test("calibration-cycle captures the requester's locale into each job payload", async () => {
    const industryId = seedIndustry("Locale calibration industry");
    seedCompletedAnalysis(industryId);
    const res = await nextRequest(`/api/market-overview/industry/${industryId}/calibration-cycle`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "accept-language": "en-US,en;q=0.9" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { data: { jobs: Array<{ id: string }> } };
    expect(data.data.jobs.length).toBeGreaterThanOrEqual(1);
    for (const job of data.data.jobs) expect(payloadOf(job.id).outputLocale).toBe("en");
  });

  test("propagation-batches captures explicit query locale into job payload", async () => {
    const industryId = seedIndustry("Locale batch industry");
    const analysisId = seedCompletedAnalysis(industryId);
    const itemId = seedPropagationItem(industryId, analysisId);
    const res = await nextRequest("/api/market-overview/propagation-batches?locale=en", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ item_ids: [itemId] }),
    });
    expect(res.status).toBe(201);
    const data = (await res.json()) as { data: { jobs: Array<{ job_id: string }> } };
    expect(payloadOf(data.data.jobs[0].job_id).outputLocale).toBe("en");
  });
});

describe("market-sizing.rerun handler locale + scheduled fallback", () => {
  async function runHandler(payload: Record<string, unknown>) {
    const handler = getExecutionJobHandler("market-sizing.rerun");
    if (!handler) throw new Error("handler missing");
    const job = submitJob(db, {
      kind: "market-sizing.rerun",
      payload,
      resourceClass: "llm",
      createdBy: "test",
      timeoutSec: 1800,
    });
    db.run("UPDATE execution_job SET status = 'running', attempt = 1 WHERE id = ?", [job.id]);
    return handler.run(payload, { db, job: db.query("SELECT * FROM execution_job WHERE id = ?").get(job.id) as never });
  }

  test("handler applies payload.outputLocale onto the analysis before running", async () => {
    const industryId = seedIndustry("Locale handler industry");
    const analysisId = seedCompletedAnalysis(industryId, "ko");
    await runHandler({ analysisId, outputLocale: "en" }).catch(() => {});
    expect(analysisLocaleOf(analysisId)).toBe("en");
  });

  test("handler without payload locale reuses the analysis's previous source locale (scheduled rule)", async () => {
    const industryId = seedIndustry("Locale handler scheduled industry");
    const analysisId = seedCompletedAnalysis(industryId, "en");
    await runHandler({ analysisId }).catch(() => {});
    expect(analysisLocaleOf(analysisId)).toBe("en");
  });

  test("handler with no previous locale falls back to defaultLocale (ko)", async () => {
    const industryId = seedIndustry("Locale handler fallback industry");
    const analysisId = seedCompletedAnalysis(industryId, null);
    await runHandler({ analysisId }).catch(() => {});
    expect(analysisLocaleOf(analysisId)).toBe("ko");
  });
});

describe("committee session outputLocale capture", () => {
  function newOpportunity(): string {
    const id = `opp-locale-${++seq}`;
    db.run("INSERT INTO opportunity (id, name, created_by, created_at) VALUES (?,?,?,?)", [
      id,
      `P${seq}`,
      "job-locale",
      NOW,
    ]);
    return id;
  }

  test("createCommitteeSession stores the convener locale in meta_json.outputLocale", () => {
    const oppId = newOpportunity();
    const created = createCommitteeSession(
      { entityType: "opportunity", entityId: oppId },
      {
        committeeKey: "route-steering-committee",
        decisionMode: "human_only",
        actor: "job-locale",
        source: "web",
        outputLocale: "en",
      },
    );
    const row = db.query("SELECT meta_json FROM process_run WHERE id = ?").get(created.sessionId) as {
      meta_json: string;
    };
    expect((JSON.parse(row.meta_json) as { outputLocale?: string }).outputLocale).toBe("en");
  });

  test("createCommitteeSession defaults outputLocale to defaultLocale (ko) when absent/invalid", () => {
    for (const outputLocale of [undefined, "xx"] as const) {
      const created = createCommitteeSession(
        { entityType: "opportunity", entityId: newOpportunity() },
        {
          committeeKey: "route-steering-committee",
          decisionMode: "human_only",
          actor: "job-locale",
          source: "system",
          ...(outputLocale ? { outputLocale } : {}),
        },
      );
      const row = db.query("SELECT meta_json FROM process_run WHERE id = ?").get(created.sessionId) as {
        meta_json: string;
      };
      expect((JSON.parse(row.meta_json) as { outputLocale?: string }).outputLocale).toBe("ko");
    }
  });

  test("POST committee-sessions captures the caller's locale (body explicit)", async () => {
    const oppId = newOpportunity();
    const res = await nextRequest(`/api/opportunities/${oppId}/committee-sessions`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ committeeKey: "route-steering-committee", decisionMode: "human_only", locale: "en" }),
    });
    expect(res.status).toBe(202);
    const data = (await res.json()) as { data: { sessionId: string; status: string } };
    const row = db.query("SELECT meta_json FROM process_run WHERE id = ?").get(data.data.sessionId) as {
      meta_json: string;
    };
    expect((JSON.parse(row.meta_json) as { outputLocale?: string }).outputLocale).toBe("en");
  });

  test("runCommitteeSession keeps the stored locale in its reconstructed convene options", async () => {
    const oppId = newOpportunity();
    const created = createCommitteeSession(
      { entityType: "opportunity", entityId: oppId },
      {
        committeeKey: "route-steering-committee",
        decisionMode: "agent_team",
        actor: "job-locale",
        source: "web",
        outputLocale: "en",
        callAgent: deterministicCallAgent(),
      },
    );
    await runCommitteeSession(created.sessionId, { callAgent: deterministicCallAgent() });
    const row = db.query("SELECT meta_json FROM process_run WHERE id = ?").get(created.sessionId) as {
      meta_json: string;
    };
    const meta = JSON.parse(row.meta_json) as { outputLocale?: string; convening?: boolean };
    expect(meta.outputLocale).toBe("en");
    expect(meta.convening).toBe(false);
  });
});
