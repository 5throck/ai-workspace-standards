#!/usr/bin/env bun
/**
 * Lifecycle Sync Audit Script
 *
 * Detects version drift between lifecycle management artifacts.
 * Check A: scripts/*.ts @version comment vs scripts/SCRIPTS.md registry version
 * Check B: scripts/SCRIPTS.md vs templates/common/scripts/SCRIPTS.md version entries
 * Check C: skills/<name>/SKILL.md vs templates/common/skills/<name>/SKILL.md content
 *          (normalized through the shared scrub so only REAL drift reports)
 * Check E: docs/lifecycle/skills/<name>.md Version/Owner vs SKILL.md frontmatter
 * Check F: agent tier surfaces — the frontmatter tier declaration in each
 *          agents/<name>.md is the anchor; L1 stubs, AGENTS.md rosters, and
 *          lifecycle records must agree with it
 * Check H: docs/lifecycle/scripts/<name>.md Version vs the current version of
 *          scripts/<name>.ts (same source Check A uses: the SCRIPTS.md row the
 *          @version header is validated against); plus a coverage arm —
 *          versioned scripts with no record are one aggregated WARNING (v1.15.0)
 * Check I: .claude/settings.json hook drift (v1.20.0) — within-event
 *          exact-duplicate (matcher, command) pairs and per-event entry counts
 *          exceeding templates/common/.claude/settings.json, WARN-first
 *
 * Usage:
 *   bun scripts/lifecycle-sync-audit.ts
 *   bun scripts/lifecycle-sync-audit.ts --json
 *   bun scripts/lifecycle-sync-audit.ts --fix
 *
 * v1.26.0 (2026-12-07, design docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md
 *          §17.3 / §20 row 20): Check X's INTENTIONAL_CROSS_REFS gains
 *          `orca-dispatch:upgrade-project` — the L1-delivered orca-dispatch.ts
 *          carries the design-mandated exit-2 refusal string naming the
 *          workspace-root `upgrade-project.ts` remedy for a checkout without an
 *          `orca_routes` block. String mention only (the hint never executes the
 *          L0-only upgrade engine; a project receives the routes when the fleet
 *          checkout runs that upgrade). Detection semantics unchanged.
 *
 * v1.25.0 (2026-12-06, design docs/designs/2026-12-06-country-asset-drift-gate-design.md):
 *          Check X's INTENTIONAL_CROSS_REFS gains `audit:audit-country-assets` — the
 *          new country-scoped asset / profile drift gate lives in audit.ts behind an
 *          existsSync guard on BOTH the L0-only auditor and the fleet root `Projects/`,
 *          so a delivered copy in an L1 template or L3 project never executes it (the
 *          script does not exist there and there is no fleet to scan). Same
 *          existsSync-guarded cross-ref class as audit:check-upgrade-coverage.
 *          Detection semantics unchanged.
 *
 * v1.22.0 (2026-11-16, T-20261114-009 item 4 — spec
 *          docs/designs/2026-11-16-governance-batch-design.md): Check I consumes the
 *          governance-hook presence arm (lib/hook-dedupe.ts v1.3.0) — missing and
 *          matcher-mismatch findings report at ERROR level.
 *
 * @version 1.27.2
 * v1.27.2 (2026-12-18, T-20261218-003): Check V resolves a script_manifest.local
 *          path with nested subdirectories by trying its scripts/-stripped
 *          relative path before basename, so co-work's nested registry keys
 *          (hwp/hwp-adapter.ts, office/lib/commands.ts) match their declarations.
 * v1.27.1 (2026-12-14, T-20261214-002): Check X's INTENTIONAL_CROSS_REFS gains
 *          `dev-sync:sync-skills-to-l2` — the new pre/post-convergence shadow
 *          heal steps (3.89c, 4.62b) invokes the L0-only L1→L2 healer behind an
 *          existsSync guard on both `templates/` and the script itself, so a
 *          delivered copy in an L1 template or L3 project skips cleanly (same
 *          existsSync-guarded class as dev-sync:sync-skill-registries).
 *          Data-only allowlist addition; detection semantics unchanged.
 * v1.27.0 (2026-12-07, T-20261005-022 — spec
 *          docs/designs/2026-12-07-stable-operational-readiness-design.md): Check X
 *          INTENTIONAL_CROSS_REFS gains the three L0-only references the L1-delivered
 *          validate-variant-readiness.ts carries by contract — upgrade-project,
 *          validate-variant-claims, fleet-script-parity. The readiness profile is a
 *          workspace-root operation; every command-backed row is existsSync-guarded
 *          (hasWorkspaceScript) and SKIPs in an L1/project context, so the delivered
 *          copy never executes an absent L0 script.
 * v1.24.2 (2026-12-05, CodeQL js/incomplete-sanitization): the registry-row version
 *          regex now escapes all regex metacharacters in registryVersion, not just dots.
 * v1.24.1 (2026-12-02, U-20261201-002 — spec
 *          docs/designs/2026-12-02-root-dependency-free-audit-chain-design.md):
 *          replaced js-yaml with the shared dependency-free loadYamlSubset
 *          engine (scripts/helpers/pm-md-parser.ts) so audit.ts's spawned
 *          lifecycle-sync-audit, agent-lifecycle-audit, and skill-lifecycle-audit
 *          gates run with only the root package.json installed.
 * v1.24.0 (2026-11-29, T-20261129-028 — spec
 *          docs/designs/2026-11-29-ticket-store-root-resolution-design.md):
 *          Check X's INTENTIONAL_CROSS_REFS gains `dev-sync:ticket` and
 *          `ticket-drift:ticket` — the 3.87/3.88 gate fix strings (wording-only
 *          surface, this train's landing) legitimately instruct the operator to
 *          run the L0-only workspace-root ticket CLI's mirror-store subcommand
 *          from L1-delivered copies; same string-mention class as
 *          audit:validate-ticket-doc-commands (the hint never executes the
 *          script, and the CLI is exactly the surface the guidance is supposed
 *          to name). No scan semantics changed.
 * v1.23.0 (2026-11-27, T-20261127-006 — spec
 *          docs/designs/2026-11-27-version-advance-lane-coverage-design.md §4.2):
 *          new Check J — template version-advance bump discipline. J1 (ERROR):
 *          a tracked templates/** file whose version token (skills/agents
 *          frontmatter version, script @version, docs inline footer) did NOT
 *          advance while its stamp-stripped content DID change — makes the S1
 *          bump-first process rule mechanical; guards exempt first-time files,
 *          deletions, stamp-only edits (strip-normalized equality), and
 *          versionless files. J2 (WARN): templates/** changed without a
 *          templates/VERSION advance — release pending, message names the
 *          change-class mapping (feat → minor, fix/docs → patch) and
 *          tag-template.ts. Reads only the worktree-vs-HEAD delta, so it is
 *          silent on fresh checkouts/CI and active in the landing window;
 *          L0-only arm (L1 contexts self-skip without templates/). Pure
 *          decision core exported for unit tests (extractTemplateVersionToken,
 *          stripStampLines, evaluateVersionAdvance). Auto-bump rejected per the
 *          agent-mechanical-date-bump doctrine.
 * v1.21.0 (2026-11-06, DEC-20261106-03): Check B skips L0+L2 (variant-scoped) registry rows.
 * v1.20.1 (2026-10-31, design docs/designs/2026-10-31-graft-trail-migration-design.md
 *          R2.5/R2.6 annotation, U-20261031-009): Check I docstring annotation only —
 *          arm-(b) findings whose excess commands reference graft-era helpers are
 *          EXPECTED standing WARNs on pre-migration roots (the L0 surface flip is
 *          deliberately deferred to each root's own `trail init` visit); no check
 *          behavior change.
 * v1.20.0 (2026-10-31, spec
 *          docs/designs/2026-10-31-template-security-hardening-design.md R2.6
 *          arm 2, U-20261031-008): new Check I — hook drift in
 *          .claude/settings.json. Parses `hooks` from the workspace/project
 *          settings file and WARNs when an event carries (a) an
 *          exact-duplicate (matcher, command) pair, or (b) an entry count
 *          exceeding templates/common/.claude/settings.json's count for that
 *          event (arm (b) skipped where the template file is absent — L1
 *          context). Targets variant-side accumulation: graft install appends
 *          hook entries and the upgrade JSON_MERGE pass did not dedupe
 *          (co-consult / co-deck 5-SessionStart). Dedup/drift semantics are
 *          shared with the upgrade path via lib/hook-dedupe.ts; dedup is
 *          WITHIN-EVENT only (the cross-event pairs — SessionStart vs
 *          WorktreeCreate `git config core.hooksPath`, PostToolUse vs
 *          TeammateIdle post-write-lifecycle-check — are intentional and never
 *          flagged). WARN-first per ADR-0055. Runs in both L0 and L1 contexts.
 * v1.19.0 (2026-10-26, ADR-0102 / T-20261026-018, design
 *          docs/designs/2026-10-26-model-registry-platform-coverage-design.md
 *          §7 row 2 + user ruling 2): the frontmatter comparison accepts the
 *          scalar `tier: <high|medium|low>` form AND the legacy per-platform
 *          block (uniform → WARNING "legacy tier block" + compare its uniform
 *          value; mixed → WARNING, parity skipped — no value is picked). The
 *          anchor is the agent file itself: schema `agent_tiers` is REMOVED
 *          (user ruling 2 — a root-roster remnant that is meaningless in
 *          delivered projects), so (a) L0 frontmatter is self-consistency
 *          (enum validity), (b) L1 stubs compare to their L0 counterpart's
 *          tier, and (c)/(d) roster rows and lifecycle records compare to the
 *          frontmatter tier. The "5 platforms"/"Declare all N platforms"
 *          completeness arm and wording are retired (no per-platform lines
 *          exist under ADR-0102). All other checks untouched.
 *
 * v1.18.0 (2026-10-11, T-20261011-014 landing): 'upgrade-project:helpers/write-scripts-snapshot' joins
 *          INTENTIONAL_CROSS_REFS — upgrade-project's post-upgrade snapshot regeneration (U-20261006-001
 *          wave) spawns the L0-only helper behind an existsSync guard, the same sanctioned shape as
 *          'audit:upgrade-project' (v1.5.0) and 'dev-sync:propagate-to-templates' (v1.6.0).
 *
 * v1.17.1 (2026-10-02): INTENTIONAL_CROSS_REFS gains audit:validate-ticket-doc-commands and
 *          audit:sync-variant-settings — both existsSync-guarded L0-only spawns in audit.ts
 *          (T-20261002-008/-011).
 * @last_updated 2026-09-25
 * v1.17.0 (registry-policy-completeness batch W5, spec
 *          docs/designs/2026-09-25-registry-policy-completeness-design.md R5.6):
 *          INTENTIONAL_CROSS_REFS gains 'dev-sync:sync-skill-registries' (L1
 *          dev-sync Step 4.63 references the L0-only registry sync behind an
 *          isWorkspaceRoot + existsSync double guard) and
 *          'validate-templates:sync-skill-registries' (the L1 VA-08 fix hint
 *          names the L0-only remediation command in a string).
 * v1.16.0 (T-20260924-001, spec
 *          docs/designs/2026-09-25-propagation-engine-batch-design.md R21):
 *          Check B gains a projection arm — imports the mirror generator's
 *          pure builder, regenerates the expected registry span for
 *          templates/common/scripts/SCRIPTS.md, and byte-compares it with the
 *          file's actual span. Out-of-band hand edits between syncs now fail
 *          loudly with `bun scripts/generate-scripts-mirror.ts` as the fix
 *          hint (the generator itself is dev-sync Step 2.6). The import is
 *          existsSync-guarded: the generator is L0-only, so the L1 copy of
 *          this audit skips the arm where the generator is absent. Check B's
 *          existing version and file-existence checks are retained as
 *          defense in depth.
 * v1.15.0 (T-20260917-004): Check H gains a coverage arm — versioned scripts
 *          (carrying a `// @version` header) with no docs/lifecycle/scripts/
 *          record are now reported as one aggregated WARNING (records stay
 *          opt-in; SCRIPTS.md remains the lifecycle SSOT). Motivation:
 *          project-review finding #10 — Check H could not flag a significant
 *          new lib without a record, so record gaps were invisible by
 *          construction.
 *          (spec: docs/designs/2026-09-17-governance-backlog-batch-design.md)
 * v1.14.0: New Check H — script lifecycle record version gate. For every
 *          docs/lifecycle/scripts/<name>.md record whose subject script
 *          resolves (exact scripts/<name>.ts, then an unambiguous SCRIPTS.md
 *          basename match for sub-path rows like lib/error-handling.ts), the
 *          declared Version must equal the script's current SCRIPTS.md
 *          version (the same source Check A validates @version headers
 *          against): mismatch = ERROR, missing Version field = WARNING
 *          (Check E's missing-field semantics). Records are opt-in — a
 *          script with no record is not reported (SCRIPTS.md remains the
 *          script lifecycle SSOT), and a record with no resolvable script
 *          version source is not this check's concern. Motivation: the 3
 *          script records carry phase-history narrative SCRIPTS.md rows do
 *          not, and their versions had silently lapsed
 *          (2026-09-15 project review M6; PM adjudication: GATE, not retire).
 *          (spec: docs/designs/2026-09-16-lifecycle-gate-and-pm-role-completion-design.md)
 * v1.13.0: Check E no longer stays fully silent on records without a Version
 *          field — when the SKILL.md frontmatter declares one, the missing
 *          record field is a WARNING with a backfill hint (the two
 *          variant-ization records sat stale in exactly this blind spot; both
 *          backfilled in the same batch). Absence stays advisory for records
 *          predating the convention.
 *          (spec: docs/reports/2026-09-15-project-review-template-fleet.md H9)
 * v1.12.0: New Check G — .githooks ↔ templates/common/.githooks mirror parity
 *          (presence-on-both-sides + CRLF-normalized byte equality), replacing
 *          audit.ts's long-suppressed S-03 check. The suppressed gap had
 *          produced real drift: an L1-only REBASE_BYPASS_SECRET_SCAN escape
 *          hatch and diverged commit-msg wording/comments, both remediated in
 *          this batch.
 *          (spec: docs/designs/2026-09-15-governance-deadweight-cleanup-design.md)
 * v1.11.0: Check F extended beyond tier to agent metadata dimensions found
 *          unvalidated by the 2026-09-15 sweep: (e) frontmatter status vs
 *          lifecycle record Current Phase (production→active strict, other
 *          phase vocabularies warn), and (f) record Last Updated must not
 *          lag frontmatter last_updated — the "record never refreshed after
 *          the agent changed" class that hid the PM tier drift.
 *          (spec: docs/designs/2026-09-15-agent-metadata-drift-check-design.md)
 * v1.10.0: New Check F — agent tier drift detection. agent_tiers in
 *          docs/workspace-schema.json is the SSOT (the agent-model-gate hook
 *          consumes it at runtime); Check F compares L0 frontmatter tier
 *          blocks (5 platforms, uniform), L1 common-template agent tier
 *          blocks (SSOT match when the agent is registered; completeness and
 *          uniformity otherwise — the L1 stub wins new-project.ts's stub
 *          merge), AGENTS.md roster Tier cells (§1 and §4.1), and lifecycle
 *          record **Tier** fields against it. Detection-only, error-level
 *          (spec: docs/designs/2026-09-15-agent-tier-drift-check-design.md).
 * v1.9.0: Check D now parses intentional-duplicate markers through the shared
 *          parser (helpers/markers.ts parseIntentionalDuplicateLine — complete
 *          one-line comment + workspace standards §<digits> grammar,
 *          T-20260912-029) instead of a looser inline regex, so prose that
 *          merely MENTIONS the marker syntax no longer pollutes the
 *          informational registry (4 phantom entries → the 2 real markers).
 *          Registry mapping: source = parsed source (fallback: parsed name),
 *          reason = parsed reason (fallback: parsed name). Workspace-wide
 *          walk, all exclusions, and the informational severity are unchanged.
 * v1.8.0: Check C now normalizes L0 skill content through the shared scrub
 *          (scripts/lib/constitution-scrub.ts — the exact transform propagate
 *          applies to templates/ targets) before comparing, so the intentional
 *          CONSTITUTION.md→context.md substitution (§7.5 Non-Propagation) no
 *          longer reports as permanent drift for skills/sync, gateguard, and
 *          translate — and the old fix hint ("run propagate:apply") can no longer
 *          recommend clobbering that intentional state. Remaining real content
 *          drift is upgraded from warning to FAILURE. New Check E: a lifecycle
 *          record's Version/Owner (docs/lifecycle/skills/<name>.md) that
 *          disagrees with its skill's SKILL.md frontmatter is a FAILURE, not a
 *          warning (T-20260912-010). The Check C summary line is informational
 *          output now, not a warning entry. CLI dispatch wrapped in
 *          import.meta.main so the checks are importable for tests.
 * v1.7.1: Added 'audit:check-upgrade-coverage' to INTENTIONAL_CROSS_REFS — the upgrade coverage
 *          gate (ADR-0073) is existsSync-guarded; the checker is L0-only (ADR-0073 Amendment 1
 *          retired the inert per-project copies of the upgrade trio).
 * v1.7.0: Fixed Check X's collectTsFiles() recursing into each subdirectory twice
 *          (one depth+1 call plus one depth-0 call), producing duplicate file scans
 *          and duplicate Check X issues; now a single correct recursion.
 * v1.6.1: Symlink-safe, depth-bounded directory walkers (T-20260910-026).
 * v1.6.0: Added 'dev-sync:skill-dependency-analysis' to INTENTIONAL_CROSS_REFS —
 *          dev-sync.ts step 3.96c (session-evidence skill review, SkillHone-inspired
 *          loop) runs skill-session-review.ts, promoted to L0+L1 (ADR-0067), and the
 *          full health-report sub-step calls the L0-only analyzer behind an
 *          existsSync guard (design doc: docs/designs/2026-09-06-skill-session-review-design.md).
 * v1.5.0: Added 'audit:upgrade-project' to INTENTIONAL_CROSS_REFS — audit.ts's new
 *          checkProjectDocMarkerDrift() mentions upgrade-project.ts in a WARN hint, guarded by
 *          existsSync('Projects') (same shape as the other existsSync-guarded L0-only refs).
 * @license MIT
 */

