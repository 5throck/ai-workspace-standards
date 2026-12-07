/**
 * Abandoned pending-verification sweep (T-20261208-004).
 *
 * `expires_at` is the row's own TTL. Past it the token is already rejected, so the
 * row only retains a raw email address. Fixtures are mkdtempSync roots; the live
 * services/co-workspace/data directory is never opened.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pruneVerifications } from "../../services/co-workspace/scripts/prune-verifications";

const roots: string[] = [];
const NOW = new Date("2026-12-08T12:00:00.000Z");

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

interface Fixture {
  dataDir: string;
  dbPath: string;
}

function makeFixture(label: string): Fixture {
  const root = mkdtempSync(join(tmpdir(), `gw-prune-${label}-`));
  roots.push(root);
  const dataDir = join(root, "data");
  mkdirSync(join(dataDir, "tenants"), { recursive: true });
  const dbPath = join(dataDir, "tenants", "users.db");
  const db = new Database(dbPath);
  try {
    db.exec(
      "CREATE TABLE pending_verifications (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, email TEXT NOT NULL, expires_at TEXT NOT NULL);",
    );
    db.exec("CREATE TABLE reset_tokens (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL);");
    const insertPending = db.query(
      "INSERT INTO pending_verifications (token_hash, user_id, email, expires_at) VALUES (?, ?, ?, ?)",
    );
    // Exactly on the cutoff (now, grace 0) — must survive (`<`, not `<=`).
    insertPending.run("t-boundary", "u-1", "boundary@example.test", "2026-12-08T12:00:00.000Z");
    // Expired two hours ago.
    insertPending.run("t-expired", "u-2", "expired@example.test", "2026-12-08T10:00:00.000Z");
    // In flight.
    insertPending.run("t-inflight", "u-3", "inflight@example.test", "2026-12-09T10:00:00.000Z");
    const insertReset = db.query("INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)");
    insertReset.run("r-expired", "u-2", "2026-12-01T00:00:00.000Z");
    insertReset.run("r-inflight", "u-3", "2026-12-09T00:00:00.000Z");
  } finally {
    db.close();
  }
  return { dataDir, dbPath };
}

function pendingRows(dbPath: string): { token_hash: string; email: string }[] {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db.query("SELECT token_hash, email FROM pending_verifications ORDER BY token_hash").all() as {
      token_hash: string;
      email: string;
    }[];
  } finally {
    db.close();
  }
}

function resetCount(dbPath: string): number {
  const db = new Database(dbPath, { readonly: true });
  try {
    return (db.query("SELECT COUNT(*) AS n FROM reset_tokens").get() as { n: number }).n;
  } finally {
    db.close();
  }
}

describe("pruneVerifications — abandoned rows", () => {
  test("dry-run reports the expired set and deletes nothing", () => {
    const { dataDir, dbPath } = makeFixture("dry");
    const result = pruneVerifications({ dataDir, now: NOW });

    expect(result.ok).toBe(true);
    expect(result.applied).toBe(false);
    expect(result.cutoff).toBe("2026-12-08T12:00:00.000Z");
    expect(result.pending.expired).toBe(1);
    expect(result.pending.deleted).toBe(0);
    expect(result.resetTokens?.expired).toBe(1);
    expect(result.resetTokens?.deleted).toBe(0);
    expect(pendingRows(dbPath)).toHaveLength(3);
    expect(resetCount(dbPath)).toBe(2);
  });

  test("apply deletes exactly the expired rows and leaves the boundary and in-flight rows", () => {
    const { dataDir, dbPath } = makeFixture("apply");
    const result = pruneVerifications({ dataDir, now: NOW, apply: true });

    expect(result.pending.expired).toBe(1);
    expect(result.pending.deleted).toBe(1);
    expect(result.resetTokens?.deleted).toBe(1);

    const remaining = pendingRows(dbPath).map((r) => r.token_hash);
    expect(remaining).toEqual(["t-boundary", "t-inflight"]);
    // The raw email went with the expired row.
    expect(remaining).not.toContain("t-expired");
    expect(resetCount(dbPath)).toBe(1);
  });

  test("grace window postpones deletion of recently expired rows", () => {
    const { dataDir, dbPath } = makeFixture("grace");
    const postponed = pruneVerifications({ dataDir, now: NOW, graceHours: 3, apply: true });
    expect(postponed.pending.expired).toBe(0);
    expect(pendingRows(dbPath)).toHaveLength(3);

    const swept = pruneVerifications({ dataDir, now: NOW, graceHours: 1, apply: true });
    expect(swept.pending.expired).toBe(1);
    expect(swept.pending.deleted).toBe(1);
    expect(pendingRows(dbPath).map((r) => r.token_hash)).toEqual(["t-boundary", "t-inflight"]);
  });

  test("a missing users store fails loudly", () => {
    const root = mkdtempSync(join(tmpdir(), "gw-prune-missing-"));
    roots.push(root);
    expect(() => pruneVerifications({ dataDir: join(root, "data"), now: NOW })).toThrow(/users store not found/);
  });

  test("the db-only fixture with no reset_tokens table reports a null arm", () => {
    const root = mkdtempSync(join(tmpdir(), "gw-prune-noreset-"));
    roots.push(root);
    const dataDir = join(root, "data");
    mkdirSync(join(dataDir, "tenants"), { recursive: true });
    const db = new Database(join(dataDir, "tenants", "users.db"));
    try {
      db.exec(
        "CREATE TABLE pending_verifications (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, email TEXT NOT NULL, expires_at TEXT NOT NULL);",
      );
    } finally {
      db.close();
    }
    const result = pruneVerifications({ dataDir, now: NOW, apply: true });
    expect(result.resetTokens).toBeNull();
    expect(result.pending.expired).toBe(0);
  });
});
