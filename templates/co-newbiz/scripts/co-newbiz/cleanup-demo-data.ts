#!/usr/bin/env bun
// @version 1.0.1
/**
 * One-off cleanup of the S1-S12 Brownfield demo chain (`demo-s1-s12-*`) from a
 * live/operational SQLite database.
 *
 * Usage:
 *   bun scripts/co-newbiz/cleanup-demo-data.ts [--db-path <path>] [--apply] [--backup-dir <dir>] [--json]
 *
 * Safety:
 * - Default is dry-run (read-only connection, prints row counts per table/step).
 * - Refuses to run unless the target DB contains the exact demo project id
 *   `demo-s1-s12-project` with its demo metadata.
 * - --apply runs tombstone + deletes + audit insert in ONE transaction, verifies
 *   `PRAGMA foreign_key_check` is empty before commit, and rolls back on error.
 * - Append-only/protected tables (audit_log, gate_decision, gate_decision_snapshot,
 *   gate_brief_record, gate_decision_s1_reference, condition_precedent, s5_plan_pin,
 *   ... detected from unconditional BEFORE DELETE triggers) are never deleted or
 *   modified; rows they FK-reference are preserved as well.
 * - Idempotent: a second run finds no mutable demo rows and exits as a no-op
 *   without writing another audit row.
 * - `--backup-dir <dir>` takes a sqlite3 `.backup` snapshot before applying
 *   (optional; without it the CLI prints a reminder to ensure a backup exists).
 * - Never drops/disables triggers.
 */
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { appendAudit } from "../../db/lib/access-control.ts";

export const DELETE_ACTOR = "system:demo-cleanup";
export const TOMBSTONE_BY = "demo-cleanup";
export const TOMBSTONE_REASON = "S1-S12 demo seed cleanup";

export const DEMO_IDS = {
  industry: "demo-s1-s12-industry",
  company: "demo-s1-s12-company",
  analysis: "demo-s1-s12-analysis",
  version: "demo-s1-s12-analysis-v1",
  opportunity: "demo-s1-s12-opportunity",
  project: "demo-s1-s12-project",
  killedOpportunity: "demo-s1-s12-killed-opportunity",
  governanceDoc: "demo-govdoc-neb-policy",
} as const;

const DEMO_LIKE = "%demo-s1-s12%";

/** Tables the task/ADR invariants declare append-only regardless of trigger drift. */
const EXPLICIT_PROTECTED_TABLES = [
  "audit_log",
  "gate_decision",
  "gate_decision_snapshot",
  "gate_brief_record",
  "gate_decision_s1_reference",
  "condition_precedent",
  "s5_plan_pin",
  "kill_criteria_override",
  "project_reconfirm_requirement",
  "deal_archive",
  "base_rate",
  "dart_credit_rating_snapshot",
  "dart_disclosure",
  "gate_integrity_cutoff",
] as const;

export interface CleanupOptions {
  dbPath?: string;
  apply?: boolean;
  backupDir?: string;
  now?: string;
}

export interface CleanupPlan {
  dbPath: string;
  guard: { projectId: string; projectNo: string; alreadyTombstoned: boolean };
  tombstone: { table: "md_project"; id: string; needsUpdate: boolean };
  deletesByTable: Record<string, number>;
  totalDeletes: number;
  preservedImmutable: Record<string, number>;
  preservedFkParents: Record<string, number>;
  skippedCompany: { id: string; reason: string } | null;
  skippedGovernanceDoc: { id: string; reason: string } | null;
  noop: boolean;
}

export interface CleanupResult extends CleanupPlan {
  applied: boolean;
  auditId: string | null;
  backupFile: string | null;
  foreignKeyViolations: number;
}

interface TableMeta {
  columns: string[];
  fks: { from: string; table: string; to: string }[];
}

