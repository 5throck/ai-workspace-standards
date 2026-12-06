/**
 * @version 1.0.0
 * Prepare an exact-path tombstone retraction without mutating its input.
 * The caller is responsible for guarding concurrent edits, writing atomically,
 * and enforcing an explicit apply/dry-run mode.
 */

import {
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

type RecordValue = Record<string, unknown>;

function isRecord(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface TombstoneRetraction {
  readonly manifest: RecordValue;
  readonly changed: boolean;
  readonly removed: readonly ("tombstone" | "baseline")[];
}
export class DeliveryManifestConflictError extends Error {}

/** Cooperating delivery writers serialize and reject stale manifest snapshots. */
export function writeDeliveryManifestIfUnchanged(manifestPath: string, expected: string | null, next: string): void {
  const lock = join(dirname(manifestPath), ".tombstone-retraction.lock");
  let lockFd: number;
  try {
    lockFd = openSync(lock, "wx", 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new DeliveryManifestConflictError("Delivery manifest is locked by another writer");
    throw error;
  }
  const temporary = `${lock}.${process.pid}.tmp`;
  try {
    const current = existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : null;
    if (current !== expected)
      throw new DeliveryManifestConflictError("Delivery manifest changed during operation; refusing stale write");
    const stat = existsSync(manifestPath) ? lstatSync(manifestPath) : null;
    if (stat && (!stat.isFile() || stat.isSymbolicLink()))
      throw new Error("Manifest must be a regular file, not a symlink");
    writeFileSync(temporary, next, { flag: "wx", mode: stat ? stat.mode & 0o777 : 0o600 });
    renameSync(temporary, manifestPath);
  } finally {
    try {
      unlinkSync(temporary);
    } catch {
      /* absent after rename */
    }
    closeSync(lockFd);
    unlinkSync(lock);
  }
}

/** Mirror --clear-tombstone's exact-path behavior and audit row without IO. */
export function prepareTombstoneRetraction(input: unknown, path: string): TombstoneRetraction {
  if (!isRecord(input) || input.schemaVersion !== 2) throw new Error("Expected a schemaVersion 2 delivery manifest");
  if (
    !path ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.split("/").some((part) => !part || part === "." || part === "..") ||
    /[*?\[\]{}]/.test(path)
  ) {
    throw new Error("Expected an exact project-relative path without globs or traversal");
  }
  if (
    (input.tombstones !== undefined && !isRecord(input.tombstones)) ||
    (input.baselines !== undefined && !isRecord(input.baselines)) ||
    (input.decisions !== undefined && !Array.isArray(input.decisions))
  ) {
    throw new Error("Invalid delivery manifest tombstones, baselines, or decisions");
  }
  const tombstones = { ...(input.tombstones as RecordValue | undefined) };
  const baselines = { ...(input.baselines as RecordValue | undefined) };
  // A baseline alone records delivery provenance, not a deletion decision.
  // The narrow command may reset that provenance only when it also retracts
  // an actual tombstone for exactly this path.
  if (!Object.hasOwn(tombstones, path)) return { manifest: input, changed: false, removed: [] };
  const removed: ("tombstone" | "baseline")[] = [];
  if (Object.hasOwn(tombstones, path)) {
    delete tombstones[path];
    removed.push("tombstone");
  }
  if (Object.hasOwn(baselines, path)) {
    delete baselines[path];
    removed.push("baseline");
  }
  if (removed.length === 0) return { manifest: input, changed: false, removed };
  const decision = {
    path,
    policy: "TOMBSTONE",
    pass: `--clear-tombstone ${path}`,
    verdict: "TOMBSTONE_CLEARED",
    severity: "INFO",
    detail: `--clear-tombstone ${path} retracted ${removed.length} manifest entries (${removed.join(", ")}) — deletion intent withdrawn; the next delivery is a clean NEW (NO_BASELINE migration window)`,
  };
  return {
    manifest: {
      ...input,
      tombstones,
      baselines,
      decisions: [...((input.decisions as unknown[] | undefined) ?? []), decision],
    },
    changed: true,
    removed,
  };
}

/** Explicitly persist a reviewed retraction, or preview it without any writes. */
export function retractTombstoneFile(manifestPath: string, path: string, apply: boolean): TombstoneRetraction {
  const initialStat = lstatSync(manifestPath);
  if (!initialStat.isFile() || initialStat.isSymbolicLink())
    throw new Error("Manifest must be a regular file, not a symlink");
  const original = readFileSync(manifestPath, "utf8");
  const result = prepareTombstoneRetraction(JSON.parse(original), path);
  if (!apply || !result.changed) return result;
  writeDeliveryManifestIfUnchanged(manifestPath, original, JSON.stringify(result.manifest, null, 2) + "\n");
  return result;
}
