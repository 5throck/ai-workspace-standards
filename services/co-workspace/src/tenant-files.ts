/**
 * Wave A (P11): tenant files + turn history.
 * - listTenantFiles / readTenantFile: tenant-confined, read-only path resolution with a
 *   denylist (`.env`, `auth.json`, `*-home`, anything outside the project dir) and size caps.
 * - TurnStore: per-turn event summaries persisted in SQLite (turns table), pruned to the
 *   last 100 turns per tenant (C4).
 */

import { Database } from "bun:sqlite";
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";

const MAX_FILE_BYTES = 256 * 1024;
const DENYLIST_NAMES = new Set([".env", "auth.json", "auth.lock", "state.db", "state.db-wal", "state.db-shm"]);

export function isDeniedName(name: string): boolean {
  if (DENYLIST_NAMES.has(name)) return true;
  if (name === ".git") return true;
  if (name === ".env" || name.startsWith(".env.")) return true;
  if (/\.(pem|key|p12|pfx)$/i.test(name)) return true;
  return false;
}

export interface FileEntry {
  name: string;
  type: "file" | "dir";
  size?: number;
  modified?: string;
}

/** Resolve a user-supplied path INSIDE the tenant project dir; null = rejected. */
function safeResolve(projectDir: string, relPath: string): string | null {
  const root = realpathSync(projectDir);
  const target = join(root, relPath);
  const rel = relative(root, target);
  // rel === "" is the tenant root itself — a valid listing target (readTenantFile re-checks isFile).
  if (rel.startsWith("..") || (rel !== "" && rel.split(sep).some(isDeniedName))) return null;
  if (!existsSync(target)) return null;
  const real = realpathSync(target);
  if (!real.startsWith(root + sep) && real !== root) return null;
  if (real !== root && relative(root, real).split(sep).some(isDeniedName)) return null;
  return target;
}

export function listTenantFiles(projectDir: string, relPath = ""): FileEntry[] | null {
  let target: string | null;
  try {
    target = safeResolve(projectDir, relPath);
  } catch {
    return null;
  }
  if (!target) return null;
  if (!statSync(target).isDirectory()) return null;
  const out: FileEntry[] = [];
  for (const name of readdirSync(target).sort()) {
    if (isDeniedName(name)) continue;
    const full = join(target, name);
    const st = statSync(full);
    out.push({
      name,
      type: st.isDirectory() ? "dir" : "file",
      size: st.isFile() ? st.size : undefined,
      modified: st.mtime.toISOString(),
    });
  }
  return out;
}

/** Read a file's text content; null = rejected, { tooLarge: true } = over cap. */
export function readTenantFile(
  projectDir: string,
  relPath: string,
): { content: string } | null | { tooLarge: true } {
  let target: string | null;
  try {
    target = safeResolve(projectDir, relPath);
  } catch {
    return null;
  }
  if (!target) return null;
  if (!statSync(target).isFile()) return null;
  const size = statSync(target).size;
  if (size > MAX_FILE_BYTES) return { tooLarge: true };
  try {
    return { content: readFileSync(target, "utf8") };
  } catch {
    return null;
  }
}

/** File-workflow design (2026-12-27): bounded binary download cap — 10 MiB per file for
 * the first release. Server-side truth: the listing may display an earlier size, so the
 * cap is enforced against the OPENED file, not the listing entry. */
export const DOWNLOAD_MAX_BYTES = 10 * 1024 * 1024;

export interface TenantFileBytes {
  /** Checked basename — the ONLY name that may reach response metadata. */
  name: string;
  size: number;
  bytes: Uint8Array;
}

/** Read a file's RAW bytes for download. Same confinement + denylist rules as the text
 * preview (null = rejected); `{ tooLarge: true }` = over the download cap.
 *
 * ONE verified handle carries the whole operation (file-workflow design: "Open and read
 * one verified file handle within the allowed root so authorization, metadata, and
 * delivered bytes describe the same file"), hardened per the defensive download review:
 *
 *  1. NO BLOCKING ON SPECIAL PATHS: a follow-the-link statSync pre-check refuses anything
 *     that is not a regular file BEFORE openSync — opening a FIFO/device/socket would
 *     otherwise block the gateway (openSync has no non-blocking mode here). In-root
 *     symlinks to regular files keep working (stat follows; open follows).
 *  2. HANDLE-IDENTITY RE-VERIFICATION (the existing safeResolve realpath pattern, re-run
 *     AFTER the open): the validated path must still resolve inside the root, and the
 *     re-statted object must be the SAME file the handle holds (dev+ino match) — a swap
 *     between resolve and open cannot make authorization, metadata, and bytes disagree.
 *  3. SHORT/INCONSISTENT READS ARE REFUSED: a read that yields fewer bytes than the
 *     opened handle declared returns null (never a truncated "success").
 * No text decoding ever touches the bytes. */
