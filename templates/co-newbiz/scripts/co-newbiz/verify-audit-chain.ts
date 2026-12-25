#!/usr/bin/env bun
// @version 1.0.0
/**
 * verify-audit-chain.ts — read-only tamper-evidence verifier for audit_log
 * (ADR-0240, design 2026-12-22-audit-followups-design §4.4).
 *
 * Usage:
 *   bun scripts/co-newbiz/verify-audit-chain.ts [--db-path <path>] [--json] [--require-hmac]
 *
 * Default DB path: CO_NEWBIZ_DB_PATH or db/data/co-newbiz.sqlite. The database
 * is opened with { readonly: true }; this script never writes or creates the DB.
 *
 * Exit codes:
 *   0  verified (an unkeyed chain prints an informational note)
 *   1  integrity/tamper/gap/head/legacy-count failure
 *   2  usage/configuration/key/schema error
 */
import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  AUDIT_CHAIN_GENESIS,
  AuditChainConfigError,
  canonicalAuditChainPayload,
  parseAuditRowHash,
  resolveAuditChainKeys,
  verifyAuditRowHash,
  type AuditChainKeys,
} from "../../db/lib/audit-chain.ts";

export interface AuditChainMismatch {
  seq: number | null;
  id: string | null;
  reason: string;
}

export interface AuditChainVerification {
  exitCode: 0 | 1 | 2;
  ok: boolean;
  errorCode?: string;
  message?: string;
  legacy_prefix_recorded: number | null;
  legacy_prefix_actual: number | null;
  chain_rows: number;
  first_seq: number | null;
  last_seq: number | null;
  head_seq: number | null;
  head_hash: string | null;
  unkeyed_rows: number;
  mismatches: AuditChainMismatch[];
  notes: string[];
}

interface ChainRow {
  id: string;
  actor_user_id: string;
  action: string;
  target: string;
  created_at: string;
  ip: string | null;
  user_agent: string | null;
  route: string | null;
  detail: string | null;
  attempted_user_id: string | null;
  chain_seq: number;
  prev_hash: string | null;
  row_hash: string | null;
}

interface HeadRow {
  last_seq: number;
  last_hash: string;
  legacy_prefix_rows: number;
}

function errorResult(code: string, message: string): AuditChainVerification {
  return {
    exitCode: 2,
    ok: false,
    errorCode: code,
    message,
    legacy_prefix_recorded: null,
    legacy_prefix_actual: null,
    chain_rows: 0,
    first_seq: null,
    last_seq: null,
    head_seq: null,
    head_hash: null,
    unkeyed_rows: 0,
    mismatches: [],
    notes: [],
  };
}

/**
 * Verify an open (read-only) database. Never mutates it.
 */
