#!/usr/bin/env bun
/**
 * resync-audit.ts — Provenance audit of uncommitted content in Projects/co-*
 * (project-resync skill Step 0).
 * @version 1.15.0
 *
 * v1.15.0 (2026-12-23, same design): a template source is compared with
 *          templates/common only (no L0 root candidate); an unreliable
 *          variant.json aborts instead of being ignored.
 *
 * v1.14.0 (2026-12-23, design 2026-12-23-co-newbiz-variant-template-design §9.2): a template-source
 *          project (variant.json template_role "source") is compared with templates/common only.
 *
 * v1.13.0 (2026-12-06, keep disposition QA): delivery-manifest census reads
 *          use the shared schema parser; unsupported future schemas now reject
 *          rather than silently degrading to an empty tombstone/baseline census.
 *
 * v1.12.2 (2026-12-05, CodeQL js/regex-injection): the de-link corroboration no longer builds a
 *          RegExp from the memory-log path at all — it checks for the literal link text
 *          (`[date](file)` / `](file)`) with String.includes. v1.12.1's escaping was correct but
 *          CodeQL still flagged the construction (PR check "1 new alert"); a literal match removes
 *          the class and has identical semantics.
 *
 * v1.12.1 (2026-12-05, CodeQL js/regex-injection):
 *          the `pattern.kind === "date"` branch of the de-link corroboration regex now
 *          escapes `target` too (the non-date branch already did) — an unescaped
 *          memory-log relative path containing regex metacharacters could otherwise
 *          change the match semantics.
 *
 * v1.12.0 (2026-11-21, spec
 *          docs/designs/2026-11-21-co-utility-dedup-and-adoption-role-design.md §5.4):
 *          defensive adoption-only skip — the daily fleet scan is blinded to adoption
 *          projects by the adoption-time docs/fleet-membership.json exclusion row
 *          (adopt-project v1.8.0), but a row can be hand-removed; when the scan meets an
 *          adoption-only project anyway (project variant.json "consumption":
 *          "adoption-only"), it SKIPS with a one-line INFO log — never an error, never a
 *          write. The variant.json read is lazy and flag-present-only (absent file / absent
 *          key = zero behavior change for every normal fleet member).
 *
 * v1.11.0 (2026-11-18, T-20261118-004, spec
 *          docs/designs/2026-11-18-resync-audit-retention-prune-design.md):
 *          new RETENTION-PRUNE verdict — dev-sync's own memory-retention
 *          prune (former dev-sync step 3.8; now the weekly maintenance action
 *          `bun scripts/archive-memory.ts`) moves flat memory
 *          logs older than 7 days into the gitignored memory/archive/ and
 *          tombstones their memory/MEMORY.md rows in the same run, so the
 *          tracked memory/<date>.md surfaces in git status as a DELETION
 *          with its index row de-linked. That deletion used to land in the
 *          bare KEEP branch ("deleted in working tree — restore or commit"),
 *          forcing a human to re-confirm the pipeline's own settled action
 *          every cycle (the 2026-11-18 co-export/co-price landings: 3+
 *          adjudications each). classify()'s deleted-file ladder gains a
 *          corroborated branch: the verdict fires ONLY when (a) the deleted
 *          path matches the archive-memory selection shape MIRRORED from
 *          scripts/archive-memory.ts (flat memory/<name>.md, not MEMORY.md;
 *          date-named logs additionally outside the strict >7-day window —
 *          non-date logs corroborated by the rename destination
 *          memory/archive/<name> existing, the only post-deletion observable
 *          of the mtime rule) AND (b) the working-tree memory/MEMORY.md no
 *          longer links the deleted target (the in-tree corroboration).
 *          Every corroboration failure — still-linked index, in-window date,
 *          unknown shape, unreadable index — stays on the bare KEEP safety
 *          net, unchanged. archive-memory.ts itself is NOT modified (the
 *          selection rule is mirrored, not shared; the coupling point is
 *          documented in the design §5-R3).
 *
 * v1.10.0 (2026-11-18, T-20261117-010): merge-delivered files are never
 *          auto-discarded on content-equality. A file whose upgrade claim is
 *          a merge-delivery policy (MERGE_MANAGED / JSON_MERGE /
 *          SCHEMA_MERGE — e.g. .agents/mcp.json) is project-operated between
 *          waves: the wave delivers a UNION, so "upgrade re-delivers" — the
 *          STALE-RESIDUE justification — is false for it, and content
 *          equality with the template source can be the wave's own union
 *          output (the 2026-11-17 fleet sweep discarded co-game/co-hr/co-news
 *          .agents/mcp.json on that verdict while T-20261117-007 showed the
 *          TEMPLATE side was the stale one — the discarded union re-injected
 *          a retired graft server the project had hand-removed). classify()
 *          now consults mergeDeliveryPolicy() (resolveClaim-backed, exported
 *          for unit tests) and routes those files to PRESUME-STALE — human
 *          confirm before discard, never snapshotted as a discard candidate —
 *          for BOTH the content-equality and the corroborated-stale branches,
 *          in the modified and untracked paths alike. Non-merge verdicts are
 *          byte-for-byte unchanged (the guard is a pure additional branch).
 *
 * v1.9.0 (2026-11-08, spec
 *          docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md
 *          §3.2/§3.5, WP1): registered tenant-loop projects join the default
 *          audit set — gated on scopes.nightlyFleet (+ status active), enumerated
 *          EXCLUSIVELY through lib/fleet.ts listTenantLoopProjects() (never a
 *          readdir, never a name prefix; design §3.2 consumers rule).
 *          variantName() gains the §3.5 twin fix: a gateway tenant dir is named
 *          'project', so the basename heuristic yields null — when a path
 *          resolves to a registered tenant, the registry entry's variant field
 *          is authoritative; the basename heuristic remains the fallback.
 *
 * v1.8.0 (2026-11-07, spec
 *          docs/designs/2026-11-07-fleet-membership-ssot-design.md §5/§6.7,
 *          DEC-20261107-01): defaultProjects() derives the fleet through
 *          lib/fleet.ts listFleetProjects() — Projects/co-* minus the
 *          docs/fleet-membership.json exclusions (co-abap-plugin out, A1).
 *          Explicit --project naming an excluded member prints a one-line
 *          WARN and proceeds read-only (§6.7), in both the default and
 *          --final-state modes.
 *
 * v1.7.0 (2026-10-29, spec
 *          docs/designs/2026-10-29-delivery-bookkeeping-engine-design.md
 *          §3.B3, PR4): tombstone reappearance check + nightly-guard
 *          invocation contract.
 *          (a) TOMBSTONE-VIOLATION row — the delivery manifest's
 *          `tombstones` are diffed against the working tree EVERY run: a
 *          tombstoned path PRESENT on disk emits a TOMBSTONE-VIOLATION row
 *          (non-KEEP, state `tombstoned`; the basis carries recordedAt,
 *          templateVersion, and a reason snippet) regardless of git status,
 *          so a wave re-delivery or project re-application is caught
 *          deterministically even when the file is tracked-clean (the
 *          T-20261029-007 class — co-design workflows.md reappeared via a
 *          merge-carried delivery). The violation row overrides the
 *          ordinary modified/stale classification for that path; the
 *          tombstone census line gains a zero-inclusive
 *          `violation(s) present on disk` count.
 *          (b)+(c) Nightly tombstone-guard invocation contract
 *          (T-20261029-007): the 01:30 runner's per-path deletion-history
 *          scan MUST use `git log -m --diff-filter=D -- <path>` — a
 *          deletion carried by a MERGE commit is invisible to plain
 *          `--diff-filter=D` (validated by the fixture test
 *          tests/unit/resync-audit-tombstone.test.ts: a merge whose tree
 *          deletes a file with no standalone deletion commit finds 0 rows
 *          plain, 1 commit with `-m`). The live cron prompt is user-managed
 *          and lives OUTSIDE this repo — the runner should rely on THIS
 *          script's deterministic TOMBSTONE-VIOLATION row for
 *          manifest-tombstoned paths (manifest-based, no git-log
 *          semantics); the `log -m` form remains necessary only for retired
 *          paths with no manifest tombstone (template-departed
 *          retirements).
 *
 * v1.6.0 (2026-10-28, U-20261028-001 — spec
 *          docs/designs/2026-10-28-delivery-tombstone-ownership-design.md
 *          §4.3): tombstone census. The delivery manifest
 *          (.claude/last-upgrade-delivery.json) is read per project (its
 *          `tombstones` + `baselines` keys; both optional — v1-shaped or
 *          missing manifests degrade to a zero census). Deleted-in-working-
 *          tree rows of previously delivered paths align with the v1.3.0
 *          "deleted in working tree" row type:
 *          - a tombstoned path → KEEP "tombstoned deletion honored …"
 *            (the deletion intent was confirmed with --tombstone);
 *          - a delivered-baseline path without a tombstone → new verdict
 *            TOMBSTONE-UNCONFIRMED — the next wave re-delivers it
 *            (TOMBSTONED, ERROR); confirm with --tombstone or restore.
 *          Every project's report gains a `tombstone census` line (honored /
 *          unconfirmed counts, zero-inclusive) so the daily fleet report
 *          shows the census row for every project.
 *
 * v1.5.0 (2026-10-08, T-20261007-027): --final-state mode — a read-only fleet
 *          state table (project/branch/dirty/unpushed/open-PR/template-version)
 *          for every Projects/co-* repo; gh pr list against the parsed origin
 *          slug, upstream-aware unpushed count, template-version.txt parse.
 *
 * v1.4.0 (2026-10-05, T-20261004-019):
 *  - porcelain first-row fix: git()'s whole-output trim consumed the leading
 *    status space of the FIRST status row (" M p" → "M p"), shifting
 *    porcelainPath's slice(3) off by one — the path lost its first character
 *    (the "cripts/co-deck*" group key) and `git show HEAD:<truncated>` failed,
 *    misreporting a tracked-modified file as added-then-modified. The parser
 *    re-anchors on the status-cell shape (well-formed `XY ` at 3, shifted
 *    `X ` at 2; renames still null).
 *  - no-HEAD evidence disambiguated: an empty `git show` now cross-checks
 *    `git cat-file -e HEAD:<file>` — a genuine added-then-modified keeps its
 *    basis, a git-failure read reports "unresolvable → KEEP" instead of a
 *    false "no HEAD version" claim. Verdict stays conservative KEEP either way.
 *
 * v1.3.0 (2026-09-26, T-20260926-012 + T-20260926-020):
 *  - rename guard fixed: git status --porcelain emits ASCII "old -> new",
 *    not a unicode arrow — the old check never matched, so staged renames
 *    parsed as a phantom "old -> new" path, failed existsSync, and were
 *    mislabeled KEEP "deleted in working tree" (parsing extracted to the
 *    exported porcelainPath helper, unit-tested).
 *  - an intentionally emptied file can no longer corroborate STALE-RESIDUE
 *    on mtime alone: line-order agreement over zero non-empty lines is
 *    vacuous, so corroboratedStale now requires non-empty dirty content.
 *  - untracked-directory expansion skips VCS-ignored build/output dirs
 *    (node_modules, dist, build, coverage, ...) that would otherwise flood
 *    the report with thousands of LOCAL-WORK rows.
 *
 * v1.2.0 (2026-09-25, spec docs/designs/2026-09-25-verifier-platform-expansion-design.md
 *  site 6): TEMPLATE_DELIVERED_PREFIXES gains ".codex/" — .codex/** files in
 *  delivered projects now participate in the template-delivery comparison.
 *
 * Before any project sync pushes local work to GitHub, this tool answers the
 * diligence question: is each dirty/untracked file CURRENT work worth
 * committing, or STALE RESIDUE of an older upgrade that the next upgrade will
 * re-deliver fresh?
 *
 * Per project it:
 *   1. enumerates modified + untracked files (git status --porcelain),
 *   2. records each file's mtime (dated provenance),
 *   3. classifies template-delivered files by comparing the dirty content
 *      against the workspace source of truth:
 *        - dirty content == L0/L1/L2 source  → STALE-RESIDUE
 *          (an older sync wave; DISCARD + let upgrade re-deliver) — EXCEPT
 *          merge-delivered files (MERGE_MANAGED / JSON_MERGE /
 *          SCHEMA_MERGE claim, e.g. .agents/mcp.json): those are
 *          project-operated between waves and the wave delivers a union,
 *          so equality never auto-discards — PRESUME-STALE (T-20261117-010)
 *        - subset of a source (older-revision shape) → STALE-RESIDUE only
 *          with corroboration (project mtime older than source AND
 *          line-order agreement on the common lines); otherwise
 *          PRESUME-STALE — human confirm before discard (routes to
 *          commit-side review like LOCAL-WORK). Merge-delivered files
 *          never receive the corroborated STALE-RESIDUE verdict either.
 *        - divergent from HEAD and not equal to any source → LOCAL-WORK
 *          (candidate COMMIT; feeds the backport review)
 *        - unresolvable → KEEP (default-safe; human review)
 *   4. emits a markdown audit report (per-project verdict tables), with
 *      optional JSON and a local snapshot tarball of DISCARD candidates.
 *
 * This tool never modifies the working tree and never pushes. Verdicts are
 * advisory; the operator applies them only after review.
 *
 * Usage:
 *   bun scripts/resync-audit.ts [--project <path>]... [--json]
 *                               [--snapshot-dir <dir>] [--help]
 *
 * Options:
 *   --project <path>    project root to audit (repeatable; default: all
 *                       Projects/co-* directories)
 *   --json              print the report as JSON instead of markdown
 *   --snapshot-dir <d>  write a tarball of DISCARD-candidate files into <d>
 *                       (one tarball per project; local only)
 *
 * Exit codes: 0 (report produced), 1 (usage/setup error).
 *
 * @module resync-audit
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { exclusionNotice, listFleetProjects, listTenantLoopProjects, tenantForProjectPath } from "./lib/fleet.ts";
import {
  isTemplateSourceProject,
  templateSourceError,
  parseDeliveryManifest,
  resolveClaim,
  UnsupportedDeliveryManifestVersionError,
} from "./lib/upgrade-policy.ts";

const VERSION = "1.15.0";

interface FileRow {
  file: string;
  state: "modified" | "untracked" | "tombstoned";
  mtime: string;
  verdict:
    | "STALE-RESIDUE"
    | "PRESUME-STALE"
    | "LOCAL-WORK"
    | "KEEP"
    | "RETENTION-PRUNE"
    | "TOMBSTONE-UNCONFIRMED"
    | "TOMBSTONE-VIOLATION";
  basis: string;
}

/** Tombstone + baseline state read from one project's delivery manifest
 *  (U-20261028-001 D1). Both keys optional: v1-shaped manifests and missing
 *  manifests degrade to empty maps (a zero census, no guard rows). */
