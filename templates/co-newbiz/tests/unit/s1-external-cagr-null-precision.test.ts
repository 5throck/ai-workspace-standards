// @version 1.0.0
// biome-ignore-all lint/suspicious/noExplicitAny: test-only reads of route/stored payloads
/**
 * S1 external reference CAGR: NULL instead of the 0 sentinel, implied-CAGR flag,
 * 2-decimal precision, backfill and the compact consensus block
 * (design 2026-12-15-s1-external-cagr-null-precision-design, ADR-0228).
 *   1. Migration 0224 — external_cagr_pct nullable, rows/FK/index preserved,
 *      reversible metadata + rollback SQL.
 *   2. Storage + validator — omitted/0 CAGR → NULL, 7.73 stays 7.73.
 *   3. effectiveReferenceCagr / deriveReferenceView — stated | implied | none.
 *   4. Backfill script — dry-run counts, apply, idempotent, user rows untouched,
 *      rollback manifest.
 *   5. UI — ReferenceChip (stated / implied / not stated, ko + en, linked label)
 *      and ConsensusCaveat (kinds + legacy note).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";
import {
  appendExternalReference,
  deriveReferenceView,
  effectiveReferenceCagr,
  roundCagrPct,
  validateExternalReferenceInput,
} from "../../app/web-next/lib/market-calibration.ts";
import {
  AUDIT_ACTION_BACKFILL,
  AUDIT_ACTION_ROLLBACK,
  runBackfillExternalCagrNull,
  runRollbackExternalCagrBackfill,
  BackfillPreconditionError,
} from "../../scripts/co-newbiz/backfill-external-cagr-null.ts";

const ROOT = join(import.meta.dirname, "../..");
const DIR = join(ROOT, "db", "migrations");
const ALL = readdirSync(DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const FILE = "0224_external_reference_cagr_nullable.sql";
const SQL = readFileSync(join(DIR, FILE), "utf-8");
const NOW = "2026-12-15T00:00:00.000Z";

const runSql = (db: Database, sql: string) => {
  for (const s of splitSqlStatements(sql)) db.run(s);
};
const applyFile = (db: Database, f: string) => {
  const sql = readFileSync(join(DIR, f), "utf-8");
  if (sql.startsWith("-- @notransaction")) {
    runSql(db, sql);
    db.run("PRAGMA foreign_keys = ON");
  } else {
    db.transaction(() => runSql(db, sql))();
  }
};
function migratedDb(until = "9999"): Database {
  const db = new Database(":memory:");
  db.run("PRAGMA foreign_keys = ON");
  db.run(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
  );
  for (const f of ALL) {
    if (f > until) break;
    applyFile(db, f);
  }
  return db;
}
const rollbackSql = (): string => {
  const start = SQL.indexOf("-- ROLLBACK-SQL-BEGIN");
  const end = SQL.indexOf("-- ROLLBACK-SQL-END");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return SQL.slice(start, end)
    .split("\n")
    .slice(1)
    .map((l) => l.replace(/^--\s?/, ""))
    .join("\n");
};
const cagrCol = (db: Database) =>
  (db.query("PRAGMA table_info(market_external_reference)").all() as Array<{ name: string; notnull: number }>).find(
    (c) => c.name === "external_cagr_pct",
  );

let ksicSeq = 0;
const seedIndustry = (db: Database, id: string) =>
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    id,
    `9${String(1000 + ksicSeq++)}`,
    `산업-${id}`,
    `industry-${id}`,
    NOW,
  ]);

const insertRaw = (
  db: Database,
  r: {
    id: string;
    industry: string;
    cagr: number | null;
    capturedFrom: "user" | "web_research" | "llm_prior";
    version?: number;
    ext?: number | null;
    baseYear?: number | null;
    baseSize?: number | null;
    target?: number;
    supersededAt?: string | null;
  },
) =>
  db.run(
    `INSERT INTO market_external_reference (id, industry_id, version_no, source_label, source_url, target_year, external_cagr_pct, external_size_b, captured_from, created_by, created_at, superseded_at, market_geography, base_year, base_size_b)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      r.id,
      r.industry,
      r.version ?? 1,
      `src-${r.id}`,
      null,
      r.target ?? 2035,
      r.cagr,
      r.ext ?? null,
      r.capturedFrom,
      "test",
      NOW,
      r.supersededAt ?? null,
      "global",
      r.baseYear ?? null,
      r.baseSize ?? null,
    ],
  );

describe("migration 0224 — external_cagr_pct nullable (ADR-0014, ADR-0228 D-1)", () => {
  test("reversible metadata, rollback block, pre/post hooks, no wall clock", () => {
    expect(SQL.startsWith("-- @notransaction")).toBe(true);
    expect(SQL).toContain("-- @version 1.0.0");
    expect(SQL).toContain("@reversible: true");
    expect(SQL).toContain("-- ROLLBACK-SQL-BEGIN");
    expect(SQL).toContain("-- ROLLBACK-SQL-END");
    expect(SQL).toContain("Pre-hook");
    expect(SQL).toContain("Post-hook");
    expect(SQL).not.toMatch(/datetime\(|CURRENT_TIMESTAMP|strftime\(/i);
    expect(rollbackSql()).toContain("COALESCE(external_cagr_pct, 0)");
  });

  test("the rebuild runs inside BEGIN IMMEDIATE … foreign_key_check … COMMIT between the FK pragmas (concurrent S1 writers)", () => {
    const stmts = splitSqlStatements(SQL).map((s) =>
      s
        .replace(/--[^\n]*/g, "")
        .trim()
        .replace(/\s+/g, " "),
    );
    const at = (re: RegExp) => stmts.findIndex((s) => re.test(s));
    const off = at(/^PRAGMA foreign_keys = OFF$/);
    const begin = at(/^BEGIN IMMEDIATE$/);
    const drop = at(/^DROP TABLE market_external_reference$/);
    const check = at(/^PRAGMA foreign_key_check$/);
    const commit = at(/^COMMIT$/);
    const on = at(/^PRAGMA foreign_keys = ON$/);
    expect(off).toBe(0);
    expect(begin).toBe(off + 1);
    expect(drop).toBeGreaterThan(begin);
    expect(check).toBeGreaterThan(drop);
    expect(commit).toBe(check + 1);
    expect(on).toBe(stmts.length - 1);
    expect(on).toBe(commit + 1);
  });

  test("drops NOT NULL, keeps every row, the self-FK, the industry FK and the index", () => {
    const db = migratedDb("0223");
    expect(cagrCol(db)?.notnull).toBe(1);
    seedIndustry(db, "ind-1");
    insertRaw(db, { id: "mer-a", industry: "ind-1", cagr: 8.5, capturedFrom: "user", ext: 12 });
    insertRaw(db, { id: "mer-b", industry: "ind-1", cagr: 0, capturedFrom: "web_research", version: 2 });
    db.run("UPDATE market_external_reference SET superseded_at = ?, superseded_by = ? WHERE id = ?", [
      NOW,
      "mer-b",
      "mer-a",
    ]);
    const before = db.query("SELECT * FROM market_external_reference ORDER BY id").all();

    applyFile(db, FILE);

    expect(cagrCol(db)?.notnull).toBe(0);
    expect(db.query("SELECT * FROM market_external_reference ORDER BY id").all()).toEqual(before);
    const fks = (db.query("PRAGMA foreign_key_list(market_external_reference)").all() as Array<{ table: string }>).map(
      (f) => f.table,
    );
    expect(fks.sort()).toEqual(["market_external_reference", "md_industry"]);
    expect(
      db
        .query("SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_market_external_reference_industry'")
        .get(),
    ).toBeTruthy();
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    // NULL is now accepted; the captured_from CHECK is still enforced.
    insertRaw(db, { id: "mer-null", industry: "ind-1", cagr: null, capturedFrom: "web_research", version: 3 });
    expect(() =>
      insertRaw(db, { id: "mer-bad", industry: "ind-1", cagr: null, capturedFrom: "x" as never, version: 4 }),
    ).toThrow();
  });

  test("the rollback SQL restores NOT NULL and maps NULL back to 0 without losing rows", () => {
    const db = migratedDb();
    seedIndustry(db, "ind-1");
    insertRaw(db, { id: "mer-n", industry: "ind-1", cagr: null, capturedFrom: "web_research" });
    insertRaw(db, { id: "mer-v", industry: "ind-1", cagr: 7.73, capturedFrom: "user", version: 2 });
    runSql(db, rollbackSql());
    db.run("PRAGMA foreign_keys = ON");
    expect(cagrCol(db)?.notnull).toBe(1);
    const rows = db.query("SELECT id, external_cagr_pct FROM market_external_reference ORDER BY id").all();
    expect(rows).toEqual([
      { id: "mer-n", external_cagr_pct: 0 },
      { id: "mer-v", external_cagr_pct: 7.73 },
    ]);
  });
});

