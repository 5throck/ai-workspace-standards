#!/usr/bin/env bun
/**
 * audit-country-assets.ts — fleet country-profile drift gate (read-only)
 * @version 1.0.0
 * @last_updated 2026-12-06
 *
 * Defect class this gate exists to catch — country-scoped asset / profile drift,
 * in BOTH directions:
 *
 *   Direction A — assets without a profile. A region-neutral project (no
 *   `docs/countries/ACTIVE.md`) carried country-scoped assets (the six KR env
 *   keys, `k-*` skills, `regulations/KR`, `public-data-analyst`). A fleet-wide
 *   ".env sample completeness" pass pasted the country block into the
 *   upgrade-preserved "Project-specific variables" zone of `.env.sample`, which
 *   the upgrade pruner never touches. Nothing detected it: the scaffold-time
 *   prune only runs at scaffold time, and upgrade only prunes the template tree.
 *
 *   Direction B — a profile that was never recorded. co-safety is genuinely KR
 *   (`regulations/KR/` — a registered KR dir — plus accepted ADRs adopting the
 *   `k-*` skill family) but had no `ACTIVE.md`, so a well-meaning cleanup
 *   removed legitimate assets. ABSENCE OF `ACTIVE.md` IS THEREFORE NEVER PROOF
 *   OF NEUTRALITY when country-scoped assets are present; the gate reports
 *   `profile_missing_with_assets` and makes the operator decide.
 *
 * Sources of truth:
 *   - `docs/workspace-schema.json` -> `country_scoped_assets`
 *     (skills / scripts / env / dirs / agents, each mapped to a country code)
 *     is the ONLY asset registry. Nothing is hardcoded here.
 *   - `<project>/docs/countries/ACTIVE.md` records the project's jurisdiction.
 *     Two fleet formats are accepted:
 *       `Active jurisdiction: KR — Republic of Korea.`
 *       `- **Active**: [KR](KR.md) — Republic of Korea, set 2026-10-12`
 *     An explicit neutral declaration (`none`, `region-neutral`, `neutral`,
 *     `n/a`, `-`) is a distinct state from "no file".
 *
 * Findings:
 *   asset_country_mismatch       (error)   profile C, asset scoped to A != C
 *   asset_without_profile        (error)   neutral / missing profile + scoped asset
 *   profile_missing_with_assets  (error)   no ACTIVE.md but scoped assets exist —
 *                                          decide: neutral (remove) or scoped (record)
 *   profile_unparsable           (error)   ACTIVE.md present but no declaration parsed
 *   missing_expected_asset       (warning) profile C, registered C asset absent —
 *                                          projects may legitimately opt out
 *
 * Secret safety: env findings name the KEY and the FILE only. Values are never
 * read past the assignment operator and never printed.
 *
 * Usage:
 *   bun scripts/audit-country-assets.ts [--root <dir>] [--project <name>]...
 *                                       [--json] [--strict | --no-strict]
 *
 *   --root <dir>     fleet root to scan (default: Projects)
 *   --project <name> limit the scan to one project (repeatable)
 *   --json           machine-readable output (stable schema, see AuditReport)
 *   --strict         exit 1 when error-severity findings exist (DEFAULT)
 *   --no-strict      print findings, always exit 0 (report mode)
 *
 * Exit codes: 0 clean (or non-strict), 1 findings (strict), 2 usage/internal error.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";

const SCRIPT_VERSION = "1.0.0";
const DEFAULT_ROOT = "Projects";
const DEFAULT_SCHEMA_PATH = resolve(import.meta.dir, "..", "docs", "workspace-schema.json");
const ACTIVE_PROFILE_REL = "docs/countries/ACTIVE.md";

/** Skill roots scanned for registered skill directories (registry order preserved). */
export const SKILL_ROOTS = [
  "skills",
  ".claude/skills",
  ".gemini/skills",
  ".agents/skills",
  ".codex/skills",
  ".hermes/skills",
];

