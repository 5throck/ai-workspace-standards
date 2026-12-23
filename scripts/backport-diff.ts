#!/usr/bin/env bun
/**
 * backport-diff.ts — multi-surface backport candidate differ for committed
 * Projects/co-* LOCAL-WORK (project-resync skill Step 2 support).
 * @version 1.5.0
 *
 * v1.5.0 (2026-12-23, design 2026-12-23-co-newbiz-variant-template-design §9.2):
 *         a template source (variant.json template_role "source") is compared
 *         with templates/common only; an unreliable variant.json aborts.
 *
 * v1.4.0 (2026-12-16, fleet-backport-commonization follow-up):
 *         - non-context `docs/**` files join their own `docs` surface (previously
 *           fell into `other`, hiding docs backport candidates);
 *         - base ergonomics: `--base auto` is now the default. It resolves the
 *           project's last template-upgrade boundary (`template-version.txt`'s
 *           `version=`/`variant=` history via `git log -G`), falling back to
 *           `HEAD~1` then `HEAD` in a single-commit/template-less repo. Explicit
 *           `--base <commit>` is unchanged. The resolved base + source are
 *           reported in the report header and JSON row (`baseSource`).
 *
 * v1.3.0 (2026-11-08, spec
 *         docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md §3.5,
 *         WP1): tenant-loop project paths join the differ. Default sets gain
 *         registered tenants with nightlyFleet AND backportReview scopes,
 *         enumerated exclusively through lib/fleet.ts
 *         listTenantLoopProjects() (never a readdir, design §3.2). The real
 *         gap the design corrects: variantName() derived the variant from the
 *         directory basename under templates/ — a gateway tenant dir is named
 *         'project', so the lookup yielded null and variant-keyed comparisons
 *         silently skipped. When a path resolves to a registered tenant, the
 *         REGISTRY entry's variant field is authoritative; the basename
 *         heuristic remains the fallback. Explicit --project naming a tenant
 *         with scopes.backportReview=false still gets full read-only results —
 *         with a one-line WARN (the §6.7 twin, §3.5).
 *
 * v1.2.0 (2026-11-07, spec
 *         docs/designs/2026-11-07-fleet-membership-ssot-design.md §5/§6.7,
 *         DEC-20261107-01): defaultProjects() derives the fleet through
 *         lib/fleet.ts listFleetProjects() — Projects/co-* minus the
 *         docs/fleet-membership.json exclusions (co-abap-plugin out,
 *         A2). Explicit --project naming an excluded member prints a
 *         one-line WARN and proceeds read-only (§6.7).
 *
 * v1.0.2 (2026-09-25, ADR-0088 W2): the .hermes platform mirror joins the
 *         skills-classification regex (five-mirror parity).
 *
 * Supports the Step 2 human backport review: after a project's LOCAL-WORK is
 * committed (Step 1), this tool diffs the committed range over the project's
 * files and maps each changed file to its best-matching template source per
 * the 5-surface method. The resulting candidate table feeds the Step 2
 * judgment report (promoted / stays-project / discarded-stale) — this tool
 * never promotes anything itself.
 *
 * Read-only sibling of resync-audit.ts and evidence-backport-scan.ts:
 * it NEVER writes into templates/, Projects/, or anywhere else.
 *
 * Surfaces (docs/designs/2026-08-28-project-template-backport-design.md,
 * §Method — the 5-surface definition plus the docs follow-up):
 *   1. skills   — project skills/<name>/ vs template skills/
 *   2. scripts  — project core scripts vs L0/L1/L2 canonical
 *   3. helpers  — project scripts/helpers/* vs templates/common/scripts/helpers/
 *   4. context  — docs/<variant>.context.md, docs/context.md, instruction files
 *   5. agents   — name-level roster comparison
 *   6. docs     — non-context docs/** (designs, guides, schemas) vs template docs
 * Anything else is surface "other" (engagement content — stays-project).
 *
 * Counterpart resolution is nearest delivery source first: variant L2
 * (templates/co-<x>/) → common L1 (templates/common/) → L0 workspace root.
 *
 * Divergence direction (base content vs HEAD content vs counterpart):
 *   - project-ahead   — project moved, counterpart still equals base content
 *                       (project work awaiting promotion)
 *   - template-ahead  — project file equals base while the counterpart moved
 *   - both-changed    — project and counterpart both moved (compare by hand)
 *   - in-sync         — HEAD content already equals the counterpart
 *                       (already promoted; no action)
 *   - project-only    — no source counterpart exists (new file; prime
 *                       backport candidate)
 *
 * Usage:
 *   bun scripts/backport-diff.ts --project <co-name>
 *                                [--surfaces all|skills|scripts|helpers|context|agents|docs]
 *                                [--base <commit|auto>] [--json] [--help]
 *
 * Options:
 *   --project <p>    project name (co-<x>) or path (repeatable; default: all
 *                    Projects/co-* directories)
 *   --surfaces <s>   comma-separated surface filter (default: all, which
 *                    includes "other")
 *   --base <rev>     diff base (default: auto — resolves the last commit that
 *                    changed template-version.txt's version/variant lines, then
 *                    falls back to HEAD~1 / HEAD; pass an explicit commit for a
 *                    fixed pre-window revision)
 *   --json           print the report as JSON instead of markdown
 *
 * Exit codes: 0 (report produced, incl. "no local work"), 1 (usage/setup error).
 *
 * Design of record: docs/designs/2026-08-28-project-template-backport-design.md §Method
 * Safety: report-only per ADR-0031 Principle 5 — drift reporting is the
 * sanctioned direction; automated sibling/template sync is forbidden.
 *
 * v1.1.0 (2026-10-28, design
 *         docs/designs/2026-10-28-instruction-ownership-backport-hardening-design.md
 *         D5): region-aware verdict column — every row gains additive
 *         `ownership` + `verdict` fields (markdown: two columns). Verdict
 *         semantics (design §5.1, refined per review dispatch):
 *           NO_ACTION      — direction in-sync (already promoted / engagement).
 *           REDELIVER      — the next wave owns the delta: I1 engine-zone
 *                            template-vocabulary staleness, agents-R1
 *                            template-defined frontmatter, agents-R3
 *                            template-ahead bodies; the row names the wave's
 *                            expected disposition.
 *           PORT_CANDIDATE — project-ahead/project-only deltas whose content
 *                            is project-authored: project-asset surfaces
 *                            (skills/scripts/helpers/other), agents-R3
 *                            evolved bodies, and authored I3 free-form spans
 *                            in the five instruction files (the D4 port
 *                            backlog feed — land them template-side inside a
 *                            managed zone or skeleton-registry section per
 *                            the adjudicated-port procedure).
 *           ADJUDICATE     — port-or-keep decisions: I2 VARIANT-* project
 *                            state, I3 deltas without cleanly authored
 *                            content, both-changed rows, and ADAPTED I1
 *                            spans (project-authored content inside an
 *                            engine-zone span — the D2 census gates that
 *                            replace, so the wave cannot cleanly own it).
 *         The five instruction files (AGENTS.md/CLAUDE.md/GEMINI.md/CODEX.md/
 *         HERMES.md) join the context surface (D5 — previously only
 *         CLAUDE.md). Ownership reuses the landed D1 taxonomy
 *         (lib/upgrade-policy scanInstructionRegions) and the D2 authored-line
 *         predicate (spanCarriesProjectAuthoredLines over the head-vs-
 *         counterpart delta minus base-vocabulary lines) — no duplicated
 *         region logic. Lifecycle-block (agents-R2) deltas are project state
 *         and never verdict rows.
 *
 * @module backport-diff
 */

