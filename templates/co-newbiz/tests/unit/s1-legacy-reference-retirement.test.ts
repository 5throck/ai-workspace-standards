// @version 1.0.0
/**
 * S1 legacy incomplete external reference retirement (design
 * 2026-12-15-s1-reference-horizon-legacy-retirement, DEC-20261215-03; D-3/D-4/D-5).
 * Pipeline fail-closed early block, failure row/error_message/no version/no LLM,
 * and reference_conflict waiver exemption excluding the reference from candidates.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe, mock } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-legacy-reference-retirement.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
const ENV_KEYS = [
  "TAVILY_API_KEY",
  "BRAVE_SEARCH_API_KEY",
  "SERPER_API_KEY",
  "WEB_SEARCH_DDG_ENABLED",
  "WEB_SEARCH_PLAYWRIGHT_ENABLED",
  "CHROME_PATH",
  "CO_NEWBIZ_LLM_PROVIDER",
  "CO_NEWBIZ_LLM_API_KEY",
  "CO_NEWBIZ_LLM_MODEL",
] as const;
const ENV_ORIGINALS = ENV_KEYS.map((k) => [k, process.env[k]] as const);
process.env.TAVILY_API_KEY = "";
delete process.env.BRAVE_SEARCH_API_KEY;
delete process.env.SERPER_API_KEY;
process.env.WEB_SEARCH_DDG_ENABLED = "false";
delete process.env.WEB_SEARCH_PLAYWRIGHT_ENABLED;
delete process.env.CHROME_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const realLlm = await import("../../app/web-next/lib/llm.ts");
const realLlmSnapshot = { ...realLlm };
let llmDisarmed = false;
const prompts: string[] = [];
const EXTRACTION_MARKER = "Web excerpt quantitative extraction";
const WEB_EXCERPT_SOURCE = {
  title: "검증 웹 출처",
  url: "https://example.com/verified-src",
  snippet: "시장 규모 및 구성 검증 발췌 — 2026년 100B CAGR 8.0%",
};

mock.module("../../app/web-next/lib/llm.ts", () => ({
  ...realLlmSnapshot,
  isLlmConfigured: () => (llmDisarmed ? realLlmSnapshot.isLlmConfigured() : true),
  completeOrFallback: (messages: unknown, fallback: unknown, opts?: { maxTokens?: number }) => {
    if (llmDisarmed) {
      return realLlmSnapshot.completeOrFallback(
        messages as Parameters<typeof realLlmSnapshot.completeOrFallback>[0],
        fallback as Parameters<typeof realLlmSnapshot.completeOrFallback>[1],
        opts as Parameters<typeof realLlmSnapshot.completeOrFallback>[2],
      );
    }
    const text = JSON.stringify(messages);
    prompts.push(text);
    if (opts?.maxTokens === 400) {
      return Promise.resolve({ source: "llm" as const, text: "스텁 요약" });
    }
    if (text.includes(EXTRACTION_MARKER)) {
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({
          items: [
            {
              excerpt_index: 0,
              url: WEB_EXCERPT_SOURCE.url,
              source_label: "SIA 2026",
              size_b: 100,
              year: 2026,
              cagr: 0.08,
              source_type: "trade_association",
              market_geography_evidence: "global market size",
              segment_split: [
                { label: "Construction", share_pct: 50, cagr: 0.08 },
                { label: "Mining", share_pct: 50, cagr: 0.08 },
              ],
            },
          ],
        }),
      });
    }
    if (text.includes("Analyze where this industry sits in the value chain")) {
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({
          position: "midstream",
          note: "x",
          relatedIndustries: [],
          segments: [
            { code: "construction", label: "건설" },
            { code: "mining", label: "광산" },
          ],
        }),
      });
    }
    if (text.includes("Analyze the competitive structure of this market")) {
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({ structure: "경쟁적", players: [] }),
      });
    }
    if (text.includes("Provide estimates from 3 source perspectives")) {
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({
          sources: [
            {
              label: "SIA 2026",
              estimate: 100,
              year: 2026,
              cagr: 0.08,
              status: "consensus",
              source_type: "trade_association",
              market_geography_evidence: "global market size",
              segment_split: [
                { label: "Construction", share_pct: 50, cagr: 0.08 },
                { label: "Mining", share_pct: 50, cagr: 0.08 },
              ],
            },
          ],
        }),
      });
    }
    if (text.includes("Estimate the weight of each region and the segment mix")) {
      const codes = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
      const segs = text.includes("construction") ? ["construction", "mining"] : ["national_total"];
      const regions = codes.map((code, i) => ({
        code,
        weight: i === 0 ? 20 : 16,
        mix: Object.fromEntries(segs.map((sg) => [sg, 50])),
        adjustment: "충분히 구체적인 배분 근거 문장입니다",
      }));
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ regions }) });
    }
    if (text.includes("publicly reported future market forecast")) {
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ available: false }) });
    }
    return Promise.resolve({ source: "llm" as const, text: JSON.stringify({}) });
  },
}));

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { ulid } = await import("../../db/lib/ulid.ts");
const pipeline = await import("../../app/web-next/lib/market-sizing-pipeline.ts");
const { createWaiver } = await import("../../app/web-next/lib/market-waiver.ts");
const { LEGACY_REFERENCE_FAILURE_CODE } = await import("../../app/web-next/lib/market-pinning.ts");
const wr = await import("../../app/web-next/lib/web-research.ts");
wr.setWebProvidersForTests([]);
wr.setWebResearchOverrideForTests({ configured: true, sources: [WEB_EXCERPT_SOURCE] });

const NOW = new Date().toISOString();

beforeAll(() => {
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    ulid(),
    "레거시 참조 테스트 산업",
    "legacy reference test",
    NOW,
  ]);
});

afterAll(() => {
  llmDisarmed = true;
  mock.restore();
  mock.module("../../app/web-next/lib/llm.ts", () => realLlmSnapshot);
  wr.setWebProvidersForTests(null);
  wr.setWebResearchOverrideForTests(null);
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
  for (const [k, v] of ENV_ORIGINALS) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

function newIndustryAnalysis(geography: "domestic" | "global" | null): { industryId: string; aid: string } {
  const industryId = ulid();
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    industryId,
    "레거시 테스트 산업",
    "legacy test industry",
    NOW,
  ]);
  const aid = ulid();
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography) VALUES (?,?,?,?,?,?)",
    [aid, industryId, "in_progress", "test", NOW, geography],
  );
  return { industryId, aid };
}

function insertLegacyReference(industryId: string, label = "DataM Intelligence"): string {
  const id = `mer-legacy-${ulid()}`;
  db.run(
    `INSERT INTO market_external_reference
       (id, industry_id, version_no, source_label, target_year, external_cagr_pct, external_size_b, captured_from, created_by, created_at, market_geography, base_year, base_size_b)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, industryId, 1, label, 2035, 11.0, 14.73, "user", "test", NOW, null, null, null],
  );
  return id;
}

const versionsOf = (aid: string) =>
  db
    .query("SELECT version_no, payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no")
    .all(aid) as Array<{
    version_no: number;
    payload: string;
  }>;

const failuresOf = (aid: string) =>
  db
    .query("SELECT code, route, version_attempt, detail_json FROM market_sizing_run_failure WHERE analysis_id = ?")
    .all(aid) as Array<{ code: string; route: string; version_attempt: number; detail_json: string }>;

describe("legacy incomplete reference — pipeline fail-closed and waiver (D-4/D-5)", () => {
  test("no waiver: blocks before LLM/candidates with failure row, error_message, no version", async () => {
    const { industryId, aid } = newIndustryAnalysis("global");
    const refId = insertLegacyReference(industryId, "DataM Intelligence");
    prompts.length = 0;
    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/reference_legacy_incomplete/);
    expect(prompts).toHaveLength(0);
    expect(versionsOf(aid)).toHaveLength(0);
    const rows = failuresOf(aid);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      code: LEGACY_REFERENCE_FAILURE_CODE,
      route: "pipeline",
      version_attempt: 1,
    });
    const detail = JSON.parse(rows[0].detail_json) as {
      geography: string;
      referenceId: string;
      referenceLabel: string;
      missingFields: string[];
      detail?: string;
      attempt_id?: string;
    };
    expect(detail.geography).toBe("global");
    expect(detail.referenceId).toBe(refId);
    expect(detail.referenceLabel).toBe("DataM Intelligence");
    expect(detail.missingFields).toEqual(["base_year", "base_size_b", "market_geography"]);
    expect(typeof detail.detail).toBe("string");
    expect(typeof detail.attempt_id).toBe("string");
    const analysisRow = db.query("SELECT status, error_message FROM market_sizing_analysis WHERE id = ?").get(aid) as {
      status: string;
      error_message: string | null;
    };
    expect(analysisRow.status).toBe("failed");
    expect(
      (analysisRow.error_message ?? "").startsWith(
        "출처 고정 차단(reference_legacy_incomplete) — 사람이 기록한 활성 외부 참조(DataM Intelligence)",
      ),
    ).toBe(true);
    expect(analysisRow.error_message).toContain("base_year, base_size_b, market_geography");
    expect(analysisRow.error_message).toContain("레거시 참조를 폐기한 뒤 재분석하세요");
    const audits = db
      .query("SELECT target FROM audit_log WHERE action = 'market_sizing_analysis.gate_blocked' AND target = ?")
      .all(`${aid}#${LEGACY_REFERENCE_FAILURE_CODE}`) as Array<{ target: string }>;
    expect(audits).toHaveLength(1);
  });

  test("reference_conflict waiver (label subject) exempts the run, records appliedWaivers, excludes reference", async () => {
    const { industryId, aid } = newIndustryAnalysis("global");
    const refId = insertLegacyReference(industryId, "DataM waiver reference");
    createWaiver(db, {
      industryId,
      analysisId: aid,
      scope: "reference_conflict",
      subjectKey: "DataM waiver reference",
      actor: "s1ana",
      reason: "사람이 레거시 참조 예외 승인",
      decId: "DEC-20261215-03",
      at: NOW,
    });
    prompts.length = 0;
    await expect(pipeline.runSizingPipeline(db, aid)).resolves.toBeUndefined();
    expect(prompts.length).toBeGreaterThan(0);
    expect(versionsOf(aid)).toHaveLength(1);
    expect(failuresOf(aid)).toHaveLength(0);
    const matrix = JSON.parse(versionsOf(aid)[0].payload).matrix as {
      primarySource: { label: string };
      sourcePinning: { waived: boolean; waiver: { scope: string; reason: string } | null };
      anchor: { sources: Array<{ label: string }> };
    };
    expect(matrix.primarySource.label).toBe("SIA 2026");
    expect(matrix.sourcePinning.waived).toBe(true);
    expect(matrix.sourcePinning.waiver?.scope).toBe("reference_conflict");
    expect(matrix.sourcePinning.waiver?.reason).toBe("사람이 레거시 참조 예외 승인");
    expect(matrix.anchor.sources.some((s) => s.label === "DataM waiver reference")).toBe(false);
    // The legacy row is untouched (no backfill, no supersede).
    const refRow = db
      .query(
        "SELECT superseded_at, base_year, base_size_b, market_geography FROM market_external_reference WHERE id = ?",
      )
      .get(refId) as {
      superseded_at: string | null;
      base_year: number | null;
      base_size_b: number | null;
      market_geography: string | null;
    };
    expect(refRow).toEqual({ superseded_at: null, base_year: null, base_size_b: null, market_geography: null });
  });

  test("non-legacy reference_incomplete flow still blocks with its existing code", async () => {
    const { industryId, aid } = newIndustryAnalysis("global");
    const refId = `mer-incomplete-${ulid()}`;
    db.run(
      `INSERT INTO market_external_reference
         (id, industry_id, version_no, source_label, target_year, external_cagr_pct, external_size_b, captured_from, created_by, created_at, market_geography, base_year, base_size_b)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [refId, industryId, 1, "Non-legacy incomplete ref", 2030, 0, null, "user", "test", NOW, "global", 2025, 12],
    );
    prompts.length = 0;
    await expect(pipeline.runSizingPipeline(db, aid)).rejects.toThrow(/reference_incomplete/);
    expect(versionsOf(aid)).toHaveLength(0);
    const rows = failuresOf(aid);
    expect(rows[0]?.code).toBe("reference_incomplete");
  });
});
