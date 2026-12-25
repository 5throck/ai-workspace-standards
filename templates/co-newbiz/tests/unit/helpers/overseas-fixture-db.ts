// @version 1.0.0
import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../../../db/migrate.ts";

export const MIGRATIONS_DIR = join(import.meta.dirname, "..", "..", "..", "db", "migrations");
export const SEC_FIXTURES_DIR = join(import.meta.dirname, "..", "..", "fixtures", "sec");

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

export function readSecFixtureJson<T = Record<string, unknown>>(name: string): T {
  return JSON.parse(readFileSync(join(SEC_FIXTURES_DIR, name), "utf-8")) as T;
}

/**
 * In-memory DB with migrations applied. By default applies every migration
 * (including S1 0215–0217 and S2 0218). `stopBefore` stops at the first
 * filename >= stopBefore.
 */
export function createOverseasTestDb(opts: { stopBefore?: string; includeTarget?: boolean } = {}): Database {
  const db = new Database(":memory:");
  db.run("PRAGMA foreign_keys = ON");
  db.run(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
  );
  const files = migrationFiles();
  for (const f of files) {
    if (opts.stopBefore && f >= opts.stopBefore) break;
    if (opts.includeTarget === false && f.startsWith("0218_")) continue;
    for (const s of splitSqlStatements(readFileSync(join(MIGRATIONS_DIR, f), "utf-8"))) db.run(s);
  }
  return db;
}

export function seedCompany(
  db: Database,
  companyId = "comp_overseas_1",
  opts: { countryIso?: string | null; ticker?: string | null; exchange?: string | null; name?: string } = {},
): void {
  db.run(
    "INSERT OR IGNORE INTO md_company (id, name_ko, name_en, country_iso, ticker, exchange, created_at) VALUES (?,?,?,?,?,?,?)",
    [
      companyId,
      opts.name ?? "Example Corp",
      opts.name ?? "Example Corp",
      opts.countryIso ?? null,
      opts.ticker ?? null,
      opts.exchange ?? null,
      "2026-12-15T00:00:00.000Z",
    ],
  );
}
