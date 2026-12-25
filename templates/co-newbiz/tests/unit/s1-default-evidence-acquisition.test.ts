// @version 1.0.0
/**
 * S1 default evidence acquisition (design 2026-12-17, ADR-0235) — pure
 * contract tests, offline publisher-adapter fixtures (second global publisher
 * and domestic Korean source), evidence-review persistence and its additive
 * migration. No live network.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

import {
  buildEvidenceAcquisitionMetadata,
  buildForecastComparability,
  classifyEvidenceFailure,
  coverageSummaryFromEvidence,
  deriveEvidenceTier,
  deriveSourcedModelFromEvidence,
  deriveSupportingSourceCandidates,
  isDefaultEvidenceAcquisitionEnabled,
  readEvidenceAcquisitionFromPayload,
  reasonsFromCoverage,
  S1_DEFAULT_EVIDENCE_FLAG,
} from "../../app/web-next/lib/s1-evidence-acquisition.ts";
import {
  inspectPublisherSeries,
  resolvePublisherSeriesAdapter,
  supportsPublisherSeriesUrl,
  supportsPublisherSeriesUrlForGeography,
} from "../../app/web-next/lib/s1-publisher-series.ts";
import type { SourceFetchResult } from "../../app/web-next/lib/source-fetch.ts";
import { resolveRerunEvidenceModeRequest } from "../../app/web-next/lib/link-analysis-queue.ts";
import { runMigrations } from "../../db/migrate.ts";
import { resetDb, getDb } from "../../db/client.ts";
import {
  getEvidenceReview,
  getEvidenceReviewBaseMatrix,
  markEvidenceReviewPublished,
  setEvidenceReviewState,
  upsertEvidenceReview,
} from "../../app/web-next/lib/s1-evidence-review-store.ts";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-default-evidence.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const NOW = "2026-12-17T00:00:00.000Z";

function okFetch(
  url: string,
  text: string,
  opts: { title?: string; tablesText?: string; links?: Array<{ href: string; text: string }> } = {},
): SourceFetchResult {
  return {
    url,
    finalUrl: url,
    status: "ok",
    kind: "html",
    title: opts.title ?? "Market report",
    text,
    tablesText: opts.tablesText ?? "",
    links: opts.links ?? [],
    fetchedAt: NOW,
    charCount: text.length,
    untrusted: true,
  };
}

describe("evidence tier, metadata and legacy compatibility", () => {
  test("server-derived tier rules distinguish standard, limited, manual_curated and legacy_unknown", () => {
    expect(
      deriveEvidenceTier({
        mode: "standard",
        hasPrimary: true,
        hasPublisherRun: true,
        publisherEvidenceFound: true,
        hasSourcedModel: true,
        supportingSourceCount: 1,
        comparabilityRecorded: true,
      }),
    ).toEqual({ tier: "standard", reasons: [] });
    const noRun = deriveEvidenceTier({ mode: "standard", hasPrimary: true, hasPublisherRun: false });
    expect(noRun.tier).toBe("limited");
    expect(noRun.reasons).toContain("no_publisher_series");
    expect(noRun.reasons).toContain("supporting_sources_none");
    const lightweight = deriveEvidenceTier({ mode: "lightweight", hasPrimary: true });
    expect(lightweight.tier).toBe("limited");
    expect(lightweight.reasons).toContain("lightweight_requested");
    expect(deriveEvidenceTier({ mode: "manual_seed" })).toEqual({ tier: "manual_curated", reasons: [] });
    expect(deriveEvidenceTier({ mode: "legacy" }).tier).toBe("legacy_unknown");
  });

  test("stored versions without metadata read as legacy_unknown without rewriting", () => {
    const legacy = readEvidenceAcquisitionFromPayload({
      matrix: { industryLabel: "Legacy matrix", anchor: { total: 70.96 } },
    });
    expect(legacy.tier).toBe("legacy_unknown");
    expect(legacy.mode).toBe("legacy");
    expect(legacy.reasons).toContain("legacy_version_without_evidence_metadata");

    const metadata = buildEvidenceAcquisitionMetadata({
      mode: "standard",
      tier: "limited",
      status: "limited",
      reasons: ["lightweight_requested"],
      coverageSummary: null,
    });
    const read = readEvidenceAcquisitionFromPayload({ matrix: { evidenceAcquisition: metadata } });
    expect(read.tier).toBe("limited");
    expect(read.reasons).toEqual(["lightweight_requested"]);
  });

  test("rollout flag defaults on and supports an explicit disable override", () => {
    expect(isDefaultEvidenceAcquisitionEnabled({})).toBe(true);
    expect(isDefaultEvidenceAcquisitionEnabled({ [S1_DEFAULT_EVIDENCE_FLAG]: "false" })).toBe(false);
    expect(isDefaultEvidenceAcquisitionEnabled({ [S1_DEFAULT_EVIDENCE_FLAG]: "off" })).toBe(false);
    expect(isDefaultEvidenceAcquisitionEnabled({ [S1_DEFAULT_EVIDENCE_FLAG]: "true" })).toBe(true);
  });

  test("lightweight rerun mode requires a non-empty reason; standard is the default", () => {
    expect(resolveRerunEvidenceModeRequest({ mode: "standard", reason: "" })).toEqual({
      ok: true,
      mode: "standard",
      payload: {},
    });
    expect(resolveRerunEvidenceModeRequest({ mode: "lightweight", reason: "   " })).toEqual({
      ok: false,
      reason: "reason_required",
    });
    const lightweight = resolveRerunEvidenceModeRequest({
      mode: "lightweight",
      reason: "  quick refresh  ",
    });
    expect(lightweight.ok).toBe(true);
    if (lightweight.ok) {
      expect(lightweight.payload).toEqual({ evidence_mode: "lightweight", evidence_mode_reason: "quick refresh" });
    }
  });
});

describe("coverage, comparability, candidates and failure classification", () => {
  test("coverage summary records page states, conflicts, limits and exact missing actions", () => {
    const evidence = {
      publisher: "MarketsandMarkets",
      edition: "TC8139",
      status: "partial" as const,
      search_method: "pilot_scope_and_publisher_links" as const,
      page_budget: 24,
      limits_hit: ["time_budget" as const],
      adapter_id: "marketsandmarkets-tc8139",
      geography_scope: "global" as const,
      pages: [
        {
          geography: "World",
          level: "world" as const,
          url: "https://www.marketsandmarkets.com/Market-Reports/x.html",
          basis: "submitted" as const,
          status: "evidence_found" as const,
          overview_excerpts: ["USD 10 billion in 2026"],
          tables: [],
          listed_tables: [],
          possible_conflicts: [{ overview: "a", table: "b", basis: "same_unit" as const }],
        },
        {
          geography: "South Africa",
          level: "country" as const,
          url: "https://www.marketsandmarkets.com/Market-Reports/geography/x/south-africa",
          basis: "pilot" as const,
          status: "unavailable" as const,
          reason: "robots_disallowed",
          overview_excerpts: [],
          tables: [],
          listed_tables: [],
        },
      ],
    };
    const coverage = coverageSummaryFromEvidence(evidence);
    expect(coverage.page_count).toBe(2);
    expect(coverage.by_status).toEqual({ evidence_found: 1, unavailable: 1 });
    expect(coverage.conflict_count).toBe(1);
    expect(coverage.missing_actions).toContain("refresh_publisher_evidence");
    expect(coverage.missing_actions).toContain("resolve_evidence_conflicts");
    const reasons = reasonsFromCoverage(evidence);
    expect(reasons).toContain("budget_exhausted");
    expect(reasons).toContain("publisher_pages_restricted");
    expect(reasons).toContain("evidence_review_required");
  });

  test("external forecast comparability records drone-like numeric gap evidence and conflicts", () => {
    const record = buildForecastComparability({
      internalGeography: "global",
      internalSizeUsd: 70.96,
      internalCagrPct: 7.3,
      internalBaseYear: 2026,
      internalTargetYear: 2030,
      internalUnit: "usd_b",
      internalMarketScope: null,
      external: {
        sourceLabel: "Research and Markets",
        sourceUrl: "https://example.com/ref",
        sizeUsd: 111.88,
        cagrPct: 20.3,
        baseYear: 2026,
        targetYear: 2030,
        geography: "global",
        unit: "usd_b",
        marketScope: null,
      },
    });
    expect(record.status).toBe("partially_comparable");
    expect(record.numeric_comparison_allowed).toBe(true);
    expect(record.gaps.size_gap_pct).toBeCloseTo(57.7, 1);
    expect(record.gaps.cagr_gap_pct_points).toBeCloseTo(13, 1);
    expect(record.conflicts.map((c) => c.kind).sort()).toEqual(["cagr", "size"]);
    expect(record.checks.find((c) => c.key === "geography")?.comparable).toBe(true);
    expect(record.checks.find((c) => c.key === "period")?.comparable).toBe(true);
    expect(record.checks.find((c) => c.key === "scope")?.comparable).toBeNull();

    const notComparable = buildForecastComparability({
      internalGeography: "domestic",
      internalSizeUsd: 10,
      internalCagrPct: 7,
      internalTargetYear: 2030,
      external: {
        sourceLabel: "Global ref",
        sizeUsd: 100,
        cagrPct: 10,
        targetYear: 2031,
        geography: "global",
      },
    });
    expect(notComparable.status).toBe("not_comparable");
    expect(notComparable.numeric_comparison_allowed).toBe(false);
    expect(notComparable.gaps).toEqual({});
  });

  test("supporting-source candidates are staged only and dedupe against existing sources", () => {
    const evidence = {
      publisher: "MarketsandMarkets",
      edition: "TC8139",
      status: "review_required" as const,
      search_method: "pilot_scope_and_publisher_links" as const,
      page_budget: 24,
      limits_hit: [],
      pages: [
        {
          geography: "North America",
          level: "region" as const,
          url: "https://www.marketsandmarkets.com/Market-Reports/geography/x/north-america",
          basis: "pilot" as const,
          status: "evidence_found" as const,
          overview_excerpts: ["North America OT security market was USD 5.2 billion in 2026 at a CAGR of 9.5%."],
          tables: [],
          listed_tables: [],
        },
      ],
    };
    const candidates = deriveSupportingSourceCandidates({
      evidence,
      externalReference: {
        source_label: "External ref",
        source_url: "https://example.com/ref",
        target_year: 2030,
        external_size_b: 100,
        external_cagr_pct: 12,
        market_geography: "global",
      },
      existingSources: [],
      primaryUrl: "https://example.com/primary",
    });
    expect(candidates).toHaveLength(2);
    expect(candidates[0].origin).toBe("publisher_evidence");
    expect(candidates[0].candidate.metrics.some((m) => m.label === "Market size (2026)")).toBe(true);
    expect(candidates[1].origin).toBe("external_reference");
    const deduped = deriveSupportingSourceCandidates({
      evidence,
      existingSources: [
        {
          source_url: candidates[0].candidate.source_url,
          geography: candidates[0].candidate.geography,
          reference_year: candidates[0].candidate.reference_year,
        },
      ],
      primaryUrl: "https://example.com/primary",
    });
    expect(deduped).toHaveLength(0);
  });

  test("provider quota/config failures are distinct from rate limits and publisher restrictions", () => {
    expect(
      classifyEvidenceFailure(new Error("LLM HTTP 429: rate limited ... You have no credits remaining")).category,
    ).toBe("provider_quota_exhausted");
    expect(classifyEvidenceFailure(new Error("LLM HTTP 429: rate limited by the provider retry")).category).toBe(
      "provider_rate_limited",
    );
    expect(classifyEvidenceFailure(new Error("LLM provider is not configured.")).category).toBe(
      "provider_config_error",
    );
    expect(classifyEvidenceFailure(new Error("robots_disallowed")).category).toBe("publisher_restricted");
    expect(classifyEvidenceFailure(new Error("page_budget exhausted")).category).toBe("budget_exhausted");
    expect(classifyEvidenceFailure(new Error("unsupported_geography_scope")).category).toBe(
      "unsupported_geography_scope",
    );
  });
});

describe("publisher-series adapters (offline fixtures)", () => {
  test("a second global publisher adapter discovers same-report geography pages only", async () => {
    const root = "https://www.grandviewresearch.com/industry-analysis/uav-market";
    const north = `${root}/north-america`;
    const urls: string[] = [];
    const result = await inspectPublisherSeries(root, {
      fetch: async (url) => {
        urls.push(url);
        if (url === root) {
          return okFetch(
            url,
            "The global UAV market was valued at USD 12.0 billion in 2026 and is expected to reach USD 20.0 billion by 2031, at a CAGR of 10.8%.",
            {
              title: "UAV Market Size Report, 2026-2031",
              links: [
                { href: "/industry-analysis/uav-market/north-america", text: "North America" },
                { href: "https://other.example/industry-analysis/uav-market/europe", text: "External" },
                { href: "/industry-analysis/other-market", text: "Other report" },
              ],
            },
          );
        }
        if (url === north) {
          return okFetch(
            url,
            "North America UAV market was valued at USD 4.0 billion in 2026 and is expected to reach USD 6.5 billion by 2031.",
            { title: "North America UAV Market Report, 2026-2031" },
          );
        }
        return { ...okFetch(url, "unavailable"), status: "failed", reason: "inaccessible" };
      },
    });
    expect(result.adapter_id).toBe("grandviewresearch");
    expect(result.geography_scope).toBe("global");
    expect(result.pages.find((page) => page.url === root)?.status).toBe("evidence_found");
    expect(result.pages.find((page) => page.url === north)?.status).toBe("evidence_found");
    expect(urls.some((u) => u.includes("other.example"))).toBe(false);
    expect(urls.some((u) => u.includes("other-market"))).toBe(false);
    expect(resolvePublisherSeriesAdapter(root)?.id).toBe("grandviewresearch");
  });

  test("domestic Korean adapter stays on its host/path and is rejected for a global analysis", async () => {
    const root = "https://www.kosis.kr/public/uav-market";
    const regional = `${root}/regional`;
    const urls: string[] = [];
    const result = await inspectPublisherSeries(root, {
      fetch: async (url) => {
        urls.push(url);
        if (url === root) {
          return okFetch(url, "국내 UAV 시장 규모는 2026년 5,000억 원으로 전망되며 연평균 8.2% 성장합니다.", {
            title: "국내 UAV 시장 보고서",
            links: [
              { href: "/public/uav-market/regional", text: "지역별" },
              { href: "/public/other-report", text: "다른 보고서" },
            ],
          });
        }
        if (url === regional) {
          return okFetch(url, "지역별 UAV 시장은 2026년 1,200억 원 규모입니다.", {
            title: "지역별 UAV 시장",
          });
        }
        return { ...okFetch(url, "unavailable"), status: "failed", reason: "inaccessible" };
      },
    });
    expect(result.adapter_id).toBe("korean-domestic");
    expect(result.geography_scope).toBe("domestic");
    expect(result.pages.every((page) => page.level === "domestic")).toBe(true);
    expect(result.pages.find((page) => page.url === root)?.status).toBe("evidence_found");
    expect(result.pages.find((page) => page.url === regional)?.status).toBe("evidence_found");
    expect(urls.some((u) => u.includes("other-report"))).toBe(false);
    expect(supportsPublisherSeriesUrl(root)).toBe(true);
    expect(supportsPublisherSeriesUrlForGeography(root, "global")).toEqual({ ok: false, reason: "geography_mismatch" });
    expect(supportsPublisherSeriesUrlForGeography(root, "domestic")).toEqual({
      ok: true,
      adapterId: "korean-domestic",
    });
  });

  test("derives a validated sourced regional model draft from comparable evidence observations", () => {
    const evidence = {
      publisher: "MarketsandMarkets",
      edition: "TC8139",
      status: "review_required" as const,
      search_method: "pilot_scope_and_publisher_links" as const,
      page_budget: 24,
      limits_hit: [],
      pages: [
        {
          geography: "World",
          level: "world" as const,
          url: "https://www.marketsandmarkets.com/Market-Reports/ot.html",
          basis: "submitted" as const,
          status: "evidence_found" as const,
          overview_excerpts: ["World market USD 10 billion in 2026"],
          tables: [],
          listed_tables: [],
        },
        {
          geography: "North America",
          level: "region" as const,
          url: "https://www.marketsandmarkets.com/Market-Reports/geography/ot/north-america",
          basis: "pilot" as const,
          status: "evidence_found" as const,
          overview_excerpts: ["North America market was USD 4.0 billion in 2026 and USD 6.0 billion in 2031."],
          tables: [],
          listed_tables: [],
        },
      ],
    };
    const baseMatrix = {
      regions: [
        { code: "north_america", label: "North America", weight: 40, mix: { gen: 60, other: 40 }, adjustment: "x" },
        { code: "rest", label: "Rest of world", weight: 60, mix: { gen: 60, other: 40 }, adjustment: "x" },
      ],
      segments: [
        { code: "gen", label: "Generation" },
        { code: "other", label: "Other" },
      ],
      baseline2026: {
        north_america: { gen: 2.4, other: 1.6 },
        rest: { gen: 3.6, other: 2.4 },
      },
      cagrBase: {
        north_america: { gen: 0.1, other: 0.1 },
        rest: { gen: 0.1, other: 0.1 },
      },
      anchor: { total: 10 },
    };
    const derived = deriveSourcedModelFromEvidence({
      baseVersionNo: 0,
      runId: "01JZZZZZZZZZZZZZZZZZZZZZZZ",
      evidence,
      baseMatrix: baseMatrix as never,
      primary: {
        label: "Publisher",
        url: "https://www.marketsandmarkets.com/Market-Reports/ot.html",
        cagr: 0.1,
        targetYear: 2031,
      },
    });
    expect(derived.ok).toBe(true);
    if (derived.ok && derived.model) {
      expect(derived.model.base_version_no).toBe(0);
      expect(derived.model.base_version_no).toBe(0);
      expect(derived.model.sources.find((s) => s.key === "world")?.disposition).toBe("adopted");
      expect(derived.model.regions.find((r) => r.code === "north_america")?.allocation).toBe("fixed");
      expect(derived.model.regions.some((r) => r.residual)).toBe(true);
      expect(derived.model.geographic_observations?.some((o) => o.model_region_code === "north_america")).toBe(true);
    }
  });

  test("no comparable regional observations yields a clean no_sourced_model_input reason", () => {
    const evidence = {
      publisher: "MarketsandMarkets",
      edition: "TC8139",
      status: "partial" as const,
      search_method: "adapter_link_discovery" as const,
      page_budget: 24,
      limits_hit: [],
      pages: [],
    };
    const derived = deriveSourcedModelFromEvidence({
      baseVersionNo: 0,
      runId: "01JZZZZZZZZZZZZZZZZZZZZZZZ",
      evidence,
      baseMatrix: {
        regions: [],
        segments: [],
        baseline2026: {},
        cagrBase: {},
        anchor: { total: 10 },
      } as never,
      primary: { label: "Publisher", url: "https://example.com/report", cagr: 0.1, targetYear: 2031 },
    });
    expect(derived.ok).toBe(false);
    expect(derived.reason).toBe("base_regions_unavailable");
  });
});

describe("migration 0229 and evidence review persistence", () => {
  let db: Database;

  beforeAll(() => {
    resetDb();
    runMigrations(TEST_DB_PATH);
    db = getDb(TEST_DB_PATH);
  });

  afterAll(() => {
    resetDb();
    for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
  });

  test("adds the review table, columns and evidence_review_required status", () => {
    const cols = (db.query("PRAGMA table_info(market_sizing_analysis)").all() as Array<{ name: string }>).map(
      (c) => c.name,
    );
    expect(cols).toContain("evidence_mode");
    expect(cols).toContain("evidence_mode_reason");
    expect(cols).toContain("evidence_review_state");
    const table = db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='s1_evidence_review'").get() as {
      name?: string;
    } | null;
    expect(table?.name).toBe("s1_evidence_review");

    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      "ind-ev",
      "99991",
      "근거 산업",
      "Evidence industry",
      NOW,
    ]);
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, evidence_mode) VALUES (?,?,?,?,?,?)",
      ["an-ev", "ind-ev", "evidence_review_required", "test", NOW, "standard"],
    );
    expect(
      (db.query("SELECT status FROM market_sizing_analysis WHERE id = ?").get("an-ev") as { status: string }).status,
    ).toBe("evidence_review_required");
  });

  test("persists pending review/base matrix, updates statuses and published pointer", () => {
    const baseMatrix = { industryLabel: "Evidence industry", anchor: { total: 10 } };
    upsertEvidenceReview(db, {
      analysisId: "an-ev",
      state: "pending",
      mode: "standard",
      baseVersionNo: 0,
      runId: null,
      draftId: null,
      modelDigest: null,
      actor: "test",
      now: NOW,
      payload: {
        base_version_no: 0,
        mode: "standard",
        run_id: null,
        evidence_digest: "digest",
        draft_id: null,
        model_digest: null,
        coverage_summary: null,
        comparability: buildForecastComparability({
          internalGeography: "global",
          internalSizeUsd: 10,
          internalCagrPct: 7.3,
          internalTargetYear: 2030,
          external: null,
        }),
        supporting_candidates: [],
        supporting_source_ids: [],
        reasons: ["supporting_sources_none"],
        limits: ["supporting_sources_none"],
        budget_state: null,
        missing_actions: ["accept_or_review_supporting_source", "complete_human_evidence_review"],
        base_matrix: baseMatrix,
      },
    });
    const pending = getEvidenceReview(db, "an-ev");
    expect(pending?.state).toBe("pending");
    expect(pending?.missing_actions).toContain("complete_human_evidence_review");
    expect(getEvidenceReviewBaseMatrix(db, "an-ev")).toEqual(baseMatrix);
    expect(
      (
        db.query("SELECT evidence_review_state FROM market_sizing_analysis WHERE id = ?").get("an-ev") as {
          evidence_review_state: string;
        }
      ).evidence_review_state,
    ).toBe("pending");

    setEvidenceReviewState(db, "an-ev", "rejected", {
      now: NOW,
      patchPayload: { rejected_reason: "Needs a broader regional evidence set." },
    });
    const rejected = getEvidenceReview(db, "an-ev");
    expect(rejected?.state).toBe("rejected");
    expect(rejected?.rejected_reason).toBe("Needs a broader regional evidence set.");

    const published = markEvidenceReviewPublished(db, {
      analysisId: "an-ev",
      versionNo: 1,
      versionId: "v1",
      now: NOW,
    });
    expect(published?.state).toBe("published");
    expect(published?.published_version_no).toBe(1);
    expect(published?.published_version_id).toBe("v1");
  });
});
