// Tamper-evident audit_log chain (ADR-0240, design 2026-12-22-audit-followups-design §4.2-§4.4).
import { afterAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";

const TMP = mkdtempSync(join(tmpdir(), "audit-chain-"));
const MIGRATION_0235 = readFileSync(join(import.meta.dirname, "../../db/migrations/0235_audit_log_chain.sql"), "utf8");

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { appendAudit } = await import("../../db/lib/access-control.ts");
const {
  AUDIT_CHAIN_GENESIS,
  AUDIT_CHAIN_VERSION,
  AuditChainConfigError,
  canonicalAuditChainPayload,
  hashAuditChainRow,
  parseAuditRowHash,
  resetAuditChainWarningForTests,
  resolveAuditChainKeys,
  verifyAuditRowHash,
} = await import("../../db/lib/audit-chain.ts");
const { verifyAuditChain } = await import("../../scripts/co-newbiz/verify-audit-chain.ts");

const NOW = "2026-12-22T10:00:00.000Z";
let dbCounter = 0;
const openDbs: Database[] = [];

function withEnv(vars: Record<string, string | undefined>, fn: () => void): void {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) previous[key] = process.env[key];
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function withEnvAsync(vars: Record<string, string | undefined>, fn: () => Promise<void>): Promise<void> {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) previous[key] = process.env[key];
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    await fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const CLEAN_ENV = {
  CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: undefined,
  CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID: undefined,
  CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY: undefined,
};

function freshMigratedDb(label: string): Database {
  const path = join(TMP, `${label}-${++dbCounter}.sqlite`);
  resetDb();
  runMigrations(path);
  const db = getDb(path) as Database;
  openDbs.push(db);
  return db;
}

function legacyStub(kind: "five" | "ten"): Database {
  const db = new Database(":memory:");
  const origin = kind === "ten" ? ", ip TEXT, user_agent TEXT, route TEXT, detail TEXT, attempted_user_id TEXT" : "";
  db.run(
    `CREATE TABLE audit_log (id TEXT PRIMARY KEY NOT NULL, actor_user_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL${origin})`,
  );
  openDbs.push(db);
  return db;
}

function head(db: Database): { last_seq: number; last_hash: string; legacy_prefix_rows: number } {
  return db.query("SELECT last_seq, last_hash, legacy_prefix_rows FROM audit_log_chain_head WHERE id = 1").get() as {
    last_seq: number;
    last_hash: string;
    legacy_prefix_rows: number;
  };
}

function appendRow(db: Database, target: string, now = NOW): string {
  return appendAudit(db, {
    actor: "chain-user",
    action: "chain_probe",
    target,
    now,
    ip: "203.0.113.5",
    userAgent: "ChainTest/1.0",
    route: "POST /api/chain",
    detail: "probe",
  });
}

afterAll(() => {
  for (const db of openDbs) {
    try {
      db.close();
    } catch {
      // already closed
    }
  }
  resetDb();
  if (existsSync(TMP)) rmSync(TMP, { recursive: true, force: true });
});

describe("canonical payload, key config and hashing (pure)", () => {
  const row = {
    id: "A1",
    actor_user_id: "u",
    action: "act",
    target: "t",
    created_at: NOW,
    ip: "203.0.113.5" as string | null,
    user_agent: "UA" as string | null,
    route: "GET /x" as string | null,
    detail: "d" as string | null,
    attempted_user_id: null as string | null,
    chain_seq: 1,
    prev_hash: AUDIT_CHAIN_GENESIS,
  };

  test("canonical payload is deterministic, prefixed and null-normalized in fixed field order", () => {
    const payload = canonicalAuditChainPayload(row);
    expect(payload.startsWith(`${AUDIT_CHAIN_VERSION}\n`)).toBe(true);
    const arr = JSON.parse(payload.slice(AUDIT_CHAIN_VERSION.length + 1)) as unknown[];
    expect(arr).toEqual(["A1", "u", "act", "t", NOW, "203.0.113.5", "UA", "GET /x", "d", null, 1, "GENESIS"]);
    expect(canonicalAuditChainPayload({ ...row, attempted_user_id: undefined as unknown as null })).toBe(payload);
    const other = canonicalAuditChainPayload({ ...row, chain_seq: 2 });
    expect(other).not.toBe(payload);
  });

  test("resolveAuditChainKeys: unkeyed fallback warns once; single key shorthand and key map", () => {
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(" "));
    try {
      resetAuditChainWarningForTests();
      const unkeyed = resolveAuditChainKeys({});
      expect(unkeyed).toEqual({ mode: "unkeyed", activeKeyId: null, keys: {} });
      resolveAuditChainKeys({});
      expect(warnings.filter((w) => w.includes("audit_log chain is unkeyed sha256"))).toHaveLength(1);
    } finally {
      console.warn = originalWarn;
    }

    const single = resolveAuditChainKeys({ CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY: "secret-1" });
    expect(single).toEqual({ mode: "hmac", activeKeyId: "k1", keys: { k1: "secret-1" } });
    expect(
      resolveAuditChainKeys({ CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY: "secret-2", CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID: "k9" }),
    ).toEqual({ mode: "hmac", activeKeyId: "k9", keys: { k9: "secret-2" } });

    // Key map is authoritative when set; rotation keeps old ids.
    expect(
      resolveAuditChainKeys({
        CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: JSON.stringify({ k1: "old", k2: "new" }),
        CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID: "k2",
        CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY: "ignored",
      }),
    ).toEqual({ mode: "hmac", activeKeyId: "k2", keys: { k1: "old", k2: "new" } });
  });

  test("malformed or partial HMAC config fails closed with audit_chain_hmac_config_invalid", () => {
    const badConfigs: Array<Record<string, string | undefined>> = [
      { CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: "{not json" },
      { CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: "[]" },
      { CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: JSON.stringify({ "bad key": "s" }) },
      { CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: JSON.stringify({ k1: "" }) },
      { CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: JSON.stringify({ k1: 123 }) },
      { CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: JSON.stringify({ k2: "TOP_SECRET_VALUE_123" }) },
      { CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY: "TOP_SECRET_VALUE_123", CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID: "bad id" },
    ];
    for (const env of badConfigs) {
      expect(() => resolveAuditChainKeys(env)).toThrow(AuditChainConfigError);
      try {
        resolveAuditChainKeys(env);
      } catch (err) {
        expect((err as Error).message).toContain("audit_chain_hmac_config_invalid");
        expect((err as Error).message).not.toContain("TOP_SECRET_VALUE_123");
      }
    }
  });

  test("hashAuditChainRow: sha256 unkeyed, hmac-sha256:<kid> keyed; parse/verify round-trip and key miss", () => {
    const payload = canonicalAuditChainPayload(row);
    const unkeyedKeys = { mode: "unkeyed" as const, activeKeyId: null, keys: {} };
    const h1 = hashAuditChainRow(payload, unkeyedKeys);
    expect(h1).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(hashAuditChainRow(payload, unkeyedKeys)).toBe(h1);
    expect(parseAuditRowHash(h1)).toEqual({ algorithm: "sha256", hex: h1.slice(7) });
    expect(verifyAuditRowHash(payload, h1, unkeyedKeys)).toEqual({ ok: true });
    expect(verifyAuditRowHash(`${payload}x`, h1, unkeyedKeys)).toEqual({ ok: false, reason: "mismatch" });

    const hmacKeys = { mode: "hmac" as const, activeKeyId: "k2", keys: { k1: "old", k2: "new" } };
    const h2 = hashAuditChainRow(payload, hmacKeys);
    expect(h2).toMatch(/^hmac-sha256:k2:[0-9a-f]{64}$/);
    expect(parseAuditRowHash(h2)).toEqual({ algorithm: "hmac-sha256", keyId: "k2", hex: h2.split(":")[2] });
    expect(verifyAuditRowHash(payload, h2, hmacKeys)).toEqual({ ok: true });
    expect(verifyAuditRowHash(payload, h2, { mode: "hmac", activeKeyId: "k1", keys: { k1: "old" } })).toEqual({
      ok: false,
      reason: "key_missing",
      keyId: "k2",
    });
    // Different secret → mismatch, never throws or leaks the secret.
    expect(verifyAuditRowHash(payload, h2, { mode: "hmac", activeKeyId: "k2", keys: { k2: "other" } })).toEqual({
      ok: false,
      reason: "mismatch",
    });
    expect(parseAuditRowHash("hmac-sha256:k2:zz")).toEqual({ algorithm: "invalid" });
  });
});