describe("storage and validator — NULL for 'not stated', two decimals (D-1, D-3)", () => {
  test("validator: omitted / 0 CAGR with a size → NULL; 7.725 → 7.73; neither → size_or_cagr_required", () => {
    const base = { source_label: "src", market_geography: "global", target_year: 2035 };
    const sizeOnly = validateExternalReferenceInput({ ...base, external_size_b: 594.97 });
    expect(sizeOnly.ok && sizeOnly.value.external_cagr_pct).toBeNull();
    const zero = validateExternalReferenceInput({
      ...base,
      external_cagr_pct: 0,
      base_size_b: 304.73,
      base_year: 2026,
      external_size_b: 594.97,
    });
    expect(zero.ok && zero.value.external_cagr_pct).toBeNull();
    const precise = validateExternalReferenceInput({ ...base, external_cagr_pct: 7.725 });
    expect(precise.ok && precise.value.external_cagr_pct).toBe(7.73);
    const none = validateExternalReferenceInput({ ...base });
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.code).toBe("size_or_cagr_required");
    expect(roundCagrPct(7.7349)).toBe(7.73);
  });

  test("appendExternalReference stores NULL (never 0) and keeps 2 decimals", () => {
    const db = migratedDb();
    seedIndustry(db, "ind-1");
    const nullRef = appendExternalReference(db, {
      industry_id: "ind-1",
      source_label: "pipeline",
      target_year: 2035,
      external_cagr_pct: null,
      external_size_b: 594.97,
      base_year: 2026,
      base_size_b: 304.73,
      market_geography: "global",
      captured_from: "web_research",
      created_by: "market-sizing-pipeline",
    });
    expect(nullRef.external_cagr_pct).toBeNull();
    // a legacy caller still passing the 0 sentinel is normalised to NULL too
    const zeroRef = appendExternalReference(db, {
      industry_id: "ind-1",
      source_label: "pipeline-2",
      target_year: 2035,
      external_cagr_pct: 0,
      external_size_b: 594.97,
      market_geography: "global",
      captured_from: "web_research",
      created_by: "market-sizing-pipeline",
    });
    expect(zeroRef.external_cagr_pct).toBeNull();
    const precise = appendExternalReference(db, {
      industry_id: "ind-1",
      source_label: "stated",
      target_year: 2035,
      external_cagr_pct: 7.73,
      captured_from: "web_research",
      created_by: "market-sizing-pipeline",
    });
    expect(precise.external_cagr_pct).toBe(7.73);
  });
});

