// @version 1.0.0
/**
 * sync-locales — md_locale mirror of the locale registry SSOT (ADR-0230,
 * design 2026-12-16-llm-output-locale §7.4). Covers registry equality, the
 * preview/active/retired status lifecycle (retired never deleted; FK history
 * preserved), idempotency, dry-run, validation failures and the CLI.
 */
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";
import {
  LOCALES_JSON_PATH,
  loadLocaleRegistryEntryList,
  syncLocales,
  type LocaleRegistrySyncEntry,
} from "../../scripts/co-newbiz/sync-locales.ts";

const MIGRATION_SQL = readFileSync(
  join(import.meta.dirname, "..", "..", "db", "migrations", "0225_localized_content.sql"),
  "utf-8",
);
const NOW = "2026-12-16T00:00:00.000Z";
const LATER = "2026-12-16T01:00:00.000Z";

function freshDb(): Database {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.run("CREATE TABLE app_user (id TEXT PRIMARY KEY NOT NULL, user_id TEXT)");
  db.run("CREATE TABLE market_sizing_analysis (id TEXT PRIMARY KEY NOT NULL)");
  for (const statement of splitSqlStatements(MIGRATION_SQL)) db.run(statement);
  return db;
}

function rows(db: Database) {
  return db.query("SELECT code, status, synced_at FROM md_locale ORDER BY code").all() as Array<{
    code: string;
    status: string;
    synced_at: string;
  }>;
}