import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, type Dirent } from "node:fs";
import { join, basename } from "node:path";
import { execFileSync } from "node:child_process";
import { cwd } from "node:process";
import { createHash } from "node:crypto";
import { loadYamlSubset as loadYaml } from "./helpers/pm-md-parser.ts";
import { scrubConstitutionRefs } from "./lib/constitution-scrub.ts";
import { parseIntentionalDuplicateLine } from "./helpers/markers.ts";
import { analyzeClaudeHookDrift } from "./lib/hook-dedupe.ts";

// ANSI colors for terminal output
const colors = {
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  green: "\x1b[32m",
  cyan: "\x1b[36m",
  reset: "\x1b[0m",
  dim: "\x1b[2m",
};

export interface SyncIssue {
  level: "error" | "warning";
  file: string;
  message: string;
  fix?: string;
  // For --fix mode: structured data to perform the fix
  fixData?: {
    scriptName: string;
    fileVersion: string;
    registryVersion: string;
  };
}

interface DuplicateEntry {
  file: string;
  source: string;
  reason: string;
}

interface AuditResult {
  checksRun: number;
  errors: SyncIssue[];
  warnings: SyncIssue[];
  registry: DuplicateEntry[];
  passed: boolean;
}

const ROOT = cwd();
const SCRIPTS_MD = join(ROOT, "scripts", "SCRIPTS.md");
const TEMPLATE_SCRIPTS_MD = join(ROOT, "templates", "common", "scripts", "SCRIPTS.md");

// Detect workspace root by presence of CONSTITUTION.md
const IS_WORKSPACE_ROOT = existsSync(join(ROOT, "CONSTITUTION.md"));

interface RegistryEntry {
  version: string;
  /** Deployment layer: 'common' (both L0 + L1), 'L0-only' (workspace root only), 'L1-only' (generated projects only). Defaults to 'common' when column is absent. */
  layer: "common" | "L0-only" | "L1-only" | "L0+L2";
}

/**
 * Parse the Registry table from a SCRIPTS.md file.
 * Returns a map of { filename -> RegistryEntry }.
 * The table may optionally have a `layer` column (common / L0-only / L1-only).
 * Only includes rows with status 'active' or 'experimental' when activeOnly=true.
 */