const CYAN = "\x1b[36m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const RED = "\x1b[31m";
const RESET = "\x1b[0m";

// ── Types ────────────────────────────────────────────────────────────────────

export type AssetKind = "skill" | "script" | "env-key" | "env-block" | "dir" | "agent";

export type ProfileState = "country" | "neutral" | "missing" | "unparsable";

export type FindingCode =
  | "asset_country_mismatch"
  | "asset_without_profile"
  | "profile_missing_with_assets"
  | "profile_unparsable"
  | "missing_expected_asset";

export type Severity = "error" | "warning";

export interface CountryScopedAssets {
  skills: Record<string, string>;
  scripts: Record<string, string>;
  env: Record<string, string>;
  dirs: Record<string, string>;
  agents: Record<string, string>;
}

export interface ProjectProfile {
  state: ProfileState;
  country: string | null;
  path: string | null;
  declared: string | null;
}

export interface DetectedAsset {
  kind: AssetKind;
  /** Asset identity from the registry (skill name, env key, dir, agent name, script name). */
  name: string;
  /** Registry country code for this asset. */
  country: string;
  /** Project-relative path where the asset was found. */
  path: string;
  /** Display label, e.g. `skill:k-law` / `env-key:DART_API_KEY`. */
  asset: string;
}

export interface Finding {
  code: FindingCode;
  severity: Severity;
  asset: string;
  path: string;
  message: string;
}

export interface ProjectReport {
  name: string;
  profile: ProjectProfile;
  findings: Finding[];
}

export interface AuditSummary {
  projects: number;
  projectsWithFindings: number;
  cleanProjects: number;
  findings: number;
  errors: number;
  warnings: number;
  byCode: Record<string, number>;
}

export interface AuditReport {
  version: string;
  generatedAt: string;
  root: string;
  projects: ProjectReport[];
  summary: AuditSummary;
}

// ── Registry (SSOT: docs/workspace-schema.json -> country_scoped_assets) ─────

/**
 * Load `country_scoped_assets` from the workspace schema. Missing file or
 * malformed JSON throws — the registry is the SSOT, so the gate fails closed
 * instead of guessing a hardcoded asset list.
 */
export function loadCountryScopedAssets(schemaPath: string = DEFAULT_SCHEMA_PATH): CountryScopedAssets {
  const schema = JSON.parse(readFileSync(schemaPath, "utf8")) as {
    country_scoped_assets?: Partial<CountryScopedAssets>;
  };
  const registry = schema.country_scoped_assets;
  if (!registry || typeof registry !== "object") {
    throw new Error(`country_scoped_assets missing from ${schemaPath}`);
  }
  return {
    skills: registry.skills ?? {},
    scripts: registry.scripts ?? {},
    env: registry.env ?? {},
    dirs: registry.dirs ?? {},
    agents: registry.agents ?? {},
  };
}

// ── Profile resolution (docs/countries/ACTIVE.md) ────────────────────────────

const NEUTRAL_TOKENS = new Set(["none", "neutral", "region-neutral", "region neutral", "n/a", "na", "-", "—"]);

const BULLET_DECL_RE = /^\s*[-*]\s*\*\*active(?:\s+jurisdiction)?\*\*\s*:\s*(.+)$/i;
const LINE_DECL_RE = /^\s*active\s+jurisdiction\s*:\s*(.+)$/i;

/**
 * Parse an ACTIVE.md body into a profile state. Pure — no filesystem access.
 *
 * Accepts the two formats the fleet uses:
 *   `- **Active**: [KR](KR.md) — Republic of Korea, set 2026-10-12`
 *   `Active jurisdiction: KR — Republic of Korea. See docs/countries/KR.md.`
 * Explicit neutrality (`none`, `region-neutral`, ...) is its own state, distinct
 * from a missing file. An unrecognised declaration is `unparsable`, never neutral.
 */
export function parseActiveProfile(text: string): ProjectProfile {
  const lines = text.split("\n");
  let declared: string | null = null;
  for (const line of lines) {
    const match = BULLET_DECL_RE.exec(line) ?? LINE_DECL_RE.exec(line);
    if (match) {
      declared = match[1].trim();
      break;
    }
  }
  if (declared === null) {
    return { state: "unparsable", country: null, path: null, declared: null };
  }
  const normalized = normalizeDeclaredCountry(declared);
  if (normalized === null) {
    return { state: "unparsable", country: null, path: null, declared };
  }
  if (normalized === "neutral") {
    return { state: "neutral", country: null, path: null, declared };
  }
  return { state: "country", country: normalized, path: null, declared };
}

/** Reduce a raw declaration to a country code, `neutral`, or null (unparsable). */
export function normalizeDeclaredCountry(raw: string): string | null {
  let value = raw.trim();
  // Markdown link form: [KR](KR.md) — ...
  const link = /^\[([A-Za-z]{2,4})\]\([^)]*\)/.exec(value);
  if (link) {
    value = link[1];
  } else {
    value = value.replace(/^`+/, "").replace(/`+$/, "").trim();
    // Leading emphasis form: **KR** — ...
    const bold = /^\*\*([A-Za-z]{2,4})\*\*/.exec(value);
    if (bold) value = bold[1];
  }
  // Take the token before an em/en dash separator ("KR — Republic of Korea").
  const token = value.split(/\s+[—–]\s+/)[0].trim();
  const lower = token.toLowerCase();
  if (NEUTRAL_TOKENS.has(lower)) return "neutral";
  const code = /^([A-Za-z]{2,4})(?:\b|$)/.exec(token);
  if (code) {
    const upper = code[1].toUpperCase();
    if (NEUTRAL_TOKENS.has(upper.toLowerCase())) return "neutral";
    return upper;
  }
  return null;
}

