// @version 1.0.0
/**
 * S1 country store + capture + read seam (design §6.2–6.7, D-11/D-12/F-12;
 * migrations 0215/0217; country-market-data read contract).
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s1-country-capture.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);
const { ulid } = await import("../../db/lib/ulid.ts");
const { writeCountryCapture } = await import("../../app/web-next/lib/country-capture.ts");
const { readCountryMarketData, computeCoverage, currenciesComparable } = await import(
  "../../app/web-next/lib/country-market-data.ts"
);

const NOW = "2026-12-15T00:00:00.000Z";
let industryId = "";
let analysisId = "";

beforeAll(() => {
  industryId = ulid();
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    industryId,
    "99802",
    "국가 캡처 테스트 산업",
    "country capture test",
    NOW,
  ]);
  analysisId = ulid();
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, market_geography) VALUES (?,?,?,?,?,?)",
    [analysisId, industryId, "completed", "test", NOW, "global"],
  );
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

function newVersion(payload: Record<string, unknown>): string {
  const vid = ulid();
  const no =
    ((
      db.query("SELECT MAX(version_no) AS m FROM market_sizing_version WHERE analysis_id = ?").get(analysisId) as {
        m: number | null;
      }
    ).m ?? 0) + 1;
  db.run(
    `INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, changelog, created_by, created_at)
     VALUES (?,?,?,?,?,?,?)`,
    [vid, analysisId, no, JSON.stringify(payload), "test", "test", NOW],
  );
  return vid;
}

describe("country capture store", () => {
  test("mapped rows written with provenance, stated/derived, unit FK, label_map rule id, version FK", () => {
    const vid = newVersion({
      matrix: {
        marketGeography: "global",
        regions: [
          { code: "north_america", label: "NA", weight: 50, mix: { s: 100 } },
          { code: "china", label: "CN", weight: 50, mix: { s: 100 } },
        ],
        baseline2026: { north_america: { s: 5 }, china: { s: 5 } },
      },
    });
    const res = writeCountryCapture(db, {
      industryId,
      analysisId,
      matrixVersionId: vid,
      sourceLabel: "SIA 2026",
      sourceUrl: "https://example.com/sia",
      capturedFrom: "web_research",
      sourceType: "trade_association",
      sourceYear: 2026,
      marketGeography: "global",
      totalSizeB: 10,
      rows: [
        { countryLabel: "United States", metric: "size", value: 4, unit: "usd_b", year: 2026, valueStatus: "stated" },
        { countryLabel: "China", metric: "size", value: 6, unit: "usd_b", year: 2026, valueStatus: "stated" },
        // duplicate: derived USA collapses into the stated row
        {
          countryLabel: "USA",
          metric: "size",
          value: 4.1,
          unit: "usd_b",
          year: 2026,
          valueStatus: "derived",
          derivation: "x",
        },
      ],
      batchId: "batch-1",
      now: NOW,
    });
    expect(res.ok).toBe(true);
    expect(res.summary).toMatchObject({
      status: "captured",
      capturedRows: 2,
      mappedLabels: 2,
      unresolvedLabels: 0,
      reconciliation: "pass",
      capturedVersionId: vid,
    });
    const rows = db
      .query(
        "SELECT iso_code, value, unit_code, value_status, label_map, label_map_version, matrix_version_id, analysis_id FROM fact_market_country_observation WHERE matrix_version_id = ? ORDER BY iso_code",
      )
      .all(vid) as Array<Record<string, unknown>>;
    expect(rows.length).toBe(2);
    expect(rows[0]).toMatchObject({
      iso_code: "CN",
      value: 6,
      unit_code: "usd_b",
      value_status: "stated",
      matrix_version_id: vid,
      analysis_id: analysisId,
    });
    expect(String(rows[0].label_map)).toContain(":");
    expect(typeof rows[0].label_map_version).toBe("string");
    const read = readCountryMarketData(db, { industryId, sizingVersionId: vid, isoCode: "US", metric: "size" });
    expect(read.state).toBe("available");
    expect(read.market_geography).toBe("global");
    expect(read.rows.length).toBe(1);
    expect(read.rows[0].unit).toMatchObject({ code: "usd_b", currency: "USD" });
    expect(read.rows[0].provenance.source_url).toBe("https://example.com/sia");
    expect((read.rows[0] as unknown as Record<string, unknown>).id).toBeUndefined();
    expect((read.rows[0] as unknown as Record<string, unknown>).matrix_version_id).toBeUndefined();
    expect(read.mapping[0]).toEqual({
      iso_code: "US",
      s1_region_code: "north_america",
      target_scope_region: "north_america",
    });
  });

  test("unmapped labels go to market_country_label_unresolved AND staging_unmapped; never guessed", () => {
    const vid = newVersion({ matrix: { marketGeography: "global", regions: [] } });
    const res = writeCountryCapture(db, {
      industryId,
      analysisId,
      matrixVersionId: vid,
      sourceLabel: "SIA 2026",
      capturedFrom: "web_research",
      marketGeography: "global",
      totalSizeB: 10,
      rows: [
        { countryLabel: "United States", metric: "size", value: 10, unit: "usd_b", year: 2026, valueStatus: "stated" },
        { countryLabel: "EMEA", metric: "share", value: 20, unit: "pct", year: 2026, valueStatus: "stated" },
      ],
      batchId: "batch-unmapped",
      now: NOW,
    });
    expect(res.summary.unresolvedLabels).toBe(1);
    const unresolved = db
      .query(
        "SELECT raw_country_label, reason, payload_json FROM market_country_label_unresolved WHERE matrix_version_id = ?",
      )
      .all(vid) as Array<{ raw_country_label: string; reason: string; payload_json: string }>;
    expect(unresolved.length).toBe(1);
    expect(unresolved[0].raw_country_label).toBe("EMEA");
    expect(unresolved[0].reason).toBe("not_country");
    expect(JSON.parse(unresolved[0].payload_json).value).toBe(20);
    const staged = db
      .query(
        "SELECT raw_value FROM staging_unmapped WHERE attempted_master_table = 'md_country' AND raw_value = 'EMEA'",
      )
      .all() as Array<{ raw_value: string }>;
    expect(staged.length).toBe(1);
    const factCount = (
      db.query("SELECT COUNT(*) AS c FROM fact_market_country_observation WHERE matrix_version_id = ?").get(vid) as {
        c: number;
      }
    ).c;
    expect(factCount).toBe(1);
  });

  test("reconciliation failure writes no rows; domestic stores KR only", () => {
    const vid = newVersion({ matrix: { marketGeography: "global", regions: [] } });
    const failed = writeCountryCapture(db, {
      industryId,
      analysisId,
      matrixVersionId: vid,
      sourceLabel: "bad split",
      capturedFrom: "web_research",
      marketGeography: "global",
      totalSizeB: 10,
      rows: [
        { countryLabel: "United States", metric: "size", value: 2, unit: "usd_b", year: 2026, valueStatus: "stated" },
        { countryLabel: "China", metric: "size", value: 2, unit: "usd_b", year: 2026, valueStatus: "stated" },
      ],
      now: NOW,
    });
    expect(failed.ok).toBe(false);
    expect(failed.reconciliation.status).toBe("fail");
    expect(failed.violations[0].code).toBe("COUNTRY_RECONCILIATION");
    expect(
      (
        db.query("SELECT COUNT(*) AS c FROM fact_market_country_observation WHERE matrix_version_id = ?").get(vid) as {
          c: number;
        }
      ).c,
    ).toBe(0);

    // domestic: only KR row stored; world country dropped
    const vid2 = newVersion({
      matrix: { marketGeography: "domestic", regions: [{ code: "KR", label: "한국", weight: 100, mix: { s: 100 } }] },
    });
    const dom = writeCountryCapture(db, {
      industryId,
      analysisId,
      matrixVersionId: vid2,
      sourceLabel: "KR source",
      capturedFrom: "web_research",
      marketGeography: "domestic",
      totalSizeB: 12,
      rows: [
        { countryLabel: "South Korea", metric: "size", value: 12, unit: "usd_b", year: 2026, valueStatus: "stated" },
        { countryLabel: "United States", metric: "size", value: 100, unit: "usd_b", year: 2026, valueStatus: "stated" },
      ],
      now: NOW,
    });
    expect(dom.ok).toBe(true);
    const krRows = db
      .query(
        "SELECT iso_code, market_geography, value FROM fact_market_country_observation WHERE matrix_version_id = ?",
      )
      .all(vid2) as Array<{ iso_code: string; market_geography: string; value: number }>;
    expect(krRows).toEqual([{ iso_code: "KR", market_geography: "domestic", value: 12 }]);
  });

  test("legacy version without observations reads state:none, no invented rows; non-http source_url redacted", () => {
    const vid = newVersion({ matrix: { marketGeography: "global", regions: [] } });
    const none = readCountryMarketData(db, { industryId, sizingVersionId: vid });
    expect(none.state).toBe("none");
    expect(none.rows).toEqual([]);
    expect(none.coverage).toBeNull();
    // non-http source url redaction
    const vid2 = newVersion({ matrix: { marketGeography: "global", regions: [] } });
    writeCountryCapture(db, {
      industryId,
      analysisId,
      matrixVersionId: vid2,
      sourceLabel: "js url",
      sourceUrl: "javascript:alert(1)",
      capturedFrom: "web_research",
      marketGeography: "global",
      totalSizeB: 5,
      rows: [
        { countryLabel: "United States", metric: "size", value: 5, unit: "usd_b", year: 2026, valueStatus: "stated" },
      ],
      now: NOW,
    });
    const redacted = readCountryMarketData(db, { industryId, sizingVersionId: vid2 });
    expect(redacted.rows[0].provenance.source_url).toBeNull();
  });

  test("coverage fields: registry_relative basis + registry version; complete only with set + reconciliation; partial opt-in", () => {
    const cov = computeCoverage({
      storedIsoCodes: ["US", "CA"],
      regionCode: "north_america",
      axisCodes: ["north_america"],
      rollupSizeB: 5,
      publishedRegionTotalB: 10,
    });
    expect(cov.coverage_basis).toBe("registry_relative");
    expect(typeof cov.registry_version).toBe("string");
    expect(cov.missing).toContain("GL");
    expect(cov.rollup).toBe("none"); // default no rollup
    const partial = computeCoverage({
      storedIsoCodes: ["US"],
      regionCode: "north_america",
      axisCodes: ["north_america"],
      allowPartialRollup: true,
    });
    expect(partial.rollup).toBe("partial");
    const completeSetBadSum = computeCoverage({
      storedIsoCodes: ["BM", "CA", "GL", "PM", "US"],
      regionCode: "north_america",
      axisCodes: ["north_america"],
      rollupSizeB: 5,
      publishedRegionTotalB: 10,
    });
    expect(completeSetBadSum.rollup).toBe("none");
    const complete = computeCoverage({
      storedIsoCodes: ["BM", "CA", "GL", "PM", "US"],
      regionCode: "north_america",
      axisCodes: ["north_america"],
      rollupSizeB: 10,
      publishedRegionTotalB: 10,
    });
    expect(complete.rollup).toBe("complete");
  });

  test("cross-currency comparison needs a recorded rate (pure guard)", () => {
    expect(currenciesComparable(["USD", "USD"])).toBe(true);
    expect(currenciesComparable(["USD", "KRW"])).toBe(false);
  });
});
