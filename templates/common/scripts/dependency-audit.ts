#!/usr/bin/env bun
/**
 * dependency-audit.ts — Fleet dependency-vulnerability gate with a reviewed
 * advisory-waiver channel (T-20261003-011).
 * @version 1.4.1
 *
 * v1.4.1 (2026-12-04):
 *  - Import-safety: guard the top-level `process.exitCode = await main()` with
 *    `import.meta.main` so importing the module (e.g. from unit tests) no longer
 *    runs the full workspace audit in-process; direct CLI behavior unchanged.
 *
 * v1.4.0 (2026-12-03, ADR-0109 A0 — spec docs/designs/2026-12-02-runtime-ssot-and-bun-workspaces-design.md §5.1):
 *  - Multi-manifest discovery: besides the primary manifest directory (root, else
 *    `scripts/`) every directory at depth 1-3 below the repo root that holds a
 *    `package.json` and an auditable lockfile is audited (same predicate as the
 *    delivered ci.yml install loop, so audit coverage equals install coverage).
 *    Skipped: node_modules, external, .sandbox, tests/.temp, plus `--exclude <dir>`.
 *  - A primary directory without a lockfile reports NOT-APPLICABLE and the run
 *    continues (co-architect: only `scripts/bun.lock` exists).
 *  - Waivers match against the union of directories (stale only when absent
 *    everywhere). Optional waiver key `manifest = "<dir>"` scopes a waiver to one
 *    directory (relative to the repo root); absent means any directory.
 *  - `--warn-nested`: high/critical findings in NESTED directories are reported as
 *    [WARN] instead of failing (one soak cycle for first-time audit surfaces);
 *    the primary directory and every infrastructure/waiver check stay fail-closed.
 *  - A per-directory summary line states what a green run covered.
 *
 * v1.3.0 (2026-12-01, T-20261201-012 — spec docs/designs/2026-12-01-validators-manifest-and-changelog-design.md):
 *  - Scripts-scoped manifest fallback: when repo-root `package.json` is absent
 *    but `scripts/package.json` exists (e.g. Projects/co-safety), audit against
 *    `scripts/` (`resolveManifestDir`, parity with contained-run.ts v1.1.0)
 *    instead of silently skipping. Lockfile resolution, `bun audit --json` cwd,
 *    scope-contradiction `package.json` read, and installed-version checks all
 *    target `manifestDir`, while `.github/dependency-waivers.toml` stays at repo
 *    root. Root-manifest and lockfile-skip semantics are unchanged.
 *
 * Replaces the inline `bun audit` severity grep in the CI dependency-audit job
 * (templates/common/.github/workflows/ci.yml). Gate semantics are unchanged:
 * fail on any high/critical finding, report low/moderate, and treat empty or
 * unparseable audit output as a loud infrastructure failure.
 *
 * v1.0.0 (2026-10-03, T-20261003-011):
 *  - Advisory-waiver channel: a project may carry .github/dependency-waivers.toml
 *    (same reviewed-exception precedent as the gitleaks allowlist configs) to
 *    suppress specific no-fix advisories. Strict schema; unknown keys, bad
 *    types, malformed dates, duplicate waivers, and expired revisit-by dates
 *    all FAIL CLOSED.
 *  - Stale-waiver guard: every waiver must match a finding still present in
 *    the audit output (package + GHSA advisory id); a waiver whose advisory
 *    no longer appears FAILS the run so the entry is reviewed and removed
 *    instead of silently rotting.
 *  - Version-drift guard: when node_modules carries the waived package, the
 *    installed version must equal the waiver's pinned version — a changed
 *    tree invalidates the recorded decision.
 *  - Scope contradiction guard: a `dev-only` waiver for a package declared in
 *    package.json `dependencies` (production) FAILS.
 *
 * Waiver file (.github/dependency-waivers.toml) — ONLY `[[waiver]]` entries:
 *
 *   [[waiver]]
 *   advisory   = "GHSA-xxxx-xxxx-xxxx"   # GitHub Security Advisory id (required)
 *   package    = "braces"                # affected npm package name (required)
 *   version    = "3.0.3"                 # exact installed version pin (required)
 *   scope      = "dev-only"              # dev-only | production (required)
 *   reason     = "no upstream fix; ..."  # non-empty rationale (required)
 *   decided_by = "T-... ticket / review" # non-empty review note (required)
 *   revisit_by = "2027-01-03"            # mandatory revisit date (required)
 *
 * v1.1.0 (2026-10-05, T-20261004-029):
 *  - Manifest-skip: a repository with no root package.json (docs-only projects
 *    like co-safety, which declare no npm dependencies) now SKIPS with a
 *    notice instead of failing on bun's "No package.json was found" error —
 *    the gate audits declared npm dependencies, and an absent manifest means
 *    there is nothing to audit.
 *
 * v1.2.0 (2026-11-26, T-20261126-004):
 *  - Lockfile-skip: a repository WITH a package.json but NO lockfile that
 *    `bun audit` can consume (bun.lock, bun.lockb, package-lock.json,
 *    npm-shrinkwrap.json, yarn.lock — the set bun audit reads or migrates)
 *    now reports NOT-APPLICABLE (exit 0, the line names the repo) instead of
 *    the loud GateError that bun's "missing lockfile, nothing to audit"
 *    empty-stdout failure used to raise. Co-architect ships no runtime
 *    dependencies and therefore no lockfile — an environment limitation,
 *    not a vulnerability finding, so holding its delivery PRs on the old
 *    GateError was a false positive.
 *  - Failure-path parity: when any consumable lockfile IS present, the
 *    wrapper runs the audit exactly as before — empty/unparseable audit
 *    output on a lockfile'd repo remains an infrastructure failure, and
 *    every other failure mode is unchanged.
 *
 * Usage:
 *   bun scripts/dependency-audit.ts [--waiver-file <path>]
 *
 * Exit codes: 0 = pass (or skipped: nothing to audit), 1 = fail (finding, waiver, or infrastructure).
 */