describe("effectiveReferenceCagr / deriveReferenceView — stated | implied | none (D-2)", () => {
  const sizes = { base_year: 2026, base_size_b: 304.73, external_size_b: 594.97, target_year: 2035 };

  test("stated wins; implied is derived from sizes and rounded to 2 decimals; none otherwise", () => {
    expect(effectiveReferenceCagr({ external_cagr_pct: 7.73, ...sizes })).toEqual({ cagrPct: 7.73, basis: "stated" });
    const implied = effectiveReferenceCagr({ external_cagr_pct: null, ...sizes });
    expect(implied.basis).toBe("implied");
    expect(implied.cagrPct).toBe(7.72);
    // legacy 0 sentinel on a user row is not a stated value either
    expect(effectiveReferenceCagr({ external_cagr_pct: 0, ...sizes }).basis).toBe("implied");
    expect(effectiveReferenceCagr({ external_cagr_pct: null, target_year: 2035 })).toEqual({
      cagrPct: null,
      basis: "none",
    });
    expect(effectiveReferenceCagr({ external_cagr_pct: null, ...sizes, target_year: 2026 }).basis).toBe("none");
    expect(effectiveReferenceCagr({ external_cagr_pct: null, ...sizes, external_size_b: null }).basis).toBe("none");
  });

  test("the view flags the basis, never reports an implied value as stated, and a NULL CAGR is not 'incoherent'", () => {
    const row = {
      id: "mer-x",
      industry_id: "ind-1",
      version_no: 1,
      source_label: "src",
      source_url: null,
      target_year: 2035,
      external_cagr_pct: null,
      external_size_b: 594.97,
      captured_from: "web_research" as const,
      created_by: "t",
      created_at: NOW,
      superseded_at: null,
      superseded_by: null,
      market_geography: "global" as const,
      base_year: 2026,
      base_size_b: 304.73,
    };
    const view = deriveReferenceView(row);
    expect(view.external_cagr_pct).toBeNull();
    expect(view.cagr_basis).toBe("implied");
    expect(view.effective_cagr_pct).toBe(7.72);
    // 0 stated vs 7.7 implied used to trip reference_incoherent (gap > 1.5pp); NULL is not comparable.
    expect(view.reason).toBeUndefined();
    expect(view.primaryEligible).toBe(true);
    const legacyZero = deriveReferenceView({ ...row, external_cagr_pct: 0 });
    expect(legacyZero.reason).toBe("reference_incoherent");
    const none = deriveReferenceView({ ...row, external_size_b: null, base_size_b: null, base_year: null });
    expect(none.cagr_basis).toBe("none");
    expect(none.effective_cagr_pct).toBeNull();
  });
});