// ── Asset detection ──────────────────────────────────────────────────────────

function toProjectRel(absolutePath: string, projectDir: string): string {
  return absolutePath
    .slice(projectDir.length + 1)
    .split(sep)
    .join("/");
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Registered env keys assigned in one env file. Values are never read past `=`. */
export function findEnvAssignments(
  filePath: string,
  keys: Record<string, string>,
): Array<{ key: string; country: string }> {
  if (!isFile(filePath)) return [];
  const content = readFileSync(filePath, "utf8");
  const found: Array<{ key: string; country: string }> = [];
  for (const [key, country] of Object.entries(keys)) {
    const assignment = new RegExp(`^\\s*(?:export\\s+)?${escapeRegExp(key)}\\s*=`, "m");
    if (assignment.test(content)) found.push({ key, country });
  }
  return found;
}

/** Country-scoped blocks in `.env.sample` (`# >>> country-scoped:<CC>` ... `# <<< ...`). */
export function findEnvScopedBlocks(text: string): Array<{ country: string; keys: string[]; line: number }> {
  const blocks: Array<{ country: string; keys: string[]; line: number }> = [];
  const lines = text.split("\n");
  let open: { country: string; line: number; keys: string[] } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const start = /^\s*#\s*>>>\s*country-scoped:([A-Za-z]{2,4})\s*$/.exec(line);
    if (start) {
      if (open !== null) continue; // unbalanced nesting: keep the outer block
      open = { country: start[1].toUpperCase(), line: i + 1, keys: [] };
      continue;
    }
    const end = /^\s*#\s*<<<\s*country-scoped:([A-Za-z]{2,4})\s*$/.exec(line);
    if (end && open !== null) {
      if (end[1].toUpperCase() === open.country) {
        blocks.push(open);
        open = null;
      }
      continue;
    }
    if (open !== null) {
      const assignment = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/.exec(line);
      if (assignment) open.keys.push(assignment[1]);
    }
  }
  return blocks;
}

