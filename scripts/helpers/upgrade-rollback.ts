// @version 1.0.0
// v1.0.0 (2026-12-23, design docs/designs/2026-12-23-variant-upgrade-tool-defects-design.md §1):
//          run record for upgrade-project --rollback. Apply mode requires a
//          clean tree, so "what this run delivered" is exactly what differs from
//          the pre-upgrade HEAD when the run ends. The record lives in the git
//          dir (never part of the work tree). Gitignored files are not covered.
//          Restore is byte-exact across line-ending conversion: the record keeps
//          the pre-upgrade hash of every tracked file, because a checkout under
//          core.autocrlf=true would rewrite an LF file as CRLF.

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gitCleanEnv } from "../lib/git-env.ts";

export interface RollbackRecord {
  head: string;
  /** false while the run is in flight (or was killed before it could finish the record). */
  finalized: boolean;
  /** On-disk hash of every tracked file before delivery. */
  before: Record<string, string | null>;
  delivered: { path: string; hash: string | null }[];
}

export interface RollbackResult {
  ok: boolean;
  restored: string[];
  message: string;
}

function git(projectDir: string, args: string[]) {
  return spawnSync("git", ["--literal-pathspecs", "-C", projectDir, ...args], {
    encoding: "utf8",
    env: gitCleanEnv(),
    maxBuffer: 256 * 1024 * 1024,
  });
}

export function rollbackRecordPath(projectDir: string): string {
  const out = git(projectDir, ["rev-parse", "--git-path", "upgrade-rollback.json"]);
  return resolve(projectDir, out.stdout.trim());
}

function headOf(projectDir: string): string {
  return git(projectDir, ["rev-parse", "--verify", "-q", "HEAD"]).stdout.trim();
}

function changedPaths(projectDir: string): string[] {
  const st = git(projectDir, ["status", "--porcelain=v1", "-z", "-uall", "--no-renames"]);
  return st.stdout
    .split("\0")
    .filter(Boolean)
    .map((entry) => entry.slice(3));
}

function fingerprint(path: string): string | null {
  try {
    const st = lstatSync(path);
    if (st.isSymbolicLink()) return `link:${readlinkSync(path)}`;
    if (st.isDirectory()) return "dir";
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  } catch {
    return null;
  }
}

function write(projectDir: string, record: RollbackRecord): void {
  writeFileSync(rollbackRecordPath(projectDir), `${JSON.stringify(record, null, 2)}\n`);
}

/** Called right before delivery, on a clean tree. */
export function beginRollbackRecord(projectDir: string): void {
  const tracked = git(projectDir, ["ls-files", "-z"]).stdout.split("\0").filter(Boolean);
  const before = Object.fromEntries(tracked.map((path) => [path, fingerprint(join(projectDir, path))]));
  write(projectDir, { head: headOf(projectDir), finalized: false, before, delivered: [] });
}

/** Called when the run ends (any exit code): records what the run changed. */
export function finalizeRollbackRecord(projectDir: string): void {
  const record = JSON.parse(readFileSync(rollbackRecordPath(projectDir), "utf8")) as RollbackRecord;
  const head = headOf(projectDir);
  const delivered = changedPaths(projectDir).map((path) => ({ path, hash: fingerprint(join(projectDir, path)) }));
  write(projectDir, { ...record, head, finalized: true, delivered });
}

/**
 * git restore applies checkout conversion, which need not reproduce the bytes
 * that were on disk. Rewrite from the blob, as stored or with CRLF, whichever
 * matches the pre-upgrade hash; then re-stat the index entry so status is clean.
 */
function restoreBytes(projectDir: string, head: string, path: string, hash: string | null | undefined): void {
  const target = join(projectDir, path);
  if (!hash || fingerprint(target) === hash || lstatSync(target).isSymbolicLink()) return;
  const blob = spawnSync("git", ["-C", projectDir, "cat-file", "blob", `${head}:${path}`], {
    env: gitCleanEnv(),
    maxBuffer: 256 * 1024 * 1024,
  }).stdout;
  const crlf = Buffer.from(blob.toString("latin1").replace(/\r?\n/g, "\r\n"), "latin1");
  const exact = [blob, crlf].find((bytes) => createHash("sha256").update(bytes).digest("hex") === hash);
  if (!exact) return;
  writeFileSync(target, exact);
  git(projectDir, ["update-index", "--add", "--", path]);
}

function refuse(message: string): RollbackResult {
  return { ok: false, restored: [], message };
}

/** Restore exactly the recorded paths to the recorded HEAD. All-or-nothing on the checks. */
export function rollbackLastUpgrade(projectDir: string): RollbackResult {
  const recordPath = rollbackRecordPath(projectDir);
  if (!existsSync(recordPath)) return refuse("No upgrade record found — nothing was rolled back.");
  const record = JSON.parse(readFileSync(recordPath, "utf8")) as RollbackRecord;
  if (headOf(projectDir) !== record.head) {
    return refuse(
      `HEAD moved since the upgrade (recorded ${record.head.slice(0, 12)}) — the delivery was committed or the branch changed. Use git revert instead; nothing was rolled back.`,
    );
  }
  if (!record.finalized) {
    return refuse(
      `The upgrade run did not finish its record. Review 'git status' and restore by hand from ${record.head.slice(0, 12)}; nothing was rolled back.`,
    );
  }
  const edited = record.delivered.filter((d) => fingerprint(join(projectDir, d.path)) !== d.hash);
  if (edited.length > 0) {
    return refuse(
      `Delivered file(s) changed after the upgrade: ${edited.map((d) => d.path).join(", ")}. Nothing was rolled back.`,
    );
  }

  const restored: string[] = [];
  for (const { path, hash } of record.delivered) {
    if (hash === "dir") continue;
    if (git(projectDir, ["cat-file", "-e", `${record.head}:${path}`]).status === 0) {
      const res = git(projectDir, ["restore", `--source=${record.head}`, "--staged", "--worktree", "--", path]);
      if (res.status !== 0) return { ok: false, restored, message: `Failed to restore ${path}: ${res.stderr}` };
      restoreBytes(projectDir, record.head, path, record.before[path]);
    } else {
      git(projectDir, ["rm", "--cached", "--quiet", "--ignore-unmatch", "--", path]);
      if (hash !== null) unlinkSync(join(projectDir, path));
      let dir = dirname(path);
      while (dir !== "." && existsSync(join(projectDir, dir)) && readdirSync(join(projectDir, dir)).length === 0) {
        rmdirSync(join(projectDir, dir));
        dir = dirname(dir);
      }
    }
    restored.push(path);
  }
  unlinkSync(recordPath);
  return { ok: true, restored, message: `Restored ${restored.length} path(s) to ${record.head.slice(0, 12)}.` };
}
