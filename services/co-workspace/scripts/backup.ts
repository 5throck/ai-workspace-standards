#!/usr/bin/env bun
// @version 1.0.0
/**
 * backup.ts — online backup of the co-workspace data dir with verification and
 * daily/weekly retention pruning (T-20261208-003).
 *
 * Why this exists: `docs/backup-restore.md` described a manual stop/copy/start
 * procedure because a plain `cp` of a live WAL database can capture a torn state.
 * This script removes the stop requirement for the SQLite stores: every
 * `tenants/*.db` is snapshotted with SQLite's own online snapshot statement
 * (`VACUUM INTO`) over a READ-ONLY connection, so a running gateway is safe and
 * committed-but-uncheckpointed WAL frames are included. Each copy is verified
 * with `PRAGMA integrity_check` before the backup is accepted, and old backups
 * are pruned only after they verify — a copy that fails verification is kept and
 * reported (fail-closed, exit 1).
 *
 * Non-SQLite data (team `storage/`, `turn-config.json`, `mail-outbox/`, legacy
 * seed files) is copied with `cp -a` semantics unless `--db-only` is passed. That
 * copy is best-effort while agents are writing; the SQLite stores are the part
 * with a consistency guarantee. For a fully quiescent copy of everything, stop
 * the stack and follow the manual procedure in docs/backup-restore.md.
 *
 * Usage:
 *   bun scripts/backup.ts [options]
 *
 * Options:
 *   --data-dir <path>     Data dir to back up (default: $CO_WORKSPACE_DATA_DIR
 *                         or services/co-workspace/data)
 *   --keep-daily <n>      Keep the newest backup of each of the n most recent
 *                         days (default: $CO_WORKSPACE_BACKUP_KEEP_DAILY or 7)
 *   --keep-weekly <n>     Keep the newest backup of each of the n most recent
 *                         ISO weeks OLDER than the daily window (default:
 *                         $CO_WORKSPACE_BACKUP_KEEP_WEEKLY or 4)
 *   --db-only             Snapshot only `tenants/*.db`; copy no other data
 *   --no-prune            Create and verify the backup, prune nothing
 *   --dry-run             Plan and verify, write/delete nothing
 *   --json                Machine-readable result on stdout
 *   -h, --help            This text
 *
 * Exit codes: 0 success, 1 any failure (backup, verification, prune), 2 usage.
 *
 * The repository installs no scheduler. See docs/backup-restore.md for the cron
 * invocation an operator adds on the host.
 */

import { Database } from "bun:sqlite";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

export const DEFAULT_KEEP_DAILY = 7;
export const DEFAULT_KEEP_WEEKLY = 4;
/** Never prune below this many of the newest valid backups, whatever the policy. */
export const MIN_KEPT = 2;

const BACKUP_TIMESTAMP_RE = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-.*)?$/;
const WAL_ARTIFACT_RE = /\.db(?:-wal|-shm)?$/;

export interface StoreVerification {
  /** Store file name, e.g. `users.db`. */
  name: string;
  /** `PRAGMA integrity_check` result lines; `["ok"]` on success. */
  integrity: string[];
  userVersion: number | null;
  ok: boolean;
  error?: string;
}

export interface BackupEntry {
  path: string;
  name: string;
  /** Parsed timestamp; null means the name is not a recognised backup (never pruned). */
  at: Date | null;
}

export interface BackupOptions {
  dataDir: string;
  keepDaily?: number;
  keepWeekly?: number;
  /** Clock injection for tests. */
  now?: Date;
  dryRun?: boolean;
  /** Default true. */
  prune?: boolean;
  /** Snapshot only the SQLite stores; copy no other data-dir content. */
  dbOnly?: boolean;
}

export interface BackupResult {
  ok: boolean;
  dryRun: boolean;
  dataDir: string;
  backupDir: string;
  timestamp: string;
  /** True when the backup dir was created (false on dry-run). */
  created: boolean;
  stores: StoreVerification[];
  pruned: string[];
  /** Backups that would have been pruned but failed verification; never deleted. */
  keptInvalid: string[];
  errors: string[];
}

