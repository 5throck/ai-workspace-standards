#!/usr/bin/env bun
// @version 1.2.0
// v1.2.0 (2026-12-12, design docs/designs/2026-12-12-prerelease-wal-quiescent-copy-design.md):
//           every source mode now initializes SQLite's coordination files on its
//           own disposable copy before the read-only checks, because a cleanly
//           stopped container leaves a WAL database without -shm and a read-only
//           open of that copy failed with SQLITE_CANTOPEN (today's production
//           deployment hit this on --source live and --source backup-copy). The
//           source fingerprint comparison (device/inode/size/timestamps + sha256)
//           now guards every mode, not only --verified-standalone-backup.
// v1.1.0 (2026-12-11): adds --verified-standalone-backup (attested standalone
//           backup; private writable coordination handle confined to the copy).
/**
 * prerelease-db-check.ts - read-only pre-release DB checks (ADR-0209 follow-up,
 * design docs/designs/2026-12-09-prerelease-db-checks-design.md).
 *
 *   bun scripts/co-newbiz/prerelease-db-check.ts --db <path> --source backup-copy|live \
 *       [--migrations-dir <dir>] [--expect-target 0204] [--max-backup-age-hours 72] \
 *       [--post-deploy] [--summary]
 *       [--verified-standalone-backup]
 *   bun scripts/co-newbiz/prerelease-db-check.ts --require-prerelease-evidence <report.json> \
 *       [--max-evidence-age-hours 72]
 *
 * Safety rules (conservative reading of the design):
 *  - --db is REQUIRED and is never defaulted from the environment, so the script
 *    can never open a production file the operator did not name.
 *  - The named file and sidecars are copied into a private temporary directory,
 *    and every mode then initializes SQLite's coordination files on that
 *    disposable copy with a short writable open before the read-only checks
 *    open it: a cleanly stopped container leaves a WAL database with no -shm,
 *    and a read-only open of such a copy fails with SQLITE_CANTOPEN. The named
 *    source, its sidecars and its bytes are never written - device, inode,
 *    size, timestamps and sha256 are compared before and after the copy.
 *    With --verified-standalone-backup, the operator attests that an online
 *    backup is complete and self-contained; this is not established by this
 *    program. A nonempty source WAL is refused in this mode. The legacy live
 *    path is not an atomic snapshot; a source that changes while it is being
 *    copied fails closed instead of certifying a mixed copy.
 *  - Output is aggregate counts and fixed enum strings. No ids, names or rows.
 *  - Existing link cycles are reported, never repaired. Nothing is ever fixed.
 *  - Edge checks read LIVE rows only (ADR-0210, live = superseded_by IS NULL) through the
 *    shared helper in db/lib/value-chain-link-live.ts; before migration 0206 every row is live.
 *
 * Exit codes: 0 go (all gates pass) | 1 hold (a gate failed) | 2 could not run
 * to completion (unknown is never a pass) | 64 bad arguments.
 * Evidence mode: 0 fresh go report | 1 report says hold or is stale/forged | 2 unreadable.
 */
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  openSync,
  readSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { findClosingPath, type CycleEdge } from "../../db/lib/value-chain-cycle.ts";
import { hasSupersedeColumns, LIVE_LINK_PREDICATE, loadLiveLinkEdges } from "../../db/lib/value-chain-link-live.ts";

export const SCRIPT_VERSION = "1.2.0";
export const DEFAULT_MAX_AGE_HOURS = 72;
const REPO_ROOT = join(import.meta.dirname, "../..");

export type PrismaResult = "pass" | "drift" | "unknown";
export type Source = "live" | "backup-copy";
export type Verdict = "go" | "hold" | "unknown";

export interface CheckOptions {
  migrationsDir: string;
  expectTarget?: string;
  source: Source;
  sourceAgeHours: number | null;
  maxBackupAgeHours: number;
  postDeploy: boolean;
  prisma: PrismaResult;
  now?: Date;
}