/** Detect every registry-listed asset present in a project directory. */
export function detectAssets(projectDir: string, registry: CountryScopedAssets): DetectedAsset[] {
  const assets: DetectedAsset[] = [];

  // skills — one asset per registered skill, reported at the first root it appears in.
  for (const [name, country] of Object.entries(registry.skills)) {
    for (const root of SKILL_ROOTS) {
      const dir = join(projectDir, root, name);
      if (isDirectory(dir)) {
        assets.push({ kind: "skill", name, country, path: `${root}/${name}`, asset: `skill:${name}` });
        break;
      }
    }
  }

  // scripts — mirrors the pruner's `<project>/scripts/<name>*` glob.
  const scriptsDir = join(projectDir, "scripts");
  if (isDirectory(scriptsDir)) {
    const entries = readdirSync(scriptsDir, { withFileTypes: true });
    for (const [name, country] of Object.entries(registry.scripts)) {
      const hit = entries.find((entry) => entry.isFile() && entry.name.startsWith(name));
      if (hit) {
        assets.push({
          kind: "script",
          name,
          country,
          path: `scripts/${hit.name}`,
          asset: `script:${name}`,
        });
      }
    }
  }

  // env — registered key assignments in .env and .env.sample (key names only).
  const envFiles = [".env", ".env.sample"];
  const envKeyHits = new Set<string>();
  for (const file of envFiles) {
    for (const hit of findEnvAssignments(join(projectDir, file), registry.env)) {
      envKeyHits.add(`${hit.key}`);
      assets.push({
        kind: "env-key",
        name: hit.key,
        country: hit.country,
        path: file,
        asset: `env-key:${hit.key}`,
      });
    }
  }

  // env blocks — only when no registered key inside the block already reported
  // (avoids a duplicate row for the same drift).
  const samplePath = join(projectDir, ".env.sample");
  if (isFile(samplePath)) {
    for (const block of findEnvScopedBlocks(readFileSync(samplePath, "utf8"))) {
      const covered = block.keys.some((key) => envKeyHits.has(key));
      if (covered) continue;
      assets.push({
        kind: "env-block",
        name: `country-scoped:${block.country}`,
        country: block.country,
        path: ".env.sample",
        asset: `env-block:${block.country}`,
      });
    }
  }

  // dirs — registered project-relative directories (e.g. regulations/KR).
  for (const [rel, country] of Object.entries(registry.dirs)) {
    if (isDirectory(join(projectDir, rel))) {
      assets.push({ kind: "dir", name: rel, country, path: rel, asset: `dir:${rel}` });
    }
  }

  // agents — registered agent names present in the project's agents/ dir.
  for (const [name, country] of Object.entries(registry.agents)) {
    const rel = `agents/${name}.md`;
    if (isFile(join(projectDir, rel))) {
      assets.push({ kind: "agent", name, country, path: rel, asset: `agent:${name}` });
    }
  }

  return assets;
}

/** Load the project profile from `<project>/docs/countries/ACTIVE.md`. */
export function readProjectProfile(projectDir: string): ProjectProfile {
  const path = join(projectDir, ACTIVE_PROFILE_REL);
  if (!isFile(path)) {
    return { state: "missing", country: null, path: null, declared: null };
  }
  const parsed = parseActiveProfile(readFileSync(path, "utf8"));
  return { ...parsed, path: ACTIVE_PROFILE_REL };
}

// ── Judging ──────────────────────────────────────────────────────────────────

const EXPECTED_PATH: Record<AssetKind, (name: string) => string> = {
  skill: (name) => `skills/${name}`,
  script: (name) => `scripts/${name}.ts`,
  "env-key": () => ".env.sample",
  "env-block": () => ".env.sample",
  dir: (name) => name,
  agent: (name) => `agents/${name}.md`,
};

const KIND_LABEL: Record<AssetKind, string> = {
  skill: "skill",
  script: "script",
  "env-key": "env key",
  "env-block": "env block",
  dir: "directory",
  agent: "agent",
};

/**
 * Judge one project against its profile. Pure.
 *
 * Direction B is explicit: a missing ACTIVE.md with country-scoped assets emits
 * BOTH `profile_missing_with_assets` (one per project, naming the decision the
 * operator must make) and `asset_without_profile` (one per asset). The gate
 * never decides neutrality for a project that carries country-scoped assets.
 */