function parseScriptsMdRegistry(filePath: string, activeOnly = false): Map<string, RegistryEntry> {
  const result = new Map<string, RegistryEntry>();

  if (!existsSync(filePath)) return result;

  const content = readFileSync(filePath, "utf-8");

  // Extract section between ## Registry and the next ## header
  const registryMatch = content.match(/## Registry\r?\n([\s\S]*?)(?:\r?\n## |\s*$)/);
  if (!registryMatch) return result;

  const section = registryMatch[1];
  const lines = section.split("\n");

  // Detect column positions from the header row
  // Expected columns (may vary): script | source | version | status  [| layer]
  // OR:                          script | source | version | layer | status
  let versionColIdx = 3;
  let statusColIdx = 4;
  let layerColIdx = -1; // -1 = column absent; defaults to 'common'

  for (const line of lines) {
    if (!line.startsWith("|")) continue;
    const cols = line.split("|").map((c) => c.trim());
    if (cols[1] === "script") {
      // Header row — detect column indices
      for (let i = 1; i < cols.length; i++) {
        const h = cols[i].toLowerCase();
        if (h === "version") versionColIdx = i;
        else if (h === "status") statusColIdx = i;
        else if (h === "layer") layerColIdx = i;
      }
      break;
    }
  }

  for (const line of lines) {
    // Data rows start with | and have a backtick-wrapped filename in column 1
    if (!line.startsWith("|")) continue;

    const cols = line.split("|").map((c) => c.trim());
    if (cols.length < 5) continue;

    const rawName = cols[1];
    const version = cols[versionColIdx] ?? "";
    const status = cols[statusColIdx] ?? "";

    // Skip header/separator rows
    if (rawName === "script" || rawName.startsWith("-")) continue;
    if (!rawName.startsWith("`")) continue;

    const filename = rawName.replace(/`/g, "").trim();
    if (!filename) continue;

    // For Check A we only care about active/experimental
    if (activeOnly && status !== "active" && status !== "experimental") continue;

    const rawLayer = layerColIdx >= 0 ? (cols[layerColIdx] ?? "") : "";
    let layer: RegistryEntry["layer"] = "common";
    if (rawLayer === "L0-only" || rawLayer === "L0") layer = "L0-only";
    else if (rawLayer === "L1-only") layer = "L1-only";
    else if (rawLayer === "L0+L2") layer = "L0+L2";

    result.set(filename, { version, layer });
  }

  return result;
}

/**
 * Extract @version X.Y.Z from a TypeScript file's JSDoc block.
 * Returns null if not found.
 */
function extractFileVersion(filePath: string): string | null {
  if (!existsSync(filePath)) return null;

  try {
    const content = readFileSync(filePath, "utf-8");
    const match = content.match(/@version\s+([\d.]+)/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/**
 * Check A: Compare @version in each active/experimental .ts file
 * against the version listed in scripts/SCRIPTS.md.
 * NOTE: Check A verifies formal consistency only (@version header == SCRIPTS.md entry).
 * Semantic content alignment (file content matches version history) is NOT verified.
 */
function runCheckA(): SyncIssue[] {
  const issues: SyncIssue[] = [];

  if (!existsSync(SCRIPTS_MD)) {
    issues.push({
      level: "error",
      file: "scripts/SCRIPTS.md",
      message: "scripts/SCRIPTS.md not found — cannot run Check A",
    });
    return issues;
  }

  const registry = parseScriptsMdRegistry(SCRIPTS_MD, true);

  for (const [filename, { version: registryVersion }] of registry) {
    // Only check .ts files (not .sh/.ps1)
    if (!filename.endsWith(".ts")) continue;

    const scriptPath = join(ROOT, "scripts", filename);

    // Skip if file doesn't exist on disk (may be template-only)
    if (!existsSync(scriptPath)) continue;

    const fileVersion = extractFileVersion(scriptPath);

    // WARN: @version missing — SCRIPTS.md version cannot be validated against file
    if (fileVersion === null) {
      if (!jsonMode)
        console.log(
          `\x1b[33m[WARN]\x1b[0m ${filename}: @version header missing — SCRIPTS.md version cannot be validated (add @version JSDoc to enable Check A)`,
        );
      issues.push({
        level: "warning",
        file: `scripts/${filename}`,
        message: `Check A: @version header missing in ${filename} — SCRIPTS.md version unvalidatable (add @version to enable Check A)`,
      });
      continue;
    }

    if (fileVersion !== registryVersion) {
      issues.push({
        level: "error",
        file: `scripts/${filename}`,
        message: `Check A: scripts/${filename} @version ${fileVersion} does not match SCRIPTS.md entry ${registryVersion}`,
        fix: `Update scripts/SCRIPTS.md version for ${filename} from ${registryVersion} to ${fileVersion}`,
        fixData: {
          scriptName: filename,
          fileVersion,
          registryVersion,
        },
      });
    }
  }

  return issues;
}

/**
 * Extract {version, owner} from a SKILL.md YAML frontmatter block.
 * Returns {} when there is no parseable frontmatter.
 */
export function parseSkillFrontmatter(content: string): { version?: string; owner?: string } {
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!fmMatch) return {};
  try {
    const doc = loadYaml(fmMatch[1]) as Record<string, unknown> | null;
    if (!doc || typeof doc !== "object") return {};
    return {
      version: doc.version !== undefined ? String(doc.version).trim() : undefined,
      owner: doc.owner !== undefined ? String(doc.owner).trim() : undefined,
    };
  } catch {
    return {};
  }
}

/**
 * Extract a `- **Field**: value` metadata value from a lifecycle record.
 * Returns undefined when the field is absent (a record predating the metadata
 * convention is not a mismatch — there is nothing to compare).
 */
export function extractRecordField(recordContent: string, field: string): string | undefined {
  const match = new RegExp(`^\\s*-?\\s*\\*\\*${field}\\*\\*\\s*:\\s*(.+)$`, "m").exec(recordContent);
  if (!match) return undefined;
  const value = match[1].trim();
  return value.length > 0 ? value : undefined;
}

/**
 * Check C: Detect content drift between skills/<name>/SKILL.md (workspace root)
 * and templates/common/skills/<name>/SKILL.md.
 *
 * The L0 side is first normalized through scrubConstitutionRefs — the exact
 * transform propagate-to-templates.ts applies when copying to templates/
 * targets (§7.5 Non-Propagation: L1 copies carry context.md substitutions by
 * design). Comparing normalized L0 vs L1 means only REAL drift reports; the
 * intentional substitution no longer produces permanent warnings for
 * skills/sync, gateguard, and translate, and the fix hint can never recommend
 * clobbering that intentional state.
 *
 * Remaining drift (not explainable by the scrub) is a FAILURE — the L1 mirror
 * is propagated, not hand-maintained.
 */
export function runCheckC(): SyncIssue[] {
  const issues: SyncIssue[] = [];

  if (!IS_WORKSPACE_ROOT) return issues;

  const templateSkillsDir = join(ROOT, "templates", "common", "skills");
  if (!existsSync(templateSkillsDir)) return issues;

  const rootSkillsDir = join(ROOT, "skills");
  if (!existsSync(rootSkillsDir)) return issues;

  let checkedCount = 0;
  let driftCount = 0;

  const skillEntries = readdirSync(rootSkillsDir, { withFileTypes: true });
  for (const entry of skillEntries) {
    if (!entry.isDirectory()) continue;

    const skillName = entry.name;
    const rootSkillFile = join(rootSkillsDir, skillName, "SKILL.md");
    const templateSkillFile = join(templateSkillsDir, skillName, "SKILL.md");

    if (!existsSync(rootSkillFile)) continue;
    if (!existsSync(templateSkillFile)) continue;

    checkedCount++;

    const rootContent = readFileSync(rootSkillFile, "utf-8");
    const templateContent = readFileSync(templateSkillFile, "utf-8");

    // Normalize L0 through the same scrub the propagator applies for this
    // source→target pair (idempotent; no-op when nothing matches).
    const normalizedRoot = scrubConstitutionRefs(rootContent, rootSkillFile, templateSkillFile);

    const rootHash = createHash("sha256").update(normalizedRoot).digest("hex");
    const templateHash = createHash("sha256").update(templateContent).digest("hex");

    if (rootHash !== templateHash) {
      driftCount++;
      issues.push({
        level: "error",
        file: `skills/${skillName}/SKILL.md`,
        message: `Check C: skills/${skillName}/SKILL.md differs from templates/common/skills/${skillName}/SKILL.md beyond the intentional CONSTITUTION.md→context.md substitution`,
        fix: `First verify whether the L1 copy diverged intentionally; if the L0 version is canonical, re-sync it with 'bun scripts/propagate-to-templates.ts --apply --domain skills' — do not hand-edit the L1 mirror`,
      });
    }
  }

  if (!jsonMode && checkedCount > 0) {
    console.log(
      `${colors.dim}Check C: checked ${checkedCount} skill(s) for content drift${driftCount > 0 ? ` — ${driftCount} real drift(s)` : " (normalized; no drift)"}${colors.reset}`,
    );
  }

  return issues;
}

/**
 * Check E: Lifecycle record metadata vs SKILL.md frontmatter.
 *
 * For every docs/lifecycle/skills/<name>.md record whose subject
 * skills/<name>/SKILL.md exists, a recorded Version or Owner that disagrees
 * with the SKILL.md frontmatter is a FAILURE — these records feed lifecycle
 * decisions and promotion gates, so stale metadata is not advisory.
 * Records missing a Version/Owner field are skipped (many predate the metadata
 * convention; absence is not a mismatch). Runs only at workspace root.
 */
export function runCheckE(): SyncIssue[] {
  const issues: SyncIssue[] = [];

  if (!IS_WORKSPACE_ROOT) return issues;

  const lifecycleDir = join(ROOT, "docs", "lifecycle", "skills");
  if (!existsSync(lifecycleDir)) return issues;

  const rootSkillsDir = join(ROOT, "skills");
  if (!existsSync(rootSkillsDir)) return issues;

  for (const entry of readdirSync(lifecycleDir)) {
    if (!entry.endsWith(".md")) continue;
    const skillName = entry.replace(/\.md$/, "");
    const skillMdPath = join(rootSkillsDir, skillName, "SKILL.md");
    if (!existsSync(skillMdPath)) continue; // record for a removed/renamed skill — not this check's concern

    const recordPath = join(lifecycleDir, entry);
    const recordContent = readFileSync(recordPath, "utf-8");
    const frontmatter = parseSkillFrontmatter(readFileSync(skillMdPath, "utf-8"));

    const recordVersion = extractRecordField(recordContent, "Version");
    if (recordVersion && frontmatter.version) {
      const a = recordVersion.replace(/^v/i, "");
      const b = frontmatter.version.replace(/^v/i, "");
      if (a !== b) {
        issues.push({
          level: "error",
          file: `docs/lifecycle/skills/${entry}`,
          message: `Check E: lifecycle record Version ${recordVersion} does not match skills/${skillName}/SKILL.md frontmatter version ${frontmatter.version}`,
          fix: `Update docs/lifecycle/skills/${entry} Version to ${frontmatter.version} (or fix the SKILL.md frontmatter if the record is correct)`,
        });
      }
    } else if (!recordVersion && frontmatter.version) {
      // H9 (2026-09-15 project review): a record with no Version field was
      // permanently exempt from drift detection — the variant-ization records
      // sat stale in exactly this blind spot. Warn so the field gets backfilled
      // (warning, not error: records predating the convention stay advisory).
      issues.push({
        level: "warning",
        file: `docs/lifecycle/skills/${entry}`,
        message: `Check E: lifecycle record has no Version field but skills/${skillName}/SKILL.md frontmatter declares ${frontmatter.version}`,
        fix: `Add "- **Version**: ${frontmatter.version}" to docs/lifecycle/skills/${entry}`,
      });
    }

    const recordOwner = extractRecordField(recordContent, "Owner");
    if (recordOwner && frontmatter.owner && recordOwner !== frontmatter.owner) {
      issues.push({
        level: "error",
        file: `docs/lifecycle/skills/${entry}`,
        message: `Check E: lifecycle record Owner "${recordOwner}" does not match skills/${skillName}/SKILL.md frontmatter owner "${frontmatter.owner}"`,
        fix: `Update docs/lifecycle/skills/${entry} Owner to ${frontmatter.owner} (or fix the SKILL.md frontmatter if the record is correct)`,
      });
    }
  }

  return issues;
}

/**
 * Check F: Agent tier cross-surface parity (ADR-0102 scalar-declaration form).
 *
 * Each agent's frontmatter `tier:` declaration is the anchor (user ruling 2,
 * 2026-10-26: schema `agent_tiers` — a root-roster remnant that is
 * meaningless in delivered projects — is REMOVED from
 * docs/workspace-schema.json; design docs/designs/
 * 2026-10-26-model-registry-platform-coverage-design.md §7 row 2). All other
 * tier surfaces must agree with the agent file:
 *   (a) agents/<name>.md frontmatter — self-consistency: scalar
 *       `tier: high|medium|low`, or a legacy per-platform block (uniform →
 *       WARNING "legacy tier block" + compare its uniform value; mixed →
 *       WARNING, comparisons skipped — no value is picked; transition per
 *       design D3)
 *   (b) templates/common/agents/<name>.md — tier == the L0 counterpart's
 *       tier (the L1 stub frontmatter wins new-project.ts's stub merge, so
 *       an L0/L1 split silently changes resolved projects); L1-only agents
 *       get form validity only
 *   (c) AGENTS.md roster rows referencing agents/<name>.md — Tier cell
 *       (bold markers stripped) == frontmatter tier
 *   (d) docs/lifecycle/agents/<name>.md `**Tier**:` field == frontmatter tier
 *   (e) frontmatter status ↔ record Current Phase (production→active is
 *       an error on mismatch; contested vocabularies report as warnings)
 *   (f) record Last Updated must not lag frontmatter last_updated — an
 *       agent change without a refreshed record is exactly the drift class
 *       that hid the 2026-09 tier change (spec: docs/designs/
 *       2026-09-15-agent-tier-drift-check-design.md and
 *       docs/designs/2026-09-15-agent-metadata-drift-check-design.md)
 * Detection-only (no fixData): remediation routes through the
 * lifecycle-manager / docs-writer workflows. Runs only at workspace root.
 */
export type TierDecl =
  | { kind: "scalar"; tier: string }
  | { kind: "legacy"; block: Record<string, string>; uniform: boolean; value?: string }
  | { kind: "absent" }
  | { kind: "unparseable" };

/**
 * Parse the tier declaration from agent frontmatter (ADR-0102): the scalar
 * `tier: <value>` form or a legacy per-platform map block. Pure; exported
 * for unit tests. `absent` = no tier key (extends-only skeletons — shape
 * validators own tier presence); `unparseable` = frontmatter is not YAML.
 */
export function parseTierDeclaration(content: string): TierDecl {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!fm) return { kind: "absent" };
  let doc: Record<string, unknown> | null;
  try {
    doc = loadYaml(fm[1]) as Record<string, unknown> | null;
  } catch {
    return { kind: "unparseable" };
  }
  const tier = doc?.tier;
  if (tier === undefined || tier === null) return { kind: "absent" };
  if (typeof tier === "string") {
    return { kind: "scalar", tier: tier.trim().toLowerCase() };
  }
  if (typeof tier !== "object") return { kind: "absent" };
  const block: Record<string, string> = {};
  for (const [platform, value] of Object.entries(tier as Record<string, unknown>)) {
    block[platform] = String(value).trim().toLowerCase();
  }
  if (Object.keys(block).length === 0) return { kind: "absent" };
  const distinct = new Set(Object.values(block));
  const uniform = distinct.size === 1;
  return { kind: "legacy", block, uniform, value: uniform ? [...distinct][0] : undefined };
}

export function runCheckF(): SyncIssue[] {
  const issues: SyncIssue[] = [];

  if (!IS_WORKSPACE_ROOT) return issues;

  const VALID_TIERS = new Set(["high", "medium", "low"]);

  /**
   * Validate one file's tier declaration form and return its canonical tier
   * (undefined when mixed/invalid — comparisons are skipped for that agent;
   * the form problem is already reported).
   */
  const readTierDecl = (content: string, relFile: string): { tier?: string; mixed: boolean } => {
    const decl = parseTierDeclaration(content);
    if (decl.kind === "unparseable") {
      issues.push({
        level: "error",
        file: relFile,
        message: `Check F: ${relFile} frontmatter is not parseable YAML — tier unverifiable`,
        fix: "Repair the YAML frontmatter",
      });
      return { mixed: false };
    }
    if (decl.kind === "absent") return { mixed: false }; // extends-only skeleton — shape validators own that
    if (decl.kind === "scalar") {
      if (!VALID_TIERS.has(decl.tier)) {
        issues.push({
          level: "error",
          file: relFile,
          message: `Check F: ${relFile} tier value '${decl.tier}' is not one of high/medium/low`,
          fix: "Use the ADR-0102 scalar form: 'tier: high', 'tier: medium', or 'tier: low'",
        });
        return { mixed: false };
      }
      return { tier: decl.tier, mixed: false };
    }
    // Legacy per-platform block (ADR-0102 transition).
    if (decl.uniform) {
      issues.push({
        level: "warning",
        file: relFile,
        message: `Check F: ${relFile} uses a legacy per-platform tier block — normalize to 'tier: ${decl.value}' (ADR-0102)`,
        fix: `Replace the per-platform block with 'tier: ${decl.value}' (tests/apply-tier-normalization.ts)`,
      });
      if (decl.value === undefined || !VALID_TIERS.has(decl.value)) {
        issues.push({
          level: "error",
          file: relFile,
          message: `Check F: ${relFile} tier value '${decl.value}' is not one of high/medium/low`,
          fix: "Use the ADR-0102 scalar form: 'tier: high', 'tier: medium', or 'tier: low'",
        });
        return { mixed: false };
      }
      return { tier: decl.value, mixed: false };
    }
    issues.push({
      level: "warning",
      file: relFile,
      message: `Check F: ${relFile} uses a legacy per-platform tier block with mixed values — normalize to one scalar 'tier: <high|medium|low>'; cross-surface parity is skipped for this agent until normalized (ADR-0102)`,
      fix: "Normalize the tier block to a single scalar (the normalization pass collapses mixed blocks to the claude value)",
    });
    return { mixed: true };
  };

  // (a) L0 roster frontmatter — the tier declaration anchor.
  const agentsDir = join(ROOT, "agents");
  if (!existsSync(agentsDir)) return issues;
  const declaredTiers = new Map<string, { tier?: string; mixed: boolean }>();
  for (const entry of readdirSync(agentsDir)) {
    if (!entry.endsWith(".md") || entry.startsWith("README")) continue;
    const relFile = `agents/${entry}`;
    declaredTiers.set(entry.replace(/\.md$/, ""), readTierDecl(readFileSync(join(agentsDir, entry), "utf-8"), relFile));
  }

  // (b) L1 common-template agents ↔ L0 counterpart tier (form validity only
  // for L1-only agents, which have no root counterpart to agree with).
  const l1AgentsDir = join(ROOT, "templates", "common", "agents");
  if (existsSync(l1AgentsDir)) {
    for (const entry of readdirSync(l1AgentsDir)) {
      if (!entry.endsWith(".md") || entry === "_COMMON.md" || entry.startsWith("README")) continue;
      const relFile = `templates/common/agents/${entry}`;
      const l1 = readTierDecl(readFileSync(join(l1AgentsDir, entry), "utf-8"), relFile);
      const l0 = declaredTiers.get(entry.replace(/\.md$/, ""));
      if (l0 && l0.tier !== undefined && l1.tier !== undefined && l1.tier !== l0.tier) {
        issues.push({
          level: "error",
          file: relFile,
          message: `Check F: ${relFile} tier '${l1.tier}' does not match the L0 counterpart agents/${entry} tier '${l0.tier}'`,
          fix: `Update ${relFile} tier to '${l0.tier}' (or the root file, if the stub is correct)`,
        });
      }
    }
  }

  // (c) AGENTS.md roster rows ↔ frontmatter tier — scoped to the two roster
  // tables (headers `| Agent | File | Tier |…`), so execution-plan example
  // rows that merely mention agents/<name>.md in a Task cell cannot
  // false-positive.
  const agentsMdPath = join(ROOT, "AGENTS.md");
  if (existsSync(agentsMdPath)) {
    const lines = readFileSync(agentsMdPath, "utf-8").split("\n");
    const rosterRows: string[] = [];
    let inRosterTable = false;
    for (const line of lines) {
      if (!line.trimStart().startsWith("|")) {
        inRosterTable = false;
        continue;
      }
      const cells = line.split("|").map((c) => c.trim().toLowerCase());
      if (cells.includes("agent") && cells.includes("file") && cells.includes("tier")) {
        inRosterTable = true; // header row of a roster table
        continue;
      }
      if (inRosterTable && cells.some((c) => c.includes("---"))) continue; // separator row
      if (inRosterTable) rosterRows.push(line);
    }
    for (const [agent, decl] of declaredTiers) {
      const expectedTier = decl.tier;
      if (expectedTier === undefined) continue; // mixed/invalid — already reported above
      const needle = `agents/${agent}.md`;
      const matchingRows = rosterRows.filter((row) => row.includes(needle));
      if (matchingRows.length === 0) {
        issues.push({
          level: "error",
          file: "AGENTS.md",
          message: `Check F: no AGENTS.md roster row references ${needle}`,
          fix: `Add '${agent}' to the §1 Agent Roster and §4.1 Subagent Roster tables`,
        });
        continue;
      }
      for (const row of matchingRows) {
        const tierCell = (row.split("|")[3] ?? "").replace(/\*\*/g, "").trim();
        if (tierCell.toLowerCase() !== expectedTier) {
          issues.push({
            level: "error",
            file: "AGENTS.md",
            message: `Check F: AGENTS.md roster row for '${agent}' shows tier '${tierCell || "(empty)"}' but agents/${agent}.md declares '${expectedTier}'`,
            fix: `Update the row's Tier cell to ${expectedTier.charAt(0).toUpperCase() + expectedTier.slice(1)} (or fix the agent file's tier if the roster is correct)`,
          });
        }
      }
    }
  }

  // (d) Lifecycle record `**Tier**:` field ↔ frontmatter tier
  for (const [agent, decl] of declaredTiers) {
    const expectedTier = decl.tier;
    if (expectedTier === undefined) continue; // mixed/invalid — already reported above
    const recordPath = join(ROOT, "docs", "lifecycle", "agents", `${agent}.md`);
    if (!existsSync(recordPath)) continue; // record existence is agent-lifecycle-audit's concern
    const recordTier = extractRecordField(readFileSync(recordPath, "utf-8"), "Tier");
    if (recordTier && recordTier.trim().replace(/\.$/, "").toLowerCase() !== expectedTier) {
      issues.push({
        level: "error",
        file: `docs/lifecycle/agents/${agent}.md`,
        message: `Check F: lifecycle record Tier '${recordTier.trim()}' does not match agents/${agent}.md tier '${expectedTier}'`,
        fix: `Update the docs/lifecycle/agents/${agent}.md **Tier** field to ${expectedTier} (or fix the agent file's tier if the record is correct)`,
      });
    }
  }

  // (e) frontmatter status ↔ record Current Phase
  // (f) record Last Updated must not lag frontmatter last_updated
  // Records missing a field are skipped (predating the convention is not a
  // mismatch); both use extractRecordField like (d).
  const PHASE_TO_STATUS: Record<string, string> = {
    production: "active",
    beta: "active",
    draft: "experimental",
    deprecated: "deprecated",
    archived: "archived",
  };
  const PHASE_STRICT = new Set(["production", "deprecated", "archived"]);
  for (const agent of declaredTiers.keys()) {
    const agentPath = join(ROOT, "agents", `${agent}.md`);
    const recordPath = join(ROOT, "docs", "lifecycle", "agents", `${agent}.md`);
    if (!existsSync(agentPath) || !existsSync(recordPath)) continue; // absence handled by (a)/(d)

    const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(agentPath, "utf-8"));
    let status: string | undefined;
    let fmUpdated: string | undefined;
    if (fmMatch) {
      try {
        const doc = loadYaml(fmMatch[1]) as { status?: string; last_updated?: string | Date } | null;
        status = typeof doc?.status === "string" ? doc.status.trim().toLowerCase() : undefined;
        const lu = doc?.last_updated;
        if (lu instanceof Date) fmUpdated = lu.toISOString().slice(0, 10);
        else if (typeof lu === "string") fmUpdated = lu.trim().slice(0, 10);
      } catch {
        // unparseable frontmatter already reported by (a)'s parseTierBlock
      }
    }

    const recordContent = readFileSync(recordPath, "utf-8");

    const phase = extractRecordField(recordContent, "Current Phase");
    if (status && phase) {
      const phaseNorm = phase.trim().toLowerCase();
      const expected = PHASE_TO_STATUS[phaseNorm];
      if (expected && expected !== status) {
        issues.push({
          level: PHASE_STRICT.has(phaseNorm) ? "error" : "warning",
          file: `docs/lifecycle/agents/${agent}.md`,
          message: `Check F: ${agent} lifecycle record Current Phase '${phase.trim()}' does not match agents/${agent}.md frontmatter status '${status}'`,
          fix: `Reconcile the docs/lifecycle/agents/${agent}.md Current Phase field with agents/${agent}.md status`,
        });
      }
    }

    const recordUpdated = extractRecordField(recordContent, "Last Updated");
    const recordDate = recordUpdated ? /^(\d{4}-\d{2}-\d{2})/.exec(recordUpdated.trim())?.[1] : undefined;
    if (fmUpdated && recordDate && recordDate < fmUpdated) {
      issues.push({
        level: "error",
        file: `docs/lifecycle/agents/${agent}.md`,
        message: `Check F: lifecycle record Last Updated (${recordDate}) lags agents/${agent}.md frontmatter last_updated (${fmUpdated}) — the record was not refreshed after the agent changed`,
        fix: `Update the docs/lifecycle/agents/${agent}.md **Last Updated** field to ${fmUpdated} (with a short reason note)`,
      });
    }
  }

  if (!jsonMode) {
    console.log(
      `${colors.dim}Check F: agent tier cross-surface parity (frontmatter anchor) — ${declaredTiers.size} agent(s)${issues.length > 0 ? `, ${issues.length} drift finding(s)` : ", all surfaces agree"}${colors.reset}`,
    );
  }

  return issues;
}

