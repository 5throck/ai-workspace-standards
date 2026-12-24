/** One row for each tool call. No file content, no code, no argument values. */
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export interface AuditRow {
  user: string;
  team: string;
  conversation: string;
  tool: string;
  /** SHA-256 of the script or code that the call ran. */
  hash?: string;
  exitCode?: number;
  durationMs: number;
  outputBytes: number;
}

export interface Audit {
  record(row: AuditRow): void;
  rows(): Array<Record<string, unknown>>;
  close(): void;
}

export function openAudit(path: string): Audit {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new Database(path, { create: true });
  db.exec("PRAGMA journal_mode = WAL");
  db.exec(`CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY, at TEXT NOT NULL, user TEXT NOT NULL, team TEXT NOT NULL,
    conversation TEXT NOT NULL, tool TEXT NOT NULL, hash TEXT, exit_code INTEGER,
    duration_ms INTEGER NOT NULL, output_bytes INTEGER NOT NULL)`);
  const insert = db.prepare(
    "INSERT INTO audit (at, user, team, conversation, tool, hash, exit_code, duration_ms, output_bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  return {
    record(r) {
      insert.run(new Date().toISOString(), r.user, r.team, r.conversation, r.tool.slice(0, 64), r.hash ?? null, r.exitCode ?? null, r.durationMs, r.outputBytes);
    },
    rows: () => db.query("SELECT * FROM audit ORDER BY id").all() as Array<Record<string, unknown>>,
    close: () => db.close(),
  };
}
