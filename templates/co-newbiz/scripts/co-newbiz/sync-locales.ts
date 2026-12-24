#!/usr/bin/env bun
// @version 1.0.0
/**
 * sync-locales — mirrors the locale registry SSOT into the database master table
 * `md_locale` (ADR-0230, design 2026-12-16-llm-output-locale §3.2/§7.4, migration
 * 0225).
 *
 * Source: app/web-next/i18n/locales.json (`locales[].code` + `locales[].status`).
 * Destination: md_locale(code TEXT PK, status TEXT CHECK active|preview|retired,
 * synced_at TEXT NOT NULL).
 *
 * Rules:
 *   - Every registry entry is upserted by code; an existing locale whose status
 *     changed (e.g. preview -> active) is updated and its synced_at refreshed.
 *   - A locale present in md_locale but absent from the registry is marked
 *     `retired` (never deleted) so FK history in localized_content,
 *     app_user.preferred_locale and market_sizing_analysis.output_locale stays
 *     readable. An already-retired row is left untouched.
 *   - Idempotent: re-running with the same registry and timestamp leaves the same
 *     rows (no duplicates, no deletes), and a second run reports zero inserts and
 *     zero status transitions.
 *   - Called by db/migrate.ts after the migration loop, so a migrated database is
 *     immediately consistent with the registry. Adding a language is data, not
 *     schema.
 *
 * Usage:
 *   bun scripts/co-newbiz/sync-locales.ts [--db-path <path>] [--dry-run] [--json]
 *
 * Exit codes: 0 = synced (or dry-run report printed); 1 = registry/schema error.
 */

import type { Database } from "bun:sqlite";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getDb } from "../../db/client.ts";

export const SCRIPT_VERSION = "1.0.0";

/**
 * Locate app/web-next/i18n/locales.json without trusting import.meta.dirname
 * alone: Next/Turbopack can rebase or drop it when db/migrate.ts is bundled by
 * instrumentation.ts (the db/client.ts resolveDbPath precedent). Prefer the
 * script-relative path under Bun, then walk up from cwd for the repo marker.
 */
