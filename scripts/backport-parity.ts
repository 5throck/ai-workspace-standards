#!/usr/bin/env bun
/**
 * backport-parity.ts — read-only cross-asset backport delivery parity validator.
 * @version 1.0.0
 *
 * v1.0.0 (2026-12-16, fleet-backport-commonization follow-up): closes the
 *          "no single cross-asset parity validator" gap left by
 *          scripts/lib/delivery-parity.ts v1.0.0 (ticket-resolution scope:
 *          skills/agents markdown only) and scripts/fleet-script-parity.ts
 *          (scripts only). Compares fleet project copies against their
 *          effective template counterpart (variant L2 → common L1) across all
 *          four backport asset classes:
 *            - docs    — non-context docs/**\/*.md (context docs follow the
 *                        context-commonization procedure instead)
 *            - agents  — agents/**\/*.md
 *            - skills  — skills/**\/*.md (excluding SKILLS.md registries)
 *            - scripts — scripts/**\/*.{ts,mts,cts,mjs,cjs,js,json}
 *
 *          Comparison semantics:
 *            - markdown (docs/agents/skills): reuses the delivery-parity metric
 *              (`evaluateDeliveryParity`: frontmatter version-behind +
 *              normalized body-line containment < 0.85); additionally reports
 *              template-ahead when the template body is substantially uncovered
 *              by the project copy (reverse containment < 0.85) or the template
 *              frontmatter version is newer.
 *            - scripts: byte equality first; otherwise `@version` (or JSON
 *              `"version"`) classifies project-ahead / template-ahead /
 *              diverged (same hash-primary / version-classifier convention as
 *              fleet-script-parity.ts).
 *
 *          Labels: `local-patch (id)` for project files carrying canonical
 *          LOCAL-PATCH markers (from helpers/local-patch-scan.ts's regex) and
 *          `declared-fork` for paths declared in
 *          docs/templates/variant-shadow-allowlist.json. Both are intentional
 *          divergence and do not count as unexplained under --strict.
 *
 *          Report-only / WARN-soak by design (ADR-0031 Principle 5): default
 *          exits 0. `--strict` exits 1 when an unexplained `project-ahead` or
 *          `diverged` row exists (local-patch / declared-fork rows and
 *          informational template-ahead rows do not fail). Never writes.
 *
 * Usage:
 *   bun scripts/backport-parity.ts [--project <co-name|path> ...]
 *                                  [--assets docs,agents,skills,scripts]
 *                                  [--json] [--strict]
 */

import { existsSync, readFileSync, readdirSync, statSync, type Dirent } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { listFleetProjects } from "./lib/fleet.ts";
import {
  PARITY_MIN_PROJECT_LINE_COVERAGE,
  compareSemver,
  evaluateDeliveryParity,
  frontmatterVersion,
  projectLineCoverage,
} from "./lib/delivery-parity.ts";
import { LOCAL_PATCH_RE } from "./helpers/local-patch-scan.ts";

const VERSION = "1.0.0";
const ROOT = resolve(import.meta.dir, "..");

export type ParityAsset = "docs" | "agents" | "skills" | "scripts";
export type ParityStatus = "in-sync" | "project-ahead" | "template-ahead" | "diverged";

export interface ParityRow {
  project: string;
  asset: ParityAsset;
  file: string;
  counterpart: string | null;
  status: ParityStatus;
  detail: string;
  label?: string;
}

export interface ParitySummary {
  inSync: number;
  projectAhead: number;
  templateAhead: number;
  diverged: number;
  unpaired: number;
}

export interface ProjectParityReport {
  project: string;
  variant: string | null;
  summary: ParitySummary;
  rows: ParityRow[];
}

export interface AssetComparison {
  status: ParityStatus;
  detail: string;
}

const ALL_ASSETS: ParityAsset[] = ["docs", "agents", "skills", "scripts"];
const SCRIPT_EXTENSIONS = new Set([".ts", ".mts", ".cts", ".mjs", ".cjs", ".js", ".json"]);
const SKIP_DIRS = new Set(["node_modules", ".git", ".venv", "venv", "__pycache__", "dist", "build", "coverage"]);

