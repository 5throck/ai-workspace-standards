/**
 * Runtime transcript scrub and scrub-marker recovery (design 2026-12-19 co-workspace
 * environment variables §3 item 10, §5, §7, §10 stage 4B).
 *
 * The scrub removes every literal form of a turn's injected secret values from the
 * runtime's own session-store files after the turn child exits. Runtime home paths follow
 * the design table exactly:
 *   - hermes: SQLite `state.db` (+ -wal/-shm), row updates + FTS5 cleaning + checkpoint
 *   - claude: projects/, history.jsonl, file-history/, debug/, shell-snapshots/, todos/
 *   - codex: sessions/, history.jsonl, log/, plus any SQLite state DB found in the home
 *   - antigravity: no-op (never receives secrets)
 *
 * A whole-home sentinel scan runs after every runtime scrub. Any remaining form fails the
 * scrub so the team is sealed and no runtime silently keeps a secret-bearing leak path.
 * Errors and results never carry secret values.
 */

import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  chownSync,
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { AuditLog } from "./hardening";
import type { TenantRecord } from "./tenant";
import { runtimeHomeDir } from "./tenant";
import type { RedactionSet } from "./redaction";
import { buildRedactionSet, redactText } from "./redaction";
import type { GatewayState } from "./state";

/** Runtime names as stored on `variable_scrub_pending.runtime`. */
export type RuntimeName = "hermes" | "claude" | "codex" | "antigravity";

/** Exact transcript-store path lists from the design §3 item 10 table (relative to each
 * runtime home). The purge deletes only these paths; the scrub rewrites them and then scans
 * the whole home for leftovers.
 */
export const RUNTIME_TRANSCRIPT_PATHS: Record<string, readonly string[]> = {
  hermes: ["state.db", "state.db-wal", "state.db-shm"],
  claude: ["projects", "history.jsonl", "file-history", "debug", "shell-snapshots", "todos"],
  codex: ["sessions", "history.jsonl", "log"],
  antigravity: [],
};
export const RUNTIME_SCRUB_PATHS = RUNTIME_TRANSCRIPT_PATHS;
export const RUNTIME_PURGE_PATHS = RUNTIME_TRANSCRIPT_PATHS;
export const SCRUB_RUNTIME_PATHS = RUNTIME_TRANSCRIPT_PATHS;
export const PURGE_RUNTIME_PATHS = RUNTIME_TRANSCRIPT_PATHS;

export const EMPTY_REDACTION_SET: RedactionSet = { forms: [], longestFormBytes: 0 };

export interface ScrubOptions {
  audit?: AuditLog;
  /** Bounded checkpoint retry controls (design §2 checkpoint rule). */
  checkpointRetries?: number;
  checkpointRetryMs?: number;
  busyTimeoutMs?: number;
}

export interface RuntimeScrubResult {
  ok: boolean;
  changed: boolean;
  /** Typed failure code (`scrub_error`); never contains a secret value. */
  reason?: string;
}

export interface SentinelScanResult {
  ok: boolean;
  found: boolean;
  /** Paths that still contain at least one literal form (no secret values). */
  files: string[];
}

export interface TenantRuntimeHome {
  runtime: RuntimeName | string;
  home: string;
}

interface ByteForm {
  literal: Buffer;
  replacement: Buffer;
}

function byteForms(set: RedactionSet | undefined | null): ByteForm[] {
  const forms: ByteForm[] = [];
  for (const form of set?.forms ?? []) {
    if (!form.literal) continue;
    forms.push({
      literal: Buffer.from(form.literal, "utf8"),
      replacement: Buffer.from(form.replacement, "utf8"),
    });
  }
  return forms;
}

function looksLikeSqlite(buf: Uint8Array | Buffer): boolean {
  if (buf.length < 16) return false;
  return buf.subarray(0, 16).toString("utf8") === "SQLite format 3\u0000";
}

function replaceFormsInBuffer(buf: Buffer, forms: ByteForm[]): Buffer {
  if (forms.length === 0 || buf.length === 0) return buf;
  const chunks: Buffer[] = [];
  let pos = 0;
  while (pos < buf.length) {
    let bestIdx = -1;
    let best: ByteForm | undefined;
    for (const form of forms) {
      const idx = buf.indexOf(form.literal, pos);
      if (idx === -1) continue;
      if (
        best === undefined ||
        idx < bestIdx ||
        (idx === bestIdx && form.literal.length > best.literal.length)
      ) {
        best = form;
        bestIdx = idx;
      }
    }
    if (!best) {
      chunks.push(buf.subarray(pos));
      break;
    }
    if (bestIdx > pos) chunks.push(buf.subarray(pos, bestIdx));
    chunks.push(best.replacement);
    pos = bestIdx + best.literal.length;
  }
  return chunks.length === 0 ? Buffer.alloc(0) : Buffer.concat(chunks);
}

function containsForm(buf: Buffer, forms: ByteForm[]): boolean {
  for (const form of forms) {
    if (buf.indexOf(form.literal) !== -1) return true;
  }
  return false;
}

