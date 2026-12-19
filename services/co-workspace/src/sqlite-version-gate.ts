/**
 * In-image SQLite version gate (design 2026-12-19 co-workspace environment variables §3
 * item 10, §10 stage 4). Run inside the built gateway and runtime images before any
 * container is recreated:
 *
 *   bun src/sqlite-version-gate.ts <pinned-tag-or-tag@sha256:digest>
 *
 * It records the pinned Hermes base tag, the gateway Bun `sqlite_version()` and the Hermes
 * Python runtime `sqlite3.sqlite_version`, then creates a temporary Hermes-like `state.db`
 * with the image's Python runtime (content table plus external-content, default-content and
 * contentless FTS5 tables, with a sentinel secret in rows, indexes and free pages), runs the
 * stage-4 gateway Hermes scrub against it, and asserts:
 *   - the scrub succeeds;
 *   - a MATCH query on every FTS5 table returns zero hits;
 *   - a raw-byte scan of state.db / -wal / -shm finds neither the raw sentinel nor its
 *     JSON-escaped form (free pages included).
 *
 * On success prints a human summary and a final structured JSON line and exits 0. On any
 * failure prints a clear error without secret values and exits 1. The core is exported with
 * injectable options so unit tests can run it without Docker.
 */

import { Database } from "bun:sqlite";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildRedactionSet } from "./redaction";
import { scanRuntimeHomeForSentinels, scrubHermesTranscripts } from "./variable-scrub";

/** Fixed canary used only by the gate's scrub self-test (never a real secret). The embedded
 * quote makes the JSON-escaped literal form distinct from the raw form. */
export const GATE_SENTINEL = 'GATECANARY9F3A7C2E"Q';
/** Alphanumeric needle from GATE_SENTINEL used for FTS5 MATCH queries. */
export const GATE_FTS_NEEDLE = "GATECANARY9F3A7C2E";
const SENTINEL_NAME = "SQLITE_GATE_SENTINEL";

export class SqliteGateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SqliteGateError";
  }
}

