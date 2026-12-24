// Ownership-ledger plumbing: temporary AFTER INSERT/UPDATE capture triggers,
// table metadata, protected-table detection and FK child-first delete ordering.
// The ledger is the ONLY removal target set (no full-table text scans); see
// design 2026-12-19-training-demo-scenarios-design §6.2, §7.5.
import type { Database } from "bun:sqlite";
import { pkColumns, rowRefSql } from "./row-ref.ts";
import type { TrainingDisposition } from "./types.ts";

export const ACCESS_TABLES: ReadonlySet<string> = new Set(["project_member", "app_user_human_role", "insider_list"]);

/** Tables never captured into the ownership ledger (ledger/auth/account/session/token/internal). */
export const LEDGER_EXCLUDED_TABLES: ReadonlySet<string> = new Set([
  "training_scenario_run",
  "training_scenario_owned_row",
  "training_scenario_account",
  "app_user",
  "password_history",
  "session",
  "api_token",
  "oauth_code",
  "oauth_client",
  "share_link",
  "share_access",
  "dry_run_session",
  "schema_migrations",
  "md_locale",
]);

/** Explicitly protected append-only/gate/audit tables (also auto-detected from triggers). */
export const EXPLICIT_PROTECTED_TABLES: readonly string[] = [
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
  "gate_decision_stale",
  "waiver",
  "investment_decision",
  "closure_record",
  "report_snapshot",
  "decision",
  "project_policy_pin",
];