import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";
import {
  INSTRUCTION_FILE_RELS,
  templateSourceError,
  isTemplateSourceProject,
  scanInstructionRegions,
  spanCarriesProjectAuthoredLines,
} from "./lib/upgrade-policy.ts";
import {
  exclusionNotice,
  listFleetProjects,
  listTenantLoopProjects,
  tenantForProjectPath,
  type TenantLoopTenant,
} from "./lib/fleet.ts";

const VERSION = "1.5.0";

type Surface = "skills" | "scripts" | "helpers" | "context" | "agents" | "docs" | "other";
export type BaseSource = "explicit" | "template-version" | "head-parent" | "head";
type Direction = "project-ahead" | "template-ahead" | "both-changed" | "in-sync" | "project-only";

/** D5 region-aware verdicts (design §5.1). */
export type BackportVerdict = "PORT_CANDIDATE" | "REDELIVER" | "ADJUDICATE" | "NO_ACTION";

/** D5 ownership labels. Instruction files carry the D1 kinds (I1/I2/I3, with
 *  the region name); agents/ carries the tombstone-design R-model
 *  (agents-R1 frontmatter / agents-R3 body / agents-R2 lifecycle — the
 *  lifecycle never deltas into a row); every other surface is project-asset
 *  material. */
export type Ownership = string;

