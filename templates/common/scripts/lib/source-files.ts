// @version 1.3.0
// v1.3.0 (2026-12-24): also denies *.jks, *.keystore, *.p8, id_rsa and .npmrc.
// v1.2.0 (2026-12-24): also denies .gemini/settings.local.json, .mcp.local.json, *.p12, *.pfx.
// v1.1.0 (2026-12-23): the deny list ignores case and covers .envrc, .netrc and *.env.
// v1.0.0 (2026-12-23, design docs/designs/2026-12-23-variant-upgrade-tool-defects-design.md §3/§5/§6):
//          what may leave a source project (conversion, scaffold) and what must not.

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { gitCleanEnv } from "./git-env.ts";

const DENIED_NAMES = [
  /^\.env(\..*)?$/i,
  /\.env$/i,
  /^\.envrc$/i,
  /^[._]netrc$/i,
  /\.(db|sqlite|sqlite3)(-journal|-wal|-shm)?$/i,
  /\.log$/i,
  /\.(pem|key|p12|pfx|p8|jks|keystore)$/i,
  /^id_rsa$/i,
  /^\.npmrc$/i,
  /^\.mcp\.local\.json$/i,
];
const DENIED_SEGMENTS = new Set([".git", "node_modules", "logs", ".ds_store"]);

/** True for secrets, database files, logs, local settings and git internals (`.env.sample` is allowed). */
export function isDeniedSourcePath(relPath: string): boolean {
  const rel = relPath.replace(/\\/g, "/");
  const lower = rel.toLowerCase();
  const name = rel.slice(rel.lastIndexOf("/") + 1);
  if (name === ".env.sample") return false;
  if (lower.split("/").some((segment) => DENIED_SEGMENTS.has(segment))) return true;
  if (/(^|\/)\.(claude|gemini)\/settings\.local\.json$/.test(lower)) return true;
  return DENIED_NAMES.some((pattern) => pattern.test(name));
}

function walk(root: string, rel = "", seen = new Set<string>()): string[] {
  const dir = join(root, rel);
  const real = realpathSync(dir);
  if (seen.has(real)) return [];
  seen.add(real);
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const childRel = rel ? `${rel}/${name}` : name;
    if (isDeniedSourcePath(childRel)) continue;
    let st: ReturnType<typeof statSync>;
    try {
      st = statSync(join(root, childRel));
    } catch {
      continue; // broken symlink
    }
    if (st.isDirectory()) out.push(...walk(root, childRel, seen));
    else if (st.isFile()) out.push(childRel);
  }
  return out;
}

/**
 * Files a conversion may copy: git-tracked minus the deny list. A source that is
 * not a git checkout (or is ignored by the enclosing one) has no tracked set, so
 * every non-denied file is returned with `tracked: false` for the caller to report.
 */
export function listSourceFiles(dir: string): { files: string[]; tracked: boolean } {
  const res = spawnSync("git", ["-C", dir, "ls-files", "-z", "--cached", "--", "."], {
    encoding: "utf8",
    env: gitCleanEnv(),
    maxBuffer: 256 * 1024 * 1024,
  });
  const tracked = res.status === 0 ? res.stdout.split("\0").filter(Boolean) : [];
  if (tracked.length === 0) return { files: walk(dir), tracked: false };
  return { files: tracked.filter((rel) => !isDeniedSourcePath(rel) && existsSync(join(dir, rel))), tracked: true };
}

/** Disposable working copy of a source project (same basename), so nothing writes to the source. */
export function copySourceTree(source: string, destParent: string): string {
  const dest = join(destParent, basename(source));
  mkdirSync(dest, { recursive: true });
  for (const rel of walk(source)) {
    mkdirSync(dirname(join(dest, rel)), { recursive: true });
    copyFileSync(join(source, rel), join(dest, rel));
  }
  return dest;
}

/** Project state, tool output and files the generator rebuilds: never variant content. */
const PROJECT_STATE =
  /^(memory|tickets|\.pipeline-state|\.trail)\/|^(variant\.json|_ORIGIN\.md|_COMMON_VERSION\.md|scripts\/SCRIPTS\.md)$|(^|\/)(bun\.lockb?|package-lock\.json|template-version\.txt|\.gitkeep|\.gitignore|\.gitattributes)$/;

function sameFile(a: string, b: string): boolean {
  return existsSync(b) && readFileSync(a).equals(readFileSync(b));
}

/** A scaffold's .env.sample is common's with country blocks pruned: no line of its own. */
function isPrunedCopy(a: string, b: string): boolean {
  if (!existsSync(b)) return false;
  const lines = new Set(readFileSync(b, "utf8").split(/\r?\n/));
  return readFileSync(a, "utf8")
    .split(/\r?\n/)
    .every((line) => lines.has(line));
}

/**
 * Source paths the pipeline will neither scan nor get from L0/L1: these would be
 * lost silently. Identical copies of workspace or common files are delivered anyway.
 */
export function findUncoveredPaths(source: string, scanned: Iterable<string>, workspaceRoot: string): string[] {
  const seen = new Set([...scanned].map((p) => p.replace(/\\/g, "/")));
  return listSourceFiles(source)
    .files.filter((rel) => !seen.has(rel) && !PROJECT_STATE.test(rel))
    .filter((rel) => {
      const abs = join(source, rel);
      if (rel === ".env.sample" && isPrunedCopy(abs, join(workspaceRoot, "templates", "common", rel))) return false;
      return (
        !sameFile(abs, join(workspaceRoot, "templates", "common", rel)) && !sameFile(abs, join(workspaceRoot, rel))
      );
    })
    .sort();
}