export function evaluateProject(
  name: string,
  projectDir: string,
  profile: ProjectProfile,
  registry: CountryScopedAssets,
  assets: DetectedAsset[],
): ProjectReport {
  const findings: Finding[] = [];
  const sortAssets = [...assets].sort((a, b) => a.asset.localeCompare(b.asset));

  if (profile.state === "unparsable") {
    findings.push({
      code: "profile_unparsable",
      severity: "error",
      asset: "profile",
      path: profile.path ?? ACTIVE_PROFILE_REL,
      message: `ACTIVE.md present but no jurisdiction declaration could be parsed${
        profile.declared ? ` (found: "${profile.declared}")` : ""
      } — use "Active jurisdiction: <CC>" or "- **Active**: [<CC>](<CC>.md)"${
        assets.length > 0 ? `; ${assets.length} country-scoped asset(s) present and unjudged` : ""
      }`,
    });
    return { name, profile, findings };
  }

  if (profile.state === "missing" && assets.length > 0) {
    const countries = [...new Set(assets.map((asset) => asset.country))].sort().join(", ");
    findings.push({
      code: "profile_missing_with_assets",
      severity: "error",
      asset: `country-scoped:${countries}`,
      path: ACTIVE_PROFILE_REL,
      message: `No ${ACTIVE_PROFILE_REL} but ${assets.length} country-scoped asset(s) (${countries}) are present — decide: region-neutral (remove the assets) or country-scoped (add ACTIVE.md naming the country). This gate does not decide for you.`,
    });
  }

  if (profile.state === "neutral" || profile.state === "missing") {
    for (const asset of sortAssets) {
      findings.push({
        code: "asset_without_profile",
        severity: "error",
        asset: asset.asset,
        path: asset.path,
        message: `${KIND_LABEL[asset.kind]} "${asset.name}" is registered as ${asset.country}-scoped but the project profile is ${
          profile.state === "neutral" ? "explicitly region-neutral" : "absent"
        } — remove the asset, or record the jurisdiction in ${ACTIVE_PROFILE_REL}`,
      });
    }
    return { name, profile, findings };
  }

  // Country profile.
  const country = profile.country as string;
  for (const asset of sortAssets) {
    if (asset.country !== country) {
      findings.push({
        code: "asset_country_mismatch",
        severity: "error",
        asset: asset.asset,
        path: asset.path,
        message: `${KIND_LABEL[asset.kind]} "${asset.name}" is registered as ${asset.country}-scoped but the project profile is ${country} — remove the asset, or correct ${ACTIVE_PROFILE_REL}`,
      });
    }
  }

  const present = new Set(
    assets.filter((asset) => asset.country === country).map((asset) => `${asset.kind}:${asset.name}`),
  );
  for (const kind of ["skills", "scripts", "env", "dirs", "agents"] as const) {
    const assetKind: AssetKind =
      kind === "skills"
        ? "skill"
        : kind === "scripts"
          ? "script"
          : kind === "env"
            ? "env-key"
            : kind === "dirs"
              ? "dir"
              : "agent";
    for (const [assetName, assetCountry] of Object.entries(registry[kind])) {
      if (assetCountry !== country) continue;
      if (present.has(`${assetKind}:${assetName}`)) continue;
      findings.push({
        code: "missing_expected_asset",
        severity: "warning",
        asset: `${assetKind}:${assetName}`,
        path: EXPECTED_PATH[assetKind](assetName),
        message: `${KIND_LABEL[assetKind]} "${assetName}" is registered as ${country}-scoped but is absent from this ${country} project — informational (projects may legitimately opt out); add it or confirm the opt-out`,
      });
    }
  }

  return { name, profile, findings };
}

// ── Fleet scan ───────────────────────────────────────────────────────────────

export interface AuditOptions {
  root: string;
  projects?: string[];
  registry: CountryScopedAssets;
  generatedAt?: string;
}