interface DiffRow {
  file: string;
  surface: Surface;
  counterpart: string | null;
  direction: Direction;
  added: number;
  removed: number;
  note?: string;
  /** v1.1.0 (D5, additive): where the delta sits in the D1/R ownership model. */
  ownership: Ownership;
  /** v1.1.0 (D5, additive): the region-aware verdict. */
  verdict: BackportVerdict;
}

interface ProjectReport {
  project: string;
  variant: string | null;
  branch: string;
  base: string;
  baseSource: BaseSource;
  changedFiles: number;
  rows: DiffRow[];
}

// ---------------------------------------------------------------------------
// CLI plumbing
// ---------------------------------------------------------------------------

const SURFACES: Surface[] = ["skills", "scripts", "helpers", "context", "agents", "docs", "other"];

function parseArgs(): {
  projects: string[];
  surfaces: Set<Surface>;
  base?: string;
  json: boolean;
  help: boolean;
} {
  const args = process.argv.slice(2);
  const projects: string[] = [];
  let surfaces: Set<Surface> | null = null;
  let base: string | undefined;
  let json = false;
  let help = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--help" || args[i] === "-h") help = true;
    else if (args[i] === "--json") json = true;
    else if (args[i] === "--base") base = args[++i];
    else if (args[i] === "--surfaces") {
      surfaces = new Set<Surface>();
      for (const raw of (args[++i] ?? "").split(",")) {
        const s = raw.trim() as Surface;
        if (!SURFACES.includes(s)) {
          console.error(`backport-diff: unknown surface '${raw}' (valid: ${SURFACES.join(", ")})`);
          process.exit(1);
        }
        surfaces.add(s);
      }
    } else if (args[i] === "--project") projects.push(args[++i]);
    else projects.push(args[i]);
  }
  return { projects, surfaces: surfaces ?? new Set<Surface>(SURFACES), base, json, help };
}

function git(projectPath: string, args: string[]): string {
  const r = spawnSync("git", ["-C", projectPath, ...args], { encoding: "utf-8" });
  return (r.stdout ?? "").toString().trim();
}

/** Content of `relFile` at `rev`, or null when the file does not exist there. */
function gitShow(projectPath: string, rev: string, relFile: string): string | null {
  const r = spawnSync("git", ["-C", projectPath, "show", `${rev}:${relFile}`], { encoding: "utf-8" });
  if (r.status !== 0) return null;
  return (r.stdout ?? "").toString().replace(/\r\n/g, "\n");
}