interface DeliveryTombstoneState {
  tombstones: Record<string, { recordedAt?: string; templateVersion?: string; reason?: string }>;
  baselines: Record<string, unknown>;
}

/** Exported for unit tests (tombstone census, U-20261028-001). */
export function loadDeliveryTombstoneState(projectPath: string): DeliveryTombstoneState {
  const empty: DeliveryTombstoneState = { tombstones: {}, baselines: {} };
  const manifestPath = join(projectPath, ".claude", "last-upgrade-delivery.json");
  if (!existsSync(manifestPath)) return empty;
  try {
    const manifest = parseDeliveryManifest(readFileSync(manifestPath, "utf-8"));
    return {
      tombstones: manifest.tombstones ?? {},
      baselines: manifest.baselines ?? {},
    };
  } catch (err) {
    if (err instanceof UnsupportedDeliveryManifestVersionError) throw err;
    return empty; // unparseable manifest — zero census, never a false violation
  }
}

/** Reason snippets longer than this are truncated in the violation basis. */
const TOMBSTONE_REASON_SNIPPET_MAX = 80;

/**
 * TOMBSTONE-VIOLATION rows (v1.7.0 — spec
 * docs/designs/2026-10-29-delivery-bookkeeping-engine-design.md §3.B3, PR4):
 * a tombstoned path that is PRESENT on disk is a violation regardless of its
 * git state — wave re-delivery or project re-application. Manifest-based and
 * deterministic every daily run; needs no git-log semantics, so it catches
 * reappearances that are tracked-clean (invisible to `git status`, the
 * T-20261029-007 class) as well as dirty/untracked ones. Exported for unit
 * tests.
 */
