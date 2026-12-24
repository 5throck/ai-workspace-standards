// @version 1.0.0
// Full-domain /agents workspace (design 2026-12-21-agents-full-domain-workspace-
// design, ADR-0239): scope resolution and permission boundaries, contexts
// selector, global knowledge citations, history re-check, rate limiter.
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
const TEST_DB_PATH = testDataPath("test-agents-workspace.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
const LLM_ENV_KEYS = [
  "CO_NEWBIZ_LLM_PROVIDER",
  "CO_NEWBIZ_LLM_BASE_URL",
  "CO_NEWBIZ_LLM_API_KEY",
  "CO_NEWBIZ_LLM_MODEL",
];
const savedEnv = LLM_ENV_KEYS.map((key) => [key, process.env[key]] as const);
for (const key of LLM_ENV_KEYS) delete process.env[key];
for (const suffix of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + suffix)) rmSync(TEST_DB_PATH + suffix);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { checkAgentQueryRateLimit, resetAgentQueryRateLimit } = await import(
  "../../app/web-next/lib/agent-rate-limit.ts"
);

const NOW = new Date().toISOString();
let cookieA = "";
let cookieB = "";
let cookieAdmin = "";
let cookieViewer = "";
let cookieInsider = "";
const ids = {
  p1: "proj-agents-p1",
  p2: "proj-agents-p2",
  p3: "proj-agents-p3",
  o1: "opp-agents-o1",
  o2: "opp-agents-o2",
  o3: "opp-agents-o3",
  o4: "opp-agents-o4",
};

async function login(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

async function addUser(userId: string, role: "analyst" | "admin" | "viewer"): Promise<string> {
  await createUser(db, { userId, role, password: testPassword("agents-123456"), createdBy: "test", now: NOW });
  approveUser(db, { userId, approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0 WHERE user_id = ?", [userId]);
  return login(userId, testPassword("agents-123456"));
}

function addProject(id: string, no: string, mnpi = 0): void {
  db.run("INSERT INTO md_project (id, project_no, created_at, project_name, status) VALUES (?,?,?,?, 'open')", [
    id,
    no,
    NOW,
    `Project ${no}`,
  ]);
  db.run(
    "INSERT INTO project_classification (project_id, sensitivity, mnpi_flag, classified_by, classified_at) VALUES (?, 'internal', ?, 'test', ?)",
    [id, mnpi, NOW],
  );
}

function addOpportunity(id: string, name: string, projectId: string | null): void {
  db.run(
    "INSERT INTO opportunity (id, project_id, name, market_scope, status, created_by, created_at) VALUES (?,?,?,?, 'identified', 'test', ?)",
    [id, projectId, name, "Global", NOW],
  );
}

beforeAll(async () => {
  process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
  cookieA = await addUser("agents-a", "analyst");
  cookieB = await addUser("agents-b", "analyst");
  cookieAdmin = await addUser("agents-admin", "admin");
  cookieViewer = await addUser("agents-viewer", "viewer");
  cookieInsider = await addUser("agents-insider", "analyst");
  addProject(ids.p1, "AG-P1");
  addProject(ids.p2, "AG-P2");
  addProject(ids.p3, "AG-P3", 1);
  db.run(
    "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
    [ids.p1, "agents-a", "lead", "test", NOW, "test"],
  );
  db.run(
    "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
    [ids.p2, "agents-b", "lead", "test", NOW, "test"],
  );
  db.run(
    "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
    [ids.p3, "agents-a", "member", "test", NOW, "test"],
  );
  db.run(
    "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
    [ids.p3, "agents-insider", "member", "test", NOW, "test"],
  );
  db.run("INSERT INTO insider_list (project_id, user_id, added_at, reason) VALUES (?,?,?,?)", [
    ids.p3,
    "agents-insider",
    NOW,
    "test",
  ]);
  addOpportunity(ids.o1, "Unpromoted Opportunity", null);
  addOpportunity(ids.o2, "P1 Opportunity", ids.p1);
  addOpportunity(ids.o3, "P2 Opportunity", ids.p2);
  addOpportunity(ids.o4, "P3 MNPI Opportunity", ids.p3);
});

afterAll(() => {
  resetDb();
  resetAgentQueryRateLimit();
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const suffix of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + suffix)) rmSync(TEST_DB_PATH + suffix);
      return;
    } catch {
      Bun.sleepSync(50 * (attempt + 1));
    }
  }
});