class UsageError extends Error {}

/** Resolve the data dir the same way src/config.ts does. */
export function resolveDataDir(explicit?: string): string {
  return resolve(explicit ?? process.env.CO_WORKSPACE_DATA_DIR ?? join(import.meta.dir, "..", "data"));
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, "0");
}

/** Local `YYYYMMDD-HHMMSS`, the timestamp shape the existing backups use. */
export function formatTimestamp(d: Date): string {
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
}

/** Parse a backup directory name's timestamp suffix; null when unrecognised. */
export function parseBackupTimestamp(suffix: string): Date | null {
  const m = BACKUP_TIMESTAMP_RE.exec(suffix);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const at = new Date(y, mo - 1, d, h, mi, s);
  // Reject values Date silently normalises (2026-02-30, 25:00, ...).
  if (
    at.getFullYear() !== y ||
    at.getMonth() !== mo - 1 ||
    at.getDate() !== d ||
    at.getHours() !== h ||
    at.getMinutes() !== mi ||
    at.getSeconds() !== s
  ) {
    return null;
  }
  return at;
}

/** The four (or however many) SQLite stores the gateway keeps under tenants/. */
export function discoverStores(dataDir: string): string[] {
  const tenantsDir = join(dataDir, "tenants");
  if (!existsSync(tenantsDir)) {
    throw new Error(`no tenants/ directory under ${dataDir} — is CO_WORKSPACE_DATA_DIR correct?`);
  }
  return readdirSync(tenantsDir)
    .filter((name) => name.endsWith(".db"))
    .sort();
}

function quoteSqlPath(path: string): string {
  return `'${path.replace(/'/g, "''")}'`;
}

/** Consistent online snapshot of one live SQLite database (read-only source). */
function snapshotDatabase(source: string, target: string): void {
  const db = new Database(source, { readonly: true });
  try {
    db.exec("PRAGMA busy_timeout = 10000;");
    db.exec(`VACUUM INTO ${quoteSqlPath(target)}`);
  } finally {
    db.close();
  }
}