/** Classify a project-relative path into a backport parity asset class. */
export function parityAssetFor(relFile: string): ParityAsset | null {
  const rel = relFile.replace(/\\/g, "/");
  const segments = rel.split("/").filter(Boolean);
  if (segments.length === 0) return null;
  const base = segments[segments.length - 1];
  if (segments[0] === "skills") {
    if (!base.endsWith(".md") || base === "SKILLS.md") return null;
    return segments.length >= 3 ? "skills" : null;
  }
  if (segments[0] === "agents") {
    if (!base.endsWith(".md") || segments.length < 2) return null;
    return "agents";
  }
  if (segments[0] === "docs") {
    if (!base.endsWith(".md")) return null;
    // Context docs are governed by the ADR-0050 Part 3 commonization procedure.
    if (rel === "docs/context.md" || /^docs\/[^/]+\.context\.md$/.test(rel)) return null;
    // Lifecycle records are per-project evaluation snapshots, not backport docs.
    if (rel.startsWith("docs/lifecycle/")) return null;
    return "docs";
  }
  if (segments[0] === "scripts") {
    if (segments.length < 2) return null;
    if (base === "README.md" || base === "SCRIPTS.md") return null;
    const dot = base.lastIndexOf(".");
    if (dot < 0) return null;
    const ext = base.slice(dot).toLowerCase();
    return SCRIPT_EXTENSIONS.has(ext) ? "scripts" : null;
  }
  return null;
}

/** Extract `@version X.Y.Z` (or a JSON top-level `"version"`) from a script. */
export function scriptVersion(text: string): string | null {
  const header = text.match(/@version[ \t]+(\d+\.\d+\.\d+)/)?.[1];
  if (header) return header;
  return text.match(/"version"[ \t]*:[ \t]*"(\d+\.\d+\.\d+)"/)?.[1] ?? null;
}

/** Distinct LOCAL-PATCH ticket ids in a file's text (stable order). */
export function localPatchIds(text: string): string[] {
  const re = new RegExp(LOCAL_PATCH_RE.source, "g");
  const ids = new Set<string>();
  for (const m of text.matchAll(re)) ids.add(m[1]);
  return [...ids];
}

/** Compare a markdown asset (docs/agents/skills) project copy vs template copy. */
export function compareMarkdownAsset(projectText: string, templateText: string): AssetComparison {
  const findings = evaluateDeliveryParity({ path: "", projectText, templateText });
  if (findings.length > 0) {
    const detail = findings.map((f) => `${f.code}: ${f.detail}`).join("; ");
    if (findings.some((f) => f.code === "content-diverged")) {
      return { status: "diverged", detail };
    }
    // version-behind only — template copy lags the project source version.
    return { status: "project-ahead", detail };
  }

  const projectVersion = frontmatterVersion(projectText);
  const templateVersion = frontmatterVersion(templateText);
  if (projectVersion && templateVersion && compareSemver(templateVersion, projectVersion) > 0) {
    return {
      status: "template-ahead",
      detail: `template frontmatter version ${templateVersion} > project ${projectVersion}`,
    };
  }

  // Reverse containment: project is covered by the template, but the template
  // carries substantial content the project copy does not. Small canonical
  // template additions (e.g. Related Skills) stay above the threshold.
  const reverse = projectLineCoverage(templateText, projectText);
  if (reverse.ratio < PARITY_MIN_PROJECT_LINE_COVERAGE) {
    return {
      status: "template-ahead",
      detail: `template line coverage in project ${reverse.ratio.toFixed(3)} < ${PARITY_MIN_PROJECT_LINE_COVERAGE}`,
    };
  }

  return { status: "in-sync", detail: "content parity satisfied" };
}

/** Compare a script asset project copy vs template copy (hash-primary,
 *  @version-classified). */
export function compareScriptAsset(projectText: string, templateText: string): AssetComparison {
  if (projectText === templateText) return { status: "in-sync", detail: "byte-identical" };
  const projectVersion = scriptVersion(projectText);
  const templateVersion = scriptVersion(templateText);
  if (projectVersion && templateVersion) {
    const cmp = compareSemver(projectVersion, templateVersion);
    if (cmp > 0) {
      return { status: "project-ahead", detail: `project @${projectVersion} > template @${templateVersion}` };
    }
    if (cmp < 0) {
      return { status: "template-ahead", detail: `template @${templateVersion} > project @${projectVersion}` };
    }
    return { status: "diverged", detail: `equal @${projectVersion}, content differs` };
  }
  return { status: "diverged", detail: "content differs (no parseable @version)" };
}

/** Ordered effective-template counterpart candidates (variant L2 → common L1). */
export function templateCounterpartCandidates(relFile: string, variant: string | null): string[] {
  const rel = relFile.replace(/\\/g, "/");
  const roots: string[] = [];
  if (variant) roots.push(join("templates", variant));
  roots.push(join("templates", "common"));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const root of roots) {
    const candidate = join(root, rel).replace(/\\/g, "/");
    if (!seen.has(candidate)) {
      seen.add(candidate);
      out.push(candidate);
    }
  }
  return out;
}

