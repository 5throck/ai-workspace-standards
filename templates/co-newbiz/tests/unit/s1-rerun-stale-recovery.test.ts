// @version 1.0.0
/**
 * S1 rerun route — stale active-run recovery.
 *
 * A process restart empties the in-process active-run registry, so a row that
 * still looks active (`in_progress` or protected `completed` +
 * `rerun_in_progress=1`) but is not marked active in this process is recovered
 * immediately after a tiny grace window. The route heals `in_progress` rows to
 * `data_source_required` and clears the protected rerun flag while keeping
 * `completed` + versions, writes the `market-sizing-queue` /
 * `market_sizing_analysis.queue_recover` audit, then starts the rerun.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-rerun-stale-recovery.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
const LLM_ENV_KEYS = [
  "CO_NEWBIZ_LLM_PROVIDER",
  "CO_NEWBIZ_LLM_API_KEY",
  "CO_NEWBIZ_LLM_MODEL",
  "TAVILY_API_KEY",
  "BRAVE_SEARCH_API_KEY",
  "SERPER_API_KEY",
] as const;
const LLM_ENV_ORIGINALS = LLM_ENV_KEYS.map((k) => [k, process.env[k]] as const);
for (const k of LLM_ENV_KEYS) process.env[k] = "";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { ulid } = await import("../../db/lib/ulid.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { markActiveRun, unmarkActiveRun, isActiveRun, clearActiveRunsForTests } = await import(
  "../../app/web-next/lib/market-sizing-active-runs.ts"
);
// Mirrors the non-exported grace constant in the rerun route (Next route files
// may only export route handlers/config symbols).
const ACTIVE_RUN_GRACE_SECONDS = 5;

const NOW = new Date().toISOString();
const minutesAgo = (m: number) => new Date(Date.now() - m * 60000).toISOString();

let cookie = "";
let industryId = "";

async function login(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  await createUser(db, {
    userId: "s1stale",
    role: "analyst",
    password: testPassword("s1-stale-123456"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "s1stale", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login("s1stale", testPassword("s1-stale-123456"));
  industryId = ulid();
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    "99802",
    "S1 stale rerun test industry",
    "s1 stale rerun test",
    NOW,
  ]);
});

afterAll(() => {
  clearActiveRunsForTests();
  for (const [k, v] of LLM_ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

const call = (path: string, body?: unknown) =>
  nextRequest(path, {
    method: "POST",
    headers: { cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const jsonOf = async (res: Response) =>
  (await res
    .clone()
    .json()
    .catch(() => ({}))) as {
    data?: any;
    meta?: any;
    error?: { code?: string; details?: any; message?: string };
  };

function newIndustry(label: string): string {
  const id = ulid();
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [id, label, label, NOW]);
  return id;
}

function insertAnalysis(over: {
  status: string;
  startedAt?: string | null;
  createdAt?: string;
  rerunInProgress?: number;
  geography?: string | null;
  indId?: string;
  afterAnalysisId?: string | null;
}): string {
  const id = ulid();
  db.run(
    `INSERT INTO market_sizing_analysis
       (id, industry_id, status, created_by, created_at, started_at, market_geography, rerun_in_progress, after_analysis_id)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      id,
      over.indId ?? newIndustry(`stale ind ${id}`),
      over.status,
      "test",
      over.createdAt ?? minutesAgo(20),
      over.startedAt === undefined ? null : over.startedAt,
      over.geography ?? "global",
      over.rerunInProgress ?? 0,
      over.afterAnalysisId ?? null,
    ],
  );
  return id;
}

const recoverAudits = (id: string) =>
  db
    .query(
      "SELECT actor_user_id AS actor, action FROM audit_log WHERE target = ? AND action = 'market_sizing_analysis.queue_recover'",
    )
    .all(id) as Array<{ actor: string; action: string }>;

describe("rerun stale active-run recovery", () => {
  test("in_progress not active in this process is healed after grace with audit and the rerun starts", async () => {
    const oldStart = minutesAgo(15);
    const aid = insertAnalysis({ status: "in_progress", startedAt: oldStart, createdAt: minutesAgo(120) });
    const res = await call(`/api/market-overview/analyses/${aid}/rerun`, {});
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.meta.rerun).toBe(true);
    expect(body.meta.alreadyRunning).toBeUndefined();
    expect(body.data.analysis_id).toBe(aid);
    expect(body.data.status).toBe("in_progress");
    expect(recoverAudits(aid)).toEqual([
      { actor: "market-sizing-queue", action: "market_sizing_analysis.queue_recover" },
    ]);
    const row = db.query("SELECT started_at, current_step FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      started_at: string | null;
      current_step: number | null;
    };
    expect(row.started_at).not.toBe(oldStart);
    expect(row.current_step).toBe(0);
    const rerunAudit = db
      .query("SELECT COUNT(*) AS n FROM audit_log WHERE target = ? AND action = 'market_sizing_analysis.rerun'")
      .get(aid) as { n: number };
    expect(rerunAudit.n).toBe(1);
  });

  test("stale in-progress row with started_at NULL falls back to old created_at", async () => {
    const aid = insertAnalysis({ status: "in_progress", startedAt: null, createdAt: minutesAgo(60) });
    const res = await call(`/api/market-overview/analyses/${aid}/rerun`, {});
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.meta.rerun).toBe(true);
    expect(body.meta.alreadyRunning).toBeUndefined();
    expect(recoverAudits(aid).length).toBe(1);
  });

  test("in_progress not active recovers immediately even when started seconds ago (past grace)", async () => {
    const recentStart = new Date(Date.now() - (ACTIVE_RUN_GRACE_SECONDS + 1) * 1000).toISOString();
    const aid = insertAnalysis({ status: "in_progress", startedAt: recentStart, createdAt: minutesAgo(120) });
    const res = await call(`/api/market-overview/analyses/${aid}/rerun`, {});
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.meta.rerun).toBe(true);
    expect(body.meta.alreadyRunning).toBeUndefined();
    expect(body.data.status).toBe("in_progress");
    expect(recoverAudits(aid).length).toBe(1);
    const row = db.query("SELECT started_at, current_step FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      started_at: string | null;
      current_step: number | null;
    };
    expect(row.started_at).not.toBe(recentStart);
    expect(row.current_step).toBe(0);
  });

  test("genuinely active run (registry marked) keeps alreadyRunning and is not reset", async () => {
    const recentStart = minutesAgo(1);
    const aid = insertAnalysis({ status: "in_progress", startedAt: recentStart, createdAt: minutesAgo(120) });
    markActiveRun(aid);
    try {
      const res = await call(`/api/market-overview/analyses/${aid}/rerun`, {});
      expect(res.status).toBe(200);
      const body = await jsonOf(res);
      expect(body.meta.alreadyRunning).toBe(true);
      expect(body.data.reused).toBe(true);
      expect(recoverAudits(aid).length).toBe(0);
      const row = db.query("SELECT started_at FROM market_sizing_analysis WHERE id = ?").get(aid) as {
        started_at: string | null;
      };
      expect(row.started_at).toBe(recentStart);
    } finally {
      unmarkActiveRun(aid);
    }
  });

  test("protected rerun_in_progress not active is recovered and rerun starts preserving completed version", async () => {
    const aid = insertAnalysis({
      status: "completed",
      startedAt: minutesAgo(40),
      createdAt: minutesAgo(120),
      rerunInProgress: 1,
    });
    const versionId = ulid();
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [versionId, aid, 1, JSON.stringify({ ok: true }), "test", NOW],
    );
    const res = await call(`/api/market-overview/analyses/${aid}/rerun`, {});
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body.meta.rerun).toBe(true);
    expect(body.meta.rerunInProgress).toBe(true);
    expect(body.meta.alreadyRunning).toBeUndefined();
    expect(recoverAudits(aid)).toEqual([
      { actor: "market-sizing-queue", action: "market_sizing_analysis.queue_recover" },
    ]);
    const rerunAudit = db
      .query("SELECT COUNT(*) AS n FROM audit_log WHERE target = ? AND action = 'market_sizing_analysis.rerun'")
      .get(aid) as { n: number };
    expect(rerunAudit.n).toBe(1);
    const row = db
      .query("SELECT status, completed_at, started_at, current_step FROM market_sizing_analysis WHERE id = ?")
      .get(aid) as {
      status: string;
      completed_at: string | null;
      started_at: string | null;
      current_step: number | null;
    };
    expect(row.status).toBe("completed");
    expect(row.started_at).not.toBe(minutesAgo(40));
    expect(row.current_step).toBe(0);
    const versions = db.query("SELECT id FROM market_sizing_version WHERE analysis_id = ?").all(aid) as Array<{
      id: string;
    }>;
    expect(versions.map((v) => v.id)).toContain(versionId);
  });

  test("geography mismatch 409 is preserved for active runs", async () => {
    const aid = insertAnalysis({
      status: "in_progress",
      startedAt: minutesAgo(1),
      geography: "global",
    });
    markActiveRun(aid);
    try {
      const res = await call(`/api/market-overview/analyses/${aid}/rerun`, { market_geography: "domestic" });
      expect(res.status).toBe(409);
      expect((await jsonOf(res)).error?.code).toBe("active_analysis_geography_mismatch");
      expect(recoverAudits(aid).length).toBe(0);
    } finally {
      unmarkActiveRun(aid);
    }
  });

  test("registry module marks, unmarks, and clears runs", () => {
    clearActiveRunsForTests();
    expect(isActiveRun("reg-test-a")).toBe(false);
    markActiveRun("reg-test-a");
    expect(isActiveRun("reg-test-a")).toBe(true);
    unmarkActiveRun("reg-test-a");
    expect(isActiveRun("reg-test-a")).toBe(false);
    markActiveRun("reg-test-a");
    markActiveRun("reg-test-b");
    clearActiveRunsForTests();
    expect(isActiveRun("reg-test-a")).toBe(false);
    expect(isActiveRun("reg-test-b")).toBe(false);
  });

  test("stale run with explicit geography change still requires confirmation; confirmed change succeeds", async () => {
    const oldStart = minutesAgo(15);
    const aid = insertAnalysis({ status: "in_progress", startedAt: oldStart, geography: "global" });
    const blocked = await call(`/api/market-overview/analyses/${aid}/rerun`, { market_geography: "domestic" });
    expect(blocked.status).toBe(400);
    expect((await jsonOf(blocked)).error?.code).toBe("scope_change_requires_confirmation");
    // Healed even though the scope change was refused — no longer stuck in_progress.
    const healed = db.query("SELECT status FROM market_sizing_analysis WHERE id = ?").get(aid) as { status: string };
    expect(healed.status).toBe("data_source_required");
    expect(recoverAudits(aid).length).toBe(1);

    const aid2 = insertAnalysis({ status: "in_progress", startedAt: oldStart, geography: "global" });
    const allowed = await call(`/api/market-overview/analyses/${aid2}/rerun`, {
      market_geography_change: "domestic",
      confirm_scope_change: true,
      reason: "scope correction",
    });
    expect(allowed.status).toBe(200);
    expect((await jsonOf(allowed)).data.market_geography).toBe("domestic");
    expect((await jsonOf(allowed)).meta.rerun).toBe(true);
  });

  test("stale run still cancels its pending dependents when rerun starts", async () => {
    const ind = newIndustry("stale dependents industry");
    const root = insertAnalysis({
      status: "in_progress",
      startedAt: minutesAgo(15),
      indId: ind,
    });
    const dep = insertAnalysis({
      status: "pending",
      startedAt: null,
      createdAt: minutesAgo(1),
      indId: newIndustry("stale dependent child industry"),
      afterAnalysisId: root,
    });
    const res = await call(`/api/market-overview/analyses/${root}/rerun`, {});
    expect(res.status).toBe(200);
    expect((await jsonOf(res)).meta.rerun).toBe(true);
    const depRow = db.query("SELECT status FROM market_sizing_analysis WHERE id = ?").get(dep) as {
      status: string;
    };
    expect(depRow.status).toBe("failed");
  });
});