/** Raw-byte sentinel scan over every regular file in a runtime home. This is the stage-4
 * acceptance leak scan: it covers the SQLite DB file, -wal/-shm sidecars and free pages,
 * history/log files and any unlisted file the runtime wrote. Returns paths only. */
export function scanRuntimeHomeForSentinels(
  homeDir: string,
  set: RedactionSet | undefined,
  _opts: { skip?: ReadonlySet<string> } = {},
): SentinelScanResult {
  const forms = byteForms(set);
  if (forms.length === 0 || !existsSync(homeDir)) return { ok: true, found: false, files: [] };
  const files: string[] = [];
  const skip = _opts.skip ?? new Set<string>();
  const walk = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (skip.has(full)) continue;
      let data: Buffer;
      try {
        data = readFileSync(full);
      } catch {
        // An unreadable file could hide a sentinel: report it as a failure path.
        files.push(full);
        continue;
      }
      if (containsForm(data, forms)) files.push(full);
    }
  };
  walk(homeDir);
  return { ok: files.length === 0, found: files.length > 0, files };
}

function auditCheckpointBusy(opts: ScrubOptions): void {
  try {
    opts.audit?.record("system", "variables.checkpoint.busy", "variables", "db=runtime");
  } catch {
    /* audit failure must not hide the scrub failure */
  }
}

function sleepSync(ms: number): void {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    /* best effort */
  }
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

interface ColumnInfo {
  name: string;
  pk?: number;
  hidden?: number;
}

interface FtsTableInfo {
  name: string;
  sql: string;
  columns: string[];
  mode: "contentless" | "external" | "default";
}

function parseFtsContentMode(sql: string): "contentless" | "external" | "default" {
  const m = /\bcontent\s*=\s*(?:'([^']*)'|"([^"]*)"|([^\s,)]+))/i.exec(sql);
  if (!m) return "default";
  const raw = (m[1] ?? m[2] ?? m[3] ?? "").trim();
  if (raw === "" || raw === "''" || raw === '""') return "contentless";
  return "external";
}

function ftsColumns(db: Database, name: string): string[] {
  try {
    const info = db.query(`PRAGMA table_xinfo(${quoteIdent(name)})`).all() as ColumnInfo[];
    const cols = info
      .filter((c) => typeof c.name === "string" && (c.hidden ?? 0) === 0)
      .map((c) => c.name);
    if (cols.length > 0) return cols;
  } catch {
    /* fall through to SQL parse */
  }
  return [];
}

function scrubRegularTable(
  db: Database,
  table: string,
  sql: string,
  set: RedactionSet,
  forms: ByteForm[],
): boolean {
  let info: ColumnInfo[];
  try {
    info = db.query(`PRAGMA table_xinfo(${quoteIdent(table)})`).all() as ColumnInfo[];
  } catch {
    return false;
  }
  const cols = info.filter((c) => typeof c.name === "string" && (c.hidden ?? 0) === 0).map((c) => c.name);
  if (cols.length === 0) return false;
  const withoutRowid = /WITHOUT\s+ROWID/i.test(sql);
  const pkCols = info
    .filter((c) => Number(c.pk ?? 0) > 0)
    .sort((a, b) => Number(a.pk) - Number(b.pk))
    .map((c) => c.name);
  if (withoutRowid && pkCols.length === 0) return false;

  const selectList = cols.map(quoteIdent).join(", ");
  let selectSql: string;
  if (withoutRowid) {
    selectSql = `SELECT ${selectList} FROM ${quoteIdent(table)}`;
  } else {
    selectSql = `SELECT rowid AS "__co_rowid", ${selectList} FROM ${quoteIdent(table)}`;
  }
  let rows: Array<Record<string, unknown>>;
  try {
    rows = db.query(selectSql).all() as Array<Record<string, unknown>>;
  } catch {
    return false;
  }
  let changed = false;
  for (const row of rows) {
    const updates: Array<{ col: string; value: string | Uint8Array }> = [];
    for (const col of cols) {
      const value = row[col];
      if (typeof value === "string") {
        let hit = false;
        for (const form of set.forms) {
          if (form.literal && value.includes(form.literal)) {
            hit = true;
            break;
          }
        }
        if (!hit) continue;
        const next = redactText(value, set);
        if (next !== value) updates.push({ col, value: next });
      } else if (value instanceof Uint8Array) {
        const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        if (!containsForm(buf, forms)) continue;
        const next = replaceFormsInBuffer(buf, forms);
        if (!next.equals(buf)) updates.push({ col, value: next });
      }
    }
    if (updates.length === 0) continue;
    const where = withoutRowid
      ? pkCols.map((c) => `${quoteIdent(c)} = ?`).join(" AND ")
      : "rowid = ?";
    const params: unknown[] = updates.map((u) => u.value);
    if (withoutRowid) {
      for (const k of pkCols) params.push(row[k]);
    } else {
      params.push(row.__co_rowid);
    }
    const setSql = updates.map((u) => `${quoteIdent(u.col)} = ?`).join(", ");
    try {
      db.query(`UPDATE ${quoteIdent(table)} SET ${setSql} WHERE ${where}`).run(...(params as never[]));
      changed = true;
    } catch {
      // Let the caller treat an update failure as scrub failure.
      throw new Error("regular table update failed");
    }
  }
  return changed;
}