export function readTenantFileBytes(
  projectDir: string,
  relPath: string,
  maxBytes: number,
): TenantFileBytes | null | { tooLarge: true } {
  let target: string | null;
  try {
    target = safeResolve(projectDir, relPath);
  } catch {
    return null;
  }
  if (!target) return null;
  const name = basename(target);
  try {
    // Pre-open regular-file screen (follows links, never blocks on specials).
    if (!statSync(target).isFile()) return null;
  } catch {
    return null;
  }
  let fd: number;
  try {
    fd = openSync(target, "r");
  } catch {
    return null;
  }
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile()) return null; // re-check ON the handle: regular files only
    if (opened.size > maxBytes) return { tooLarge: true };
    // Re-run the safeResolve in-root check AFTER the open + identity match against the
    // handle, so the validated path and the delivered bytes are the same object.
    const root = realpathSync(projectDir);
    const real = realpathSync(target);
    if (!real.startsWith(root + sep) && real !== root) return null;
    const realSt = statSync(real);
    if (realSt.dev !== opened.dev || realSt.ino !== opened.ino) return null;
    const bytes = new Uint8Array(opened.size);
    let read = 0;
    while (read < opened.size) {
      const n = readSync(fd, bytes, read, opened.size - read, read);
      if (n <= 0) break;
      read += n;
    }
    // Inconsistent read (fewer bytes than the handle declared): refuse, never truncate.
    if (read !== opened.size) return null;
    return { name, size: read, bytes: bytes.subarray(0, read) };
  } catch {
    return null;
  } finally {
    try {
      closeSync(fd);
    } catch {
      /* already closed */
    }
  }
}

export interface TurnRecord {
  tenantId: string;
  seq: number;
  sessionId: string | null;
  exitCode: number | null;
  finalText: string;
  inputTokens: number;
  outputTokens: number;
  at: string;
  /** Round-3 shared teams (D-S4): the authenticated principal that issued the turn.
   * NULL = legacy row (pre-migration) or a callerless surface — personal-team rendering
   * treats NULL exactly as before ("legacy" tag in the web history). */
  actingPrincipal: string | null;
  /** Caller kind resolved at turn start (design 2026-12-19 §1); NULL on legacy rows. */
  callerKind: string | null;
  /** Random v4 UUID generated at turn start; NULL on legacy rows. */
  turnId: string | null;
}

const MAX_TURNS_PER_TENANT = 100;

/** Wave A/C4: per-turn summaries, pruned to the last 100 per tenant. */
export class TurnStore {
  private readonly db: Database;

