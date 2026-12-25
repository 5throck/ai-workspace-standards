// @version 1.0.0
/**
 * S1 default evidence review/publish route integration (design 2026-12-17,
 * ADR-0235): first-version (base 0) pending review → exact-digest human
 * approval → seed publication with server-derived evidence metadata; legacy
 * version read as legacy_unknown without rewriting; pending review blocks a
 * rerun from resetting/orphaning the checkpoint; lightweight rerun validation.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

import {
  buildForecastComparability,
  coverageSummaryFromEvidence,
} from "../../app/web-next/lib/s1-evidence-acquisition.ts";
import {
  getPublisherEvidenceRun,
  recordPublisherEvidenceRun,
} from "../../app/web-next/lib/s1-publisher-evidence-store.ts";
import { getEvidenceReview, upsertEvidenceReview } from "../../app/web-next/lib/s1-evidence-review-store.ts";
import type { PublisherSeriesEvidence } from "../../app/web-next/lib/s1-publisher-series.ts";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-evidence-review-routes.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { ulid } = await import("../../db/lib/ulid.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { clearActiveRunsForTests } = await import("../../app/web-next/lib/market-sizing-active-runs.ts");

const NOW = new Date().toISOString();
let analystCookie = "";
let analysisSeq = 0;

async function login(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  await createUser(db, {
    userId: "s1evr",
    role: "analyst",
    password: testPassword("s1-evidence-123456"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "s1evr", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  analystCookie = await login("s1evr", testPassword("s1-evidence-123456"));
});

afterEach(() => {
  clearActiveRunsForTests();
});

afterAll(() => {
  clearActiveRunsForTests();
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

function jsonOf(res: Response) {
  return res
    .clone()
    .json()
    .catch(() => ({})) as Promise<{ data?: any; meta?: any; error?: { code?: string; message?: string } }>;
}

function get(path: string) {
  return nextRequest(path, { headers: { cookie: analystCookie } });
}

function post(path: string, body: unknown) {
  return nextRequest(path, {
    method: "POST",
    headers: { cookie: analystCookie },
    body: JSON.stringify(body),
  });
}

function newAnalysis(status: string, evidenceReviewState: string | null = null): string {
  const id = ulid();
  const ind = ulid();
  analysisSeq++;
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    ind,
    `E${String(analysisSeq).padStart(5, "0")}`,
    `근거 분석 산업 ${analysisSeq}`,
    `Evidence analysis industry ${analysisSeq}`,
    NOW,
  ]);
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography, evidence_mode, evidence_review_state) VALUES (?,?,?,?,?,?,?,?)",
    [id, ind, status, "test", NOW, "global", "standard", evidenceReviewState],
  );
  return id;
}

const ROOT = "https://www.marketsandmarkets.com/Market-Reports/operational-technology-ot-security-market-18524133.html";

function baseMatrix() {
  return {
    industryLabel: "OT security",
    provenance: "llm-estimate",
    marketGeography: "global",
    regions: [
      { code: "north", label: "North", weight: 40, mix: { generation: 55, other: 45 }, adjustment: "test" },
      { code: "rest", label: "Rest", weight: 60, mix: { generation: 55, other: 45 }, adjustment: "test" },
    ],
    segments: [
      { code: "generation", label: "Generation" },
      { code: "other", label: "Other" },
    ],
    anchor: { total: 10, sources: [] },
    baseline2026: {
      north: { generation: 2.2, other: 1.8 },
      rest: { generation: 3.3, other: 2.7 },
    },
    cagrBase: {
      north: { generation: 0.1, other: 0.1 },
      rest: { generation: 0.1, other: 0.1 },
    },
    chainGrade: { grade: "A", statisticalHops: 0, hops: [] },
    chainDirection: { position: "mid", relatedIndustries: [] },
    qualitative: { opportunityFactors: [], riskFactors: [] },
    consistency: { bottomUpCagr: 10, topDownCagr: 10, tolerance: "Test fixture" },
    limitations: [],
    crossValidation: [],
  };
}

function evidenceFixture(): PublisherSeriesEvidence {
  return {
    publisher: "MarketsandMarkets",
    edition: "TC8139",
    status: "review_required",
    search_method: "pilot_scope_and_publisher_links",
    page_budget: 24,
    limits_hit: [],
    adapter_id: "marketsandmarkets-tc8139",
    geography_scope: "global",
    pages: [
      {
        geography: "World",
        level: "world",
        url: ROOT,
        basis: "submitted",
        status: "evidence_found",
        overview_excerpts: ["World OT security market was USD 10 billion in 2026."],
        tables: [],
        listed_tables: [],
      },
    ],
  };
}

const sourcedModel = (runId: string) => ({
  base_version_no: 0,
  publisher_evidence_run_id: runId,
  anchor_source_key: "world",
  global_cagr: 0.1,
  sources: [
    {
      key: "world",
      label: "Publisher",
      url: ROOT,
      disposition: "adopted",
      scope: "Global OT security",
      reason: "Source verified",
      estimate_usd_b: 10,
      estimate_year: 2026,
    },
  ],
  segments: [
    { code: "generation", label: "Generation", share_pct: 55, forecast_cagr: 0.1 },
    { code: "other", label: "Other", share_pct: 45, forecast_cagr: 0.1 },
  ],
  regions: [
    {
      code: "north",
      label: "North",
      allocation: "fixed",
      scope_countries: ["US", "CA"],
      base_terms: [{ source_key: "world", year: 2026, usd_b: 4, operation: "add" }],
      forecast_terms: [{ source_key: "world", year: 2031, usd_b: 4 * 1.1 ** 5, operation: "add" }],
      forecast_year: 2031,
      rationale: "Published North subtotal",
    },
    {
      code: "rest",
      label: "Unallocated",
      allocation: "relative",
      residual: true,
      base_terms: [{ source_key: "world", year: 2026, usd_b: 6, operation: "add" }],
      forecast_terms: [{ source_key: "world", year: 2031, usd_b: 6 * 1.1 ** 5, operation: "add" }],
      forecast_year: 2031,
      rationale: "Source complement",
    },
  ],
});

describe("evidence review → approve → publish (base version 0)", () => {
  test("human approval of the exact digest publishes v1 with server-derived standard metadata", async () => {
    const analysisId = newAnalysis("evidence_review_required", "pending");
    const run = recordPublisherEvidenceRun(db, analysisId, 0, evidenceFixture(), "test");
    const coverage = coverageSummaryFromEvidence(evidenceFixture());
    upsertEvidenceReview(db, {
      analysisId,
      state: "pending",
      mode: "standard",
      baseVersionNo: 0,
      runId: run.id,
      draftId: null,
      modelDigest: null,
      actor: "market-sizing-pipeline",
      now: NOW,
      payload: {
        base_version_no: 0,
        mode: "standard",
        run_id: run.id,
        evidence_digest: run.evidence_digest,
        draft_id: null,
        model_digest: null,
        coverage_summary: coverage,
        comparability: buildForecastComparability({
          internalGeography: "global",
          internalSizeUsd: 14.64,
          internalCagrPct: 10,
          internalTargetYear: 2030,
          external: null,
        }),
        supporting_candidates: [],
        supporting_source_ids: [],
        reasons: [],
        limits: [],
        budget_state: null,
        missing_actions: ["complete_human_evidence_review"],
        base_matrix: baseMatrix(),
      },
    });

    const reviewPath = `/api/market-overview/analyses/${analysisId}/search-assist/publisher-series/${run.id}/review`;
    const draft = await jsonOf(await post(reviewPath, { sourced_regional_model: sourcedModel(run.id) }));
    expect(draft.error ?? null).toBeNull();
    expect(draft.data.draft.model_digest).toMatch(/^[0-9a-f]{64}$/);

    const decision = {
      draft_id: draft.data.draft.id,
      model_digest: draft.data.draft.model_digest,
      decision: "approved",
      reason: "Reviewed the linked evidence, limits and regional scope.",
      acknowledge_evidence_limits: true,
    };
    const approve = await nextRequest(reviewPath, {
      method: "PATCH",
      headers: { cookie: analystCookie },
      body: JSON.stringify(decision),
    });
    expect(approve.status).toBe(200);
    expect((await jsonOf(approve)).data.draft.decision).toBe("approved");
    expect(getEvidenceReview(db, analysisId)?.state).toBe("approved");

    const seeded = await post(`/api/market-overview/analyses/${analysisId}/seed`, {
      sourced_regional_model: sourcedModel(run.id),
    });
    const seededBody = await jsonOf(seeded);
    expect(seeded.status).toBe(201);
    expect(seededBody.data.version_no).toBe(1);

    const saved = db
      .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? AND version_no = 1")
      .get(analysisId) as { payload: string };
    const parsed = JSON.parse(saved.payload) as {
      matrix: {
        evidenceAcquisition: {
          mode: string;
          tier: string;
          status: string;
          publisher_evidence_run_id: string;
          review: { decision: string; decided_by: string; base_version_no: number };
        };
        publisherEvidenceReview: { run_id: string; decision_by: string };
      };
    };
    expect(parsed.matrix.evidenceAcquisition.mode).toBe("standard");
    expect(parsed.matrix.evidenceAcquisition.tier).toBe("standard");
    expect(parsed.matrix.evidenceAcquisition.status).toBe("approved");
    expect(parsed.matrix.evidenceAcquisition.publisher_evidence_run_id).toBe(run.id);
    expect(parsed.matrix.evidenceAcquisition.review.decision).toBe("approved");
    expect(parsed.matrix.evidenceAcquisition.review.decided_by).toBe("s1evr");
    expect(parsed.matrix.evidenceAcquisition.review.base_version_no).toBe(0);
    expect(parsed.matrix.publisherEvidenceReview.run_id).toBe(run.id);

    const review = getEvidenceReview(db, analysisId);
    expect(review?.state).toBe("published");
    expect(review?.published_version_no).toBe(1);
    const analysisRow = db
      .query("SELECT status, evidence_review_state FROM market_sizing_analysis WHERE id = ?")
      .get(analysisId) as { status: string; evidence_review_state: string };
    expect(analysisRow).toEqual({ status: "completed", evidence_review_state: "published" });

    const detail = await jsonOf(await get(`/api/market-overview/analyses/${analysisId}`));
    expect(detail.data.awaiting_evidence_review).toBe(false);
    expect(detail.data.versions[0].evidenceAcquisition.tier).toBe("standard");
    expect(detail.data.evidence_acquisition.tier).toBe("standard");
  });
});

describe("legacy reads and pending-review rerun safety", () => {
  test("stored versions without evidence metadata read as legacy_unknown without rewriting", async () => {
    const analysisId = newAnalysis("completed");
    const payload = JSON.stringify({
      matrix: {
        industryLabel: "Legacy industry",
        provenance: "llm-estimate",
        primarySource: {
          label: "Legacy source",
          url: "https://example.com/legacy-report",
          origin: "pool",
          raw: { sourceType: "market_research" },
        },
        regions: [],
        baseline2026: {},
        cagrBase: {},
        anchor: { total: 70.96, sources: [] },
        chainGrade: { grade: "C" },
        chainDirection: { position: "mid", relatedIndustries: [] },
        qualitative: { opportunityFactors: [], riskFactors: [] },
        consistency: { bottomUpCagr: 7.3, topDownCagr: 7.3 },
        crossValidation: [],
        limitations: [],
      },
    });
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [ulid(), analysisId, 17, payload, "legacy", NOW],
    );
    const detail = await jsonOf(await get(`/api/market-overview/analyses/${analysisId}`));
    expect(detail.data.versions[0].evidenceAcquisition.tier).toBe("legacy_unknown");
    const stored = db
      .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? AND version_no = 17")
      .get(analysisId) as { payload: string };
    expect(stored.payload).toBe(payload);
    expect(JSON.parse(stored.payload).matrix.evidenceAcquisition).toBeUndefined();
  });

  test("pending review is returned as a live checkpoint instead of being reset by rerun", async () => {
    const analysisId = newAnalysis("evidence_review_required", "pending");
    const run = recordPublisherEvidenceRun(db, analysisId, 0, evidenceFixture(), "test");
    upsertEvidenceReview(db, {
      analysisId,
      state: "pending",
      mode: "standard",
      baseVersionNo: 0,
      runId: run.id,
      actor: "market-sizing-pipeline",
      now: NOW,
      payload: {
        base_version_no: 0,
        mode: "standard",
        run_id: run.id,
        evidence_digest: run.evidence_digest,
        draft_id: null,
        model_digest: null,
        coverage_summary: null,
        comparability: null,
        supporting_candidates: [],
        supporting_source_ids: [],
        reasons: ["complete_human_evidence_review"],
        limits: [],
        budget_state: null,
        missing_actions: ["complete_human_evidence_review"],
      },
    });
    const res = await jsonOf(await post(`/api/market-overview/analyses/${analysisId}/rerun`, {}));
    expect(res.data.reused).toBe(true);
    expect(res.data.awaiting_evidence_review).toBe(true);
    expect(res.meta.alreadyAwaitingEvidenceReview).toBe(true);
    const row = db
      .query("SELECT status, evidence_review_state FROM market_sizing_analysis WHERE id = ?")
      .get(analysisId) as { status: string; evidence_review_state: string };
    expect(row).toEqual({ status: "evidence_review_required", evidence_review_state: "pending" });
    expect(
      (
        db.query("SELECT COUNT(*) AS n FROM market_sizing_version WHERE analysis_id = ?").get(analysisId) as {
          n: number;
        }
      ).n,
    ).toBe(0);
    expect(getEvidenceReview(db, analysisId)?.state).toBe("pending");
  });

  test("rerun evidence_mode rejects invalid values and un-reasoned lightweight requests", async () => {
    const analysisId = newAnalysis("failed");
    const invalid = await post(`/api/market-overview/analyses/${analysisId}/rerun`, { evidence_mode: "turbo" });
    expect(invalid.status).toBe(400);
    expect((await jsonOf(invalid)).error?.code).toBe("invalid_evidence_mode");
    const missingReason = await post(`/api/market-overview/analyses/${analysisId}/rerun`, {
      evidence_mode: "lightweight",
    });
    expect(missingReason.status).toBe(400);
    expect((await jsonOf(missingReason)).error?.code).toBe("lightweight_reason_required");
    expect(getPublisherEvidenceRun(db, analysisId, "missing")).toBeNull();
  });
});