export interface Report {
  meta: {
    script_version: string;
    db_opened_readonly: true;
    checked_at: string;
    source: Source;
    source_age_hours: number | null;
    mode: "pre-release" | "post-deploy";
    expect_target: string | null;
  };
  migrations: {
    highest_applied: string | null;
    pending: string[];
    gap_below_highest: number;
    applied_without_file: number;
  };
  tables_missing: string[];
  tables: { request_idempotency_present: boolean };
  /** 0204's full index, or 0206's partial live index that replaces it (ADR-0210). */
  indexes: { ux_value_chain_link_edge_present: boolean; ux_value_chain_link_edge_live_present: boolean };
  counts: {
    value_chain_link: number | null;
    target_costing_analysis: number | null;
    request_idempotency: number | null;
  };
  duplicate_edges: { by_ordered_pair: { groups: number; rows: number }; with_direction: { groups: number } };
  reverse_pairs: number;
  cycles: { projects_with_cycle: number; edges_on_cycle: number };
  target_costing: { gap_ratio_null: number | null };
  prisma_drift: PrismaResult;
  verdicts: { ship_0204: Verdict; reasons: string[] };
}

function tableExists(db: Database, name: string): boolean {
  return Boolean(db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}
function indexExists(db: Database, name: string): boolean {
  return Boolean(db.query("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?").get(name));
}
function countOf(db: Database, table: string): number | null {
  if (!tableExists(db, table)) return null;
  return (db.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
}
function migrationNumber(filename: string): string | null {
  const m = filename.match(/^(\d{4})_/);
  return m ? m[1]! : null;
}

/** Pure check logic over an already-open (read-only) handle. */
export function runChecks(db: Database, opts: CheckOptions): Report {
  const reasons: string[] = [];
  const hold = (r: string) => reasons.push(r);
  const unknown: string[] = [];
  const tables_missing: string[] = [];
  for (const t of ["value_chain_link", "schema_migrations"]) if (!tableExists(db, t)) tables_missing.push(t);

  // Migrations: applied (DB) vs files (dir).
  let files: string[] = [];
  try {
    files = readdirSync(opts.migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();
  } catch {
    unknown.push("migrations_dir_unreadable");
  }
  const applied = tables_missing.includes("schema_migrations")
    ? []
    : (db.query("SELECT filename FROM schema_migrations").all() as { filename: string }[]).map((r) => r.filename);
  const appliedSet = new Set(applied);
  const appliedNums = applied
    .map(migrationNumber)
    .filter((n): n is string => n !== null)
    .sort();
  const highest = appliedNums.length ? appliedNums[appliedNums.length - 1]! : null;
  const pendingFiles = files.filter((f) => !appliedSet.has(f));
  const pending = pendingFiles.map(migrationNumber).filter((n): n is string => n !== null);
  const gap = highest === null ? 0 : pending.filter((n) => n < highest).length;
  const fileSet = new Set(files);
  const appliedWithoutFile = applied.filter((f) => !fileSet.has(f)).length;
  if (gap > 0) hold("migration_gap_below_highest");
  // Pending numbers above highest_applied are the release's own; only gaps below it hold.

  // Presence of the objects the release creates.
  const idemPresent = tableExists(db, "request_idempotency");
  const uxPresent = indexExists(db, "ux_value_chain_link_edge");
  const uxLivePresent = indexExists(db, "ux_value_chain_link_edge_live");
  if (!opts.postDeploy) {
    if (idemPresent) hold("request_idempotency_already_present");
    if (uxPresent || uxLivePresent) hold("unique_edge_index_already_present");
  } else {
    if (!idemPresent) hold("request_idempotency_missing_after_deploy");
    if (!uxPresent && !uxLivePresent) hold("unique_edge_index_missing_after_deploy");
    if (opts.expectTarget) {
      if (pending.some((n) => n <= opts.expectTarget!)) hold("pending_migrations_after_deploy");
      if (highest === null || highest < opts.expectTarget) hold("target_migration_not_applied");
    } else if (pending.length > 0) {
      hold("pending_migrations_after_deploy");
    }
  }

  // Value-chain-link checks over LIVE rows (ADR-0210); before 0206 there is no supersede column and all rows are live.
  let dupGroups = 0;
  let dupRows = 0;
  let dupDirGroups = 0;
  let reverse = 0;
  let cycleProjects = 0;
  let cycleEdges = 0;
  if (!tables_missing.includes("value_chain_link")) {
    const live = hasSupersedeColumns(db) ? LIVE_LINK_PREDICATE : "1 = 1";
    const g = db
      .query(
        `SELECT COUNT(*) AS groups, COALESCE(SUM(c), 0) AS rows FROM (
           SELECT COUNT(*) AS c FROM value_chain_link WHERE ${live}
            GROUP BY project_id, from_industry_id, to_industry_id HAVING COUNT(*) > 1)`,
      )
      .get() as { groups: number; rows: number };
    dupGroups = g.groups;
    dupRows = g.rows;
    dupDirGroups = (
      db
        .query(
          `SELECT COUNT(*) AS groups FROM (
             SELECT 1 FROM value_chain_link WHERE ${live}
              GROUP BY project_id, from_industry_id, to_industry_id, direction HAVING COUNT(*) > 1)`,
        )
        .get() as { groups: number }
    ).groups;
    reverse = (
      db
        .query(
          `SELECT COUNT(*) AS n FROM (SELECT * FROM value_chain_link WHERE ${live}) a
             JOIN (SELECT * FROM value_chain_link WHERE ${live}) b
             ON a.project_id = b.project_id AND a.from_industry_id = b.to_industry_id
            AND a.to_industry_id = b.from_industry_id AND a.from_industry_id < a.to_industry_id`,
        )
        .get() as { n: number }
    ).n;
    const rows = loadLiveLinkEdges(db);
    const byProject = new Map<string, CycleEdge[]>();
    for (const r of rows) {
      const list = byProject.get(r.project_id) ?? [];
      list.push({ id: r.id, from_industry_id: r.from_industry_id, to_industry_id: r.to_industry_id });
      byProject.set(r.project_id, list);
    }
    for (const edges of byProject.values()) {
      let onCycle = 0;
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i]!;
        const others = edges.filter((_, j) => j !== i);
        if (findClosingPath(others, e.from_industry_id, e.to_industry_id)) onCycle++;
      }
      if (onCycle > 0) {
        cycleProjects++;
        cycleEdges += onCycle;
      }
    }
    // Duplicates only gate the pre-release; after the index exists they cannot occur.
    if (dupGroups > 0) hold("duplicate_edges_block_0204");
  }
  // Cycles are flag-only (design U2): reported, never a hold.
  if (cycleProjects > 0) reasons.push("existing_cycles_flagged");

  let gapNull: number | null = null;
  if (tableExists(db, "target_costing_analysis")) {
    try {
      gapNull = (
        db.query("SELECT COUNT(*) AS n FROM target_costing_analysis WHERE gap_ratio IS NULL").get() as { n: number }
      ).n;
    } catch {
      gapNull = null;
    }
  }

  // Prisma drift.
  if (opts.prisma === "drift") hold("prisma_schema_drift");
  if (opts.prisma === "unknown") unknown.push("prisma_check_unavailable");

  // Source freshness.
  if (opts.source === "backup-copy") {
    if (opts.sourceAgeHours === null) unknown.push("backup_age_unknown");
    else if (opts.sourceAgeHours > opts.maxBackupAgeHours) unknown.push("backup_copy_stale");
    else reasons.push("backup_copy_not_live");
  }
  if (tables_missing.length > 0) unknown.push("required_table_missing");

  const informational = new Set(["existing_cycles_flagged", "backup_copy_not_live"]);
  const holds = reasons.filter((r) => !informational.has(r));
  let ship: Verdict;
  if (unknown.length > 0) ship = "unknown";
  else if (holds.length > 0) ship = "hold";
  else ship = "go";

  return {
    meta: {
      script_version: SCRIPT_VERSION,
      db_opened_readonly: true,
      checked_at: (opts.now ?? new Date()).toISOString(),
      source: opts.source,
      source_age_hours: opts.sourceAgeHours,
      mode: opts.postDeploy ? "post-deploy" : "pre-release",
      expect_target: opts.expectTarget ?? null,
    },
    migrations: { highest_applied: highest, pending, gap_below_highest: gap, applied_without_file: appliedWithoutFile },
    tables_missing,
    tables: { request_idempotency_present: idemPresent },
    indexes: { ux_value_chain_link_edge_present: uxPresent, ux_value_chain_link_edge_live_present: uxLivePresent },
    counts: {
      value_chain_link: countOf(db, "value_chain_link"),
      target_costing_analysis: countOf(db, "target_costing_analysis"),
      request_idempotency: countOf(db, "request_idempotency"),
    },
    duplicate_edges: {
      by_ordered_pair: { groups: dupGroups, rows: dupRows },
      with_direction: { groups: dupDirGroups },
    },
    reverse_pairs: reverse,
    cycles: { projects_with_cycle: cycleProjects, edges_on_cycle: cycleEdges },
    target_costing: { gap_ratio_null: gapNull },
    prisma_drift: opts.prisma,
    verdicts: { ship_0204: ship, reasons: [...new Set([...reasons, ...unknown])] },
  };
}

export function exitCodeFor(report: Report): 0 | 1 | 2 {
  const v = report.verdicts.ship_0204;
  return v === "go" ? 0 : v === "hold" ? 1 : 2;
}

/** Parses the pre-deploy-YYYYMMDD-HHMMSS.db stamp (UTC) into age in hours, else null. */
export function backupAgeHours(dbPath: string, now: Date = new Date()): number | null {
  const m = basename(dbPath).match(/^pre-deploy-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.db$/);
  if (!m) return null;
  const t = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!);
  return Math.max(0, (now.getTime() - t) / 3_600_000);
}