  constructor(dataDir: string) {
    const dir = join(dataDir, "tenants");
    mkdirSync(dir, { recursive: true });
    this.db = new Database(join(dir, "turns.db"));
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec(`CREATE TABLE IF NOT EXISTS turns (
      tenant_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      session_id TEXT,
      exit_code INTEGER,
      final_text TEXT,
      input_tokens INTEGER DEFAULT 0,
      output_tokens INTEGER DEFAULT 0,
      at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, seq)
    );`);
    // Round-3 shared teams (D-S4): per-turn attribution. Additive ALTER through this store's
    // existing ensure pattern (CREATE IF NOT EXISTS + guarded ALTER — there is no versioned
    // runner here and the column needs none): legacy rows keep acting_principal = NULL, no
    // backfill, no rewrite of final_text blobs.
    try {
      this.db.exec("ALTER TABLE turns ADD COLUMN acting_principal TEXT");
    } catch (err) {
      if (!(err instanceof Error && err.message.includes("duplicate column name"))) throw err;
    }
    // Design 2026-12-19 §1: caller kind and random turn id added guardedly; legacy rows NULL.
    for (const ddl of [
      "ALTER TABLE turns ADD COLUMN caller_kind TEXT",
      "ALTER TABLE turns ADD COLUMN turn_id TEXT",
    ]) {
      try {
        this.db.exec(ddl);
      } catch (err) {
        if (!(err instanceof Error && err.message.includes("duplicate column name"))) throw err;
      }
    }
    // Conversation-resume slice 2 (ADR 0119): optional question child rows. Repeatable
    // migration, created EMPTY (no legacy backfill); the FK cascade ties retention and
    // lifecycle deletion to the parent turns rows. foreign_keys is enabled on THIS
    // connection — the same one that creates and writes the table — and the cascade is
    // covered by tests (ADR-0119 acceptance).
    this.db.exec(`CREATE TABLE IF NOT EXISTS turn_questions (
      tenant_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      prompt_excerpt TEXT NOT NULL,
      truncated INTEGER NOT NULL DEFAULT 0 CHECK (truncated IN (0, 1)),
      PRIMARY KEY (tenant_id, seq),
      FOREIGN KEY (tenant_id, seq) REFERENCES turns (tenant_id, seq) ON DELETE CASCADE
    );`);
    this.db.exec("PRAGMA foreign_keys = ON;");
  }