/**
 * Check G: .githooks mirror parity — .githooks/ vs templates/common/.githooks/.
 *
 * The five hook wrappers are hand-maintained mirrors with no propagation
 * domain: L0 is what the workspace root actually runs, L1 is what scaffolded
 * projects receive. The old audit.ts S-03 check was suppressed ("Git Bash
 * assumed on Windows") and the gap produced real drift (a secret-scan bypass
 * escape hatch survived only on the L1 side, and commit-msg wording/comments
 * diverged) — this check replaces it with a platform-neutral file comparison.
 * Every entry in either directory must exist on both sides and be
 * byte-identical after CRLF normalization; there are no intentional
 * divergences after the 2026-09-15 cleanup, and a future one should use the
 * intentional-duplicate marker mechanism rather than a hidden allowlist.
 * Detection-only. Runs only at workspace root.
 * (spec: docs/designs/2026-09-15-governance-deadweight-cleanup-design.md)
 */
export function runCheckG(): SyncIssue[] {
  const issues: SyncIssue[] = [];

  if (!IS_WORKSPACE_ROOT) return issues;

  const l0Dir = join(ROOT, ".githooks");
  const l1Dir = join(ROOT, "templates", "common", ".githooks");
  if (!existsSync(l0Dir) || !existsSync(l1Dir)) return issues;

  const names = new Set([...readdirSync(l0Dir), ...readdirSync(l1Dir)]);
  const normalize = (s: string): string => s.replace(/\r\n/g, "\n");

  for (const name of [...names].sort()) {
    if (name.startsWith(".")) continue;
    const l0Path = join(l0Dir, name);
    const l1Path = join(l1Dir, name);
    const l0IsFile = existsSync(l0Path) && statSync(l0Path).isFile();
    const l1IsFile = existsSync(l1Path) && statSync(l1Path).isFile();

    if (l0IsFile !== l1IsFile) {
      issues.push({
        level: "error",
        file: `.githooks/${name}`,
        message: `Check G: hook '${name}' exists on ${l0IsFile ? "L0 only" : "templates/common (L1) only"} — mirror sets have diverged`,
        fix: l0IsFile
          ? `Copy .githooks/${name} to templates/common/.githooks/${name} (or remove it from L0 if it is intentionally root-only)`
          : `Remove templates/common/.githooks/${name} (or add the hook to .githooks/ if projects need it)`,
      });
      continue;
    }
    if (!l0IsFile) continue;

    if (normalize(readFileSync(l0Path, "utf-8")) !== normalize(readFileSync(l1Path, "utf-8"))) {
      issues.push({
        level: "error",
        file: `.githooks/${name}`,
        message: `Check G: hook mirror drift — .githooks/${name} differs from templates/common/.githooks/${name}`,
        fix: `Decide the canonical content, then make both copies byte-identical (CRLF-insensitive)`,
      });
    }
  }

  if (!jsonMode) {
    console.log(
      `${colors.dim}Check G: .githooks mirror parity — ${names.size} entr(ies)${issues.length > 0 ? `, ${issues.length} drift finding(s)` : ", all mirrors in sync"}${colors.reset}`,
    );
  }

  return issues;
}

/**
 * Check H: script lifecycle record version gate (pure comparison helper).
 *
 * Compares a docs/lifecycle/scripts/<name>.md record's declared **Version**
 * against the subject script's current version (the SCRIPTS.md registry row —
 * the same source Check A validates the file's @version header against).
 * Missing Version field = WARNING (mirrors Check E's missing-field semantics:
 * records predating the convention stay advisory); a declared Version that
 * disagrees = ERROR; agreement = null. Leading "v" is tolerated on both
 * sides. `recordLabel` names the record in the emitted message/fix text.
 */