/** Evidence-file gate: a fresh, matching "go" report. Returns exit code and a fixed reason. */
export function verifyEvidence(
  raw: string,
  maxAgeHours: number,
  now: Date = new Date(),
): { code: 0 | 1 | 2; reason: string } {
  let r: Partial<Report>;
  try {
    r = JSON.parse(raw);
  } catch {
    return { code: 2, reason: "evidence_unreadable" };
  }
  const checked = r.meta?.checked_at ? Date.parse(r.meta.checked_at) : NaN;
  if (!r.verdicts || Number.isNaN(checked)) return { code: 2, reason: "evidence_malformed" };
  if (r.verdicts.ship_0204 !== "go") return { code: 1, reason: "evidence_not_go" };
  if (checked > now.getTime() + 60_000) return { code: 1, reason: "evidence_from_future" };
  if ((now.getTime() - checked) / 3_600_000 > maxAgeHours) return { code: 1, reason: "evidence_stale" };
  if (r.meta?.db_opened_readonly !== true) return { code: 1, reason: "evidence_not_readonly" };
  return { code: 0, reason: "evidence_fresh_go" };
}

function runPrismaCheck(): PrismaResult {
  const p = Bun.spawnSync(["bun", "run", "db:prisma-check"], {
    cwd: REPO_ROOT,
    stdout: "pipe",
    stderr: "pipe",
    timeout: 180_000,
  });
  if (p.exitCode === 0) return "pass";
  if (p.exitCode === 1) return "drift";
  return "unknown";
}

