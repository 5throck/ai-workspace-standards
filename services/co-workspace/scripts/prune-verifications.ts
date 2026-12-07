#!/usr/bin/env bun
// @version 1.0.0
/**
 * prune-verifications.ts — sweep abandoned `pending_verifications` rows and stale
 * `reset_tokens` rows from the co-workspace users store (T-20261208-004).
 *
 * Why this exists: a signup or email-change verification row carries the RAW email
 * address and a 24 h logical expiry (`expires_at`). The row is deleted when its
 * token is presented, but a signup that is never completed leaves the row — and the
 * raw email — in `users.db` indefinitely. `expires_at` is the row's own TTL: past it
 * the token is already rejected by `verifyEmail` / `verifyEmailChange`, so the row is
 * pure residue. This script deletes rows whose `expires_at` is older than the grace
 * window (default 0 h: delete as soon as the row is expired). `--grace-hours N`
 * keeps recently expired rows for operator support.
 *
 * Dry-run is the default; `--apply` performs the delete in one transaction. Only
 * counts are printed — never an email address. Row deletion does not shred SQLite
 * pages (see docs/data-handling.md §4.4).
 *
 * Usage:
 *   bun scripts/prune-verifications.ts [--apply] [--data-dir <path>] [--grace-hours N]
 *
 * Environment:
 *   CO_WORKSPACE_DATA_DIR                        data dir (default ./data)
 *   CO_WORKSPACE_VERIFICATION_GRACE_HOURS        grace hours after expiry (default 0)
 *
 * Exit codes: 0 success, 1 failure, 2 usage.
 *
 * The repository installs no scheduler. Schedule the `--apply` invocation on the
 * host (see docs/backup-restore.md §2.3 and docs/data-handling.md §4.5).
 */

import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

export const DEFAULT_GRACE_HOURS = 0;

export interface TablePruneReport {
  table: string;
  /** Rows whose `expires_at` is older than the cutoff. */
  expired: number;
  /** Rows actually deleted (0 on dry-run). */
  deleted: number;
}

export interface PruneVerificationsOptions {
  dataDir: string;
  /** Hours kept after `expires_at` before a row is eligible. Default 0. */
  graceHours?: number;
  /** Default false: report only. */
  apply?: boolean;
  /** Clock injection for tests. */
  now?: Date;
}

export interface PruneVerificationsResult {
  ok: boolean;
  applied: boolean;
  dataDir: string;
  dbPath: string;
  /** ISO cutoff: rows with `expires_at < cutoff` are abandoned. */
  cutoff: string;
  graceHours: number;
  pending: TablePruneReport;
  resetTokens: TablePruneReport | null;
  errors: string[];
}

class UsageError extends Error {}

/** Resolve the data dir the same way src/config.ts does. */
export function resolveDataDir(explicit?: string): string {
  return resolve(explicit ?? process.env.CO_WORKSPACE_DATA_DIR ?? join(import.meta.dir, "..", "data"));
}

export function cutoffIso(now: Date, graceHours: number): string {
  return new Date(now.getTime() - graceHours * 3_600_000).toISOString();
}

function tableExists(db: Database, table: string): boolean {
  const row = db
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table) as { name: string } | null;
  return Boolean(row);
}

function countExpired(db: Database, table: string, cutoff: string): number {
  const row = db.query(`SELECT COUNT(*) AS n FROM ${table} WHERE expires_at < ?`).get(cutoff) as { n: number } | null;
  return row?.n ?? 0;
}

/**
 * Delete expired verification rows (and stale reset tokens) from `<data>/tenants/users.db`.
 * A row exactly at the cutoff is kept (`<`, not `<=`) — the boundary test pins it.
 */
