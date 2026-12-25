// Canonical row_ref helpers shared by the ledger writer, readers, provenance and
// KPI-exclusion joins (design 2026-12-19-training-demo-scenarios-design §6.2).
// The separator is SQLite's char(31) unit separator.
import type { Database } from "bun:sqlite";

export const ROW_REF_SEPARATOR = String.fromCharCode(31);

const SIMPLE_IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

function quoteIdent(name: string): string {
  if (SIMPLE_IDENT.test(name)) return name;
  return `"${name.replace(/"/g, '""')}"`;
}

function safeIdent(name: string, label: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`row_ref: invalid ${label} '${name}'`);
  return name;
}

/** Canonical row_ref value: PK values in PK-column order joined by char(31). */
export function canonicalRowRef(values: readonly unknown[]): string {
  if (values.length === 0) throw new Error("row_ref: at least one primary-key value is required");
  return values.map((v) => (v === null || v === undefined ? "" : String(v))).join(ROW_REF_SEPARATOR);
}

/** Primary-key column names in PRAGMA table_info pk order (1..N). */
export function pkColumns(db: Database, table: string): string[] {
  const cols = db.query(`PRAGMA table_info(${quoteIdent(table)})`).all() as Array<{ name: string; pk: number }>;
  const pk = cols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk);
  if (pk.length === 0) throw new Error(`row_ref: table '${table}' has no primary key`);
  return pk.map((c) => c.name);
}

/**
 * SQL expression producing the canonical row_ref for an aliased table row.
 * Single-column PK: `o.id`; composite PK: `pm.project_id || char(31) || pm.user_id`.
 */
export function rowRefSql(alias: string, _table: string, columns: readonly string[]): string {
  if (columns.length === 0) throw new Error("row_ref: at least one primary-key column is required");
  const a = alias ? `${safeIdent(alias, "alias")}.` : "";
  return columns.map((c) => a + quoteIdent(safeIdent(c, "column"))).join(" || char(31) || ");
}

/** Build a pk_json object from a full row's PK columns. */
export function pkJsonObject(row: Record<string, unknown>, columns: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of columns) out[c] = row[c] ?? null;
  return out;
}

/**
 * Shared KPI/provenance exclusion predicate: true when the aliased row is NOT
 * ledger-owned by a training scenario run. Uses the same row_ref SQL helper as
 * the ledger writer so single- and composite-key tables cannot drift.
 */
export function seededExclusionSql(table: string, alias: string, columns: readonly string[]): string {
  const tbl = table.replace(/'/g, "''");
  return `NOT EXISTS (SELECT 1 FROM training_scenario_owned_row trn_excl WHERE trn_excl.table_name = '${tbl}' AND trn_excl.row_ref = ${rowRefSql(alias, table, columns)})`;
}

/**
 * Provenance lookup: is (table, row_ref) owned by any training scenario run?
 * When runId is supplied the check is scoped to that run.
 */
export function isSeededRow(
  db: Database,
  table: string,
  rowRef: string,
  runId?: string,
): { seeded: boolean; seeded_run_id: string | null } {
  const hasLedger = db
    .query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'training_scenario_owned_row'")
    .get();
  if (!hasLedger) return { seeded: false, seeded_run_id: null };
  const row = (
    runId
      ? db
          .query(
            "SELECT run_id FROM training_scenario_owned_row WHERE run_id = ? AND table_name = ? AND row_ref = ? LIMIT 1",
          )
          .get(runId, table, rowRef)
      : db
          .query(
            "SELECT run_id FROM training_scenario_owned_row WHERE table_name = ? AND row_ref = ? ORDER BY created_at DESC LIMIT 1",
          )
          .get(table, rowRef)
  ) as { run_id: string } | null;
  return { seeded: !!row, seeded_run_id: row?.run_id ?? null };
}