export function tombstoneViolations(projectPath: string, delivery: DeliveryTombstoneState): FileRow[] {
  const rows: FileRow[] = [];
  for (const [rel, t] of Object.entries(delivery.tombstones)) {
    const abs = join(projectPath, rel);
    if (!existsSync(abs)) continue;
    let mtime = "";
    try {
      mtime = statSync(abs).mtime.toISOString().slice(0, 10);
    } catch {
      /* vanished mid-audit — the next run re-flags */
    }
    const recorded = [`recorded ${t.recordedAt ?? "?"}`, t.templateVersion ? `template v${t.templateVersion}` : null]
      .filter(Boolean)
      .join(", ");
    const reason = t.reason
      ? ` — ${
          t.reason.length > TOMBSTONE_REASON_SNIPPET_MAX
            ? `${t.reason.slice(0, TOMBSTONE_REASON_SNIPPET_MAX)}…`
            : t.reason
        }`
      : "";
    rows.push({
      file: rel,
      state: "tombstoned",
      mtime,
      verdict: "TOMBSTONE-VIOLATION",
      basis: `tombstoned path is present on disk (${recorded}) — wave re-delivery or project re-application; adjudicate intent${reason}`,
    });
  }
  return rows.sort((a, b) => a.file.localeCompare(b.file));
}

/**
 * Violation rows override the ordinary classification for the same path — a
 * tombstoned reappearance must not read as STALE-RESIDUE/LOCAL-WORK (the
 * presence itself is the finding). Exactly one row per path. Exported for
 * unit tests.
 */
export function mergeViolationRows(porcelainRows: FileRow[], violations: FileRow[]): FileRow[] {
  const violating = new Set(violations.map((v) => v.file));
  return [...porcelainRows.filter((r) => !violating.has(r.file)), ...violations];
}

interface ProjectReport {
  project: string;
  branch: string;
  remote: string;
  dirtyCount: number;
  rows: FileRow[];
  groups: Array<{ group: string; verdict: string; files: string[]; note: string }>;
  tombstoneCensus: { honored: number; unconfirmed: number; violations: number };
}

function parseArgs(): { projects: string[]; json: boolean; snapshotDir?: string; help: boolean } {
  const args = process.argv.slice(2);
  const projects: string[] = [];
  let json = false;
  let snapshotDir: string | undefined;
  let help = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--help" || args[i] === "-h") help = true;
    else if (args[i] === "--json") json = true;
    else if (args[i] === "--final-state")
      continue; // consumed in main (T-20261007-027)
    else if (args[i] === "--snapshot-dir") snapshotDir = args[++i];
    else if (args[i] === "--project") projects.push(args[++i]);
    else projects.push(args[i]);
  }
  return { projects, json, snapshotDir, help };
}

function git(projectPath: string, args: string[]): string {
  const r = spawnSync("git", ["-C", projectPath, ...args], { encoding: "utf-8" });
  return (r.stdout ?? "").toString().trim();
}

/** Exit-status-only probe: empty stdout either way, so the status IS the answer. */
function gitOk(projectPath: string, args: string[]): boolean {
  const r = spawnSync("git", ["-C", projectPath, ...args], { encoding: "utf-8" });
  return r.status === 0;
}