function fileHash(path: string): string {
  const fd = openSync(path, "r");
  try {
    const hash = createHash("sha256");
    const buffer = Buffer.alloc(1024 * 1024);
    while (true) {
      const n = readSync(fd, buffer, 0, buffer.length, null);
      if (n === 0) break;
      hash.update(buffer.subarray(0, n));
    }
    return hash.digest("hex");
  } finally {
    closeSync(fd);
  }
}

/** Detect changes during an attested backup copy. This does not prove backup provenance. */
export function copyStableBackup(source: string, dest: string, copy: typeof copyFileSync = copyFileSync): void {
  const before = statSync(source, { bigint: true });
  const firstHash = fileHash(source);
  copy(source, dest);
  const copyHash = fileHash(dest);
  const lastHash = fileHash(source);
  const after = statSync(source, { bigint: true });
  if (
    before.dev !== after.dev ||
    before.ino !== after.ino ||
    before.size !== after.size ||
    before.mtimeNs !== after.mtimeNs ||
    before.ctimeNs !== after.ctimeNs ||
    firstHash !== lastHash ||
    firstHash !== copyHash
  )
    throw new Error("backup_changed_during_copy");
}

/** WAL sidecars a database may carry; both are copied, never written. */
const SIDECARS = ["-wal", "-shm"] as const;

