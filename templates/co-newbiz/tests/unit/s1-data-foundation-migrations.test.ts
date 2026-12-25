// @version 1.0.0
/**
 * S1 single-source pinning data foundation — migrations 0211–0217
 * (design 2026-12-14-s1-single-source-pinning §6.3/§6.6, §7.1, §8.2–8.3,
 * §9.0, D-12–D-22, F-1/F-7/F-9/F-12).
 *
 * Applies every migration BEFORE 0211 to an in-memory SQLite, seeds legacy
 * fixtures (existing rows, a frozen target_scope_json with countries, a custom
 * md_unit row), applies 0211–0217 in order, and proves: additive schema, seed
 * counts/values, FK integrity, existing rows preserved, target_scope_country
 * migration, ISO full-seed sanity (no EU/UK/XK/SEA), determinism/idempotency of
 * the data statements, and the ROLLBACK-SQL blocks.
 */
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";
import { COUNTRY_TAXONOMY } from "../../app/web-next/lib/country-taxonomy.ts";

const DIR = join(import.meta.dirname, "..", "..", "db", "migrations");
const NOW = "2026-12-14T00:00:00.000Z";
const ALL = readdirSync(DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const BEFORE = ALL.filter((f) => f < "0211_");
const TARGETS = [
  "0211_target_scope_country.sql",
  "0212_market_geography.sql",
  "0213_market_sizing_run_failure.sql",
  "0214_market_sizing_waiver.sql",
  "0215_md_unit_currency_scale.sql",
  "0216_md_country_full_iso_seed.sql",
  "0217_country_market_observations.sql",
];
for (const f of TARGETS) {
  if (!ALL.includes(f)) throw new Error(`missing migration ${f}`);
}
const SQL = Object.fromEntries(TARGETS.map((f) => [f, readFileSync(join(DIR, f), "utf-8")]));

const runSql = (db: Database, sql: string) => {
  for (const s of splitSqlStatements(sql)) db.run(s);
};
const applyFile = (db: Database, f: string) => {
  const sql = readFileSync(join(DIR, f), "utf-8");
  if (sql.startsWith("-- @notransaction")) {
    runSql(db, sql);
    db.exec("PRAGMA foreign_keys = ON");
  } else {
    db.transaction(() => runSql(db, sql))();
  }
};
const applyTargets = (db: Database) => {
  for (const f of TARGETS) applyFile(db, f);
};
const rollbackSql = (f: string): string => {
  const sql = SQL[f];
  const start = sql.indexOf("-- ROLLBACK-SQL-BEGIN");
  const end = sql.indexOf("-- ROLLBACK-SQL-END");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return sql
    .slice(start, end)
    .split("\n")
    .slice(1)
    .map((l) => l.replace(/^--\s?/, ""))
    .join("\n");
};
const columns = (db: Database, table: string) =>
  (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
const hasTable = (db: Database, name: string) =>
  !!db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const hasIndex = (db: Database, name: string) =>
  !!db.query("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?").get(name);
const count = (db: Database, table: string) =>
  (db.query(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
const fkTables = (db: Database, table: string) =>
  (db.query(`PRAGMA foreign_key_list(${table})`).all() as { table: string }[]).map((r) => r.table);

const PRE_0216_COUNTRY_CODES = [
  "KR",
  "US",
  "CN",
  "JP",
  "GB",
  "HK",
  "TW",
  "IN",
  "DE",
  "FR",
  "IT",
  "ES",
  "NL",
  "BE",
  "AT",
  "IE",
  "SE",
  "PL",
  "SG",
  "VN",
  "TH",
  "ID",
  "MY",
  "PH",
];

const FROZEN_SCOPE_JSON = JSON.stringify({
  regions: ["kr"],
  segments: [],
  unit_basis: "units_year",
  countries: ["KR", "US", "us", "12", "", "US"],
  set_by: "test",
  set_at: NOW,
});

function seedFixtures(db: Database): void {
  db.run(
    "INSERT INTO md_industry (id, ksic_code, naics_code, isic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?,?,?)",
    ["ind1", "99999", null, null, "산업", "Industry", NOW],
  );
  db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
    "a1",
    "ind1",
    "completed",
    "test",
    NOW,
  ]);
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
    ["v1", "a1", 1, "{}", "test", NOW],
  );
  const insertOpp = (id: string, scopeJson: string | null) =>
    db.run(
      `INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at, capability_gap_json,
         market_size_krw_m, growth_rate, target_scope_json)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        id,
        `opp ${id}`,
        "scope",
        "selected",
        "test",
        NOW,
        JSON.stringify({ rows: [], updatedAt: NOW }),
        0,
        0.06,
        scopeJson,
      ],
    );
  insertOpp("o1", FROZEN_SCOPE_JSON);
  db.run("INSERT INTO opportunity_target_scope (id, opportunity_id, unit_basis, set_by, set_at) VALUES (?,?,?,?,?)", [
    "emscope-o1",
    "o1",
    "units_year",
    "test",
    NOW,
  ]);
  db.run("INSERT INTO target_scope_region (id, scope_id, code, position) VALUES ('reg1','emscope-o1','kr',0)");
  // A frozen JSON with countries but no 0151 scope header: readable via JSON
  // fallback only, so 0211 cannot attach a scope_id and must not invent one.
  insertOpp(
    "o2",
    JSON.stringify({
      regions: ["kr"],
      segments: [],
      unit_basis: "units_year",
      countries: ["JP"],
      set_by: "test",
      set_at: NOW,
    }),
  );
  // A scope header whose frozen JSON carries no countries.
  insertOpp(
    "o3",
    JSON.stringify({ regions: ["kr"], segments: [], unit_basis: "units_year", set_by: "test", set_at: NOW }),
  );
  db.run("INSERT INTO opportunity_target_scope (id, opportunity_id, unit_basis, set_by, set_at) VALUES (?,?,?,?,?)", [
    "emscope-o3",
    "o3",
    "units_year",
    "test",
    NOW,
  ]);
  insertOpp("o-em", null);
  db.run(
    "INSERT INTO entry_market (id, opportunity_id, sizing_version_id, set_by, set_at) VALUES ('em1','o-em','v1','test',?)",
    [NOW],
  );
  db.run(
    `INSERT INTO entry_market_step (id, entry_market_id, seq, base, factor, source, as_of)
     VALUES ('emstep1','em1',0,'s1_anchor',0.5,'test',?)`,
    [NOW],
  );
  db.run(
    "INSERT INTO md_unit (id, code, dimension, si_coefficient, created_at) VALUES ('unit-custom','custom_x','count',1,?)",
    [NOW],
  );
  db.run(
    `INSERT INTO market_external_reference
       (id, industry_id, version_no, source_label, source_url, target_year, external_cagr_pct, external_size_b, captured_from, created_by, created_at)
     VALUES ('ref1','ind1',1,'Ref One',NULL,2030,8.5,10.0,'user','test',?)`,
    [NOW],
  );
}

function seededDb(): Database {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.run(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
  );
  for (const f of BEFORE) applyFile(db, f);
  seedFixtures(db);
  return db;
}

function migratedDb(): Database {
  const db = seededDb();
  applyTargets(db);
  return db;
}

describe("0211–0217 metadata (ADR-0014 / design §9.0)", () => {
  test("each file is reversible, carries a ROLLBACK-SQL block and pre/post hooks, and uses no wall clock", () => {
    for (const f of TARGETS) {
      const sql = SQL[f];
      expect(sql).toContain("-- @version 1.0.0");
      expect(sql).toContain("@reversible: true");
      expect(sql).toContain("-- ROLLBACK-SQL-BEGIN");
      expect(sql).toContain("-- ROLLBACK-SQL-END");
      expect(sql).toContain("Pre-hook");
      expect(sql).toContain("Post-hook");
      expect(sql).not.toMatch(/datetime\(|CURRENT_TIMESTAMP|strftime\(/i);
      expect(rollbackSql(f).trim().length).toBeGreaterThan(0);
    }
  });
});

describe("0211–0217 apply cleanly and keep existing rows untouched", () => {
  const db = migratedDb();

  test("everything applies in order with clean FK integrity", () => {
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  test("0211 target_scope_country table + frozen JSON country migration", () => {
    expect(hasTable(db, "target_scope_country")).toBe(true);
    expect(columns(db, "target_scope_country")).toEqual(["id", "scope_id", "code", "position"]);
    const rows = db
      .query("SELECT id, scope_id, code, position FROM target_scope_country ORDER BY scope_id, position")
      .all();
    expect(rows).toEqual([
      { id: "emscopectry-o1-0", scope_id: "emscope-o1", code: "KR", position: 0 },
      { id: "emscopectry-o1-1", scope_id: "emscope-o1", code: "US", position: 1 },
    ]);
    // UNIQUE(scope_id, code) and ISO-shape CHECK
    expect(() =>
      db.run("INSERT INTO target_scope_country (id, scope_id, code, position) VALUES ('dup','emscope-o1','KR',9)"),
    ).toThrow(/UNIQUE/);
    expect(() =>
      db.run("INSERT INTO target_scope_country (id, scope_id, code, position) VALUES ('bad','emscope-o1','kr',9)"),
    ).toThrow(/CHECK/);
    // 0151 tables and frozen JSON are unchanged.
    expect(db.query("SELECT id, scope_id, code, position FROM target_scope_region").all()).toEqual([
      { id: "reg1", scope_id: "emscope-o1", code: "kr", position: 0 },
    ]);
    const json = (db.query("SELECT target_scope_json AS j FROM opportunity WHERE id = 'o1'").get() as { j: string }).j;
    expect(json).toBe(FROZEN_SCOPE_JSON);
    // Cascade delete works on the new child table.
    db.run("INSERT INTO target_scope_country (id, scope_id, code, position) VALUES ('c1','emscope-o3','JP',0)");
    db.run("DELETE FROM opportunity_target_scope WHERE id = 'emscope-o3'");
    expect(db.query("SELECT COUNT(*) AS c FROM target_scope_country WHERE scope_id = 'emscope-o3'").get()).toEqual({
      c: 0,
    });
  });

  test("0212 market_geography columns exist, legacy rows stay NULL, CHECK rejects invalid values", () => {
    expect(columns(db, "market_sizing_analysis")).toEqual(
      expect.arrayContaining([
        "market_geography",
        "country_iso",
        "market_geography_declared_at",
        "market_geography_declared_by",
      ]),
    );
    expect(columns(db, "market_external_reference")).toEqual(
      expect.arrayContaining(["market_geography", "base_year", "base_size_b"]),
    );
    expect(columns(db, "entry_market_step")).toContain("market_geography");
    expect(
      db
        .query(
          "SELECT market_geography, country_iso, market_geography_declared_at, market_geography_declared_by FROM market_sizing_analysis WHERE id='a1'",
        )
        .get(),
    ).toEqual({
      market_geography: null,
      country_iso: null,
      market_geography_declared_at: null,
      market_geography_declared_by: null,
    });
    expect(
      db
        .query(
          "SELECT market_geography, base_year, base_size_b, source_label FROM market_external_reference WHERE id='ref1'",
        )
        .get(),
    ).toEqual({
      market_geography: null,
      base_year: null,
      base_size_b: null,
      source_label: "Ref One",
    });
    for (const table of ["market_sizing_analysis", "market_external_reference", "entry_market_step"]) {
      const col = table === "entry_market_step" ? "market_geography" : "market_geography";
      expect(() => db.run(`UPDATE ${table} SET ${col} = 'both'`)).toThrow(/CHECK/);
      expect(() => db.run(`UPDATE ${table} SET ${col} = 'domestic' WHERE 1 = 0`)).not.toThrow();
    }
  });

  test("0213 market_sizing_run_failure table, FKs, indexes and CHECKs", () => {
    expect(hasTable(db, "market_sizing_run_failure")).toBe(true);
    expect(columns(db, "market_sizing_run_failure")).toEqual([
      "id",
      "industry_id",
      "analysis_id",
      "version_attempt",
      "code",
      "route",
      "detail_json",
      "as_of",
      "created_at",
    ]);
    for (const idx of ["idx_msrf_analysis", "idx_msrf_code", "idx_msrf_attempt", "idx_msrf_industry"]) {
      expect(hasIndex(db, idx)).toBe(true);
    }
    expect(fkTables(db, "market_sizing_run_failure").sort()).toEqual(["market_sizing_analysis", "md_industry"]);
    const insert = (route: string, attempt: number, analysisId = "a1", industryId = "ind1", id = "f1") =>
      db.run(
        `INSERT INTO market_sizing_run_failure (id, industry_id, analysis_id, version_attempt, code, route, detail_json, as_of, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [id, industryId, analysisId, attempt, "SOURCE_COHERENCE", route, "{}", NOW, NOW],
      );
    expect(() => insert("pipeline", 1)).not.toThrow();
    expect(() => insert("pipeline", 1)).toThrow(/UNIQUE/); // same id
    expect(() => insert("preview", 1, "a1", "ind1", "f2")).toThrow(/CHECK/);
    expect(() => insert("seed", 0, "a1", "ind1", "f3")).toThrow(/CHECK/);
    expect(() => insert("seed", 1, "missing-analysis", "ind1", "f4")).toThrow(/FOREIGN KEY/);
    expect(() => insert("seed", 1, "a1", "missing-industry", "f5")).toThrow(/FOREIGN KEY/);
    // consecutive failures may share version_attempt (no UNIQUE on it)
    expect(() => insert("rerun", 1, "a1", "ind1", "f6")).not.toThrow();
    expect(count(db, "market_sizing_run_failure")).toBeGreaterThanOrEqual(2);
  });

  test("0214 market_sizing_waiver table, FKs, indexes, CHECKs, nullable analysis_id", () => {
    expect(hasTable(db, "market_sizing_waiver")).toBe(true);
    expect(columns(db, "market_sizing_waiver")).toEqual([
      "id",
      "industry_id",
      "analysis_id",
      "scope",
      "subject_key",
      "actor",
      "reason",
      "dec_id",
      "created_at",
      "expires_at",
    ]);
    expect(hasIndex(db, "idx_msw_industry_scope")).toBe(true);
    expect(hasIndex(db, "idx_msw_analysis")).toBe(true);
    expect(fkTables(db, "market_sizing_waiver").sort()).toEqual(["market_sizing_analysis", "md_industry"]);
    const insert = (id: string, scope: string, reason: string, analysisId: string | null = "a1", industryId = "ind1") =>
      db.run(
        `INSERT INTO market_sizing_waiver (id, industry_id, analysis_id, scope, subject_key, actor, reason, dec_id, created_at, expires_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [id, industryId, analysisId, scope, "subject", "alice", reason, "DEC-20261214-09", NOW, null],
      );
    expect(() => insert("w1", "source_coherence", "operator approved")).not.toThrow();
    expect(() => insert("w2", "reference_conflict", "ok", null)).not.toThrow();
    expect(() => insert("w3", "planet", "x")).toThrow(/CHECK/);
    expect(() => insert("w4", "source_coherence", "   ")).toThrow(/CHECK/);
    expect(() => insert("w5", "country_reconciliation", "x", "missing-analysis")).toThrow(/FOREIGN KEY/);
    expect(() => insert("w6", "country_reconciliation", "x", "a1", "missing-industry")).toThrow(/FOREIGN KEY/);
  });

  test("0215 md_unit currency/scale columns, seven seed_unit rows, fx_policy market_sizing row", () => {
    expect(columns(db, "md_unit")).toEqual(expect.arrayContaining(["currency", "scale"]));
    expect(columns(db, "md_unit")).toEqual([
      "id",
      "code",
      "dimension",
      "si_coefficient",
      "created_at",
      "currency",
      "scale",
    ]);
    const rows = db
      .query(
        "SELECT id, code, dimension, si_coefficient, currency, scale FROM md_unit WHERE id LIKE 'seed_unit_%' ORDER BY id",
      )
      .all();
    expect(rows).toEqual([
      { id: "seed_unit_krw", code: "krw", dimension: "currency_amount", si_coefficient: 1, currency: "KRW", scale: 1 },
      {
        id: "seed_unit_krw_b",
        code: "krw_b",
        dimension: "currency_amount",
        si_coefficient: 1e9,
        currency: "KRW",
        scale: 1e9,
      },
      {
        id: "seed_unit_krw_m",
        code: "krw_m",
        dimension: "currency_amount",
        si_coefficient: 1e6,
        currency: "KRW",
        scale: 1e6,
      },
      { id: "seed_unit_pct", code: "pct", dimension: "ratio", si_coefficient: 0.01, currency: null, scale: 0.01 },
      { id: "seed_unit_usd", code: "usd", dimension: "currency_amount", si_coefficient: 1, currency: "USD", scale: 1 },
      {
        id: "seed_unit_usd_b",
        code: "usd_b",
        dimension: "currency_amount",
        si_coefficient: 1e9,
        currency: "USD",
        scale: 1e9,
      },
      {
        id: "seed_unit_usd_m",
        code: "usd_m",
        dimension: "currency_amount",
        si_coefficient: 1e6,
        currency: "USD",
        scale: 1e6,
      },
    ]);
    // existing row preserved, default scale 1, currency NULL
    expect(
      db.query("SELECT id, code, dimension, si_coefficient, currency, scale FROM md_unit WHERE id='unit-custom'").get(),
    ).toEqual({
      id: "unit-custom",
      code: "custom_x",
      dimension: "count",
      si_coefficient: 1,
      currency: null,
      scale: 1,
    });
    expect(() => db.run("UPDATE md_unit SET currency = 'usd' WHERE code = 'usd'")).toThrow(/CHECK/);
    expect(() => db.run("UPDATE md_unit SET scale = 0 WHERE code = 'usd'")).toThrow(/CHECK/);
    expect(db.query("SELECT id, scope, rate_type FROM fx_policy WHERE id='fxp-market-sizing'").get()).toEqual({
      id: "fxp-market-sizing",
      scope: "market_sizing",
      rate_type: "transaction_date",
    });
    expect(count(db, "fx_policy")).toBe(4); // three 0205 rows + the market_sizing row
  });

  test("0216 seeds the full officially assigned ISO set and preserves the 24 existing rows", () => {
    const rows = db.query("SELECT id, iso_code FROM md_country ORDER BY iso_code").all() as {
      id: string;
      iso_code: string;
    }[];
    expect(rows.length).toBe(249);
    const byIso = new Map(rows.map((r) => [r.iso_code, r.id]));
    for (const iso of PRE_0216_COUNTRY_CODES) expect(byIso.get(iso)).toBe(`seed_cty_${iso}`);
    for (const r of rows) {
      expect(r.iso_code).toMatch(/^[A-Z]{2}$/);
      expect(r.id).toBe(`seed_cty_${r.iso_code}`);
    }
    const taxonomySet = new Set(COUNTRY_TAXONOMY.map((e) => e.iso2));
    expect(new Set(rows.map((r) => r.iso_code))).toEqual(taxonomySet);
    for (const forbidden of ["EU", "UK", "XK", "SEA"]) {
      expect(byIso.has(forbidden)).toBe(false);
    }
    // GB is the country for the United Kingdom.
    expect(byIso.has("GB")).toBe(true);
  });

  test("0217 country observations, unresolved labels and entry_market_step.country_tags_json", () => {
    expect(hasTable(db, "fact_market_country_observation")).toBe(true);
    expect(hasTable(db, "market_country_label_unresolved")).toBe(true);
    expect(columns(db, "fact_market_country_observation")).toEqual([
      "id",
      "industry_id",
      "analysis_id",
      "matrix_version_id",
      "iso_code",
      "metric",
      "value",
      "unit_code",
      "basis",
      "year",
      "market_geography",
      "value_status",
      "derivation",
      "source_label",
      "source_url",
      "captured_from",
      "source_type",
      "source_year",
      "raw_country_label",
      "label_map",
      "label_map_version",
      "capture_batch",
      "created_at",
    ]);
    const cols = columns(db, "fact_market_country_observation");
    expect(cols).not.toContain("value_real");
    expect(cols).not.toContain("currency");
    for (const idx of [
      "idx_fmco_industry_iso",
      "idx_fmco_version",
      "idx_fmco_analysis",
      "idx_fmco_unit",
      "idx_fmco_coverage",
      "idx_fmco_batch",
      "idx_mclu_industry",
    ]) {
      expect(hasIndex(db, idx)).toBe(true);
    }
    expect(fkTables(db, "fact_market_country_observation").sort()).toEqual(
      ["market_sizing_analysis", "market_sizing_version", "md_country", "md_industry", "md_unit"].sort(),
    );
    expect(columns(db, "market_country_label_unresolved")).toEqual([
      "id",
      "industry_id",
      "analysis_id",
      "matrix_version_id",
      "source_label",
      "raw_country_label",
      "capture_batch",
      "reason",
      "payload_json",
      "created_at",
    ]);
    expect(columns(db, "entry_market_step")).toContain("country_tags_json");
    expect(
      db.query("SELECT country_tags_json, market_geography FROM entry_market_step WHERE id='emstep1'").get(),
    ).toEqual({ country_tags_json: null, market_geography: null });

    const insertObs = (over: Partial<Record<string, unknown>> = {}) => {
      const r = {
        id: "obs1",
        industry_id: "ind1",
        analysis_id: "a1",
        matrix_version_id: "v1",
        iso_code: "US",
        metric: "size",
        value: 1.5,
        unit_code: "usd_b",
        basis: "revenue",
        year: 2026,
        market_geography: "global",
        value_status: "stated",
        derivation: null,
        source_label: "Source A",
        source_url: null,
        captured_from: "web_research",
        source_type: "trade_association",
        source_year: 2026,
        raw_country_label: "United States",
        label_map: "alias:usa",
        label_map_version: "1.0.0",
        capture_batch: "batch-1",
        created_at: NOW,
        ...over,
      };
      db.run(
        `INSERT INTO fact_market_country_observation
           (id, industry_id, analysis_id, matrix_version_id, iso_code, metric, value, unit_code, basis, year,
            market_geography, value_status, derivation, source_label, source_url, captured_from, source_type,
            source_year, raw_country_label, label_map, label_map_version, capture_batch, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          r.id,
          r.industry_id,
          r.analysis_id,
          r.matrix_version_id,
          r.iso_code,
          r.metric,
          r.value,
          r.unit_code,
          r.basis,
          r.year,
          r.market_geography,
          r.value_status,
          r.derivation,
          r.source_label,
          r.source_url,
          r.captured_from,
          r.source_type,
          r.source_year,
          r.raw_country_label,
          r.label_map,
          r.label_map_version,
          r.capture_batch,
          r.created_at,
        ],
      );
    };
    expect(() => insertObs()).not.toThrow();
    expect(() => insertObs({ id: "obs2", iso_code: "XX" })).toThrow(/FOREIGN KEY/);
    expect(() => insertObs({ id: "obs3", unit_code: "nope" })).toThrow(/FOREIGN KEY/);
    expect(() => insertObs({ id: "obs4", matrix_version_id: "missing-version" })).toThrow(/FOREIGN KEY/);
    expect(() => insertObs({ id: "obs5", metric: "units" })).toThrow(/CHECK/);
    expect(() => insertObs()).toThrow(/UNIQUE/); // duplicate primary key
    expect(() => insertObs({ id: "obs7", market_geography: "both" })).toThrow(/CHECK/);
    expect(() => insertObs({ id: "obs8", value_status: "estimated" })).toThrow(/CHECK/);
    expect(() => insertObs({ id: "obs9", captured_from: "scrape" })).toThrow(/CHECK/);
    expect(() => insertObs({ id: "obs10", value: null })).toThrow(/NOT NULL/);

    expect(() =>
      db.run(
        `INSERT INTO market_country_label_unresolved (id, industry_id, analysis_id, matrix_version_id, source_label, raw_country_label, capture_batch, reason, payload_json, created_at)
         VALUES ('u1','ind1','a1',NULL,'Source A','Greater China','batch-1','not_country','{"value":1}',?)`,
        [NOW],
      ),
    ).not.toThrow();
    expect(() =>
      db.run(
        `INSERT INTO market_country_label_unresolved (id, industry_id, analysis_id, matrix_version_id, source_label, raw_country_label, capture_batch, reason, payload_json, created_at)
         VALUES ('u2','ind1','a1','missing-version','Source A','XX','batch-1','iso_not_in_master','{}',?)`,
        [NOW],
      ),
    ).toThrow(/FOREIGN KEY/);

    expect(() => db.run("UPDATE entry_market_step SET country_tags_json = 'not json' WHERE id='emstep1'")).toThrow(
      /CHECK/,
    );
    expect(() =>
      db.run("UPDATE entry_market_step SET country_tags_json = '[\"US\"]' WHERE id='emstep1'"),
    ).not.toThrow();
    expect(() => db.run("UPDATE entry_market_step SET market_geography = 'both' WHERE id='emstep1'")).toThrow(/CHECK/);
  });
});