/** Declared-fork allowlist entry (docs/templates/variant-shadow-allowlist.json). */
export interface VariantAllowlistEntry {
  path: string;
  variants: string[] | "*";
  class?: string;
}

/** True when `rel` is explicitly allowed to diverge for `variant`. */
export function isDeclaredVariantAllowlist(
  rel: string,
  variant: string | null,
  entries: readonly VariantAllowlistEntry[],
): boolean {
  if (!variant) return false;
  const normalized = rel.replace(/\\/g, "/");
  return entries.some(
    (e) => e.path === normalized && (e.variants === "*" || (Array.isArray(e.variants) && e.variants.includes(variant))),
  );
}

function loadVariantAllowlist(): VariantAllowlistEntry[] {
  const path = join(ROOT, "docs", "templates", "variant-shadow-allowlist.json");
  if (!existsSync(path)) return [];
  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8")) as { entries?: VariantAllowlistEntry[] };
    return Array.isArray(parsed.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
}

function resolveProjectVariant(projectDir: string): string | null {
  for (const marker of [
    join(projectDir, "template-version.txt"),
    join(projectDir, ".claude", "template-version.txt"),
  ]) {
    if (!existsSync(marker)) continue;
    try {
      const raw = readFileSync(marker, "utf-8")
        .match(/^variant=(.*)$/m)?.[1]
        ?.trim();
      if (raw) return raw;
    } catch {
      // fall through
    }
  }
  const name = basename(projectDir);
  return existsSync(join(ROOT, "templates", name)) ? name : null;
}

function walkAssetFiles(projectDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(join(dir, entry.name));
      } else if (entry.isFile()) {
        out.push(relative(projectDir, join(dir, entry.name)).replace(/\\/g, "/"));
      }
    }
  };
  for (const top of ["docs", "agents", "skills", "scripts"]) {
    const full = join(projectDir, top);
    if (existsSync(full) && statSync(full).isDirectory()) walk(full);
  }
  return out.sort();
}