export function compareScriptRecordVersion(
  recordVersion: string | undefined,
  scriptVersion: string,
  recordLabel: string,
): { level: "error" | "warning"; message: string; fix: string } | null {
  const normalize = (v: string): string => v.trim().replace(/^v/i, "");
  if (recordVersion === undefined || recordVersion.trim() === "") {
    return {
      level: "warning",
      message: `${recordLabel} has no Version field but the script's SCRIPTS.md entry declares ${scriptVersion}`,
      fix: `Add "- **Version**: ${scriptVersion}" to ${recordLabel}`,
    };
  }
  if (normalize(recordVersion) !== normalize(scriptVersion)) {
    return {
      level: "error",
      message: `${recordLabel} Version ${recordVersion} does not match the script's SCRIPTS.md entry ${scriptVersion}`,
      fix: `Update ${recordLabel} Version to ${scriptVersion} (with a Phase History catch-up row)`,
    };
  }
  return null;
}

/**
 * Check H coverage arm (pure helper): every .ts file under `dir` (recursive,
 * node_modules and .d.ts skipped) carrying a `// @version` header, as paths
 * relative to `dir`, sorted. (T-20260917-004)
 */
export function listVersionedScripts(dir: string): string[] {
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === "node_modules") continue;
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      if (!entry.name.endsWith(".ts") || entry.name.endsWith(".d.ts")) continue;
      if (/^\/\/\s*@version\s+\S+/m.test(readFileSync(path, "utf-8"))) {
        found.push(path.slice(dir.length + 1).replace(/\\/g, "/"));
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return found.sort();
}

/**
 * Check H: script lifecycle record version gate.
 *
 * For every docs/lifecycle/scripts/<name>.md record whose subject script
 * resolves, the declared Version must equal the script's current version per
 * Check A's source (the scripts/SCRIPTS.md row; the @version header is the
 * same source Check A validates against it). Resolution: exact
 * `scripts/<name>.ts` first, then an unambiguous SCRIPTS.md basename match
 * (sub-path rows like `lib/error-handling.ts`). Records are opt-in: no
 * record for a script = not reported (SCRIPTS.md remains the script
 * lifecycle SSOT); a record with no resolvable version source (removed or
 * unregistered script) is not this check's concern. Runs only at workspace
 * root. (spec: docs/designs/2026-09-16-lifecycle-gate-and-pm-role-completion-design.md)
 *
 * Coverage arm (T-20260917-004, spec: docs/designs/2026-09-17-governance-backlog-batch-design.md):
 * the opt-in stance stays, but the gap is no longer invisible — every
 * versioned script (a `// @version` header) without a record is reported as
 * ONE aggregated WARNING naming the first dozen scripts (project-review
 * finding #10: "Check H cannot flag a significant new lib without a record").
 */
export function runCheckH(): SyncIssue[] {
  const issues: SyncIssue[] = [];

  if (!IS_WORKSPACE_ROOT) return issues;
  const lifecycleScriptsDir = join(ROOT, "docs", "lifecycle", "scripts");
  if (!existsSync(lifecycleScriptsDir)) return issues;
  if (!existsSync(SCRIPTS_MD)) return issues;

  const registry = parseScriptsMdRegistry(SCRIPTS_MD);
  let checkedCount = 0;
  const recordedScripts = new Set<string>();

  for (const entry of readdirSync(lifecycleScriptsDir)) {
    if (!entry.endsWith(".md")) continue;
    const recordName = entry.replace(/\.md$/, "");
    recordedScripts.add(`${recordName}.ts`);

    // Resolve the subject script's registry row (see docblock above).
    let registryKey: string | undefined;
    if (registry.has(`${recordName}.ts`)) {
      registryKey = `${recordName}.ts`;
    } else {
      const matches = [...registry.keys()].filter((k) => basename(k) === `${recordName}.ts`);
      if (matches.length === 1) registryKey = matches[0];
    }
    if (!registryKey) continue; // no version source — records are opt-in

    const recordPath = join(lifecycleScriptsDir, entry);
    const recordContent = readFileSync(recordPath, "utf-8");
    const recordLabel = `docs/lifecycle/scripts/${entry}`;
    const verdict = compareScriptRecordVersion(
      extractRecordField(recordContent, "Version"),
      registry.get(registryKey)!.version,
      recordLabel,
    );
    if (!verdict) continue;
    checkedCount++;
    issues.push({
      level: verdict.level,
      file: recordLabel,
      message: `Check H: ${verdict.message}`,
      fix: verdict.fix,
    });
  }

  // Coverage arm (T-20260917-004): versioned scripts with no record — one
  // aggregated WARNING. Records stay opt-in; the point is visibility.
  const unrecorded = listVersionedScripts(join(ROOT, "scripts")).filter((rel) => !recordedScripts.has(basename(rel)));
  if (unrecorded.length > 0) {
    const display =
      unrecorded
        .slice(0, 12)
        .map((rel) => `scripts/${rel}`)
        .join(", ") + (unrecorded.length > 12 ? `, … +${unrecorded.length - 12} more` : "");
    issues.push({
      level: "warning",
      file: "docs/lifecycle/scripts/",
      message: `Check H: ${unrecorded.length} versioned script(s) have no lifecycle record: ${display}`,
      fix: "Records are opt-in (SCRIPTS.md stays the lifecycle SSOT) — add docs/lifecycle/scripts/<name>.md for governance-critical scripts",
    });
  }

  if (!jsonMode) {
    console.log(
      `${colors.dim}Check H: script record versions vs SCRIPTS.md — ${checkedCount} finding(s)${issues.length > 0 ? "" : ", all records in sync"}${colors.reset}`,
    );
  }

  return issues;
}

/**
 * Check I: .claude/settings.json hook drift (v1.20.0, U-20261031-008).
 *
 * Parses `hooks` from the workspace/project .claude/settings.json and WARNs
 * when an event carries (a) an exact-duplicate (matcher, command) pair, or
 * (b) an entry count exceeding templates/common/.claude/settings.json's count
 * for that event. Arm (b) runs only where the template file exists (L0 root;
 * a scaffolded L1 project has no templates/ tree — there only arm (a) runs).
 * Targets variant-side accumulation (graft install appends hook entries; the
 * upgrade JSON_MERGE pass historically did not dedupe — co-consult / co-deck
 * carried 5 SessionStart entries vs the template's 2). Cross-event repeats are
 * intentional and never flagged: dedup/drift comparison is WITHIN-EVENT only
 * (SessionStart vs WorktreeCreate `git config core.hooksPath .githooks`;
 * PostToolUse vs TeammateIdle post-write-lifecycle-check). Detection-only,
 * WARN-first per ADR-0055; semantics shared with the upgrade JSON_MERGE dedupe
 * via scripts/lib/hook-dedupe.ts (analyzeClaudeHookDrift). Fix: rerun
 * upgrade-project (the JSON_MERGE pass now collapses exact duplicates) or
 * remove the excess entries manually.
 *
 * Trail-migration annotation (design docs/designs/2026-10-31-graft-trail-migration-
 * design.md R2.5/R2.6, U-20261031-009): arm-(b) findings whose excess commands
 * reference graft-era helpers (`.claude/helpers/graft-*.cjs`) are EXPECTED,
 * standing WARNs on pre-migration roots — the L0 workspace root and every
 * graft-era project still carry their own graft hook surface, and this design
 * deliberately does NOT hand-migrate it (removal happens at each root's own
 * `trail init` visit, the trigger event for the L0 surface flip). The upgrade
 * JSON_MERGE guard (hook-dedupe v1.1.0 dropMissingPathHookEntries) prevents the
 * reverse direction: re-ADDING graft-era entries to a migrated project.
 */
export function runCheckI(): SyncIssue[] {
  const issues: SyncIssue[] = [];

  const settingsPath = join(ROOT, ".claude", "settings.json");
  if (!existsSync(settingsPath)) return issues;

  let local: unknown;
  try {
    local = JSON.parse(readFileSync(settingsPath, "utf-8"));
  } catch {
    issues.push({
      level: "warning",
      file: ".claude/settings.json",
      message: "Check I: .claude/settings.json is not parseable JSON — hook drift unverifiable",
      fix: "Repair the JSON (settings.json is platform-managed; compare against templates/common/.claude/settings.json)",
    });
    return issues;
  }

  const templateSettingsPath = join(ROOT, "templates", "common", ".claude", "settings.json");
  let template: unknown | null = null;
  if (existsSync(templateSettingsPath)) {
    try {
      template = JSON.parse(readFileSync(templateSettingsPath, "utf-8"));
    } catch {
      template = null; // unparseable template — arm (b) skipped, arm (a) still runs
    }
  }

  const report = analyzeClaudeHookDrift(local, template);

  for (const dup of report.duplicates) {
    issues.push({
      level: "warning",
      file: ".claude/settings.json",
      message: `Check I: hooks.${dup.event} carries duplicated hook command(s): ${dup.commands.map((c) => `"${c}"`).join(", ")}`,
      fix: "Rerun upgrade-project (the JSON_MERGE pass collapses exact duplicates) or remove the duplicate entries manually — first occurrence wins",
    });
  }
  for (const oc of report.overCount) {
    issues.push({
      level: "warning",
      file: ".claude/settings.json",
      message: `Check I: hooks.${oc.event} has ${oc.localCount} entr(ies) vs ${oc.templateCount} in templates/common/.claude/settings.json${oc.excessCommands.length > 0 ? ` — excess command(s): ${oc.excessCommands.map((c) => `"${c}"`).join(", ")}` : ""}`,
      fix: "Rerun upgrade-project (the JSON_MERGE pass collapses exact duplicates) or remove the excess hook entries manually",
    });
  }
  // T-20261114-009 item 4: governance-hook presence (arm (c) in lib/hook-dedupe.ts
  // v1.3.0) — a governance hook the common template wires that the local settings
  // never invoke, or invoke under a different event+matcher, is error-level: the
  // CLAUDE.md §6 enforcement is inert without the wiring.
  for (const mi of report.missing) {
    issues.push({
      level: "error",
      file: ".claude/settings.json",
      message: `Check I: governance hook ${mi.name} is never invoked (common template wires it at hooks.${mi.event}/${mi.matcher})`,
      fix: "Add the common PreToolUse entry (mirror templates/common/.claude/settings.json) — CLAUDE.md §6 enforcement is inert without the wiring",
    });
  }
  for (const mm of report.matcherMismatch) {
    issues.push({
      level: "error",
      file: ".claude/settings.json",
      message: `Check I: governance hook ${mm.name} fires at ${mm.found} but the common template wires ${mm.expected}`,
      fix: "Align the matcher with templates/common/.claude/settings.json (or declare an exemption in docs/lifecycle/hook-exemptions.json)",
    });
  }

  if (!jsonMode) {
    console.log(
      `${colors.dim}Check I: .claude/settings.json hook drift — ${issues.length} finding(s)${issues.length > 0 ? "" : ", hooks clean"}${colors.reset}`,
    );
  }

  return issues;
}

// ── Check J: template version-advance bump discipline (v1.23.0, T-20261127-006) ──
// Spec docs/designs/2026-11-27-version-advance-lane-coverage-design.md §4.2.
// The skills process rule (S1 design §4.1: "a template-side skill edit without a
// version bump must be either bump-first or provably stamp-only") had no
// mechanical enforcement; the historical stranding (evidence-ledger pinned at
// 1.1.0 through d82a73649 / bdb72db58) proves the discipline fails without a
// gate. Check J reads ONLY the worktree-vs-HEAD delta under templates/**, so it
// is silent on fresh checkouts and CI (no uncommitted delta) and active exactly
// in the dev-sync landing window (audit 3.9/4.9 run before the commit).
//
// J1 (ERROR): a tracked template file whose version token did NOT advance while
// its stamp-stripped content DID change. Version tokens by path class:
//   skills/**/SKILL.md, agents/**.md  → frontmatter `^version: X.Y.Z`
//   scripts/**/*.ts|.py               → `@version X.Y.Z`
//   docs/**/*.md                      → inline footer `*<basename> version: X.Y`
// Guards: first-time files (no HEAD blob) exempt; deletions exempt; stamp-only
// edits exempt (the strip-normalized text is unchanged — the d82a73649
// last_reviewed sweep class needs no bump); versionless files exempt from J1
// (no token to advance — they roll up into J2); templates/VERSION is J2's
// subject, never J1's.
// J2 (WARN): templates/** changed without a templates/VERSION advance —
// release pending. On cut: feat → minor, fix/docs → patch, then
// bun scripts/tag-template.ts. The gate FLAGS, it does not prescribe the
// number — release cadence stays the owner's (the audit tag check §4.3 is the
// release-layer detector; auto-bump was rejected per the
// agent-mechanical-date-bump doctrine: a real content edit is the author's job
// to version).
//
// The decision core (`evaluateVersionAdvance`) is pure — git enumeration lives
// in runCheckJ. L1 contexts (no templates/ dir) self-skip, matching Check I's
// dual-context contract.