export function verifyAuditChain(
  db: Database,
  opts: { requireHmac?: boolean; keys?: AuditChainKeys; env?: Record<string, string | undefined> } = {},
): AuditChainVerification {
  const cols = new Set((db.query("PRAGMA table_info(audit_log)").all() as Array<{ name: string }>).map((c) => c.name));
  const hasChainCols = ["chain_seq", "prev_hash", "row_hash"].every((c) => cols.has(c));
  const hasIndex = Boolean(
    db.query("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_audit_log_chain_seq'").get(),
  );
  const hasHeadTable = Boolean(
    db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'audit_log_chain_head'").get(),
  );
  if (!hasChainCols || !hasIndex || !hasHeadTable) {
    return errorResult(
      "audit_chain_schema_missing",
      "audit_log chain schema is missing — migration 0235_audit_log_chain.sql is not applied to this database.",
    );
  }

  let keys: AuditChainKeys;
  try {
    keys = opts.keys ?? resolveAuditChainKeys(opts.env ?? process.env);
  } catch (err) {
    if (err instanceof AuditChainConfigError) return errorResult(err.code, err.message);
    return errorResult("audit_chain_hmac_config_invalid", err instanceof Error ? err.message : String(err));
  }

  const head = db
    .query("SELECT last_seq, last_hash, legacy_prefix_rows FROM audit_log_chain_head WHERE id = 1")
    .get() as HeadRow | undefined;
  if (!head) {
    return errorResult("audit_chain_head_missing", "audit_log_chain_head row (id=1) is missing.");
  }

  const mismatches: AuditChainMismatch[] = [];
  const notes: string[] = [];

  const legacyActual = (db.query("SELECT COUNT(*) AS n FROM audit_log WHERE chain_seq IS NULL").get() as { n: number })
    .n;
  if (legacyActual !== head.legacy_prefix_rows) {
    mismatches.push({ seq: null, id: null, reason: "legacy_prefix_count_mismatch" });
  }

  let chainRows = 0;
  let firstSeq: number | null = null;
  let lastSeq: number | null = null;
  let lastHash: string | null = null;
  let prevHash: string | null = null;
  let unkeyedRows = 0;
  let keyMissing: string | null = null;

  const stmt = db.query(
    `SELECT id, actor_user_id, action, target, created_at, ip, user_agent, route, detail, attempted_user_id,
            chain_seq, prev_hash, row_hash
       FROM audit_log WHERE chain_seq IS NOT NULL ORDER BY chain_seq ASC`,
  );
  const iter = stmt.iterate() as IterableIterator<ChainRow>;
  for (const row of iter) {
    chainRows += 1;
    if (firstSeq === null) firstSeq = row.chain_seq;
    const expectedSeq = chainRows;
    if (row.chain_seq !== expectedSeq) {
      mismatches.push({ seq: row.chain_seq, id: row.id, reason: "sequence_gap" });
    }
    if (typeof row.prev_hash !== "string") {
      mismatches.push({ seq: row.chain_seq, id: row.id, reason: "linkage_mismatch" });
    } else if (prevHash === null) {
      if (row.prev_hash !== AUDIT_CHAIN_GENESIS) {
        mismatches.push({ seq: row.chain_seq, id: row.id, reason: "genesis_linkage_mismatch" });
      }
    } else if (row.prev_hash !== prevHash) {
      // For a gap the expected predecessor is the previous row we actually
      // saw; the gap itself is already reported on this row's sequence.
      mismatches.push({ seq: row.chain_seq, id: row.id, reason: "linkage_mismatch" });
    }

    if (typeof row.row_hash !== "string") {
      // A chained row with a NULL or non-text hash is tamper evidence, never a
      // crash: report it and keep scanning so all mismatches surface.
      mismatches.push({ seq: row.chain_seq, id: row.id, reason: "malformed_row_hash" });
      lastSeq = row.chain_seq;
      continue;
    }

    const parsed = parseAuditRowHash(row.row_hash);
    if (parsed.algorithm === "sha256") unkeyedRows += 1;
    const payload = canonicalAuditChainPayload({
      id: row.id,
      actor_user_id: row.actor_user_id,
      action: row.action,
      target: row.target,
      created_at: row.created_at,
      ip: row.ip,
      user_agent: row.user_agent,
      route: row.route,
      detail: row.detail,
      attempted_user_id: row.attempted_user_id,
      chain_seq: row.chain_seq,
      prev_hash: row.prev_hash as string,
    });
    const verdict = verifyAuditRowHash(payload, row.row_hash, keys);
    if (!verdict.ok) {
      if (verdict.reason === "key_missing") {
        keyMissing = verdict.keyId;
        break;
      }
      mismatches.push({
        seq: row.chain_seq,
        id: row.id,
        reason: verdict.reason === "malformed_hash" ? "malformed_row_hash" : "row_hash_mismatch",
      });
    }
    prevHash = row.row_hash;
    lastSeq = row.chain_seq;
    lastHash = row.row_hash;
  }

  if (keyMissing !== null) {
    return errorResult(`hmac_key_missing:${keyMissing}`, `HMAC key '${keyMissing}' is not configured.`);
  }

  const expectedLastSeq = lastSeq ?? 0;
  const expectedLastHash = lastHash ?? AUDIT_CHAIN_GENESIS;
  if (head.last_seq !== expectedLastSeq || head.last_hash !== expectedLastHash) {
    mismatches.push({ seq: head.last_seq, id: null, reason: "head_mismatch" });
  }

  const ok = mismatches.length === 0;
  if (!ok) {
    // Tamper evidence takes precedence over --require-hmac configuration
    // errors: a broken chain must report exit 1 even when the key is missing.
    return {
      exitCode: 1,
      ok: false,
      legacy_prefix_recorded: head.legacy_prefix_rows,
      legacy_prefix_actual: legacyActual,
      chain_rows: chainRows,
      first_seq: firstSeq,
      last_seq: lastSeq,
      head_seq: head.last_seq,
      head_hash: head.last_hash,
      unkeyed_rows: unkeyedRows,
      mismatches,
      notes,
    };
  }

  if (opts.requireHmac && (keys.mode !== "hmac" || unkeyedRows > 0)) {
    return errorResult(
      "hmac_required",
      keys.mode !== "hmac"
        ? "--require-hmac: no audit chain HMAC key is configured."
        : `--require-hmac: ${unkeyedRows} unkeyed sha256 chain row(s) exist.`,
    );
  }
  if (unkeyedRows > 0) {
    notes.push(
      `${unkeyedRows} chain row(s) are unkeyed sha256 (informational; configure HMAC and --require-hmac for keyed assurance)`,
    );
  }

  return {
    exitCode: 0,
    ok: true,
    legacy_prefix_recorded: head.legacy_prefix_rows,
    legacy_prefix_actual: legacyActual,
    chain_rows: chainRows,
    first_seq: firstSeq,
    last_seq: lastSeq,
    head_seq: head.last_seq,
    head_hash: head.last_hash,
    unkeyed_rows: unkeyedRows,
    mismatches,
    notes,
  };
}