function defaultProjects(): string[] {
  // Fleet membership SSOT (design docs/designs/2026-11-07-fleet-membership-ssot-design.md
  // §5, DEC-20261107-01): Projects/co-* minus the docs/fleet-membership.json
  // exclusions, derived exclusively through lib/fleet.ts (the sole membership
  // path — no co- prefix filter here).
  const fleet = listFleetProjects();
  // v1.9.0 (tenant-loop design §3.2): registered tenants (nightlyFleet+active,
  // already filtered by the helper) join the resync-wave default set through
  // the ONE sanctioned enumeration path — never a readdir, never a name prefix.
  const tenants = listTenantLoopProjects().map((t) => t.projectDir);
  return [...fleet, ...tenants].sort();
}

/** §6.7: an operator-named excluded member still gets full read-only results — with a one-line notice. */
function warnIfNotFleetMember(projects: string[]): void {
  for (const p of projects) {
    const notice = exclusionNotice(p);
    if (notice) console.warn(`⚠️  resync-audit: ${notice}`);
  }
}

/**
 * v1.12.0 (adoption-role design §5.4, defensive layer): true when the project's own
 * variant.json declares "consumption": "adoption-only". Lazy, flag-present-only read —
 * absent file / absent key / malformed manifest = false, so a normal fleet member performs
 * zero behavior change. The adoption-time exclusion row in docs/fleet-membership.json is
 * the primary blind; this is the backstop for a hand-removed row.
 */
function isAdoptionOnlyProject(projectPath: string): boolean {
  const p = join(projectPath, "variant.json");
  if (!existsSync(p)) return false;
  try {
    return JSON.parse(readFileSync(p, "utf-8"))?.consumption === "adoption-only";
  } catch {
    return false;
  }
}

/**
 * Variant name for a project path, if that variant exists.
 * v1.9.0 (tenant-loop design §3.5 twin fix): a gateway tenant dir is named
 * 'project', so the basename heuristic yields null — when the path resolves to
 * a registered tenant, the REGISTRY entry's variant field is authoritative
 * (the variant the tenant was scaffolded with); the basename heuristic remains
 * the fallback. A malformed tenant-loop registry throws (fail-closed, design
 * §6) — the same contract as exclusionNotice()'s fleet registry path.
 */
function isTemplateSource(projectPath: string, name: string): boolean {
  const file = join(projectPath, "variant.json");
  if (!existsSync(file)) return false;
  const text = readFileSync(file, "utf-8");
  const problem = templateSourceError(text, name);
  if (problem) throw new Error(`${file}: ${problem}`);
  return isTemplateSourceProject(JSON.parse(text.replace(/^\uFEFF/, "")), name);
}

function variantName(projectPath: string): string | null {
  const tenant = tenantForProjectPath(projectPath);
  const name = tenant ? tenant.variant : (projectPath.split(/[\\/]/).pop() ?? "");
  // A template source (variant.json template_role "source") is compared with
  // templates/common only while its template is being built.
  if (isTemplateSource(projectPath, name)) return null;
  if (tenant) return name;
  return existsSync(join("templates", name)) ? name : null;
}

/**
 * Candidate source-of-truth files for a given project-relative file.
 * A template-delivered file under skills/, .claude/, .gemini/, .agents/,
 * scripts/, agents/, docs/ mirrors a workspace path relative to a root:
 *   - L0 root (for workspace-level assets like skills/, scripts/, agents/)
 *   - templates/common (L1)
 *   - templates/<variant> (L2)
 */
function sourceCandidates(projectPath: string, relFile: string): string[] {
  const variant = variantName(projectPath);
  const tenantVariant = tenantForProjectPath(projectPath)?.variant;
  const source = isTemplateSource(projectPath, tenantVariant ?? projectPath.split(/[\\/]/).pop() ?? "");
  const candidates: string[] = [];
  for (const root of [source ? null : "", "templates/common", variant ? join("templates", variant) : null]) {
    if (root === null) continue;
    const candidate = root ? join(root, relFile) : relFile;
    if (existsSync(candidate)) candidates.push(candidate);
  }
  return candidates;
}

/** Prefixes whose files are considered template-delivered (sync waves). */
const TEMPLATE_DELIVERED_PREFIXES = [
  "skills/",
  ".claude/",
  ".gemini/",
  ".agents/",
  ".codex/",
  "scripts/",
  "agents/",
  "docs/constitution/",
  "docs/context.md",
];

/**
 * Directory names skipped during untracked-directory expansion. These are
 * VCS-ignored build/output/vendor trees that are routinely present but never
 * audit-worthy; without this list one untracked node_modules floods the
 * report with thousands of LOCAL-WORK rows.
 */
const SKIP_UNTRACKED_DIR_NAMES = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  ".turbo",
  ".next",
  ".nuxt",
  ".cache",
  ".venv",
  "venv",
  "__pycache__",
  "target",
  ".bun",
  ".pytest_cache",
  ".mypy_cache",
  "vendor",
]);

export function walkProjectDir(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  if (statSync(dir).isFile()) return [dir];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_UNTRACKED_DIR_NAMES.has(e.name)) continue;
      out.push(...walkProjectDir(full));
    } else out.push(full);
  }
  return out;
}

/**
 * Extract the project-relative path from one `git status --porcelain` line.
 * Rename rows (`R  old -> new`, including copies) carry a combined string
 * that is not a real path — they return null and the caller audits the
 * post-move file on a later pass (porcelain emits an ASCII "->", never a
 * unicode arrow).
 *
 * v1.4.0 (T-20261004-019): the git() helper trims WHOLE output, which consumes
 * the leading status space of the FIRST porcelain row (" M path" → "M path")
 * and shifted slice(3) off by one — the path lost its first character (the
 * "cripts/co-deck*" group key) and `git show HEAD:<truncated>` failed, so a
 * tracked-modified file was misreported as "added-then-modified". The parser
 * now re-anchors on the status-cell shape: well-formed `XY ` rows slice at 3,
 * a consumed-leading-space first row (`X `) slices at 2.
 */
export function porcelainPath(line: string): string | null {
  const wellFormed = /^[A-Z? !]{2} /.test(line);
  const lostLeadingSpace = /^[A-Z?!] /.test(line);
  if (!wellFormed && !lostLeadingSpace) return null;
  const relFile = (wellFormed ? line.slice(3) : line.slice(2)).trim();
  if (relFile.includes("->")) return null;
  return relFile.replace(/^"(.*)"$/, "$1");
}

function isTemplateDelivered(relFile: string): boolean {
  return TEMPLATE_DELIVERED_PREFIXES.some((p) => relFile.startsWith(p));
}

