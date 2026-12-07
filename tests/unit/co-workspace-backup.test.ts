/**
 * Online backup + retention pruning (T-20261208-003).
 *
 * Fixtures are mkdtempSync roots only (T-20261104-003 discipline): the live
 * services/co-workspace/data directory is never opened. A store fixture is a real
 * SQLite database with a row the backup must preserve; a "corrupt" store is bytes
 * that are not a database, so both the snapshot and the verification paths are
 * exercised.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  formatTimestamp,
  listBackups,
  parseBackupTimestamp,
  runBackup,
  selectBackupsToPrune,
  verifyBackupDir,
  verifyDatabaseFile,
  type BackupEntry,
} from "../../services/co-workspace/scripts/backup";

const roots: string[] = [];

function tempRoot(label: string): string {
  const root = mkdtempSync(join(tmpdir(), `gw-backup-${label}-`));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function seedStore(path: string, value: string): void {
  const db = new Database(path);
  try {
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("CREATE TABLE t (v TEXT NOT NULL)");
    db.query("INSERT INTO t (v) VALUES (?)").run(value);
  } finally {
    db.close();
  }
}

function makeDataDir(root: string): string {
  const dataDir = join(root, "data");
  mkdirSync(join(dataDir, "tenants"), { recursive: true });
  seedStore(join(dataDir, "tenants", "users.db"), "users-row");
  seedStore(join(dataDir, "tenants", "registry.db"), "registry-row");
  return dataDir;
}

/** An old backup fixture: a dir with a valid (or deliberately corrupt) store pair. */
function makeBackupFixture(root: string, timestamp: string, opts?: { corrupt?: boolean }): string {
  const dir = join(root, `data.bak-${timestamp}`);
  mkdirSync(join(dir, "tenants"), { recursive: true });
  if (opts?.corrupt) {
    writeFileSync(join(dir, "tenants", "users.db"), "this is not a sqlite database");
    writeFileSync(join(dir, "tenants", "registry.db"), "neither is this");
    return dir;
  }
  seedStore(join(dir, "tenants", "users.db"), "old-users");
  seedStore(join(dir, "tenants", "registry.db"), "old-registry");
  return dir;
}

function entry(name: string): BackupEntry {
  const suffix = name;
  return { name, path: `/backups/${name}`, at: parseBackupTimestamp(suffix) };
}

describe("runBackup — verified online snapshot", () => {
  test("two stores produce a verified backup pair with the data preserved", () => {
    const root = tempRoot("create");
    const dataDir = makeDataDir(root);
    const now = new Date(2026, 11, 8, 12, 0, 0);

    const result = runBackup({ dataDir, now, keepDaily: 7, keepWeekly: 4, dbOnly: true });

    expect(result.ok).toBe(true);
    expect(result.created).toBe(true);
    expect(result.backupDir).toBe(join(root, `data.bak-${formatTimestamp(now)}`));
    expect(result.stores.map((s) => s.name)).toEqual(["registry.db", "users.db"]);
    expect(result.stores.every((s) => s.ok)).toBe(true);

    const copied = verifyBackupDir(result.backupDir);
    expect(copied.ok).toBe(true);
    expect(copied.stores).toHaveLength(2);

    const copy = new Database(join(result.backupDir, "tenants", "users.db"), { readonly: true });
    try {
      expect((copy.query("SELECT v FROM t").get() as { v: string }).v).toBe("users-row");
    } finally {
      copy.close();
    }
    const manifest = JSON.parse(readFileSync(join(result.backupDir, "manifest.json"), "utf8")) as {
      mode: string;
      stores: { name: string }[];
    };
    expect(manifest.mode).toBe("db-only");
    expect(manifest.stores.map((s) => s.name).sort()).toEqual(["registry.db", "users.db"]);
  });

  test("a corrupt source fails closed and leaves no partial backup", () => {
    const root = tempRoot("corrupt");
    const dataDir = join(root, "data");
    mkdirSync(join(dataDir, "tenants"), { recursive: true });
    seedStore(join(dataDir, "tenants", "users.db"), "ok");
    writeFileSync(join(dataDir, "tenants", "registry.db"), "not a database");

    const now = new Date(2026, 11, 8, 12, 0, 0);
    expect(() => runBackup({ dataDir, now, dbOnly: true })).toThrow();
    expect(existsSync(join(root, `data.bak-${formatTimestamp(now)}`))).toBe(false);
    expect(listBackups(dataDir)).toHaveLength(0);
  });

  test("dry-run writes and deletes nothing", () => {
    const root = tempRoot("dry");
    const dataDir = makeDataDir(root);
    makeBackupFixture(root, "20260101-120000");
    const before = readdirSync(root).sort();

    const result = runBackup({ dataDir, now: new Date(2026, 11, 8, 12, 0, 0), dryRun: true, dbOnly: true });

    expect(result.dryRun).toBe(true);
    expect(result.created).toBe(false);
    expect(existsSync(result.backupDir)).toBe(false);
    expect(readdirSync(root).sort()).toEqual(before);
  });

  test("multi-store verification flags one bad copy", () => {
    const root = tempRoot("verify");
    const dir = makeBackupFixture(root, "20260101-120000", { corrupt: true });
    const verdict = verifyBackupDir(dir);
    expect(verdict.ok).toBe(false);
    expect(verdict.error).toContain("failed stores");
    expect(verifyDatabaseFile(join(dir, "tenants", "users.db")).ok).toBe(false);
  });
});