  record(
    tenantId: string,
    turn: Omit<TurnRecord, "tenantId" | "seq" | "at" | "actingPrincipal" | "callerKind" | "turnId"> & {
      actingPrincipal?: string | null;
      callerKind?: string | null;
      turnId?: string | null;
      /** Conversation-resume slice 2 (ADR 0119): optional redacted question excerpt,
       * inserted as the answer's child row in the SAME transaction. */
      question?: { excerpt: string; truncated: boolean };
    },
  ): void {
    // SINGLE-PROCESS ONLY (2026-10-03 review): MAX(seq)+1 + INSERT is race-free under the
    // gateway's one-process + per-tenant chatLock assumptions. A second gateway process
    // sharing this dataDir would hit PK conflicts AFTER the turn completed. Same invariant
    // class as RateLimiter's in-memory buckets.
    //
    // Slice 2 (ADR 0119): the answer row and its optional question child row commit in
    // ONE transaction on the serialized turn path; the question insert failing rolls the
    // whole write back and retries the existing ANSWER-ONLY record once with the same
    // identity — the live answer and the history summary survive persistence failure.
    const insertAll = this.db.transaction((withQuestion: boolean) => {
      const row = this.db
        .query("SELECT COALESCE(MAX(seq), 0) AS max FROM turns WHERE tenant_id = ?")
        .get(tenantId) as { max: number };
      const seq = row.max + 1;
      this.db
        .query(
          `INSERT INTO turns (tenant_id, seq, session_id, exit_code, final_text, input_tokens, output_tokens, at, acting_principal, caller_kind, turn_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          tenantId,
          seq,
          turn.sessionId ?? null,
          turn.exitCode ?? null,
          turn.finalText.slice(0, 4000),
          turn.inputTokens,
          turn.outputTokens,
          new Date().toISOString(),
          turn.actingPrincipal ?? null,
          turn.callerKind ?? null,
          turn.turnId ?? null,
        );
      if (withQuestion && turn.question) {
        this.db
          .query("INSERT INTO turn_questions (tenant_id, seq, prompt_excerpt, truncated) VALUES (?, ?, ?, ?)")
          .run(tenantId, seq, turn.question.excerpt, turn.question.truncated ? 1 : 0);
      }
      // C4: prune to the last MAX_TURNS_PER_TENANT per tenant. The FK cascade removes the
      // pruned turns' question child rows with them (retention stays tied, no extra bookkeeping).
      this.db
        .query(
          `DELETE FROM turns WHERE tenant_id = ? AND seq <=
           (SELECT MAX(seq) - ? FROM turns WHERE tenant_id = ?)`,
        )
        .run(tenantId, MAX_TURNS_PER_TENANT, tenantId);
    });
    try {
      insertAll(turn.question !== undefined);
    } catch (err) {
      if (!turn.question) throw err;
      insertAll(false); // answer-only retry, same identity — question capture is optional
    }
  }

  /** Admin stats: global turn/token totals. */
  aggregate(): { totalTurns: number; totalInputTokens: number; totalOutputTokens: number } {
    const row = this.db
      .query(
        "SELECT COUNT(*) AS n, COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o FROM turns",
      )
      .get() as { n: number; i: number; o: number };
    return { totalTurns: row.n, totalInputTokens: row.i, totalOutputTokens: row.o };
  }

  /** Browser reconnect (design 2026-12-28): the stored row for an exact run's server turn
   * UUID inside one tenant. Returns null when no row exists (missing row, pruned, deleted). */
  findByTurnId(tenantId: string, turnId: string): TurnRecord | null {
    const r = this.db
      .query("SELECT * FROM turns WHERE tenant_id = ? AND turn_id = ?")
      .get(tenantId, turnId) as Record<string, unknown> | null;
    if (!r) return null;
    return {
      tenantId: r.tenant_id as string,
      seq: r.seq as number,
      sessionId: (r.session_id as string | null) ?? null,
      exitCode: (r.exit_code as number | null) ?? null,
      finalText: (r.final_text as string) ?? "",
      inputTokens: (r.input_tokens as number) ?? 0,
      outputTokens: (r.output_tokens as number) ?? 0,
      at: r.at as string,
      actingPrincipal: (r.acting_principal as string | null) ?? null,
      callerKind: (r.caller_kind as string | null) ?? null,
      turnId: (r.turn_id as string | null) ?? null,
    };
  }

  /** Turn counts grouped by tenant (for per-user rollups). */
  countsByTenant(): Map<string, number> {
    const rows = this.db
      .query("SELECT tenant_id, COUNT(*) AS n FROM turns GROUP BY tenant_id")
      .all() as { tenant_id: string; n: number }[];
    return new Map(rows.map((r) => [r.tenant_id, r.n]));
  }

  deleteTenant(tenantId: string): void {
    // The FK cascade removes the tenant's turn_questions rows with their parents
    // (slice 2 / ADR 0119).
    this.db.query("DELETE FROM turns WHERE tenant_id = ?").run(tenantId);
  }

  /** Question excerpts for one tenant (bounded by the retention ceiling), keyed by seq.
   * Absence = legacy turn or capture-off — the UI shows the question as unavailable. */
  listQuestions(tenantId: string): Map<number, { excerpt: string; truncated: boolean }> {
    const rows = this.db
      .query("SELECT seq, prompt_excerpt, truncated FROM turn_questions WHERE tenant_id = ?")
      .all(tenantId) as Array<{ seq: number; prompt_excerpt: string; truncated: number }>;
    const map = new Map<number, { excerpt: string; truncated: boolean }>();
    for (const r of rows) map.set(r.seq, { excerpt: r.prompt_excerpt, truncated: r.truncated === 1 });
    return map;
  }

  /** Transcript purge (slice 2 / ADR 0119): clear saved question rows AND answer text in
   * ONE transaction, preserving turn counters, attribution, and usage totals. Called
   * under the existing per-team purge lock BEFORE the seal clears. */
  purgeConversationText(tenantId: string): void {
    this.db.transaction(() => {
      this.db.query("DELETE FROM turn_questions WHERE tenant_id = ?").run(tenantId);
      this.db.query("UPDATE turns SET final_text = '' WHERE tenant_id = ?").run(tenantId);
    })();
  }

  /** Graceful shutdown (2026-10-03 review H3): checkpoint WAL before process exit. */
  close(): void {
    this.db.close();
  }

  list(tenantId: string, limit = 50): TurnRecord[] {
    const rows = this.db
      .query(
        "SELECT * FROM turns WHERE tenant_id = ? ORDER BY seq DESC LIMIT ?",
      )
      .all(tenantId, limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      tenantId: r.tenant_id as string,
      seq: r.seq as number,
      sessionId: (r.session_id as string | null) ?? null,
      exitCode: (r.exit_code as number | null) ?? null,
      finalText: (r.final_text as string) ?? "",
      inputTokens: (r.input_tokens as number) ?? 0,
      outputTokens: (r.output_tokens as number) ?? 0,
      at: r.at as string,
      actingPrincipal: (r.acting_principal as string | null) ?? null,
      callerKind: (r.caller_kind as string | null) ?? null,
      turnId: (r.turn_id as string | null) ?? null,
    }));
  }
}