/**
 * Merge-delivery claim check (v1.10.0, T-20261117-010). Returns the claim's
 * policy name when the upgrade wave delivers this path through a
 * union/managed merge rather than a wholesale overwrite — MERGE_MANAGED
 * (MERGE/DOCS_MERGE pass), JSON_MERGE (TEMPLATE TREE SYNC union, e.g.
 * .agents/mcp.json), or SCHEMA_MERGE (workspace-schema leaf merge) — else
 * null. For these files the project's merge-block edits are authoritative
 * between waves: the STALE-RESIDUE justification "upgrade re-delivers" is
 * FALSE, and content equality with the template source can be the wave's own
 * union output rather than stale residue (the 2026-11-17 sweep discarded
 * co-game/co-hr/co-news .agents/mcp.json on that verdict while the template
 * side was the stale one — T-20261117-007). Exported for unit tests.
 */
export function mergeDeliveryPolicy(relFile: string, variant = ""): string | null {
  const { policy } = resolveClaim(relFile, variant);
  return policy === "MERGE_MANAGED" || policy === "JSON_MERGE" || policy === "SCHEMA_MERGE" ? policy : null;
}

/**
 * True when every line of `older` appears in `newer` (multiset containment) and
 * `newer` has extra lines — i.e. the project copy is an OLDER REVISION of the
 * current source (typical: a newer template added fields/sections).
 */
function isOlderRevision(older: string, newer: string): boolean {
  const a = older
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  const b = newer
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  if (b.length <= a.length) return false;
  const counts = new Map<string, number>();
  for (const l of b) counts.set(l, (counts.get(l) ?? 0) + 1);
  for (const l of a) {
    const c = counts.get(l) ?? 0;
    if (c === 0) return false;
    counts.set(l, c - 1);
  }
  return true;
}

/**
 * True when the non-empty lines of `sub` appear in `superStr` in the same
 * order (order-sensitive subsequence). Corroborates that a subset match is
 * genuinely an earlier revision rather than a deliberate reordering.
 */
export function linesInOrder(sub: string, superStr: string): boolean {
  const a = sub
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  const b = superStr
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  let i = 0;
  for (const line of b) {
    if (i < a.length && line === a[i]) i++;
  }
  return i === a.length;
}

/** True when `candidate`'s mtime is strictly older than `reference`'s. */
function mtimeOlder(candidate: string, reference: string): boolean {
  try {
    return statSync(candidate).mtimeMs < statSync(reference).mtimeMs;
  } catch {
    return false; // vanished mid-audit → no corroboration
  }
}

/**
 * Subset-only stale classification (isOlderRevision true but not equal).
 * Since v1.1.0, order-insensitive line containment alone no longer discards:
 * it misclassifies deliberate reorderings and legitimate deletions as "older
 * revision". STALE-RESIDUE requires corroborating evidence — project mtime
 * older than the source mtime AND line-order agreement on the common lines.
 * Without it → PRESUME-STALE: human confirm before discard; routes to the
 * commit-side review like LOCAL-WORK (never auto-discarded, never snapshotted
 * as a discard candidate).
 */
export function corroboratedStale(
  dirtyPath: string,
  src: string,
  dirty: string,
  srcContent: string,
): { verdict: "STALE-RESIDUE" | "PRESUME-STALE"; basis: string } {
  // An emptied file makes the order check vacuously true (zero non-empty
  // lines to match), which would let mtime alone corroborate STALE-RESIDUE
  // for a deliberately cleared/placeholder file — never auto-classify it
  // as discardable (T-20260926-020a).
  const dirtyNonEmpty = dirty.split("\n").some((l) => l.trim().length > 0);
  const orderOk = dirtyNonEmpty && linesInOrder(dirty, srcContent);
  const mtimeOk = mtimeOlder(dirtyPath, src);
  if (orderOk && mtimeOk) {
    const added = srcContent.split("\n").length - dirty.split("\n").length;
    return {
      verdict: "STALE-RESIDUE",
      basis: `older revision of ${src} corroborated (mtime older, line order matches; source adds ${added} line(s))`,
    };
  }
  const why = [
    dirtyNonEmpty ? null : "file is empty (order check vacuous)",
    orderOk ? null : "line order differs",
    mtimeOk ? null : "mtime newer",
  ]
    .filter(Boolean)
    .join(" + ");
  return {
    verdict: "PRESUME-STALE",
    basis: `subset of ${src} without corroboration (${why}) — human confirm before discard`,
  };
}

/**
 * Retention-prune corroboration (v1.11.0, T-20261118-004 — spec
 * docs/designs/2026-11-18-resync-audit-retention-prune-design.md).
 *
 * The former dev-sync step 3.8 (now the weekly maintenance action) runs
 * scripts/archive-memory.ts, which MOVES flat memory
 * logs older than 7 days into the gitignored memory/archive/ and tombstones
 * their memory/MEMORY.md rows in the same run. In variant projects the move
 * surfaces in git status as a deletion of the tracked log plus an index
 * de-link — the pipeline's own settled action, previously forced through
 * manual KEEP adjudication every cycle.
 *
 * The selection rule here is MIRRORED from scripts/archive-memory.ts (NOT
 * shared — archive-memory is template-delivered and out of scope; the
 * coupling point is design §5-R3):
 *   - selection shape: flat single-segment `memory/<name>.md`, `.md` suffix,
 *     name ≠ MEMORY.md (the prune explicitly skips the index);
 *   - window: date-named logs (`YYYY-MM-DD.md`) are dated by their filename,
 *     archived iff (today local midnight − fileDate)/86400000 > 7 — the same
 *     arithmetic, NaN-safety included; non-date logs key on mtime, which is
 *     unreadable post-deletion, so the only post-deletion observable of the
 *     same rule is the rename destination `memory/archive/<name>` existing;
 *   - corroboration: the working-tree memory/MEMORY.md exists, is readable,
 *     and no longer links the deleted target (date rows tombstone
 *     `[date](date.md)` → plain date; other links → `*(archived — local
 *     only)*`), mirroring tombstoneIndex's exact-flat-target link matching.
 *
 * Returns the RETENTION-PRUNE basis string when BOTH conditions hold, null
 * otherwise (fail-closed on every read failure — the bare KEEP safety net
 * is unchanged for genuinely unknown deletions). Exported for unit tests.
 */
export function retentionPrunePattern(relFile: string): { kind: "date"; date: string } | { kind: "flat" } | null {
  const m = relFile.match(/^memory\/([^/]+\.md)$/);
  if (!m) return null; // not a flat memory/ file (subdirs, archive/, other trees)
  const name = m[1]!;
  if (name === "MEMORY.md") return null; // the prune explicitly skips the index
  const dateMatch = name.match(/^(\d{4}-\d{2}-\d{2})\.md$/);
  if (dateMatch) return { kind: "date", date: dateMatch[1]! };
  return { kind: "flat" };
}