function defaultProjects(): string[] {
  // Fleet membership SSOT (design docs/designs/2026-11-07-fleet-membership-ssot-design.md
  // §5, DEC-20261107-01): Projects/co-* minus the docs/fleet-membership.json
  // exclusions, derived exclusively through lib/fleet.ts (the sole membership
  // path — no co- prefix filter here).
  const fleet = listFleetProjects();
  // v1.3.0 (tenant-loop design §3.2/§3.5): registered tenants join the default
  // set ONLY through lib/fleet.ts listTenantLoopProjects() (nightlyFleet+active
  // already filtered there), narrowed to backportReview for this review-battery
  // tool. Never a readdir, never a name prefix.
  const tenants = listTenantLoopProjects()
    .filter((t) => t.scopes.backportReview)
    .map((t) => t.projectDir);
  return [...fleet, ...tenants].sort();
}

/** Accept both a bare co-<x> name and a path; default to the whole fleet. */
function resolveProjects(requested: string[]): string[] {
  if (requested.length === 0) return defaultProjects();
  const resolved = requested.map((p) => {
    if (p.includes("/") || p.includes("\\")) return p;
    const underProjects = join("Projects", p);
    return existsSync(underProjects) ? underProjects : p;
  });
  // §6.7: an operator-named excluded member still gets full read-only results — with a one-line notice.
  for (const p of resolved) {
    const notice = exclusionNotice(p);
    if (notice) console.warn(`⚠️  backport-diff: ${notice}`);
  }
  // v1.3.0 (§3.5): an operator-named tenant with backportReview=false still
  // gets full read-only results — with a one-line WARN (the §6.7 twin).
  for (const p of resolved) {
    const tenant = tenantOrNull(p);
    if (tenant && !tenant.scopes.backportReview) {
      console.warn(
        `⚠️  backport-diff: ${tenant.id} has scopes.backportReview=false (.pipeline-state/tenant-loop-registry.json) — proceeding read-only`,
      );
    }
  }
  return resolved;
}

/** Tenant row for a path (realpath prefix match), or null. A malformed
 * tenant-loop registry THROWS from lib/fleet.ts (fail-closed, design §6) —
 * the same contract as exclusionNotice()'s fleet registry path above. */
function tenantOrNull(projectPath: string): TenantLoopTenant | null {
  return tenantForProjectPath(projectPath);
}

/**
 * Variant name for a project path, if that variant exists.
 * v1.3.0 (tenant-loop design §3.5): a gateway tenant's project dir is named
 * 'project', so the basename heuristic yields null and variant-keyed
 * comparisons silently skipped. When the path resolves to a registered
 * tenant, the REGISTRY entry's variant field is authoritative (it is the
 * variant the tenant was scaffolded with); the basename heuristic remains the
 * fallback for fleet/other paths. Exported for unit tests.
 */
export function variantName(projectPath: string): string | null {
  const tenant = tenantOrNull(projectPath);
  if (isTemplateSource(projectPath)) return null;
  if (tenant) return tenant.variant;
  const base = projectPath.split(/[\\/]/).pop() ?? "";
  return existsSync(join("templates", base)) ? base : null;
}

/**
 * True while the project is the source of a template that is being built (design
 * §9.2). Throws when variant.json cannot say so reliably.
 */
export function isTemplateSource(projectPath: string): boolean {
  const file = join(projectPath, "variant.json");
  if (!existsSync(file)) return false;
  const text = readFileSync(file, "utf-8");
  const name = tenantOrNull(projectPath)?.variant ?? projectPath.split(/[\\/]/).filter(Boolean).pop() ?? "";
  const problem = templateSourceError(text, name);
  if (problem) throw new Error(`${file}: ${problem}`);
  return isTemplateSourceProject(JSON.parse(text.replace(/^\uFEFF/, "")), name);
}

// ---------------------------------------------------------------------------
// 5-surface mapping (exported for unit tests)
// ---------------------------------------------------------------------------

