import type { Database } from "bun:sqlite";
import type { TrainingRunRow } from "./types.ts";

export function getRunById(db: Database, runId: string): TrainingRunRow | null {
  return (db.query("SELECT * FROM training_scenario_run WHERE id = ?").get(runId) as TrainingRunRow | null) ?? null;
}

export function getActiveRun(db: Database, scenarioId: string): TrainingRunRow | null {
  return (
    (db
      .query("SELECT * FROM training_scenario_run WHERE scenario_id = ? AND status = 'active' LIMIT 1")
      .get(scenarioId) as TrainingRunRow | null) ?? null
  );
}

export function getLatestRun(db: Database, scenarioId: string): TrainingRunRow | null {
  return (
    (db
      .query("SELECT * FROM training_scenario_run WHERE scenario_id = ? ORDER BY run_seq DESC LIMIT 1")
      .get(scenarioId) as TrainingRunRow | null) ?? null
  );
}

export function getLatestRemovedRun(db: Database, scenarioId: string): TrainingRunRow | null {
  return (
    (db
      .query(
        "SELECT * FROM training_scenario_run WHERE scenario_id = ? AND status = 'removed' ORDER BY run_seq DESC LIMIT 1",
      )
      .get(scenarioId) as TrainingRunRow | null) ?? null
  );
}

export function nextRunSeq(db: Database): number {
  const row = db.query("SELECT COALESCE(MAX(run_seq), 0) + 1 AS next FROM training_scenario_run").get() as {
    next: number;
  };
  return row.next;
}

export function listRuns(db: Database, limit = 20): TrainingRunRow[] {
  const safe = Math.max(1, Math.min(200, Math.trunc(limit)));
  return db.query("SELECT * FROM training_scenario_run ORDER BY run_seq DESC LIMIT ?").all(safe) as TrainingRunRow[];
}

export function listRunAccounts(
  db: Database,
  runId: string,
): Array<{
  user_id: string;
  persona_key: string;
  account_kind: string;
  role: string;
  learner_no: number | null;
  status: string | null;
  display_name: string | null;
}> {
  return db
    .query(
      `SELECT a.user_id, a.persona_key, a.account_kind, a.role, a.learner_no,
              u.status, u.display_name
         FROM training_scenario_account a
         LEFT JOIN app_user u ON u.user_id = a.user_id
        WHERE a.run_id = ?
        ORDER BY a.account_kind, a.persona_key, a.user_id`,
    )
    .all(runId) as Array<{
    user_id: string;
    persona_key: string;
    account_kind: string;
    role: string;
    learner_no: number | null;
    status: string | null;
    display_name: string | null;
  }>;
}

export function localeStatus(db: Database, code: string): string | null {
  const table = db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='md_locale'").get();
  if (!table) return null;
  const row = db.query("SELECT status FROM md_locale WHERE code = ?").get(code) as { status: string } | null;
  return row?.status ?? null;
}

export function isLocaleRegistered(db: Database, code: string): boolean {
  const status = localeStatus(db, code);
  return status !== null && status !== "retired";
}