function ident(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function openDb(dbPath: string, readonly: boolean): Database {
  if (!existsSync(dbPath)) throw new Error(`Database not found: ${dbPath}`);
  const db = new Database(dbPath, { readonly });
  db.run("PRAGMA busy_timeout = 5000");
  if (!readonly) db.run("PRAGMA foreign_keys = ON");
  return db;
}

function loadTables(db: Database): string[] {
  const rows = db
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[];
  return rows.map((r) => r.name);
}

function loadMeta(db: Database, tables: string[]): Map<string, TableMeta> {
  const meta = new Map<string, TableMeta>();
  for (const table of tables) {
    const columns = (db.query(`PRAGMA table_info(${ident(table)})`).all() as { name: string }[]).map((c) => c.name);
    const fks = (
      db.query(`PRAGMA foreign_key_list(${ident(table)})`).all() as {
        table: string;
        from: string;
        to: string | null;
      }[]
    ).map((r) => {
      let to = r.to;
      if (!to) {
        const pk = db.query(`PRAGMA table_info(${ident(r.table)})`).all() as { name: string; pk: number }[];
        to = pk.find((c) => c.pk > 0)?.name ?? "rowid";
      }
      return { from: r.from, table: r.table, to };
    });
    meta.set(table, { columns, fks });
  }
  return meta;
}

function findProtectedTables(db: Database, tables: string[]): Set<string> {
  const protectedTables = new Set<string>(EXPLICIT_PROTECTED_TABLES.filter((t) => tables.includes(t)));
  const triggers = db
    .query("SELECT tbl_name, sql FROM sqlite_master WHERE type = 'trigger' AND upper(sql) LIKE '%BEFORE DELETE%'")
    .all() as { tbl_name: string; sql: string }[];
  for (const { tbl_name, sql } of triggers) {
    const norm = sql.replace(/\s+/g, " ");
    // Unconditional BEFORE DELETE abort trigger => the table is immutable.
    if (
      /\bBEFORE DELETE ON ["`\w]+\s+BEGIN SELECT RAISE\(ABORT/i.test(norm) &&
      !/\bBEFORE DELETE ON ["`\w]+\s+WHEN\b/i.test(norm)
    ) {
      protectedTables.add(tbl_name);
    }
  }
  return protectedTables;
}

function findDemoMatches(db: Database, meta: Map<string, TableMeta>, table: string): number[] {
  const columns = meta.get(table)?.columns ?? [];
  if (columns.length === 0) return [];
  const cond = columns.map((c) => `CAST(${ident(c)} AS TEXT) LIKE ?`).join(" OR ");
  const rows = db
    .query(`SELECT rowid AS rid FROM ${ident(table)} WHERE ${cond}`)
    .all(...columns.map(() => DEMO_LIKE)) as { rid: number }[];
  return rows.map((r) => r.rid);
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function rowidsByValue(db: Database, table: string, col: string, values: string[]): number[] {
  if (values.length === 0) return [];
  const out: number[] = [];
  for (const part of chunk(values, 400)) {
    const placeholders = part.map(() => "?").join(",");
    const rows = db
      .query(`SELECT rowid AS rid FROM ${ident(table)} WHERE ${ident(col)} IN (${placeholders})`)
      .all(...part) as { rid: number }[];
    for (const r of rows) out.push(r.rid);
  }
  return out;
}

function addRows(map: Map<string, Set<number>>, table: string, rowids: number[]): boolean {
  if (rowids.length === 0) return false;
  let set = map.get(table);
  if (!set) {
    set = new Set<number>();
    map.set(table, set);
  }
  let changed = false;
  for (const rid of rowids) {
    if (!set.has(rid)) {
      set.add(rid);
      changed = true;
    }
  }
  return changed;
}

function countMap(map: Map<string, Set<number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [table, set] of [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (set.size > 0) out[table] = set.size;
  }
  return out;
}

/** md_project's opportunity/company links are detached by the tombstone UPDATE,
 *  so they must not force preserving those targets during FK-ancestor closure. */
function isDetachedEdge(table: string, col: string): boolean {
  return table === "md_project" && (col === "source_opportunity_id" || col === "company_id");
}

function computePreservedAncestors(
  db: Database,
  meta: Map<string, TableMeta>,
  protectedTables: Set<string>,
): Map<string, Set<number>> {
  const preserve = new Map<string, Set<number>>();
  // 1) Every row referenced by an FK from a protected table must survive.
  for (const table of protectedTables) {
    const m = meta.get(table);
    if (!m) continue;
    for (const fk of m.fks) {
      if (!meta.has(fk.table)) continue;
      const rows = db
        .query(
          `SELECT DISTINCT p.rowid AS rid
             FROM ${ident(fk.table)} p
            WHERE p.${ident(fk.to)} IN (
              SELECT ${ident(fk.from)} FROM ${ident(table)} WHERE ${ident(fk.from)} IS NOT NULL
            )`,
        )
        .all() as { rid: number }[];
      addRows(
        preserve,
        fk.table,
        rows.map((r) => r.rid),
      );
    }
  }
  // 2) Ancestors of preserved rows (parents of preserved rows) must survive too.
  let changed = true;
  while (changed) {
    changed = false;
    for (const [table, rids] of [...preserve.entries()]) {
      const m = meta.get(table);
      if (!m) continue;
      for (const fk of m.fks) {
        if (!meta.has(fk.table)) continue;
        if (isDetachedEdge(table, fk.from)) continue;
        const ids = new Set<string>();
        for (const part of chunk([...rids], 400)) {
          const placeholders = part.map(() => "?").join(",");
          const rows = db
            .query(
              `SELECT DISTINCT ${ident(fk.from)} AS v FROM ${ident(table)}
                WHERE rowid IN (${placeholders}) AND ${ident(fk.from)} IS NOT NULL`,
            )
            .all(...part) as { v: string }[];
          for (const r of rows) ids.add(String(r.v));
        }
        if (ids.size === 0) continue;
        for (const part of chunk([...ids], 400)) {
          const placeholders = part.map(() => "?").join(",");
          const rows = db
            .query(`SELECT rowid AS rid FROM ${ident(fk.table)} WHERE ${ident(fk.to)} IN (${placeholders})`)
            .all(...part) as { rid: number }[];
          if (
            addRows(
              preserve,
              fk.table,
              rows.map((r) => r.rid),
            )
          )
            changed = true;
        }
      }
    }
  }
  return preserve;
}

function referencedByRows(
  db: Database,
  meta: Map<string, TableMeta>,
  tables: string[],
  parentTable: string,
  parentIdValue: string,
  excluded: Map<string, Set<number>>,
): number {
  let count = 0;
  for (const table of tables) {
    const m = meta.get(table);
    if (!m) continue;
    for (const fk of m.fks) {
      if (fk.table !== parentTable) continue;
      const rows = db
        .query(`SELECT rowid AS rid FROM ${ident(table)} WHERE ${ident(fk.from)} = ?`)
        .all(parentIdValue) as { rid: number }[];
      const excludedRows = excluded.get(table);
      for (const r of rows) {
        // md_project.company_id is detached in the tombstone step, not deleted.
        if (table === "md_project" && parentTable === "md_company") continue;
        if (excludedRows?.has(r.rid)) continue;
        count += 1;
      }
    }
  }
  return count;
}

function topoDeleteOrder(candidateTables: string[], meta: Map<string, TableMeta>): string[] {
  // Child tables first (so FK ON DELETE CASCADE does not hide rows and delete
  // counts stay exact); deferred FK checks allow child-before-parent deletes.
  const set = new Set(candidateTables);
  const childrenOf = new Map<string, Set<string>>();
  for (const table of candidateTables) {
    const m = meta.get(table);
    if (!m) continue;
    for (const fk of m.fks) {
      if (fk.table === table || !set.has(fk.table)) continue;
      let set2 = childrenOf.get(fk.table);
      if (!set2) {
        set2 = new Set<string>();
        childrenOf.set(fk.table, set2);
      }
      set2.add(table);
    }
  }
  const visited = new Set<string>();
  const order: string[] = [];
  const visit = (table: string) => {
    if (visited.has(table)) return;
    visited.add(table);
    for (const child of [...(childrenOf.get(table) ?? [])].sort()) visit(child);
    order.push(table);
  };
  for (const table of [...candidateTables].sort()) visit(table);
  return order;
}

function computePlan(
  db: Database,
  dbPath: string,
  now: string,
): { plan: CleanupPlan; candidates: Map<string, Set<number>>; meta: Map<string, TableMeta> } {
  const tables = loadTables(db);
  if (!tables.includes("md_project")) throw new Error("Refusing: md_project table not found (not a co-newbiz DB?)");
  const projectRows = db
    .query(
      `SELECT id, project_no, project_name, deleted_at, deleted_by, delete_reason, source_opportunity_id, company_id
         FROM md_project WHERE id = ?`,
    )
    .all(DEMO_IDS.project) as {
    id: string;
    project_no: string | null;
    project_name: string | null;
    deleted_at: string | null;
    deleted_by: string | null;
    delete_reason: string | null;
    source_opportunity_id: string | null;
    company_id: string | null;
  }[];
  if (projectRows.length === 0) {
    throw new Error(
      `Refusing: target database does not contain the exact demo project id '${DEMO_IDS.project}'. This script only cleans the exact S1-S12 demo chain ids.`,
    );
  }
  const project = projectRows[0];
  const looksLikeDemo =
    project.project_no === "DEMO-S1-S12" ||
    project.project_name === "S1-S12 데모 Brownfield 프로젝트" ||
    project.deleted_by === TOMBSTONE_BY ||
    project.delete_reason === TOMBSTONE_REASON;
  if (!looksLikeDemo) {
    throw new Error(
      `Refusing: md_project '${DEMO_IDS.project}' does not carry the expected S1-S12 demo metadata (project_no/project_name mismatch).`,
    );
  }

  const meta = loadMeta(db, tables);
  const protectedTables = findProtectedTables(db, tables);
  const protectedList = [...protectedTables];
  const mutableTables = tables.filter((t) => !protectedTables.has(t));

  // Direct demo-id matches (text scan); protected tables are only reported.
  const initial = new Map<string, Set<number>>();
  const preservedImmutable = new Map<string, Set<number>>();
  for (const table of tables) {
    const matches = findDemoMatches(db, meta, table);
    if (matches.length === 0) continue;
    if (protectedTables.has(table)) addRows(preservedImmutable, table, matches);
    else if (table !== "md_company" && table !== "md_project") addRows(initial, table, matches);
  }
  // Protected rows that reference a demo row through FK (e.g. a gdsr row whose
  // artifact_pins_json is clean but which points at a demo decision/version).
  let protectedRelatedChanged = true;
  while (protectedRelatedChanged) {
    protectedRelatedChanged = false;
    for (const table of protectedList) {
      const m = meta.get(table);
      if (!m) continue;
      for (const fk of m.fks) {
        const parentRows = [...(initial.get(fk.table) ?? []), ...(preservedImmutable.get(fk.table) ?? [])];
        if (parentRows.length === 0) continue;
        const values = new Set<string>();
        for (const part of chunk(parentRows, 400)) {
          const placeholders = part.map(() => "?").join(",");
          const rows = db
            .query(`SELECT DISTINCT ${ident(fk.to)} AS v FROM ${ident(fk.table)} WHERE rowid IN (${placeholders})`)
            .all(...part) as { v: string }[];
          for (const r of rows) if (r.v != null) values.add(String(r.v));
        }
        if (values.size === 0) continue;
        for (const part of chunk([...values], 400)) {
          const placeholders = part.map(() => "?").join(",");
          const rows = db
            .query(`SELECT rowid AS rid FROM ${ident(table)} WHERE ${ident(fk.from)} IN (${placeholders})`)
            .all(...part) as { rid: number }[];
          if (
            addRows(
              preservedImmutable,
              table,
              rows.map((r) => r.rid),
            )
          )
            protectedRelatedChanged = true;
        }
      }
    }
  }

  // FK child closure: anything referencing a demo row is part of the chain.
  const candidates = new Map<string, Set<number>>();
  for (const [t, set] of initial.entries()) addRows(candidates, t, [...set]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [parentTable, parentSet] of [...candidates.entries()]) {
      if (parentSet.size === 0) continue;
      for (const table of mutableTables) {
        if (table === "md_project" || table === "md_company") continue;
        const m = meta.get(table);
        if (!m) continue;
        for (const fk of m.fks) {
          if (fk.table !== parentTable) continue;
          const values = new Set<string>();
          for (const part of chunk([...parentSet], 400)) {
            const placeholders = part.map(() => "?").join(",");
            const rows = db
              .query(`SELECT DISTINCT ${ident(fk.to)} AS v FROM ${ident(parentTable)} WHERE rowid IN (${placeholders})`)
              .all(...part) as { v: string }[];
            for (const r of rows) if (r.v != null) values.add(String(r.v));
          }
          if (values.size === 0) continue;
          if (addRows(candidates, table, rowidsByValue(db, table, fk.from, [...values]))) changed = true;
        }
      }
    }
  }

  // assumption has no FK to run — delete rows for any run of the demo project.
  if (tables.includes("assumption") && tables.includes("run")) {
    const demoRunRows = db.query(`SELECT id FROM run WHERE project_id = ?`).all(DEMO_IDS.project) as { id: string }[];
    if (demoRunRows.length > 0) {
      addRows(
        candidates,
        "assumption",
        rowidsByValue(
          db,
          "assumption",
          "run_id",
          demoRunRows.map((r) => r.id),
        ),
      );
    }
  }

  // Preserve protected rows and all ancestors referenced by them.
  const preserve = computePreservedAncestors(db, meta, protectedTables);
  for (const [table, set] of preserve.entries()) {
    const c = candidates.get(table);
    if (!c) continue;
    for (const rid of set) c.delete(rid);
    if (c.size === 0) candidates.delete(table);
  }

  // Conditional md_company delete: only if no remaining FK references exist
  // after the tombstone detaches md_project.company_id and candidate rows go.
  let skippedCompany: CleanupPlan["skippedCompany"] = null;
  if (tables.includes("md_company")) {
    const companyRows = db.query(`SELECT rowid AS rid FROM md_company WHERE id = ?`).all(DEMO_IDS.company) as {
      rid: number;
    }[];
    if (companyRows.length > 0) {
      const refs = referencedByRows(db, meta, tables, "md_company", DEMO_IDS.company, candidates);
      if (refs === 0)
        addRows(
          candidates,
          "md_company",
          companyRows.map((r) => r.rid),
        );
      else skippedCompany = { id: DEMO_IDS.company, reason: `${refs} remaining FK reference(s)` };
    }
  }

  // Conditional demo governance_doc delete: only the seed-created demo reference
  // row, and only once the demo waiver is gone and nothing else references it.
  let skippedGovernanceDoc: CleanupPlan["skippedGovernanceDoc"] = null;
  if (tables.includes("governance_doc")) {
    const docRows = db.query(`SELECT rowid AS rid FROM governance_doc WHERE id = ?`).all(DEMO_IDS.governanceDoc) as {
      rid: number;
    }[];
    if (docRows.length > 0) {
      const refs = referencedByRows(db, meta, tables, "governance_doc", DEMO_IDS.governanceDoc, candidates);
      if (refs === 0)
        addRows(
          candidates,
          "governance_doc",
          docRows.map((r) => r.rid),
        );
      else skippedGovernanceDoc = { id: DEMO_IDS.governanceDoc, reason: `${refs} remaining FK reference(s)` };
    }
  }

  const deletesByTableMap = new Map<string, Set<number>>();
  for (const [t, set] of candidates.entries()) if (set.size > 0) deletesByTableMap.set(t, set);
  const deletesByTable = countMap(deletesByTableMap);
  const totalDeletes = Object.values(deletesByTable).reduce((a, b) => a + b, 0);

  const targetDeletedAt = project.deleted_at ?? now;
  const needsUpdate =
    project.deleted_at !== targetDeletedAt ||
    project.deleted_by !== TOMBSTONE_BY ||
    project.delete_reason !== TOMBSTONE_REASON ||
    project.source_opportunity_id !== null ||
    project.company_id !== null;

  // Report direct matches that were preserved because an immutable row needs them.
  const preservedFkParents: Record<string, number> = {};
  for (const [t, set] of [...initial.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const deletedSet = new Set(candidates.get(t) ?? []);
    const preservedCount = [...set].filter((rid) => !deletedSet.has(rid)).length;
    if (preservedCount > 0) preservedFkParents[t] = preservedCount;
  }

  const noop = !needsUpdate && totalDeletes === 0;
  const plan: CleanupPlan = {
    dbPath,
    guard: {
      projectId: project.id,
      projectNo: project.project_no ?? "",
      alreadyTombstoned:
        project.deleted_at !== null && project.source_opportunity_id === null && project.company_id === null,
    },
    tombstone: { table: "md_project", id: DEMO_IDS.project, needsUpdate },
    deletesByTable,
    totalDeletes,
    preservedImmutable: countMap(preservedImmutable),
    preservedFkParents,
    skippedCompany,
    skippedGovernanceDoc,
    noop,
  };
  return { plan, candidates: deletesByTableMap, meta };
}

export function buildCleanupPlan(db: Database, dbPath: string, now = new Date().toISOString()): CleanupPlan {
  return computePlan(db, dbPath, now).plan;
}

function makeBackup(dbPath: string, backupDir: string): string {
  mkdirSync(backupDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupFile = join(backupDir, `${basename(dbPath)}.${timestamp}.bak`);
  const sqlite3 = Bun.spawnSync({
    cmd: ["sqlite3", dbPath, `.backup ${sqlString(backupFile)}`],
    stdout: "pipe",
    stderr: "pipe",
  });
  if (sqlite3.exitCode !== 0) {
    const err = new TextDecoder().decode(sqlite3.stderr);
    throw new Error(`sqlite3 .backup failed (exit ${sqlite3.exitCode}): ${err.trim()}`);
  }
  if (!existsSync(backupFile) || statSync(backupFile).size === 0) {
    throw new Error(`Backup file was not created or is empty: ${backupFile}`);
  }
  return backupFile;
}

export function cleanupDemoData(opts: CleanupOptions = {}): CleanupResult {
  const dbPath = opts.dbPath ?? process.env.CO_NEWBIZ_DB_PATH ?? "db/data/co-newbiz.sqlite";
  const apply = opts.apply ?? false;
  const now = opts.now ?? new Date().toISOString();
  let backupFile: string | null = null;
  let auditId: string | null = null;

  if (!apply) {
    const db = openDb(dbPath, true);
    try {
      const plan = computePlan(db, dbPath, now).plan;
      return { ...plan, applied: false, auditId: null, backupFile: null, foreignKeyViolations: 0 };
    } finally {
      db.close();
    }
  }

  if (opts.backupDir) backupFile = makeBackup(dbPath, opts.backupDir);

  const db = openDb(dbPath, false);
  try {
    const { plan, candidates, meta } = computePlan(db, dbPath, now);
    const tables = loadTables(db);
    const protectedTables = findProtectedTables(db, tables);
    let actualDeletes = 0;
    let foreignKeyViolations = 0;

    db.transaction(() => {
      db.run("PRAGMA defer_foreign_keys = ON");

      // Tombstone md_project + detach opportunity/company links first.
      if (plan.tombstone.needsUpdate) {
        db.run(
          `UPDATE md_project
              SET deleted_at = COALESCE(deleted_at, ?),
                  deleted_by = ?,
                  delete_reason = ?,
                  source_opportunity_id = NULL,
                  company_id = NULL
            WHERE id = ?`,
          [now, TOMBSTONE_BY, TOMBSTONE_REASON, DEMO_IDS.project],
        );
      }

      const candidateTables = [...candidates.keys()].filter((t) => !protectedTables.has(t));
      const order = topoDeleteOrder(candidateTables, meta);
      for (const table of order) {
        const rids = [...(candidates.get(table) ?? [])];
        if (rids.length === 0) continue;
        let deletedForTable = 0;
        for (const part of chunk(rids, 400)) {
          const placeholders = part.map(() => "?").join(",");
          const res = db.run(`DELETE FROM ${ident(table)} WHERE rowid IN (${placeholders})`, part);
          deletedForTable += Number(res.changes);
        }
        actualDeletes += deletedForTable;
      }

      if (!plan.noop) {
        const summary = Object.entries(plan.deletesByTable)
          .map(([t, n]) => `${t}=${n}`)
          .join(",");
        const target = `demo-s1-s12 cleanup project=${DEMO_IDS.project} tombstone=${plan.tombstone.needsUpdate ? 1 : 0} rows=${plan.totalDeletes} tables=${Object.keys(plan.deletesByTable).length}${summary ? ` [${summary}]` : ""}`;
        auditId = appendAudit(db, { actor: DELETE_ACTOR, action: "demo_cleanup", target, now });
      }

      const fkIssues = db.query("PRAGMA foreign_key_check").all();
      foreignKeyViolations = fkIssues.length;
      if (foreignKeyViolations > 0) {
        throw new Error(
          `PRAGMA foreign_key_check reported ${foreignKeyViolations} violation(s); rolling back: ${JSON.stringify(fkIssues.slice(0, 5))}`,
        );
      }
    })();

    return {
      ...plan,
      applied: true,
      auditId,
      backupFile,
      foreignKeyViolations,
      // If cascades/trigger behavior ever differ, actual counts stay visible.
      totalDeletes: actualDeletes,
    };
  } finally {
    db.close();
  }
}

export function formatPlan(plan: CleanupResult | CleanupPlan, mode: "DRY-RUN" | "APPLIED"): string {
  const lines: string[] = [];
  lines.push(`[cleanup-demo-data] mode=${mode} database=${plan.dbPath}`);
  lines.push(
    `guard: ok — project id=${plan.guard.projectId} project_no=${plan.guard.projectNo} alreadyTombstoned=${plan.guard.alreadyTombstoned}`,
  );
  lines.push(
    `tombstone md_project: ${plan.tombstone.needsUpdate ? "1 row (set deleted_at/deleted_by/delete_reason, detach opportunity/company links)" : "0 (already tombstoned)"}`,
  );
  if (plan.noop) {
    lines.push("no-op: no mutable demo rows or tombstone changes found.");
  } else {
    lines.push(`delete rows: ${plan.totalDeletes} across ${Object.keys(plan.deletesByTable).length} table(s)`);
    for (const [table, n] of Object.entries(plan.deletesByTable)) lines.push(`  ${String(n).padStart(5)}  ${table}`);
  }
  const immutableEntries = Object.entries(plan.preservedImmutable);
  lines.push(`preserved immutable rows (append-only triggers): ${immutableEntries.reduce((a, [, n]) => a + n, 0)}`);
  for (const [table, n] of immutableEntries) lines.push(`  ${String(n).padStart(5)}  ${table}`);
  const parentEntries = Object.entries(plan.preservedFkParents);
  if (parentEntries.length > 0) {
    lines.push(`preserved FK parents referenced by immutable rows: ${parentEntries.reduce((a, [, n]) => a + n, 0)}`);
    for (const [table, n] of parentEntries) lines.push(`  ${String(n).padStart(5)}  ${table}`);
  }
  if (plan.skippedCompany) lines.push(`skipped md_company ${plan.skippedCompany.id}: ${plan.skippedCompany.reason}`);
  if (plan.skippedGovernanceDoc)
    lines.push(`skipped governance_doc ${plan.skippedGovernanceDoc.id}: ${plan.skippedGovernanceDoc.reason}`);
  if ("applied" in plan && plan.applied) {
    lines.push(
      `applied: auditId=${plan.auditId ?? "(none)"} backup=${plan.backupFile ?? "(none)"} fk_check_violations=${plan.foreignKeyViolations}`,
    );
  }
  return lines.join("\n");
}

function parseArgs(argv: string[]): {
  dbPath?: string;
  apply: boolean;
  backupDir?: string;
  json: boolean;
  help: boolean;
} {
  const out: { dbPath?: string; apply: boolean; backupDir?: string; json: boolean; help: boolean } = {
    apply: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--apply") out.apply = true;
    else if (arg === "--json") out.json = true;
    else if (arg === "--help" || arg === "-h") out.help = true;
    else if (arg === "--db-path") out.dbPath = argv[++i];
    else if (arg === "--backup-dir") out.backupDir = argv[++i];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return out;
}

if (import.meta.main) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      "Usage: bun scripts/co-newbiz/cleanup-demo-data.ts [--db-path <path>] [--apply] [--backup-dir <dir>] [--json]",
    );
    process.exit(0);
  }
  if (args.apply && !args.backupDir) {
    console.error("[cleanup-demo-data] WARNING: --apply without --backup-dir; make sure you have a DB backup first.");
  }
  try {
    if (args.apply) {
      const result = cleanupDemoData({
        dbPath: args.dbPath,
        apply: true,
        backupDir: args.backupDir,
      });
      if (args.json) console.log(JSON.stringify(result, null, 2));
      else console.log(formatPlan(result, "APPLIED"));
    } else {
      const result = cleanupDemoData({ dbPath: args.dbPath, apply: false });
      if (args.json) console.log(JSON.stringify(result, null, 2));
      else console.log(formatPlan(result, "DRY-RUN"));
      console.log("[cleanup-demo-data] dry-run only — pass --apply to execute.");
    }
  } catch (err) {
    console.error(`[cleanup-demo-data] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