import { readFileSync } from "node:fs";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

const VERSION = "1.4.1";

const DEFAULT_WAIVER_FILE = path.join(".github", "dependency-waivers.toml");
const SEVERITY_ORDER = ["critical", "high", "moderate", "low"];
/** Severities that trip the gate (matches the L0 root gate threshold). */
const FAILING_SEVERITIES = new Set(["critical", "high"]);
/**
 * Lockfiles `bun audit` can consume as-is (bun's own two formats) or migrate
 * on the fly (npm/yarn formats — confirmed: bun migrates package-lock.json,
 * npm-shrinkwrap.json, and yarn.lock into a usable audit tree). A repo root
 * with none of these has no lockfile-resolved dependency tree to audit.
 */
const AUDITABLE_LOCKFILES = ["bun.lock", "bun.lockb", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock"] as const;

/** One advisory record as emitted by `bun audit --json`. */
export interface AuditAdvisory {
  id: number | string;
  url?: string;
  title?: string;
  severity?: string;
  vulnerable_versions?: string;
}

/** `bun audit --json` top level: package name -> advisory list. */
export type AuditFindings = Record<string, AuditAdvisory[]>;

export interface Waiver {
  advisory: string;
  package: string;
  version: string;
  scope: "dev-only" | "production";
  reason: string;
  decided_by: string;
  revisit_by: string;
  /** Optional: restrict the waiver to one manifest directory (relative to the repo root). */
  manifest?: string;
}

/** Error subclass so the gate can distinguish waiver/policy failures from infra ones. */
export class GateError extends Error {}

function fail(message: string): never {
  console.error(`[FAIL] ${message}`);
  throw new GateError(message);
}

// ── Pure helpers (unit-tested) ────────────────────────────────────────────────

/** Extract the GHSA advisory id from a bun advisory URL (or any string). */
export function extractGhsa(value: string | undefined): string | null {
  if (!value) return null;
  const m = value.match(/GHSA(?:-[23456789cfghjmpqrvwx]{4}){3,4}/i);
  return m ? m[0].toUpperCase() : null;
}

/** Strict `YYYY-MM-DD` validation (real calendar date, not just the shape). */
export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, mo, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/**
 * Strict waiver-file parse + schema validation.
 * Throws Error on ANY deviation — the channel must fail closed, never loosen.
 * Only top-level key allowed: `waiver` (array of tables).
 */
export function parseWaiverFile(text: string): Waiver[] {
  let parsed: unknown;
  try {
    parsed = Bun.TOML.parse(text);
  } catch (e) {
    throw new Error(`waiver file is not valid TOML (fail-closed): ${(e as Error).message}`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("waiver file must be a TOML table with [[waiver]] entries");
  }
  const root = parsed as Record<string, unknown>;
  for (const key of Object.keys(root)) {
    if (key !== "waiver") {
      throw new Error(`unknown top-level key "${key}" — only [[waiver]] entries are allowed (strict schema)`);
    }
  }
  const rawList = root["waiver"];
  if (rawList === undefined) return [];
  if (!Array.isArray(rawList)) {
    throw new Error('"waiver" must be an array of tables ([[waiver]])');
  }

  const REQUIRED: Array<{ key: keyof Waiver; kind: "string" }> = [
    { key: "advisory", kind: "string" },
    { key: "package", kind: "string" },
    { key: "version", kind: "string" },
    { key: "scope", kind: "string" },
    { key: "reason", kind: "string" },
    { key: "decided_by", kind: "string" },
    { key: "revisit_by", kind: "string" },
  ];
  const ALLOWED_KEYS = new Set([...REQUIRED.map((r) => r.key as string), "manifest"]);

  const waivers: Waiver[] = [];
  rawList.forEach((raw, i) => {
    const where = `waiver[${i}]`;
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(`${where} must be a [[waiver]] table`);
    }
    const entry = raw as Record<string, unknown>;
    for (const key of Object.keys(entry)) {
      if (!ALLOWED_KEYS.has(key)) {
        throw new Error(`${where}: unknown key "${key}" (strict schema)`);
      }
    }
    for (const { key } of REQUIRED) {
      const v = entry[key];
      if (typeof v !== "string" || v.trim() === "") {
        throw new Error(`${where}: "${key}" is required and must be a non-empty string`);
      }
    }

    const advisory = String(entry["advisory"]).trim().toUpperCase();
    if (!/^GHSA(?:-[0-9A-Z]{4}){3,4}$/.test(advisory)) {
      throw new Error(`${where}: "advisory" must be a GHSA id (GHSA-xxxx-xxxx-xxxx), got "${advisory}"`);
    }
    const pkg = String(entry["package"]).trim();
    if (!/^[@a-zA-Z0-9._/-]+$/.test(pkg)) {
      throw new Error(`${where}: "package" does not look like an npm package name: "${pkg}"`);
    }
    const version = String(entry["version"]).trim();
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
      throw new Error(`${where}: "version" must be an exact semver pin (x.y.z), got "${version}"`);
    }
    const scope = String(entry["scope"]).trim();
    if (scope !== "dev-only" && scope !== "production") {
      throw new Error(`${where}: "scope" must be "dev-only" or "production", got "${scope}"`);
    }
    const revisit = String(entry["revisit_by"]).trim();
    if (!isValidIsoDate(revisit)) {
      throw new Error(`${where}: "revisit_by" must be a valid YYYY-MM-DD date, got "${revisit}"`);
    }

    let manifest: string | undefined;
    if (entry["manifest"] !== undefined) {
      const raw = entry["manifest"];
      if (typeof raw !== "string" || raw.trim() === "") {
        throw new Error(`${where}: "manifest" must be a non-empty relative directory string`);
      }
      manifest = normalizeManifestKey(raw);
      if (manifest.startsWith("..") || path.isAbsolute(manifest)) {
        throw new Error(`${where}: "manifest" must be a directory inside the repository, got "${raw}"`);
      }
    }

    waivers.push({
      ...(manifest !== undefined ? { manifest } : {}),
      advisory,
      package: pkg,
      version,
      scope: scope as Waiver["scope"],
      reason: String(entry["reason"]).trim(),
      decided_by: String(entry["decided_by"]).trim(),
      revisit_by: revisit,
    });
  });

  // Duplicate waivers are a review smell — each entry must be a distinct decision.
  const seen = new Set<string>();
  for (const w of waivers) {
    const key = `${w.advisory}|${w.package}|${w.manifest ?? "*"}`;
    if (seen.has(key)) {
      throw new Error(`duplicate waiver for ${key} — one decision per advisory/package`);
    }
    seen.add(key);
  }
  return waivers;
}