export interface PythonExecResult {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

export type PythonExec = (bin: string, args: string[]) => PythonExecResult;

/** Known Hermes image Python venv locations, checked in order when no explicit binary is given. */
export const HERMES_PYTHON_CANDIDATES = [
  "/opt/hermes/.venv/bin/python",
  "/opt/hermes/venv/bin/python",
] as const;

/** Fallback Python executable when no Hermes image venv path exists. */
export const DEFAULT_PYTHON_BIN = "python3";

export interface SqliteGateOptions {
  /** Pinned tag or tag@sha256:digest. Default: argv[2], then env.HERMES_TAG. */
  tag?: string;
  /** Environment map for tag resolution (default process.env). */
  env?: Record<string, string | undefined>;
  /** Explicit Python executable override (skips candidate resolution). */
  pythonBin?: string;
  /** Injectable existence check for Python candidate resolution (default fs.existsSync). */
  pythonExists?: (path: string) => boolean;
  /** Injectable process runner for tests. */
  pythonExec?: PythonExec;
  /** Parent directory for the temporary Hermes home (default os.tmpdir()). The gate creates
   * and removes its own unique subdirectory. */
  workRoot?: string;
  /** Output sink for human summary lines (default no-op). */
  log?: (line: string) => void;
}

export interface SqliteGateResult {
  tag: string;
  bunSqlite: string;
  pythonSqlite: string;
  /** Resolved Python interpreter path (gate JSON output). */
  python: string;
  scrub: "ok";
}

/**
 * Resolve the Python interpreter used to build the Hermes-like fixture: an explicit
 * `pythonBin`, then the known Hermes image venv paths when they exist, else `python3`.
 */
export function resolvePythonBin(opts: {
  pythonBin?: string;
  pythonExists?: (path: string) => boolean;
} = {}): string {
  if (opts.pythonBin) return opts.pythonBin;
  const exists = opts.pythonExists ?? existsSync;
  for (const candidate of HERMES_PYTHON_CANDIDATES) {
    if (exists(candidate)) return candidate;
  }
  return DEFAULT_PYTHON_BIN;
}

/** Validate the pinned Hermes base tag. Empty/unset and `latest` are refused. */
export function validatePinnedTag(raw: string | undefined): string {
  const tag = (raw ?? "").trim();
  if (!tag) {
    throw new SqliteGateError(
      "HERMES_TAG is required: pass a pinned tag or tag@sha256:digest as the first argument or set HERMES_TAG",
    );
  }
  if (tag === "latest") {
    throw new SqliteGateError("HERMES_TAG must be a pinned tag or digest, not 'latest'");
  }
  if (/\s/.test(tag)) {
    throw new SqliteGateError("HERMES_TAG must not contain whitespace");
  }
  return tag;
}

/** Resolve the tag from an explicit argument first, then env (default process.env). */
export function resolveGateTag(opts: Pick<SqliteGateOptions, "tag" | "env"> = {}): string {
  if (opts.tag !== undefined) return validatePinnedTag(opts.tag);
  const env = opts.env ?? process.env;
  return validatePinnedTag(env.HERMES_TAG);
}

function defaultPythonExec(bin: string, args: string[]): PythonExecResult {
  const res = spawnSync(bin, args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  return {
    status: res.status,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
    error: res.error,
  };
}

/** Hermes-like state.db fixture created by the image's Python runtime. argv:
 * [db_path, sentinel]. Keeps a WAL sidecar (committed writes, no clean close) so the scrub
 * must handle -wal/-shm as well as free pages from the deleted sentinel row. */
const PYTHON_INIT_SCRIPT = `
import json, os, sqlite3, sys

db_path, sentinel = sys.argv[1], sys.argv[2]
conn = sqlite3.connect(db_path)
conn.execute("PRAGMA journal_mode=WAL")
conn.execute("PRAGMA wal_autocheckpoint=0")
conn.execute("PRAGMA secure_delete=OFF")
conn.execute("CREATE TABLE sessions (id INTEGER PRIMARY KEY, title TEXT, source TEXT)")
conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id INTEGER, role TEXT, content TEXT)")
conn.execute("CREATE VIRTUAL TABLE messages_fts USING fts5(content, content='messages', content_rowid='id')")
conn.execute("CREATE VIRTUAL TABLE notes_fts USING fts5(content)")
conn.execute("CREATE VIRTUAL TABLE msg_contentless_fts USING fts5(content, content='')")
conn.execute("INSERT INTO sessions(id, title, source) VALUES(1, ?, 'cli')", ("session " + sentinel,))
conn.execute(
    "INSERT INTO messages(id, session_id, role, content) VALUES(1, 1, 'assistant', ?)",
    (json.dumps({"role": "assistant", "content": "token " + sentinel + " leaked"}),),
)
conn.execute(
    "INSERT INTO messages(id, session_id, role, content) VALUES(2, 1, 'user', ?)",
    ("plain " + sentinel + " text",),
)
for i in range(100):
    conn.execute(
        "INSERT INTO messages(id, session_id, role, content) VALUES(?, 1, 'user', ?)",
        (100 + i, "filler %d %s" % (i, "x" * 200)),
    )
conn.execute(
    "INSERT INTO messages(id, session_id, role, content) VALUES(50, 1, 'user', ?)",
    ("deleted " + sentinel + " row",),
)
conn.execute("INSERT INTO messages_fts(rowid, content) SELECT id, content FROM messages")
conn.execute("DELETE FROM messages WHERE id = 50")
conn.execute("INSERT INTO notes_fts(content) VALUES(?)", ("notes " + sentinel,))
conn.execute("INSERT INTO msg_contentless_fts(rowid, content) VALUES(1, ?)", ("contentless " + sentinel,))
conn.commit()
sys.stdout.flush()
os._exit(0)
`;

function readBunSqliteVersion(): string {
  const db = new Database(":memory:");
  try {
    const row = db.query("SELECT sqlite_version() AS v").get() as { v?: unknown } | null;
    const v = row && typeof row.v === "string" ? row.v : "";
    if (!v) throw new SqliteGateError("could not read Bun sqlite_version()");
    return v;
  } finally {
    try {
      db.close();
    } catch {
      /* best effort */
    }
  }
}

function extractJsonVersion(stdout: string): string {
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.length > 0 ? lines[lines.length - 1]! : "";
}

function readPythonSqliteVersion(bin: string, exec: PythonExec): string {
  const res = exec(bin, ["-c", "import sqlite3; print(sqlite3.sqlite_version)"]);
  if (res.error) {
    throw new SqliteGateError(`Hermes Python runtime unavailable (${bin}): ${res.error.message}`);
  }
  if (res.status !== 0) {
    const detail = res.stderr.trim().split(/\r?\n/).slice(-1)[0] ?? "";
    throw new SqliteGateError(
      `Hermes Python runtime failed to report sqlite3.sqlite_version (exit ${res.status})${detail ? `: ${detail}` : ""}`,
    );
  }
  const version = extractJsonVersion(res.stdout);
  if (!version) {
    throw new SqliteGateError("Hermes Python runtime returned an empty sqlite3.sqlite_version");
  }
  return version;
}

function writeFixtureWithPython(bin: string, exec: PythonExec, dbPath: string): void {
  const res = exec(bin, ["-c", PYTHON_INIT_SCRIPT, dbPath, GATE_SENTINEL]);
  if (res.error) {
    throw new SqliteGateError(`Hermes Python runtime unavailable (${bin}): ${res.error.message}`);
  }
  if (res.status !== 0) {
    const detail = res.stderr.trim().split(/\r?\n/).slice(-1)[0] ?? "";
    throw new SqliteGateError(
      `Hermes Python runtime could not create the gate state.db (exit ${res.status})${detail ? `: ${detail}` : ""}`,
    );
  }
}

function listFtsTables(db: Database): string[] {
  const rows = db
    .query(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL ORDER BY name ASC",
    )
    .all() as Array<{ name: string; sql: string }>;
  return rows
    .filter((row) => /\bUSING\s+fts5\b/i.test(row.sql))
    .map((row) => row.name);
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function scanDbFilesForForms(home: string, forms: string[]): string[] {
  const hits: string[] = [];
  for (const rel of ["state.db", "state.db-wal", "state.db-shm"]) {
    const path = join(home, rel);
    if (!existsSync(path)) continue;
    const data = readFileSync(path);
    for (const form of forms) {
      if (data.indexOf(Buffer.from(form, "utf8")) !== -1) {
        hits.push(`${rel}:${form === GATE_SENTINEL ? "raw" : "escaped"}`);
      }
    }
  }
  return hits;
}

function verifyScrub(home: string, dbPath: string): void {
  const db = new Database(dbPath, { readonly: true });
  try {
    const ftsTables = listFtsTables(db);
    if (ftsTables.length === 0) {
      throw new SqliteGateError("Hermes scrub test fixture has no FTS5 tables");
    }
    for (const table of ftsTables) {
      const row = db
        .query(
          `SELECT rowid FROM ${quoteIdent(table)} WHERE ${quoteIdent(table)} MATCH ? LIMIT 1`,
        )
        .get(GATE_FTS_NEEDLE);
      if (row) {
        throw new SqliteGateError(
          `Hermes scrub left a sentinel needle match in FTS5 table ${table}`,
        );
      }
    }
  } finally {
    try {
      db.close();
    } catch {
      /* best effort */
    }
  }

  const jsonEscaped = JSON.stringify(GATE_SENTINEL).slice(1, -1);
  const rawHits = scanDbFilesForForms(home, [GATE_SENTINEL, jsonEscaped]);
  if (rawHits.length > 0) {
    throw new SqliteGateError(
      `Hermes scrub left sentinel bytes in ${rawHits.join(", ")} (raw-byte scan includes free pages)`,
    );
  }
  const set = buildRedactionSet([{ name: SENTINEL_NAME, value: GATE_SENTINEL }]);
  const scan = scanRuntimeHomeForSentinels(home, set);
  if (scan.found) {
    throw new SqliteGateError(
      `Hermes scrub left sentinel bytes in the runtime home (${scan.files.length} file(s))`,
    );
  }
}

/** Run the full gate. Throws SqliteGateError with a clear message on any failure; the
 * temporary home is always removed. */
export function runSqliteVersionGate(opts: SqliteGateOptions = {}): SqliteGateResult {
  const tag = resolveGateTag(opts);
  const pythonBin = resolvePythonBin({
    pythonBin: opts.pythonBin,
    pythonExists: opts.pythonExists,
  });
  const exec = opts.pythonExec ?? defaultPythonExec;
  const log = opts.log ?? (() => {});

  const bunSqlite = readBunSqliteVersion();
  const pythonSqlite = readPythonSqliteVersion(pythonBin, exec);

  const home = mkdtempSync(join(opts.workRoot ?? tmpdir(), "co-sqlite-gate-"));
  try {
    const dbPath = join(home, "state.db");
    writeFixtureWithPython(pythonBin, exec, dbPath);

    const set = buildRedactionSet([{ name: SENTINEL_NAME, value: GATE_SENTINEL }]);
    if (scanDbFilesForForms(home, [GATE_SENTINEL, JSON.stringify(GATE_SENTINEL).slice(1, -1)]).length === 0) {
      throw new SqliteGateError("Hermes scrub test fixture did not contain the sentinel");
    }

    const scrub = scrubHermesTranscripts(home, set);
    if (!scrub.ok) {
      throw new SqliteGateError(`Hermes transcript scrub failed (reason=${scrub.reason ?? "scrub_error"})`);
    }
    if (!scrub.changed) {
      throw new SqliteGateError("Hermes transcript scrub reported no change on a sentinel fixture");
    }

    verifyScrub(home, dbPath);

    log(`[gate] tag=${tag} bunSqlite=${bunSqlite} pythonSqlite=${pythonSqlite} python=${pythonBin} scrub=ok`);
    return { tag, bunSqlite, pythonSqlite, python: pythonBin, scrub: "ok" };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

/** CLI entry helper: returns the process exit code and prints the outcome. */
export function runSqliteGateCli(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
  stdout: (line: string) => void = (line) => console.log(line),
  stderr: (line: string) => void = (line) => console.error(line),
): number {
  try {
    const result = runSqliteVersionGate({
      tag: argv[2],
      env,
      log: stdout,
    });
    stdout(JSON.stringify(result));
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stderr(`[FAIL] SQLite version gate: ${message}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exit(runSqliteGateCli(process.argv));
}
