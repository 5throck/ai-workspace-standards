/**
 * @version 1.0.0
 * Preview or explicitly retract one delivery tombstone without an upgrade.
 * Usage: bun scripts/retract-delivery-tombstone.ts <project-dir> <relative-path> [--apply]
 */
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { gitCleanEnv } from "./lib/git-env.ts";
import { retractTombstoneFile } from "./helpers/clear-delivery-tombstone.ts";

const args = process.argv.slice(2);
if (args.length < 2 || args.length > 3 || (args[2] && args[2] !== "--apply")) {
  console.error("Usage: bun scripts/retract-delivery-tombstone.ts <project-dir> <relative-path> [--apply]");
  process.exit(1);
}
try {
  const project = realpathSync(resolve(args[0]));
  const workspace = realpathSync(resolve(import.meta.dir, ".."));
  if (project === workspace) throw new Error("Refusing to target the workspace root");
  const claude = join(project, ".claude");
  if (!existsSync(claude) || lstatSync(claude).isSymbolicLink() || !lstatSync(claude).isDirectory()) {
    throw new Error("Project .claude directory must exist and must not be a symlink");
  }
  const repo = spawnSync("git", ["-C", project, "rev-parse", "--show-toplevel"], {
    encoding: "utf8",
    env: gitCleanEnv(),
  });
  if (repo.status !== 0 || realpathSync(repo.stdout.trim()) !== project)
    throw new Error("Target must be a Git repository root");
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