/** A file's identity and bytes at one instant; proves a copy never wrote it. */
interface SourceState {
  dev: bigint;
  ino: bigint;
  size: bigint;
  mtimeNs: bigint;
  ctimeNs: bigint;
  sha256: string;
}

function sourceState(path: string): SourceState | null {
  if (!existsSync(path)) return null;
  const s = statSync(path, { bigint: true });
  return { dev: s.dev, ino: s.ino, size: s.size, mtimeNs: s.mtimeNs, ctimeNs: s.ctimeNs, sha256: fileHash(path) };
}

/** Fingerprints the database and every sidecar that exists, in a fixed order. */
function sourceStates(dbPath: string): (SourceState | null)[] {
  return [sourceState(dbPath), ...SIDECARS.map((ext) => sourceState(dbPath + ext))];
}

function sameSourceStates(before: (SourceState | null)[], after: (SourceState | null)[]): boolean {
  return before.every((a, i) => {
    const b = after[i] ?? null;
    if (a === null || b === null) return a === b;
    return (
      a.dev === b.dev &&
      a.ino === b.ino &&
      a.size === b.size &&
      a.mtimeNs === b.mtimeNs &&
      a.ctimeNs === b.ctimeNs &&
      a.sha256 === b.sha256
    );
  });
}

function sidecarHasContent(path: string): boolean {
  return existsSync(path) && statSync(path).size > 0;
}

/**
 * Initializes SQLite's coordination files on the DISPOSABLE copy only.
 * A database left in WAL mode by a cleanly stopped writer has no -shm, and a
 * read-only open of that copy fails with SQLITE_CANTOPEN. A short writable
 * open, closed immediately, creates the sidecars the read-only handle needs.
 * Nothing here can reach the named source: only the copy path is opened.
 */
function prepareDisposableCopy(dest: string): void {
  const writer = new Database(dest, { readwrite: true });
  try {
    // Forces the header and the coordination files; every check query still
    // runs through a separate read-only handle.
    writer.query("SELECT 1 FROM sqlite_master LIMIT 1").get();
  } finally {
    writer.close();
  }
}