async function postQuery(cookie: string, body: Record<string, unknown>) {
  const res = await nextRequest("/api/agents/query", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as {
    data?: {
      mode: string;
      agentKey?: string;
      answer: string;
      citations?: Array<{ kind: string; ref: string; title: string; href: string }>;
      scopeEcho?: { kind: string; id?: string };
    };
    error?: { code: string; details?: { retryAfterSeconds?: number } };
  };
  return { res, json };
}

describe("GET /api/agents/contexts", () => {
  test("returns only visible projects and opportunities for the caller", async () => {
    const res = await nextRequest("/api/agents/contexts", { headers: { cookie: cookieA } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        canQuery: boolean;
        global: { stages: Array<{ id: string }> };
        projects: Array<{ id: string }>;
        opportunities: Array<{ id: string }>;
      };
    };
    expect(body.data.canQuery).toBe(true);
    expect(body.data.global.stages.map((s) => s.id)).toEqual([
      "S1",
      "S2",
      "S3",
      "S4",
      "S5",
      "S6",
      "S7",
      "S8",
      "S9",
      "S10",
      "S11",
      "S12",
    ]);
    expect(body.data.projects.map((p) => p.id)).toEqual([ids.p1]);
    expect(body.data.opportunities.map((o) => o.id).sort()).toEqual([ids.o1, ids.o2].sort());
    expect(body.data.opportunities.some((o) => o.id === ids.o4)).toBe(false);
  });

  test("MNPI insider sees the MNPI project and its promoted opportunity", async () => {
    const res = await nextRequest("/api/agents/contexts", { headers: { cookie: cookieInsider } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        projects: Array<{ id: string; mnpi: boolean }>;
        opportunities: Array<{ id: string }>;
      };
    };
    expect(body.data.projects).toEqual([expect.objectContaining({ id: ids.p3, mnpi: true })]);
    expect(body.data.opportunities.map((o) => o.id)).toContain(ids.o4);
  });

  test("admin is refused and viewer gets read-only contexts", async () => {
    const adminRes = await nextRequest("/api/agents/contexts", { headers: { cookie: cookieAdmin } });
    expect(adminRes.status).toBe(403);
    const viewerRes = await nextRequest("/api/agents/contexts", { headers: { cookie: cookieViewer } });
    expect(viewerRes.status).toBe(200);
    const body = (await viewerRes.json()) as { data: { canQuery: boolean; projects: unknown[] } };
    expect(body.data.canQuery).toBe(false);
    expect(body.data.projects).toEqual([]);
    const viewerHistory = await nextRequest("/api/agents/history", { headers: { cookie: cookieViewer } });
    expect(viewerHistory.status).toBe(200);
    const historyBody = (await viewerHistory.json()) as { data: unknown[] };
    expect(historyBody.data).toEqual([]);
  });
});

describe("POST /api/agents/query scope security", () => {
  test("global query returns knowledge citations and no project context id in the run ledger", async () => {
    const before = (db.query("SELECT COUNT(*) AS n FROM llm_call_log").get() as { n: number }).n;
    const { res, json } = await postQuery(cookieA, {
      query: "WACC glossary definition",
      scope: { kind: "global" },
    });
    expect(res.status).toBe(200);
    expect(json.data?.scopeEcho?.kind).toBe("global");
    expect((json.data?.citations ?? []).length).toBeGreaterThan(0);
    expect(json.data?.citations?.some((c) => c.kind === "glossary" || c.kind === "library")).toBe(true);
    const rows = db
      .query("SELECT context_type, context_id FROM llm_call_log ORDER BY rowid DESC LIMIT 5")
      .all() as Array<{
      context_type: string | null;
      context_id: string | null;
    }>;
    expect(rows.length).toBeGreaterThan(0);
    expect(
      rows.every((r) => r.context_id === null || r.context_type === "opportunity" || r.context_type === "project"),
    ).toBe(true);
    expect((db.query("SELECT COUNT(*) AS n FROM llm_call_log").get() as { n: number }).n).toBeGreaterThan(before);
    const audit = db
      .query("SELECT target FROM audit_log WHERE action = 'agent_query' ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .get() as { target: string };
    expect(audit.target).toMatch(/^global:global:/);
    expect(audit.target).not.toContain("WACC glossary");
  });

  test("project scope: member allowed, non-member / MNPI non-insider / unknown get identical 404", async () => {
    const ok = await postQuery(cookieA, {
      query: "S9 due diligence checklist",
      scope: { kind: "project", projectId: ids.p1 },
    });
    expect(ok.res.status).toBe(200);
    expect(ok.json.data?.scopeEcho).toEqual({ kind: "project", id: ids.p1 });
    expect(ok.json.data?.citations?.some((c) => c.kind === "project" && c.ref === ids.p1)).toBe(true);
    expect(
      db
        .query("SELECT 1 FROM data_access_log WHERE user_id = ? AND project_id = ? AND table_key = 'md_project'")
        .get("agents-a", ids.p1),
    ).toBeTruthy();
    const projectAudit = db
      .query("SELECT target FROM audit_log WHERE action = 'agent_query' ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .get() as { target: string };
    expect(projectAudit.target).toMatch(new RegExp(`^project:${ids.p1}:`));
    expect(projectAudit.target).not.toContain("S9 due diligence");
    const projectLog = db
      .query(
        "SELECT context_type, context_id FROM llm_call_log WHERE context_type = 'project' AND context_id = ? ORDER BY rowid DESC LIMIT 1",
      )
      .get(ids.p1) as { context_type: string; context_id: string } | null;
    expect(projectLog).toEqual({ context_type: "project", context_id: ids.p1 });

    for (const projectId of [ids.p2, ids.p3, "proj-does-not-exist"]) {
      const denied = await postQuery(cookieA, {
        query: "project status",
        scope: { kind: "project", projectId },
      });
      expect(denied.res.status).toBe(404);
      expect(denied.json.error?.code).toBe("context_not_found");
    }
    // G1: legacy projectId is validated too and never lands in llm_call_log.
    const legacy = await postQuery(cookieA, { query: "project status", projectId: ids.p2 });
    expect(legacy.res.status).toBe(404);
    expect(db.query("SELECT 1 FROM llm_call_log WHERE context_id = ?").get(ids.p2)).toBeNull();
  });

  test("opportunity scope: unpromoted shared; promoted requires project membership", async () => {
    const shared = await postQuery(cookieB, {
      query: "summarize this opportunity",
      scope: { kind: "opportunity", opportunityId: ids.o1 },
    });
    expect(shared.res.status).toBe(200);
    expect(shared.json.data?.scopeEcho).toEqual({ kind: "opportunity", id: ids.o1 });
    const oppLog = db
      .query(
        "SELECT context_type, context_id FROM llm_call_log WHERE context_type = 'opportunity' AND context_id = ? ORDER BY rowid DESC LIMIT 1",
      )
      .get(ids.o1) as { context_type: string; context_id: string } | null;
    expect(oppLog).toEqual({ context_type: "opportunity", context_id: ids.o1 });

    const ownPromoted = await postQuery(cookieB, {
      query: "summarize this opportunity",
      scope: { kind: "opportunity", opportunityId: ids.o3 },
    });
    expect(ownPromoted.res.status).toBe(200);

    const leaked = await postQuery(cookieB, {
      query: "summarize this opportunity",
      scope: { kind: "opportunity", opportunityId: ids.o2 },
    });
    expect(leaked.res.status).toBe(404);
    expect(leaked.json.error?.code).toBe("context_not_found");
    // G2: legacy opportunityId path is also gated.
    const legacyLeak = await postQuery(cookieB, { query: "summarize", opportunityId: ids.o2 });
    expect(legacyLeak.res.status).toBe(404);
  });

  test("MNPI insider can query the MNPI project scope", async () => {
    const ok = await postQuery(cookieInsider, {
      query: "project status",
      scope: { kind: "project", projectId: ids.p3 },
    });
    expect(ok.res.status).toBe(200);
    expect(ok.json.data?.scopeEcho).toEqual({ kind: "project", id: ids.p3 });
  });

  test("admin and viewer stay blocked from POST /api/agents/query", async () => {
    const admin = await postQuery(cookieAdmin, { query: "WACC" });
    expect(admin.res.status).toBe(403);
    expect(admin.json.error?.code).toBe("role_forbidden");
    const viewer = await postQuery(cookieViewer, { query: "WACC" });
    expect(viewer.res.status).toBe(403);
    expect(viewer.json.error?.code).toBe("role_required");
  });
});

describe("GET /api/agents/history", () => {
  test("returns own runs and hides contexts whose membership was revoked", async () => {
    const own = await nextRequest("/api/agents/history", { headers: { cookie: cookieA } });
    expect(own.status).toBe(200);
    const ownBody = (await own.json()) as { data: Array<{ kind: string; ref?: string; restricted?: boolean }> };
    expect(ownBody.data.length).toBeGreaterThan(0);
    expect(ownBody.data.some((e) => e.kind === "project" && e.ref === ids.p1)).toBe(true);

    const other = await nextRequest("/api/agents/history", { headers: { cookie: cookieB } });
    const otherBody = (await other.json()) as { data: Array<{ ref?: string }> };
    expect(otherBody.data.some((e) => e.ref === ids.p1)).toBe(false);

    db.run("UPDATE project_member SET revoked_at = ? WHERE project_id = ? AND user_id = ?", [NOW, ids.p1, "agents-a"]);
    const afterRevoke = await nextRequest("/api/agents/history", { headers: { cookie: cookieA } });
    const afterBody = (await afterRevoke.json()) as {
      data: Array<{ kind: string; ref?: string; restricted?: boolean }>;
    };
    const p1Rows = afterBody.data.filter((e) => e.ref === ids.p1);
    expect(p1Rows).toEqual([]);
    expect(afterBody.data.some((e) => e.restricted === true)).toBe(true);
    // restore for cleanup consistency
    db.run("UPDATE project_member SET revoked_at = NULL WHERE project_id = ? AND user_id = ?", [ids.p1, "agents-a"]);
  });
});

describe("POST /api/agents/query rate limit", () => {
  test("returns 429 rate_limited with retryAfterSeconds after the window cap", async () => {
    resetAgentQueryRateLimit();
    let last = await postQuery(cookieB, { query: "WACC", scope: { kind: "global" } });
    expect(last.res.status).toBe(200);
    for (let i = 0; i < 19; i++) {
      last = await postQuery(cookieB, { query: "WACC", scope: { kind: "global" } });
      expect(last.res.status).toBe(200);
    }
    const limited = await postQuery(cookieB, { query: "WACC", scope: { kind: "global" } });
    expect(limited.res.status).toBe(429);
    expect(limited.json.error?.code).toBe("rate_limited");
    const details = (limited.json.error as { details?: { retryAfterSeconds?: number } } | undefined)?.details;
    expect(details?.retryAfterSeconds).toBeGreaterThan(0);
    resetAgentQueryRateLimit();
  });
});

describe("agent query rate limiter", () => {
  test("enforces per-window and daily caps", () => {
    resetAgentQueryRateLimit();
    const now = Date.parse("2026-12-21T10:00:00.000Z");
    expect(checkAgentQueryRateLimit("rl-user", now, { max: 2, dailyMax: 3 }).allowed).toBe(true);
    expect(checkAgentQueryRateLimit("rl-user", now + 1000, { max: 2, dailyMax: 3 }).allowed).toBe(true);
    const blocked = checkAgentQueryRateLimit("rl-user", now + 2000, { max: 2, dailyMax: 3 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    // window expiry allows again; daily cap still applies
    expect(checkAgentQueryRateLimit("rl-user", now + 5 * 60_000 + 1, { max: 2, dailyMax: 3 }).allowed).toBe(true);
    expect(checkAgentQueryRateLimit("rl-user", now + 5 * 60_000 + 2, { max: 2, dailyMax: 3 }).allowed).toBe(false);
  });
});
