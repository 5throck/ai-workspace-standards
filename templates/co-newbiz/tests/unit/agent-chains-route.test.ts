// /api/agents/query output-locale pass-through and deterministic chain prose
// (ADR-0230 / design 2026-12-16-llm-output-locale §4.1, §5, §8, §12 row 11).
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-agent-chains-route.sqlite");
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
const { ulid } = await import("../../db/lib/ulid.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");

const NOW = new Date().toISOString();
let cookie = "";
let opportunityId = "";

async function login(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
  await createUser(db, {
    userId: "chain-analyst",
    role: "analyst",
    password: testPassword("chain-123456"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "chain-analyst", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login("chain-analyst", testPassword("chain-123456"));
  opportunityId = ulid();
  db.run("INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at) VALUES (?,?,?,?,?,?)", [
    opportunityId,
    "Acme Robotics",
    "Global",
    "identified",
    "test",
    NOW,
  ]);
});

afterAll(() => {
  resetDb();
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

async function queryChain(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const res = await nextRequest("/api/agents/query", {
    method: "POST",
    headers: { cookie, "content-type": "application/json", ...headers },
    body: JSON.stringify({ query: "이 기회를 종합 평가해줘", opportunityId, ...body }),
  });
  const json = (await res.json()) as {
    data?: {
      mode: string;
      chain: string;
      answer: string;
      proposalOnly: boolean;
      steps: Array<{ step: number; agentKey: string; purpose: string; summary: string; source: string }>;
    };
  };
  return { res, data: json.data };
}

describe("POST /api/agents/query chain locale", () => {
  test("Accept-Language en resolves the request locale for chain prompts and fallback prose", async () => {
    const { res, data } = await queryChain({}, { "accept-language": "en-US,en;q=0.9" });
    expect(res.status).toBe(200);
    expect(data?.mode).toBe("chain");
    expect(data?.chain).toBe("opportunity_evaluation");
    expect(data?.proposalOnly).toBe(true);
    expect(data?.steps.map((s) => s.agentKey)).toEqual([
      "market-intelligence-agent",
      "risk-officer",
      "process-governance-manager",
      "pm",
    ]);
    expect(data?.steps.map((s) => s.purpose)).toEqual([
      "Opportunity and risk factors",
      "Attractiveness view",
      "Fit view",
      "Synthesis",
    ]);
    expect(data?.answer).toBe("Deterministic fallback — review each perspective and have an analyst synthesize them.");
    expect(JSON.stringify(data)).not.toMatch(/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/);
    const audits = db.query("SELECT action, target FROM audit_log WHERE action = 'agent_chain_run'").all() as Array<{
      action: string;
      target: string;
    }>;
    expect(audits.some((a) => a.target === `opportunity_evaluation:${opportunityId}`)).toBe(true);
    const logged = db.query("SELECT detail_json FROM llm_call_log").all() as Array<{ detail_json: string | null }>;
    const chainRows = logged.filter((r) => (r.detail_json ?? "").includes('"outputLocale":"en"'));
    expect(chainRows.length).toBeGreaterThanOrEqual(4);
    const scopedRows = db
      .query("SELECT COUNT(*) AS n FROM llm_call_log WHERE context_type = 'opportunity' AND context_id = ?")
      .get(opportunityId) as { n: number };
    expect(scopedRows.n).toBeGreaterThanOrEqual(4);
  });

  test("explicit body locale wins over Accept-Language and reverts chain prose to Korean", async () => {
    const { res, data } = await queryChain({ locale: "ko" }, { "accept-language": "en-US,en;q=0.9" });
    expect(res.status).toBe(200);
    expect(data?.steps.map((s) => s.purpose)).toEqual(["기회/위험 요인", "매력도 관점", "적합성 관점", "종합"]);
    expect(data?.answer).toBe("결정론 폴백 — 각 관점 분석을 확인한 뒤 분석가가 종합하세요.");
  });
});

describe("POST /api/agents/query single-agent locale", () => {
  test("Accept-Language en renders the single-agent prompt fallback in English and records outputLocale", async () => {
    const before = db.query("SELECT COUNT(*) c FROM llm_call_log").get() as { c: number };
    const res = await nextRequest("/api/agents/query", {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "accept-language": "en-US,en;q=0.9" },
      body: JSON.stringify({ query: "시장 규모와 산업을 분석해줘" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data?: { mode: string; agentKey: string; answer: string; source: string };
    };
    expect(body.data?.mode).toBe("single");
    expect(body.data?.agentKey).toBe("market-intelligence-agent");
    expect(body.data?.source).toBe("synthesis");
    expect(body.data?.answer).toContain("LLM is not configured");
    expect(body.data?.answer).not.toMatch(/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/);
    const after = db.query("SELECT COUNT(*) c FROM llm_call_log").get() as { c: number };
    expect(after.c).toBeGreaterThan(before.c);
    const rows = db
      .query("SELECT detail_json FROM llm_call_log ORDER BY created_at DESC, id DESC LIMIT 1")
      .all() as Array<{ detail_json: string | null }>;
    expect(rows[0]?.detail_json ?? "").toContain('"outputLocale":"en"');
  });

  test("explicit locale ko renders the single-agent prompt fallback in Korean", async () => {
    const res = await nextRequest("/api/agents/query", {
      method: "POST",
      headers: { cookie, "content-type": "application/json", "accept-language": "en-US,en;q=0.9" },
      body: JSON.stringify({ query: "시장 규모와 산업을 분석해줘", locale: "ko" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data?: { mode: string; answer: string } };
    expect(body.data?.mode).toBe("single");
    expect(body.data?.answer).toContain("LLM이 구성되지 않았습니다");
  });
});