describe("retention policy — daily + weekly", () => {
  test("keeps the newest of the N most recent days and M older weeks", () => {
    const entries = [
      entry("20261209-130000"),
      entry("20261209-120000"),
      entry("20261209-110000"),
      entry("20261208-120000"),
      entry("20261201-120000"),
      entry("20261120-120000"),
    ];
    const pruned = selectBackupsToPrune(entries, { keepDaily: 1, keepWeekly: 1 }).map((e) => e.name);

    expect(pruned).not.toContain("20261209-130000"); // newest day, newest copy
    expect(pruned).not.toContain("20261209-120000"); // two-newest floor
    expect(pruned).not.toContain("20261208-120000"); // weekly anchor
    expect(pruned).toContain("20261209-110000"); // same day, superseded
    expect(pruned).toContain("20261201-120000");
    expect(pruned).toContain("20261120-120000");
  });

  test("always keeps the two newest backups (floor)", () => {
    const entries = [entry("20261208-120000"), entry("20261207-120000"), entry("20261206-120000")];
    const pruned = selectBackupsToPrune(entries, { keepDaily: 0, keepWeekly: 0 }).map((e) => e.name);
    expect(pruned).toEqual(["20261206-120000"]);
  });

  test("unrecognised names and the new backup are never candidates", () => {
    const entries = [
      entry("20261208-120000"),
      entry("20261208-110000"),
      entry("20260101-120000"),
      { name: "data.bak-legacy", path: "/backups/data.bak-legacy", at: null },
    ];
    const pruned = selectBackupsToPrune(entries, {
      keepDaily: 0,
      keepWeekly: 0,
      protectedPaths: ["/backups/data.bak-20261208-120000"],
    }).map((e) => e.name);
    expect(pruned).toEqual(["20260101-120000"]);
  });

  test("integration: valid old backups are pruned, a corrupt one is kept and reported", () => {
    const root = tempRoot("prune");
    const dataDir = makeDataDir(root);
    const corrupt = makeBackupFixture(root, "20260101-120000", { corrupt: true });
    const oldValid = makeBackupFixture(root, "20261101-120000");
    const floorKept = makeBackupFixture(root, "20261120-120000");

    const result = runBackup({
      dataDir,
      now: new Date(2026, 11, 8, 12, 0, 0),
      keepDaily: 1,
      keepWeekly: 0,
      dbOnly: true,
    });

    // The corrupt backup was a prune candidate; verification failed, so it stays.
    expect(result.keptInvalid).toContain(corrupt);
    expect(existsSync(corrupt)).toBe(true);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes("verification failed"))).toBe(true);

    expect(result.pruned).toContain(oldValid);
    expect(existsSync(oldValid)).toBe(false);
    // The two-newest floor protects 20261120 even with keepDaily/keepWeekly at the edge.
    expect(existsSync(floorKept)).toBe(true);

    // The new backup and the corrupt survivor are the complete set on disk.
    const remaining = listBackups(dataDir).map((b) => b.name);
    expect(remaining).toContain(`data.bak-${formatTimestamp(new Date(2026, 11, 8, 12, 0, 0))}`);
    expect(remaining).toContain("data.bak-20260101-120000");
  });
});

describe("timestamp parsing", () => {
  test("accepts the dated form with and without a reason suffix", () => {
    expect(parseBackupTimestamp("20261208-120000")?.getFullYear()).toBe(2026);
    expect(parseBackupTimestamp("20261208-120000-pre-v5")?.getDate()).toBe(8);
  });

  test("rejects legacy or impossible timestamps", () => {
    expect(parseBackupTimestamp("133734-postmigrate")).toBeNull();
    expect(parseBackupTimestamp("20260230-120000")).toBeNull();
    expect(parseBackupTimestamp("20261208")).toBeNull();
  });

  test("listBackups ignores non-backup siblings", () => {
    const root = tempRoot("list");
    const dataDir = makeDataDir(root);
    mkdirSync(join(root, "unrelated"));
    const list = listBackups(dataDir);
    expect(list).toHaveLength(0);
    cpSync(join(root, "unrelated"), join(root, "data.bak-20261208-120000"), { recursive: true });
    const after = listBackups(dataDir);
    expect(after).toHaveLength(1);
    expect(after[0].at).not.toBeNull();
  });
});