describe("backfill script (D-4)", () => {
  const seed = (db: Database) => {
    seedIndustry(db, "ind-1");
    seedIndustry(db, "ind-2");
    // 3 pipeline rows with the 0 sentinel (1 superseded, 1 with sizes → implied available), 1 llm_prior 0
    insertRaw(db, {
      id: "w-impl",
      industry: "ind-1",
      cagr: 0,
      capturedFrom: "web_research",
      ext: 594.97,
      baseYear: 2026,
      baseSize: 304.73,
      version: 1,
    });
    insertRaw(db, {
      id: "w-none",
      industry: "ind-1",
      cagr: 0,
      capturedFrom: "web_research",
      ext: 12,
      version: 2,
      supersededAt: NOW,
    });
    insertRaw(db, { id: "l-zero", industry: "ind-2", cagr: 0, capturedFrom: "llm_prior", version: 1 });
    // rows that must be left alone
    insertRaw(db, { id: "w-real", industry: "ind-2", cagr: 7.73, capturedFrom: "web_research", version: 2 });
    insertRaw(db, { id: "u-zero", industry: "ind-2", cagr: 0, capturedFrom: "user", ext: 50, version: 3 });
    insertRaw(db, { id: "u-real", industry: "ind-2", cagr: 8.5, capturedFrom: "user", version: 4 });
    insertRaw(db, { id: "w-null", industry: "ind-1", cagr: null, capturedFrom: "web_research", version: 3 });
  };
  const col = (db: Database, id: string) =>
    (
      db.query("SELECT external_cagr_pct AS c FROM market_external_reference WHERE id = ?").get(id) as {
        c: number | null;
      }
    ).c;

  let backupDir: string;
  beforeAll(() => {
    backupDir = mkdtempSync(join(tmpdir(), "cagr-backfill-"));
  });
  afterAll(() => rmSync(backupDir, { recursive: true, force: true }));

  test("refuses to run before migration 0224", () => {
    const db = migratedDb("0223");
    expect(() => runBackfillExternalCagrNull(db, { apply: false })).toThrow(BackfillPreconditionError);
  });

  test("dry-run reports counts and writes nothing", () => {
    const db = migratedDb();
    seed(db);
    const report = runBackfillExternalCagrNull(db, { apply: false, now: NOW });
    expect(report.mode).toBe("dry-run");
    expect(report.changed).toBe(0);
    expect(report.would_change).toBe(3);
    expect(report.counts.candidates_active).toBe(2);
    expect(report.counts.candidates_superseded).toBe(1);
    expect(report.counts.implied_available).toBe(1);
    expect(report.counts.no_cagr_basis).toBe(2);
    expect(report.counts.user_rows_total).toBe(2);
    expect(col(db, "w-impl")).toBe(0);
    expect(db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(AUDIT_ACTION_BACKFILL)).toEqual({
      n: 0,
    });
  });

  test("apply nulls only non-user zero rows, leaves user/real/null rows untouched, records manifest + one audit, and is idempotent", () => {
    const dbPath = join(backupDir, "apply.sqlite");
    const file = new Database(dbPath);
    file.run("PRAGMA foreign_keys = ON");
    file.run(
      "CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
    );
    for (const f of ALL) applyFile(file, f);
    seed(file);
    file.close();
    // A plain handle (not the shared getDb singleton) so this file never closes another suite's connection;
    // runBackup opens its own connection to the same file.
    const db = new Database(dbPath);
    db.run("PRAGMA foreign_keys = ON");

    const first = runBackfillExternalCagrNull(db, { apply: true, now: NOW, dbPath, backupDir });
    expect(first.changed).toBe(3);
    expect(first.audits_written).toBe(1);
    expect(first.backup_file && existsSync(first.backup_file)).toBe(true);
    expect(first.manifest_file && existsSync(first.manifest_file)).toBe(true);
    const manifest = JSON.parse(readFileSync(first.manifest_file as string, "utf-8"));
    expect(manifest.rows.map((r: any) => r.id).sort()).toEqual(["l-zero", "w-impl", "w-none"]);
    expect(manifest.rows.every((r: any) => r.prior_external_cagr_pct === 0)).toBe(true);

    for (const id of ["w-impl", "w-none", "l-zero", "w-null"]) expect(col(db, id)).toBeNull();
    expect(col(db, "w-real")).toBe(7.73);
    // captured_from='user' rows are never touched — not even the legacy 0 one
    expect(col(db, "u-zero")).toBe(0);
    expect(col(db, "u-real")).toBe(8.5);
    // the implied value is NOT written as a stated CAGR
    expect(col(db, "w-impl")).toBeNull();
    expect(
      deriveReferenceView(db.query("SELECT * FROM market_external_reference WHERE id='w-impl'").get() as any)
        .cagr_basis,
    ).toBe("implied");
    expect(db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(AUDIT_ACTION_BACKFILL)).toEqual({
      n: 1,
    });
    expect(db.query("SELECT COUNT(*) AS n FROM market_external_reference").get()).toEqual({ n: 7 });

    const second = runBackfillExternalCagrNull(db, { apply: true, now: NOW, dbPath, backupDir });
    expect(second.changed).toBe(0);
    expect(second.would_change).toBe(0);
    expect(second.backup_file).toBeNull();
    expect(second.manifest_file).toBeNull();
    expect(db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(AUDIT_ACTION_BACKFILL)).toEqual({
      n: 1,
    });

    // rollback: dry-run reports, apply restores the recorded 0 values, second apply is a no-op
    const dry = runRollbackExternalCagrBackfill(db, first.manifest_file as string, { apply: false, dbPath });
    expect(dry.would_change).toBe(3);
    expect(col(db, "w-impl")).toBeNull();
    const rolled = runRollbackExternalCagrBackfill(db, first.manifest_file as string, {
      apply: true,
      dbPath,
      now: NOW,
    });
    expect(rolled.changed).toBe(3);
    for (const id of ["w-impl", "w-none", "l-zero"]) expect(col(db, id)).toBe(0);
    expect(col(db, "w-null")).toBeNull();
    expect(db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(AUDIT_ACTION_ROLLBACK)).toEqual({
      n: 1,
    });
    expect(runRollbackExternalCagrBackfill(db, first.manifest_file as string, { apply: true, dbPath }).changed).toBe(0);
    db.close();
  });
});