describe("sync-locales", () => {
  test("mirrors app/web-next/i18n/locales.json into md_locale and is idempotent", () => {
    const db = freshDb();
    const registry = loadLocaleRegistryEntryList(LOCALES_JSON_PATH);
    const first = syncLocales(db, { now: NOW });
    expect(first.dryRun).toBe(false);
    expect(first.inserted).toEqual(registry.map((entry) => entry.code).sort());
    expect(first.statusUpdated).toEqual([]);
    expect(first.retired).toEqual([]);
    expect(rows(db)).toEqual(
      registry
        .map((entry) => ({ code: entry.code, status: entry.status, synced_at: NOW }))
        .sort((a, b) => a.code.localeCompare(b.code)),
    );

    const second = syncLocales(db, { now: NOW });
    expect(second.inserted).toEqual([]);
    expect(second.statusUpdated).toEqual([]);
    expect(second.retired).toEqual([]);
    expect(second.unchanged).toEqual(registry.map((entry) => entry.code).sort());
    expect(rows(db)).toEqual(
      registry
        .map((entry) => ({ code: entry.code, status: entry.status, synced_at: NOW }))
        .sort((a, b) => a.code.localeCompare(b.code)),
    );
  });

  test("adds a third locale as data, retires a missing locale without deleting it, preserves FK history", () => {
    const db = freshDb();
    syncLocales(db, {
      registry: [
        { code: "ko", status: "active" },
        { code: "en", status: "active" },
        { code: "ja", status: "preview" },
      ],
      now: NOW,
    });

    // History row referencing en must stay readable after en leaves the registry.
    db.run(
      `INSERT INTO localized_content
        (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
         source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at)
       VALUES ('lc-en-1', 'market_sizing_version', 'v1', '/marketDefinition/narrative', 'en', 'English text',
               0, 'machine_translated', 'fresh', 'sha-src', 'sha-en', 'i18n.localize_fields', 'call-1', 'user:alice', ?)`,
      [NOW],
    );

    const nextRegistry: LocaleRegistrySyncEntry[] = [
      { code: "ko", status: "active" },
      { code: "ja", status: "preview" },
      { code: "fr", status: "preview" },
    ];
    const next = syncLocales(db, { registry: nextRegistry, now: LATER });
    expect(next.inserted).toEqual(["fr"]);
    expect(next.statusUpdated).toEqual([]);
    expect(next.retired).toEqual(["en"]);
    expect(rows(db)).toEqual([
      { code: "en", status: "retired", synced_at: LATER },
      { code: "fr", status: "preview", synced_at: LATER },
      { code: "ja", status: "preview", synced_at: LATER },
      { code: "ko", status: "active", synced_at: LATER },
    ]);
    // Retired, not deleted: the referencing localized_content row is still valid.
    expect(db.query("SELECT COUNT(*) AS c FROM md_locale").get()).toEqual({ c: 4 });
    expect(db.query("SELECT locale, content FROM localized_content WHERE id='lc-en-1'").get()).toEqual({
      locale: "en",
      content: "English text",
    });
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);

    // A second sync with the same registry does not retire again or touch the already-retired row.
    const repeat = syncLocales(db, { registry: nextRegistry, now: LATER });
    expect(repeat.inserted).toEqual([]);
    expect(repeat.retired).toEqual([]);
    expect(rows(db)).toEqual([
      { code: "en", status: "retired", synced_at: LATER },
      { code: "fr", status: "preview", synced_at: LATER },
      { code: "ja", status: "preview", synced_at: LATER },
      { code: "ko", status: "active", synced_at: LATER },
    ]);

    // preview -> active is a status update, not a new row.
    const promoted = syncLocales(db, {
      registry: [
        { code: "ko", status: "active" },
        { code: "ja", status: "active" },
        { code: "fr", status: "preview" },
      ],
      now: "2026-12-16T02:00:00.000Z",
    });
    expect(promoted.statusUpdated).toEqual(["ja"]);
    expect(promoted.inserted).toEqual([]);
    expect(promoted.retired).toEqual([]);
    expect(rows(db).find((row) => row.code === "ja")).toEqual({
      code: "ja",
      status: "active",
      synced_at: "2026-12-16T02:00:00.000Z",
    });

    // retired -> active revival is also an in-place status update.
    const revived = syncLocales(db, {
      registry: [...nextRegistry, { code: "en", status: "active" }],
      now: "2026-12-16T03:00:00.000Z",
    });
    expect(revived.inserted).toEqual([]);
    expect(revived.statusUpdated.sort()).toEqual(["en", "ja"]);
    expect(rows(db).find((row) => row.code === "en")).toEqual({
      code: "en",
      status: "active",
      synced_at: "2026-12-16T03:00:00.000Z",
    });
  });

  test("dry-run reports the planned upsert/retire set and writes nothing", () => {
    const db = freshDb();
    syncLocales(db, { now: NOW });
    const before = rows(db);
    const plan = syncLocales(db, {
      registry: [
        { code: "ko", status: "active" },
        { code: "fr", status: "preview" },
      ],
      now: LATER,
      dryRun: true,
    });
    expect(plan.dryRun).toBe(true);
    expect(plan.inserted).toEqual(["fr"]);
    expect(plan.retired).toEqual(["en", "ja"]);
    expect(plan.rows).toEqual([
      { code: "en", status: "retired", synced_at: LATER },
      { code: "fr", status: "preview", synced_at: LATER },
      { code: "ja", status: "retired", synced_at: LATER },
      { code: "ko", status: "active", synced_at: LATER },
    ]);
    expect(rows(db)).toEqual(before);
    expect(db.query("SELECT COUNT(*) AS c FROM md_locale WHERE code='fr'").get()).toEqual({ c: 0 });
  });

  test("invalid registry entries fail loudly before any write", () => {
    const db = freshDb();
    syncLocales(db, { now: NOW });
    const before = rows(db);
    expect(() =>
      syncLocales(db, {
        registry: [{ code: "ja", status: "bogus" as unknown as LocaleRegistrySyncEntry["status"] }],
      }),
    ).toThrow(/invalid status/i);
    expect(() =>
      syncLocales(db, {
        registry: [
          { code: "ko", status: "active" },
          { code: "ko", status: "preview" },
        ],
      }),
    ).toThrow(/duplicate locale code/i);
    expect(() => syncLocales(db, { registry: [{ code: "", status: "active" }] })).toThrow(/invalid code/i);
    expect(rows(db)).toEqual(before);
  });

  test("missing md_locale table produces an actionable error", () => {
    const db = new Database(":memory:");
    expect(() => syncLocales(db)).toThrow(/md_locale table not found.*0225_localized_content\.sql/);
  });

  test("CLI syncs a temp database by --db-path and supports --dry-run --json", () => {
    const dir = mkdtempSync(join(tmpdir(), "co-newbiz-sync-locales-cli-"));
    const dbPath = join(dir, "cli.sqlite");
    try {
      const setup = new Database(dbPath, { create: true });
      setup.exec("PRAGMA foreign_keys = ON");
      setup.run("CREATE TABLE app_user (id TEXT PRIMARY KEY NOT NULL, user_id TEXT)");
      setup.run("CREATE TABLE market_sizing_analysis (id TEXT PRIMARY KEY NOT NULL)");
      for (const statement of splitSqlStatements(MIGRATION_SQL)) setup.run(statement);
      setup.close();

      const script = join(import.meta.dirname, "..", "..", "scripts", "co-newbiz", "sync-locales.ts");
      const runCli = (args: string[]) => {
        const proc = Bun.spawnSync(["bun", script, ...args], { stdout: "pipe", stderr: "pipe" });
        return { code: proc.exitCode, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
      };
      const registry = loadLocaleRegistryEntryList(LOCALES_JSON_PATH);

      const dry = runCli(["--db-path", dbPath, "--dry-run", "--json"]);
      expect(dry.code).toBe(0);
      const dryJson = JSON.parse(dry.stdout);
      expect(dryJson.dryRun).toBe(true);
      expect(dryJson.inserted).toEqual(registry.map((entry) => entry.code).sort());

      const check = new Database(dbPath, { readonly: true });
      expect(check.query("SELECT COUNT(*) AS c FROM md_locale").get()).toEqual({ c: 0 });
      check.close();

      const applied = runCli(["--db-path", dbPath, "--json"]);
      expect(applied.code).toBe(0);
      const appliedJson = JSON.parse(applied.stdout);
      expect(appliedJson.dryRun).toBe(false);
      expect(appliedJson.rows.map((row: { code: string; status: string }) => [row.code, row.status])).toEqual(
        registry.map((entry) => [entry.code, entry.status]).sort((a, b) => a[0].localeCompare(b[0])),
      );

      const again = runCli(["--db-path", dbPath, "--json"]);
      expect(again.code).toBe(0);
      const againJson = JSON.parse(again.stdout);
      expect(againJson.inserted).toEqual([]);
      expect(againJson.statusUpdated).toEqual([]);
      expect(againJson.retired).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
