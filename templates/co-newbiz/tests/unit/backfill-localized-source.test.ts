// @version 1.0.0
/**
 * backfill-localized-source (ADR-0230 / design 2026-12-16-llm-output-locale
 * §7.7, §12 row 10): dry-run vs apply, manifest extraction + hashes (including
 * legacyProseFields), skip-existing/idempotency, backup + rollback manifest,
 * single audit entry, rollback, preconditions and CLI guards on temp SQLite DBs.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";
import { insertLocalizedRow } from "./helpers/localization-db.ts";
import { insertLocalizedSourceRows, sha256Hex } from "../../app/web-next/lib/localization/source-writes.ts";
import {
  AUDIT_ACTION_BACKFILL,
  AUDIT_ACTION_ROLLBACK,
  BACKFILL_CREATED_BY,
  BackfillPreconditionError,
  extractBackfillFields,
  parseArgs,
  runBackfillLocalizedSource,
  runRollbackLocalizedSourceBackfill,
} from "../../scripts/co-newbiz/backfill-localized-source.ts";

const ROOT = join(import.meta.dirname, "../..");
const NOW = "2026-12-16T00:00:00.000Z";

function createFixtureDb(db: Database): Database {
  db.run("CREATE TABLE app_user (id TEXT PRIMARY KEY NOT NULL, user_id TEXT)");
  db.run("CREATE TABLE market_sizing_analysis (id TEXT PRIMARY KEY NOT NULL)");
  const migration = readFileSync(join(ROOT, "db", "migrations", "0225_localized_content.sql"), "utf-8");
  for (const statement of splitSqlStatements(migration)) db.run(statement);
  db.run("CREATE TABLE market_sizing_version (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL)");
  db.run("CREATE TABLE opportunity_sketch_version (id TEXT PRIMARY KEY NOT NULL, sketch_json TEXT NOT NULL)");
  db.run("CREATE TABLE synergy_version (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL)");
  db.run("CREATE TABLE company_profile_version (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL)");
  db.run("CREATE TABLE brownfield_eval_draft_version (id TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL)");
  db.run(
    "CREATE TABLE audit_log (id TEXT PRIMARY KEY NOT NULL, actor_user_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL)",
  );
  db.run("INSERT INTO md_locale (code, status, synced_at) VALUES ('ko','active',?), ('en','active',?)", [NOW, NOW]);
  return db;
}

function memoryDb(): Database {
  const db = new Database(":memory:");
  db.run("PRAGMA foreign_keys = ON");
  return createFixtureDb(db);
}

function fileDb(path: string): Database {
  const db = new Database(path);
  db.run("PRAGMA foreign_keys = ON");
  return createFixtureDb(db);
}

function legacyPayload() {
  return {
    stepSummaries: [{ step: 1, summary: "시장 요약", pendingInputs: ["입력 필요"] }],
    matrix: {
      consistency: { tolerance: "같은 출처 단일 입력" },
      externalForecast: { note: "외부 전망 메모", gapAnalysis: "격차 분석" },
      chainDirection: { note: "가치사슬 설명" },
      limitations: ["한계 설명"],
      regions: [{ code: "china", adjustment: "기계 산출 설명" }],
      anchor: { sources: [{ note: "발췌 메모", methodology: "방법 메모" }] },
      competitive: { structure: "경쟁 구조", players: [{ note: "플레이어 설명" }] },
    },
  };
}

function newShapePayload() {
  return {
    stepSummaries: [{ step: 1, summary: "새 요약", pendingInputs: [] }],
    matrix: {
      competitive: {
        structure: { code: "payload.s1.competitive.structure_fallback", params: {} },
        players: [{ name: "P", note: { code: "payload.s1.competitive.player_note", params: { note: "새 플레이어" } } }],
      },
      limitations: ["새 한계"],
    },
    meta: { outputLocale: "ko" },
  };
}

function insertVersion(db: Database, id: string, payload: unknown): string {
  const text = JSON.stringify(payload);
  db.run("INSERT INTO market_sizing_version (id, payload) VALUES (?, ?)", [id, text]);
  return text;
}

function auditCount(db: Database, action: string): number {
  return (db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(action) as { n: number }).n;
}

test("reads opportunity sketch source fields from the real sketch_json column", () => {
  const db = memoryDb();
  db.run("INSERT INTO opportunity_sketch_version (id, sketch_json) VALUES (?, ?)", [
    "sketch-1",
    JSON.stringify({ keyRisks: ["시장 위험"] }),
  ]);
  const report = runBackfillLocalizedSource(db, { apply: false, now: NOW });
  expect(report.rows.some((row) => row.entity_id === "sketch-1" && row.field_path === "/keyRisks/0")).toBe(true);
  db.close();
});

function allRows(db: Database, entityId?: string) {
  return db
    .query(
      `SELECT id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
              source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at
       FROM localized_content ${entityId ? "WHERE entity_id = ?" : ""} ORDER BY entity_id, field_path`,
    )
    .all(...(entityId ? [entityId] : [])) as Array<Record<string, unknown>>;
}

let backupRoot: string;
beforeAll(() => {
  backupRoot = mkdtempSync(join(tmpdir(), "localized-source-backfill-"));
});
afterAll(() => {
  rmSync(backupRoot, { recursive: true, force: true });
});

describe("extractBackfillFields", () => {
  test("combines narrativeFields with legacyProseFields, deduplicates by path and never extracts ProseRefs", () => {
    const fields = extractBackfillFields("market_sizing_version", legacyPayload());
    const paths = fields.map((f) => f.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toContain("/stepSummaries/0/summary");
    expect(paths).toContain("/stepSummaries/0/pendingInputs/0");
    expect(paths).toContain("/matrix/consistency/tolerance");
    expect(paths).toContain("/matrix/externalForecast/note");
    expect(paths).toContain("/matrix/regions/0/adjustment");
    expect(paths).toContain("/matrix/anchor/sources/0/note");
    expect(paths).toContain("/matrix/anchor/sources/0/methodology");
    const tolerance = fields.find((f) => f.path === "/matrix/consistency/tolerance");
    expect(tolerance?.legacyProse).toBe(true);
    expect(fields.find((f) => f.path === "/stepSummaries/0/summary")?.legacyProse).toBe(false);
    // narrative path overlapping legacyProseFields is recorded once as narrative
    expect(fields.filter((f) => f.path === "/matrix/limitations/0")).toHaveLength(1);

    const newFields = extractBackfillFields("market_sizing_version", newShapePayload());
    expect(newFields.some((f) => f.text.startsWith("payload."))).toBe(false);
    expect(newFields.map((f) => f.path)).not.toContain("/matrix/competitive/structure");
  });
});

describe("backfill-localized-source core", () => {
  test("dry-run reports candidates and writes nothing; precondition fails clearly without migration or ko locale", () => {
    const db = memoryDb();
    insertVersion(db, "v-legacy", legacyPayload());
    insertVersion(db, "v-new", newShapePayload());
    insertLocalizedSourceRows(db, {
      entityType: "market_sizing_version",
      entityId: "v-new",
      payload: newShapePayload(),
      locale: "ko",
      createdBy: "test-source",
      createdAt: NOW,
    });
    const before = allRows(db).length;
    const report = runBackfillLocalizedSource(db, { apply: false, now: NOW });
    expect(report.mode).toBe("dry-run");
    expect(report.changed).toBe(0);
    expect(report.would_change).toBeGreaterThan(0);
    expect(report.counts.versions_total).toBe(2);
    expect(report.counts.versions_with_candidates).toBe(1);
    expect(report.counts.fields_legacy_prose_total).toBeGreaterThan(0);
    expect(report.counts.fields_existing_skipped).toBeGreaterThan(0);
    expect(report.rows.some((r) => r.entity_id === "v-legacy" && r.legacy_prose)).toBe(true);
    expect(report.rows.some((r) => r.entity_id === "v-new")).toBe(false);
    expect(allRows(db).length).toBe(before);
    expect(auditCount(db, AUDIT_ACTION_BACKFILL)).toBe(0);
    expect(report.backup_file).toBeNull();
    expect(report.manifest_file).toBeNull();
    db.close();

    const unmigrated = new Database(":memory:");
    expect(() => runBackfillLocalizedSource(unmigrated, { apply: false })).toThrow(BackfillPreconditionError);
    try {
      runBackfillLocalizedSource(unmigrated, { apply: false });
    } catch (err) {
      expect((err as Error).message).toContain("0225_localized_content.sql");
    }
    unmigrated.close();

    const noKo = memoryDb();
    noKo.run("DELETE FROM md_locale WHERE code = 'ko'");
    expect(() => runBackfillLocalizedSource(noKo, { apply: false })).toThrow(/sync-locales/);
    noKo.close();
  });

  test("skips a field whose current ko row exists and leaves an entity with another-locale source untouched", () => {
    const db = memoryDb();
    const payload = legacyPayload();
    insertVersion(db, "v-legacy", payload);
    insertLocalizedRow(db, {
      entityId: "v-legacy",
      fieldPath: "/stepSummaries/0/summary",
      locale: "ko",
      content: "시장 요약",
      isSource: 1,
      provenance: "generated",
      status: "fresh",
      sourceHash: sha256Hex("시장 요약"),
      createdBy: "existing",
      createdAt: NOW,
    });
    const allFields = extractBackfillFields("market_sizing_version", payload);
    const report = runBackfillLocalizedSource(db, { apply: false, now: NOW });
    expect(report.counts.fields_existing_skipped).toBe(1);
    expect(report.would_change).toBe(allFields.length - 1);
    expect(report.rows.some((r) => r.field_path === "/stepSummaries/0/summary")).toBe(false);

    // Post-PR-7 non-ko source row on an entity: never add a second (ko) source locale.
    insertVersion(db, "v-en", payload);
    insertLocalizedRow(db, {
      entityId: "v-en",
      fieldPath: "/stepSummaries/0/summary",
      locale: "en",
      content: "Market summary",
      isSource: 1,
      provenance: "generated",
      status: "fresh",
      sourceHash: sha256Hex("Market summary"),
      createdBy: "test-source",
      createdAt: NOW,
    });
    const report2 = runBackfillLocalizedSource(db, { apply: false, now: NOW });
    expect(report2.counts.fields_skipped_other_source_locale).toBe(allFields.length);
    expect(report2.rows.some((r) => r.entity_id === "v-en")).toBe(false);
    db.close();
  });

  test("apply inserts source rows with hashes/metadata, writes backup+manifest+one audit, is idempotent and rolls back", () => {
    const dbPath = join(backupRoot, "apply.sqlite");
    const db = fileDb(dbPath);
    const basePayload = JSON.stringify(legacyPayload());
    insertVersion(db, "v-legacy", legacyPayload());
    insertLocalizedSourceRows(db, {
      entityType: "market_sizing_version",
      entityId: "v-new",
      payload: newShapePayload(),
      locale: "ko",
      createdBy: "test-source",
      createdAt: NOW,
    });
    insertVersion(db, "v-new", newShapePayload());
    const preExistingRows = allRows(db).length;

    const first = runBackfillLocalizedSource(db, { apply: true, now: NOW, dbPath, backupDir: backupRoot });
    expect(first.mode).toBe("apply");
    expect(first.changed).toBeGreaterThan(0);
    expect(first.changed).toBe(first.would_change);
    expect(first.audits_written).toBe(1);
    expect(first.backup_file && existsSync(first.backup_file)).toBe(true);
    expect(first.manifest_file && existsSync(first.manifest_file)).toBe(true);
    expect(auditCount(db, AUDIT_ACTION_BACKFILL)).toBe(1);

    // payloads were never rewritten
    const storedPayload = (
      db.query("SELECT payload FROM market_sizing_version WHERE id = 'v-legacy'").get() as { payload: string }
    ).payload;
    expect(storedPayload).toBe(basePayload);

    const manifest = JSON.parse(readFileSync(first.manifest_file as string, "utf-8"));
    expect(manifest.script).toBe("backfill-localized-source.ts");
    expect(manifest.locale).toBe("ko");
    expect(manifest.created_by).toBe(BACKFILL_CREATED_BY);
    expect(manifest.rows).toHaveLength(first.changed);

    const inserted = allRows(db, "v-legacy");
    expect(inserted).toHaveLength(first.changed);
    expect(allRows(db).length).toBe(preExistingRows + first.changed);
    const byPath = new Map(inserted.map((r) => [r.field_path as string, r]));
    const summary = byPath.get("/stepSummaries/0/summary")!;
    expect(summary.content).toBe("시장 요약");
    expect(summary.is_source).toBe(1);
    expect(summary.locale).toBe("ko");
    expect(summary.provenance).toBe("generated");
    expect(summary.status).toBe("fresh");
    expect(summary.source_hash).toBe(sha256Hex("시장 요약"));
    expect(summary.content_hash).toBe(sha256Hex("시장 요약"));
    expect(summary.prompt_key).toBe("s1.sizing_summarize");
    expect(summary.llm_call_id).toBeNull();
    expect(summary.created_by).toBe(BACKFILL_CREATED_BY);
    expect(summary.created_at).toBe(NOW);
    expect(summary.superseded_at).toBeNull();
    expect(String(summary.id)).toHaveLength(26);
    const legacyRow = byPath.get("/matrix/consistency/tolerance")!;
    expect(legacyRow.content).toBe("같은 출처 단일 입력");
    expect(legacyRow.prompt_key).toBeNull();
    expect(legacyRow.source_hash).toBe(sha256Hex("같은 출처 단일 입력"));
    expect(manifest.rows.map((r: { id: string }) => r.id).sort()).toEqual(inserted.map((r) => String(r.id)).sort());

    // second apply: 0 candidates, no backup/manifest/audit
    const second = runBackfillLocalizedSource(db, { apply: true, now: NOW, dbPath, backupDir: backupRoot });
    expect(second.changed).toBe(0);
    expect(second.would_change).toBe(0);
    expect(second.backup_file).toBeNull();
    expect(second.manifest_file).toBeNull();
    expect(second.audits_written).toBe(0);
    expect(auditCount(db, AUDIT_ACTION_BACKFILL)).toBe(1);
    expect(allRows(db).length).toBe(preExistingRows + first.changed);

    // rollback dry-run reports without deleting
    const dry = runRollbackLocalizedSourceBackfill(db, first.manifest_file as string, {
      apply: false,
      dbPath,
      now: NOW,
    });
    expect(dry.mode).toBe("rollback-dry-run");
    expect(dry.would_change).toBe(first.changed);
    expect(allRows(db).length).toBe(preExistingRows + first.changed);

    // rollback apply deletes only backfill rows, keeps pre-existing rows, writes one audit
    const rolled = runRollbackLocalizedSourceBackfill(db, first.manifest_file as string, {
      apply: true,
      dbPath,
      now: NOW,
    });
    expect(rolled.mode).toBe("rollback-apply");
    expect(rolled.changed).toBe(first.changed);
    expect(rolled.audits_written).toBe(1);
    expect(allRows(db).length).toBe(preExistingRows);
    expect(allRows(db, "v-legacy")).toHaveLength(0);
    expect(auditCount(db, AUDIT_ACTION_ROLLBACK)).toBe(1);
    expect(auditCount(db, AUDIT_ACTION_BACKFILL)).toBe(1);

    // idempotent rollback and re-apply possible after rollback
    const again = runRollbackLocalizedSourceBackfill(db, first.manifest_file as string, {
      apply: true,
      dbPath,
      now: NOW,
    });
    expect(again.changed).toBe(0);
    expect(auditCount(db, AUDIT_ACTION_ROLLBACK)).toBe(1);
    const reapplied = runBackfillLocalizedSource(db, { apply: true, now: NOW, dbPath, backupDir: backupRoot });
    expect(reapplied.changed).toBe(first.changed);
    expect(auditCount(db, AUDIT_ACTION_BACKFILL)).toBe(2);
    db.close();
  });
});

describe("backfill-localized-source CLI", () => {
  const run = (args: string[]) =>
    Bun.spawnSync(["bun", join(ROOT, "scripts/co-newbiz/backfill-localized-source.ts"), ...args], {
      cwd: ROOT,
      env: { ...process.env },
    });

  test("parseArgs handles modes and rejects malformed flags", () => {
    expect(parseArgs(["--dry-run", "--json", "--db-path", "/tmp/a.sqlite", "--backup-dir", "/tmp/b"])).toEqual({
      apply: false,
      json: true,
      dbPath: "/tmp/a.sqlite",
      backupDir: "/tmp/b",
    });
    expect(parseArgs(["--apply", "--rollback", "m.json"]).rollbackManifest).toBe("m.json");
    expect(() => parseArgs(["--db-path"])).toThrow("--db-path requires a path");
    expect(() => parseArgs(["--backup-dir"])).toThrow("--backup-dir requires a path");
    expect(() => parseArgs(["--rollback"])).toThrow("--rollback requires a manifest path");
    expect(() => parseArgs(["--entity"])).toThrow("--entity requires a manifest entity type");
    expect(() => parseArgs(["--nope"])).toThrow("unknown argument");
  });

  test("--apply requires explicit db-path and backup-dir and touches nothing", () => {
    const noBoth = run(["--apply"]);
    expect(noBoth.exitCode).not.toBe(0);
    expect(noBoth.stderr.toString()).toContain("--apply requires explicit --db-path and --backup-dir");
    const noBackup = run(["--apply", "--db-path", "/tmp/never-opened-msv.sqlite"]);
    expect(noBackup.exitCode).not.toBe(0);
    expect(noBackup.stderr.toString()).toContain("--apply requires explicit --backup-dir");
    const noDb = run(["--apply", "--backup-dir", "/tmp/never-used-msv-backups"]);
    expect(noDb.exitCode).not.toBe(0);
    expect(noDb.stderr.toString()).toContain("--apply requires explicit --db-path");
    expect(existsSync("/tmp/never-opened-msv.sqlite")).toBe(false);
    expect(existsSync("/tmp/never-used-msv-backups")).toBe(false);
  });

  test("--help prints usage and dry-run source message says no backup was taken", () => {
    const help = run(["--help"]);
    expect(help.exitCode).toBe(0);
    expect(help.stdout.toString()).toContain("backfill-localized-source.ts");
    const src = readFileSync(join(ROOT, "scripts/co-newbiz/backfill-localized-source.ts"), "utf-8");
    expect(src).toContain("no rows were written");
  });
});
