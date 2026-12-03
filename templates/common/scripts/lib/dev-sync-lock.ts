// @version 1.0.0
// Cooperative, fail-closed per-repository dev-sync lock. Each linked worktree
// resolves the same git common directory. An abandoned lock is never broken
// automatically: first prove that its owner is no longer running.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { gitCleanEnvForShell } from "./git-env.ts";

export interface SyncLock {
  path: string;
  release(): void;
}

export function acquireSyncLock(worktree: string): SyncLock {
  const gitCommon = execFileSync("git", ["-C", worktree, "rev-parse", "--git-common-dir"], {
    encoding: "utf8",
    env: gitCleanEnvForShell(),
  }).trim();
  if (!gitCommon) throw new Error("git common directory could not be determined");
  const common = realpathSync(isAbsolute(gitCommon) ? gitCommon : resolve(worktree, gitCommon));
  const lockPath = join(common, "dev-sync.lock");
  const ownerPath = join(lockPath, "owner.json");
  try {
    mkdirSync(lockPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(
      `another dev-sync may be running or an abandoned lock remains at ${lockPath}; ` +
        "check its owner and remove the lock only after proving it is no longer in use",
    );
  }
  const token = randomUUID();
  try {
    writeFileSync(
      ownerPath,
      JSON.stringify({ token, pid: process.pid, host: hostname(), worktree, startedAt: new Date().toISOString() }) +
        "\n",
      { flag: "wx" },
    );
  } catch (error) {
    // Remove only our own newly-created empty directory; any residue fails closed.
    try {
      rmdirSync(lockPath);
    } catch {
      /* owner or other residue remains */
    }
    throw error;
  }
  let released = false;
  return {
    path: lockPath,
    release() {
      if (released) return;
      let owner: { token?: unknown };
      try {
        owner = JSON.parse(readFileSync(ownerPath, "utf8"));
      } catch {
        return;
      }
      if (owner?.token !== token) return;
      try {
        unlinkSync(ownerPath);
        rmdirSync(lockPath);
        released = true;
      } catch {
        /* never remove an unknown owner */
      }
    },
  };
}