export function pruneVerifications(opts: PruneVerificationsOptions): PruneVerificationsResult {
  const dataDir = resolve(opts.dataDir);
  const graceHours = opts.graceHours ?? DEFAULT_GRACE_HOURS;
  const apply = opts.apply === true;
  const now = opts.now ?? new Date();
  const dbPath = join(dataDir, "tenants", "users.db");

  if (!Number.isFinite(graceHours) || graceHours < 0) {
    throw new UsageError("--grace-hours must be a non-negative number");
  }
  if (!existsSync(dbPath)) {
    throw new Error(`users store not found: ${dbPath} — is CO_WORKSPACE_DATA_DIR correct?`);
  }

  const cutoff = cutoffIso(now, graceHours);
  const db = new Database(dbPath);
  try {
    db.exec("PRAGMA busy_timeout = 10000;");
    if (!tableExists(db, "pending_verifications")) {
      throw new Error(`${dbPath} has no pending_verifications table — not a co-workspace users store`);
    }

    const pendingExpired = countExpired(db, "pending_verifications", cutoff);
    const hasReset = tableExists(db, "reset_tokens");
    const resetExpired = hasReset ? countExpired(db, "reset_tokens", cutoff) : 0;

    let pendingDeleted = 0;
    let resetDeleted = 0;
    if (apply && (pendingExpired > 0 || resetExpired > 0)) {
      const sweep = db.transaction(() => {
        pendingDeleted = db
          .query("DELETE FROM pending_verifications WHERE expires_at < ?")
          .run(cutoff).changes;
        if (hasReset) {
          resetDeleted = db.query("DELETE FROM reset_tokens WHERE expires_at < ?").run(cutoff).changes;
        }
      });
      sweep();
    }

    return {
      ok: true,
      applied: apply,
      dataDir,
      dbPath,
      cutoff,
      graceHours,
      pending: { table: "pending_verifications", expired: pendingExpired, deleted: pendingDeleted },
      resetTokens: hasReset ? { table: "reset_tokens", expired: resetExpired, deleted: resetDeleted } : null,
      errors: [],
    };
  } finally {
    db.close();
  }
}

function parseNonNegativeInt(flag: string, raw: string): number {
  if (!/^\d+$/.test(raw)) throw new UsageError(`${flag} expects a non-negative integer (got: ${raw})`);
  return Number(raw);
}

function parseArgs(argv: string[]): {
  dataDir: string;
  graceHours: number;
  apply: boolean;
  json: boolean;
  help: boolean;
} {
  let dataDir = resolveDataDir();
  let graceHours = parseNonNegativeInt(
    "CO_WORKSPACE_VERIFICATION_GRACE_HOURS",
    process.env.CO_WORKSPACE_VERIFICATION_GRACE_HOURS ?? String(DEFAULT_GRACE_HOURS),
  );
  let apply = false;
  let json = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--data-dir": {
        const value = requireValue(argv, ++i, arg);
        dataDir = resolveDataDir(value);
        break;
      }
      case "--grace-hours":
        graceHours = parseNonNegativeInt(arg, requireValue(argv, ++i, arg));
        break;
      case "--apply":
        apply = true;
        break;
      case "--json":
        json = true;
        break;
      case "-h":
      case "--help":
        help = true;
        break;
      default:
        throw new UsageError(`unknown argument: ${arg}`);
    }
  }
  return { dataDir, graceHours, apply, json, help };
}

function requireValue(argv: string[], index: number, flag: string): string {
  const value = argv[index];
  if (value === undefined || value.startsWith("--")) throw new UsageError(`${flag} requires a value`);
  return value;
}

const HELP = `co-workspace prune-verifications — sweep abandoned pending verification rows

Usage: bun scripts/prune-verifications.ts [options]

  --apply              Delete the expired rows (default: dry run, reports only)
  --data-dir <path>    Data dir (default: $CO_WORKSPACE_DATA_DIR or ./data)
  --grace-hours <n>    Keep rows n hours past expires_at (default 0)
  --json               Machine-readable result
  -h, --help           This text

Rows with expires_at older than the cutoff are abandoned: their token is already
rejected, so the row only retains a raw email address. Counts only are printed.

Exit codes: 0 success, 1 failure, 2 usage.`;

export function main(argv: string[]): number {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    if (err instanceof UsageError) {
      console.error(`❌ ${err.message}`);
      console.error(HELP);
      return 2;
    }
    throw err;
  }
  if (parsed.help) {
    console.log(HELP);
    return 0;
  }

  try {
    const result = pruneVerifications(parsed);
    if (parsed.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`co-workspace verification sweep${result.applied ? "" : " (dry run — nothing deleted)"}`);
      console.log(`  data dir : ${result.dataDir}`);
      console.log(`  cutoff   : ${result.cutoff} (grace ${result.graceHours}h)`);
      console.log(
        `  pending_verifications: expired=${result.pending.expired} deleted=${result.pending.deleted}`,
      );
      if (result.resetTokens) {
        console.log(`  reset_tokens         : expired=${result.resetTokens.expired} deleted=${result.resetTokens.deleted}`);
      }
      if (!result.applied && result.pending.expired + (result.resetTokens?.expired ?? 0) > 0) {
        console.log("  rerun with --apply to delete the expired rows");
      }
    }
    return result.ok ? 0 : 1;
  } catch (err) {
    console.error(`❌ verification sweep failed: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