/** A version token parsed out of a template file, per path class. */
export function extractTemplateVersionToken(path: string, content: string): string {
  const posix = path.replace(/\\/g, "/");
  const basename = posix.split("/").pop() ?? posix;
  if (posix.endsWith("/SKILL.md") || (posix.includes("/agents/") && posix.endsWith(".md"))) {
    return content.match(/^version:[ \t]*["']?(\d+\.\d+\.\d+)/m)?.[1] ?? "";
  }
  if (posix.endsWith(".ts") || posix.endsWith(".py")) {
    return content.match(/@version\s+(\d+\.\d+\.\d+)/)?.[1] ?? "";
  }
  if (posix.includes("/docs/") && posix.endsWith(".md")) {
    const escaped = basename.replace(/[.*+?${}()|[\]\\]/g, "\\$&");
    return content.match(new RegExp(`\\*${escaped}\\s+version:\\s*(\\d+\\.\\d+)`, "m"))?.[1] ?? "";
  }
  return ""; // versionless — J1-exempt, rolls up into J2
}

/**
 * Stamp-stripped normalization for the "provably stamp-only" exemption: remove
 * the version/stamp lines (frontmatter version / last_updated / last_reviewed,
 * script @version, docs inline footer) and compare the remainder. Pure.
 */
export function stripStampLines(path: string, content: string): string {
  const posix = path.replace(/\\/g, "/");
  const basename = posix.split("/").pop() ?? posix;
  const escaped = basename.replace(/[.*+?${}()|[\]\\]/g, "\\$&");
  const footerRe = new RegExp(`^\\*${escaped}\\s+version:.*$`, "m");
  return content
    .split(/\r?\n/)
    .filter((line) => {
      if (/^\s*@version\s/.test(line)) return false;
      if (/^version:[ \t]/.test(line)) return false;
      if (/^last_updated:[ \t]/.test(line)) return false;
      if (/^last_reviewed:[ \t]/.test(line)) return false;
      if (footerRe.test(line)) return false;
      return true;
    })
    .join("\n")
    .replace(/\s+$/, "");
}

export interface VersionAdvanceEntry {
  /** Repo-relative path (templates/...). */
  path: string;
  /** HEAD blob content; null = first-time file (exempt). */
  head: string | null;
  /** Worktree content; null = deleted (exempt). */
  worktree: string | null;
}

/**
 * Pure decision core for Check J. `templates/VERSION` is passed separately
 * (head/worktree) — it is J2's subject, never a J1 row.
 */
export function evaluateVersionAdvance(
  entries: VersionAdvanceEntry[],
  versionHead: string | null,
  versionWorktree: string | null,
): SyncIssue[] {
  const issues: SyncIssue[] = [];
  let contentChanged = 0;
  for (const entry of entries) {
    if (entry.path === "templates/VERSION") continue; // J2's subject
    if (entry.head === null || entry.worktree === null) continue; // first-time / deleted
    if (entry.head === entry.worktree) continue; // index-only churn with identical bytes
    // Stamp-strip normalization decides BOTH questions: a strip-equal edit is
    // provably stamp-only — not a content change at all (no J1, no J2 count).
    const headStrip = stripStampLines(entry.path, entry.head);
    const worktreeStrip = stripStampLines(entry.path, entry.worktree);
    if (headStrip === worktreeStrip) continue;
    contentChanged++;
    const headToken = extractTemplateVersionToken(entry.path, entry.head);
    const worktreeToken = extractTemplateVersionToken(entry.path, entry.worktree);
    if (!headToken && !worktreeToken) continue; // versionless — J2 covers
    if (headToken && worktreeToken === headToken) {
      // Version did not advance on a real content change — J1 fires.
      issues.push({
        level: "error",
        file: entry.path,
        message:
          `Check J: ${entry.path} content edited without a version advance (still ${headToken}) — ` +
          "bump-first: a template-side content edit must advance its version token (frontmatter version / @version / docs footer) " +
          "so version-gated delivery re-arms; SYNC_TEMPLATE_ADVANCE makes a miss recoverable, this gate makes it rare",
        fix: `bump the version token in ${entry.path}, or revert if the edit was stamp-only`,
      });
    }
    // headToken advanced (or a token was added) → clean: J1's job is done.
  }
  // J2 — release marker: templates/** moved without a templates/VERSION advance.
  if (contentChanged > 0 && versionHead !== null && versionWorktree !== null && versionHead === versionWorktree) {
    issues.push({
      level: "warning",
      file: "templates/VERSION",
      message:
        `Check J: templates/** content changed (${contentChanged} versioned file(s) edited) without a templates/VERSION advance — release pending. ` +
        "On cut: feat → minor, fix/docs → patch, then bun scripts/tag-template.ts",
    });
  }
  return issues;
}

/** Check J runner — git enumeration for the pure core above. L0-only (needs templates/). */
function runCheckJ(): SyncIssue[] {
  const issues: SyncIssue[] = [];
  if (!existsSync(join(ROOT, "templates"))) return issues; // L1/L2 context — self-skip
  let statusOut = "";
  try {
    statusOut = execFileSync("git", ["status", "--porcelain", "--", "templates/"], { encoding: "utf-8" });
  } catch {
    return issues; // not a git worktree — nothing to gate
  }
  const changedPaths: string[] = [];
  for (const line of statusOut.split("\n")) {
    if (!line.trim()) continue;
    const body = line.slice(3); // strip XY + space
    if (body.includes(" -> ")) {
      changedPaths.push(body.split(" -> ")[1]!.trim()); // rename: the NEW path (first-time → exempt; the old path is a deletion → exempt)
      continue;
    }
    if (/^[AMD]/.test(line.slice(0, 2)) === false) continue;
    changedPaths.push(body.trim());
  }
  const readHead = (path: string): string | null => {
    try {
      return execFileSync("git", ["show", `HEAD:${path}`], { encoding: "utf-8" });
    } catch {
      return null; // not in HEAD — first-time
    }
  };
  const entries: VersionAdvanceEntry[] = changedPaths
    .filter((p) => p !== "templates/VERSION")
    .map((p) => {
      const abs = join(ROOT, p);
      let worktree: string | null = null;
      try {
        worktree = readFileSync(abs, "utf-8");
      } catch {
        worktree = null; // deleted in the worktree
      }
      return { path: p, head: readHead(p), worktree };
    });
  const versionPath = join(ROOT, "templates", "VERSION");
  const versionWorktree = existsSync(versionPath) ? readFileSync(versionPath, "utf-8") : null;
  let versionHead: string | null = null;
  try {
    versionHead = execFileSync("git", ["show", "HEAD:templates/VERSION"], { encoding: "utf-8" });
  } catch {
    versionHead = null;
  }
  const found = evaluateVersionAdvance(entries, versionHead, versionWorktree);
  issues.push(...found);
  if (!jsonMode) {
    console.log(
      `${colors.dim}Check J: template version-advance discipline — ${found.length} finding(s)${found.length > 0 ? "" : ", landing clean"}${colors.reset}`,
    );
  }
  return issues;
}

/**
 * Check B: Compare version entries between scripts/SCRIPTS.md and
 * templates/common/scripts/SCRIPTS.md. Uses the layer column to decide
 * whether each script should be present in templates/common/:
 *   - L0-only  → skip (intentionally absent from templates)
 *   - common / L1-only → must exist in templates/common/scripts/SCRIPTS.md
 *     AND as an actual file in templates/common/scripts/<filename>
 * Only runs at workspace root.
 */
function runCheckB(): SyncIssue[] {
  const issues: SyncIssue[] = [];

  if (!IS_WORKSPACE_ROOT) return issues;

  // Skip silently if template SCRIPTS.md doesn't exist
  if (!existsSync(TEMPLATE_SCRIPTS_MD)) return issues;

  const rootRegistry = parseScriptsMdRegistry(SCRIPTS_MD);
  const templateRegistry = parseScriptsMdRegistry(TEMPLATE_SCRIPTS_MD);

  for (const [filename, rootEntry] of rootRegistry) {
    const { version: rootVersion, layer } = rootEntry;

    if (layer === "L0-only" || layer === "L0+L2") {
      continue; // legitimate (L0+L2 = variant-scoped, lives in templates/co-*) — L0-only scripts intentionally absent from templates
    }

    // layer === 'common' or 'L1-only': should exist in templates/common/
    if (!templateRegistry.has(filename)) {
      issues.push({
        level: "error",
        file: "scripts/SCRIPTS.md",
        message: `Check B: ${filename} (layer: ${layer}) registered in root SCRIPTS.md but missing from templates/common/scripts/SCRIPTS.md`,
        fix: `Add ${filename} entry to templates/common/scripts/SCRIPTS.md or copy the script file`,
      });
      continue;
    }

    // Also check actual file existence in templates/common/scripts/
    const templateScriptPath = join("templates", "common", "scripts", filename);
    if (!existsSync(join(ROOT, templateScriptPath))) {
      issues.push({
        level: "error",
        file: templateScriptPath,
        message: `Check B: ${filename} (layer: ${layer}) registered as ${layer} but file missing from templates/common/scripts/`,
        fix: `Copy scripts/${filename} to templates/common/scripts/${filename}`,
      });
      continue;
    }

    const templateVersion = templateRegistry.get(filename)!.version;
    if (rootVersion !== templateVersion) {
      issues.push({
        level: "error",
        file: "scripts/SCRIPTS.md",
        message: `Check B: scripts/SCRIPTS.md version for ${filename} (${rootVersion}) differs from templates/common/scripts/SCRIPTS.md (${templateVersion})`,
        fix: `Run 'bun run propagate:apply' to sync or manually align versions`,
      });
    }
  }

  return issues;
}

/**
 * Check B projection arm (v1.16.0, T-20260924-001): the mirror's registry span
 * is a GENERATED projection of the root registry plus the template scripts
 * tree (scripts/generate-scripts-mirror.ts, dev-sync Step 2.6). Regenerate the
 * expected span via the generator's exported pure builder and byte-compare it
 * with the mirror's actual span, so out-of-band hand edits between syncs fail
 * loudly with the generator as the fix hint. The version/file-existence checks
 * above stay as defense in depth.
 *
 * Guards: workspace root only (the projection is defined only at L0), and the
 * generator is L0-only — an existsSync-guarded dynamic import lets the L1 copy
 * of this audit skip the arm cleanly where the generator is absent.
 */
export function compareMirrorProjection(expected: string | null, actual: string | null): SyncIssue[] {
  if (expected === null) {
    return [
      {
        level: "error",
        file: "scripts/SCRIPTS.md",
        message:
          "Check B projection: no `| script |` header row found in the root registry — cannot build the projection",
        fix: "bun scripts/generate-scripts-mirror.ts",
      },
    ];
  }
  if (actual === null) {
    return [
      {
        level: "error",
        file: "templates/common/scripts/SCRIPTS.md",
        message:
          "Check B projection: no `| script |` header row found in the mirror — cannot locate the generated span",
        fix: "bun scripts/generate-scripts-mirror.ts",
      },
    ];
  }
  if (actual !== expected) {
    return [
      {
        level: "error",
        file: "templates/common/scripts/SCRIPTS.md",
        message: `Check B projection: mirror registry span drifted from the generated projection (${expected.split("\n").length} expected lines vs ${actual.split("\n").length} on disk)`,
        fix: "bun scripts/generate-scripts-mirror.ts",
      },
    ];
  }
  return [];
}

export async function runCheckBProjection(): Promise<SyncIssue[]> {
  if (!IS_WORKSPACE_ROOT) return [];
  if (!existsSync(TEMPLATE_SCRIPTS_MD)) return [];

  const generatorPath = join(ROOT, "scripts", "generate-scripts-mirror.ts");
  if (!existsSync(generatorPath)) return [];

  try {
    const generator = await import(generatorPath);
    const expected: string = generator.buildMirrorRegistrySpan(
      readFileSync(SCRIPTS_MD, "utf-8"),
      join(ROOT, "templates", "common", "scripts"),
    );
    const actual: string | null = generator.extractRegistrySpan(readFileSync(TEMPLATE_SCRIPTS_MD, "utf-8"));
    return compareMirrorProjection(expected, actual);
  } catch (e) {
    return [
      {
        level: "error",
        file: "scripts/generate-scripts-mirror.ts",
        message: `Check B projection: generator import/build failed: ${e instanceof Error ? e.message : String(e)}`,
        fix: "Fix the generator error reported above",
      },
    ];
  }
}

/**
 * Check X: Scan templates/common/scripts/ for references to L0-only scripts.
 * If an L0-only script is called from a templates/common script, that is a
 * deployment contract violation — the L0-only script won't exist in generated projects.
 */
/**
 * Intentional cross-references: L1 scripts that reference L0-only scripts
 * in a context-guarded or string-only way (not a real deployment violation).
 * Format: 'l1-script-base:l0-script-base'
 */
const INTENTIONAL_CROSS_REFS = new Set([
  "audit:tag-template", // audit.ts: string mention in warning message only
  "dev-sync:propagate-to-templates", // dev-sync.ts: called only inside isL0Context guard
  "audit:propagate-to-templates", // audit.ts: comment reference only (replaced checkScriptSync)
  "lifecycle-sync-audit:propagate-to-templates", // lifecycle-sync-audit.ts: string mention in Check C fix hint only (re-sync advice; the hint never runs the L0 script)
  "lifecycle-sync-audit:tag-template", // lifecycle-sync-audit.ts: string mention in the Check J2 release-pending hint only (the L0-only tag publisher; the hint never runs the L0 script — v1.23.0)
  "lifecycle-sync-audit:generate-scripts-mirror", // lifecycle-sync-audit.ts: string mention in Check B projection-arm fix hint only (v1.16.0); the arm itself is existsSync-guarded and the dynamic import runs only at L0 where the L0-only generator exists
  "create-l3-scaffold:generate-version-manifest", // L0-workflow coordination; reference only in L1 copy
  "list-template-versions:tag-template", // L0-workflow coordination; reference only in L1 copy
  "new-project:list-template-versions", // L0-workflow coordination; reference only in L1 copy
  "pre-commit:validate-templates", // pre-commit.ts: guarded by existsSync — skipped when L0 script absent
  "pre-commit:fix-script-versions", // pre-commit.ts: guarded by existsSync — string in error hint only
  "verify-skills:upgrade-project", // verify-skills.ts: warning string mention only
  "validate-variant-readiness:upgrade-project", // L0-workflow coordination; existsSync-guarded SKIP in L1/project contexts (T-20261005-022)
  "validate-variant-readiness:validate-variant-claims", // L0-workflow coordination; existsSync-guarded SKIP in L1/project contexts (T-20261005-022)
  "validate-variant-readiness:fleet-script-parity", // L0-workflow coordination; the row runs the FLEET checkout's own script, absent in projects (T-20261005-022)
  "upgrade-project:helpers/write-scripts-snapshot", // upgrade-project.ts: post-upgrade snapshot regeneration spawns the L0-only helper behind an existsSync guard (T-20261011-014 landing)
  "audit:spec-register", // audit.ts: string mention in warning message only (--spec-check mode)
  "audit:upgrade-project",
  "audit:render-commands", // audit.ts: command-parity WARN hint names render-commands.ts, existsSync-guarded on the renderer file (T-20261013-009 phase 2; L0+L1 delivered so the reference resolves in generated projects)                        // audit.ts: guarded by existsSync('Projects') — checkProjectDocMarkerDrift skips entirely when Projects/ is absent (gitignored, L0-dev-machine-only directory; scaffolded/L1 projects have no Projects/ to check)
  "audit:validate-ticket-doc-commands", // audit.ts: spawnSync guarded by existsSync — skipped when the L0-only lint is absent (T-20261002-008)
  "dev-sync:ticket", // dev-sync.ts 3.88 Arm A fix string (v1.59.0): guidance TEXT only — instructs the operator to run the workspace-root ticket CLI's mirror-store subcommand (the L0-only ticket CLI; T-20261129-028); the hint never executes the script and L1-delivered projects intentionally have no ticket CLI
  "ticket-drift:ticket", // helpers/ticket-drift.ts fatal fix string (v1.2.0): same guidance-TEXT class as dev-sync:ticket — names the L0-only ticket CLI's mirror-store remedy for fresh worktrees (T-20261129-028); string mention only, never executed
  "audit:sync-variant-settings", // audit.ts: spawnSync guarded by existsSync — skipped when the L0-only sync is absent (T-20261002-011)
  "audit:test-platform-parity", // audit.ts: guarded by existsSync — skipped when L0 script absent (L3/L1 projects have no templates/ to test parity on)
  "dev-sync:sync-skill-registries", // dev-sync.ts step 4.63: guarded by isWorkspaceRoot + existsSync — registry convergence is workspace-root-only (W5, spec docs/designs/2026-09-25-registry-policy-completeness-design.md)
  "validate-templates:sync-skill-registries", // validate-templates.ts VA-08: string mention in the fix hint only (the L0-only remediation command; W5)
  "dev-sync:verify-adr-governance", // dev-sync.ts step 3.97: guarded by existsSync — skipped when L0 validator absent (ADR-0059 Stage 2 gate; scaffolded projects have no docs/adr corpus)
  "dev-sync:generate-skill-graph", // dev-sync.ts step 4.65: guarded by existsSync — skipped when L0 generator absent (ADR-0060 skill graph gate; scaffolded projects ship no skill graph tooling)
  "dev-sync:verify-skill-graph", // dev-sync.ts step 4.65: guarded by existsSync — skipped when L0 verifier absent (ADR-0060 skill graph gate; scaffolded projects ship no skill graph tooling)
  "dev-sync:sync-template-deps", // dev-sync.ts step 4.52: called only inside isWorkspaceRoot guard (same shape as dev-sync:propagate-to-templates; template dep mirror is L0-only tooling)
  "dev-sync:sync-skills-to-l2", // dev-sync.ts steps 3.89c/4.62b: guarded by existsSync("templates") + existsSync("scripts/sync-skills-to-l2.ts") — the L1→L2 shadow healer is workspace-root-only tooling and a delivered copy skips cleanly (T-20261214-002, spec docs/designs/2026-12-14-skill-surface-preconvergence-design.md)
  "dev-sync:skill-dependency-analysis", // dev-sync.ts step 3.96c: full health report pass is non-fatal + existsSync-guarded; skill-session-review.ts itself is L0+L1 (ADR-0067) so needs no entry
  "skill-session-review:skill-dependency-analysis", // skill-session-review.ts: per-skill re-analysis is existsSync-guarded (import.meta.dir sibling check) and skips in L1/L3 where the analyzer is absent (ADR-0067 §Decision 5)
  "audit:sync-template-deps", // audit.ts: string mention in FAIL fix hint only; checkTemplateDependencyMirror skips entirely when templates/common/package.json is absent (L1/L3)
  "upgrade-project:validate-variant-readiness", // upgrade-project.ts: Variant Readiness Gate is existsSync-guarded — the gate runs only at a workspace root where the L0 validator exists (surfaced when the L1 copy caught up to v1.18.0)
  "audit:check-upgrade-coverage", // audit.ts: upgrade coverage gate (ADR-0073) is existsSync-guarded — the checker is L0-only and the gate self-skips when scripts/check-upgrade-coverage.ts is absent (L1/L3 projects)
  "audit:audit-country-assets", // audit.ts: country-scoped asset / profile drift gate (v2.77.0, design 2026-12-06-country-asset-drift-gate-design.md) is existsSync-guarded on BOTH the L0-only auditor and the fleet root Projects/ — only a workspace checkout runs it; L1/L3 copies have neither and self-skip
  "orca-dispatch:upgrade-project", // orca-dispatch.ts: exit-2 refusal string only (design 2026-12-07-orca-multi-tool-tier-routing §17.3) — guidance TEXT naming the workspace-root upgrade path an operator runs from the fleet checkout; the hint never executes the L0-only script, and a delivered project receives orca_routes through that upgrade run
]);

function runCheckX(): SyncIssue[] {
  const issues: SyncIssue[] = [];
  if (!IS_WORKSPACE_ROOT) return issues;
  if (!existsSync(SCRIPTS_MD)) return issues;

  const rootRegistry = parseScriptsMdRegistry(SCRIPTS_MD);

  // Collect L0-only script base names (without extension)
  const l0OnlyScripts: string[] = [];
  for (const [filename, entry] of rootRegistry) {
    if (entry.layer === "L0-only") {
      l0OnlyScripts.push(filename.replace(/\.(ts|sh|ps1)$/, ""));
    }
  }

  if (l0OnlyScripts.length === 0) return issues;

  // Scan templates/common/scripts/ for references
  const templateScriptsDir = join(ROOT, "templates", "common", "scripts");
  if (!existsSync(templateScriptsDir)) return issues;

  // Recursively collect all .ts files under templateScriptsDir (including helpers/, hooks/, lib/, etc.)
  function collectTsFiles(dir: string, depth = 0): string[] {
    const result: string[] = [];
    if (depth > 8) return result; // symlink-cycle / runaway-recursion bound (T-20260910-026)
    let entries: Dirent<string>[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return result;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue; // never follow links: cycle-safe, no duplicate visits (T-20260910-026)
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        result.push(...collectTsFiles(fullPath, depth + 1));
      } else if (entry.isFile() && entry.name.endsWith(".ts")) {
        result.push(fullPath);
      }
    }
    return result;
  }

  const tsFiles = collectTsFiles(templateScriptsDir);

  for (const file of tsFiles) {
    let content: string;
    try {
      content = readFileSync(file, "utf-8");
    } catch {
      continue;
    }
    for (const scriptName of l0OnlyScripts) {
      // Match: bun run scripts/<name>, bun scripts/<name>, import from '.../<name>' or '.../<name>.js'
      const patterns = [
        new RegExp(`bun\\s+(?:run\\s+)?scripts\\/${scriptName}`, "g"),
        new RegExp(`import.*from\\s+['"].*\\/${scriptName}(?:\\.js)?['"]`, "g"),
      ];
      for (const pattern of patterns) {
        if (pattern.test(content)) {
          const relFile = file.replace(ROOT + "\\", "").replace(ROOT + "/", "");
          const l1Base = basename(file).replace(/\.(ts|sh|ps1)$/, "");
          // Self-reference: L1 copy of the same script referencing itself is expected
          if (l1Base === scriptName) break;
          if (INTENTIONAL_CROSS_REFS.has(`${l1Base}:${scriptName}`)) break;
          issues.push({
            level: "error",
            file: relFile,
            message: `Check X: L0-only script '${scriptName}' is referenced in ${relFile} — this script won't exist in generated projects`,
            fix: `Either promote '${scriptName}' to 'common' layer and copy to templates/common/scripts/, or remove the reference`,
          });
          break;
        }
      }
    }
  }

  return issues;
}

/**
 * Check D: Scan all .md files for intentional-duplicate annotations.
 * Informational only — never produces errors or warnings.
 *
 * Markers are parsed per line through the shared parser
 * (helpers/markers.ts parseIntentionalDuplicateLine, T-20260912-029): a line
 * registers only when it contains a COMPLETE one-line
 * `<!-- intentional-duplicate: ... -->` comment whose name carries the
 * workspace standards §<digits> grammar — prose that merely mentions the
 * marker syntax stays out of the registry. Registry mapping:
 * source = parsed `source` field (fallback: parsed `name`),
 * reason = parsed `reason` field (fallback: parsed `name`).
 */
function runCheckD(): DuplicateEntry[] {
  const entries: DuplicateEntry[] = [];
  const EXCLUDED = ["node_modules", ".git", "_archive", "memory"];
  // Skip CONSTITUTION.md itself (contains the annotation definition/example, not a real duplicate)

  function walkDir(dir: string, depth = 0): void {
    if (depth > 8) return; // symlink-cycle / runaway-recursion bound (T-20260910-026)
    let items: Dirent<string>[];
    try {
      items = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const item of items) {
      if (item.name.startsWith(".") || EXCLUDED.includes(item.name)) continue;
      if (item.isSymbolicLink()) continue; // never follow links: cycle-safe, no duplicate visits (T-20260910-026)

      const fullPath = join(dir, item.name);

      if (item.isDirectory()) {
        // Skip generated project directories (have AGENTS.md or variant.json)
        if (existsSync(join(fullPath, "AGENTS.md")) || existsSync(join(fullPath, "variant.json"))) {
          continue;
        }
        walkDir(fullPath, depth + 1);
      } else if (item.isFile() && item.name.endsWith(".md")) {
        // Skip CONSTITUTION.md (contains definition example, not a real duplicate)
        if (item.name === "CONSTITUTION.md") continue;
        let content: string;
        try {
          content = readFileSync(fullPath, "utf-8");
        } catch {
          continue;
        }

        // Per-line shared-parser scan (lines scanned in order, so `file`
        // remains a whole-file registry of marker lines).
        for (const line of content.split("\n")) {
          const parsed = parseIntentionalDuplicateLine(line);
          if (!parsed) continue;
          entries.push({
            file: fullPath.replace(ROOT + "\\", "").replace(ROOT + "/", ""),
            source: parsed.source ?? parsed.name ?? "",
            reason: parsed.reason ?? parsed.name ?? "",
          });
        }
      }
    }
  }

  walkDir(ROOT);
  return entries;
}

/**
 * Parse a variant-level SCRIPTS.md registry.
 * Variant SCRIPTS.md format: | script | version | status | description | cli-usage |
 * Returns map of { filename -> version }.
 */
function parseVariantScriptsMd(filePath: string): Map<string, string> {
  const result = new Map<string, string>();
  if (!existsSync(filePath)) return result;

  const content = readFileSync(filePath, "utf-8");
  const registryMatch = content.match(/## Registry\r?\n([\s\S]*?)(?:\r?\n## |\s*$)/);
  if (!registryMatch) return result;

  const lines = registryMatch[1].split("\n");
  for (const line of lines) {
    if (!line.startsWith("|")) continue;
    const cols = line.split("|").map((c) => c.trim());
    if (cols.length < 4) continue;
    const rawName = cols[1];
    if (!rawName.startsWith("`") || rawName === "script") continue;
    const filename = rawName.replace(/`/g, "").trim();
    const version = cols[2];
    if (filename && version && version !== "version" && !version.startsWith("-")) {
      result.set(filename, version);
    }
  }
  return result;
}

/**
 * Check V: Variant script @version consistency.
 * For each variant with script_manifest.local in variant.json,
 * validates that each script's @version comment matches the version
 * in the variant's own scripts/<variant>/SCRIPTS.md registry.
 * See ADR-0033.
 */
function runCheckV(): SyncIssue[] {
  const issues: SyncIssue[] = [];
  if (!IS_WORKSPACE_ROOT) return issues;

  const templatesDir = join(ROOT, "templates");
  if (!existsSync(templatesDir)) return issues;

  let variantDirs: string[];
  try {
    variantDirs = readdirSync(templatesDir)
      .filter((d) => d.startsWith("co-"))
      .map((d) => join(templatesDir, d))
      .filter((d) => statSync(d).isDirectory());
  } catch {
    return issues;
  }

  for (const variantDir of variantDirs) {
    const variantJsonPath = join(variantDir, "variant.json");
    if (!existsSync(variantJsonPath)) continue;

    let variantJson: { script_manifest?: { local?: Array<{ name: string; path: string }> } };
    try {
      variantJson = JSON.parse(readFileSync(variantJsonPath, "utf-8"));
    } catch {
      continue;
    }

    const localScripts = variantJson.script_manifest?.local;
    if (!localScripts || localScripts.length === 0) continue;

    const variantName = basename(variantDir); // e.g. 'co-deck'
    // variant SCRIPTS.md is at: templates/co-deck/scripts/co-deck/SCRIPTS.md
    const variantScriptsMd = join(variantDir, "scripts", variantName, "SCRIPTS.md");

    // Parse variant registry (different column format from L1 SCRIPTS.md)
    const variantRegistry = parseVariantScriptsMd(variantScriptsMd);

    for (const entry of localScripts) {
      const scriptFile = join(variantDir, entry.path);
      if (!existsSync(scriptFile)) continue; // B-03 already catches missing files

      const fileVersion = extractFileVersion(scriptFile);
      // Preserve subdirectory prefix for registry lookup (e.g. "handbook/check-labels.ts")
      // instead of stripping it via basename() (which yields just "check-labels.ts")
      const variantScriptsPrefix = `scripts/${variantName}/`;
      const scriptsStripped = entry.path.replace(/^scripts\//, "");
      const registryKey = entry.path.startsWith(variantScriptsPrefix)
        ? entry.path.slice(variantScriptsPrefix.length)
        : variantRegistry.has(scriptsStripped)
          ? scriptsStripped
          : basename(entry.path);
      const registryVersion = variantRegistry.get(registryKey);

      if (fileVersion === null) {
        issues.push({
          level: "warning",
          file: `templates/${variantName}/${entry.path}`,
          message: `Check V: ${variantName}/${entry.path} — @version header missing (add @version to enable version tracking)`,
        });
        continue;
      }

      if (registryVersion === undefined) {
        issues.push({
          level: "warning",
          file: variantScriptsMd.replace(ROOT + "/", "").replace(ROOT + "\\", ""),
          message: `Check V: ${variantName}/${entry.path} declared in variant.json but not found in ${variantName}/scripts/${variantName}/SCRIPTS.md registry`,
          fix: `Add ${registryKey} to templates/${variantName}/scripts/${variantName}/SCRIPTS.md`,
        });
        continue;
      }

      if (fileVersion !== registryVersion) {
        issues.push({
          level: "error",
          file: `templates/${variantName}/${entry.path}`,
          message: `Check V: ${variantName}/${entry.path} @version ${fileVersion} does not match ${variantName}/SCRIPTS.md entry ${registryVersion}`,
          fix: `Update templates/${variantName}/scripts/${variantName}/SCRIPTS.md version for ${registryKey} from ${registryVersion} to ${fileVersion}`,
        });
      }
    }
  }

  return issues;
}

/**
 * Apply --fix for Check A errors: update version entries in scripts/SCRIPTS.md
 * to match the @version found in each file.
 */
function applyFix(checkAIssues: SyncIssue[]): void {
  const fixable = checkAIssues.filter((i) => i.fixData);
  if (fixable.length === 0) {
    console.log(`${colors.dim}Nothing to fix in scripts/SCRIPTS.md.${colors.reset}`);
    return;
  }

  let content = readFileSync(SCRIPTS_MD, "utf-8");

  for (const issue of fixable) {
    const { scriptName, fileVersion, registryVersion } = issue.fixData!;

    // Replace the version column in the registry row for this script.
    // Row format: | `scriptName` | source | version | ...
    // We use a regex to find the row and replace only the version column.
    const escapedName = scriptName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const escapedVersion = registryVersion.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rowRegex = new RegExp(`(\\|\\s*\`${escapedName}\`\\s*\\|[^|]+\\|\\s*)${escapedVersion}(\\s*\\|)`);

    if (rowRegex.test(content)) {
      content = content.replace(rowRegex, `$1${fileVersion}$2`);
      console.log(
        `${colors.green}✔ Fixed${colors.reset}: ${scriptName} — updated SCRIPTS.md entry ${registryVersion} → ${fileVersion}`,
      );
    } else {
      console.log(`${colors.yellow}⚠  Could not auto-fix${colors.reset}: ${scriptName} (row pattern not matched)`);
    }
  }

  writeFileSync(SCRIPTS_MD, content, "utf-8");
}

/**
 * Run all checks and return the combined result.
 */
async function runAudit(jsonMode = false): Promise<AuditResult> {
  if (!jsonMode) {
    console.log(`${colors.cyan}🔍 Lifecycle Sync Audit${colors.reset}`);
    console.log(`${colors.cyan}========================${colors.reset}`);
    console.log(`${colors.dim}Check A: scripts @version vs SCRIPTS.md registry${colors.reset}`);
    console.log(`${colors.dim}Check B: scripts/SCRIPTS.md vs templates/common/scripts/SCRIPTS.md${colors.reset}`);
    console.log(`${colors.dim}Check C: skills/ vs templates/common/skills/ content${colors.reset}`);
    console.log(`${colors.dim}Check D: intentional-duplicate registry${colors.reset}`);
    console.log(`${colors.dim}Check X: templates/common/scripts/ references to L0-only scripts${colors.reset}`);
    console.log(`${colors.dim}Check V: variant scripts @version vs variant SCRIPTS.md registry${colors.reset}`);
    console.log(`${colors.dim}Check E: lifecycle records Version/Owner vs SKILL.md frontmatter${colors.reset}`);
    console.log(`${colors.dim}Check F: agent tier cross-surface parity (frontmatter anchor)${colors.reset}`);
    console.log(`${colors.dim}Check G: .githooks vs templates/common/.githooks mirror parity${colors.reset}`);
    console.log(`${colors.dim}Check H: script lifecycle record versions vs SCRIPTS.md${colors.reset}`);
    console.log(`${colors.dim}Check I: .claude/settings.json hook drift${colors.reset}`);
    console.log(
      `${colors.dim}Check J: template version-advance discipline (bump-first + release marker)${colors.reset}`,
    );
    console.log("");
  }

  const checkAIssues = runCheckA();
  const checkBIssues = [...runCheckB(), ...(await runCheckBProjection())];
  const checkCIssues = runCheckC();
  const checkXIssues = runCheckX();
  const checkVIssues = runCheckV();
  const checkEIssues = runCheckE();
  const checkFIssues = runCheckF();
  const checkGIssues = runCheckG();
  const checkHIssues = runCheckH();
  const checkIIssues = runCheckI();
  const checkJIssues = runCheckJ();
  const registryEntries = runCheckD();

  if (!jsonMode) {
    if (registryEntries.length === 0) {
      console.log(`${colors.dim}Check D: No intentional duplicates registered.${colors.reset}`);
    } else {
      console.log(`${colors.cyan}Check D: Intentional Duplicate Registry${colors.reset}`);
      console.log(`  Found ${registryEntries.length} intentional duplicate(s):`);
      for (const entry of registryEntries) {
        console.log(`  · ${entry.file} → ${entry.source} (${entry.reason})`);
      }
    }
    console.log("");
  }

  const allErrors = [
    ...checkAIssues.filter((i) => i.level === "error"),
    ...checkBIssues.filter((i) => i.level === "error"),
    ...checkCIssues.filter((i) => i.level === "error"),
    ...checkXIssues.filter((i) => i.level === "error"),
    ...checkVIssues.filter((i) => i.level === "error"),
    ...checkEIssues.filter((i) => i.level === "error"),
    ...checkFIssues.filter((i) => i.level === "error"),
    ...checkGIssues.filter((i) => i.level === "error"),
    ...checkHIssues.filter((i) => i.level === "error"),
    ...checkIIssues.filter((i) => i.level === "error"),
    ...checkJIssues.filter((i) => i.level === "error"),
  ];
  const allWarnings = [
    ...checkAIssues.filter((i) => i.level === "warning"),
    ...checkBIssues.filter((i) => i.level === "warning"),
    ...checkCIssues.filter((i) => i.level === "warning"),
    ...checkXIssues.filter((i) => i.level === "warning"),
    ...checkVIssues.filter((i) => i.level === "warning"),
    ...checkEIssues.filter((i) => i.level === "warning"),
    ...checkFIssues.filter((i) => i.level === "warning"),
    ...checkGIssues.filter((i) => i.level === "warning"),
    ...checkHIssues.filter((i) => i.level === "warning"),
    ...checkIIssues.filter((i) => i.level === "warning"),
    ...checkJIssues.filter((i) => i.level === "warning"),
  ];

  return {
    checksRun: 12,
    errors: allErrors,
    warnings: allWarnings,
    registry: registryEntries,
    passed: allErrors.length === 0,
  };
}

function printResults(result: AuditResult): void {
  for (const error of result.errors) {
    console.log(`${colors.red}✖ ERROR: ${error.message}${colors.reset}`);
    if (error.fix) console.log(`   Fix: ${error.fix}`);
    console.log("");
  }

  for (const warning of result.warnings) {
    console.log(`${colors.yellow}⚠️  WARNING: ${warning.message}${colors.reset}`);
    if (warning.fix) console.log(`   Fix: ${warning.fix}`);
    console.log("");
  }

  console.log(`${colors.cyan}========================${colors.reset}`);
  if (result.passed && result.warnings.length === 0) {
    console.log(
      `${colors.green}✅ All lifecycle sync checks passed. (Check A: formal version consistency only — semantic content not verified)${colors.reset}`,
    );
  } else if (result.passed) {
    console.log(
      `${colors.green}✅ All lifecycle sync checks passed. (Check A: formal version consistency only — semantic content not verified)${colors.reset} ` +
        `${colors.yellow}(${result.warnings.length} warning(s))${colors.reset}`,
    );
  } else {
    console.log(`${colors.red}❌ ${result.errors.length} error(s) found.${colors.reset}`);
  }
}

// CLI interface
const args = process.argv.slice(2);
const jsonMode = args.includes("--json");
const fixMode = args.includes("--fix");

if (import.meta.main) {
  if (fixMode) {
    // In fix mode: run Check A, apply fixes, then re-run full audit to report final state
    console.log(`${colors.cyan}🔧 Lifecycle Sync Audit — Fix Mode${colors.reset}`);
    console.log(`${colors.cyan}====================================${colors.reset}`);
    console.log("");

    const checkAIssues = runCheckA();
    applyFix(checkAIssues.filter((i) => i.level === "error"));
    console.log("");

    // Report remaining issues after fix
    const result = await runAudit(false);
    printResults(result);
    process.exit(result.errors.length > 0 ? 1 : 0);
  } else {
    const result = await runAudit(jsonMode);

    if (jsonMode) {
      // Strip fixData from JSON output (internal only)
      const cleanResult = {
        ...result,
        errors: result.errors.map(({ fixData: _fd, ...rest }) => rest),
        warnings: result.warnings.map(({ fixData: _fd, ...rest }) => rest),
        registry: result.registry,
      };
      console.log(JSON.stringify(cleanResult, null, 2));
    } else {
      printResults(result);
    }

    process.exit(result.errors.length > 0 ? 1 : 0);
  }
}