function resolveCounterpart(rel: string, variant: string | null): string | null {
  for (const candidate of templateCounterpartCandidates(rel, variant)) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function emptySummary(): ParitySummary {
  return { inSync: 0, projectAhead: 0, templateAhead: 0, diverged: 0, unpaired: 0 };
}

export function scanProjectParity(
  projectRelPath: string,
  assets: readonly ParityAsset[] = ALL_ASSETS,
): ProjectParityReport {
  const projectDir = resolve(ROOT, projectRelPath);
  const variant = resolveProjectVariant(projectDir);
  const allowlist = loadVariantAllowlist();
  const summary = emptySummary();
  const rows: ParityRow[] = [];
  const projectName = basename(projectDir);

  for (const rel of walkAssetFiles(projectDir)) {
    const asset = parityAssetFor(rel);
    if (!asset || !assets.includes(asset)) continue;
    const counterpart = resolveCounterpart(rel, variant);
    if (!counterpart) {
      summary.unpaired++;
      continue;
    }
    let projectText: string;
    let templateText: string;
    try {
      projectText = readFileSync(join(projectDir, rel), "utf-8").replace(/\r\n/g, "\n");
      templateText = readFileSync(counterpart, "utf-8").replace(/\r\n/g, "\n");
    } catch {
      summary.unpaired++;
      continue;
    }
    const comparison =
      asset === "scripts"
        ? compareScriptAsset(projectText, templateText)
        : compareMarkdownAsset(projectText, templateText);
    if (comparison.status === "in-sync") {
      summary.inSync++;
      continue;
    }
    if (comparison.status === "project-ahead") summary.projectAhead++;
    else if (comparison.status === "template-ahead") summary.templateAhead++;
    else summary.diverged++;

    const patchIds = localPatchIds(projectText);
    let label: string | undefined;
    if (patchIds.length > 0) label = `local-patch (${patchIds.join(", ")})`;
    else if (isDeclaredVariantAllowlist(rel, variant, allowlist)) label = "declared-fork";

    rows.push({
      project: projectName,
      asset,
      file: rel,
      counterpart,
      status: comparison.status,
      detail: comparison.detail,
      ...(label ? { label } : {}),
    });
  }

  return { project: projectName, variant, summary, rows };
}

function isUnexplained(row: ParityRow): boolean {
  if (row.status !== "project-ahead" && row.status !== "diverged") return false;
  return !row.label || (!row.label.startsWith("local-patch") && row.label !== "declared-fork");
}

function parseArgs(argv: string[]): {
  projects: string[];
  assets: ParityAsset[];
  json: boolean;
  strict: boolean;
} {
  let projects: string[] = [];
  let assets: ParityAsset[] = [...ALL_ASSETS];
  let json = false;
  let strict = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") json = true;
    else if (arg === "--strict") strict = true;
    else if (arg === "--project") projects.push(argv[++i] ?? "");
    else if (arg === "--assets") {
      const requested = (argv[++i] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      for (const raw of requested) {
        if (!ALL_ASSETS.includes(raw as ParityAsset)) {
          console.error(`backport-parity: unknown asset '${raw}' (valid: ${ALL_ASSETS.join(", ")})`);
          process.exit(1);
        }
      }
      assets = requested as ParityAsset[];
    } else if (arg === "--help" || arg === "-h") {
      console.log(`backport-parity.ts v${VERSION} — read-only cross-asset backport parity validator.

Usage:
  bun scripts/backport-parity.ts [--project <co-name|path> ...]
                                 [--assets docs,agents,skills,scripts]
                                 [--json] [--strict]

Default projects: fleet membership via scripts/lib/fleet.ts. Default assets:
all four. Exits 0 report-only; --strict exits 1 when unexplained
project-ahead/diverged rows exist. Never writes.`);
      process.exit(0);
    } else if (arg.startsWith("--")) {
      console.error(`backport-parity: unknown option '${arg}' (try --help)`);
      process.exit(1);
    } else {
      projects.push(arg);
    }
  }
  return { projects, assets, json, strict };
}

function resolveProjects(requested: string[]): string[] {
  if (requested.length === 0) return listFleetProjects();
  return requested.map((p) => {
    if (p.includes("/") || p.includes("\\")) return p;
    return existsSync(join(ROOT, "Projects", p)) ? join("Projects", p) : p;
  });
}

function main(): void {
  const { projects, assets, json, strict } = parseArgs(process.argv.slice(2));
  const targets = resolveProjects(projects);
  if (targets.length === 0) {
    console.error("backport-parity: no projects found (fleet membership is empty and no --project given).");
    process.exit(strict ? 1 : 0);
  }
  const reports = targets.map((p) => scanProjectParity(p, assets));
  const totals = emptySummary();
  for (const report of reports) {
    totals.inSync += report.summary.inSync;
    totals.projectAhead += report.summary.projectAhead;
    totals.templateAhead += report.summary.templateAhead;
    totals.diverged += report.summary.diverged;
    totals.unpaired += report.summary.unpaired;
  }
  const unexplained = reports.flatMap((r) => r.rows.filter(isUnexplained));

  if (json) {
    console.log(JSON.stringify({ schemaVersion: 1, assets, totals, projects: reports }, null, 2));
  } else {
    console.log(`backport-parity v${VERSION} — assets: ${assets.join(", ")} · projects: ${reports.length}`);
    console.log("");
    console.log("Per-project summary:");
    for (const r of reports) {
      const s = r.summary;
      console.log(
        `  ${r.project.padEnd(24)} in-sync=${String(s.inSync).padEnd(4)} project-ahead=${String(s.projectAhead).padEnd(3)} template-ahead=${String(s.templateAhead).padEnd(3)} diverged=${String(s.diverged).padEnd(3)} unpaired=${String(s.unpaired).padEnd(3)}`,
      );
    }
    console.log("");
    console.log(
      `Totals: in-sync=${totals.inSync} project-ahead=${totals.projectAhead} template-ahead=${totals.templateAhead} diverged=${totals.diverged} unpaired=${totals.unpaired}`,
    );
    const rows = reports.flatMap((r) => r.rows);
    if (rows.length === 0) {
      console.log("[OK] no parity findings across the scanned assets.");
    } else {
      console.log(
        `[INFO] ${rows.length} parity row(s) (WARN-soak; --strict gates unexplained project-ahead/diverged):`,
      );
      for (const row of rows) {
        const label = row.label ? ` [${row.label}]` : "";
        console.log(
          `  [${row.status}] ${row.project} ${row.asset} ${row.file} ↔ ${row.counterpart ?? "—"} — ${row.detail}${label}`,
        );
      }
    }
    if (unexplained.length > 0 && !strict) {
      console.log(`  note: ${unexplained.length} unexplained row(s) would fail with --strict.`);
    }
  }

  if (strict && unexplained.length > 0) {
    console.error(`backport-parity: FAIL — ${unexplained.length} unexplained project-ahead/diverged row(s).`);
    process.exit(1);
  }
  process.exit(0);
}

if (import.meta.main) main();