describe("0211–0217 data statements are idempotent and do not overwrite existing rows", () => {
  test("re-running INSERT seeds leaves counts/edits intact; 0211 country copy is a no-op", () => {
    const db = migratedDb();
    // Edit existing rows deliberately.
    db.run("UPDATE md_unit SET si_coefficient = 2 WHERE id = 'seed_unit_usd'");
    db.run("UPDATE md_country SET created_at = 'custom' WHERE iso_code = 'AD'");
    const before = {
      mdUnit: count(db, "md_unit"),
      mdCountry: count(db, "md_country"),
      fxPolicy: count(db, "fx_policy"),
      scopeCountry: count(db, "target_scope_country"),
    };
    for (const f of [
      "0211_target_scope_country.sql",
      "0215_md_unit_currency_scale.sql",
      "0216_md_country_full_iso_seed.sql",
    ]) {
      const inserts = splitSqlStatements(SQL[f]).filter((s) => /^\s*(--[^\n]*\n\s*)*INSERT\s+OR\s+IGNORE/i.test(s));
      expect(inserts.length).toBeGreaterThan(0);
      db.transaction(() => {
        for (const s of inserts) db.run(s);
      })();
    }
    expect({
      mdUnit: count(db, "md_unit"),
      mdCountry: count(db, "md_country"),
      fxPolicy: count(db, "fx_policy"),
      scopeCountry: count(db, "target_scope_country"),
    }).toEqual(before);
    expect(
      (db.query("SELECT si_coefficient AS c FROM md_unit WHERE id='seed_unit_usd'").get() as { c: number }).c,
    ).toBe(2);
    expect((db.query("SELECT created_at AS c FROM md_country WHERE iso_code='AD'").get() as { c: string }).c).toBe(
      "custom",
    );
  });
});