/** Mirrors archive-memory.ts's window arithmetic: strict >7 days from local midnight today. */
export function retentionWindowElapsed(date: string, now: Date = new Date()): boolean {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const fileDate = new Date(date);
  const diffDays = (today.getTime() - fileDate.getTime()) / (1000 * 3600 * 24);
  return diffDays > 7; // NaN-safe: an invalid date is never selected (same as archive-memory)
}

export function retentionPruneCorroborated(
  projectPath: string,
  relFile: string,
  now: Date = new Date(),
): string | null {
  const pattern = retentionPrunePattern(relFile);
  if (!pattern) return null;
  if (pattern.kind === "date") {
    if (!retentionWindowElapsed(pattern.date, now)) return null; // inside the retention window
  } else {
    // non-date log: mtime keyed the original selection — post-deletion the
    // only observable of the same rule is the prune's rename destination
    if (!existsSync(join(projectPath, "memory", "archive", relFile.slice("memory/".length)))) return null;
  }
  let index: string;
  try {
    index = readFileSync(join(projectPath, "memory", "MEMORY.md"), "utf-8");
  } catch {
    return null; // no readable in-tree index → no de-link corroboration → KEEP
  }
  const target = relFile.slice("memory/".length);
  // Literal match, not a RegExp: the link text is a fixed `[date](file)` / `](file)` sequence, and
  // building a pattern from the file path is what CodeQL flags as regex injection.
  const linkText = pattern.kind === "date" ? `[${pattern.date}](${target})` : `](${target})`;
  if (index.includes(linkText)) return null; // still linked → not corroborated → KEEP
  const what =
    pattern.kind === "date"
      ? `date log ${target} outside the 7-day retention window`
      : `memory log ${target} (archive copy present in memory/archive/)`;
  return `retention prune corroborated — ${what} and memory/MEMORY.md no longer links it — dev-sync's own settled action (archive-memory step 3.8); discard-safe (commit the deletion)`;
}

/**
 * Classify one dirty/untracked file. Exported for unit tests (v1.10.0,
 * T-20261117-010 merge-delivery guard pin) — the only impure dependency is
 * the git HEAD read, so tests drive it against a temp repo.
 */
export function classify(
  projectPath: string,
  relFile: string,
  state: "modified" | "untracked",
  delivery: DeliveryTombstoneState,
): FileRow {
  const abs = join(projectPath, relFile);
  let mtime = "";
  try {
    mtime = statSync(abs).mtime.toISOString().slice(0, 10);
  } catch {
    /* vanished mid-audit */
  }

  const row: FileRow = { file: relFile, state, mtime, verdict: "KEEP", basis: "default-safe: unresolvable → KEEP" };

  if (state === "modified") {
    const head = git(projectPath, ["show", `HEAD:${relFile}`]);
    if (!head) {
      // T-20261004-019: an empty `git show` is ambiguous — the object may be
      // genuinely absent (added-then-modified) OR the read may have failed
      // (transient git error, rev-parse hiccup). `cat-file -e` disambiguates
      // by exit status; both verdicts stay conservative KEEP, but the
      // evidence must not claim "no HEAD version" when one exists.
      const existsInHead = gitOk(projectPath, ["cat-file", "-e", `HEAD:${relFile}`]);
      row.basis = existsInHead
        ? "HEAD version exists but could not be read (git failure) — unresolvable → KEEP"
        : "modified with no HEAD version (added-then-modified) → KEEP";
      return row;
    }
    // T-20260912-030: a ` D` porcelain row means the file is deleted in the
    // working tree — readFileSync would throw ENOENT and zero out the whole
    // audit. Report it as a KEEP row (nothing on disk to classify).
    // U-20261028-001 (§4.3): when the delivery manifest proves the path was
    // previously delivered, the deletion becomes a tombstone-census row —
    // honored (KEEP) when a tombstone records the intent, otherwise an
    // unconfirmed candidate the next wave will refuse (TOMBSTONED, ERROR).
    if (!existsSync(abs)) {
      if (delivery.tombstones[relFile]) {
        const t = delivery.tombstones[relFile];
        row.verdict = "KEEP";
        row.basis = `tombstoned deletion honored (recorded ${t.recordedAt ?? "?"}${t.reason ? ` — ${t.reason}` : ""})`;
      } else if (delivery.baselines[relFile]) {
        row.verdict = "TOMBSTONE-UNCONFIRMED";
        row.basis =
          "deleted in working tree but previously delivered (no tombstone) — the next wave re-delivers (TOMBSTONED, ERROR); confirm with --tombstone or restore";
      } else {
        // v1.11.0 (T-20261118-004): dev-sync's own retention prune — the
        // selection shape/window AND the MEMORY.md de-link both corroborated.
        // Any corroboration failure (null) falls through to the bare KEEP.
        const prune = retentionPruneCorroborated(projectPath, relFile);
        if (prune) {
          row.verdict = "RETENTION-PRUNE";
          row.basis = prune;
        } else {
          row.verdict = "KEEP";
          row.basis = "deleted in working tree — no file content to audit; restore or commit the deletion";
        }
      }
      return row;
    }
    const dirty = readFileSync(abs, "utf-8").replace(/\r\n/g, "\n");
    if (dirty === head.replace(/\r\n/g, "\n")) {
      row.verdict = "STALE-RESIDUE";
      row.basis = "content equals HEAD (whitespace/EOL churn)";
      return row;
    }
    const sources = sourceCandidates(projectPath, relFile);
    if (isTemplateDelivered(relFile) && sources.length > 0) {
      // v1.10.0 (T-20261117-010): a merge-delivered file (union/managed-merge
      // claim) is project-operated between waves — content equality with the
      // template source is the wave's own union output as often as stale
      // residue, so it must never auto-discard. Both the equality and the
      // corroborated-stale branches route to PRESUME-STALE instead.
      const mergePolicy = mergeDeliveryPolicy(relFile, variantName(projectPath) ?? "");
      for (const src of sources) {
        const srcContent = readFileSync(src, "utf-8").replace(/\r\n/g, "\n");
        if (dirty === srcContent) {
          if (mergePolicy) {
            row.verdict = "PRESUME-STALE";
            row.basis = `content equals current template source (${src}) but the path is merge-delivered (${mergePolicy}) — union merge, project merge-block edits are authoritative between waves; human confirm before discard`;
          } else {
            row.verdict = "STALE-RESIDUE";
            row.basis = `content equals current template source (${src})`;
          }
          return row;
        }
        if (isOlderRevision(dirty, srcContent)) {
          const c = corroboratedStale(abs, src, dirty, srcContent);
          if (mergePolicy && c.verdict === "STALE-RESIDUE") {
            row.verdict = "PRESUME-STALE";
            row.basis = `${c.basis} — but the path is merge-delivered (${mergePolicy}) — union merge; human confirm before discard`;
          } else {
            row.verdict = c.verdict;
            row.basis = c.basis;
          }
          return row;
        }
      }
      row.verdict = "LOCAL-WORK";
      row.basis = `diverges from HEAD and ${sources.length} template source(s)`;
      return row;
    }
    row.verdict = "LOCAL-WORK";
    row.basis = "modified non-template file";
    return row;
  }

  // untracked
  if (isTemplateDelivered(relFile)) {
    const sources = sourceCandidates(projectPath, relFile);
    if (sources.length > 0) {
      const dirty = readFileSync(abs, "utf-8").replace(/\r\n/g, "\n");
      // v1.10.0 (T-20261117-010): same merge-delivery guard as the modified
      // branch — a wave-delivered union file is often untracked (delivered
      // after the last commit), and content equality still never auto-discards.
      const mergePolicy = mergeDeliveryPolicy(relFile, variantName(projectPath) ?? "");
      for (const src of sources) {
        const srcContent = readFileSync(src, "utf-8").replace(/\r\n/g, "\n");
        if (dirty === srcContent) {
          if (mergePolicy) {
            row.verdict = "PRESUME-STALE";
            row.basis = `untracked but equals current template source (${src}) — and the path is merge-delivered (${mergePolicy}) — union merge, project merge-block edits are authoritative between waves; human confirm before discard`;
          } else {
            row.verdict = "STALE-RESIDUE";
            row.basis = `untracked but equals current template source (${src})`;
          }
          return row;
        }
        if (isOlderRevision(dirty, srcContent)) {
          const c = corroboratedStale(abs, src, dirty, srcContent);
          if (mergePolicy && c.verdict === "STALE-RESIDUE") {
            row.verdict = "PRESUME-STALE";
            row.basis = `${c.basis} — but the path is merge-delivered (${mergePolicy}) — union merge; human confirm before discard`;
          } else {
            row.verdict = c.verdict;
            row.basis = c.basis;
          }
          return row;
        }
      }
      row.verdict = "LOCAL-WORK";
      row.basis = `untracked, diverges from ${sources.length} template source(s)`;
      return row;
    }
    row.verdict = "LOCAL-WORK";
    row.basis = "untracked template-area file with no source counterpart";
    return row;
  }
  row.verdict = "LOCAL-WORK";
  row.basis = "untracked non-template file";
  return row;
}