function tokenizeFts(value: string): string[] {
  return (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length > 0);
}

function runFtsCommand(db: Database, table: string, command: "rebuild" | "optimize"): void {
  db.query(`INSERT INTO ${quoteIdent(table)}(${quoteIdent(table)}) VALUES(?)`).run(command);
}

function scrubDefaultFts(db: Database, fts: FtsTableInfo, set: RedactionSet): boolean {
  if (fts.columns.length === 0) throw new Error("fts columns unavailable");
  const selectList = fts.columns.map(quoteIdent).join(", ");
  const rows = db.query(`SELECT rowid AS "__co_rowid", ${selectList} FROM ${quoteIdent(fts.name)}`).all() as Array<
    Record<string, unknown>
  >;
  let changed = false;
  for (const row of rows) {
    const updates: Array<{ col: string; value: string }> = [];
    for (const col of fts.columns) {
      const value = row[col];
      if (typeof value !== "string") continue;
      let hit = false;
      for (const form of set.forms) {
        if (form.literal && value.includes(form.literal)) {
          hit = true;
          break;
        }
      }
      if (!hit) continue;
      const next = redactText(value, set);
      if (next !== value) updates.push({ col, value: next });
    }
    if (updates.length === 0) continue;
    const setSql = updates.map((u) => `${quoteIdent(u.col)} = ?`).join(", ");
    const params: unknown[] = updates.map((u) => u.value);
    params.push(row.__co_rowid);
    db.query(`UPDATE ${quoteIdent(fts.name)} SET ${setSql} WHERE rowid = ?`).run(...(params as never[]));
    changed = true;
  }
  if (changed) {
    runFtsCommand(db, fts.name, "rebuild");
    runFtsCommand(db, fts.name, "optimize");
  }
  return changed;
}

interface TokenSequence {
  tokens: string[];
  replacement: string;
}

function formTokenSequences(set: RedactionSet): TokenSequence[] {
  const seen = new Set<string>();
  const sequences: TokenSequence[] = [];
  for (const form of set.forms) {
    if (!form.literal) continue;
    const tokens = tokenizeFts(form.literal);
    if (tokens.length === 0) continue;
    const key = `${tokens.join(" ")}\u0000${form.replacement}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sequences.push({ tokens, replacement: form.replacement });
  }
  sequences.sort((a, b) => b.tokens.length - a.tokens.length);
  return sequences;
}

function scrubTokenSequence(
  tokens: string[],
  sequences: TokenSequence[],
): { changed: boolean; out: string[] } {
  const out: string[] = [];
  let changed = false;
  let pos = 0;
  while (pos < tokens.length) {
    let matched: TokenSequence | null = null;
    for (const seq of sequences) {
      if (seq.tokens.length === 0 || pos + seq.tokens.length > tokens.length) continue;
      let ok = true;
      for (let i = 0; i < seq.tokens.length; i++) {
        if (tokens[pos + i]!.toLowerCase() !== seq.tokens[i]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        matched = seq;
        break;
      }
    }
    if (matched) {
      out.push(matched.replacement);
      pos += matched.tokens.length;
      changed = true;
    } else {
      out.push(tokens[pos]!);
      pos += 1;
    }
  }
  return { changed, out };
}

function scrubContentlessFts(db: Database, fts: FtsTableInfo, set: RedactionSet): boolean {
  if (fts.columns.length === 0) throw new Error("fts columns unavailable");
  // A contentless FTS table does not store original values, so matching documents are
  // identified from the FTS vocabulary by token sequences of the literal forms and their
  // tokens are reconstructed for the FTS5 delete command before scrubbed values are
  // re-inserted.
  const sequences = formTokenSequences(set);
  if (sequences.length === 0) return false;
  const vocabName = `__co_scrub_vocab_${randomUUID().replace(/-/g, "")}`;
  db.exec(
    `CREATE VIRTUAL TABLE temp.${quoteIdent(vocabName)} USING fts5vocab(main, ${quoteIdent(fts.name)}, instance)`,
  );
  try {
    const vocabRows = db
      .query(
        `SELECT term, doc, col, "offset" AS off FROM temp.${quoteIdent(vocabName)} ORDER BY doc ASC, col ASC, CAST("offset" AS INTEGER) ASC`,
      )
      .all() as Array<{ term: string; doc: number; col: string; off: number }>;
    const docs = new Map<number, { cols: Map<string, string[]> }>();
    for (const row of vocabRows) {
      const docId = Number(row.doc);
      let entry = docs.get(docId);
      if (!entry) {
        entry = { cols: new Map() };
        docs.set(docId, entry);
      }
      const colTokens = entry.cols.get(row.col) ?? [];
      colTokens.push(String(row.term));
      entry.cols.set(row.col, colTokens);
    }
    if (docs.size === 0) return false;
    const colList = fts.columns.map(quoteIdent).join(", ");
    const placeholders = fts.columns.map(() => "?").join(", ");
    const delSql = `INSERT INTO ${quoteIdent(fts.name)}(${quoteIdent(fts.name)}, rowid, ${colList}) VALUES(?, ?, ${placeholders})`;
    const insSql = `INSERT INTO ${quoteIdent(fts.name)}(rowid, ${colList}) VALUES(?, ${placeholders})`;
    let changed = false;
    for (const [docId, entry] of [...docs.entries()].sort((a, b) => a[0] - b[0])) {
      const oldVals = fts.columns.map((col) => (entry.cols.get(col) ?? []).join(" "));
      let docMatched = false;
      const newVals = fts.columns.map((col) => {
        const res = scrubTokenSequence(entry.cols.get(col) ?? [], sequences);
        if (res.changed) docMatched = true;
        return res.out.join(" ");
      });
      if (!docMatched) continue;
      db.query(delSql).run("delete", docId, ...oldVals);
      db.query(insSql).run(docId, ...newVals);
      changed = true;
    }
    if (changed) runFtsCommand(db, fts.name, "optimize");
    return changed;
  } finally {
    try {
      db.exec(`DROP TABLE temp.${quoteIdent(vocabName)}`);
    } catch {
      /* best effort */
    }
  }
}

function ftsIndexMentionsAnyForm(db: Database, table: string, set: RedactionSet): boolean {
  for (const form of set.forms) {
    if (!form.literal) continue;
    const phrase = `"${form.literal.replace(/"/g, '""')}"`;
    try {
      const row = db
        .query(
          `SELECT rowid FROM ${quoteIdent(table)} WHERE ${quoteIdent(table)} MATCH ? LIMIT 1`,
        )
        .get(phrase);
      if (row) return true;
    } catch {
      /* invalid MATCH query for this literal form — ignore */
    }
  }
  return false;
}