/** Surface classification of a project-relative file (5-surface method). */
export function surfaceFor(relFile: string): Surface {
  if (relFile.startsWith("skills/")) return "skills";
  // Platform skill mirrors (.claude/.gemini/.agents/.codex/.hermes) carry the same
  // skill content — count them toward the skills surface (template-delivered
  // prefixes per resync-audit.ts).
  if (/^\.(?:claude|gemini|agents|codex|hermes)\/skills\//.test(relFile)) return "skills";
  if (relFile.startsWith("scripts/helpers/")) return "helpers";
  if (relFile.startsWith("scripts/")) return "scripts";
  if (relFile.startsWith("agents/")) return "agents";
  // D5: the five instruction files join the context surface (previously only
  // CLAUDE.md — AGENTS/GEMINI/CODEX/HERMES .md were backport-invisible "other").
  if (relFile === "docs/context.md" || /^docs\/[^/]+\.context\.md$/.test(relFile)) {
    return "context";
  }
  if ((INSTRUCTION_FILE_RELS as readonly string[]).includes(relFile)) return "context";
  // v1.4.0: non-context docs get their own surface instead of falling into
  // "other" (which the skill's verdict treats as engagement/stays-project).
  if (relFile.startsWith("docs/")) return "docs";
  return "other";
}

/**
 * Ordered source-surface candidates for a project-relative file, nearest
 * delivery source first (variant L2 → common L1 → L0 root). Context docs
 * additionally map docs/context.md to the variant's <variant>.context.md.
 */
export function counterpartCandidates(relFile: string, variant: string | null, commonOnly = false): string[] {
  const roots: string[] = [];
  if (variant && !commonOnly) roots.push(join("templates", variant));
  roots.push(join("templates", "common"));
  if (!commonOnly) roots.push(""); // L0 workspace root
  const candidates: string[] = [];
  const push = (rel: string) => {
    for (const root of roots) {
      // Normalize to forward slashes: on Windows join() emits backslashes and
      // the emitted candidates must match the POSIX-style paths used by git
      // output and the report (T-20260922-001 follow-up, Windows CI failure).
      const candidate = root ? join(root, rel).replace(/\\/g, "/") : rel;
      if (!candidates.includes(candidate)) candidates.push(candidate);
    }
  };
  if (relFile === "docs/context.md" && variant) {
    push(["docs", `${variant}.context.md`].join("/"));
  }
  push(relFile);
  return candidates;
}

function resolveCounterpart(relFile: string, variant: string | null, commonOnly: boolean): string | null {
  for (const candidate of counterpartCandidates(relFile, variant, commonOnly)) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Divergence direction from the three content snapshots (any may be null:
 * base/head absent means deleted in the range; counterpart absent means a
 * project-only file).
 */
export function directionFor(
  baseContent: string | null,
  headContent: string | null,
  counterpartContent: string | null,
): Direction {
  if (headContent === null) return "project-ahead"; // deleted in the range
  if (counterpartContent === null) return "project-only";
  if (headContent === counterpartContent) return "in-sync";
  if (baseContent !== null && counterpartContent === baseContent) return "project-ahead";
  if (baseContent !== null && headContent === baseContent) return "template-ahead";
  return "both-changed";
}

// ---------------------------------------------------------------------------
// D5 region-aware ownership + verdict (design §5.1 — exported for unit tests)
// ---------------------------------------------------------------------------

const lineSet = (content: string | null): Set<string> =>
  new Set(
    (content ?? "")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l !== ""),
  );

/** Lines of `head` (trimmed, non-blank) the counterpart does not contain, minus
 *  lines the delivered base already carried (stale template vocabulary is the
 *  wave's material, not project authorship). */
export function projectAuthoredDelta(
  headContent: string | null,
  counterpartContent: string | null,
  baseContent: string | null,
): string[] {
  if (headContent === null) return [];
  const counter = lineSet(counterpartContent);
  const base = lineSet(baseContent);
  return headContent
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !counter.has(l) && !base.has(l));
}