describe("0211–0217 ROLLBACK-SQL blocks", () => {
  test("reverse rollback removes everything added and restores the pre-0211 state", () => {
    const db = migratedDb();
    for (const f of [...TARGETS].reverse()) {
      db.transaction(() => runSql(db, rollbackSql(f)))();
    }
    // 0217
    expect(hasTable(db, "fact_market_country_observation")).toBe(false);
    expect(hasTable(db, "market_country_label_unresolved")).toBe(false);
    expect(columns(db, "entry_market_step")).not.toContain("country_tags_json");
    // 0215
    expect(count(db, "md_unit")).toBe(1);
    expect((db.query("SELECT code FROM md_unit WHERE id='unit-custom'").get() as { code: string }).code).toBe(
      "custom_x",
    );
    expect(columns(db, "md_unit")).toEqual(["id", "code", "dimension", "si_coefficient", "created_at"]);
    expect(count(db, "fx_policy")).toBe(3);
    expect(db.query("SELECT 1 FROM fx_policy WHERE id='fxp-market-sizing'").get()).toBeNull();
    // 0214 / 0213
    expect(hasTable(db, "market_sizing_run_failure")).toBe(false);
    expect(hasTable(db, "market_sizing_waiver")).toBe(false);
    // 0212
    expect(columns(db, "market_sizing_analysis")).toEqual(
      expect.not.arrayContaining([
        "market_geography",
        "country_iso",
        "market_geography_declared_at",
        "market_geography_declared_by",
      ]),
    );
    expect(columns(db, "market_external_reference")).toEqual(
      expect.not.arrayContaining(["market_geography", "base_year", "base_size_b"]),
    );
    expect(columns(db, "entry_market_step")).not.toContain("market_geography");
    expect(db.query("SELECT source_label FROM market_external_reference WHERE id='ref1'").get()).toEqual({
      source_label: "Ref One",
    });
    // 0216 — only the newly seeded rows are removed; the 24 pre-existing rows stay.
    const countries = db.query("SELECT iso_code FROM md_country ORDER BY iso_code").all() as { iso_code: string }[];
    expect(countries.length).toBe(24);
    expect(new Set(countries.map((c) => c.iso_code))).toEqual(new Set(PRE_0216_COUNTRY_CODES));
    // 0211 — new table gone, 0151 tables and the frozen JSON survive.
    expect(hasTable(db, "target_scope_country")).toBe(false);
    expect(hasTable(db, "opportunity_target_scope")).toBe(true);
    expect(hasTable(db, "target_scope_region")).toBe(true);
    expect(db.query("SELECT id, scope_id, code, position FROM target_scope_region").all()).toEqual([
      { id: "reg1", scope_id: "emscope-o1", code: "kr", position: 0 },
    ]);
    expect((db.query("SELECT target_scope_json AS j FROM opportunity WHERE id = 'o1'").get() as { j: string }).j).toBe(
      FROZEN_SCOPE_JSON,
    );
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });
});