function tryCheckpoint(db: Database, opts: ScrubOptions): boolean {
  const retries = Math.max(1, opts.checkpointRetries ?? 3);
  const delay = Math.max(0, opts.checkpointRetryMs ?? 25);
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const row = db.query("PRAGMA wal_checkpoint(TRUNCATE)").get() as { busy?: number } | null;
      if (!row || Number(row.busy ?? 0) === 0) return true;
    } catch {
      /* locked/busy — retry */
    }
    if (attempt < retries - 1) sleepSync(delay);
  }
  return false;
}

function vacuumWithCheckpoints(db: Database, opts: ScrubOptions): boolean {
  const ok1 = tryCheckpoint(db, opts);
  if (!ok1) {
    auditCheckpointBusy(opts);
    return false;
  }
  try {
    db.exec("VACUUM");
  } catch {
    auditCheckpointBusy(opts);
    return false;
  }
  const ok2 = tryCheckpoint(db, opts);
  if (!ok2) {
    auditCheckpointBusy(opts);
    return false;
  }
  return true;
}

/** Scrub any SQLite store (Hermes `state.db` or a discovered Codex state DB): update
 * matching content rows across user tables, clean every FTS5 table, then (when anything
 * changed) checkpoint, VACUUM and checkpoint again under the bounded busy retry rule. */
export function scrubSqliteDatabase(
  dbPath: string,
  set: RedactionSet | undefined,
  opts: ScrubOptions = {},
): RuntimeScrubResult {
  if (!existsSync(dbPath)) return { ok: true, changed: false };
  const forms = byteForms(set);
  const effectiveSet = set ?? EMPTY_REDACTION_SET;
  let db: Database;
  try {
    db = new Database(dbPath);
  } catch {
    return { ok: false, changed: false, reason: "scrub_error" };
  }
  try {
    try {
      db.exec(`PRAGMA busy_timeout = ${Math.max(0, opts.busyTimeoutMs ?? 500)};`);
      db.exec("PRAGMA secure_delete = ON;");
    } catch {
      return { ok: false, changed: false, reason: "scrub_error" };
    }
    if (forms.length === 0) return { ok: true, changed: false };

    const master = db
      .query(
        "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC",
      )
      .all() as Array<{ name: string; sql: string | null }>;
    const ftsTables: FtsTableInfo[] = [];
    const shadowNames = new Set<string>();
    const nonFtsTables: Array<{ name: string; sql: string }> = [];
    for (const row of master) {
      const sql = row.sql ?? "";
      if (/\bUSING\s+fts5\b/i.test(sql)) {
        const fts: FtsTableInfo = {
          name: row.name,
          sql,
          columns: ftsColumns(db, row.name),
          mode: parseFtsContentMode(sql),
        };
        ftsTables.push(fts);
        for (const suffix of ["data", "idx", "content", "docsize", "config", "vocab"]) {
          shadowNames.add(`${row.name}_${suffix}`);
        }
        continue;
      }
      if (/^\s*CREATE\s+VIRTUAL\s+TABLE/i.test(sql)) continue;
      nonFtsTables.push({ name: row.name, sql });
    }

    let regularChanged = false;
    for (const table of nonFtsTables) {
      if (shadowNames.has(table.name)) continue;
      try {
        if (scrubRegularTable(db, table.name, table.sql, effectiveSet, forms)) regularChanged = true;
      } catch {
        return { ok: false, changed: false, reason: "scrub_error" };
      }
    }

    let ftsChanged = false;
    for (const fts of ftsTables) {
      try {
        if (fts.mode === "contentless") {
          if (scrubContentlessFts(db, fts, effectiveSet)) ftsChanged = true;
        } else if (fts.mode === "default") {
          if (scrubDefaultFts(db, fts, effectiveSet)) ftsChanged = true;
        } else {
          // External content: the content table was updated above; rebuilding re-indexes
          // the scrubbed content and drops old postings. Also check a stale index even when
          // no regular row changed (for example a retry after a partial earlier scrub).
          if (regularChanged || ftsIndexMentionsAnyForm(db, fts.name, effectiveSet)) {
            runFtsCommand(db, fts.name, "rebuild");
            runFtsCommand(db, fts.name, "optimize");
            ftsChanged = true;
          }
        }
      } catch {
        return { ok: false, changed: false, reason: "scrub_error" };
      }
    }

    const changed = regularChanged || ftsChanged;
    if (changed) {
      if (!vacuumWithCheckpoints(db, opts)) return { ok: false, changed: false, reason: "scrub_error" };
    }
    return { ok: true, changed };
  } finally {
    try {
      db.close();
    } catch {
      /* best effort */
    }
  }
}