/** Normalize a manifest directory key: forward slashes, no leading ./ or trailing /, "." for the root. */
export function normalizeManifestKey(dir: string): string {
  const n = path.posix.normalize(dir.trim().replace(/\\/g, "/")).replace(/^\.\//, "").replace(/\/+$/, "");
  return n === "" ? "." : n;
}

/** A waiver past its revisit-by date fails the run (forces review). */
export function expiredWaivers(waivers: Waiver[], todayIso: string): Waiver[] {
  return waivers.filter((w) => w.revisit_by < todayIso);
}

export interface MatchResult {
  /** Findings suppressed by a matching waiver (visible in output, never silent). */
  suppressed: Array<{ pkg: string; advisory: AuditAdvisory; waiver: Waiver }>;
  /** Waivers that matched no remaining finding — stale, fail-closed. */
  stale: Waiver[];
  /** Waivers whose pinned version differs from the installed one — stale, fail-closed. */
  versionDrift: Array<{ waiver: Waiver; installed: string }>;
  /** Findings still standing after suppression. */
  remaining: Array<{ pkg: string; advisory: AuditAdvisory }>;
}

/** Installed version of a package from node_modules, or null when unavailable. */
export function installedVersion(pkg: string, repoRoot = "."): string | null {
  const pkgJson = path.join(repoRoot, "node_modules", ...pkg.split("/"), "package.json");
  if (!existsSync(pkgJson)) return null;
  try {
    const data = JSON.parse(readFileSync(pkgJson, "utf-8"));
    return typeof data?.version === "string" ? data.version : null;
  } catch {
    return null;
  }
}

/**
 * Match waivers against findings.
 * A waiver applies when the package name AND the advisory GHSA id match.
 */
export function matchWaivers(findings: AuditFindings, waivers: Waiver[], repoRoot = "."): MatchResult {
  const result: MatchResult = { suppressed: [], stale: [], versionDrift: [], remaining: [] };
  const remainingPerPkg: Record<string, AuditAdvisory[]> = {};
  for (const [pkg, advisories] of Object.entries(findings)) {
    remainingPerPkg[pkg] = [...advisories];
  }

  for (const waiver of waivers) {
    const candidates = remainingPerPkg[waiver.package] ?? [];
    const idx = candidates.findIndex((a) => extractGhsa(a.url) === waiver.advisory);
    if (idx === -1) {
      result.stale.push(waiver);
      continue;
    }
    const advisory = candidates[idx];
    const installed = installedVersion(waiver.package, repoRoot);
    if (installed === null) {
      console.warn(
        `[WARN] waiver ${waiver.advisory} (${waiver.package}): installed version unavailable (no node_modules) — version pin ${waiver.version} not verified`,
      );
    } else if (installed !== waiver.version) {
      result.versionDrift.push({ waiver, installed });
      continue;
    }
    candidates.splice(idx, 1);
    result.suppressed.push({ pkg: waiver.package, advisory, waiver });
  }

  for (const [pkg, advisories] of Object.entries(remainingPerPkg)) {
    for (const advisory of advisories) {
      result.remaining.push({ pkg, advisory });
    }
  }
  return result;
}

/** Unknown severity strings are treated as high — fail closed on surprises. */
export function normalizeSeverity(severity: string | undefined): string {
  const s = String(severity ?? "").toLowerCase();
  return SEVERITY_ORDER.includes(s) ? s : "high";
}

/** `dev-only` waiver for a package declared in production dependencies is a contradiction. */
export function scopeContradictions(waivers: Waiver[], packageJson: Record<string, unknown>): string[] {
  const deps = (packageJson["dependencies"] ?? {}) as Record<string, unknown>;
  const contradictions: string[] = [];
  for (const w of waivers) {
    if (w.scope === "dev-only" && Object.prototype.hasOwnProperty.call(deps, w.package)) {
      contradictions.push(
        `${w.advisory} (${w.package}) is waived as dev-only but is declared in package.json "dependencies" (production)`,
      );
    }
  }
  return contradictions;
}

/**
 * Name of the first lockfile at the repo root that `bun audit` can consume
 * (its own formats directly, npm/yarn formats via migration), or null when
 * the repo ships none — there is then no lockfile-resolved dependency tree
 * to audit (T-20261126-004).
 */
export function findAuditableLockfile(repoRoot = "."): string | null {
  for (const lockfile of AUDITABLE_LOCKFILES) {
    if (existsSync(path.join(repoRoot, lockfile))) return lockfile;
  }
  return null;
}

/**
 * Remaining findings whose severity trips the gate (high/critical, unknown
 * severities fail closed as high). The exit-1 verdict of the wrapper is
 * exactly `failingFindings(remaining).length > 0`.
 */
export function failingFindings(
  remaining: Array<{ pkg: string; advisory: AuditAdvisory }>,
): Array<{ pkg: string; advisory: AuditAdvisory }> {
  return remaining.filter((f) => FAILING_SEVERITIES.has(normalizeSeverity(f.advisory.severity)));
}

/**
 * Resolve the directory containing the repo's package.json manifest (T-20261201-012):
 * root `package.json` wins; otherwise falls back to `scripts/package.json`
 * (matching contained-run.ts v1.1.0 for scripts-scoped repos such as co-safety).
 * Returns null when neither exists.
 */
export function resolveManifestDir(repoRoot = "."): string | null {
  if (existsSync(path.join(repoRoot, "package.json"))) return repoRoot;
  const scriptsDir = path.join(repoRoot, "scripts");
  if (existsSync(path.join(scriptsDir, "package.json"))) return scriptsDir;
  return null;
}

const DISCOVERY_SKIP_DIRS = new Set(["node_modules", "external", ".sandbox"]);

/**
 * Nested manifest directories (depth 1-3 below `repoRoot`) that hold a package.json AND an
 * auditable lockfile — the same predicate as the ci.yml install loop
 * (`find . -mindepth 2 -maxdepth 4 -name 'bun.lock'…`). Returns repo-relative, forward-slash
 * keys, sorted. `exclude` entries are repo-relative directory prefixes.
 */
export function discoverNestedManifestDirs(repoRoot = ".", exclude: string[] = []): string[] {
  const excluded = exclude.map(normalizeManifestKey);
  const found: string[] = [];
  const walk = (rel: string, depth: number): void => {
    if (depth > 3) return;
    const abs = rel === "." ? repoRoot : path.join(repoRoot, rel);
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (!e.isDirectory() || DISCOVERY_SKIP_DIRS.has(e.name)) continue;
      const childRel = rel === "." ? e.name : `${rel}/${e.name}`;
      if (childRel === "tests/.temp" || childRel.startsWith("tests/.temp/")) continue;
      if (excluded.some((x) => childRel === x || childRel.startsWith(`${x}/`))) continue;
      const childAbs = path.join(repoRoot, childRel);
      if (existsSync(path.join(childAbs, "package.json")) && findAuditableLockfile(childAbs) !== null) {
        found.push(childRel);
      }
      walk(childRel, depth + 1);
    }
  };
  walk(".", 1);
  return found.sort();
}