/** Ownership label for one changed file (D5). Instruction files: the D1 region
 *  kind + name of the region holding the first project-authored delta line
 *  (`I3` when no authored line exists — the delta is counterpart-vocabulary
 *  drift). agents/: the tombstone-design R-model (lifecycle deltas are project
 *  state and excluded; frontmatter → agents-R1, body → agents-R3). Everything
 *  else: `project-asset`. */
export function ownershipFor(
  relFile: string,
  headContent: string | null,
  counterpartContent: string | null,
  baseContent: string | null,
): Ownership {
  if ((INSTRUCTION_FILE_RELS as readonly string[]).includes(relFile)) {
    const authored = projectAuthoredDelta(headContent, counterpartContent, baseContent);
    if (authored.length === 0 || headContent === null) return "I3";
    const regions = scanInstructionRegions(headContent, relFile);
    const lines = headContent.split("\n");
    for (const line of authored) {
      const idx = lines.findIndex((l) => l.trim() === line);
      const region = regions.find((r) => idx >= r.start && idx < r.end);
      if (region && region.kind !== "I3") return `${region.kind}:${region.name}`;
      if (region) return "I3";
    }
    return "I3";
  }
  if (relFile.startsWith("agents/") && relFile.endsWith(".md")) {
    const authored = projectAuthoredDelta(headContent, counterpartContent, baseContent);
    if (authored.length === 0 || headContent === null) return "agents-R3";
    const counter = lineSet(counterpartContent);
    const fmMatch = headContent.match(/^---\n([\s\S]*?)\n---/);
    const fmLines = new Set((fmMatch?.[1] ?? "").split("\n").map((l) => l.trim()));
    // R2 (lifecycle block) deltas are project state — exclude from ownership.
    const lifecycleLines = new Set(
      (fmMatch?.[1] ?? "")
        .split("\n")
        .filter((l) => /^lifecycle:/.test(l.trim()) || /^\s{2}/.test(l))
        .map((l) => l.trim()),
    );
    for (const line of authored) {
      if (lifecycleLines.has(line)) continue;
      if (fmLines.has(line) || /^\w+:/.test(line)) return "agents-R1";
      void counter;
      return "agents-R3";
    }
    return "agents-R2";
  }
  return "project-asset";
}

/** D5 verdict (design §5.1, refined per review dispatch — see module header):
 *  the delta authorship splits the I1/agents-R1 REDELIVER arm so an ADAPTED
 *  engine-zone span adjudicates (the D2 census gates its replace) while
 *  template-vocabulary staleness re-delivers. */
export function verdictFor(direction: Direction, ownership: Ownership, authoredDelta: boolean): BackportVerdict {
  if (direction === "in-sync") return "NO_ACTION";
  if (ownership === "I1" || ownership.startsWith("I1:") || ownership === "agents-R1") {
    return authoredDelta ? "ADJUDICATE" : "REDELIVER";
  }
  const promotableDirection = direction === "project-ahead" || direction === "project-only";
  if (promotableDirection && (ownership === "project-asset" || ownership === "agents-R3")) {
    return "PORT_CANDIDATE";
  }
  if (promotableDirection && ownership === "I3" && authoredDelta) {
    return "PORT_CANDIDATE";
  }
  return "ADJUDICATE";
}

// ---------------------------------------------------------------------------
// Base resolution (v1.4.0 — exported pure picker for unit tests)
// ---------------------------------------------------------------------------

export interface AutoBaseInput {
  /** Latest commit whose diff touched template-version.txt's version/variant lines. */
  lastTemplateVersionCommit: string | null;
  /** Current HEAD commit sha (fallback when no upgrade boundary is known). */
  head: string;
  /** HEAD's parent sha, when the repo has more than one commit. */
  headParent: string | null;
}

/** Pick the automatic diff base: the last template-upgrade boundary when one
 *  exists (post-upgrade local work only), else HEAD~1, else HEAD (single-commit
 *  repo — empty range, never an unresolved-base error). */