export function resolveLocalesJsonPath(): string {
  const here = (import.meta as { dirname?: string }).dirname;
  if (typeof here === "string") {
    const candidate = join(here, "../../app/web-next/i18n/locales.json");
    if (existsSync(candidate)) return candidate;
  }
  let dir = process.cwd();
  for (let i = 0; i < 8; i++) {
    const repoCandidate = join(dir, "app/web-next/i18n/locales.json");
    if (existsSync(repoCandidate)) return repoCandidate;
    const appCandidate = join(dir, "i18n/locales.json");
    if (existsSync(appCandidate)) return appCandidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return join(process.cwd(), "app/web-next/i18n/locales.json");
}

export const LOCALES_JSON_PATH = resolveLocalesJsonPath();

export type MdLocaleStatus = "active" | "preview" | "retired";

const VALID_STATUSES: readonly MdLocaleStatus[] = ["active", "preview", "retired"];

export interface LocaleRegistrySyncEntry {
  code: string;
  status: MdLocaleStatus;
}

export interface MdLocaleRow {
  code: string;
  status: MdLocaleStatus;
  synced_at: string;
}

export interface SyncLocalesOptions {
  /** Registry path override (tests). Defaults to app/web-next/i18n/locales.json. */
  registryPath?: string;
  /** Pre-loaded entries override (tests); bypasses registryPath parsing. */
  registry?: readonly LocaleRegistrySyncEntry[];
  /** ISO timestamp used for synced_at. Defaults to the current wall clock. */
  now?: string;
  /** Plan and report without writing. */
  dryRun?: boolean;
}

export interface SyncLocalesResult {
  dryRun: boolean;
  inserted: string[];
  statusUpdated: string[];
  retired: string[];
  unchanged: string[];
  rows: MdLocaleRow[];
}

/** Parse and validate the locale registry JSON. Fail-loud on malformed input. */
export function loadLocaleRegistryEntryList(path: string = LOCALES_JSON_PATH): LocaleRegistrySyncEntry[] {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf-8"));
  } catch (err) {
    throw new Error(
      `sync-locales: cannot read locale registry ${path}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { locales?: unknown }).locales)) {
    throw new Error(`sync-locales: locale registry ${path} has no locales[] array`);
  }
  const entries: LocaleRegistrySyncEntry[] = [];
  const seen = new Set<string>();
  for (const [index, value] of (raw as { locales: unknown[] }).locales.entries()) {
    if (!value || typeof value !== "object") {
      throw new Error(`sync-locales: locale registry entry ${index} is not an object`);
    }
    const { code, status } = value as { code?: unknown; status?: unknown };
    if (typeof code !== "string" || code.trim() === "") {
      throw new Error(`sync-locales: locale registry entry ${index} has an invalid code`);
    }
    if (typeof status !== "string" || !(VALID_STATUSES as readonly string[]).includes(status)) {
      throw new Error(
        `sync-locales: locale '${code}' has invalid status '${String(status)}' (expected ${VALID_STATUSES.join("|")})`,
      );
    }
    if (seen.has(code)) throw new Error(`sync-locales: duplicate locale code '${code}' in registry`);
    seen.add(code);
    entries.push({ code, status: status as MdLocaleStatus });
  }
  return entries;
}

function mdLocaleTableExists(db: Database): boolean {
  const row = db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'md_locale'").get();
  return Boolean(row);
}

function readCurrentRows(db: Database): Map<string, MdLocaleRow> {
  const rows = db.query("SELECT code, status, synced_at FROM md_locale ORDER BY code").all() as MdLocaleRow[];
  return new Map(rows.map((row) => [row.code, { ...row }]));
}

/** Upsert the registry into md_locale, marking absent locales retired (never deleting). */
export function syncLocales(db: Database, opts: SyncLocalesOptions = {}): SyncLocalesResult {
  if (!mdLocaleTableExists(db)) {
    throw new Error("sync-locales: md_locale table not found — apply migration 0225_localized_content.sql first");
  }
  const entries = opts.registry
    ? [...opts.registry]
    : loadLocaleRegistryEntryList(opts.registryPath ?? LOCALES_JSON_PATH);
  const seen = new Set<string>();
  for (const entry of entries) {
    if (typeof entry.code !== "string" || entry.code.trim() === "") {
      throw new Error("sync-locales: registry entry has an invalid code");
    }
    if (!VALID_STATUSES.includes(entry.status)) {
      throw new Error(`sync-locales: locale '${entry.code}' has invalid status '${String(entry.status)}'`);
    }
    if (seen.has(entry.code)) throw new Error(`sync-locales: duplicate locale code '${entry.code}' in registry`);
    seen.add(entry.code);
  }
  const now = opts.now ?? new Date().toISOString();
  const current = readCurrentRows(db);
  const entryCodes = new Set(entries.map((entry) => entry.code));

  const inserted: string[] = [];
  const statusUpdated: string[] = [];
  const unchanged: string[] = [];
  for (const entry of entries) {
    const existing = current.get(entry.code);
    if (!existing) inserted.push(entry.code);
    else if (existing.status !== entry.status) statusUpdated.push(entry.code);
    else unchanged.push(entry.code);
  }
  const retired = [...current.values()]
    .filter((row) => !entryCodes.has(row.code) && row.status !== "retired")
    .map((row) => row.code)
    .sort();

  // Planned/resulting rows (sorted by code), for dry-run output and return value.
  const planned = new Map(current);
  for (const entry of entries) planned.set(entry.code, { code: entry.code, status: entry.status, synced_at: now });
  for (const code of retired) {
    const row = planned.get(code);
    if (row) planned.set(code, { ...row, status: "retired", synced_at: now });
  }

  if (!opts.dryRun) {
    const upsert = db.prepare(
      `INSERT INTO md_locale (code, status, synced_at) VALUES (?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET status = excluded.status, synced_at = excluded.synced_at`,
    );
    const apply = db.transaction(() => {
      for (const entry of entries) upsert.run(entry.code, entry.status, now);
      if (entries.length === 0) {
        db.run("UPDATE md_locale SET status = 'retired', synced_at = ? WHERE status <> 'retired'", [now]);
      } else {
        const placeholders = entries.map(() => "?").join(",");
        const retireSql = `UPDATE md_locale SET status = 'retired', synced_at = ? WHERE code NOT IN (${placeholders}) AND status <> 'retired'`;
        db.run(retireSql, [now, ...entries.map((entry) => entry.code)]);
      }
    });
    apply();
  }

  const rows = opts.dryRun
    ? [...planned.values()].sort((a, b) => a.code.localeCompare(b.code))
    : [...readCurrentRows(db).values()].sort((a, b) => a.code.localeCompare(b.code));

  return {
    dryRun: Boolean(opts.dryRun),
    inserted: inserted.sort(),
    statusUpdated: statusUpdated.sort(),
    retired,
    unchanged: unchanged.sort(),
    rows,
  };
}

function argValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    const dbPath = argValue(args, "--db-path");
    const dryRun = args.includes("--dry-run");
    const json = args.includes("--json");
    const db = getDb(dbPath) as Database;
    const result = syncLocales(db, { now: new Date().toISOString(), dryRun });
    if (json) {
      console.log(JSON.stringify({ script: "sync-locales", script_version: SCRIPT_VERSION, ...result }, null, 2));
    } else {
      console.log(
        `sync-locales${dryRun ? " (dry-run)" : ""}: ${result.rows.length} locale row(s) — ` +
          `inserted=[${result.inserted.join(",")}] statusUpdated=[${result.statusUpdated.join(",")}] ` +
          `retired=[${result.retired.join(",")}] unchanged=[${result.unchanged.join(",")}]`,
      );
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
