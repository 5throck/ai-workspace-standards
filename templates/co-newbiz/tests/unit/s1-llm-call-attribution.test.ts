// @version 1.0.0
/**
 * S1 search/source-acquisition LLM call attribution (design
 * 2026-12-15-s1-search-source-acquisition-design D-15/D-16/D-17, migration 0222).
 *
 * Pins:
 *  - the three s1.search_* prompts exist with exact stable catalog purposes,
 *    owner market-intelligence-agent, and activity S1.data-source-acquisition;
 *  - promptAgent keeps the catalog purpose by default and forwards context/detail;
 *  - detail_json sanitizer drops prompt/response/query/secrets and caps length;
 *  - a real completeOrFallback call persists detail_json + context without raw text.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-llm-call-attribution.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { PROMPTS } = await import("../../app/web-next/lib/prompts.generated.ts");
const { PM_CATALOG } = await import("../../app/web-next/lib/pm-catalog.generated.ts");
const { promptAgent } = await import("../../app/web-next/lib/prompts.ts");
const { completeOrFallback, serializeCallDetail, LLM_CALL_DETAIL_MAX_CHARS } = await import(
  "../../app/web-next/lib/llm.ts"
);

const ENV_KEYS = ["CO_NEWBIZ_LLM_PROVIDER", "CO_NEWBIZ_LLM_BASE_URL", "CO_NEWBIZ_LLM_API_KEY", "CO_NEWBIZ_LLM_MODEL"];
const savedEnv: Record<string, string | undefined> = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

const STABLE_PURPOSES = {
  "s1.search_query_expand": "S1 데이터 출처 검색 — 질의 확장",
  "s1.search_excerpt_extract": "S1 데이터 출처 검색 — 웹 발췌 시장규모 추출",
  "s1.search_reference_verify": "S1 데이터 출처 검색 — 인용 원출처 검증",
} as const;

beforeAll(() => {
  process.env.CO_NEWBIZ_LLM_PROVIDER = "none";
  delete process.env.CO_NEWBIZ_LLM_BASE_URL;
  delete process.env.CO_NEWBIZ_LLM_API_KEY;
  delete process.env.CO_NEWBIZ_LLM_MODEL;
});

afterAll(() => {
  resetDb();
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      return;
    } catch {
      void attempt;
    }
  }
});

describe("D-16 stable catalog purposes for S1 data-source acquisition", () => {
  test("the three search prompts exist with exact purposes, agent, activity and 5-section skeleton", () => {
    for (const [key, purpose] of Object.entries(STABLE_PURPOSES)) {
      const entry = (PROMPTS as Record<string, { agent: string | null; purpose: string; system: string }>)[key];
      expect(entry).toBeDefined();
      expect(entry!.purpose).toBe(purpose);
      expect(entry!.agent).toBe("market-intelligence-agent");
      const catalog = (
        PM_CATALOG as Record<
          string,
          { purpose: string; agentKey: string | null; stageId: string | null; activityId: string | null }
        >
      )[key];
      expect(catalog).toBeDefined();
      expect(catalog!.purpose).toBe(purpose);
      expect(catalog!.agentKey).toBe("market-intelligence-agent");
      expect(catalog!.stageId).toBe("S1");
      expect(catalog!.activityId).toBe("data-source-acquisition");
      for (const heading of [
        "# Evidence boundary",
        "# Task",
        "# Output contract",
        "# Language",
        "# Proposal-only disclaimer",
      ]) {
        expect(entry!.system).toContain(heading);
      }
    }
  });

  test("promptAgent defaults to the catalog purpose and forwards contextType/contextId/detail", () => {
    for (const [key, purpose] of Object.entries(STABLE_PURPOSES)) {
      const meta = promptAgent(key as keyof typeof PROMPTS, {
        contextType: "market_sizing_analysis",
        contextId: "analysis-1",
        detail: { search_run_id: "01JTEST", step: "anchor", round: 2, role: "excerpt_extract" },
      });
      expect(meta.purpose).toBe(purpose);
      expect(meta.contextType).toBe("market_sizing_analysis");
      expect(meta.contextId).toBe("analysis-1");
      expect(meta.detail).toEqual({
        search_run_id: "01JTEST",
        step: "anchor",
        round: 2,
        role: "excerpt_extract",
      });
    }
    // Existing callers passing a purpose override remain type/runtime compatible.
    expect(promptAgent("s1.sizing_summarize", { purpose: "legacy override" }).purpose).toBe("legacy override");
  });
});

describe("D-16/D-17 detail_json sanitizer", () => {
  test("keeps metadata only and drops prompt/response/query/secrets", () => {
    const json = serializeCallDetail({
      search_run_id: "01JSEARCHRUN",
      analysis_id: "an-1",
      stage: "S1",
      step: "anchor",
      round: 2,
      role: "excerpt_extract",
      purposeDetail: "S1 step 2 — 웹 발췌 시장규모 추정 추출",
      prompt: "RAW PROMPT SHOULD NOT STORE",
      promptText: "RAW PROMPT 2",
      response: "RAW RESPONSE",
      query: "raw user query",
      queries: ["q1"],
      api_key: "sk-should-not-leak-12345678",
      Authorization: "Bearer abcdef123456",
      system: "system prompt",
      items: [{ title: "only counts matter", content: "drop me" }],
    });
    expect(json).not.toBeNull();
    expect(json!.length).toBeLessThanOrEqual(LLM_CALL_DETAIL_MAX_CHARS);
    expect(json).not.toContain("RAW PROMPT");
    expect(json).not.toContain("RAW RESPONSE");
    expect(json).not.toContain("raw user query");
    expect(json).not.toContain("sk-should-not-leak");
    expect(json).not.toContain("Bearer abcdef");
    expect(json).not.toContain("system prompt");
    const parsed = JSON.parse(json!) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      search_run_id: "01JSEARCHRUN",
      analysis_id: "an-1",
      stage: "S1",
      step: "anchor",
      round: 2,
      role: "excerpt_extract",
      purposeDetail: "S1 step 2 — 웹 발췌 시장규모 추정 추출",
    });
    expect(parsed.prompt).toBeUndefined();
    expect(parsed.response).toBeUndefined();
    expect(parsed.query).toBeUndefined();
    expect(parsed.api_key).toBeUndefined();
    expect(parsed.Authorization).toBeUndefined();
    expect(parsed.system).toBeUndefined();
  });

  test("caps oversized detail at 2,000 chars while staying valid JSON", () => {
    const huge = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`field_${i}`, "x".repeat(120)]));
    const json = serializeCallDetail(huge);
    expect(json).not.toBeNull();
    expect(json!.length).toBeLessThanOrEqual(LLM_CALL_DETAIL_MAX_CHARS);
    expect(() => JSON.parse(json!)).not.toThrow();
    expect(serializeCallDetail(undefined)).toBeNull();
  });

  test("completeOrFallback writes catalog purpose, context and sanitized detail_json", async () => {
    await completeOrFallback([{ role: "user", content: "RAW PROMPT MUST NOT BE LOGGED" }], () => "deterministic", {
      agent: promptAgent("s1.search_excerpt_extract", {
        contextType: "market_sizing_analysis",
        contextId: "analysis-42",
        detail: {
          search_run_id: "01JRUN42",
          analysis_id: "analysis-42",
          stage: "S1",
          step: "anchor",
          round: 1,
          role: "excerpt_extract",
          purposeDetail: "S1 step 2 — 웹 발췌 시장규모 추정 추출",
          prompt: "RAW PROMPT MUST NOT BE LOGGED",
          query: "RAW QUERY",
          api_key: "sk-secret-xxxxxxxx",
        },
      }),
    });
    const row = db
      .query(
        "SELECT purpose, context_type, context_id, detail_json FROM llm_call_log ORDER BY created_at DESC, id DESC LIMIT 1",
      )
      .get() as {
      purpose: string;
      context_type: string | null;
      context_id: string | null;
      detail_json: string | null;
    };
    expect(row.purpose).toBe(STABLE_PURPOSES["s1.search_excerpt_extract"]);
    expect(row.context_type).toBe("market_sizing_analysis");
    expect(row.context_id).toBe("analysis-42");
    expect(row.detail_json).toBeTypeOf("string");
    expect(row.detail_json!.length).toBeLessThanOrEqual(LLM_CALL_DETAIL_MAX_CHARS);
    expect(row.detail_json).not.toContain("RAW PROMPT");
    expect(row.detail_json).not.toContain("RAW QUERY");
    expect(row.detail_json).not.toContain("sk-secret");
    const detail = JSON.parse(row.detail_json!) as Record<string, unknown>;
    expect(detail.search_run_id).toBe("01JRUN42");
    expect(detail.step).toBe("anchor");
    expect(detail.round).toBe(1);
    expect(detail.role).toBe("excerpt_extract");
    expect(detail.purposeDetail).toBe("S1 step 2 — 웹 발췌 시장규모 추정 추출");
  });

  test("S1 pipeline source no longer overrides catalog purposes and uses the search prompt keys", () => {
    const source = readFileSync(join(PROJECT_ROOT, "app/web-next/lib/market-sizing-pipeline.ts"), "utf8");
    expect(source).not.toContain("purpose: `S1 파이프라인 —");
    expect(source).not.toContain("purpose: `S1 시장규모 단계 요약 —");
    expect(source).toContain('"s1.sizing_ask_json.value_chain_position"');
    expect(source).toContain('renderS1Prompt("s1.search_query_expand"');
    expect(source).toContain("s1.search_excerpt_extract.anchor_full_text");
    expect(source).toContain("s1AgentMeta");
    expect(source).toContain("purposeDetail");
  });
});