/** Scan a fleet root and return the stable report object. */
export function auditFleet(options: AuditOptions): AuditReport {
  const root = options.root;
  const allNames = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules")
    .map((entry) => entry.name)
    .sort();

  let selected = allNames;
  if (options.projects && options.projects.length > 0) {
    const unknown = options.projects.filter((name) => !allNames.includes(name));
    if (unknown.length > 0) {
      throw new Error(`unknown project(s) under ${root}: ${unknown.join(", ")}`);
    }
    selected = allNames.filter((name) => options.projects?.includes(name));
  }

  const projects: ProjectReport[] = [];
  for (const name of selected) {
    const projectDir = join(root, name);
    const profile = readProjectProfile(projectDir);
    const assets = detectAssets(projectDir, options.registry);
    projects.push(evaluateProject(name, projectDir, profile, options.registry, assets));
  }

  return {
    version: SCRIPT_VERSION,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    root,
    projects,
    summary: summarize(projects),
  };
}

export function summarize(projects: ProjectReport[]): AuditSummary {
  const byCode: Record<string, number> = {};
  let errors = 0;
  let warnings = 0;
  for (const project of projects) {
    for (const finding of project.findings) {
      byCode[finding.code] = (byCode[finding.code] ?? 0) + 1;
      if (finding.severity === "error") errors++;
      else warnings++;
    }
  }
  const withFindings = projects.filter((project) => project.findings.length > 0).length;
  return {
    projects: projects.length,
    projectsWithFindings: withFindings,
    cleanProjects: projects.length - withFindings,
    findings: errors + warnings,
    errors,
    warnings,
    byCode,
  };
}

// ── Rendering ────────────────────────────────────────────────────────────────

function profileLabel(profile: ProjectProfile): string {
  if (profile.state === "country") return profile.country ?? "?";
  if (profile.state === "neutral") return "neutral";
  if (profile.state === "unparsable") return "unparsable";
  return "missing";
}

function findingLabel(finding: Finding): string {
  return finding.severity === "warning" ? `${finding.code} (warning)` : finding.code;
}

