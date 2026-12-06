/**
 * @version 1.2.0
 * v1.2.0 (2026-12-06, PR #2398 Windows CI fix, round 2 — evidence-driven):
 *          v1.1.0's realpath canonicalization still rejected a valid root on
 *          Windows CI because the fixture directory is spelled with an 8.3
 *          short name (`C:\Users\RUNNER~1\...`) while `git rev-parse
 *          --show-toplevel` reports the long form (`C:/Users/runneradmin/...`);
 *          the portable `realpathSync` does not expand 8.3 aliases. canonicalPath()
 *          now tries `realpathSync.native` (OS resolver: GetFinalPathNameByHandle
 *          on Windows) before the portable resolver, and the exact-root test also
 *          accepts git's own `rev-parse --show-prefix` being empty — that value is
 *          the cwd→root relative path, so empty is EXACTLY "project is the repo
 *          root" with no path-string comparison at all. A parent/child target still
 *          fails (non-empty prefix). Diagnostics keep both raw paths + stderr.
 * v1.1.0 (2026-12-06, PR #2398): canonicalPath() resolves both the project
 *          directory and `git rev-parse --show-toplevel` before the exact-root
 *          comparison, case-folding on win32 — git emits forward-slash paths and
 *          a drive-letter casing that need not match Node's realpath, which made
 *          this CLI exit 1 with "Target must be a Git repository root" on Windows
 *          only. The thrown message carries the git status/stderr and both paths
 *          so a mismatch is diagnosable from CI (paths only, no secrets).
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
 * `resolve()` first makes the value absolute and separator-agnostic. The
 * `realpathSync.native()` step delegates to the OS resolver (on Windows,
 * GetFinalPathNameByHandle), which collapses symlinks, `..` segments AND 8.3
 * short names (`RUNNER~1` → `runneradmin`) — the portable `realpathSync()`
 * resolves component-by-component and leaves short names untouched. Both fall
 * back to the plain resolved path when the path does not exist; the final
 * `resolve()` re-normalizes whatever realpath returned. On win32 the whole
 * string is lower-cased because the filesystem is case-insensitive and
 * `git rev-parse --show-toplevel` may report a different drive-letter casing.
 */
function canonicalPath(p: string): string {
  const resolved = resolve(p);
  let real = resolved;
  try {
    real = realpathSync.native(resolved);
  } catch {
    try {
      real = realpathSync(resolved);
    } catch {
      // Not resolvable on disk: compare the lexical spelling rather than failing.
    }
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
  // Independent exact-root proof: `--show-prefix` is the cwd→root relative path,
  // so an EMPTY value means `project` IS the repository root (a child directory
  // yields e.g. "sub/"). This arm is spelling-independent, which covers Windows
  // 8.3 short-name (RUNNER~1) and drive-letter divergences that survive realpath.
  const prefix = spawnSync("git", ["-C", project, "rev-parse", "--show-prefix"], {
    encoding: "utf8",
    env: gitCleanEnv(),
  });
  const prefixValue = (prefix.stdout ?? "").trim();
  const atGitRoot = prefix.status === 0 && prefixValue === "";
  // Security semantics are unchanged: the target must still be EXACTLY the Git
  // repository root — a parent or child directory is rejected (non-empty prefix,
  // and a parent outside the repository fails `--show-toplevel` outright).
  if (repo.status !== 0 || !(gitRoot === project || atGitRoot)) {
    const details = [
      repo.error?.message ? `error=${repo.error.message}` : "",
      repo.stderr?.trim() ? `stderr=${repo.stderr.trim()}` : "",
      `git-reported=${reportedRoot || "(none)"}`,
      `expected=${project}`,
      `show-prefix=${atGitRoot ? "(empty)" : prefixValue || "(none)"}`,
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