function atomicRewriteFile(
  path: string,
  data: Buffer,
  st: { mode: number | bigint; uid: number | bigint; gid: number | bigint },
): void {
  const mode = Number(st.mode) & 0o7777;
  const tmp = join(dirname(path), `.co-scrub-${process.pid}-${randomUUID()}.tmp`);
  let fd: number | undefined;
  try {
    fd = openSync(tmp, "wx", mode || 0o600);
    let offset = 0;
    while (offset < data.length) offset += writeSync(fd, data, offset, data.length - offset, offset);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    try {
      chmodSync(tmp, mode);
    } catch {
      /* best effort */
    }
    try {
      if (process.getuid?.() === 0) chownSync(tmp, Number(st.uid), Number(st.gid));
    } catch {
      /* best effort */
    }
    renameSync(tmp, path);
  } catch (err) {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
    }
    try {
      unlinkSync(tmp);
    } catch {
      /* ignore */
    }
    throw err;
  }
}

function scrubFile(path: string, forms: ByteForm[], skip: ReadonlySet<string>): boolean {
  if (skip.has(path)) return false;
  let st;
  try {
    st = lstatSync(path);
  } catch {
    return false;
  }
  if (!st.isFile() || st.isSymbolicLink()) return false;
  const data = readFileSync(path);
  if (!containsForm(data, forms)) return false;
  const next = replaceFormsInBuffer(data, forms);
  if (next.equals(data)) return false;
  atomicRewriteFile(path, next, st);
  return true;
}

function scrubPath(path: string, forms: ByteForm[], skip: ReadonlySet<string>): boolean {
  let st;
  try {
    st = lstatSync(path);
  } catch {
    return false;
  }
  if (st.isSymbolicLink()) return false;
  if (st.isDirectory()) {
    let entries;
    try {
      entries = readdirSync(path, { withFileTypes: true });
    } catch {
      return false;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    let changed = false;
    for (const entry of entries) {
      const full = join(path, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (scrubPath(full, forms, skip)) changed = true;
      } else if (entry.isFile()) {
        if (scrubFile(full, forms, skip)) changed = true;
      }
    }
    return changed;
  }
  if (st.isFile()) return scrubFile(path, forms, skip);
  return false;
}

function scrubPathList(home: string, paths: readonly string[], forms: ByteForm[], skip: ReadonlySet<string>): boolean {
  let changed = false;
  for (const rel of paths) {
    const full = join(home, rel);
    try {
      if (scrubPath(full, forms, skip)) changed = true;
    } catch {
      throw new Error("file scrub failed");
    }
  }
  return changed;
}

function findSqliteFiles(home: string): string[] {
  const out: string[] = [];
  if (!existsSync(home)) return out;
  const walk = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (entry.name.endsWith("-wal") || entry.name.endsWith("-shm")) continue;
      let fd: number | undefined;
      try {
        fd = openSync(full, "r");
        const head = Buffer.alloc(16);
        const read = readSync(fd, head, 0, 16, 0);
        closeSync(fd);
        fd = undefined;
        if (read >= 16 && looksLikeSqlite(head)) out.push(full);
      } catch {
        if (fd !== undefined) {
          try {
            closeSync(fd);
          } catch {
            /* ignore */
          }
        }
      }
    }
  };
  walk(home);
  return out;
}

/** Scrub one Hermes runtime home (`hermes-home/state.db`, -wal, -shm). Missing state.db is a
 * clean no-op subject to the whole-home sentinel scan. */
export function scrubHermesTranscripts(
  home: string,
  set: RedactionSet | undefined,
  opts: ScrubOptions = {},
): RuntimeScrubResult {
  if (!existsSync(home)) return { ok: true, changed: false };
  let changed = false;
  const dbPath = join(home, "state.db");
  if (existsSync(dbPath)) {
    if (!statSync(dbPath).isFile()) return { ok: false, changed: false, reason: "scrub_error" };
    const res = scrubSqliteDatabase(dbPath, set, opts);
    if (!res.ok) return res;
    changed = res.changed;
  }
  const scan = scanRuntimeHomeForSentinels(home, set);
  if (scan.found) return { ok: false, changed, reason: "scrub_error" };
  return { ok: true, changed };
}

