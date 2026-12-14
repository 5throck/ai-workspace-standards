#!/usr/bin/env bun
// @version 1.0.0
/**
 * check-protected-paths.ts — protected-path predicate for CI consumers.
 *
 * v1.0.0 (2026-12-14, T-20261214-003 — defect evidence: PR #2578): the
 * auto-merge workflow carried a HAND-COPIED, PARTIAL protected list (8 inline
 * patterns) while the SSOT (docs/protected-paths.json, ADR-0105 Decision 2)
 * names 25. PR #2578 touched docs/governance/** and prompts.manifest.json —
 * both in the SSOT, neither in the inline copy — and was auto-merged by
 * app/github-actions at 2026-12-14T00:33:10Z, bypassing the human-merge floor
 * for governance paths. This script is the single evaluation point both
 * consumers share: it imports merge-gate.ts's matcher (globToRegExp /
 * protectedGlobFor) so CI and the batch runner can never disagree about what a
 * protected path is, and reads the SSOT rather than restating it.
 *
 * Contract (fail closed — a caller must treat exit 2 as "do not auto-merge"):
 *   0  no changed path matches protectedPaths[] — clean
 *   1  at least one hit — print one `protected_path:<glob>\t<path>` line per hit
 *   2  usage / config / read error — the floor could not be evaluated
 *
 * The paths input is the PR's changed-file list. `--paths-file` accepts a JSON
 * array of strings (the shape the auto-merge workflow writes) or a
 * newline-separated text file; when the flag is absent the list is read from
 * stdin, so the same check works in a pipeline.
 *
 * Usage:
 *   bun scripts/check-protected-paths.ts --paths-file <json|txt> [--config docs/protected-paths.json]
 *   git diff --name-only origin/main...HEAD | bun scripts/check-protected-paths.ts
 *
 * L0-only: the SSOT is never delivered to templates/ or scaffolded projects,
 * so neither is this consumer.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProtectedPathsFile, protectedGlobFor } from "./merge-gate.ts";

const WORKSPACE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_CONFIG = resolve(WORKSPACE_ROOT, "docs", "protected-paths.json");

export interface ProtectedHit {
  path: string;
  glob: string;
}

/** Normalize a repo-relative path the way the SSOT globs are written. */
function normalizePath(path: string): string {
  return path.trim().replace(/\\/g, "/").replace(/^\.\//, "");
}

/**
 * Every (path, matching glob) pair, deterministic order (path, then glob). The
 * first matching glob in config order wins, mirroring merge-gate's
 * protectedGlobFor — one path yields one hit.
 */
export function findProtectedHits(paths: string[], globs: string[]): ProtectedHit[] {
  const hits: ProtectedHit[] = [];
  for (const raw of paths) {
    const path = normalizePath(raw);
    if (path === "") continue;
    const glob = protectedGlobFor(path, globs);
    if (glob !== null) hits.push({ path, glob });
  }
  return hits.sort((a, b) => (a.path === b.path ? a.glob.localeCompare(b.glob) : a.path.localeCompare(b.path)));
}

/** Parse a changed-file list: JSON array of strings, else newline-separated text. */
export function parsePathList(raw: string): string[] {
  const trimmed = raw.trim();
  if (trimmed === "") return [];
  if (trimmed.startsWith("[")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed) || parsed.some((p) => typeof p !== "string")) {
      throw new Error("paths file must be a JSON array of strings");
    }
    return parsed as string[];
  }
  return trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

export interface GuardResult {
  exitCode: 0 | 1 | 2;
  hits: ProtectedHit[];
  error?: string;
}

/** Pure evaluation behind the CLI: config read + matching, no process exits. */
export function evaluateGuard(paths: string[], configPath: string): GuardResult {
  if (!existsSync(configPath)) {
    return { exitCode: 2, hits: [], error: `protected_paths_config_missing:${configPath}` };
  }
  const loaded = loadProtectedPathsFile(configPath);
  if (!loaded.config) {
    return { exitCode: 2, hits: [], error: loaded.error ?? `protected_paths_config_invalid:${configPath}` };
  }
  const hits = findProtectedHits(paths, loaded.config.protectedPaths);
  return { exitCode: hits.length > 0 ? 1 : 0, hits };
}

const USAGE = `usage: bun scripts/check-protected-paths.ts [--paths-file <json|txt>] [--config <path>]
  Reads docs/protected-paths.json (ADR-0105 Decision 2 SSOT) and reports every changed
  path that matches protectedPaths[]. Without --paths-file the list is read from stdin.
  Exit 0 clean · 1 protected path(s) touched · 2 usage/config/read error (fail closed).`;

export function main(argv: string[]): number {
  let pathsFile: string | undefined;
  let config = DEFAULT_CONFIG;
  const valueOf = (flag: string, i: number): string | undefined => {
    const v = argv[i];
    if (v === undefined || v === "" || v.startsWith("--")) {
      process.stderr.write(`${flag} requires a value\n${USAGE}\n`);
      return undefined;
    }
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--paths-file") {
      pathsFile = valueOf(a, ++i);
      if (pathsFile === undefined) return 2;
    } else if (a?.startsWith("--paths-file=")) pathsFile = a.slice("--paths-file=".length);
    else if (a === "--config") {
      const v = valueOf(a, ++i);
      if (v === undefined) return 2;
      config = v;
    } else if (a?.startsWith("--config=")) config = a.slice("--config=".length);
    else if (a === "--help" || a === "-h") {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    } else {
      process.stderr.write(`unknown argument: ${a}\n${USAGE}\n`);
      return 2;
    }
  }
  if (pathsFile === "") {
    process.stderr.write(`--paths-file requires a value\n${USAGE}\n`);
    return 2;
  }
  let paths: string[];
  try {
    const raw = pathsFile === undefined ? readFileSync(0, "utf8") : readFileSync(pathsFile, "utf8");
    paths = parsePathList(raw);
  } catch (err) {
    process.stderr.write(`check-protected-paths: cannot read changed-path list: ${(err as Error).message}\n`);
    return 2;
  }

  const result = evaluateGuard(paths, config);
  if (result.exitCode === 2) {
    process.stderr.write(`check-protected-paths: cannot evaluate the protected-path floor: ${result.error}\n`);
    return 2;
  }
  for (const hit of result.hits) process.stdout.write(`protected_path:${hit.glob}\t${hit.path}\n`);
  return result.exitCode;
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
