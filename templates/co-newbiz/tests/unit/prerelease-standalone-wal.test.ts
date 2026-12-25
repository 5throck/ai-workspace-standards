import { afterAll, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyStableBackup, main, snapshot } from "../../scripts/co-newbiz/prerelease-db-check.ts";

const dir = mkdtempSync(join(tmpdir(), "prerelease-wal-test-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const hash = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

test("attested standalone WAL-mode backup is read through disposable copy only", () => {
  const path = join(dir, "backup.db");
  const writerPath = join(dir, "writer.db");
  const writer = new Database(writerPath);
  writer.exec("PRAGMA journal_mode=WAL; CREATE TABLE items (n INTEGER); INSERT INTO items VALUES (42)");
  writer.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  writer.close();
  copyFileSync(writerPath, path);
  expect(existsSync(`${path}-wal`)).toBe(false);
  const before = hash(path);
  const copy = snapshot(path, true);
  const read = new Database(copy.path, { readonly: true });
  expect(read.query("SELECT n FROM items").get()).toEqual({ n: 42 });
  expect(() => read.exec("INSERT INTO items VALUES (7)")).toThrow();
  read.close();
  copy.cleanup();
  expect(existsSync(copy.path)).toBe(false);
  expect(hash(path)).toBe(before);
  expect(existsSync(`${path}-wal`)).toBe(false);
  expect(existsSync(`${path}-shm`)).toBe(false);
});

test("uncheckpointed WAL fails closed without modifying source", () => {
  const path = join(dir, "active.db");
  const writer = new Database(path);
  writer.exec("PRAGMA journal_mode=WAL; CREATE TABLE items (n INTEGER); INSERT INTO items VALUES (17)");
  const before = hash(path);
  const walBefore = hash(`${path}-wal`);
  expect(() => snapshot(path, true)).toThrow("active_wal_not_standalone");
  const originalLog = console.log;
  const output: string[] = [];
  console.log = (message) => output.push(String(message));
  try {
    expect(main(["--db", path, "--source", "backup-copy", "--verified-standalone-backup"])).toBe(2);
  } finally {
    console.log = originalLog;
  }
  expect(output).toEqual(['{"error":"active_wal_not_standalone"}']);
  expect(hash(path)).toBe(before);
  expect(hash(`${path}-wal`)).toBe(walBefore);
  writer.close();
});

test("malformed input fails and attestation is rejected for live source", () => {
  const path = join(dir, "invalid.db");
  writeFileSync(path, "not a database");
  const before = hash(path);
  expect(() => snapshot(path, true)).toThrow();
  expect(hash(path)).toBe(before);
  expect(main(["--db", path, "--source", "live", "--verified-standalone-backup"])).toBe(64);
});

test("changes to backup bytes during copying are rejected", () => {
  const source = join(dir, "changed.bin");
  const dest = join(dir, "changed-copy.bin");
  writeFileSync(source, "original");
  expect(() =>
    copyStableBackup(source, dest, (from, to) => {
      copyFileSync(from, to);
      writeFileSync(source, "modified");
    }),
  ).toThrow("backup_changed_during_copy");
});

test("replacement with identical bytes during copying is rejected", () => {
  const source = join(dir, "replaced.bin");
  const replacement = join(dir, "replacement.bin");
  const dest = join(dir, "replaced-copy.bin");
  writeFileSync(source, "original");
  writeFileSync(replacement, "original");
  expect(() =>
    copyStableBackup(source, dest, (from, to) => {
      copyFileSync(from, to);
      renameSync(replacement, source);
    }),
  ).toThrow("backup_changed_during_copy");
});