describe("backfill CLI — explicit targets for writes (DBA review)", () => {
  const run = (args: string[]) =>
    Bun.spawnSync(["bun", join(ROOT, "scripts/co-newbiz/backfill-external-cagr-null.ts"), ...args], {
      cwd: ROOT,
      env: { ...process.env },
    });
  const err = (r: ReturnType<typeof run>) => r.stderr.toString();

  test("--apply without --db-path and/or --backup-dir exits non-zero with a clear message and touches nothing", () => {
    const noBoth = run(["--apply"]);
    expect(noBoth.exitCode).not.toBe(0);
    expect(err(noBoth)).toContain("--apply requires explicit --db-path and --backup-dir");
    const noBackup = run(["--apply", "--db-path", "/tmp/never-opened.sqlite"]);
    expect(noBackup.exitCode).not.toBe(0);
    expect(err(noBackup)).toContain("--apply requires explicit --backup-dir");
    const noDb = run(["--apply", "--backup-dir", "/tmp/never-used-backups"]);
    expect(noDb.exitCode).not.toBe(0);
    expect(err(noDb)).toContain("--apply requires explicit --db-path");
    const rollback = run(["--rollback", "/tmp/m.json", "--apply"]);
    expect(rollback.exitCode).not.toBe(0);
    expect(err(rollback)).toContain("--apply requires explicit --db-path and --backup-dir");
    expect(existsSync("/tmp/never-opened.sqlite")).toBe(false);
    expect(existsSync("/tmp/never-used-backups")).toBe(false);
  });

  test("the dry-run messages never claim a backup was taken, and the rollback dry-run says none is", () => {
    const src = readFileSync(join(ROOT, "scripts/co-newbiz/backfill-external-cagr-null.ts"), "utf-8");
    expect(src).toContain('report.mode === "rollback-dry-run"');
    expect(src).toContain("no new backup is taken for a rollback");
    expect(src).toContain("opts.backupDir = resolve(opts.backupDir as string)");
  });
});