export interface DirMatch {
  dir: string;
  match: MatchResult;
}

/**
 * Match waivers across several audited directories. A waiver applies to every directory
 * (or only to its `manifest` directory); it is stale only when it matched in NONE of the
 * directories it applies to. Version drift and remaining findings stay per directory.
 */
export function matchWaiversAcrossDirs(
  perDir: Array<{ dir: string; absDir: string; findings: AuditFindings }>,
  waivers: Waiver[],
): { dirs: DirMatch[]; stale: Waiver[] } {
  const dirs: DirMatch[] = [];
  const matched = new Set<Waiver>();
  for (const { dir, absDir, findings } of perDir) {
    const applicable = waivers.filter((w) => w.manifest === undefined || w.manifest === dir);
    const match = matchWaivers(findings, applicable, absDir);
    const staleHere = new Set(match.stale);
    for (const w of applicable) if (!staleHere.has(w)) matched.add(w);
    dirs.push({ dir, match });
  }
  return { dirs, stale: waivers.filter((w) => !matched.has(w)) };
}

// ── Orchestration ────────────────────────────────────────────────────────────

async function runBunAudit(manifestDir = "."): Promise<string> {
  const proc = Bun.spawn(["bun", "audit", "--json"], {
    cwd: manifestDir,
    stdout: "pipe",
    stderr: "pipe",
  });
  const stdout = await new Response(proc.stdout).text();
  await proc.exited;
  if (stdout.trim() === "") {
    const stderr = await new Response(proc.stderr).text();
    fail(
      `bun audit produced no stdout output (possible registry/infrastructure failure). stderr: ${
        stderr.trim().split("\n")[0] || "(empty)"
      }`,
    );
  }
  return stdout;
}

