// @version 1.0.0
/**
 * S1 data_source_required gate (design 2026-12-15-s1-data-source-required-gate-design
 * D-1..D-13, DEC-20261215-06): pure H-P0 grounding, stored-version predicate,
 * failure-code distinction, no version bump, reset/quarantine branches, rerun
 * continuity and D-13 region-prior / uniform equal-share defense.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-s1-data-source-required.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
process.env.CO_NEWBIZ_QUEUE_NO_SPAWN = "1";
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

import {
  buildAnalysisDataState,
  classifyStoredVersionGrounding,
  DATA_SOURCE_REQUIRED_CODE,
  dataSourceRequiredErrorMessage,
  externalGroundingOfCandidate,
  isDataSourceRequiredMessage,
  REQUIRED_MATERIAL_FIELDS,
  SOURCE_ELIGIBILITY_BLOCKING_CODES,
  sourceEligibilityBlockingCode,
} from "../../app/web-next/lib/s1-grounding.ts";
import { selectPrimarySource, type PrimarySourceCandidate } from "../../app/web-next/lib/market-pinning.ts";
import {
  hasGroundedEqualShare,
  selectRegionPrior,
  type RegionPriorCandidate,
  type RegionPrior,
} from "../../app/web-next/lib/region-prior.ts";
import { detectUniformFallback } from "../../app/web-next/lib/market-sizing.ts";

const realLlm = await import("../../app/web-next/lib/llm.ts");
const realLlmSnapshot = { ...realLlm };
// Snapshot originals by value before mock.module — the stub is ARMED only
// while this file's tests run (beforeEach arms, afterAll disarms): bun test
// runs sibling files in one process, so an always-on patch would leak the
// stub into offline suites (e.g. wave-c3/sizing-propagation expecting no LLM).
const realIsLlmConfigured = realLlmSnapshot.isLlmConfigured;
const realCompleteOrFallback = realLlmSnapshot.completeOrFallback;
const llmStub = { armed: false };
const EXTRACTION_MARKER = "Web excerpt quantitative extraction";
const prompts: string[] = [];
let extractionItems: Array<Record<string, unknown>> = [];
const REGION_CODES = ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"];
const cleanRegions = REGION_CODES.map((code, i) => ({
  code,
  weight: [30, 20, 18, 14, 10, 8][i],
  mix: { seg_a: 60 - i * 4, seg_b: 40 + i * 4 },
  adjustment: "테스트 배분 근거 문장입니다",
}));
const cleanCagr = Object.fromEntries(
  REGION_CODES.map((r, i) => [r, { seg_a: 0.03 + i * 0.012, seg_b: 0.06 + i * 0.008 }]),
);
function healthyCompletion(): Record<string, unknown> {
  return {
    position: "midstream",
    note: "스텁 — 가치사슬 위치 고정",
    relatedIndustries: [],
    segments: [
      { code: "seg_a", label: "세그먼트A" },
      { code: "seg_b", label: "세그먼트B" },
    ],
    sources: [
      {
        label: "LLM 선험 소스",
        estimate: 12,
        year: 2026,
        status: "consensus",
        methodology: "테스트 고정 앵커",
        source_type: "llm_prior",
      },
    ],
    regions: cleanRegions,
    cagr: cleanCagr,
    overrides: [],
  };
}

mock.module("../../app/web-next/lib/llm.ts", () => ({
  ...realLlmSnapshot,
  isLlmConfigured: () => (llmStub.armed ? true : realIsLlmConfigured()),
  completeOrFallback: (messages: unknown, fallback: unknown, opts?: { maxTokens?: number }) => {
    if (!llmStub.armed) {
      return realCompleteOrFallback(
        messages as Parameters<typeof realCompleteOrFallback>[0],
        fallback as Parameters<typeof realCompleteOrFallback>[1],
        opts as Parameters<typeof realCompleteOrFallback>[2],
      );
    }
    const text = JSON.stringify(messages);
    prompts.push(text);
    if (opts?.maxTokens === 400) return Promise.resolve({ source: "llm" as const, text: "스텁 요약" });
    if (text.includes(EXTRACTION_MARKER)) {
      return Promise.resolve({ source: "llm" as const, text: JSON.stringify({ items: extractionItems }) });
    }
    return Promise.resolve({ source: "llm" as const, text: JSON.stringify(healthyCompletion()) });
  },
}));

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { ulid } = await import("../../db/lib/ulid.ts");
const { appendExternalReference } = await import("../../app/web-next/lib/market-calibration.ts");
const { runSizingPipeline } = await import("../../app/web-next/lib/market-sizing-pipeline.ts");
const { setWebResearchOverrideForTests } = await import("../../app/web-next/lib/web-research.ts");

let db: ReturnType<typeof getDb>;
const NOW = "2026-12-15T00:00:00.000Z";
const WEB_SOURCE = {
  title: "검증 웹 출처",
  url: "https://example.com/verified",
  snippet: "검증 발췌 — 2026년 100B",
};

beforeAll(() => {
  resetDb();
  runMigrations(TEST_DB_PATH);
  db = getDb(TEST_DB_PATH);
});

afterAll(() => {
  llmStub.armed = false;
  mock.restore();
  mock.module("../../app/web-next/lib/llm.ts", () => realLlmSnapshot);
  setWebResearchOverrideForTests(null);
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

beforeEach(() => {
  llmStub.armed = true;
  prompts.length = 0;
  extractionItems = [];
  setWebResearchOverrideForTests({ configured: false, sources: [] });
});

const GROUNDING_PRIMARY = {
  label: "Verified web source",
  url: "https://example.com/verified",
  origin: "pool",
  raw: { sizeB: 12, year: 2026, sourceType: "generic_web" },
  toAnchor2026: { anchorTotal: 12, method: "same_year", factor: 1 },
  rankKeys: {
    recordedReference: 1,
    consensusTier: 0,
    periodDistance: 0,
    definitionFit: "unassessable_small_pool",
    publicationTier: 4,
    identityOrder: 0,
  },
};

const groundedPayload = (total = 12): string =>
  JSON.stringify({ matrix: { anchor: { total, sources: [] }, primarySource: GROUNDING_PRIMARY } });
const legacyUngroundedPayload = (synthesized = false): string =>
  JSON.stringify({ matrix: { anchor: { total: 12, sources: [] }, synthesized } });

function newIndustry(name: string): string {
  const id = `ind-${ulid()}`;
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    id,
    `X${ulid().slice(-6)}`,
    name,
    name,
    NOW,
  ]);
  return id;
}

function newAnalysis(
  industryId: string,
  opts: { status?: string; geography?: "domestic" | "global"; completedAt?: string | null } = {},
): string {
  const id = `ana-${ulid()}`;
  db.run(
    `INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, market_geography)
     VALUES (?,?,?,0,'1.1.0','test',?,?,?)`,
    [id, industryId, opts.status ?? "in_progress", NOW, opts.completedAt ?? null, opts.geography ?? "global"],
  );
  return id;
}

function seedVersion(analysisId: string, versionNo: number, payload: string, createdAt = NOW): string {
  const id = `ver-${ulid()}`;
  db.run(
    `INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at, data_confidence_grade)
     VALUES (?,?,?,?, 'test', ?, 'B')`,
    [id, analysisId, versionNo, payload, createdAt],
  );
  return id;
}

function seedRecordedReference(industryId: string, sizeB = 12): string {
  return appendExternalReference(db, {
    industry_id: industryId,
    source_label: "사람 기록 외부 참조",
    source_url: "https://example.com/recorded",
    target_year: 2026,
    external_cagr_pct: 0,
    external_size_b: null,
    market_geography: "global",
    base_year: 2026,
    base_size_b: sizeB,
    captured_from: "user",
    created_by: "test",
  }).id;
}

const versionsOf = (aid: string) =>
  db
    .query(
      "SELECT id, version_no, invalidated_at, invalidated_reason, invalidated_by, payload FROM market_sizing_version WHERE analysis_id = ? ORDER BY version_no",
    )
    .all(aid) as Array<{
    id: string;
    version_no: number;
    invalidated_at: string | null;
    invalidated_reason: string | null;
    invalidated_by: string | null;
    payload: string;
  }>;
const analysisRow = (aid: string) =>
  db
    .query(
      "SELECT status, current_step, completed_at, error_message, rerun_in_progress FROM market_sizing_analysis WHERE id = ?",
    )
    .get(aid) as {
    status: string;
    current_step: number;
    completed_at: string | null;
    error_message: string | null;
    rerun_in_progress: number;
  };
const failuresOf = (aid: string) =>
  db
    .query(
      "SELECT code, route, version_attempt, detail_json FROM market_sizing_run_failure WHERE analysis_id = ? ORDER BY created_at",
    )
    .all(aid) as Array<{ code: string; route: string; version_attempt: number; detail_json: string }>;

// ── D-1 pure predicates ──────────────────────────────────────────────────────
describe("externalGroundingOfCandidate (H-P0)", () => {
  test("llm_prior / recollection / capturedFrom llm_prior are ineligible", () => {
    expect(externalGroundingOfCandidate({ sourceType: "LLM_PRIOR" })).toEqual({
      grounded: false,
      reason: "llm_prior_ineligible",
    });
    expect(externalGroundingOfCandidate({ evidenceClass: "recollection" })).toEqual({
      grounded: false,
      reason: "llm_prior_ineligible",
    });
    expect(externalGroundingOfCandidate({ capturedFrom: "llm_prior" })).toEqual({
      grounded: false,
      reason: "llm_prior_ineligible",
    });
  });

  test("verified web requires evidenceClass verified + web=true + non-empty URL", () => {
    expect(externalGroundingOfCandidate({ origin: "pool", web: true, evidenceClass: "verified", url: "" })).toEqual({
      grounded: false,
      reason: "ungrounded_source",
    });
    expect(
      externalGroundingOfCandidate({ origin: "pool", web: true, evidenceClass: "verified", url: "https://x.test" }),
    ).toEqual({ grounded: true });
    expect(externalGroundingOfCandidate({ origin: "pool", web: true, url: "https://x.test" })).toEqual({
      grounded: false,
      reason: "ungrounded_source",
    });
    expect(
      externalGroundingOfCandidate({ origin: "pool", web: false, evidenceClass: "verified", url: "https://x.test" }),
    ).toEqual({
      grounded: false,
      reason: "ungrounded_source",
    });
  });

  test("recorded_reference + capturedFrom user is grounded", () => {
    expect(externalGroundingOfCandidate({ origin: "recorded_reference", capturedFrom: "user" })).toEqual({
      grounded: true,
    });
  });
});

describe("selectPrimarySource — H-P0 and externalCandidateCount", () => {
  const cand = (over: Partial<PrimarySourceCandidate> = {}): PrimarySourceCandidate => ({
    label: "Source",
    url: "https://example.com/source",
    origin: "pool",
    capturedFrom: "web_research",
    evidenceClass: "verified",
    web: true,
    sizeB: 100,
    year: 2026,
    marketGeographyDeclared: "global",
    basis: "revenue",
    sizeMetric: "size",
    currency: "USD",
    nominal: true,
    poolIndex: 0,
    ...over,
  });

  test("LLM prior only (3 candidates) → selected null, externalCandidateCount 0, all llm_prior_ineligible", () => {
    const llm = (i: number) =>
      cand({
        label: `LLM ${i}`,
        origin: "pool",
        capturedFrom: "llm_prior",
        evidenceClass: "recollection",
        web: false,
        url: null,
        poolIndex: i,
      });
    const res = selectPrimarySource({ marketGeography: "global", candidates: [llm(0), llm(1), llm(2)] });
    expect(res.selected).toBeNull();
    expect(res.externalCandidateCount).toBe(0);
    expect(res.skipped.map((s) => s.reason)).toEqual([
      "llm_prior_ineligible",
      "llm_prior_ineligible",
      "llm_prior_ineligible",
    ]);
  });

  test("empty pool and non-llm ungrounded pool both have externalCandidateCount 0", () => {
    expect(selectPrimarySource({ marketGeography: "global", candidates: [] }).externalCandidateCount).toBe(0);
    const ungrounded = selectPrimarySource({
      marketGeography: "global",
      candidates: [cand({ evidenceClass: undefined, url: null })],
    });
    expect(ungrounded.externalCandidateCount).toBe(0);
    expect(ungrounded.skipped[0].reason).toBe("ungrounded_source");
  });

  test("one external candidate that fails eligibility keeps externalCandidateCount 1", () => {
    const res = selectPrimarySource({
      marketGeography: "global",
      candidates: [cand({ year: 2032, cagr: 0.05 })],
    });
    expect(res.selected).toBeNull();
    expect(res.externalCandidateCount).toBe(1);
    expect(res.skipped[0].reason).toBe("period_too_far");
  });

  test("domestic analysis with only a valid global web candidate → externalCandidateCount 1, scope_mismatch", () => {
    const res = selectPrimarySource({
      marketGeography: "domestic",
      candidates: [cand({ label: "Global report", marketGeographyDeclared: "global" })],
    });
    expect(res.selected).toBeNull();
    expect(res.externalCandidateCount).toBe(1);
    expect(res.skipped[0].reason).toBe("scope_mismatch");
  });

  test("peer-median pool excludes LLM prior/recollection/ungrounded candidates", () => {
    const res = selectPrimarySource({
      marketGeography: "global",
      candidates: [
        cand({ label: "A", sizeB: 100, poolIndex: 0 }),
        cand({ label: "B", sizeB: 101, poolIndex: 1 }),
        cand({ label: "C", sizeB: 102, poolIndex: 2 }),
        cand({
          label: "LLM huge",
          sizeB: 999,
          poolIndex: 3,
          capturedFrom: "llm_prior",
          evidenceClass: "recollection",
          web: false,
        }),
      ],
    });
    expect(res.definitionMedian).toBe(101);
    expect(res.peerPoolSize).toBe(3);
  });
});

// ── D-7 stored-version predicate ─────────────────────────────────────────────
describe("classifyStoredVersionGrounding (D-7)", () => {
  const v15Shape = JSON.stringify({
    matrix: {
      primarySource: {
        label: "LLM 선험 출처",
        url: null,
        origin: "pool",
        raw: { sizeB: 10, year: 2026, sourceType: "llm_prior" },
      },
      anchor: { sources: [{ label: "LLM 선험 출처", evidenceClass: "recollection", estimate: 10 }] },
    },
  });
  const v11Shape = JSON.stringify({
    matrix: {
      primarySource: {
        label: "추정 관점",
        url: null,
        origin: "pool",
        raw: { sizeB: 2.2, year: 2026, sourceType: "llm_prior" },
      },
      anchor: { sources: [{ label: "추정 관점", evidenceClass: "recollection" }] },
    },
  });

  test("LLM prior primary payloads (v11/v15 shapes) are ungrounded", () => {
    expect(classifyStoredVersionGrounding(v15Shape)).toEqual({ grounded: false, reason: "llm_prior_primary" });
    expect(classifyStoredVersionGrounding(v11Shape)).toEqual({ grounded: false, reason: "llm_prior_primary" });
    expect(
      classifyStoredVersionGrounding(
        JSON.stringify({
          matrix: {
            primarySource: { label: "x", origin: "pool", raw: { sourceType: "llm_prior" } },
            anchor: { sources: [] },
          },
        }),
      ),
    ).toEqual({ grounded: false, reason: "llm_prior_primary" });
  });

  test("recollection primary, pool without URL, recorded_reference and verified URL", () => {
    expect(
      classifyStoredVersionGrounding(
        JSON.stringify({
          matrix: {
            primarySource: { label: "Rec", origin: "pool", url: "https://x.test", raw: { sourceType: "generic_web" } },
            anchor: { sources: [{ label: "Rec", evidenceClass: "recollection" }] },
          },
        }),
      ),
    ).toEqual({ grounded: false, reason: "recollection_primary" });
    expect(
      classifyStoredVersionGrounding(
        JSON.stringify({
          matrix: { primarySource: { label: "Pool", origin: "pool", url: "", raw: {} }, anchor: { sources: [] } },
        }),
      ),
    ).toEqual({ grounded: false, reason: "pool_without_url" });
    expect(
      classifyStoredVersionGrounding(
        JSON.stringify({
          matrix: {
            primarySource: { label: "User ref", origin: "recorded_reference", raw: {} },
            anchor: { sources: [] },
          },
        }),
      ),
    ).toEqual({ grounded: true });
    expect(
      classifyStoredVersionGrounding(
        JSON.stringify({
          matrix: {
            primarySource: { label: "Web", origin: "pool", url: "https://example.com/a", raw: {} },
            anchor: { sources: [] },
          },
        }),
      ),
    ).toEqual({ grounded: true });
  });

  test("legacy predicate: synthesized / no URL / anchor URL / externalForecast URL alone", () => {
    expect(classifyStoredVersionGrounding(legacyUngroundedPayload(true))).toEqual({
      grounded: false,
      reason: "legacy_synthesized",
    });
    expect(classifyStoredVersionGrounding(legacyUngroundedPayload(false))).toEqual({
      grounded: false,
      reason: "legacy_no_external_source",
    });
    expect(
      classifyStoredVersionGrounding(
        JSON.stringify({
          matrix: {
            anchor: { sources: [{ label: "Legacy web", sourceUrl: "https://example.com/legacy" }] },
            externalForecast: { sourceUrl: "https://example.com/forecast" },
          },
        }),
      ),
    ).toEqual({ grounded: true });
    expect(
      classifyStoredVersionGrounding(
        JSON.stringify({
          matrix: {
            anchor: { sources: [] },
            externalForecast: { sourceUrl: "https://example.com/forecast" },
            provenance: "llm-estimate",
            stepSummaries: [{ source: "llm" }],
          },
        }),
      ),
    ).toEqual({ grounded: false, reason: "legacy_no_external_source" });
    expect(
      classifyStoredVersionGrounding(
        JSON.stringify({
          matrix: {
            anchor: { sources: [{ label: "rec", sourceUrl: "https://x.test", evidenceClass: "recollection" }] },
          },
        }),
      ),
    ).toEqual({ grounded: false, reason: "legacy_no_external_source" });
    expect(classifyStoredVersionGrounding("not json")).toEqual({ grounded: false, reason: "unparseable_payload" });
    expect(classifyStoredVersionGrounding(JSON.stringify({}))).toEqual({
      grounded: false,
      reason: "unparseable_payload",
    });
  });
});

// ── D-3 message / checklist / data_state helpers ─────────────────────────────
describe("data_source_required message, checklist and data_state", () => {
  test("fixed prefix tokens, required materials and isDataSourceRequiredMessage", () => {
    expect(DATA_SOURCE_REQUIRED_CODE).toBe("data_source_required");
    expect(REQUIRED_MATERIAL_FIELDS).toEqual([
      "market_scope",
      "base_year",
      "base_size_b",
      "cagr",
      "source_label",
      "source_url",
      "market_definition_evidence",
    ]);
    const domestic = dataSourceRequiredErrorMessage("domestic");
    expect(domestic.startsWith("시장 분석 자료 필요(data_source_required) — ")).toBe(true);
    expect(domestic).toContain("시장 범위: 국내");
    expect(dataSourceRequiredErrorMessage("global")).toContain("시장 범위: 국외");
    expect(isDataSourceRequiredMessage(domestic)).toBe(true);
    expect(isDataSourceRequiredMessage("other failure")).toBe(false);
  });

  test("data_state contract fields", () => {
    expect(
      buildAnalysisDataState({
        status: DATA_SOURCE_REQUIRED_CODE,
        errorMessage: "x",
        hasGroundedVersions: false,
        latestGroundedVersionNo: null,
      }),
    ).toEqual({
      required: true,
      code: "data_source_required",
      has_grounded_versions: false,
      latest_grounded_version_no: null,
      required_materials: [...REQUIRED_MATERIAL_FIELDS],
    });
    const retained = buildAnalysisDataState({
      status: "completed",
      errorMessage: dataSourceRequiredErrorMessage("global"),
      hasGroundedVersions: true,
      latestGroundedVersionNo: 3,
      invalidatedVersions: 2,
    });
    expect(retained.required).toBe(true);
    expect(retained.has_grounded_versions).toBe(true);
    expect(retained.latest_grounded_version_no).toBe(3);
    expect(retained.invalidated_versions).toBe(2);
  });

  test("sourceEligibilityBlockingCode detects the four no-eligible-source codes in status or error_message", () => {
    expect([...SOURCE_ELIGIBILITY_BLOCKING_CODES]).toEqual([
      "data_source_required",
      "primary_source_unavailable",
      "global_source_unavailable",
      "domestic_source_unavailable",
    ]);
    expect(sourceEligibilityBlockingCode("data_source_required", null)).toBe("data_source_required");
    expect(sourceEligibilityBlockingCode("primary_source_unavailable", null)).toBe("primary_source_unavailable");
    expect(
      sourceEligibilityBlockingCode("failed", "자격을 갖춘 primary 출처가 0건입니다(primary_source_unavailable) — …"),
    ).toBe("primary_source_unavailable");
    expect(sourceEligibilityBlockingCode("failed", "… (global_source_unavailable) — …")).toBe(
      "global_source_unavailable",
    );
    expect(sourceEligibilityBlockingCode("failed", "… (domestic_source_unavailable) — …")).toBe(
      "domestic_source_unavailable",
    );
    expect(sourceEligibilityBlockingCode("failed", "… (data_source_required) — …")).toBe("data_source_required");
    expect(sourceEligibilityBlockingCode("completed", dataSourceRequiredErrorMessage("global"))).toBe(
      "data_source_required",
    );
    expect(sourceEligibilityBlockingCode("failed", "LLM timeout")).toBeNull();
    expect(sourceEligibilityBlockingCode("completed", null)).toBeNull();
    expect(sourceEligibilityBlockingCode("in_progress", undefined)).toBeNull();
  });

  test("buildAnalysisDataState marks failed rows with a blocking code as required with that code", () => {
    for (const code of [
      "primary_source_unavailable",
      "global_source_unavailable",
      "domestic_source_unavailable",
    ] as const) {
      const state = buildAnalysisDataState({
        status: "failed",
        errorMessage: `bootstrap failed (${code}) — no eligible source`,
        hasGroundedVersions: false,
        latestGroundedVersionNo: null,
        invalidatedVersions: 0,
      });
      expect(state.required).toBe(true);
      expect(state.code).toBe(code);
      expect(state.has_grounded_versions).toBe(false);
      expect(state.latest_grounded_version_no).toBeNull();
      expect(state.invalidated_versions).toBeUndefined();
    }
    const unrelated = buildAnalysisDataState({
      status: "failed",
      errorMessage: "LLM timeout",
      hasGroundedVersions: false,
      latestGroundedVersionNo: null,
    });
    expect(unrelated.required).toBe(false);
    expect(unrelated.code).toBeNull();
  });
});

// ── D-13 region prior / equal-share grounding ────────────────────────────────
describe("D-13 region prior and uniform equal-share external grounding", () => {
  const EQUAL = {
    china: 16.67,
    apac_ex_china: 16.67,
    north_america: 16.67,
    europe: 16.67,
    mea: 16.66,
    latam_row: 16.66,
  };
  const MAP = "원문 라벨 해석";
  const candidate = (over: Partial<RegionPriorCandidate> = {}): RegionPriorCandidate => ({
    label: "SIA 2026",
    url: "https://example.com/sia",
    estimate: 100,
    regionSplitBasis: "revenue",
    sourceType: "trade_association",
    origin: "pool",
    capturedFrom: "web_research",
    evidenceClass: "verified",
    year: 2026,
    regionSplit: { ...EQUAL },
    regionSplitMap: MAP,
    web: true,
    poolIndex: 0,
    ...over,
  });

  test("LLM prior / recollection / ungrounded candidates are excluded even with equal six-region split", () => {
    const prior = selectRegionPrior({
      pool: [
        candidate({
          label: "LLM prior",
          sourceType: "llm_prior",
          web: false,
          evidenceClass: "recollection",
          origin: "pool",
        }),
        candidate({ label: "llm captured", capturedFrom: "llm_prior" }),
        candidate({ label: "Recollection", evidenceClass: "recollection" }),
        candidate({ label: "No URL", url: null }),
      ],
      anchorTotal: 100,
      anchorYear: 2026,
      asOf: "2026-12-15",
    });
    expect(prior.state).toBe("none");
    expect(prior.pool.admissible).toBe(0);
    expect(prior.selected).toBeUndefined();
    expect(prior.conflictWith).toBeUndefined();
    expect(prior.skipped.map((s) => s.reason)).toEqual([
      "h_excluded:llm_prior_ineligible",
      "h_excluded:llm_prior_ineligible",
      "h_excluded:llm_prior_ineligible",
      "h_excluded:ungrounded_source",
    ]);
  });

  test("valid recorded_reference user candidate is admissible", () => {
    const prior = selectRegionPrior({
      pool: [
        candidate({
          label: "User ref",
          origin: "recorded_reference",
          capturedFrom: "user",
          evidenceClass: undefined,
          web: undefined,
        }),
      ],
      anchorTotal: 100,
      anchorYear: 2026,
      asOf: "2026-12-15",
    });
    expect(prior.state).toBe("selected");
    expect(prior.selected?.label).toBe("User ref");
    expect(prior.selected?.sourceGrounding).toMatchObject({ origin: "recorded_reference", capturedFrom: "user" });
    expect(hasGroundedEqualShare(prior)).toBe(true);
  });

  test("hasGroundedEqualShare is false when sourceGrounding is missing (v15 shape) → uniform fallback fires", () => {
    const v15Prior = {
      state: "selected",
      selected: {
        label: "LLM prior",
        estimate: 100,
        year: 2026,
        share: { ...EQUAL },
        rankKeys: {
          recordedReference: 1,
          consensusTier: 0,
          periodDistance: 0,
          definitionGapPct: 0,
          publicationTier: 5,
          identityOrder: 0,
        },
        checks: { sumOk: true, ownTotalOk: null, ownTotalGapPct: null, coverage: "global", splitCheck: "sum_only" },
      },
      skipped: [],
      pool: { evidenceSources: 1, withSplit: 1, admissible: 1 },
      thresholds: { perRegionPp: 10, totalVariationPp: 15, conflictPp: 15, periodYears: 2, definitionGapPct: 0.5 },
      asOf: "2026-12-15",
    } as RegionPrior;
    expect(hasGroundedEqualShare(v15Prior)).toBe(false);
    const regions = REGION_CODES.map((code) => ({
      code,
      label: code,
      weight: code === "mea" || code === "latam_row" ? 16.66 : 16.67,
      mix: { seg_a: 21, seg_b: 79 },
      adjustment: "x",
      weightBasis: "prior" as const,
      priorWeight: code === "mea" || code === "latam_row" ? 16.66 : 16.67,
    }));
    expect(
      detectUniformFallback({
        segments: [
          { code: "seg_a", label: "A" },
          { code: "seg_b", label: "B" },
        ],
        regions,
        anchor: { regionPrior: v15Prior },
      }),
    ).not.toBeNull();
  });

  test("grounded equal share is accepted only when every region quotes the named prior", () => {
    const prior = selectRegionPrior({ pool: [candidate()], anchorTotal: 100, anchorYear: 2026, asOf: "2026-12-15" });
    expect(hasGroundedEqualShare(prior)).toBe(true);
    const equalMix = { seg_a: 21, seg_b: 79 };
    const quotedRegions = REGION_CODES.map((code) => ({
      code,
      label: code,
      weight: code === "mea" || code === "latam_row" ? 16.66 : 16.67,
      mix: equalMix,
      adjustment: "quoted",
      weightBasis: "prior" as const,
      priorWeight: code === "mea" || code === "latam_row" ? 16.66 : 16.67,
    }));
    const segments = [
      { code: "seg_a", label: "A" },
      { code: "seg_b", label: "B" },
    ];
    expect(detectUniformFallback({ segments, regions: quotedRegions, anchor: { regionPrior: prior } })).toBeNull();
    const partial = quotedRegions.map((r, i) => (i === 0 ? { ...r, weightBasis: "ungrounded" as const } : r));
    expect(detectUniformFallback({ segments, regions: partial, anchor: { regionPrior: prior } })).not.toBeNull();
    // LLM prior with a URL-less sourceGrounding metadata is still false.
    const selected = prior.selected;
    if (!selected) throw new Error("fixture: expected a selected prior");
    const fakeProof = {
      ...prior,
      selected: { ...selected, sourceGrounding: { origin: "pool" as const, web: true, url: "" } },
    };
    expect(hasGroundedEqualShare(fakeProof)).toBe(false);
  });
});

// ── Pipeline tests: gate, no version bump, reset/quarantine, rerun ───────────
describe("runSizingPipeline — data_source_required gate and D-5 reset", () => {
  test("LLM prior only → failure row, prefix error_message, no version bump, no side-effect writes, waiver cannot bypass", async () => {
    const industryId = newIndustry("LLM-only 게이트 산업");
    const aid = newAnalysis(industryId, { status: "in_progress", geography: "global" });
    await expect(runSizingPipeline(db, aid)).rejects.toThrow(/시장 분석 자료 필요\(data_source_required\)/);
    expect(versionsOf(aid)).toHaveLength(0);
    const rows = failuresOf(aid);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ code: "data_source_required", route: "pipeline", version_attempt: 1 });
    const detail = JSON.parse(rows[0].detail_json);
    expect(detail.geography).toBe("global");
    expect(detail.industryId).toBe(industryId);
    expect(detail.industryName).toBe("LLM-only 게이트 산업");
    expect(detail.externalCandidateCount).toBe(0);
    expect(detail.reason).toBe("no_external_source");
    expect(detail.requiredMaterials).toEqual([...REQUIRED_MATERIAL_FIELDS]);
    expect(detail.candidates[0].reason).toBe("llm_prior_ineligible");
    // D-10/D-17 additive search diagnostics on data_source_required failure.
    expect(detail.search).toBeDefined();
    expect(detail.search.analysis_id).toBe(aid);
    expect(typeof detail.search.search_run_id).toBe("string");
    expect(detail.search.stage).toBe("anchor");
    expect(detail.search.geography).toBe("global");
    expect(detail.search.locale).toEqual({ gl: "us", hl: "en", locale_fallback: false });
    expect(typeof detail.search.started_at).toBe("string");
    expect(typeof detail.search.finished_at).toBe("string");
    expect(Array.isArray(detail.search.rounds)).toBe(true);
    expect(detail.search.rounds[0].queries.length).toBe(3);
    expect(Array.isArray(detail.search.candidates)).toBe(true);
    expect(typeof detail.search.totals.queries).toBe("number");
    expect(Array.isArray(detail.search.failure_causes)).toBe(true);
    const row = analysisRow(aid);
    expect(row.status).toBe("data_source_required");
    expect(row.current_step).toBe(0);
    expect(row.completed_at).toBeNull();
    expect(row.rerun_in_progress).toBe(0);
    expect(row.error_message?.startsWith("시장 분석 자료 필요(data_source_required) — ")).toBe(true);
    expect(
      (
        db.query("SELECT COUNT(*) AS n FROM fact_market_country_observation WHERE analysis_id = ?").get(aid) as {
          n: number;
        }
      ).n,
    ).toBe(0);
    expect(
      (
        db.query("SELECT COUNT(*) AS n FROM industry_driver_calibration WHERE industry_id = ?").get(industryId) as {
          n: number;
        }
      ).n,
    ).toBe(0);
    expect(
      (
        db.query("SELECT COUNT(*) AS n FROM market_sizing_propagation WHERE analysis_id = ?").get(aid) as {
          n: number;
        }
      ).n,
    ).toBe(0);
    const gates = db
      .query("SELECT target FROM audit_log WHERE action = 'market_sizing_analysis.gate_blocked' AND target = ?")
      .all(`${aid}#data_source_required`) as Array<{ target: string }>;
    expect(gates).toHaveLength(1);

    // A waiver does not bypass the gate (v1 has no waiver path).
    const { createWaiver } = await import("../../app/web-next/lib/market-waiver.ts");
    const industry2 = newIndustry("waiver 게이트 산업");
    const aid2 = newAnalysis(industry2, { status: "in_progress", geography: "global" });
    createWaiver(db, {
      industryId: industry2,
      analysisId: aid2,
      scope: "source_coherence",
      subjectKey: "LLM 선험 소스",
      actor: "analyst",
      reason: "예외 시도",
      decId: "DEC-20261215-06",
      at: NOW,
    });
    await expect(runSizingPipeline(db, aid2)).rejects.toThrow(/data_source_required/);
    expect(versionsOf(aid2)).toHaveLength(0);
    expect(analysisRow(aid2).status).toBe("data_source_required");
  });

  test("quarantines ungrounded versions, keeps latest grounded with notice, then save MAX(version_no)+1 after a valid reference", async () => {
    const industryId = newIndustry("격리 유지 산업");
    const aid = newAnalysis(industryId, { status: "completed", geography: "global", completedAt: NOW });
    const v1 = seedVersion(aid, 1, groundedPayload(12));
    const v2 = seedVersion(aid, 2, legacyUngroundedPayload(false), "2026-12-14T00:00:00.000Z");

    await expect(runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    const afterFail = versionsOf(aid);
    expect(afterFail).toHaveLength(2);
    expect(afterFail.find((v) => v.id === v2)?.invalidated_at).not.toBeNull();
    expect(afterFail.find((v) => v.id === v2)?.invalidated_reason).toBe("legacy_no_external_source");
    expect(afterFail.find((v) => v.id === v2)?.invalidated_by).toBe("market-sizing-pipeline");
    expect(afterFail.find((v) => v.id === v1)?.invalidated_at).toBeNull();
    const failedRow = analysisRow(aid);
    expect(failedRow.status).toBe("completed");
    expect(failedRow.completed_at).toBe(NOW);
    expect(failedRow.current_step).toBe(0);
    expect(failedRow.rerun_in_progress).toBe(0);
    expect(failedRow.error_message?.startsWith("시장 분석 자료 필요(data_source_required)")).toBe(true);
    expect(failuresOf(aid)[0]).toMatchObject({ code: "data_source_required", version_attempt: 3 });

    // Valid recorded reference → next run saves MAX(all rows incl. quarantined)+1 = 3.
    seedRecordedReference(industryId, 12);
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const afterSuccess = versionsOf(aid);
    expect(afterSuccess.map((v) => v.version_no)).toEqual([1, 2, 3]);
    expect(classifyStoredVersionGrounding(afterSuccess.find((v) => v.version_no === 3)?.payload).grounded).toBe(true);
    expect(afterSuccess.find((v) => v.id === v2)?.invalidated_at).not.toBeNull();
    const okRow = analysisRow(aid);
    expect(okRow.status).toBe("completed");
    expect(okRow.error_message).toBeNull();
  });

  test("zero grounded versions reset to data_source_required; next successful rerun saves MAX+1", async () => {
    const industryId = newIndustry("전체 격리 산업");
    // Non-protected state (in_progress) → zero grounded versions reset to data_source_required.
    const aid = newAnalysis(industryId, { status: "in_progress", geography: "global" });
    seedVersion(aid, 1, legacyUngroundedPayload(true));
    await expect(runSizingPipeline(db, aid)).rejects.toThrow(/data_source_required/);
    const failVersions = versionsOf(aid);
    expect(failVersions).toHaveLength(1);
    expect(failVersions[0].invalidated_at).not.toBeNull();
    expect(failVersions[0].invalidated_reason).toBe("legacy_synthesized");
    const row = analysisRow(aid);
    expect(row.status).toBe("data_source_required");
    expect(row.current_step).toBe(0);
    expect(row.completed_at).toBeNull();
    expect(row.rerun_in_progress).toBe(0);
    expect(row.error_message?.startsWith("시장 분석 자료 필요(data_source_required)")).toBe(true);
    expect(failuresOf(aid)[0].version_attempt).toBe(2);

    seedRecordedReference(industryId, 12);
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const versions = versionsOf(aid);
    expect(versions.map((v) => v.version_no)).toEqual([1, 2]);
    expect(versions.find((v) => v.version_no === 1)?.invalidated_at).not.toBeNull();
    expect(analysisRow(aid).status).toBe("completed");
    expect(analysisRow(aid).error_message).toBeNull();
  });

  test("step 5-B LLM-prior forecast fallback and llm_prior reference auto-save are removed", async () => {
    const industryId = newIndustry("전망 폴백 제거 산업");
    const aid = newAnalysis(industryId, { status: "in_progress", geography: "global" });
    seedRecordedReference(industryId, 12);
    await expect(runSizingPipeline(db, aid)).resolves.toBeUndefined();
    const allPrompts = prompts.join("\n");
    expect(allPrompts).not.toContain("publicly reported future market forecast");
    const matrix = JSON.parse(versionsOf(aid)[0].payload).matrix;
    expect(matrix.externalForecast).toBeUndefined();
    const llmRefs = db
      .query(
        "SELECT COUNT(*) AS n FROM market_external_reference WHERE industry_id = ? AND captured_from = 'llm_prior'",
      )
      .get(industryId) as { n: number };
    expect(llmRefs.n).toBe(0);
  });

  test("external grounded candidate exists but is scope-ineligible → domestic_source_unavailable (not data_source_required)", async () => {
    const industryId = newIndustry("국내 범위 불일치 산업");
    const aid = newAnalysis(industryId, { status: "in_progress", geography: "domestic" });
    setWebResearchOverrideForTests({ configured: true, sources: [WEB_SOURCE] });
    extractionItems = [
      {
        excerpt_index: 0,
        url: WEB_SOURCE.url,
        source_label: "Global only report",
        size_b: 100,
        year: 2026,
        source_type: "trade_association",
        market_geography_evidence: "global market size",
      },
    ];
    await expect(runSizingPipeline(db, aid)).rejects.toThrow(/domestic_source_unavailable/);
    expect(versionsOf(aid)).toHaveLength(0);
    const fail = failuresOf(aid)[0];
    expect(fail.code).toBe("domestic_source_unavailable");
    expect(JSON.parse(fail.detail_json).externalCandidateCount).toBe(1);
    expect(JSON.parse(fail.detail_json).candidates.some((c: { reason: string }) => c.reason === "scope_mismatch")).toBe(
      true,
    );
  });

  test("D-13 uniform equal weights + identical mix are rejected without an externally grounded equal-split proof", () => {
    const equalRegions = REGION_CODES.map((code) => ({
      code,
      weight: 100 / REGION_CODES.length,
      mix: { seg_a: 50, seg_b: 50 },
      adjustment: "스텁 배분 근거 문장입니다",
    }));
    // Build the pipeline-shaped matrix and check the save guard directly.
    const prior: RegionPrior = {
      state: "none",
      reason: "no_qualifying_source",
      skipped: [{ label: "LLM 균등 출처", reason: "h_excluded:llm_prior_ineligible" }],
      pool: { evidenceSources: 2, withSplit: 1, admissible: 0 },
      thresholds: { perRegionPp: 10, totalVariationPp: 15, conflictPp: 15, periodYears: 2, definitionGapPct: 0.5 },
      asOf: "2026-12-15",
    };
    const finding = detectUniformFallback({
      regions: equalRegions.map((r) => ({ ...r, weightBasis: "ungrounded" as const })) as unknown as NonNullable<
        Parameters<typeof detectUniformFallback>[0]
      >["regions"],
      segments: [
        { code: "seg_a", label: "A" },
        { code: "seg_b", label: "B" },
      ],
      anchor: { regionPrior: prior },
    });
    expect(finding?.code).toBe("UNIFORM_FALLBACK_STRUCTURE");
  });
});