describe("UI — compact consensus block (D-2, D-5)", () => {
  const WEB = "../../app/web-next";
  let render: (el: unknown, locale?: "ko" | "en") => string;
  let createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
  let ReferenceChip: unknown;
  let ConsensusCaveat: unknown;

  beforeAll(async () => {
    const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
      renderToStaticMarkup: (el: unknown) => string;
    };
    ({ createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
      createElement: typeof createElement;
    });
    const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
      NextIntlClientProvider: unknown;
    };
    const ko = (await import(`${WEB}/locales/ko.json`)).default as Record<string, unknown>;
    const en = (await import(`${WEB}/locales/en.json`)).default as Record<string, unknown>;
    ({ ReferenceChip, ConsensusCaveat } = (await import(
      `${WEB}/components/stages/market/GrowthBannerViews.tsx`
    )) as any);
    render = (el, locale = "ko") =>
      renderToStaticMarkup(
        createElement(
          NextIntlClientProvider,
          { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
          el,
        ),
      );
  });

  const chipProps = (cagr: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
    sourceLabel: "Hydrogen Market",
    sourceUrl: "https://www.precedenceresearch.com/hydrogen-market",
    targetYear: 2035,
    capturedFrom: "web_research",
    createdAt: "2026-12-15T09:12:40.862Z",
    cagr,
    ...over,
  });

  test("stated CAGR renders at two decimals (7.73%), label is a link, no bare URL line", () => {
    const html = render(
      createElement(
        ReferenceChip,
        chipProps({ external_cagr_pct: 7.73, effective_cagr_pct: 7.73, cagr_basis: "stated" }),
      ),
    );
    expect(html).toContain("CAGR 7.73%");
    expect(html).not.toContain("7.70%");
    expect(html).toContain('<a href="https://www.precedenceresearch.com/hydrogen-market"');
    expect(html).toContain(">Hydrogen Market</a>");
    // the URL text itself is no longer printed a second time
    expect(html.split("https://www.precedenceresearch.com/hydrogen-market").length - 1).toBe(1);
    expect(html).toContain("탑다운 컨센서스 참조");
    expect(html).toContain("기록 2026-12-15");
  });

  test("implied CAGR is tagged as computed (산출값 / computed)", () => {
    const props = chipProps({ external_cagr_pct: null, effective_cagr_pct: 7.72, cagr_basis: "implied" });
    expect(render(createElement(ReferenceChip, props))).toContain("CAGR 7.72% (산출값)");
    expect(render(createElement(ReferenceChip, props), "en")).toContain("CAGR 7.72% (computed)");
  });

  test("no CAGR basis renders 미기재 / not stated, never 0.00%", () => {
    const props = chipProps({ external_cagr_pct: null, effective_cagr_pct: null, cagr_basis: "none" });
    const ko = render(createElement(ReferenceChip, props));
    expect(ko).toContain("CAGR 미기재");
    expect(ko).not.toContain("0.00%");
    expect(render(createElement(ReferenceChip, props), "en")).toContain("CAGR not stated");
  });

  test("an older server without the additive fields: positive stored CAGR is stated, 0/null is not stated", () => {
    expect(render(createElement(ReferenceChip, chipProps({ external_cagr_pct: 8.5 })))).toContain("CAGR 8.50%");
    expect(render(createElement(ReferenceChip, chipProps({ external_cagr_pct: 0 })))).toContain("CAGR 미기재");
  });

  test("the chip without a URL renders the label as plain text", () => {
    const html = render(createElement(ReferenceChip, chipProps({ cagr_basis: "none" }, { sourceUrl: null })));
    expect(html).toContain("Hydrogen Market");
    expect(html).not.toContain("<a ");
  });

  test("ConsensusCaveat: kinds render short catalog caveats that do not restate source or CAGR; legacy keeps the stored note", () => {
    const legacyNote =
      "탑다운 컨센서스는 primary 출처(X)의 발표 CAGR — 같은 출처 단일 입력. 내부 정합성 확인으로만 사용(독립 검증 아님).";
    const same = render(createElement(ConsensusCaveat, { kind: "same_source", legacyNote }));
    expect(same).toContain("같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)");
    expect(same).not.toContain("primary 출처");
    expect(render(createElement(ConsensusCaveat, { kind: "same_source", legacyNote }), "en")).toContain(
      "Single input from the same source",
    );
    expect(render(createElement(ConsensusCaveat, { kind: "unverified_extract", legacyNote }))).toContain("웹 발췌 값");
    expect(render(createElement(ConsensusCaveat, { kind: "llm_prior", legacyNote }))).toContain("LLM 지식 기반 추정");
    expect(render(createElement(ConsensusCaveat, { kind: "not_entered", legacyNote }))).toContain(
      "탑다운 컨센서스 미입력",
    );
    // versions stored before ADR-0228 carry no kind: their note renders unchanged
    expect(render(createElement(ConsensusCaveat, { kind: undefined, legacyNote }))).toContain(legacyNote);
  });

  test("the tab renders the chip first and the caveat second for versions with a toleranceKind (source assertion)", () => {
    const src = readFileSync(join(ROOT, "app/web-next/components/stages/market/SizingGrowthTabs.tsx"), "utf-8").replace(
      /\s+/g,
      " ",
    );
    expect(src).toContain(
      "matrix.consistency.toleranceKind ? ( <> {chip} <ConsensusCaveat kind={matrix.consistency.toleranceKind}",
    );
    expect(src).toContain("<ConsensusCaveat kind={undefined} legacyNote={matrix.consistency.tolerance} /> {chip}");
  });
});

describe("pipeline source pins (D-1, D-3)", () => {
  const src = readFileSync(join(ROOT, "app/web-next/lib/market-sizing-pipeline.ts"), "utf-8");
  test("the auto-save never writes the 0 sentinel and uses 2-decimal rounding", () => {
    expect(src).toContain("roundCagrPct(externalCagrFrac * 100) : null");
    expect(src).not.toMatch(/external_cagr_pct:\s*externalCagrFrac\s*\?[^\n]*:\s*0,/);
    expect(src).not.toContain("Math.round(topDownFrac * 1000) / 10");
    expect(src).not.toContain("Math.round(ref.external_cagr_pct * 10) / 10");
  });
});