/** Collapse file rows into reviewable groups by top-level directory. */
function groupRows(rows: FileRow[]): ProjectReport["groups"] {
  const byGroup = new Map<string, FileRow[]>();
  for (const r of rows) {
    const parts = r.file.split("/");
    const group = parts.length > 1 ? `${parts[0]}/${parts[1] ?? ""}*` : r.file;
    if (!byGroup.has(group)) byGroup.set(group, []);
    byGroup.get(group)!.push(r);
  }
  return [...byGroup.entries()].map(([group, rs]) => {
    const verdicts = new Set(rs.map((r) => r.verdict));
    const verdict = verdicts.size === 1 ? [...verdicts][0] : "MIXED";
    const mtimes = rs
      .map((r) => r.mtime)
      .filter(Boolean)
      .sort();
    return {
      group,
      verdict,
      files: rs.map((r) => r.file),
      note: `${rs.length} file(s), dated ${mtimes[0] ?? "?"} → ${mtimes[mtimes.length - 1] ?? "?"}; ${verdict === "MIXED" ? "review individually" : rs[0].basis}`,
    };
  });
}

function snapshotDiscardables(projectPath: string, rows: FileRow[], snapshotDir: string): string | null {
  const discard = rows.filter((r) => r.verdict === "STALE-RESIDUE").map((r) => r.file);
  if (discard.length === 0) return null;
  const name = projectPath.split(/[\\/]/).pop() ?? "project";
  mkdirSync(snapshotDir, { recursive: true });
  const tarball = resolve(
    join(snapshotDir, `${name}-discard-snapshot-${new Date().toISOString().slice(0, 10)}.tar.gz`),
  );
  const listFile = tarball.replace(/\.tar\.gz$/, ".filelist");
  writeList(listFile, discard);
  const r = spawnSync("tar", ["-czf", tarball, "-C", projectPath, "-T", listFile], { encoding: "utf-8" });
  if (r.status !== 0) return null;
  return tarball;
}

function writeList(listFile: string, files: string[]): void {
  writeFileSync(listFile, files.join("\n"));
}

function markdownReport(reports: ProjectReport[]): string {
  const lines: string[] = [
    `# resync-audit report — ${new Date().toISOString().slice(0, 10)}`,
    "",
    `Verdicts: STALE-RESIDUE = discard (upgrade re-delivers) · PRESUME-STALE = human confirm before discard (subset match without mtime/order corroboration, or a merge-delivered file whose content equals the template source — union merge, project edits are authoritative between waves) · LOCAL-WORK = commit candidate · KEEP = default-safe · RETENTION-PRUNE = dev-sync's own memory-retention prune, corroborated by the de-linked memory/MEMORY.md index in the same tree (auto-discard-safe: commit the deletion) · TOMBSTONE-UNCONFIRMED = deleted delivered path without a recorded tombstone (the next wave refuses it, TOMBSTONED ERROR) · TOMBSTONE-VIOLATION = a tombstoned path is present on disk (wave re-delivery or project re-application) — adjudicate intent.`,
    "",
  ];
  for (const p of reports) {
    lines.push(`## ${p.project}`, "");
    lines.push(`- branch: \`${p.branch}\` · remote: \`${p.remote || "(none)"}\` · dirty files: ${p.dirtyCount}`, "");
    // U-20261028-001 (§4.3): the tombstone census row — present for EVERY
    // project, zero-inclusive, so the daily fleet report always carries it.
    // v1.7.0 (PR4, §3.B3): the census gains the violation count.
    lines.push(
      `- tombstone census: ${p.tombstoneCensus.honored} honored deletion(s) · ${p.tombstoneCensus.unconfirmed} unconfirmed candidate(s) · ${p.tombstoneCensus.violations} violation(s) present on disk`,
      "",
    );
    lines.push("| group | verdict | note |", "|---|---|---|");
    for (const g of p.groups) {
      lines.push(`| ${g.group} | ${g.verdict} | ${g.note} |`);
    }
    lines.push("");
    if (p.groups.some((g) => g.verdict === "MIXED")) {
      lines.push("### MIXED groups — per-file detail", "");
      lines.push("| file | state | mtime | verdict | basis |", "|---|---|---|---|---|");
      for (const g of p.groups) {
        if (g.verdict !== "MIXED") continue;
        for (const r of p.rows.filter((x) => g.files.includes(x.file))) {
          lines.push(`| ${r.file} | ${r.state} | ${r.mtime} | ${r.verdict} | ${r.basis} |`);
        }
      }
      lines.push("");
    }
  }
  return lines.join("\n");
}