/** Run `PRAGMA integrity_check` (and read `user_version`) against a copy. */
export function verifyDatabaseFile(path: string, name = basename(path)): StoreVerification {
  try {
    const db = new Database(path, { readonly: true });
    try {
      const rows = db.query("PRAGMA integrity_check").all() as { integrity_check: string }[];
      const integrity = rows.map((r) => r.integrity_check);
      const versionRow = db.query("PRAGMA user_version").get() as { user_version: number } | null;
      const ok = integrity.length > 0 && integrity.every((line) => line === "ok");
      return {
        name,
        integrity: integrity.length ? integrity : ["(no rows returned)"],
        userVersion: versionRow?.user_version ?? null,
        ok,
        ...(ok ? {} : { error: `integrity_check: ${integrity.join("; ") || "no result"}` }),
      };
    } finally {
      db.close();
    }
  } catch (err) {
    return {
      name,
      integrity: [],
      userVersion: null,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Verify every SQLite database inside a backup directory. */
export function verifyBackupDir(path: string): { ok: boolean; stores: StoreVerification[]; error?: string } {
  const tenantsDir = join(path, "tenants");
  if (!existsSync(tenantsDir)) return { ok: false, stores: [], error: "backup has no tenants/ directory" };
  const names = readdirSync(tenantsDir).filter((n) => n.endsWith(".db")).sort();
  if (names.length === 0) return { ok: false, stores: [], error: "backup has no SQLite stores" };
  const stores = names.map((n) => verifyDatabaseFile(join(tenantsDir, n), n));
  const failed = stores.filter((s) => !s.ok);
  return {
    ok: failed.length === 0,
    stores,
    ...(failed.length ? { error: `failed stores: ${failed.map((s) => s.name).join(", ")}` } : {}),
  };
}

/** All `data.bak-<timestamp>` directories beside the data dir. */
export function listBackups(dataDir: string): BackupEntry[] {
  const parent = dirname(dataDir);
  const prefix = `${basename(dataDir)}.bak-`;
  if (!existsSync(parent)) return [];
  return readdirSync(parent, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name.startsWith(prefix))
    .map((e) => ({
      path: join(parent, e.name),
      name: e.name,
      at: parseBackupTimestamp(e.name.slice(prefix.length)),
    }))
    .sort((a, b) => {
      if (a.at && b.at) return b.at.getTime() - a.at.getTime();
      if (a.at) return -1;
      if (b.at) return 1;
      return b.name.localeCompare(a.name);
    });
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** ISO-8601 week key from the local calendar date (stable across DST). */
export function isoWeekKey(d: Date): string {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round((t.getTime() - firstThursday.getTime()) / 86_400_000 / 7);
  return `${t.getUTCFullYear()}-W${pad(week)}`;
}

/**
 * Select backups to prune under the daily/weekly policy.
 *
 * - Daily: keep the newest backup of each of the `keepDaily` most recent days.
 * - Weekly: among backups older than the daily window, keep the newest of each
 *   of the `keepWeekly` most recent ISO weeks.
 * - Floor: the `MIN_KEPT` newest valid backups are always kept.
 * - Unrecognised names and the freshly created backup are never candidates.
 */
export function selectBackupsToPrune(
  entries: BackupEntry[],
  opts: { keepDaily: number; keepWeekly: number; protectedPaths?: Iterable<string> },
): BackupEntry[] {
  const protectedPaths = new Set(opts.protectedPaths ?? []);
  const valid = entries.filter((e) => e.at !== null).sort((a, b) => b.at!.getTime() - a.at!.getTime());

  const keep = new Set<string>();
  const daysSeen = new Set<string>();
  let oldestDailyDay: string | null = null;
  for (const e of valid) {
    const day = dayKey(e.at!);
    if (daysSeen.has(day)) continue;
    daysSeen.add(day);
    if (daysSeen.size > opts.keepDaily) continue;
    keep.add(e.path);
    oldestDailyDay = day;
  }

  const weeksSeen = new Set<string>();
  for (const e of valid) {
    if (keep.has(e.path)) continue;
    // The daily tier owns whole days: a same-day earlier copy is not a weekly
    // anchor, and days inside the daily window are already represented.
    if (oldestDailyDay !== null && dayKey(e.at!) >= oldestDailyDay) continue;
    const week = isoWeekKey(e.at!);
    if (weeksSeen.has(week)) continue;
    weeksSeen.add(week);
    if (weeksSeen.size <= opts.keepWeekly) keep.add(e.path);
  }

  for (const e of valid.slice(0, MIN_KEPT)) keep.add(e.path);

  return valid.filter((e) => !keep.has(e.path) && !protectedPaths.has(e.path));
}

/**
 * Copy data-dir content that is not a SQLite store. The store files (and their
 * `-wal`/`-shm` siblings) are excluded because they are written by the online
 * snapshot step, not file-copied.
 */
function copyNonStoreTree(dataDir: string, backupDir: string, stores: string[]): void {
  const exclude = new Set<string>();
  for (const name of stores) {
    const base = join(dataDir, "tenants", name);
    exclude.add(base);
    exclude.add(`${base}-wal`);
    exclude.add(`${base}-shm`);
  }
  cpSync(dataDir, backupDir, {
    recursive: true,
    force: true,
    preserveTimestamps: true,
    filter: (source) => {
      const rel = relative(dataDir, source);
      if (rel === "") return true;
      if (rel === "tenants") return true;
      if (exclude.has(source)) return false;
      // Any other WAL artifact in tenants/ would be a stale sidecar, not data.
      if (dirname(rel) === "tenants" && WAL_ARTIFACT_RE.test(basename(source))) return false;
      return true;
    },
  });
}

function writeManifest(
  backupDir: string,
  opts: { dataDir: string; now: Date; stores: StoreVerification[]; dbOnly: boolean },
): void {
  const manifest = {
    version: 1,
    createdAt: opts.now.toISOString(),
    sourceDataDir: opts.dataDir,
    mode: opts.dbOnly ? "db-only" : "full",
    stores: opts.stores.map((s) => ({
      name: s.name,
      integrity: s.integrity,
      user_version: s.userVersion,
    })),
  };
  writeFileSync(join(backupDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
}

/** Create (unless dry-run) a verified backup, then prune under the retention policy. */
export function runBackup(opts: BackupOptions): BackupResult {
  const dataDir = resolve(opts.dataDir);
  const now = opts.now ?? new Date();
  const keepDaily = opts.keepDaily ?? DEFAULT_KEEP_DAILY;
  const keepWeekly = opts.keepWeekly ?? DEFAULT_KEEP_WEEKLY;
  const dryRun = opts.dryRun === true;
  const prune = opts.prune !== false;
  const dbOnly = opts.dbOnly === true;

  if (!Number.isInteger(keepDaily) || keepDaily < 0) throw new UsageError("--keep-daily must be a non-negative integer");
  if (!Number.isInteger(keepWeekly) || keepWeekly < 0) throw new UsageError("--keep-weekly must be a non-negative integer");
  if (!existsSync(dataDir) || !statSync(dataDir).isDirectory()) {
    throw new Error(`data dir not found: ${dataDir}`);
  }

  const stores = discoverStores(dataDir);
  if (stores.length === 0) throw new Error(`no SQLite stores under ${join(dataDir, "tenants")}`);

  const timestamp = formatTimestamp(now);
  const backupDir = join(dirname(dataDir), `${basename(dataDir)}.bak-${timestamp}`);

  const result: BackupResult = {
    ok: true,
    dryRun,
    dataDir,
    backupDir,
    timestamp,
    created: false,
    stores: [],
    pruned: [],
    keptInvalid: [],
    errors: [],
  };

  if (dryRun) {
    // Verify nothing is written; report the plan and the current prune candidates.
    result.stores = stores.map((name) => ({ name, integrity: ["(not copied)"], userVersion: null, ok: true }));
    if (prune) {
      result.pruned = selectBackupsToPrune(listBackups(dataDir), {
        keepDaily,
        keepWeekly,
        protectedPaths: [backupDir],
      }).map((e) => e.path);
    }
    return result;
  }

  if (existsSync(backupDir)) {
    throw new Error(`refusing to overwrite an existing backup: ${backupDir}`);
  }

  mkdirSync(join(backupDir, "tenants"), { recursive: true, mode: 0o700 });
  try {
    for (const name of stores) {
      const source = join(dataDir, "tenants", name);
      const target = join(backupDir, "tenants", name);
      snapshotDatabase(source, target);
      const verification = verifyDatabaseFile(target, name);
      result.stores.push(verification);
      if (!verification.ok) {
        throw new Error(`backup verification failed for ${name}: ${verification.error ?? "unknown error"}`);
      }
    }
    if (!dbOnly) copyNonStoreTree(dataDir, backupDir, stores);
    writeManifest(backupDir, { dataDir, now, stores: result.stores, dbOnly });
  } catch (err) {
    // The half-written directory is ours from this run; removing it prevents a
    // partial backup from ever looking like a recovery point.
    try {
      rmSync(backupDir, { recursive: true, force: true });
    } catch {
      // Best effort — the original failure is the one worth reporting.
    }
    throw err;
  }
  result.created = true;

  if (prune) {
    const candidates = selectBackupsToPrune(listBackups(dataDir), {
      keepDaily,
      keepWeekly,
      protectedPaths: [backupDir],
    });
    for (const entry of candidates) {
      const verification = verifyBackupDir(entry.path);
      if (!verification.ok) {
        result.keptInvalid.push(entry.path);
        result.errors.push(`${entry.name}: not pruned — verification failed (${verification.error ?? "unknown"})`);
        continue;
      }
      try {
        rmSync(entry.path, { recursive: true, force: true });
        result.pruned.push(entry.path);
      } catch (err) {
        result.errors.push(`${entry.name}: prune failed (${err instanceof Error ? err.message : String(err)})`);
      }
    }
  }

  result.ok = result.errors.length === 0;
  return result;
}

function parseNonNegativeInt(flag: string, raw: string): number {
  if (!/^\d+$/.test(raw)) throw new UsageError(`${flag} expects a non-negative integer (got: ${raw})`);
  return Number(raw);
}

function parseArgs(argv: string[]): Omit<BackupOptions, "dataDir"> & { dataDir: string; json: boolean; help: boolean } {
  let dataDir = resolveDataDir();
  let keepDaily = parseNonNegativeInt(
    "CO_WORKSPACE_BACKUP_KEEP_DAILY",
    process.env.CO_WORKSPACE_BACKUP_KEEP_DAILY ?? String(DEFAULT_KEEP_DAILY),
  );
  let keepWeekly = parseNonNegativeInt(
    "CO_WORKSPACE_BACKUP_KEEP_WEEKLY",
    process.env.CO_WORKSPACE_BACKUP_KEEP_WEEKLY ?? String(DEFAULT_KEEP_WEEKLY),
  );
  let dryRun = false;
  let prune = true;
  let dbOnly = false;
  let json = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--data-dir":
        dataDir = resolveDataDir(requireValue(argv, ++i, arg));
        break;
      case "--keep-daily":
        keepDaily = parseNonNegativeInt(arg, requireValue(argv, ++i, arg));
        break;
      case "--keep-weekly":
        keepWeekly = parseNonNegativeInt(arg, requireValue(argv, ++i, arg));
        break;
      case "--db-only":
        dbOnly = true;
        break;
      case "--no-prune":
        prune = false;
        break;
      case "--dry-run":
        dryRun = true;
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
  return { dataDir, keepDaily, keepWeekly, dryRun, prune, dbOnly, json, help };
}

function requireValue(argv: string[], index: number, flag: string): string {
  const value = argv[index];
  if (value === undefined || value.startsWith("--")) throw new UsageError(`${flag} requires a value`);
  return value;
}

const HELP = `co-workspace backup — online, verified, retention-pruned data-dir backup

Usage: bun scripts/backup.ts [options]

  --data-dir <path>    Data dir (default: $CO_WORKSPACE_DATA_DIR or ./data)
  --keep-daily <n>     Keep newest backup per day for n days (default 7)
  --keep-weekly <n>    Keep newest backup per ISO week beyond the daily window (default 4)
  --db-only            Snapshot tenants/*.db only; copy no other data
  --no-prune           Create and verify the backup; prune nothing
  --dry-run            Plan and verify; write and delete nothing
  --json               Machine-readable result
  -h, --help           This text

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
    const result = runBackup(parsed);
    if (parsed.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`co-workspace backup${result.dryRun ? " (dry run)" : ""}`);
      console.log(`  data dir : ${result.dataDir}`);
      console.log(`  backup   : ${result.backupDir}${result.created ? " (created)" : " (not created)"}`);
      for (const store of result.stores) {
        const version = store.userVersion === null ? "" : ` (user_version ${store.userVersion})`;
        console.log(`  verify   : ${store.name} ${store.ok ? "ok" : "FAILED"}${version}`);
      }
      for (const path of result.pruned) console.log(`  prune    : ${path}`);
      for (const path of result.keptInvalid) console.log(`  kept     : ${path} (verification failed — never pruned)`);
      if (!result.dryRun && result.pruned.length === 0) console.log("  prune    : nothing beyond the retention policy");
      for (const error of result.errors) console.error(`  error    : ${error}`);
    }
    return result.ok ? 0 : 1;
  } catch (err) {
    console.error(`❌ backup failed: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