/** Scrub one Claude runtime home: rewrite each listed transcript file/directory atomically,
 * then verify the whole home has no remaining sentinel form. */
export function scrubClaudeTranscripts(
  home: string,
  set: RedactionSet | undefined,
  _opts: ScrubOptions = {},
): RuntimeScrubResult {
  if (!existsSync(home)) return { ok: true, changed: false };
  const forms = byteForms(set);
  if (forms.length === 0) return { ok: true, changed: false };
  let changed = false;
  try {
    changed = scrubPathList(home, RUNTIME_TRANSCRIPT_PATHS.claude!, forms, new Set());
  } catch {
    return { ok: false, changed: false, reason: "scrub_error" };
  }
  const scan = scanRuntimeHomeForSentinels(home, set);
  if (scan.found) return { ok: false, changed, reason: "scrub_error" };
  return { ok: true, changed };
}

/** Scrub one Codex runtime home: rewrite sessions/history/log atomically, scrub any SQLite
 * state DB found in the home (detected by header), then verify the whole home. */
export function scrubCodexTranscripts(
  home: string,
  set: RedactionSet | undefined,
  opts: ScrubOptions = {},
): RuntimeScrubResult {
  if (!existsSync(home)) return { ok: true, changed: false };
  const forms = byteForms(set);
  if (forms.length === 0) return { ok: true, changed: false };
  let changed = false;
  const sqliteFiles = findSqliteFiles(home);
  const skip = new Set<string>();
  for (const dbPath of sqliteFiles) {
    skip.add(dbPath);
    skip.add(`${dbPath}-wal`);
    skip.add(`${dbPath}-shm`);
    const res = scrubSqliteDatabase(dbPath, set, opts);
    if (!res.ok) return res;
    if (res.changed) changed = true;
  }
  try {
    if (scrubPathList(home, RUNTIME_TRANSCRIPT_PATHS.codex!, forms, skip)) changed = true;
  } catch {
    return { ok: false, changed: false, reason: "scrub_error" };
  }
  const scan = scanRuntimeHomeForSentinels(home, set);
  if (scan.found) return { ok: false, changed, reason: "scrub_error" };
  return { ok: true, changed };
}

export function runtimeHomeForRecord(rec: TenantRecord, runtime: string): string | null {
  if (runtime === "hermes") return rec.hermesHome;
  if (runtime === "claude") return runtimeHomeDir(rec, "claude");
  if (runtime === "codex") return runtimeHomeDir(rec, "codex");
  return null;
}

/** Existing runtime homes for a tenant (Hermes home plus sibling claude/codex homes). */
export function resolveTenantRuntimeHomes(rec: TenantRecord): TenantRuntimeHome[] {
  const out: TenantRuntimeHome[] = [];
  const candidates: Array<{ runtime: RuntimeName; home: string }> = [
    { runtime: "hermes", home: rec.hermesHome },
    { runtime: "claude", home: runtimeHomeDir(rec, "claude") },
    { runtime: "codex", home: runtimeHomeDir(rec, "codex") },
  ];
  for (const c of candidates) {
    try {
      if (existsSync(c.home) && statSync(c.home).isDirectory()) out.push(c);
    } catch {
      /* skip missing/unreadable home */
    }
  }
  return out;
}

export function scrubRuntimeHome(
  home: string,
  runtime: string,
  set: RedactionSet | undefined,
  opts: ScrubOptions = {},
): RuntimeScrubResult {
  try {
    if (runtime === "hermes") return scrubHermesTranscripts(home, set, opts);
    if (runtime === "claude") return scrubClaudeTranscripts(home, set, opts);
    if (runtime === "codex") return scrubCodexTranscripts(home, set, opts);
    if (runtime === "antigravity") return { ok: true, changed: false };
    return { ok: false, changed: false, reason: "scrub_error" };
  } catch {
    return { ok: false, changed: false, reason: "scrub_error" };
  }
}

/**
 * Scrub a runtime's transcript home(s). `homes` may be a tenant record, one home path, a
 * `{runtime, home}` list (from resolveTenantRuntimeHomes), or a map of runtime → home.
 * Injectable options make failure tests deterministic.
 */
