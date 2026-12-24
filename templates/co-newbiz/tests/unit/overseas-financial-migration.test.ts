// @version 1.0.0
/**
 * Migration 0218 (design §12, OV-F-14): S1 precheck failure, additive apply,
 * manifest↔md_source_registry parity, full ISO 4217 currency + unit seeds,
 * md_company nullable hint columns, new tables/view/triggers/indexes, existing
 * fact_financial + DART source rows unchanged, rollback deleting only new
 * source/account ids (never LIKE 'seed_src_%'), re-apply after rollback.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";
import { SOURCE_MANIFEST } from "../../app/web-next/lib/financial-source-manifest.ts";
import { MIGRATIONS_DIR, createOverseasTestDb, migrationFiles } from "./helpers/overseas-fixture-db.ts";

const TARGET = migrationFiles().find((f) => f.startsWith("0218_"))!;
const SQL = readFileSync(join(MIGRATIONS_DIR, TARGET), "utf-8");
const ROLLBACK = (() => {
  const body = SQL.slice(SQL.indexOf("-- ROLLBACK-SQL-BEGIN"), SQL.indexOf("-- ROLLBACK-SQL-END"));
  return body
    .split("\n")
    .slice(1)
    .map((l) => l.replace(/^--\s?/, ""))
    .join("\n");
})();

function applySql(db: ReturnType<typeof createOverseasTestDb>, sql: string): void {
  for (const s of splitSqlStatements(sql)) db.run(s);
}

function snapshotFactFinancial(db: ReturnType<typeof createOverseasTestDb>) {
  return {
    rows: db.query("SELECT * FROM fact_financial ORDER BY id").all(),
    columns: db.query("PRAGMA table_info(fact_financial)").all(),
    indexes: db
      .query("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'fact_financial' ORDER BY name")
      .all(),
    tableSql: (
      db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'fact_financial'").get() as {
        sql: string;
      }
    ).sql,
  };
}

function preparePre0218() {
  const db = createOverseasTestDb({ stopBefore: "0218_" });
  // Legacy DART-like row that must survive 0218 untouched.
  db.run(
    "INSERT INTO md_company (id, name_ko, name_en, created_at) VALUES ('legacy_c', '국내기업', 'Legacy Co', '2025-01-01')",
  );
  db.run(
    "INSERT INTO md_period (id, period_type, start_date, end_date, fiscal_year, created_at) VALUES ('p_legacy','year','2023-01-01','2023-12-31',2023,'2025-01-01')",
  );
  const accountId = (
    db.query("SELECT id FROM md_account WHERE ifrs_code = 'ifrs-full_Revenue'").get() as { id: string }
  ).id;
  db.run(
    "INSERT INTO fact_financial (id, company_id, period_id, account_id, value, revision_no, source_id, created_at) VALUES ('legacy_f','legacy_c','p_legacy',?,123000000,1,'seed_src_dart','2025-01-01')",
    [accountId],
  );
  return db;
}

describe("migration 0218 — overseas financial sourcing", () => {
  test("precheck fails clearly when S1 prerequisites are missing", () => {
    const db = createOverseasTestDb({ stopBefore: "0211_" });
    expect(() => applySql(db, SQL)).toThrow(/CHECK constraint failed/);
    // Nothing from 0218 exists after the aborted migration.
    expect(
      db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'fact_financial_statement'").get(),
    ).toBeNull();
    db.close();
  });

  test("apply: seeds, manifest parity, columns, objects, FK integrity; existing fact_financial untouched", () => {
    const db = preparePre0218();
    const beforeFacts = snapshotFactFinancial(db);
    const existingSources = db.query("SELECT id, code, reliability_grade FROM md_source ORDER BY id").all() as Array<
      Record<string, unknown>
    >;
    expect(existingSources.map((s) => s.id)).toContain("seed_src_dart");
    const existingAccountIds = (db.query("SELECT id FROM md_account ORDER BY id").all() as Array<{ id: string }>).map(
      (r) => r.id,
    );

    applySql(db, SQL);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

    // Existing seeds kept; new source rows added; existing DART rows untouched.
    const sourcesAfter = db.query("SELECT id, code, reliability_grade FROM md_source ORDER BY id").all() as Array<
      Record<string, unknown>
    >;
    for (const s of existingSources) expect(sourcesAfter.find((x) => x.id === s.id)).toEqual(s);
    for (const id of [
      "seed_src_sec_edgar",
      "seed_src_companies_house",
      "seed_src_edinet",
      "seed_src_esef_bris",
      "seed_src_sedar_plus",
      "seed_src_asic",
      "seed_src_company_ir",
      "seed_src_aggregator",
    ]) {
      expect(sourcesAfter.some((x) => x.id === id)).toBe(true);
    }
    expect(sourcesAfter.find((s) => s.id === "seed_src_sec_edgar")?.reliability_grade).toBe("A");
    expect(sourcesAfter.find((s) => s.id === "seed_src_company_ir")?.reliability_grade).toBe("B");
    expect(sourcesAfter.find((s) => s.id === "seed_src_aggregator")?.reliability_grade).toBe("C");

    // Registry rows match the code manifest 1:1.
    const registry = db.query("SELECT * FROM md_source_registry ORDER BY code").all() as Array<Record<string, unknown>>;
    expect(registry.length).toBe(SOURCE_MANIFEST.length);
    for (const rec of SOURCE_MANIFEST) {
      const row = registry.find((r) => r.code === rec.code)!;
      expect(row).toBeTruthy();
      expect(row.source_id).toBe(rec.sourceId);
      expect(row.id).toBe(rec.id);
      expect(row.display_name).toBe(rec.displayName);
      expect(row.tier).toBe(rec.tier);
      expect(JSON.parse(row.jurisdictions_json as string)).toEqual(rec.jurisdictions);
      expect(row.regulator_jurisdiction).toBe(rec.regulatorJurisdiction);
      expect(row.accepts_any_domicile).toBe(rec.acceptsAnyDomicile ? 1 : 0);
      expect(JSON.parse(row.identifier_kinds_json as string)).toEqual(rec.identifierKinds);
      expect(row.tier_state).toBe(rec.tierState);
      expect(row.adapter_type).toBe(rec.adapterType);
      expect(row.base_url).toBe(rec.baseUrl);
      expect(JSON.parse(row.allowed_hosts_json as string)).toEqual(rec.allowedHosts);
      expect(row.tos_url).toBe(rec.tosUrl);
      expect(row.license_spdx).toBe(rec.licenseSpdx);
      expect(row.license_text_ref).toBe(rec.licenseTextRef);
      expect(row.attribution_text).toBe(rec.attributionText);
      expect(row.robots_policy).toBe(rec.robotsPolicy);
      expect(row.cache_ttl_index_seconds).toBe(rec.cacheTtlIndexSeconds);
      expect(row.cache_ttl_filing_seconds).toBe(rec.cacheTtlFilingSeconds);
      expect(row.rate_limit_per_second).toBe(rec.rateLimitPerSecond);
      expect(row.rate_limit_burst).toBe(rec.rateLimitBurst);
      expect(row.ua_config_key).toBe(rec.uaConfigKey);
      expect(row.contact_required).toBe(rec.contactRequired ? 1 : 0);
      expect(row.company_ir_code_rule).toBe(rec.companyIrCodeRule);
      expect(row.approval_owner).toBe(rec.approvalOwner);
      expect(row.approved_at).toBe(rec.approvedAt);
      expect(row.approval_evidence_ref).toBe(rec.approvalEvidenceRef);
    }

    // Registry schema covers every §2.3 field.
    const regCols = (db.query("PRAGMA table_info(md_source_registry)").all() as Array<{ name: string }>).map(
      (c) => c.name,
    );
    for (const col of [
      "id",
      "source_id",
      "code",
      "display_name",
      "tier",
      "jurisdictions_json",
      "regulator_jurisdiction",
      "accepts_any_domicile",
      "identifier_kinds_json",
      "tier_state",
      "adapter_type",
      "base_url",
      "allowed_hosts_json",
      "tos_url",
      "license_spdx",
      "license_text_ref",
      "attribution_text",
      "robots_policy",
      "cache_ttl_index_seconds",
      "cache_ttl_filing_seconds",
      "rate_limit_per_second",
      "rate_limit_burst",
      "ua_config_key",
      "contact_required",
      "company_ir_code_rule",
      "approval_owner",
      "approved_at",
      "approval_evidence_ref",
      "created_at",
      "updated_at",
    ]) {
      expect(regCols).toContain(col);
    }

    // md_country full seed + md_currency full ISO 4217 additive + md_unit extra codes (no duplicates).
    expect((db.query("SELECT COUNT(*) c FROM md_country").get() as { c: number }).c).toBeGreaterThanOrEqual(249);
    const curCount = (db.query("SELECT COUNT(*) c FROM md_currency").get() as { c: number }).c;
    expect(curCount).toBeGreaterThanOrEqual(180);
    expect(
      db
        .query(
          "SELECT id, iso_code FROM md_currency WHERE iso_code IN ('USD','KRW','EUR','GBP','AED','ZWL') ORDER BY iso_code",
        )
        .all(),
    ).toEqual([
      { id: "seed_cur_AED", iso_code: "AED" },
      { id: "seed_cur_EUR", iso_code: "EUR" },
      { id: "seed_cur_GBP", iso_code: "GBP" },
      { id: "seed_cur_KRW", iso_code: "KRW" },
      { id: "seed_cur_USD", iso_code: "USD" },
      { id: "seed_cur_ZWL", iso_code: "ZWL" },
    ]);
    const dupUnits = db
      .query("SELECT code, COUNT(*) c FROM md_unit GROUP BY code HAVING COUNT(*) > 1")
      .all() as unknown[];
    expect(dupUnits).toEqual([]);
    expect(
      db
        .query(
          "SELECT code, currency, scale FROM md_unit WHERE code IN ('usd','usd_m','usd_b','krw','krw_m','krw_b','pct') ORDER BY code",
        )
        .all(),
    ).toEqual([
      { code: "krw", currency: "KRW", scale: 1 },
      { code: "krw_b", currency: "KRW", scale: 1000000000 },
      { code: "krw_m", currency: "KRW", scale: 1000000 },
      { code: "pct", currency: null, scale: 0.01 },
      { code: "usd", currency: "USD", scale: 1 },
      { code: "usd_b", currency: "USD", scale: 1000000000 },
      { code: "usd_m", currency: "USD", scale: 1000000 },
    ]);
    expect(
      db
        .query(
          "SELECT code, currency, scale FROM md_unit WHERE code IN ('gbp','gbp_m','eur_b','per_share_usd','shares','shares_m','ratio') ORDER BY code",
        )
        .all(),
    ).toEqual([
      { code: "eur_b", currency: "EUR", scale: 1000000000 },
      { code: "gbp", currency: "GBP", scale: 1 },
      { code: "gbp_m", currency: "GBP", scale: 1000000 },
      { code: "per_share_usd", currency: "USD", scale: 1 },
      { code: "ratio", currency: null, scale: 1 },
      { code: "shares", currency: null, scale: 1 },
      { code: "shares_m", currency: null, scale: 1000000 },
    ]);

    // New O3 accounts exist; existing accounts kept.
    const accountsAfter = (
      db.query("SELECT ifrs_code FROM md_account ORDER BY ifrs_code").all() as Array<{ ifrs_code: string }>
    ).map((r) => r.ifrs_code);
    expect(accountsAfter).toContain("ifrs-full_CashAndCashEquivalents");
    expect(accountsAfter).toContain("ifrs-full_NumberOfSharesOutstanding");
    for (const id of existingAccountIds) {
      expect(db.query("SELECT 1 x FROM md_account WHERE id = ?").get(id)).toBeTruthy();
    }

    // md_company hint columns are nullable; legacy row stays NULL; FK to md_country enforced.
    const companyCols = db.query("PRAGMA table_info(md_company)").all() as Array<{ name: string; notnull: number }>;
    for (const col of ["country_iso", "ticker", "exchange", "listing_jurisdictions_json"]) {
      const c = companyCols.find((x) => x.name === col);
      expect(c).toBeTruthy();
      expect(c!.notnull).toBe(0);
    }
    const legacyCompany = db
      .query("SELECT country_iso, ticker, exchange, listing_jurisdictions_json FROM md_company WHERE id = 'legacy_c'")
      .get() as Record<string, unknown>;
    expect(legacyCompany).toEqual({
      country_iso: null,
      ticker: null,
      exchange: null,
      listing_jurisdictions_json: null,
    });
    db.run(
      "INSERT INTO md_company (id, name_ko, created_at, country_iso, ticker, exchange, listing_jurisdictions_json) VALUES ('us_c','US Corp','t','US','EXPL','NASDAQ','[\"US\"]')",
    );
    expect(() =>
      db.run("INSERT INTO md_company (id, name_ko, created_at, country_iso) VALUES ('bad_c','Bad','t','ZZ')"),
    ).toThrow();

    // New objects present.
    const names = db
      .query(
        "SELECT name, type FROM sqlite_master WHERE name IN ('fact_financial_statement','company_financial_source_link','company_financial_source_resolution_attempt','financial_source_fetch_attempt','financial_source_cache','vw_financial_statement_eligible','trg_ffs_grade_consistency','trg_ffs_grade_update_consistency','trg_ffs_tier_state_guard','trg_ffs_source_grade_change_guard','ux_md_period_overseas','ux_cfsl_resolved_identifier','idx_ffs_company_latest','idx_ffs_company_period','idx_ffs_filing','idx_ffs_active') ORDER BY name",
      )
      .all() as Array<{ name: string; type: string }>;
    expect(names.length).toBe(16);
    const viewSql = (
      db.query("SELECT sql FROM sqlite_master WHERE name = 'vw_financial_statement_eligible'").get() as { sql: string }
    ).sql;
    expect(viewSql).toContain("s.reliability_grade IN ('A', 'B')");
    expect(viewSql).toContain("ffs.verification_state = 'verified'");
    expect(viewSql).toContain("ffs.dimensions_json = '[]'");
    expect(viewSql).toContain("ffs.is_consolidated = 1");

    // fact_financial is byte-for-byte untouched.
    expect(snapshotFactFinancial(db)).toEqual(beforeFacts);
    expect(beforeFacts.rows.length).toBe(1);
    db.close();
  });

  test("rollback deletes ONLY the new source/account ids; existing seeds/fact_financial survive; re-apply works", () => {
    const db = preparePre0218();
    const beforeFacts = snapshotFactFinancial(db);
    const beforeSources = db.query("SELECT id, code, reliability_grade FROM md_source ORDER BY id").all() as Array<
      Record<string, unknown>
    >;
    const beforeCountryCount = (db.query("SELECT COUNT(*) c FROM md_country").get() as { c: number }).c;
    const beforeAccountIds = (db.query("SELECT id FROM md_account ORDER BY id").all() as Array<{ id: string }>).map(
      (r) => r.id,
    );

    applySql(db, SQL);
    const currencyAfter = (db.query("SELECT COUNT(*) c FROM md_currency").get() as { c: number }).c;
    const unitAfter = (db.query("SELECT COUNT(*) c FROM md_unit").get() as { c: number }).c;
    const countryAfter = (db.query("SELECT COUNT(*) c FROM md_country").get() as { c: number }).c;

    applySql(db, ROLLBACK);

    // New objects gone.
    const remaining = db
      .query(
        "SELECT name FROM sqlite_master WHERE name IN ('fact_financial_statement','company_financial_source_link','company_financial_source_resolution_attempt','financial_source_fetch_attempt','financial_source_cache','vw_financial_statement_eligible','md_source_registry')",
      )
      .all() as unknown[];
    expect(remaining).toEqual([]);

    // Existing source rows untouched; new source rows deleted (not a LIKE wipe).
    const sourcesRolledBack = db.query("SELECT id, code, reliability_grade FROM md_source ORDER BY id").all() as Array<
      Record<string, unknown>
    >;
    expect(sourcesRolledBack).toEqual(beforeSources);
    expect(sourcesRolledBack.some((s) => s.id === "seed_src_dart")).toBe(true);
    for (const gone of [
      "seed_src_sec_edgar",
      "seed_src_companies_house",
      "seed_src_edinet",
      "seed_src_esef_bris",
      "seed_src_sedar_plus",
      "seed_src_asic",
      "seed_src_company_ir",
      "seed_src_aggregator",
    ]) {
      expect(db.query("SELECT 1 x FROM md_source WHERE id = ?").get(gone)).toBeNull();
    }

    // Shared S1 master-data seeds are NOT deleted by this rollback.
    expect((db.query("SELECT COUNT(*) c FROM md_currency").get() as { c: number }).c).toBe(currencyAfter);
    expect((db.query("SELECT COUNT(*) c FROM md_unit").get() as { c: number }).c).toBe(unitAfter);
    expect((db.query("SELECT COUNT(*) c FROM md_country").get() as { c: number }).c).toBe(countryAfter);
    expect(countryAfter).toBeGreaterThanOrEqual(beforeCountryCount);

    // Our two new accounts removed; existing accounts kept.
    const accountsRolledBack = (db.query("SELECT id FROM md_account ORDER BY id").all() as Array<{ id: string }>).map(
      (r) => r.id,
    );
    expect(accountsRolledBack).toEqual(beforeAccountIds);
    expect(
      db.query("SELECT 1 x FROM md_account WHERE ifrs_code = 'ifrs-full_CashAndCashEquivalents'").get(),
    ).toBeNull();

    // md_company columns removed; legacy row + fact_financial unchanged.
    const companyCols = (db.query("PRAGMA table_info(md_company)").all() as Array<{ name: string }>).map((c) => c.name);
    expect(companyCols).toEqual(["id", "dart_corp_code", "biz_reg_no", "lei", "name_ko", "name_en", "created_at"]);
    expect(snapshotFactFinancial(db)).toEqual(beforeFacts);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

    // Re-apply after rollback is clean (idempotent seeds with INSERT OR IGNORE).
    applySql(db, SQL);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    expect((db.query("SELECT COUNT(*) c FROM md_source_registry").get() as { c: number }).c).toBe(
      SOURCE_MANIFEST.length,
    );
    expect(
      (
        db.query("SELECT COUNT(*) c FROM md_source WHERE id IN ('seed_src_sec_edgar','seed_src_dart')").get() as {
          c: number;
        }
      ).c,
    ).toBe(2);
    expect((db.query("SELECT COUNT(*) c FROM md_currency").get() as { c: number }).c).toBe(currencyAfter);
    expect((db.query("SELECT COUNT(*) c FROM md_unit").get() as { c: number }).c).toBe(unitAfter);
    expect(snapshotFactFinancial(db)).toEqual(beforeFacts);
    db.close();
  });
});
