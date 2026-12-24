// @version 1.0.0
/**
 * Default S1 pipeline evidence orchestration (design 2026-12-17, ADR-0235) with
 * a stubbed LLM and offline publisher fetch: standard mode acquires publisher
 * evidence, derives a digest-bound sourced model draft and pauses at human
 * evidence review without saving a version or auto-publishing.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-pipeline-default-evidence.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const realLlm = await import("../../app/web-next/lib/llm.ts");
const realLlmSnapshot = { ...realLlm };
const PUBLISHER_ROOT =
  "https://www.marketsandmarkets.com/Market-Reports/operational-technology-ot-security-market-18524133.html";
let failProviderQuota = false;

function sourceItem() {
  return {
    label: "MarketsandMarkets OT Security",
    estimate: 10,
    year: 2026,
    cagr: 0.1,
    status: "consensus",
    source_type: "market_research",
    market_geography_evidence: "global market size",
    segment_split: [
      { label: "Generation", share_pct: 55, cagr: 0.1 },
      { label: "Other", share_pct: 45, cagr: 0.1 },
    ],
  };
}

mock.module("../../app/web-next/lib/llm.ts", () => ({
  ...realLlmSnapshot,
  isLlmConfigured: () => true,
  completeOrFallback: (_messages: unknown, _fallback: unknown, opts?: { maxTokens?: number }) => {
    const text = JSON.stringify(_messages);
    if (failProviderQuota) {
      throw new Error("LLM HTTP 429: rate limited by the provider: You have no credits remaining");
    }
    if (opts?.maxTokens === 400) return Promise.resolve({ source: "llm" as const, text: "stub summary" });
    if (text.includes("Web excerpt quantitative extraction")) {
      const items = [
        {
          excerpt_index: 0,
          url: PUBLISHER_ROOT,
          source_label: "MarketsandMarkets OT Security",
          size_b: 10,
          year: 2026,
          cagr: 0.1,
          source_type: "market_research",
          market_geography_evidence: "global market size",
          quote: "USD 10 billion in 2026 CAGR 10%",
          segment_split: [
            { label: "Generation", share_pct: 55, cagr: 0.1 },
            { label: "Other", share_pct: 45, cagr: 0.1 },
          ],
        },
      ];
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ items }) });
    }
    if (text.includes("Analyze where this industry sits in the value chain")) {
      return Promise.resolve({
        source: "llm" as const,
        text: JSON.stringify({
          position: "midstream",
          note: "x",
          relatedIndustries: [],
          segments: [
            { code: "generation", label: "Generation" },
            { code: "other", label: "Other" },
          ],
        }),
      });
    }
    if (text.includes("Analyze the competitive structure of this market")) {
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ structure: "x", players: [] }) });
    }
    if (text.includes("Provide estimates from 3 source perspectives")) {
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ sources: [sourceItem()] }) });
    }
    if (text.includes("Estimate the weight of each region and the segment mix")) {
      const codes = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
      const segs = ["generation", "other"];
      const regions = codes.map((code, i) => ({
        code,
        weight: i === 0 ? 20 : 16,
        mix: Object.fromEntries(segs.map((sg) => [sg, 50])),
        adjustment: "근거 있는 배분 조정 문장입니다",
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
const wr = await import("../../app/web-next/lib/web-research.ts");
const { getPublisherEvidenceRun, latestPublisherEvidenceRun } = await import(
  "../../app/web-next/lib/s1-publisher-evidence-store.ts"
);
const { getEvidenceReview, getEvidenceReviewBaseMatrix } = await import(
  "../../app/web-next/lib/s1-evidence-review-store.ts"
);
wr.setWebProvidersForTests([]);
wr.setWebResearchOverrideForTests({
  configured: true,
  sources: [
    {
      title: "MarketsandMarkets OT Security",
      url: PUBLISHER_ROOT,
      snippet: "OT security market 2026-2031 USD 10 billion in 2026 CAGR 10%",
    },
  ],
});

const NOW = new Date().toISOString();
const industryId = ulid();

beforeAll(() => {
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    "99804",
    "S1 기본 근거 산업",
    "s1 default evidence industry",
    NOW,
  ]);
});

afterAll(() => {
  mock.restore();
  mock.module("../../app/web-next/lib/llm.ts", () => realLlmSnapshot);
  wr.setWebProvidersForTests(null);
  wr.setWebResearchOverrideForTests(null);
  pipeline.setSourceAcquisitionDepsForTests(null);
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

function okFetch(url: string) {
  const geography = url.split("/").at(-1)?.toLowerCase() ?? "";
  const text =
    geography === "north-america"
      ? "North America Operational Technology (OT) Security Market 2026–2031 was USD 4.0 billion in 2026 and USD 6.0 billion in 2031."
      : geography === "europe"
        ? "Europe Operational Technology (OT) Security Market 2026–2031 was USD 2.5 billion in 2026 and USD 4.0 billion in 2031."
        : url === PUBLISHER_ROOT
          ? "World Operational Technology (OT) Security Market 2026–2031. global market size USD 10 billion in 2026 CAGR 10%, forecast USD 16.1 billion in 2031."
          : "Operational Technology (OT) Security Market 2026–2031 overview.";
  return Promise.resolve({
    url,
    finalUrl: url,
    status: "ok" as const,
    kind: "html" as const,
    title: "Operational Technology (OT) Security Market Report",
    text,
    tablesText: "",
    links: [],
    fetchedAt: NOW,
    charCount: text.length,
    untrusted: true as const,
  });
}

describe("default standard evidence pipeline", () => {
  test("acquires publisher evidence, drafts the model and pauses at human evidence review", async () => {
    pipeline.setSourceAcquisitionDepsForTests({ fetch: (url) => okFetch(url) });
    const analysisId = ulid();
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography, evidence_mode) VALUES (?,?,?,?,?,?,?)",
      [analysisId, industryId, "in_progress", "test", NOW, "global", "standard"],
    );
    await pipeline.runSizingPipeline(db, analysisId);

    const versions = db
      .query("SELECT version_no FROM market_sizing_version WHERE analysis_id = ?")
      .all(analysisId) as Array<{ version_no: number }>;
    expect(versions).toEqual([]);

    const analysis = db
      .query("SELECT status, evidence_review_state, evidence_mode FROM market_sizing_analysis WHERE id = ?")
      .get(analysisId) as { status: string; evidence_review_state: string; evidence_mode: string };
    expect(analysis).toEqual({
      status: "evidence_review_required",
      evidence_review_state: "pending",
      evidence_mode: "standard",
    });

    const run = latestPublisherEvidenceRun(db, analysisId);
    expect(run).not.toBeNull();
    expect(getPublisherEvidenceRun(db, analysisId, run!.id)?.evidence.pages.length).toBeGreaterThan(1);
    const review = getEvidenceReview(db, analysisId);
    expect(review?.state).toBe("pending");
    expect(review?.run_id).toBe(run!.id);
    expect(review?.missing_actions).toContain("complete_human_evidence_review");
    expect(review?.comparability).not.toBeNull();
    expect(getEvidenceReviewBaseMatrix(db, analysisId)).toBeDefined();
    expect(review?.model_digest).toMatch(/^[0-9a-f]{64}$/);
    expect(review?.supporting_candidates).toBeInstanceOf(Array);
    expect(getPublisherEvidenceRun(db, analysisId, run!.id)!.base_version_no).toBe(0);
    expect(
      (
        db.query("SELECT COUNT(*) AS n FROM market_supporting_source WHERE industry_id = ?").get(industryId) as {
          n: number;
        }
      ).n,
    ).toBe(0);
    const audits = db
      .query("SELECT action, target FROM audit_log WHERE action LIKE 's1_evidence_acquisition.%'")
      .all() as Array<{ action: string; target: string }>;
    expect(audits.some((a) => a.action === "s1_evidence_acquisition.pending_review")).toBe(true);
    expect(audits.every((a) => !a.target.includes("http"))).toBe(true);
  });

  test("provider quota failure preserves a protected prior version and records the failure class", async () => {
    pipeline.setSourceAcquisitionDepsForTests({ fetch: (url) => okFetch(url) });
    const analysisId = ulid();
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography, evidence_mode) VALUES (?,?,?,?,?,?,?)",
      [analysisId, industryId, "completed", "test", NOW, "global", "standard"],
    );
    const versionsBefore = db
      .query("SELECT version_no FROM market_sizing_version WHERE analysis_id = ?")
      .all(analysisId);
    // A pending dependent added while the protected rerun is in flight must be
    // cancelled on failure, not left for queue recovery to claim later.
    const childIndustryId = ulid();
    const childAnalysisId = ulid();
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      childIndustryId,
      "99805",
      "보호 재분석 대기 산업",
      "protected rerun pending child",
      NOW,
    ]);
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography, after_analysis_id, evidence_mode) VALUES (?,?,?,?,?,?,?,?)",
      [childAnalysisId, childIndustryId, "pending", "test", NOW, "global", analysisId, "standard"],
    );
    failProviderQuota = true;
    try {
      await expect(pipeline.runSizingPipeline(db, analysisId)).rejects.toThrow(/429|credits/i);
    } finally {
      failProviderQuota = false;
    }
    const row = db.query("SELECT status, error_message FROM market_sizing_analysis WHERE id = ?").get(analysisId) as {
      status: string;
      error_message: string | null;
    };
    expect(row.status).toBe("completed");
    expect(row.error_message ?? "").toMatch(/no credits remaining/i);
    expect(db.query("SELECT version_no FROM market_sizing_version WHERE analysis_id = ?").all(analysisId)).toEqual(
      versionsBefore,
    );
    const audit = db
      .query(
        "SELECT action FROM audit_log WHERE action = 's1_evidence_acquisition.provider_quota_exhausted' AND target LIKE ?",
      )
      .get(`${analysisId}:%`) as { action?: string } | null;
    expect(audit?.action).toBe("s1_evidence_acquisition.provider_quota_exhausted");
    const child = db
      .query("SELECT status, error_message FROM market_sizing_analysis WHERE id = ?")
      .get(childAnalysisId) as { status: string; error_message: string | null };
    expect(child.status).toBe("failed");
    expect(child.error_message ?? "").toMatch(/재분석 실패|re-analysis failed/i);
  });

  test("queue claim refuses a pending dependent when its completed root carries a rerun failure", () => {
    const rootIndustry = ulid();
    const childIndustry = ulid();
    const rootId = ulid();
    const childId = ulid();
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      rootIndustry,
      "99806",
      "큐 루트 산업",
      "queue root industry",
      NOW,
    ]);
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      childIndustry,
      "99807",
      "큐 대기 산업",
      "queue child industry",
      NOW,
    ]);
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography, error_message, evidence_mode) VALUES (?,?,?,?,?,?,?,?)",
      [rootId, rootIndustry, "completed", "test", NOW, "global", "보호 재분석 실패", "standard"],
    );
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography, after_analysis_id, evidence_mode) VALUES (?,?,?,?,?,?,?,?)",
      [childId, childIndustry, "pending", "test", NOW, "global", rootId, "standard"],
    );
    expect(pipeline.claimNextPendingDependent(db, rootId)).toBeNull();
    db.run("UPDATE market_sizing_analysis SET error_message = NULL WHERE id = ?", [rootId]);
    expect(pipeline.claimNextPendingDependent(db, rootId)).toBe(childId);
  });
});