export async function main(): Promise<void> {
  const { projects, json, snapshotDir, help } = parseArgs();
  if (help) {
    console.log(`resync-audit.ts v${VERSION} — provenance audit of uncommitted project content (project-resync Step 0).

Usage:
  bun scripts/resync-audit.ts [--project <path>]... [--json] [--snapshot-dir <dir>]
  bun scripts/resync-audit.ts --final-state          fleet dirty/unpushed/open-PR/template-version table

Default projects: all Projects/co-*. Never modifies the tree, never pushes.`);
    process.exit(0);
  }
  if (process.argv.includes("--final-state")) {
    // T-20261007-027: read-only fleet state table — per project, the four
    // numbers the resync decision needs (dirty files, unpushed commits, open
    // PRs on the current branch, delivered template version). Read-only: the
    // only subprocesses are git rev-list/status, gh pr list, and file reads.
    const targets0 = projects.length > 0 ? projects : defaultProjects();
    if (projects.length > 0) warnIfNotFleetMember(projects);
    console.log("| project | branch | dirty | unpushed | open PR | template-version |");
    console.log("|---|---|---|---|---|---|");
    for (const project of targets0.sort()) {
      if (!existsSync(join(project, ".git"))) continue;
      // v1.12.0 (adoption-role design §5.4): defensive skip — one INFO line, read-only, no error.
      if (isAdoptionOnlyProject(project)) {
        console.log(
          `ℹ️  resync-audit: ${project} is adoption-only (variant.json "consumption": "adoption-only") — skipped (design 2026-11-21-co-utility-dedup-and-adoption-role-design.md §5.4; its docs/fleet-membership.json exclusion row is missing)`,
        );
        continue;
      }
      const branch = git(project, ["rev-parse", "--abbrev-ref", "HEAD"]) || "?";
      const dirty = git(project, ["status", "--porcelain"]).split("\n").filter(Boolean).length;
      const unpushedRaw = git(project, ["rev-list", "--count", "@{upstream}..HEAD"]);
      const unpushed = /^\d+$/.test(unpushedRaw) ? unpushedRaw : "no upstream";
      const remoteUrl = git(project, ["remote", "get-url", "origin"]);
      let openPr = "(no remote)";
      const slug = remoteUrl.match(/[:/]([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?$/);
      if (slug) {
        const ghOut = spawnSync(
          "gh",
          ["pr", "list", "-R", `${slug[1]}/${slug[2]}`, "--head", branch, "--state", "open", "--json", "number"],
          { encoding: "utf-8" },
        );
        try {
          openPr = String((JSON.parse(ghOut.stdout || "[]") as Array<unknown>).length);
        } catch {
          openPr = "(gh n/a)";
        }
      }
      let tplVersion = "—";
      const tvPath = join(project, "template-version.txt");
      if (existsSync(tvPath)) {
        tplVersion =
          readFileSync(tvPath, "utf-8")
            .match(/^version=(.*)$/m)?.[1]
            ?.trim() || tplVersion;
      }
      console.log(`| ${project} | ${branch} | ${dirty} | ${unpushed} | ${openPr} | ${tplVersion} |`);
    }
    return;
  }
  const targets = projects.length > 0 ? projects : defaultProjects();
  if (projects.length > 0) warnIfNotFleetMember(projects);
  if (targets.length === 0) {
    console.error("resync-audit: no Projects/co-* directories found and no --project given.");
    process.exit(1);
  }

  const reports: ProjectReport[] = [];
  for (const project of targets) {
    if (!existsSync(join(project, ".git"))) {
      console.warn(`⚠️  resync-audit: ${project} is not a git repo — skipped.`);
      continue;
    }
    // v1.12.0 (adoption-role design §5.4): defensive adoption-only skip — one INFO line,
    // never an error, never a write (the fleet-membership exclusion row is the primary blind).
    if (isAdoptionOnlyProject(project)) {
      console.log(
        `ℹ️  resync-audit: ${project} is adoption-only (variant.json "consumption": "adoption-only") — skipped (design 2026-11-21-co-utility-dedup-and-adoption-role-design.md §5.4; its docs/fleet-membership.json exclusion row is missing)`,
      );
      continue;
    }
    const branch = git(project, ["rev-parse", "--abbrev-ref", "HEAD"]) || "?";
    const remoteRaw = git(project, ["remote", "get-url", "origin"]);
    const porcelain = git(project, ["status", "--porcelain"]);
    const delivery = loadDeliveryTombstoneState(project);
    const rows: FileRow[] = [];
    for (const line of porcelain.split("\n").filter(Boolean)) {
      const state = line.startsWith("??") ? "untracked" : "modified";
      const relFile = porcelainPath(line);
      if (relFile === null) continue; // renames ('R  old -> new'): audit post-move
      if (state === "untracked" && relFile.endsWith("/")) {
        // untracked directory: expand to its files
        for (const f of walkProjectDir(join(project, relFile))) {
          rows.push(classify(project, relative(project, f).split("\\").join("/"), "untracked", delivery));
        }
        continue;
      }
      rows.push(classify(project, relFile, state, delivery));
    }
    const porcelainCount = rows.length;
    // v1.7.0 (PR4, §3.B3): deterministic tombstone reappearance check — the
    // manifest tombstones are diffed against the working tree independent of
    // git status, so a tracked-clean re-delivery is caught too. Violation
    // rows override the ordinary classification for the same path.
    const violations = tombstoneViolations(project, delivery);
    const allRows = mergeViolationRows(rows, violations);
    const report: ProjectReport = {
      project,
      branch,
      remote: remoteRaw,
      dirtyCount: porcelainCount,
      rows: allRows,
      groups: groupRows(allRows),
      tombstoneCensus: {
        honored: allRows.filter((r) => r.verdict === "KEEP" && r.basis.startsWith("tombstoned deletion honored"))
          .length,
        unconfirmed: allRows.filter((r) => r.verdict === "TOMBSTONE-UNCONFIRMED").length,
        violations: violations.length,
      },
    };
    if (snapshotDir) {
      const tarball = snapshotDiscardables(project, rows, snapshotDir);
      if (tarball) console.log(`📦 DISCARD snapshot for ${project} → ${relative(process.cwd(), tarball)}`);
    }
    reports.push(report);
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
    console.error("❌ Fatal resync-audit error:", err);
    process.exit(1);
  });
}