describe("appendAudit chained writes", () => {
  test("writes genesis-linked rows with deterministic hashes, sanitized origin and IP, and no legacy rewrite", () => {
    const db = freshMigratedDb("chain");
    withEnv(CLEAN_ENV, () => {
      appendRow(db, "t1");
      appendAudit(db, {
        actor: "chain-user",
        action: "chain_probe",
        target: "t2",
        now: NOW,
        ip: "not-an-ip",
        userAgent: "UA\u202E\u0085x",
        detail: "det\u2066ail",
        attemptedUserId: "att\u202Aempt",
      });
      const rows = db.query("SELECT * FROM audit_log WHERE action = 'chain_probe' ORDER BY chain_seq").all() as Array<
        Record<string, unknown>
      >;
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        target: "t1",
        chain_seq: 1,
        prev_hash: "GENESIS",
        ip: "203.0.113.5",
        user_agent: "ChainTest/1.0",
      });
      expect(String(rows[0].row_hash)).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(rows[1]).toMatchObject({
        chain_seq: 2,
        prev_hash: rows[0].row_hash,
        ip: null,
        user_agent: "UA x",
        detail: "det ail",
        attempted_user_id: "att empt",
      });
      expect(rows[1].row_hash).not.toBe(rows[0].row_hash);
      expect(head(db)).toMatchObject({ last_seq: 2, last_hash: rows[1].row_hash, legacy_prefix_rows: 0 });

      const verification = verifyAuditChain(db, {
        keys: { mode: "unkeyed", activeKeyId: null, keys: {} },
      });
      expect(verification.exitCode).toBe(0);
      expect(verification.ok).toBe(true);
      expect(verification.chain_rows).toBe(2);
      expect(verification.first_seq).toBe(1);
      expect(verification.last_seq).toBe(2);
      expect(verification.unkeyed_rows).toBe(2);
    });
  });

  test("HMAC configured writes hmac-sha256:<kid> rows; malformed env fails closed with no row/head change", () => {
    const db = freshMigratedDb("hmac");
    withEnv(
      {
        CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: JSON.stringify({ k1: "old-secret", k2: "new-secret" }),
        CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID: "k2",
        CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY: undefined,
      },
      () => {
        appendRow(db, "h1");
        const row = db.query("SELECT row_hash FROM audit_log WHERE target = 'h1'").get() as { row_hash: string };
        expect(row.row_hash).toMatch(/^hmac-sha256:k2:[0-9a-f]{64}$/);
        const ok = verifyAuditChain(db);
        expect(ok.exitCode).toBe(0);
        expect(ok.ok).toBe(true);
      },
    );
    // Rotation: new active id k1 still verifies the k2 row via the map.
    withEnv(
      {
        CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: JSON.stringify({ k1: "old-secret", k2: "new-secret" }),
        CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID: "k1",
        CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY: undefined,
      },
      () => {
        appendRow(db, "h2");
        const row = db.query("SELECT row_hash FROM audit_log WHERE target = 'h2'").get() as { row_hash: string };
        expect(row.row_hash).toMatch(/^hmac-sha256:k1:/);
        expect(verifyAuditChain(db).exitCode).toBe(0);
      },
    );
    // Dropping k2 from the map is a key configuration error (exit 2), not tamper.
    withEnv(
      {
        CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: JSON.stringify({ k1: "old-secret" }),
        CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID: "k1",
        CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY: undefined,
      },
      () => {
        const res = verifyAuditChain(db);
        expect(res.exitCode).toBe(2);
        expect(res.errorCode).toBe("hmac_key_missing:k2");
      },
    );
    // Malformed env fails closed on append: no row, head unchanged.
    const beforeCount = (db.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n;
    const beforeHead = head(db);
    withEnv({ ...CLEAN_ENV, CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS: "{broken" }, () => {
      expect(() => appendRow(db, "bad-config")).toThrow(/audit_chain_hmac_config_invalid/);
    });
    expect((db.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n).toBe(beforeCount);
    expect(head(db)).toEqual(beforeHead);
  });

  test("legacy 5-column and 10-column origin stubs keep their fallback insert (no chain columns)", () => {
    for (const kind of ["five", "ten"] as const) {
      const stub = legacyStub(kind);
      const id = appendAudit(stub, {
        actor: "u",
        action: "legacy_probe",
        target: kind,
        now: NOW,
        ip: "203.0.113.5",
        userAgent: "UA",
      });
      const row = stub.query("SELECT * FROM audit_log WHERE id = ?").get(id) as Record<string, unknown>;
      expect(row.target).toBe(kind);
      expect(row).not.toHaveProperty("chain_seq");
      expect(row).not.toHaveProperty("row_hash");
      if (kind === "ten") expect(row.user_agent).toBe("UA");
      const verification = verifyAuditChain(stub);
      expect(verification.exitCode).toBe(2);
      expect(verification.errorCode).toBe("audit_chain_schema_missing");
    }
  });

  test("partial chain schema fails closed with audit_chain_schema_mismatch", () => {
    const withOneCol = new Database(":memory:");
    withOneCol.run(
      "CREATE TABLE audit_log (id TEXT PRIMARY KEY, actor_user_id TEXT, action TEXT, target TEXT, created_at TEXT, ip TEXT, user_agent TEXT, route TEXT, detail TEXT, attempted_user_id TEXT, chain_seq INTEGER)",
    );
    expect(() => appendAudit(withOneCol, { actor: "u", action: "a", target: "t", now: NOW })).toThrow(
      /audit_chain_schema_mismatch/,
    );
    withOneCol.close();

    const headOnly = new Database(":memory:");
    headOnly.run(
      "CREATE TABLE audit_log (id TEXT PRIMARY KEY, actor_user_id TEXT, action TEXT, target TEXT, created_at TEXT, ip TEXT, user_agent TEXT, route TEXT, detail TEXT, attempted_user_id TEXT)",
    );
    headOnly.run(
      "CREATE TABLE audit_log_chain_head (id INTEGER PRIMARY KEY, last_seq INTEGER, last_hash TEXT, legacy_prefix_rows INTEGER, updated_at TEXT)",
    );
    expect(() => appendAudit(headOnly, { actor: "u", action: "a", target: "t", now: NOW })).toThrow(
      /audit_chain_schema_mismatch/,
    );
    headOnly.close();
  });

  test("missing head row fails closed with audit_chain_head_missing", () => {
    const db = freshMigratedDb("missing-head");
    db.run("DROP TRIGGER audit_log_chain_head_no_delete");
    db.run("DELETE FROM audit_log_chain_head WHERE id = 1");
    withEnv(CLEAN_ENV, () => {
      expect(() => appendRow(db, "no-head")).toThrow(/audit_chain_head_missing/);
    });
    expect((db.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n).toBe(0);
  });

  test("transaction rollback and nested savepoint keep row and head atomic", () => {
    const db = freshMigratedDb("tx");
    withEnv(CLEAN_ENV, () => {
      // Outer transaction failure rolls back both the row and head advance.
      expect(() =>
        db.transaction(() => {
          appendRow(db, "rolled-back");
          throw new Error("boom");
        })(),
      ).toThrow("boom");
      expect((db.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n).toBe(0);
      expect(head(db)).toMatchObject({ last_seq: 0, last_hash: "GENESIS" });

      // Nested savepoint failure rolls back only the inner append; the outer
      // transaction continues and commits its own rows with contiguous seq.
      db.transaction(() => {
        appendRow(db, "outer-1");
        try {
          db.transaction(() => {
            appendRow(db, "inner-rollback");
            throw new Error("inner");
          })();
        } catch {
          // swallowed inside outer transaction
        }
        appendRow(db, "outer-2");
      })();
      const rows = db.query("SELECT target, chain_seq FROM audit_log ORDER BY chain_seq").all() as Array<{
        target: string;
        chain_seq: number;
      }>;
      expect(rows).toEqual([
        { target: "outer-1", chain_seq: 1 },
        { target: "outer-2", chain_seq: 2 },
      ]);
      expect(head(db).last_seq).toBe(2);
      expect(verifyAuditChain(db, { keys: { mode: "unkeyed", activeKeyId: null, keys: {} } }).exitCode).toBe(0);
    });
  });

  test("two connections append serially without forks (contiguous chain)", () => {
    const db = freshMigratedDb("two-conn");
    const path = (db as unknown as { filename: string }).filename;
    const db2 = new Database(path);
    db2.run("PRAGMA busy_timeout = 5000;");
    openDbs.push(db2);
    withEnv(CLEAN_ENV, () => {
      for (let i = 0; i < 6; i++) {
        const target = i % 2 === 0 ? db : db2;
        appendAudit(target, { actor: "chain-user", action: "two_conn", target: `row-${i}`, now: NOW });
      }
      const rows = db
        .query("SELECT chain_seq, row_hash FROM audit_log WHERE action = 'two_conn' ORDER BY chain_seq")
        .all() as Array<{ chain_seq: number; row_hash: string }>;
      expect(rows.map((r) => r.chain_seq)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(head(db).last_seq).toBe(6);
      expect(head(db).last_hash).toBe(rows[5].row_hash);
      expect(verifyAuditChain(db, { keys: { mode: "unkeyed", activeKeyId: null, keys: {} } }).exitCode).toBe(0);
    });
  });
});

describe("verification detects tamper, gap, head and legacy-prefix mismatches", () => {
  function chainedDb(label: string): Database {
    const db = freshMigratedDb(label);
    withEnv(CLEAN_ENV, () => {
      appendRow(db, "v1");
      appendRow(db, "v2");
      appendRow(db, "v3");
    });
    return db;
  }

  test("row_hash tamper is detected with row seq/id/reason", () => {
    const db = chainedDb("tamper-row");
    db.run("DROP TRIGGER audit_log_no_update");
    db.run("UPDATE audit_log SET action = 'tampered' WHERE chain_seq = 2");
    const res = verifyAuditChain(db, { keys: { mode: "unkeyed", activeKeyId: null, keys: {} } });
    expect(res.exitCode).toBe(1);
    const mismatch = res.mismatches.find((m) => m.reason === "row_hash_mismatch");
    expect(mismatch).toBeDefined();
    expect(mismatch?.seq).toBe(2);
    expect(JSON.stringify(res)).not.toContain("ChainTest/1.0");
  });

  test("sequence gap and broken linkage are detected", () => {
    const db = chainedDb("tamper-gap");
    db.run("DROP TRIGGER audit_log_no_delete");
    db.run("DELETE FROM audit_log WHERE chain_seq = 2");
    const res = verifyAuditChain(db, { keys: { mode: "unkeyed", activeKeyId: null, keys: {} } });
    expect(res.exitCode).toBe(1);
    const reasons = res.mismatches.map((m) => m.reason);
    expect(reasons).toContain("sequence_gap");
    expect(reasons).toContain("linkage_mismatch");
  });

  test("head mismatch is detected", () => {
    const db = chainedDb("tamper-head");
    db.run("UPDATE audit_log_chain_head SET last_hash = 'sha256:bad' WHERE id = 1");
    const res = verifyAuditChain(db, { keys: { mode: "unkeyed", activeKeyId: null, keys: {} } });
    expect(res.exitCode).toBe(1);
    expect(res.mismatches.map((m) => m.reason)).toContain("head_mismatch");
  });

  test("legacy prefix is preserved NULL and its count mismatch is detected", () => {
    // Pre-0235 DB with one legacy row + triggers, then apply 0235 additively.
    const db = new Database(":memory:");
    openDbs.push(db);
    db.run(
      `CREATE TABLE audit_log (
         id TEXT PRIMARY KEY NOT NULL, actor_user_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL,
         ip TEXT, user_agent TEXT, route TEXT, detail TEXT, attempted_user_id TEXT
       )`,
    );
    db.run(
      `CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'append-only'); END`,
    );
    db.run(
      `CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'append-only'); END`,
    );
    db.run("INSERT INTO audit_log (id, actor_user_id, action, target, created_at) VALUES ('L1','u','legacy','t',?)", [
      NOW,
    ]);
    for (const stmt of splitSqlStatements(MIGRATION_0235)) db.run(stmt);

    withEnv(CLEAN_ENV, () => {
      appendRow(db, "post-1");
    });
    // Legacy row untouched NULL; first chained row is 1 with GENESIS.
    const legacy = db.query("SELECT chain_seq, prev_hash, row_hash FROM audit_log WHERE id = 'L1'").get() as Record<
      string,
      unknown
    >;
    expect(legacy).toEqual({ chain_seq: null, prev_hash: null, row_hash: null });
    expect(head(db).legacy_prefix_rows).toBe(1);
    expect(verifyAuditChain(db, { keys: { mode: "unkeyed", activeKeyId: null, keys: {} } }).exitCode).toBe(0);

    // Removing the legacy row (or adding a NULL-chain row) breaks the seed count.
    db.run("DROP TRIGGER audit_log_no_delete");
    db.run("DELETE FROM audit_log WHERE id = 'L1'");
    const res = verifyAuditChain(db, { keys: { mode: "unkeyed", activeKeyId: null, keys: {} } });
    expect(res.exitCode).toBe(1);
    expect(res.mismatches.map((m) => m.reason)).toContain("legacy_prefix_count_mismatch");
    expect(res.legacy_prefix_recorded).toBe(1);
    expect(res.legacy_prefix_actual).toBe(0);
  });

  test("fresh migrated empty chain verifies (head GENESIS/0) and --require-hmac key rules", async () => {
    const db = freshMigratedDb("empty");
    const res = verifyAuditChain(db, { keys: { mode: "unkeyed", activeKeyId: null, keys: {} } });
    expect(res.exitCode).toBe(0);
    expect(res.chain_rows).toBe(0);
    expect(res.head_seq).toBe(0);
    expect(res.head_hash).toBe("GENESIS");
    const requireHmac = verifyAuditChain(db, {
      keys: { mode: "unkeyed", activeKeyId: null, keys: {} },
      requireHmac: true,
    });
    expect(requireHmac.exitCode).toBe(2);
    expect(requireHmac.errorCode).toBe("hmac_required");

    // Unkeyed rows with a key configured still fail --require-hmac (exit 2).
    const db2 = freshMigratedDb("mixed-unkeyed");
    withEnv(CLEAN_ENV, () => appendRow(db2, "unkeyed-row"));
    await withEnvAsync({ CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY: "secret" }, async () => {
      const res2 = verifyAuditChain(db2, { requireHmac: true });
      expect(res2.exitCode).toBe(2);
      expect(res2.errorCode).toBe("hmac_required");
    });
  });
});