export function chooseAutoBase(input: AutoBaseInput): { base: string; source: BaseSource } {
  if (input.lastTemplateVersionCommit) {
    return { base: input.lastTemplateVersionCommit, source: "template-version" };
  }
  if (input.headParent) return { base: input.headParent, source: "head-parent" };
  return { base: input.head, source: "head" };
}

/** Resolve a requested base (`"auto"`/undefined = per-project auto) against the
 *  project's git history. Returns the commit/rev plus its source label. */
function resolveBase(projectPath: string, requested: string | undefined): { base: string; source: BaseSource } {
  if (requested && requested !== "auto") {
    const verify = spawnSync("git", ["-C", projectPath, "rev-parse", "--verify", `${requested}^{commit}`], {
      encoding: "utf-8",
    });
    if (verify.status !== 0) {
      console.error(
        `❌ backport-diff: base '${requested}' does not resolve in ${projectPath} — pass a valid --base <commit> or use --base auto.`,
      );
      process.exit(1);
    }
    return { base: requested, source: "explicit" };
  }
  const head = git(projectPath, ["rev-parse", "HEAD"]);
  if (!head) {
    console.error(`❌ backport-diff: ${projectPath} has no HEAD commit — cannot resolve --base auto.`);
    process.exit(1);
  }
  const parent = git(projectPath, ["rev-parse", "--verify", "HEAD~1^{commit}"]);
  // Only real version/variant changes mark the upgrade boundary; the workspace
  // sync commits that rewrite `upgraded=<timestamp>` must not become the base.
  const lastTemplateVersionCommit =
    git(projectPath, ["log", "-1", "--format=%H", "-G", "^(version|variant)=", "--", "template-version.txt"]) || null;
  const picked = chooseAutoBase({
    lastTemplateVersionCommit,
    head,
    headParent: parent || null,
  });
  return picked;
}

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

const DIRECTION_LEGEND =
  "Directions: project-ahead = project work awaiting promotion · template-ahead = counterpart moved alone · " +
  "both-changed = compare by hand · in-sync = already promoted · project-only = new file (prime backport candidate).";