/** Human table: project | profile | finding | path. */
export function renderTable(report: AuditReport): string {
  // The four contract columns are project | profile | finding | path. Env keys
  // share `.env.sample`, so identical (project, code, path) rows are collapsed
  // with a `xN` suffix instead of printing N indistinguishable lines; the JSON
  // report keeps one finding per asset.
  const grouped = new Map<
    string,
    { project: string; profile: string; finding: string; path: string; severity: Severity; count: number }
  >();
  for (const project of report.projects) {
    if (project.findings.length === 0) continue;
    const ordered = [...project.findings].sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === "error" ? -1 : 1;
      if (a.code !== b.code) return a.code.localeCompare(b.code);
      return a.path.localeCompare(b.path);
    });
    for (const finding of ordered) {
      const profile = profileLabel(project.profile);
      const label = findingLabel(finding);
      const key = `${project.name}\u0000${profile}\u0000${label}\u0000${finding.path}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.count++;
      } else {
        grouped.set(key, {
          project: project.name,
          profile,
          finding: label,
          path: finding.path,
          severity: finding.severity,
          count: 1,
        });
      }
    }
  }
  const rows = [...grouped.values()].map((row) => ({
    ...row,
    path: row.count > 1 ? `${row.path} x${row.count}` : row.path,
  }));

  const headers = { project: "project", profile: "profile", finding: "finding", path: "path" };
  const width = {
    project: Math.max(headers.project.length, ...rows.map((row) => row.project.length)),
    profile: Math.max(headers.profile.length, ...rows.map((row) => row.profile.length)),
    finding: Math.max(headers.finding.length, ...rows.map((row) => row.finding.length)),
    path: Math.max(headers.path.length, ...rows.map((row) => row.path.length)),
  };
  const lines: string[] = [];
  lines.push(
    `${headers.project.padEnd(width.project)} | ${headers.profile.padEnd(width.profile)} | ${headers.finding.padEnd(
      width.finding,
    )} | ${headers.path}`,
  );
  lines.push(
    `${"-".repeat(width.project)}-+-${"-".repeat(width.profile)}-+-${"-".repeat(width.finding)}-+-${"-".repeat(width.path)}`,
  );
  for (const row of rows) {
    const color = row.severity === "error" ? RED : YELLOW;
    lines.push(
      `${row.project.padEnd(width.project)} | ${row.profile.padEnd(width.profile)} | ${color}${row.finding.padEnd(
        width.finding,
      )}${RESET} | ${row.path}`,
    );
  }
  if (rows.length === 0) {
    lines.push("(no findings)");
  }
  return lines.join("\n");
}

// ── CLI ──────────────────────────────────────────────────────────────────────

interface CliOptions {
  root: string;
  projects: string[];
  json: boolean;
  strict: boolean;
}

export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { root: DEFAULT_ROOT, projects: [], json: false, strict: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--root") {
      const value = argv[++i];
      if (!value) throw new Error("--root requires a value");
      options.root = value;
    } else if (arg === "--project") {
      const value = argv[++i];
      if (!value) throw new Error("--project requires a value");
      options.projects.push(value);
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--strict") {
      options.strict = true;
    } else if (arg === "--no-strict") {
      options.strict = false;
    } else if (arg === "--help" || arg === "-h") {
      throw new Error("usage");
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return options;
}

function usage(): string {
  return [
    "usage: bun scripts/audit-country-assets.ts [--root <dir>] [--project <name>]... [--json] [--strict | --no-strict]",
    "  --root <dir>     fleet root to scan (default: Projects)",
    "  --project <name> limit the scan to one project (repeatable)",
    "  --json           machine-readable output",
    "  --strict         exit 1 when error findings exist (default)",
    "  --no-strict      print findings, always exit 0",
  ].join("\n");
}

function main(argv: string[]): number {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message !== "usage") console.error(`[ERROR] ${message}`);
    console.error(usage());
    return 2;
  }

  if (!existsSync(options.root) || !isDirectory(options.root)) {
    console.error(`[ERROR] fleet root not found: ${options.root}`);
    return 2;
  }

  let report: AuditReport;
  try {
    const registry = loadCountryScopedAssets();
    report = auditFleet({ root: options.root, projects: options.projects, registry });
  } catch (error) {
    console.error(`[ERROR] ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`${CYAN}audit-country-assets — country-scoped asset / profile drift (root: ${report.root})${RESET}`);
    console.log(`${CYAN}registry: docs/workspace-schema.json -> country_scoped_assets${RESET}\n`);
    console.log(renderTable(report));
    console.log("");

    const errorFindings = report.projects.flatMap((project) =>
      project.findings.filter((finding) => finding.severity === "error").map((finding) => ({ project, finding })),
    );
    if (errorFindings.length > 0) {
      console.log(`${CYAN}Detail (errors):${RESET}`);
      for (const { project, finding } of errorFindings) {
        console.log(`  ${RED}${project.name}${RESET} — ${finding.message}`);
      }
      console.log("");
    }

    const { summary } = report;
    const verdict =
      summary.errors > 0
        ? `${RED}[FAIL] ${summary.errors} error(s), ${summary.warnings} warning(s) across ${summary.projectsWithFindings}/${summary.projects} project(s)${RESET}`
        : summary.warnings > 0
          ? `${YELLOW}[WARN] 0 errors, ${summary.warnings} warning(s) across ${summary.projectsWithFindings}/${summary.projects} project(s)${RESET}`
          : `${GREEN}[OK] ${summary.projects} project(s) clean — no country-profile drift${RESET}`;
    console.log(verdict);
    if (summary.warnings > 0) {
      console.log(
        `${CYAN}missing_expected_asset is informational: a country project may legitimately opt out of a registered asset.${RESET}`,
      );
    }
  }

  if (report.summary.errors > 0 && options.strict) return 1;
  return 0;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