/** Copies the database and its sidecars to a fresh temp dir; returns the copy path and a cleanup. */
export function snapshot(
  dbPath: string,
  verifiedStandalone = false,
  copy: typeof copyFileSync = copyFileSync,
): { path: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "prerelease-db-check-"));
  const dest = join(dir, "check.db");
  try {
    if (verifiedStandalone && sidecarHasContent(`${dbPath}-wal`)) throw new Error("active_wal_not_standalone");
    if (verifiedStandalone) {
      copyStableBackup(dbPath, dest);
      if (sidecarHasContent(`${dbPath}-wal`)) throw new Error("active_wal_not_standalone");
    } else {
      const before = sourceStates(dbPath);
      copy(dbPath, dest);
      for (const ext of SIDECARS) if (existsSync(dbPath + ext)) copy(dbPath + ext, dest + ext);
      // The attested path's guarantee, applied here too: what was read is what
      // was copied, and the named source's bytes and identity are unchanged.
      if (!sameSourceStates(before, sourceStates(dbPath))) throw new Error("source_changed_during_copy");
    }
    chmodSync(dest, 0o600);
    prepareDisposableCopy(dest);
    return {
      path: dest,
      cleanup: () => {
        rmSync(dir, { recursive: true, force: true });
      },
    };
  } catch (err) {
    rmSync(dir, { recursive: true, force: true });
    throw err;
  }
}

function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function usage(msg: string): number {
  console.error(`prerelease-db-check: ${msg}`);
  return 64;
}

export function main(argv: string[]): number {
  const evidence = arg(argv, "--require-prerelease-evidence");
  if (evidence !== undefined) {
    const max = Number(arg(argv, "--max-evidence-age-hours") ?? DEFAULT_MAX_AGE_HOURS);
    if (!Number.isFinite(max) || max <= 0) return usage("bad --max-evidence-age-hours");
    let raw: string;
    try {
      raw = readFileSync(evidence, "utf-8");
    } catch {
      console.log(JSON.stringify({ evidence: "evidence_unreadable" }));
      return 2;
    }
    const v = verifyEvidence(raw, max);
    console.log(JSON.stringify({ evidence: v.reason }));
    return v.code;
  }

  const dbPath = arg(argv, "--db");
  const source = arg(argv, "--source");
  if (!dbPath) return usage("--db <path> is required (no default, never the environment)");
  if (source !== "live" && source !== "backup-copy") return usage("--source must be live or backup-copy");
  const max = Number(arg(argv, "--max-backup-age-hours") ?? DEFAULT_MAX_AGE_HOURS);
  if (!Number.isFinite(max) || max <= 0) return usage("bad --max-backup-age-hours");
  const expectTarget = arg(argv, "--expect-target");
  if (expectTarget !== undefined && !/^\d{4}$/.test(expectTarget)) return usage("--expect-target must be NNNN");
  const migrationsDir = arg(argv, "--migrations-dir") ?? join(REPO_ROOT, "db/migrations");
  const postDeploy = argv.includes("--post-deploy");
  const verifiedStandalone = argv.includes("--verified-standalone-backup");
  if (verifiedStandalone && source !== "backup-copy")
    return usage("--verified-standalone-backup requires --source backup-copy");
  if (!existsSync(dbPath)) {
    console.log(JSON.stringify({ error: "db_not_found" }));
    return 2;
  }

  let snap: ReturnType<typeof snapshot> | null = null;
  let handle: Database | null = null;
  try {
    snap = snapshot(dbPath, verifiedStandalone);
    handle = new Database(snap.path, { readonly: true });
    const report = runChecks(handle, {
      migrationsDir,
      expectTarget,
      source,
      sourceAgeHours: source === "backup-copy" ? backupAgeHours(dbPath) : null,
      maxBackupAgeHours: max,
      postDeploy,
      prisma: runPrismaCheck(),
    });
    if (argv.includes("--summary")) {
      console.log(`ship_0204=${report.verdicts.ship_0204} reasons=${report.verdicts.reasons.join(",") || "none"}`);
    } else {
      console.log(JSON.stringify(report, null, 2));
    }
    return exitCodeFor(report);
  } catch (error) {
    const code =
      error instanceof Error &&
      ["active_wal_not_standalone", "backup_changed_during_copy", "source_changed_during_copy"].includes(error.message)
        ? error.message
        : "check_failed";
    console.log(JSON.stringify({ error: code }));
    return 2;
  } finally {
    handle?.close();
    snap?.cleanup();
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