function markdownReport(reports: ProjectReport[]): string {
  const lines: string[] = [
    `# backport-diff report — ${new Date().toISOString().slice(0, 10)}`,
    "",
    "Multi-surface candidate table for the Step 2 backport review",
    "(docs/designs/2026-08-28-project-template-backport-design.md). Read-only:",
    "the human judgment promotes — this tool never writes (ADR-0031 Principle 5).",
    DIRECTION_LEGEND,
    "Verdicts (design §5.1): PORT_CANDIDATE = project-authored work awaiting the port-or-keep promotion · " +
      "REDELIVER = the next wave owns it · ADJUDICATE = port-or-keep decision (I2/I3/adapted-I1 — D4 backlog) · " +
      "NO_ACTION = in-sync.",
    "",
  ];
  for (const p of reports) {
    lines.push(
      `## ${p.project} (${p.base}..HEAD)`,
      "",
      `- branch: \`${p.branch}\` · variant: \`${p.variant ?? "(none)"}\` · base-source: \`${p.baseSource}\` · changed files: ${p.changedFiles}`,
      "",
    );
    if (p.rows.length === 0) {
      lines.push("No files matching the requested surfaces in this range.", "");
      continue;
    }
    lines.push(
      "| path | surface | source counterpart | direction | ownership | verdict | +added | -removed | note |",
      "|---|---|---|---|---|---|---|---|---|",
    );
    for (const r of p.rows) {
      lines.push(
        `| ${r.file} | ${r.surface} | ${r.counterpart ?? "—"} | ${r.direction} | ${r.ownership} | ${r.verdict} | ${r.added} | ${r.removed} | ${r.note ?? "—"} |`,
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

function numstat(projectPath: string, base: string, relFile: string): [number, number] {
  const out = git(projectPath, ["diff", "--numstat", `${base}..HEAD`, "--", relFile]);
  const first = out.split("\n")[0] ?? "";
  const [a, b] = first.split("\t");
  const added = Number.parseInt(a ?? "-", 10);
  const removed = Number.parseInt(b ?? "-", 10);
  return [Number.isNaN(added) ? 0 : added, Number.isNaN(removed) ? 0 : removed];
}

export async function main(): Promise<void> {
  const { projects, surfaces, base, json, help } = parseArgs();
  if (help) {
    console.log(`backport-diff.ts v${VERSION} — multi-surface backport candidate differ (project-resync Step 2 support).

Usage:
  bun scripts/backport-diff.ts --project <co-name> [--surfaces all|skills|scripts|helpers|context|agents|docs] [--base <commit|auto>] [--json]

Default projects: all Projects/co-*. Default base: auto (per project: last
template-version.txt version/variant change, then HEAD~1, then HEAD; pass an
explicit --base <commit> for a fixed pre-window revision). v1.1.0 rows carry
the additive region-aware ownership + verdict columns (design
2026-10-28-instruction-ownership-backport-hardening D5). Read-only — never
writes.`);
    process.exit(0);
  }
  const targets = resolveProjects(projects);
  if (targets.length === 0) {
    console.error("backport-diff: no Projects/co-* directories found and no --project given.");
    process.exit(1);
  }

  const reports: ProjectReport[] = [];
  for (const project of targets) {
    if (!existsSync(join(project, ".git"))) {
      console.warn(`⚠️  backport-diff: ${project} is not a git repo — skipped.`);
      continue;
    }
    const { base: resolvedBase, source: baseSource } = resolveBase(project, base);
    const variant = variantName(project);
    const commonOnly = isTemplateSource(project);
    const branch = git(project, ["rev-parse", "--abbrev-ref", "HEAD"]) || "?";
    const changed = git(project, ["diff", "--name-only", `${resolvedBase}..HEAD`])
      .split("\n")
      .filter(Boolean);
    if (changed.length === 0) {
      console.log(
        `backport-diff: ${project} — no local work in ${resolvedBase}..HEAD (base-source: ${baseSource}; nothing to diff).`,
      );
      continue;
    }
    const rows: DiffRow[] = [];
    for (const relFile of changed) {
      const surface = surfaceFor(relFile);
      if (!surfaces.has(surface)) continue;
      const counterpart = resolveCounterpart(relFile, variant, commonOnly);
      const baseContent = gitShow(project, resolvedBase, relFile);
      const headContent = gitShow(project, "HEAD", relFile);
      const counterpartContent =
        counterpart && existsSync(counterpart) ? readFileSync(counterpart, "utf-8").replace(/\r\n/g, "\n") : null;
      const [added, removed] = numstat(project, resolvedBase, relFile);
      const direction = directionFor(baseContent, headContent, counterpartContent);
      const ownership = ownershipFor(relFile, headContent, counterpartContent, baseContent);
      const authored = projectAuthoredDelta(headContent, counterpartContent, baseContent).length > 0;
      rows.push({
        file: relFile,
        surface,
        counterpart: counterpart ? relative(process.cwd(), counterpart) : null,
        direction,
        added,
        removed,
        note: headContent === null ? "deleted in range" : undefined,
        ownership,
        verdict: verdictFor(direction, ownership, authored),
      });
    }
    reports.push({ project, variant, branch, base: resolvedBase, baseSource, changedFiles: changed.length, rows });
  }

  if (reports.length === 0) {
    console.log("backport-diff: no local work across the requested project(s).");
    process.exit(0);
  }
  if (json) {
    console.log(JSON.stringify(reports, null, 2));
  } else {
    console.log(markdownReport(reports));
  }
  process.exit(0);
}

if (import.meta.main) {
  main().catch((err) => {
    console.error("❌ Fatal backport-diff error:", err);
    process.exit(1);
  });
}