export function scrubRuntimeTranscripts(
  homes:
    | string
    | TenantRecord
    | TenantRuntimeHome[]
    | string[]
    | Partial<Record<string, string>>
    | null
    | undefined,
  runtime: string,
  redactionSet: RedactionSet | undefined,
  opts: ScrubOptions = {},
): RuntimeScrubResult {
  if (runtime === "antigravity") return { ok: true, changed: false };
  if (!homes) return { ok: true, changed: false };
  if (typeof homes === "string") {
    return scrubRuntimeHome(homes, runtime, redactionSet, opts);
  }
  if (Array.isArray(homes)) {
    if (homes.length === 0) return { ok: true, changed: false };
    if (typeof homes[0] === "string") {
      let changed = false;
      for (const home of homes as string[]) {
        const res = scrubRuntimeHome(home, runtime, redactionSet, opts);
        if (!res.ok) return { ...res, changed: changed || res.changed };
        if (res.changed) changed = true;
      }
      return { ok: true, changed };
    }
    const list = homes as TenantRuntimeHome[];
    const selected = list.filter((h) => h.runtime === runtime);
    if (selected.length === 0) return { ok: true, changed: false };
    let changed = false;
    for (const h of selected) {
      const res = scrubRuntimeHome(h.home, runtime, redactionSet, opts);
      if (!res.ok) return { ...res, changed: changed || res.changed };
      if (res.changed) changed = true;
    }
    return { ok: true, changed };
  }
  if ("hermesHome" in (homes as TenantRecord)) {
    const rec = homes as TenantRecord;
    const home = runtimeHomeForRecord(rec, runtime);
    if (home === null) return { ok: false, changed: false, reason: "scrub_error" };
    return scrubRuntimeHome(home, runtime, redactionSet, opts);
  }
  const mapped = homes as Partial<Record<string, string>>;
  const home = mapped[runtime];
  if (!home) return { ok: true, changed: false };
  return scrubRuntimeHome(home, runtime, redactionSet, opts);
}

// ── Scrub marker / snapshot orchestration (design §3 item 10, §5, §7) ───────────────────

export interface ScrubSnapshot {
  tenantId: string;
  turnId: string;
  runtime: string;
  redactionSet: RedactionSet;
  entries: Array<{ id: string; version: number }>;
  createdAt: string;
}

export function scrubSnapshotKey(tenantId: string, turnId: string): string {
  return `${tenantId}:${turnId}`;
}

export function clearScrubSnapshotsForTenant(
  snapshots: Map<string, ScrubSnapshot>,
  tenantId: string,
): number {
  let removed = 0;
  const prefix = `${tenantId}:`;
  for (const key of [...snapshots.keys()]) {
    if (key === tenantId || key.startsWith(prefix)) {
      snapshots.delete(key);
      removed += 1;
    }
  }
  return removed;
}

export function auditScrubFailed(
  audit: Pick<AuditLog, "record"> | undefined,
  tenantId: string,
  runtime: string,
  reason: string,
): void {
  try {
    audit?.record(
      "system",
      "variables.scrub.failed",
      `team:${tenantId}`,
      `runtime=${runtime} reason=${reason}`,
    );
  } catch {
    /* audit failure must not hide the primary flow */
  }
}

/** Parse marker entries (`["id@version", ...]`) without ever touching secret values. */
export function parseScrubMarkerEntries(
  raw: string,
): Array<{ id: string; version: number }> | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const out: Array<{ id: string; version: number }> = [];
    for (const item of parsed) {
      if (typeof item === "string") {
        const at = item.lastIndexOf("@");
        if (at <= 0) return null;
        const id = item.slice(0, at);
        const version = Number(item.slice(at + 1));
        if (!id || !Number.isInteger(version) || version < 0) return null;
        out.push({ id, version });
      } else if (typeof item === "object" && item !== null) {
        const obj = item as { id?: unknown; version?: unknown };
        if (typeof obj.id !== "string" || !obj.id || typeof obj.version !== "number" || !Number.isInteger(obj.version) || obj.version < 0) {
          return null;
        }
        out.push({ id: obj.id, version: obj.version });
      } else {
        return null;
      }
    }
    return out;
  } catch {
    return null;
  }
}

export interface StateLikeForScrub {
  registry: {
    get(id: string): TenantRecord | null | undefined;
  };
}

/** Scrub all pending markers for a tenant at boot (before serving): the in-memory literal
 * snapshot is gone, so each marker is rebuilt from the store when every listed row still
 * exists at the recorded version, is a secret row, and decrypts. Otherwise the team seals
 * with reason `snapshot_lost`. */
export function recoverScrubMarkersAtBoot(state: {
  registry: { get(id: string): TenantRecord | null | undefined };
  variables: import("./variable-store").VariableStore;
  audit: AuditLog;
  scrubSnapshots?: Map<string, ScrubSnapshot>;
}): { processed: number; cleared: number; sealed: number } {
  const summary = { processed: 0, cleared: 0, sealed: 0 };
  for (const marker of state.variables.listScrubPending()) {
    summary.processed += 1;
    const entries = parseScrubMarkerEntries(marker.entries);
    const rows: Array<{ name: string; value: string }> = [];
    let valid = Boolean(entries && entries.length > 0);
    if (valid && entries) {
      for (const entry of entries) {
        const row = state.variables.getRowById(entry.id);
        if (!row || row.version !== entry.version || row.kind !== "secret") {
          valid = false;
          break;
        }
        const dec = state.variables.tryDecrypt(row);
        if (!dec.ok || dec.value === undefined) {
          valid = false;
          break;
        }
        rows.push({ name: row.name, value: dec.value });
      }
    }
    if (!valid || rows.length === 0) {
      auditScrubFailed(state.audit, marker.tenantId, marker.runtime, "snapshot_lost");
      state.variables.markScrubSealed(marker.tenantId, marker.turnId);
      summary.sealed += 1;
      continue;
    }
    const rec = state.registry.get(marker.tenantId);
    if (!rec) {
      auditScrubFailed(state.audit, marker.tenantId, marker.runtime, "snapshot_lost");
      state.variables.markScrubSealed(marker.tenantId, marker.turnId);
      summary.sealed += 1;
      continue;
    }
    const set = buildRedactionSet(rows);
    const res = scrubRuntimeTranscripts(rec, marker.runtime, set, { audit: state.audit });
    if (res.ok) {
      state.variables.clearScrubPending(marker.tenantId, marker.turnId);
      state.scrubSnapshots?.delete(scrubSnapshotKey(marker.tenantId, marker.turnId));
      summary.cleared += 1;
    } else {
      auditScrubFailed(state.audit, marker.tenantId, marker.runtime, res.reason ?? "scrub_error");
      state.variables.markScrubSealed(marker.tenantId, marker.turnId);
      summary.sealed += 1;
    }
  }
  return summary;
}