export function ident(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export interface FkEdge {
  from: string;
  table: string;
  to: string;
}

export interface TableMeta {
  columns: string[];
  pkCols: string[];
  fks: FkEdge[];
}

export function loadTables(db: Database): string[] {
  const rows = db
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[];
  return rows.map((r) => r.name);
}

export function loadTableMeta(db: Database, tables: string[]): Map<string, TableMeta> {
  const meta = new Map<string, TableMeta>();
  const tableSet = new Set(tables);
  for (const table of tables) {
    const columns = (db.query(`PRAGMA table_info(${ident(table)})`).all() as { name: string; pk: number }[]).map(
      (c) => c.name,
    );
    const pkCols = pkColumns(db, table);
    const fks = (
      db.query(`PRAGMA foreign_key_list(${ident(table)})`).all() as {
        table: string;
        from: string;
        to: string | null;
      }[]
    ).map((r) => {
      let to = r.to;
      if (!to && tableSet.has(r.table)) {
        const parentCols = (db.query(`PRAGMA table_info(${ident(r.table)})`).all() as { name: string; pk: number }[])
          .filter((c) => c.pk > 0)
          .sort((a, b) => a.pk - b.pk);
        to = parentCols[0]?.name ?? "rowid";
      }
      return { from: r.from, table: r.table, to: to ?? "rowid" };
    });
    meta.set(table, { columns, pkCols, fks });
  }
  return meta;
}

export function getTableMeta(db: Database, table: string): TableMeta {
  const meta = loadTableMeta(db, [table]).get(table);
  if (!meta) throw new Error(`training ledger: unknown table '${table}'`);
  return meta;
}

export function findProtectedTables(db: Database, tables: string[]): Set<string> {
  const protectedSet = new Set(EXPLICIT_PROTECTED_TABLES.filter((t) => tables.includes(t)));
  const triggers = db
    .query("SELECT tbl_name, sql FROM sqlite_master WHERE type = 'trigger' AND upper(sql) LIKE '%BEFORE DELETE%'")
    .all() as { tbl_name: string; sql: string }[];
  for (const { tbl_name, sql } of triggers) {
    const norm = sql.replace(/\s+/g, " ");
    if (
      /\bBEFORE DELETE ON ["`\w]+\s+BEGIN SELECT RAISE\(ABORT/i.test(norm) &&
      !/\bBEFORE DELETE ON ["`\w]+\s+WHEN\b/i.test(norm)
    ) {
      protectedSet.add(tbl_name);
    }
  }
  return protectedSet;
}

export function triggerName(kind: "ins" | "upd", table: string): string {
  // Deterministic, SQLite-safe trigger names.
  return `trg_training_own_${kind}_${table.replace(/[^A-Za-z0-9_]/g, "_")}`;
}

/**
 * Install temporary AFTER INSERT / AFTER UPDATE ownership-capture triggers on
 * every application table except the ledger/account/auth/session/token set.
 * Triggers are created inside the caller's transaction and dropped before
 * commit (or rolled back with the transaction on failure).
 */
export function installOwnershipTriggers(
  db: Database,
  opts: { runId: string; moduleId: string; now: string },
): string[] {
  const tables = loadTables(db);
  const installed: string[] = [];
  const runLit = sqlLiteral(opts.runId);
  const moduleLit = sqlLiteral(opts.moduleId);
  const nowLit = sqlLiteral(opts.now);
  for (const table of tables) {
    if (LEDGER_EXCLUDED_TABLES.has(table)) continue;
    if (table.startsWith("sqlite_")) continue;
    let pkCols: string[];
    try {
      pkCols = pkColumns(db, table);
    } catch {
      continue; // skip tables without a primary key (none in current schema)
    }
    const tableLit = sqlLiteral(table);
    const refExpr = rowRefSql("NEW", table, pkCols);
    const pkObjectExpr = `json_object(${pkCols.map((c) => `${sqlLiteral(c)}, NEW.${ident(c)}`).join(", ")})`;
    for (const kind of ["ins", "upd"] as const) {
      const name = triggerName(kind, table);
      const event = kind === "ins" ? "AFTER INSERT" : "AFTER UPDATE";
      db.run(
        `CREATE TRIGGER ${ident(name)} ${event} ON ${ident(table)}
         FOR EACH ROW
         WHEN NOT EXISTS (
           SELECT 1 FROM training_scenario_owned_row
            WHERE run_id = ${runLit} AND table_name = ${tableLit} AND row_ref = ${refExpr}
         )
         BEGIN
           INSERT INTO training_scenario_owned_row
             (run_id, table_name, pk_json, row_ref, module_id, disposition, created_at, updated_at)
           VALUES (${runLit}, ${tableLit}, ${pkObjectExpr}, ${refExpr}, ${moduleLit}, 'active', ${nowLit}, ${nowLit});
         END`,
      );
      installed.push(name);
    }
  }
  return installed;
}

export function dropOwnershipTriggers(db: Database, names: readonly string[]): void {
  for (const name of names) {
    db.run(`DROP TRIGGER IF EXISTS ${ident(name)}`);
  }
}

/** Defensive cleanup for a failed apply/rollback (drops any leftover capture triggers). */
export function dropAllOwnershipTriggers(db: Database): void {
  const rows = db
    .query("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'trg_training_own_%'")
    .all() as { name: string }[];
  for (const r of rows) db.run(`DROP TRIGGER IF EXISTS ${ident(r.name)}`);
}

export interface LedgerEntry {
  runId: string;
  tableName: string;
  pkJson: string;
  rowRef: string;
  moduleId: string;
  disposition: TrainingDisposition;
  createdAt: string;
  updatedAt: string;
}

export function insertLedgerRow(db: Database, e: LedgerEntry): void {
  db.run(
    `INSERT INTO training_scenario_owned_row
       (run_id, table_name, pk_json, row_ref, module_id, disposition, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    [e.runId, e.tableName, e.pkJson, e.rowRef, e.moduleId, e.disposition, e.createdAt, e.updatedAt],
  );
}

/** Copy still-existing retained ledger rows from a previous removed run into the new run (re-apply reuse). */
export function copyRetainedLedgerRows(
  db: Database,
  fromRunId: string,
  toRunId: string,
  moduleId: string,
  now: string,
): number {
  const prior = db
    .query(
      `SELECT table_name, pk_json, row_ref, module_id, disposition
         FROM training_scenario_owned_row
        WHERE run_id = ? AND disposition != 'deleted'`,
    )
    .all(fromRunId) as Array<{
    table_name: string;
    pk_json: string;
    row_ref: string;
    module_id: string;
    disposition: string;
  }>;
  let copied = 0;
  const tables = new Set(loadTables(db));
  for (const row of prior) {
    if (!tables.has(row.table_name)) continue;
    let pk: Record<string, unknown>;
    try {
      pk = JSON.parse(row.pk_json) as Record<string, unknown>;
    } catch {
      continue;
    }
    const meta = loadTableMeta(db, [row.table_name]).get(row.table_name)!;
    const where = meta.pkCols.map((c) => `${ident(c)} = ?`).join(" AND ");
    const values = meta.pkCols.map((c) => pk[c] as string | number | null);
    const exists = db.query(`SELECT 1 FROM ${ident(row.table_name)} WHERE ${where} LIMIT 1`).get(...values);
    if (!exists) continue;
    const res = db.run(
      `INSERT INTO training_scenario_owned_row
         (run_id, table_name, pk_json, row_ref, module_id, disposition, created_at, updated_at)
       VALUES (?,?,?,?,?, 'active', ?, ?)
       ON CONFLICT (run_id, table_name, row_ref) DO NOTHING`,
      [toRunId, row.table_name, row.pk_json, row.row_ref, moduleId, now, now],
    );
    copied += Number(res.changes);
  }
  return copied;
}

/**
 * Child-first delete order for a set of candidate tables, so FK CASCADE never
 * hides rows and exact per-row delete counts hold.
 */
export function topoDeleteOrder(candidateTables: string[], meta: Map<string, TableMeta>): string[] {
  const set = new Set(candidateTables);
  const childrenOf = new Map<string, Set<string>>();
  for (const table of candidateTables) {
    const m = meta.get(table);
    if (!m) continue;
    for (const fk of m.fks) {
      if (fk.table === table || !set.has(fk.table)) continue;
      let children = childrenOf.get(fk.table);
      if (!children) {
        children = new Set<string>();
        childrenOf.set(fk.table, children);
      }
      children.add(table);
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
