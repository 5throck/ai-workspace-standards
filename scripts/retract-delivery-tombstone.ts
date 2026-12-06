/**
 * @version 1.1.0
 * v1.1.0 (2026-12-06, PR #2398 Windows CI fix): canonicalPath() resolves both the
 *          project directory and `git rev-parse --show-toplevel` before the
 *          exact-root comparison, case-folding on win32 — git emits
 *          forward-slash paths and a drive-letter casing that need not match
 *          Node's realpath, which made this CLI exit 1 with "Target must be a
 *          Git repository root" on Windows only. The thrown message now carries
 *          the git status/stderr and both paths so a future mismatch is
 *          diagnosable from CI (paths only, no environment or secrets).
 * Preview or explicitly retract one delivery tombstone without an upgrade.
 * Usage: bun scripts/retract-delivery-tombstone.ts <project-dir> <relative-path> [--apply]
 */
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { gitCleanEnv } from "./lib/git-env.ts";
import { retractTombstoneFile } from "./helpers/clear-delivery-tombstone.ts";

/**
 * Canonical absolute spelling of a path, for cross-platform comparison.
 *
 * `resolve()` first makes the value absolute and separator-agnostic; the
 * `realpathSync()` step collapses symlinks, `..` segments and (on Windows) 8.3
 * short names, falling back to the resolved path when the path does not exist;
 * the final `resolve()` re-normalizes whatever realpath returned. On win32 the
 * whole string is lower-cased because the filesystem is case-insensitive and
 * `git rev-parse --show-toplevel` reports forward slashes with a drive-letter
 * casing that can differ from Node's realpath.
 */
function canonicalPath(p: string): string {
  const resolved = resolve(p);
  let real = resolved;
  try {
    real = realpathSync(resolved);
  } catch {
    // Not resolvable on disk (e.g. a symlink target mid-creation): compare the
    // lexical spelling rather than failing.
  }
  const normalized = resolve(real);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

const args = process.argv.slice(2);
if (args.length < 2 || args.length > 3 || (args[2] && args[2] !== "--apply")) {
  console.error("Usage: bun scripts/retract-delivery-tombstone.ts <project-dir> <relative-path> [--apply]");
  process.exit(1);
}
try {
  const project = canonicalPath(args[0]);
  const workspace = canonicalPath(join(import.meta.dir, ".."));
  if (project === workspace) throw new Error("Refusing to target the workspace root");
  const claude = join(project, ".claude");
  if (!existsSync(claude) || lstatSync(claude).isSymbolicLink() || !lstatSync(claude).isDirectory()) {
    throw new Error("Project .claude directory must exist and must not be a symlink");
  }
  const repo = spawnSync("git", ["-C", project, "rev-parse", "--show-toplevel"], {
    encoding: "utf8",
    env: gitCleanEnv(),
  });
  const reportedRoot = (repo.stdout ?? "").trim();
  const gitRoot = reportedRoot ? canonicalPath(reportedRoot) : "";
  // Security semantics are unchanged: the target must still be EXACTLY the Git
  // repository root — a parent or child directory is rejected.
  if (repo.status !== 0 || gitRoot !== project) {
    const details = [
      repo.error?.message ? `error=${repo.error.message}` : "",
      repo.stderr?.trim() ? `stderr=${repo.stderr.trim()}` : "",
      `git-reported=${reportedRoot || "(none)"}`,
      `expected=${project}`,
      `status=${String(repo.status)}`,
    ].filter((detail) => detail.length > 0);
    throw new Error(`Target must be a Git repository root [${details.join("; ")}]`);
  }
  const rel = ".claude/last-upgrade-delivery.json";
  const status = spawnSync("git", ["-C", project, "status", "--porcelain", "--", rel], {
    encoding: "utf8",
    env: gitCleanEnv(),
  });
  if (status.status !== 0) throw new Error("Unable to inspect delivery manifest status");
  if (args[2] === "--apply" && status.stdout.trim())
    throw new Error("Delivery manifest has uncommitted changes; review and commit them first");
  const outcome = retractTombstoneFile(join(project, rel), args[1], args[2] === "--apply");
  console.log(
    `${args[2] === "--apply" ? "Applied" : "Preview"}: ${args[1]} — ${outcome.changed ? outcome.removed.join(", ") : "no matching entries"}`,
  );
} catch (error) {
  console.error(`ERROR: ${(error as Error).message}`);
  process.exit(1);
}