export const recoverPendingScrubsAtBoot = recoverScrubMarkersAtBoot;
export const recoverScrubPendingMarkers = recoverScrubMarkersAtBoot;
export const recoverPendingScrubs = recoverScrubMarkersAtBoot;

export interface TurnScrubFinalResult {
  ok: boolean;
  changed?: boolean;
  reason?: string;
}

/** Finalize the post-child transcript scrub for one turn (design §3 item 10): on success the
 * scrub marker is cleared and the in-memory snapshot discarded; on failure the marker is
 * sealed, `variables.scrub.failed` audited, and the snapshot retained for retry. The turn
 * itself still completes (a sealed team refuses its next injecting turn). */
export function finalizeTurnScrub(state: GatewayState, snapshot: ScrubSnapshot): TurnScrubFinalResult {
  const set = snapshot.redactionSet ?? EMPTY_REDACTION_SET;
  const rec = state.registry.get(snapshot.tenantId);
  const res = rec
    ? scrubRuntimeTranscripts(rec, snapshot.runtime, set, { audit: state.audit })
    : { ok: false, changed: false, reason: "scrub_error" };
  if (res.ok) {
    state.variables.clearScrubPending(snapshot.tenantId, snapshot.turnId);
    state.scrubSnapshots.delete(scrubSnapshotKey(snapshot.tenantId, snapshot.turnId));
    return { ok: true, changed: res.changed };
  }
  auditScrubFailed(state.audit, snapshot.tenantId, snapshot.runtime, res.reason ?? "scrub_error");
  state.variables.markScrubSealed(snapshot.tenantId, snapshot.turnId);
  state.scrubSnapshots.set(scrubSnapshotKey(snapshot.tenantId, snapshot.turnId), snapshot);
  return { ok: false, changed: res.changed, reason: res.reason ?? "scrub_error" };
}

/** Alias used by tests and orchestration docs. */
export const scrubAfterTurn = finalizeTurnScrub;

/** Scrub a team's runtime home for a given literal set (helper around the resolver). */
export function scrubTeam(
  state: Pick<GatewayState, "registry" | "audit">,
  tenantId: string,
  runtime: string,
  redactionSet: RedactionSet | undefined,
  opts: ScrubOptions = {},
): RuntimeScrubResult {
  const rec = state.registry.get(tenantId);
  if (!rec) return { ok: false, changed: false, reason: "scrub_error" };
  return scrubRuntimeTranscripts(rec, runtime, redactionSet, { audit: state.audit, ...opts });
}

/**
 * Retry pending sealed scrub markers before an injecting turn starts (under the chat lock):
 * runtime-failed markers retry with their in-memory snapshot; a successful retry clears the
 * marker and unseals the team. A boot-sealed marker has no snapshot and refuses the turn.
 * A failed retry audits `variables.scrub.failed`, keeps the marker sealed and retains the
 * snapshot. No timer ever retries a scrub.
 */
export function retryPendingScrubsForInjectingTurn(
  state: Pick<GatewayState, "registry" | "audit" | "variables" | "scrubSnapshots">,
  tenantId: string,
): { ok: boolean; reason?: string } {
  const markers = state.variables
    .listScrubPending()
    .filter((m) => m.tenantId === tenantId && m.sealedAt !== null);
  if (markers.length === 0) return { ok: true };
  for (const marker of markers) {
    const key = scrubSnapshotKey(tenantId, marker.turnId);
    const snapshot = state.scrubSnapshots.get(key);
    if (!snapshot) return { ok: false, reason: "snapshot_lost" };
    const rec = state.registry.get(tenantId);
    if (!rec) return { ok: false, reason: "snapshot_lost" };
    const res = scrubRuntimeTranscripts(
      rec,
      marker.runtime,
      snapshot.redactionSet ?? EMPTY_REDACTION_SET,
      { audit: state.audit },
    );
    if (!res.ok) {
      auditScrubFailed(state.audit, tenantId, marker.runtime, res.reason ?? "scrub_error");
      state.variables.markScrubSealed(tenantId, marker.turnId);
      return { ok: false, reason: res.reason ?? "scrub_error" };
    }
    state.variables.clearScrubPending(tenantId, marker.turnId);
    state.scrubSnapshots.delete(key);
  }
  return { ok: true };
}