function defaultDbPath(): string {
  return process.env.CO_NEWBIZ_DB_PATH || join(import.meta.dirname, "..", "..", "db", "data", "co-newbiz.sqlite");
}

/** CLI entry point; returns the process exit code. */
export function runVerifyAuditChainCli(argv: string[]): number {
  let dbPath: string | null = null;
  let json = false;
  let requireHmac = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--db-path") {
      dbPath = argv[i + 1] ?? null;
      if (!dbPath) {
        console.error(
          "usage: bun scripts/co-newbiz/verify-audit-chain.ts [--db-path <path>] [--json] [--require-hmac]",
        );
        return 2;
      }
      i++;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--require-hmac") {
      requireHmac = true;
    } else {
      console.error(`unknown argument: ${arg}`);
      console.error("usage: bun scripts/co-newbiz/verify-audit-chain.ts [--db-path <path>] [--json] [--require-hmac]");
      return 2;
    }
  }
  const path = dbPath ?? defaultDbPath();
  if (!existsSync(path)) {
    const res = errorResult("db_not_found", `database file not found: ${path}`);
    emit(res, json);
    return res.exitCode;
  }
  let db: Database;
  try {
    db = new Database(path, { readonly: true });
  } catch (err) {
    const res = errorResult("db_open_failed", err instanceof Error ? err.message : String(err));
    emit(res, json);
    return res.exitCode;
  }
  let result: AuditChainVerification;
  try {
    result = verifyAuditChain(db, { requireHmac });
  } catch (err) {
    if (err instanceof AuditChainConfigError) {
      result = errorResult(err.code, err.message);
    } else {
      result = errorResult("verify_failed", err instanceof Error ? err.message : String(err));
    }
  } finally {
    db.close();
  }
  emit(result, json);
  return result.exitCode;
}

function emit(result: AuditChainVerification, json: boolean): void {
  if (json) {
    console.log(JSON.stringify(result));
    return;
  }
  if (result.errorCode) {
    console.error(`audit chain verification error [${result.errorCode}]: ${result.message ?? ""}`);
    return;
  }
  console.log(`audit chain: ${result.ok ? "VERIFIED" : "FAILED"}`);
  console.log(`  legacy prefix: recorded=${result.legacy_prefix_recorded} actual=${result.legacy_prefix_actual}`);
  console.log(
    `  chain rows: ${result.chain_rows} (first_seq=${result.first_seq ?? "-"} last_seq=${result.last_seq ?? "-"})`,
  );
  console.log(`  head: seq=${result.head_seq} hash=${result.head_hash}`);
  console.log(`  unkeyed rows: ${result.unkeyed_rows}`);
  for (const note of result.notes) console.log(`  note: ${note}`);
  for (const m of result.mismatches) {
    console.log(`  mismatch: seq=${m.seq ?? "-"} id=${m.id ?? "-"} reason=${m.reason}`);
  }
}

if (import.meta.main) {
  process.exit(runVerifyAuditChainCli(process.argv.slice(2)));
}