/** Parse the audit JSON. Noise on surrounding lines is tolerated; garbage is not. */
export function parseAuditJson(output: string): AuditFindings {
  const trimmed = output.trim();
  try {
    return JSON.parse(trimmed) as AuditFindings;
  } catch {
    // fall through: scan for an embedded JSON object (bun logs may prefix lines)
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1)) as AuditFindings;
    } catch {
      // fall through to the loud failure below
    }
  }
  throw new GateError("bun audit output is not valid JSON (infrastructure failure) — refusing to guess");
}

function loadPackageJson(repoRoot = "."): Record<string, unknown> {
  const p = path.join(repoRoot, "package.json");
  if (!existsSync(p)) return {};
  try {
    return JSON.parse(readFileSync(p, "utf-8"));
  } catch {
    return {};
  }
}

function printHelp(): void {
  console.log(`dependency-audit.ts v${VERSION} — fleet dependency-vulnerability gate with advisory waivers

Usage:
  bun scripts/dependency-audit.ts [--waiver-file <path>] [--warn-nested] [--exclude <dir>]...

Behavior:
  - Audits the primary manifest directory (root, else scripts/) AND every nested directory
    (depth 1-3) with a package.json + auditable lockfile; skips node_modules, external,
    .sandbox, tests/.temp and any --exclude <dir>. --warn-nested reports high/critical
    findings in nested directories as WARN (soak cycle) instead of failing.
    A waiver may carry manifest = "<dir>" to scope it to one directory.
  - Skips with a notice (exit 0) when the repo has no root package.json —
    nothing to audit (T-20261004-029).
  - Reports NOT-APPLICABLE (exit 0, line names the repo) when a package.json
    exists but no lockfile bun audit can consume does — no tree to audit
    (T-20261126-004).
  - Runs \`bun audit --json\` when an auditable lockfile is present; fails on
    empty/unparseable output (infrastructure).
  - Fails on any remaining high/critical finding; reports low/moderate.
  - Suppresses findings matching a reviewed waiver in
    ${DEFAULT_WAIVER_FILE} (override with --waiver-file).
  - FAILS CLOSED on: malformed waiver file, unknown keys, expired revisit-by
    date, stale waiver (advisory no longer in audit output), version drift,
    duplicate waivers, dev-only scope contradiction.
`);
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  let waiverFile = DEFAULT_WAIVER_FILE;
  let warnNested = false;
  const exclude: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--help" || args[i] === "-h") {
      printHelp();
      return 0;
    }
    if (args[i] === "--waiver-file") {
      waiverFile = args[i + 1] ?? "";
      i++;
      continue;
    }
    if (args[i] === "--warn-nested") {
      warnNested = true;
      continue;
    }
    if (args[i] === "--exclude") {
      const dir = args[i + 1];
      if (!dir) {
        console.error("[FAIL] --exclude requires a directory");
        return 1;
      }
      exclude.push(dir);
      i++;
      continue;
    }
    console.error(`[FAIL] unknown argument: ${args[i]} (see --help)`);
    return 1;
  }
  if (!waiverFile) {
    console.error("[FAIL] --waiver-file requires a path");
    return 1;
  }

  // 0. Target discovery. Primary = root manifest, else scripts/ (T-20261201-012); nested =
  //    every depth 1-3 directory with a package.json + auditable lockfile (v1.4.0, ADR-0109 A0).
  const cwd = process.cwd();
  const primaryAbs = resolveManifestDir(cwd);
  const nestedKeys = discoverNestedManifestDirs(cwd, exclude);
  const primaryKey = primaryAbs === null ? null : normalizeManifestKey(path.relative(cwd, primaryAbs));
  const targets: Array<{ dir: string; absDir: string; nested: boolean }> = [];
  if (primaryAbs !== null && primaryKey !== null) targets.push({ dir: primaryKey, absDir: primaryAbs, nested: false });
  for (const key of nestedKeys) {
    if (key === primaryKey) continue;
    targets.push({ dir: key, absDir: path.join(cwd, key), nested: true });
  }
  if (targets.length === 0) {
    console.log(
      "[SKIP] no package.json at repo root or scripts/ — no declared npm dependencies to audit; gate not applicable (passing with notice).",
    );
    return 0;
  }
  if (primaryAbs !== null && primaryAbs !== cwd) {
    console.log(`[INFO] no package.json at repo root — auditing scripts-scoped manifest in ${primaryAbs}`);
  }

  // 0b. Lockfile-skip (T-20261126-004): a directory WITH a package.json but no consumable
  //     lockfile reports NOT-APPLICABLE and — since v1.4.0 — the run continues with the others.
  const audited: Array<{ dir: string; absDir: string; nested: boolean; findings: AuditFindings }> = [];
  for (const t of targets) {
    if (findAuditableLockfile(t.absDir) === null) {
      console.log(
        `[NOT-APPLICABLE] ${t.absDir}: package.json present but no lockfile bun audit can consume (${AUDITABLE_LOCKFILES.join(", ")} all absent) — no lockfile-resolved dependency tree to audit; dependency gate not applicable (passing with notice).`,
      );
      continue;
    }
    // 1. Audit output first — an infra failure must surface even with a bad waiver file.
    const auditOutput = await runBunAudit(t.absDir);
    let findings: AuditFindings;
    try {
      findings = parseAuditJson(auditOutput);
    } catch (e) {
      console.error(`[FAIL] ${t.dir}: ${(e as Error).message}`);
      return 1;
    }
    const totalFindings = Object.values(findings).reduce((n, list) => n + list.length, 0);
    console.log(
      `bun audit [${t.dir}]: ${totalFindings} advisory finding(s) across ${Object.keys(findings).length} package(s)`,
    );
    audited.push({ ...t, findings });
  }
  if (audited.length === 0) return 0;

  // 2. Load the waiver channel (optional file, strict parse). The waiver file stays at repo root.
  let waivers: Waiver[] = [];
  if (existsSync(waiverFile)) {
    console.log(`Waiver file: ${waiverFile}`);
    try {
      waivers = parseWaiverFile(readFileSync(waiverFile, "utf-8"));
    } catch (e) {
      console.error(`[FAIL] ${waiverFile}: ${(e as Error).message}`);
      return 1;
    }
    console.log(`Waivers loaded: ${waivers.length}`);
  } else {
    console.log(`Waiver file: ${waiverFile} (absent — no waivers in effect)`);
  }

  // 3. Fail-closed waiver policy checks that do not need findings.
  const todayIso = new Date().toISOString().slice(0, 10);
  const expired = expiredWaivers(waivers, todayIso);
  if (expired.length > 0) {
    console.error("[FAIL] expired waiver(s) — past their revisit-by date, review required:");
    for (const w of expired) {
      console.error(
        `       - ${w.advisory} (${w.package} ${w.version}) revisit_by=${w.revisit_by} decided_by=${w.decided_by}`,
      );
    }
    return 1;
  }
  const contradictions: string[] = [];
  for (const t of audited) {
    const applicable = waivers.filter((w) => w.manifest === undefined || w.manifest === t.dir);
    for (const c of scopeContradictions(applicable, loadPackageJson(t.absDir))) contradictions.push(`[${t.dir}] ${c}`);
  }
  if (contradictions.length > 0) {
    console.error("[FAIL] waiver scope contradiction(s):");
    for (const c of contradictions) console.error(`       - ${c}`);
    return 1;
  }

  // 4. Match waivers across directories; stale/missing matches fail closed.
  const across = matchWaiversAcrossDirs(audited, waivers);
  const drift = across.dirs.flatMap(({ dir, match }) => match.versionDrift.map((d) => ({ dir, ...d })));
  if (drift.length > 0) {
    console.error("[FAIL] waiver version drift — the recorded decision no longer matches the tree, review required:");
    for (const { dir, waiver, installed } of drift) {
      console.error(
        `       - ${waiver.advisory} (${waiver.package}) [${dir}]: pinned ${waiver.version}, installed ${installed}`,
      );
    }
    return 1;
  }
  if (across.stale.length > 0) {
    console.error(
      "[FAIL] stale waiver(s) — advisory/package no longer present in audit output, remove the waiver via review:",
    );
    for (const w of across.stale) {
      console.error(`       - ${w.advisory} (${w.package} ${w.version}) revisit_by=${w.revisit_by}`);
    }
    return 1;
  }

  // 5. Report waived findings, then the severity gate per directory.
  let failedTotal = 0;
  const summary: string[] = [];
  for (const { dir, match } of across.dirs) {
    const nested = audited.find((t) => t.dir === dir)?.nested ?? false;
    if (match.suppressed.length > 0) {
      console.log(`Waived findings [${dir}] (reviewed suppression — ${match.suppressed.length}):`);
      for (const { pkg, advisory, waiver } of match.suppressed) {
        console.log(
          `  [WAIVED] ${pkg} ${waiver.version} — ${waiver.advisory} (${normalizeSeverity(advisory.severity)}) scope=${waiver.scope} revisit_by=${waiver.revisit_by}`,
        );
        console.log(`           reason: ${waiver.reason} | decided_by: ${waiver.decided_by}`);
      }
    }
    const remaining = match.remaining;
    const failing = failingFindings(remaining);
    const softened = warnNested && nested;
    if (failing.length > 0) {
      const label = softened ? "[WARN]" : "[FAIL]";
      const stream = softened ? console.log : console.error;
      stream(
        `${label} [${dir}] ${failing.length} high/critical vulnerabilit(y/ies) not covered by any waiver${softened ? " (nested directory, --warn-nested soak: not failing)" : ""}:`,
      );
      for (const { pkg, advisory } of failing) {
        stream(
          `       - ${pkg} — ${advisory.title ?? "(untitled)"} (${extractGhsa(advisory.url) ?? advisory.id}, ${advisory.severity})`,
        );
        if (advisory.url) stream(`         ${advisory.url}`);
      }
      if (!softened) failedTotal += failing.length;
    }
    const reported = remaining.filter((f) => !FAILING_SEVERITIES.has(normalizeSeverity(f.advisory.severity)));
    if (reported.length > 0) {
      console.log(`Non-failing findings reported [${dir}] (low/moderate only — informational):`);
      for (const { pkg, advisory } of reported) {
        console.log(
          `  [REPORTED] ${pkg} — ${advisory.title ?? "(untitled)"} (${extractGhsa(advisory.url) ?? advisory.id}, ${advisory.severity})`,
        );
      }
    }
    summary.push(
      `${dir}${nested ? " (nested)" : ""}: ${failing.length} high/critical, ${reported.length} informational, ${match.suppressed.length} waived`,
    );
  }

  console.log(`Audited ${audited.length} manifest director${audited.length === 1 ? "y" : "ies"}:`);
  for (const line of summary) console.log(`  - ${line}`);
  if (failedTotal > 0) return 1;

  console.log("Security check passed (no high/critical vulnerabilities outside reviewed waivers).");
  return 0;
}

if (import.meta.main) process.exitCode = await main();
