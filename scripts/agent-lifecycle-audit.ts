#!/usr/bin/env bun
/**
 * Agent Lifecycle Audit Script
 *
 * Cross-platform agent health checker for Claude Code & Antigravity (Gemini CLI)
 * Checks: orphaned agents, missing frontmatter, status inconsistencies, skill references
 *
 * Usage:
 *   bun scripts/agent-lifecycle-audit.ts
 *   bun scripts/agent-lifecycle-audit.ts --json   # JSON output
 *
 * @version 1.11.0
 *          v1.11.0 (2026-12-06, keep disposition QA): delivered-baseline
 *          tolerance uses the shared schema-aware manifest parser and rejects
 *          unsupported future schemas rather than suppressing lifecycle warnings.
 *          v1.10.1 (2026-12-05, CodeQL js/incomplete-multi-character-sanitization):
 *          AGENTS.md comment-stripping now loops to a fixed point (helpers/sanitize-strings.ts)
 *          instead of a single `.replace()` pass, which could leave a nested `<!--` behind.
 *          v1.10.0 (2026-11-27, spec docs/designs/2026-11-27-fresh-scaffold-staleness-attribution-design.md):
 *          the new-project seed commit (`chore: initial scaffold (new-project)` — the
 *          exact §9.5 subject, new-project.ts v1.33.0) joins SYNC_ONLY_COMMIT_PATTERNS:
 *          a brand-new scaffold's only commit is a machine-generated cut of the
 *          just-audited template tree, so treating it as a content commit made EVERY
 *          delivered file whose template-side last_updated/last_reviewed predates
 *          scaffold day warn on the first verifier run (17/11/12 warnings reproduced
 *          across co-deck/co-develop/co-work scaffolds) — structurally, on every fresh
 *          project. Ruling (design §2): attribute the seed to the delivery pipeline —
 *          the same DEC-20260930-01 ruling-2 principle ("copying template content alone
 *          never makes frontmatter last_updated look stale") and the S2 source-attribution
 *          principle (the stamp belongs to the source review; the copy inherits it).
 *          Fresh scaffolds now yield null (silent), and the FIRST real post-scaffold
 *          content edit re-arms the warning with full force. The exact anchor keeps
 *          legacy hand-scaffold subjects as content commits (existing test pin kept).
 *          skill-lifecycle-audit Check SD imports this helper, so one fix covers both
 *          audits. Roster-registration and template-mirror warnings surfaced by the
 *          same reproduction are separate classes — ticketed, not silenced (design §5).
 *          v1.9.1 (2026-11-12, common-agents CA-3, design 2026-11-12-common-agents-for-common-skills
 *          §5.7): agentNameExists() also resolves owners against templates/common/agents (the
 *          common skill-owner roster), so L0 skills owned by a common agent (design-system-lead,
 *          contract-gate-engineer, automation-engineer) no longer fail Check 12.
 *          v1.9.0 (2026-10-29, spec docs/designs/2026-10-29-delivery-bookkeeping-engine-design.md
 *          §3.A2, DEC-20261029-01 PR2): Check 11 gains the baseline-hash-equality
 *          tolerance — a flagged staleness warning is suppressed to an INFO line
 *          when the file's current bytes hash-match the delivered baseline recorded
 *          in the in-project .claude/last-upgrade-delivery.json manifest (shared
 *          loadDeliveryBaselineManifest / isDeliveredBaselineEqual helpers, consumed
 *          by skill-lifecycle-audit Check SD too). Absent/corrupt/v1-shaped manifest
 *          degrades to the pre-tolerance behavior; at the workspace root (no
 *          manifest) the tolerance is inert. v1.8.0 (2026-10-26, ADR-0102 scalar tier declaration, design
 *          2026-10-26-model-registry-platform-coverage-design §7): Checks 8-10
 *          parse the scalar `tier: high|medium|low` form as the canonical shape
 *          via the shared parseTierDeclaration() (lifecycle-sync-audit 1.19.0);
 *          a legacy uniform per-platform map block stays tolerated during the
 *          transition (existing per-platform checks apply to blocks — uniform
 *          passes, mixed/unknown hit the original Missing/Invalid error paths).
 *          The scalar form previously tripped three false "Missing tier.*"
 *          ERRORs per file. v1.7.0 (2026-10-03, design
 *          2026-10-03-validator-warning-fixes-design):
 *          Check 11 skips metadata-only commits via isMetadataOnlyChange
 *          (amends DEC-20260930-01 ruling 2); v1.6.0 (T-20261001-004): Check 8-10
 *          resolve the tier through the extends chain for extends-stub agents
 *          (delivered pm.md copies inherit tier from their target); stubs whose
 *          template-relative extends cannot be resolved at the audit location are
 *          exempted instead of failing with "Missing tier".
 * @l2-propagate false
 * @last_updated 2026-11-12
 * v1.5.0: Check 11 compares against the newest non-sync-only commit (DEC-20260930-01
 *         ruling 2, T-20260930-024) — `chore(upgrade): template sync`,
 *         `chore(templates): auto-release`, and `propagate sync` cascade commits no
 *         longer make frontmatter last_updated look stale.
 * v1.4.0: In root agents/ directory, any .md with a name: frontmatter key is an agent (description: accepted; excludes README*, AGENTS.md). Check 3 accepts role OR description.
 * v1.3.1: Check 12 gated to IS_WORKSPACE_ROOT — project snapshots keep delivered owners as-is (co-safety virtual domain owners would otherwise fail project-side audits).
 * @license MIT
 *
 * v1.2.0: New Check 11 (T-20260909-004) — WARN when an agent's frontmatter
 *         last_updated is older than the file's last git commit date (archived
 *         agents exempt). CLI dispatch is import-guarded so unit tests can
 *         import the helper functions safely.
 */

import { readFileSync, existsSync, readdirSync, statSync, type Dirent } from "node:fs";
import { join, relative, dirname, basename, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { cwd } from "node:process";
import { parseTierDeclaration, type TierDecl } from "./lifecycle-sync-audit.ts";
import {
  baselineKeyFor,
  parseDeliveryManifest,
  UnsupportedDeliveryManifestVersionError,
} from "./lib/upgrade-policy.ts";
import { stripHtmlComments } from "./helpers/sanitize-strings.ts";

interface AgentFrontmatter {
  name: string;
  role?: string;
  status?: "draft" | "active" | "deprecated" | "archived";
  color?: string;
  description?: string;
  responsibilities?: string[];
  /** Extends-stub pointer to the frontmatter source (delivered pm.md copies). */
  extends?: string;
}

interface AgentIssue {
  level: "error" | "warning";
  file: string;
  message: string;
  fix?: string;
}

interface AuditResult {
  agentsScanned: number;
  errors: AgentIssue[];
  warnings: AgentIssue[];
  summary: string;
  summaryClean: string;
}

// ANSI colors
const colors = {
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  green: "\x1b[32m",
  cyan: "\x1b[36m",
  reset: "\x1b[0m",
  dim: "\x1b[2m",
};

const ROOT = cwd();
const AGENTS_FILE = join(ROOT, "AGENTS.md");
const CONSTITUTION_FILE = join(ROOT, "CONSTITUTION.md");

// Detect if we're at workspace root or in a sub-project
const IS_WORKSPACE_ROOT = existsSync(CONSTITUTION_FILE);

// Platform detection
const PLATFORM = detectPlatform();

function detectPlatform(): "claude-code" | "antigravity" | "unknown" {
  if (existsSync(join(ROOT, "GEMINI.md"))) return "antigravity";
  if (existsSync(join(ROOT, "CLAUDE.md")) || existsSync(join(ROOT, ".claude"))) return "claude-code";
  return "unknown";
}

// Parse AGENTS.md for registered agents
function getRegisteredAgents(): Set<string> {
  const agents = new Set<string>();

  if (!existsSync(AGENTS_FILE)) {
    console.warn(`${colors.yellow}⚠️  AGENTS.md not found${colors.reset}`);
    return agents;
  }

  // Strip HTML comments so placeholder/example rows (e.g. VARIANT-AGENTS scaffolding) aren't mistaken for real registrations
  const content = stripHtmlComments(readFileSync(AGENTS_FILE, "utf-8"));

  // Extract agent names from markdown table links
  const matches = content.matchAll(/\[([^\]]+)\]\(agents\/([^)]+)\.md\)/g);
  for (const match of matches) {
    agents.add(match[2]); // Use the filename without .md
  }

  return agents;
}

// Parse agent frontmatter
function parseAgentFrontmatter(filePath: string): AgentFrontmatter | null {
  try {
    const content = readFileSync(filePath, "utf-8");
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);

    if (!frontmatterMatch) return null;

    const frontmatter: Record<string, unknown> = {};
    const lines = frontmatterMatch[1].split("\n");

    let inTierBlock = false;
    let currentIndentation = 0;

    for (const line of lines) {
      const trimmedLine = line.trim();
      const colonIndex = line.indexOf(":");
      if (colonIndex === -1) continue;

      const indent = line.search(/\S/);
      const key = line.slice(0, colonIndex).trim();
      const value = line.slice(colonIndex + 1).trim();

      // Track if we're entering or leaving a tier block
      if (key === "tier" && value === "" && indent === 0) {
        inTierBlock = true;
        currentIndentation = indent; // Get indentation level
        continue;
      }

      // Check if we've left the tier block (decreased indentation or new top-level key)
      if (
        inTierBlock &&
        indent <= currentIndentation &&
        key !== "claude" &&
        key !== "antigravity" &&
        key !== "gemini-cli"
      ) {
        inTierBlock = false;
      }

      // Ignore nested keys unless we are parsing the tier block
      if (!inTierBlock && indent > 0) {
        continue;
      }

      if (value.startsWith("[") && value.endsWith("]")) {
        frontmatter[key] = value
          .slice(1, -1)
          .split(",")
          .map((v) => v.trim().replace(/^['"]|['"]$/g, ""))
          .filter(Boolean);
      } else if (inTierBlock && (key === "claude" || key === "antigravity" || key === "gemini-cli")) {
        // Handle nested tier fields
        if (!frontmatter["tier"]) {
          frontmatter["tier"] = {};
        }
        // Strip comments and clean the value
        const cleanValue = value
          .split("#")[0]
          .trim()
          .replace(/^['"]|['"]$/g, "");
        (frontmatter["tier"] as Record<string, string>)[key] = cleanValue;
      } else {
        frontmatter[key] = value.replace(/^['"]|['"]$/g, "");
      }
    }

    return frontmatter as unknown as AgentFrontmatter;
  } catch {
    return null;
  }
}

/**
 * T-20261001-004 / v1.8.0 (ADR-0102): resolve the effective tier DECLARATION for
 * an agent file as a shared TierDecl (scalar | legacy block | absent |
 * unparseable) via lifecycle-sync-audit's parseTierDeclaration — one parser for
 * both consumers, no private reimplementation. Extends-stub agents (delivered
 * pm.md copies) inherit frontmatter from their target — a stub legitimately
 * carries no tier of its own. Follows the extends chain (bounded depth,
 * cycle-safe via file identity); returns `absent` when the chain cannot be
 * resolved at this location (project-level stubs whose template-relative
 * extends only resolves in the template tree) — such stubs are EXEMPT from the
 * tier checks rather than failed on inherited metadata.
 */
function resolveEffectiveTierDecl(
  agentFile: string,
  content: string,
  extendsHint: unknown,
  visited: Set<string> = new Set(),
): TierDecl {
  const decl = parseTierDeclaration(content);
  if (decl.kind === "scalar" || decl.kind === "legacy") return decl;
  const extendsPath = typeof extendsHint === "string" ? extendsHint.trim() : "";
  if (!extendsPath) return { kind: "absent" };
  const target = resolve(dirname(agentFile), extendsPath);
  if (visited.has(target) || !existsSync(target)) return { kind: "absent" };
  visited.add(target);
  let targetContent: string;
  try {
    targetContent = readFileSync(target, "utf-8");
  } catch {
    return { kind: "absent" };
  }
  const parentFm = parseAgentFrontmatter(target);
  return resolveEffectiveTierDecl(target, targetContent, parentFm?.extends, visited);
}

// Recursively find all agent files
export function findAgentFiles(dir: string, depth = 0, explicitAgentsDir = false): string[] {
  const agents: string[] = [];

  if (!existsSync(dir)) return agents;
  if (depth > 8) return agents; // symlink-cycle / runaway-recursion bound (T-20260910-026)

  // If project root has an agents/ directory, only scan that (avoids false positives in docs/, etc.)
  if (dir === ROOT) {
    const agentsDir = join(dir, "agents");
    if (existsSync(agentsDir)) {
      return findAgentFiles(agentsDir, 0, true);
    }
    return agents;
  }

  // In sub-project or specific directory: recursive scan
  const entries = readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue; // never follow links: cycle-safe, no duplicate visits (T-20260910-026)
    const fullPath = join(dir, entry.name);

    if (entry.isDirectory()) {
      if (
        entry.name === "node_modules" ||
        entry.name === "_archive" ||
        entry.name === "skills" ||
        entry.name === "commands"
      )
        continue;
      agents.push(...findAgentFiles(fullPath, depth + 1, explicitAgentsDir));
    } else if (
      entry.name.endsWith(".md") &&
      entry.name !== "AGENTS.md" &&
      entry.name !== "README.md" &&
      entry.name !== "SKILL.md"
    ) {
      // Check if it looks like an agent file (has frontmatter with role or color)
      const content = readFileSync(fullPath, "utf-8");
      const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
      if (frontmatterMatch) {
        const fm = frontmatterMatch[1];
        // Inside the explicit agents/ directory, a named frontmatter is enough
        // (project agents use description: and no role:).
        if (explicitAgentsDir) {
          if (/^name:/m.test(fm) && !entry.name.startsWith("README")) agents.push(fullPath);
          continue;
        }
        // Agents have 'role:' or 'color:' in frontmatter; skills have 'description:' instead
        if ((fm.includes("role:") || fm.includes("color:")) && !fm.includes("description: This skill should be used")) {
          agents.push(fullPath);
        }
      }
    }
  }

  return agents;
}

// Find all skills and their owner references
function getSkillOwnerReferences(): Map<string, string[]> {
  const skillOwners = new Map<string, string[]>();

  const skillFiles = findSkillFiles(ROOT);
  for (const skillFile of skillFiles) {
    const frontmatter = parseSkillFrontmatter(skillFile);
    if (frontmatter?.owner) {
      const owners = skillOwners.get(frontmatter.owner) || [];
      owners.push(relative(ROOT, skillFile));
      skillOwners.set(frontmatter.owner, owners);
    }
  }

  return skillOwners;
}

// Find all skill files
function findSkillFiles(dir: string, depth = 0): string[] {
  const skills: string[] = [];

  if (!existsSync(dir)) return skills;

  if (depth > 8) return skills; // symlink-cycle / runaway-recursion bound (T-20260910-026)
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES") return skills; // skip inaccessible dirs (e.g. test scaffolds)
    throw err;
  }

  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue; // never follow links: cycle-safe, no duplicate visits (T-20260910-026)
    const fullPath = join(dir, entry.name);

    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      skills.push(...findSkillFiles(fullPath, depth + 1));
    } else if (entry.name === "SKILL.md") {
      skills.push(fullPath);
    }
  }

  return skills;
}

// Parse skill frontmatter (minimal version)
function parseSkillFrontmatter(filePath: string): { owner?: string } | null {
  try {
    const content = readFileSync(filePath, "utf-8");
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
    if (!frontmatterMatch) return null;

    const ownerMatch = frontmatterMatch[1].match(/^owner:\s*(.+)$/m);
    if (ownerMatch) {
      return { owner: ownerMatch[1].trim() };
    }
    return null;
  } catch {
    return null;
  }
}

// Normalize a frontmatter date value ("2026-08-24", "2026-08-24T00:00:00.000Z")
// to YYYY-MM-DD; null when the value is not calendar-date shaped.
export function parseFrontmatterDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const unquoted = value.replace(/^['"]|['"]$/g, "");
  const m = unquoted.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

// ISO YYYY-MM-DD dates compare correctly as plain strings.
export function isFrontmatterStale(frontmatterDate: string, lastCommitDate: string): boolean {
  return frontmatterDate < lastCommitDate;
}

// ── v1.9.0 A2 baseline-hash-equality tolerance (spec
//    docs/designs/2026-10-29-delivery-bookkeeping-engine-design.md §3.A2,
//    DEC-20261029-01 PR2) ────────────────────────────────────────────────────
// The delivery engine never stamps `last_reviewed` (an engine write is not a
// review), so after every upgrade wave the staleness checks re-flag files whose
// bytes are exactly what the engine delivered. The tolerance: when a flagged
// file's current content hashes to the manifest's recorded delivered baseline
// (baselineKeyFor — lifecycleless form for agents/, raw bytes otherwise), the
// staleness is explained by the delivery and suppressed to an INFO line naming
// the templateVersion. Self-expiring: any genuine project edit changes the
// bytes → hash mismatch → the warning returns. At the workspace root there is
// no manifest (the manifest is written into delivered projects only), so the
// tolerance is inert at L0 and L0's own template-side audits stay strict.

/** The fields of `.claude/last-upgrade-delivery.json` the A2 tolerance consumes
 *  (delivery manifest v2 shape — unknown extra keys are ignored). */
export interface DeliveryBaselineManifest {
  templateVersion: string;
  baselines: Record<string, { hash: string }>;
}

// Read ONCE per audit run (design §6: "Read once per audit run (lazy, cached);
// only on the warning path"). Keyed by root so callers in different audit
// locations never see each other's manifest.
let deliveryManifestCache: { root: string; manifest: DeliveryBaselineManifest | null } | null = null;

/** Unit-test hook — clears the lazy manifest cache. */
export function resetDeliveryManifestCache(): void {
  deliveryManifestCache = null;
}

/**
 * Lazy, cached read of the in-project delivery manifest
 * (`.claude/last-upgrade-delivery.json`). Returns null — and caches the null —
 * when the manifest is absent (workspace root: tolerance inert), unreadable,
 * corrupt JSON, or v1-shaped / structurally wrong (no templateVersion or no
 * baselines object): every degenerate form degrades to the pre-tolerance
 * behavior (no suppression), never to a false suppression.
 */
export function loadDeliveryBaselineManifest(root: string = ROOT): DeliveryBaselineManifest | null {
  if (deliveryManifestCache && deliveryManifestCache.root === root) {
    return deliveryManifestCache.manifest;
  }
  let manifest: DeliveryBaselineManifest | null = null;
  try {
    const parsed = parseDeliveryManifest(
      readFileSync(join(root, ".claude", "last-upgrade-delivery.json"), "utf-8"),
    ) as Partial<DeliveryBaselineManifest> | null;
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof parsed.templateVersion === "string" &&
      parsed.baselines &&
      typeof parsed.baselines === "object"
    ) {
      manifest = { templateVersion: parsed.templateVersion, baselines: parsed.baselines };
    }
  } catch (err) {
    if (err instanceof UnsupportedDeliveryManifestVersionError) throw err;
    manifest = null; // absent / unreadable / corrupt — degrade, never suppress
  }
  deliveryManifestCache = { root, manifest };
  return manifest;
}

/**
 * The A2 tolerance decision for one flagged staleness warning: true only when
 * the manifest records a baseline for `relPath` AND the file's current content
 * hashes to it via baselineKeyFor (the same key form the delivery writer used,
 * so re-stamped `last_updated` dates do not count as drift). Any hash failure
 * is a mismatch — the tolerance can only suppress, never invent.
 */
export function isDeliveredBaselineEqual(
  relPath: string,
  content: string,
  manifest: DeliveryBaselineManifest | null,
): boolean {
  if (!manifest) return false;
  const entry = manifest.baselines[relPath];
  if (!entry || typeof entry.hash !== "string" || !entry.hash) return false;
  try {
    return baselineKeyFor(relPath, content) === entry.hash;
  } catch {
    return false;
  }
}

/** The INFO line that replaces a suppressed staleness warning (design §3.A2) —
 *  names the templateVersion so template-side drift stays visible. */
export function deliveryStalenessInfoLine(
  relPath: string,
  fmDate: string,
  commitDate: string,
  manifest: DeliveryBaselineManifest,
): string {
  return (
    `${relPath}: frontmatter date (${fmDate}) is older than the last git content commit (${commitDate})` +
    ` — staleness explained by delivery v${manifest.templateVersion}` +
    ` — file equals the recorded delivered baseline; review stamp intentionally not engine-managed`
  );
}

// Sync-only commit subjects (DEC-20260930-01 ruling 2, T-20260930-024): pipeline
// cuts that copy template content without a content decision of their own.
// `chore(upgrade): template sync vX` — fleet upgrade delivery into project repos;
// `chore(templates): auto-release vX` — template release cut at L0;
// `... propagate sync ...` — L1 publish cascade into platform mirrors;
// `chore: initial scaffold (new-project)` — the new-project §9.5 seed commit
// (v1.33.0, exact literal subject): a fresh scaffold's only commit is a delivery
// cut of the template tree, so the inherited template stamps must not be judged
// against it (spec docs/designs/2026-11-27-fresh-scaffold-staleness-attribution-design.md;
// fully anchored — legacy hand-scaffold subjects stay content commits).
const SYNC_ONLY_COMMIT_PATTERNS: RegExp[] = [
  /^chore\(upgrade\): template sync\b/i,
  /^chore\(templates\): auto-release\b/i,
  /\bpropagate sync\b/i,
  /^chore: initial scaffold \(new-project\)$/,
];

export function isSyncOnlyCommitSubject(subject: string): boolean {
  return SYNC_ONLY_COMMIT_PATTERNS.some((re) => re.test(subject));
}

/** True when a git diff contains only changes to `last_updated:` lines.
 *  Metadata-only commits are those where every changed line (starting with +/-)
 *  in the hunk body (after @@) matches /^[+-]last_updated:/, excluding diff headers
 *  (diff --git, index, ---, +++, new file, deleted file, old/new mode, similarity, rename)
 *  which appear only before the first @@ line. Empty diffs (mode-only, rename-only)
 *  return false (fail-open). Used by lastContentCommitDate to skip bump commits that
 *  don't represent content changes. */
export function isMetadataOnlyChange(diffText: string): boolean {
  const lines = diffText.split("\n");
  let hasChangedLines = false;
  let inHunk = false;

  for (const line of lines) {
    // Empty lines are always skipped
    if (!line.trim()) continue;

    // "\ No newline at end of file" is metadata, skip it
    if (line.startsWith("\\ ")) continue;

    // @@ marks the start of the hunk body; headers end
    if (line.startsWith("@@")) {
      inHunk = true;
      continue;
    }

    // Before first @@: skip all diff headers
    if (!inHunk) {
      if (line.startsWith("diff --git")) continue;
      if (line.startsWith("index")) continue;
      if (line.startsWith("---")) continue;
      if (line.startsWith("+++")) continue;
      if (line.startsWith("new file")) continue;
      if (line.startsWith("deleted file")) continue;
      if (line.startsWith("old mode")) continue;
      if (line.startsWith("new mode")) continue;
      if (line.startsWith("similarity")) continue;
      if (line.startsWith("rename")) continue;
      // If we encounter something else before @@, skip it
      continue;
    }

    // In hunk body: check if this is a changed line
    if (line.startsWith("+") || line.startsWith("-")) {
      hasChangedLines = true;
      // All changed lines must match /^[+-]last_updated:/
      if (!/^[+-]last_updated:/.test(line)) {
        return false; // Found a changed line that isn't last_updated
      }
    }
  }

  // True only if we found at least one changed line and all are last_updated
  return hasChangedLines;
}

// ── v1.3.0 lifecycle-modernization checks (2026-09-21) ──────────────────────

/** An agent name resolves if a roster entry, an agent file, or a variant agent file exists. */
function agentNameExists(name: string, registeredAgents: Set<string>): boolean {
  if (registeredAgents.has(name)) return true;
  if (existsSync(join(ROOT, "agents", `${name}.md`))) return true;
  if (existsSync(join(ROOT, ".claude", "agents", `${name}.md`))) return true;
  if (existsSync(join(ROOT, "templates", "common", "agents", `${name}.md`))) return true;
  const templatesDir = join(ROOT, "templates");
  if (existsSync(templatesDir)) {
    for (const e of readdirSync(templatesDir, { withFileTypes: true })) {
      if (
        e.isDirectory() &&
        e.name.startsWith("co-") &&
        existsSync(join(templatesDir, e.name, "agents", `${name}.md`))
      ) {
        return true;
      }
    }
  }
  return false;
}

/** Extract list-valued frontmatter entries (handoff_to, handoff_from, …) as name tokens. */
function extractFrontmatterNameList(filePath: string, field: string): string[] {
  try {
    const content = readFileSync(filePath, "utf-8").replace(/\r\n/g, "\n");
    const fm = content.match(/^---\n([\s\S]*?)\n---/);
    if (!fm) return [];
    const names: string[] = [];
    const lines = fm[1].split("\n");
    for (let i = 0; i < lines.length; i++) {
      const inline = lines[i].match(new RegExp(`^${field}:\\s*(.+)$`));
      if (inline) {
        if (inline[1].startsWith("[")) {
          names.push(
            ...inline[1]
              .slice(1, -1)
              .split(",")
              .map((s) => s.trim().replace(/^['"]|['"]$/g, ""))
              .filter(Boolean),
          );
        } else if (inline[1]) {
          names.push(inline[1].trim().replace(/^['"]|['"]$/g, ""));
        }
        continue;
      }
      if (new RegExp(`^${field}:\\s*$`).test(lines[i])) {
        for (let j = i + 1; j < lines.length && /^-\s/.test(lines[j]); j++) {
          names.push(
            lines[j]
              .replace(/^-\s*/, "")
              .trim()
              .replace(/^['"]|['"]$/g, ""),
          );
        }
      }
    }
    return names.filter(Boolean);
  } catch {
    return [];
  }
}

/** Removal-review deadline (ISO date) is in the past. */
export function isRemovalReviewOverdue(removalReview: string | null): boolean {
  if (!removalReview || !/^\d{4}-\d{2}-\d{2}$/.test(removalReview)) return false;
  return new Date(removalReview + "T23:59:59").getTime() <= Date.now();
}

// Read a date-ish frontmatter field directly from the raw frontmatter text. The
// generic parser above only keeps top-level keys, but `last_updated` legitimately
// nests under `lifecycle:` in agent files — a targeted regex catches both layouts.
function extractFrontmatterDate(filePath: string, field: string): string | null {
  try {
    const content = readFileSync(filePath, "utf-8");
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
    if (!frontmatterMatch) return null;
    // Anchor to the non-indented key: `^\s*field:` would match a nested
    // `lifecycle:` block's indented `last_updated:` instead of the top-level key,
    // causing the staleness check to judge the wrong date (U-20261122-009).
    const m = frontmatterMatch[1].match(new RegExp(`^${field}:\\s*['"]?(\\S+)`, "m"));
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

// Last git commit date (YYYY-MM-DD) for a file; null when git is unavailable or the
// file has no commits yet (freshly added, uncommitted).
/** Newest commit touching the file that is not a sync-only pipeline cut
 *  (DEC-20260930-01 ruling 2): upgrade template-sync, auto-release, and
 *  propagate-sync cascade commits are skipped so copying template content
 *  alone never makes frontmatter last_updated look stale. Metadata-only commits
 *  (changing only last_updated: lines) are also skipped per isMetadataOnlyChange.
 *  Returns null when git history is unavailable or every commit touching the file
 *  is sync-only. */
export function lastContentCommitDate(filePath: string, repoCwd: string = cwd()): string | null {
  try {
    const result = spawnSync("git", ["log", "-n", "200", "--format=%H%x09%cs%x09%s", "--", filePath], {
      encoding: "utf-8",
      cwd: repoCwd,
    });
    for (const line of (result.stdout || "").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // Parse: SHA<tab>date<tab>subject
      const parts = trimmed.split("\t");
      if (parts.length < 3) continue;

      const sha = parts[0];
      const date = parts[1];
      const subject = parts.slice(2).join("\t");

      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

      // Skip sync-only commits
      if (isSyncOnlyCommitSubject(subject)) continue;

      // For non-sync-only commits, check if it's metadata-only by running git show
      try {
        const showResult = spawnSync("git", ["show", sha, "-U0", "--format=", "--", filePath], {
          encoding: "utf-8",
          cwd: repoCwd,
        });
        if (showResult.status === 0 && isMetadataOnlyChange(showResult.stdout || "")) {
          // Metadata-only commit; skip it
          continue;
        }
      } catch {
        // git show failed; treat as content commit (fail-open)
      }

      // Return the first non-skipped commit
      return date;
    }
    return null;
  } catch {
    return null;
  }
}

/** True when the named agent exists but is deprecated/archived (non-live). */
function isAgentNonLive(name: string): boolean {
  for (const p of [join(ROOT, "agents", `${name}.md`), join(ROOT, ".claude", "agents", `${name}.md`)]) {
    if (existsSync(p)) {
      const fm = parseAgentFrontmatter(p);
      return fm?.status === "deprecated" || fm?.status === "archived";
    }
  }
  const templatesDir = join(ROOT, "templates");
  if (existsSync(templatesDir)) {
    for (const e of readdirSync(templatesDir, { withFileTypes: true })) {
      if (e.isDirectory() && e.name.startsWith("co-")) {
        const p = join(templatesDir, e.name, "agents", `${name}.md`);
        if (existsSync(p)) {
          const fm = parseAgentFrontmatter(p);
          return fm?.status === "deprecated" || fm?.status === "archived";
        }
      }
    }
  }
  return false;
}

// Main audit function
function auditAgents(jsonMode = false): AuditResult {
  const registeredAgents = getRegisteredAgents();
  const agentFiles = findAgentFiles(ROOT);
  const skillOwnerRefs = getSkillOwnerReferences();

  const errors: AgentIssue[] = [];
  const warnings: AgentIssue[] = [];

  // Skip header in JSON mode
  if (!jsonMode) {
    console.log(`${colors.cyan}🔍 Agent Lifecycle Audit${colors.reset}`);
    console.log(`${colors.cyan}========================${colors.reset}`);
    console.log(`${colors.dim}Platform: ${PLATFORM}${colors.reset}`);
    console.log(`${colors.dim}Location: ${IS_WORKSPACE_ROOT ? "workspace root" : "current project"}${colors.reset}`);
    console.log(`${colors.dim}Agents found: ${agentFiles.length}${colors.reset}`);
    console.log("");
  }

  // Check each agent file
  for (const agentFile of agentFiles) {
    const relPath = relative(ROOT, agentFile).replace(/\\/g, "/");
    // Extract agent name from filename (e.g., "agents/architect.md" -> "architect")
    const agentName = basename(relPath, ".md");
    const frontmatter = parseAgentFrontmatter(agentFile);

    // Check 1: Missing frontmatter
    if (!frontmatter) {
      errors.push({
        level: "error",
        file: relPath,
        message: "No valid frontmatter found",
        fix: "Add YAML frontmatter with name, role, and status",
      });
      continue;
    }

    // Check 2: Missing name
    if (!frontmatter.name) {
      errors.push({
        level: "error",
        file: relPath,
        message: "Missing name in frontmatter",
        fix: "Add 'name: agent-name' to frontmatter",
      });
      continue;
    }

    // Check 3: Missing role
    if (!frontmatter.role && !frontmatter.description) {
      warnings.push({
        level: "warning",
        file: relPath,
        message: "Missing role and description in frontmatter",
        fix: "Add 'role: brief description of agent role' (or 'description:')",
      });
    }

    // Check 4: Missing status
    if (!frontmatter.status) {
      warnings.push({
        level: "warning",
        file: relPath,
        message: "Missing status in frontmatter",
        fix: "Add 'status: active' (or draft/deprecated/archived)",
      });
    }

    // Check 5: Agent not registered in AGENTS.md
    if (!registeredAgents.has(agentName) && frontmatter.status !== "archived") {
      warnings.push({
        level: "warning",
        file: relPath,
        message: `Agent not registered in AGENTS.md`,
        fix: `Add to AGENTS.md agent roster table`,
      });
    }

    // Check 6: Deprecated agents with active skill references
    if (frontmatter.status === "deprecated" || frontmatter.status === "archived") {
      const refs = skillOwnerRefs.get(agentName) || [];
      if (refs.length > 0) {
        errors.push({
          level: "error",
          file: relPath,
          message: `Deprecated agent still referenced by ${refs.length} skill(s)`,
          fix: `Reassign skills: ${refs.slice(0, 3).join(", ")}${refs.length > 3 ? "..." : ""}`,
        });
      }
    }

    // Check 7: Check if agent file is in _archive but status is not archived
    if (relPath.includes("_archive") && frontmatter.status !== "archived") {
      warnings.push({
        level: "warning",
        file: relPath,
        message: "Agent in _archive/ but status not set to archived",
        fix: "Set 'status: archived' in frontmatter",
      });
    }

    // Check 11: Stale last_updated (T-20260909-004) — the file's git history moved
    // past its declared last_updated without the lifecycle metadata being refreshed.
    // Sync-only pipeline commits (upgrade template-sync, auto-release, propagate
    // cascade) are skipped per DEC-20260930-01 ruling 2. Metadata-only commits
    // (changing only last_updated: lines) are also skipped per isMetadataOnlyChange.
    // Archived agents are exempt: stale metadata is expected there by definition.
    // v1.9.0 A2 tolerance (spec 2026-10-29-delivery-bookkeeping-engine-design):
    // a flagged file whose current bytes hash-match the recorded delivered
    // baseline (delivered projects only — L0 has no manifest) is suppressed to
    // an INFO line; PR1's engine re-stamp plus the delivery→landing skew no
    // longer re-flag wave-delivered content, and any genuine project edit
    // breaks the hash and re-arms the warning.
    if (frontmatter.status !== "archived" && !relPath.includes("_archive")) {
      const fmDate = parseFrontmatterDate(extractFrontmatterDate(agentFile, "last_updated"));
      const commitDate = lastContentCommitDate(agentFile);
      if (fmDate && commitDate && isFrontmatterStale(fmDate, commitDate)) {
        const manifest = loadDeliveryBaselineManifest();
        if (isDeliveredBaselineEqual(relPath, readFileSync(agentFile, "utf-8"), manifest)) {
          if (!jsonMode) {
            console.log(`  ℹ️  ${deliveryStalenessInfoLine(relPath, fmDate, commitDate, manifest!)}`);
          }
        } else {
          warnings.push({
            level: "warning",
            file: relPath,
            message: `frontmatter last_updated (${fmDate}) is older than the last git commit (${commitDate})`,
            fix: "Update 'last_updated' in frontmatter to reflect the latest change",
          });
        }
      }
    }

    // Check 4b: status vocabulary (v1.3.0) — `retired` is a legacy alias of `archived`
    const validAgentStatuses = ["draft", "active", "deprecated", "archived"];
    if (frontmatter.status && !validAgentStatuses.includes(String(frontmatter.status))) {
      if (String(frontmatter.status) === "retired") {
        warnings.push({
          level: "warning",
          file: relPath,
          message: "status 'retired' is a legacy alias — use 'archived'",
          fix: "Set 'status: archived' in frontmatter",
        });
      } else {
        errors.push({
          level: "error",
          file: relPath,
          message: `Invalid status value '${frontmatter.status}' (allowed: ${validAgentStatuses.join(" | ")})`,
          fix: `Set status to one of: ${validAgentStatuses.join(", ")}`,
        });
      }
    }

    // Check 13: handoff integrity (v1.3.0) — handoff targets must exist and be live
    for (const field of ["handoff_to", "handoff_from"] as const) {
      for (const target of extractFrontmatterNameList(agentFile, field)) {
        if (!agentNameExists(target, registeredAgents)) {
          errors.push({
            level: "error",
            file: relPath,
            message: `Dangling ${field} reference: agent '${target}' does not exist`,
            fix: `Update or remove the ${field} entry`,
          });
        } else if (isAgentNonLive(target)) {
          errors.push({
            level: "error",
            file: relPath,
            message: `${field} references non-live agent '${target}'`,
            fix: `Re-route the handoff to a live agent`,
          });
        }
      }
    }

    // Check 14: removal-review deadline (v1.3.0) — deprecated agents must carry a
    // future removal_review date, and an expired one blocks until the review runs.
    if (frontmatter.status === "deprecated") {
      const removalReview = parseFrontmatterDate(extractFrontmatterDate(agentFile, "removal_review"));
      if (!removalReview) {
        errors.push({
          level: "error",
          file: relPath,
          message: "Deprecated agent has no removal_review date",
          fix: "Add 'removal_review: YYYY-MM-DD' (default: deprecation + 90 days) to frontmatter",
        });
      } else if (isRemovalReviewOverdue(removalReview)) {
        errors.push({
          level: "error",
          file: relPath,
          message: `Removal review overdue for deprecated agent (removal_review ${removalReview} has passed)`,
          fix: "Run the removal review now: delete (user-approved), archive, or push the date out with a recorded rationale",
        });
      }
    }

    // Check 8 (v1.8.0, ADR-0102): tier validation against the scalar declaration
    // form — the canonical shape is one scalar `tier: high|medium|low`; a legacy
    // per-platform map block is tolerated during the transition (its per-platform
    // checks keep the original semantics: uniform block passes, mixed/unknown hit
    // the Missing/Invalid error paths). Extends-stubs inherit the tier from their
    // target (T-20261001-004): a stub without its own tier is legitimate; follow
    // the chain and exempt the stub when the chain cannot be resolved here.
    const agentContent = readFileSync(agentFile, "utf-8");
    const tierDecl = resolveEffectiveTierDecl(agentFile, agentContent, frontmatter.extends);
    const validTiers = ["high", "medium", "low"];
    if (tierDecl.kind === "scalar") {
      // Check 10 (scalar): tier value must be one of high|medium|low.
      if (!validTiers.includes(tierDecl.tier)) {
        errors.push({
          level: "error",
          file: relPath,
          message: `Invalid tier value: "${tierDecl.tier}"`,
          fix: "Use the ADR-0102 scalar form: 'tier: high', 'tier: medium', or 'tier: low'",
        });
      }
    } else if (tierDecl.kind === "legacy") {
      // Transition fallback: legacy per-platform blocks keep the original
      // Check 9 (missing platforms) / Check 10 (invalid values) semantics.
      const requiredPlatforms = ["claude", "antigravity", "gemini-cli"] as const;
      for (const platform of requiredPlatforms) {
        const value = tierDecl.block[platform];
        if (!value) {
          errors.push({
            level: "error",
            file: relPath,
            message: `Missing tier.${platform} specification`,
            fix: `Add tier.${platform}: high|medium|low to frontmatter`,
          });
        } else if (!validTiers.includes(value)) {
          errors.push({
            level: "error",
            file: relPath,
            message: `Invalid tier.${platform} value: "${value}"`,
            fix: `Use one of: ${validTiers.join(", ")}`,
          });
        }
      }
    } else if (!frontmatter.extends) {
      // Check 8: no tier anywhere on the chain (or unparseable frontmatter).
      errors.push({
        level: "error",
        file: relPath,
        message: "Missing tier field in frontmatter",
        fix: "Add 'tier: high|medium|low' to frontmatter (ADR-0102 scalar form)",
      });
    }
  }

  // Check 8: Agents registered in AGENTS.md but files don't exist
  for (const agentName of registeredAgents) {
    const agentPath1 = join(ROOT, "agents", `${agentName}.md`);
    const agentPath2 = join(ROOT, ".claude", "agents", `${agentName}.md`);
    if (!existsSync(agentPath1) && !existsSync(agentPath2)) {
      errors.push({
        level: "error",
        file: `agents/${agentName}.md`,
        message: "Registered in AGENTS.md but file not found",
        fix: `Create agents/${agentName}.md or remove from AGENTS.md`,
      });
    }
  }

  // Check 12 (v1.3.0): skill `owner:` values on the L0 AUTHORING surface
  // (skills/) naming agents that exist nowhere. Variant-template skills are
  // excluded — several variants declare virtual domain owners (e.g. co-safety's
  // gmp-agent) as an intentional local model, and project copies heal through
  // the upgrade path. The soft orphaned-owner WARN in skill-lifecycle-audit
  // still covers those surfaces.
  for (const [owner, skillPaths] of skillOwnerRefs) {
    if (!IS_WORKSPACE_ROOT) break; // v1.3.1: authoring-surface check — project snapshots keep their owners as delivered
    for (const token of owner.split(/[\s,]+/).filter(Boolean)) {
      if (agentNameExists(token, registeredAgents)) continue;
      const l0Path = skillPaths.find((p) => {
        const norm = p.replace(/\\/g, "/");
        return norm.startsWith("skills/");
      });
      if (l0Path) {
        errors.push({
          level: "error",
          file: l0Path.replace(/\\/g, "/"),
          message: `Skill owner references nonexistent agent: ${token}`,
          fix: `Create agents/${token}.md, or reassign the skill's owner to a live agent`,
        });
      }
    }
  }

  const summary = generateSummary(agentFiles.length, errors.length, warnings.length);

  return {
    agentsScanned: agentFiles.length,
    errors,
    warnings,
    summary: summary.colored,
    summaryClean: summary.clean,
  };
}

function generateSummary(scanned: number, errors: number, warnings: number): { colored: string; clean: string } {
  if (errors === 0 && warnings === 0) {
    return {
      colored: `${colors.green}✓ All ${scanned} agents healthy${colors.reset}`,
      clean: `All ${scanned} agents healthy`,
    };
  }
  return {
    colored:
      `${colors.green}✓ Agents scanned: ${scanned}${colors.reset}` +
      (warnings > 0 ? `\n${colors.yellow}⚠️  Warnings: ${warnings}${colors.reset}` : "") +
      (errors > 0 ? `\n${colors.red}✖ Errors: ${errors}${colors.reset}` : ""),
    clean:
      `Agents scanned: ${scanned}` +
      (warnings > 0 ? `, Warnings: ${warnings}` : "") +
      (errors > 0 ? `, Errors: ${errors}` : ""),
  };
}

function printResults(result: AuditResult): void {
  for (const error of result.errors) {
    console.log(`${colors.red}✖ ERROR: ${error.message}${colors.reset}`);
    console.log(`   File: ${error.file}`);
    if (error.fix) console.log(`   Fix: ${error.fix}`);
    console.log("");
  }

  for (const warning of result.warnings) {
    console.log(`${colors.yellow}⚠️  WARNING: ${warning.message}${colors.reset}`);
    console.log(`   File: ${warning.file}`);
    if (warning.fix) console.log(`   Fix: ${warning.fix}`);
    console.log("");
  }

  console.log(`${colors.cyan}========================${colors.reset}`);
  console.log(result.summary);
}

function printJsonResults(result: AuditResult): void {
  // Output clean JSON without ANSI codes
  const cleanResult = {
    agentsScanned: result.agentsScanned,
    errors: result.errors,
    warnings: result.warnings,
    summary: result.summaryClean,
  };
  console.log(JSON.stringify(cleanResult, null, 2));
}

// CLI interface
const args = process.argv.slice(2);
const jsonMode = args.includes("--json");
const helpMode = args.includes("--help") || args.includes("-h");

// Dispatch is import-guarded so unit tests can import the helper functions without
// triggering a full audit run.
if (import.meta.main) {
  if (helpMode) {
    console.log(`
Agent Lifecycle Audit v1.2.0

Usage:
  bun scripts/agent-lifecycle-audit.ts          # Run audit
  bun scripts/agent-lifecycle-audit.ts --json   # JSON output
  bun scripts/agent-lifecycle-audit.ts --help   # Show this help

Checks:
  ✓ Agents without proper frontmatter
  ✓ Agents not registered in AGENTS.md
  ✓ Registered agents with missing files
  ✓ Deprecated agents with active skill references
  ✓ Archive location vs status consistency
  ✓ Tier declaration validation (ADR-0102 scalar tier: high|medium|low; legacy uniform map blocks tolerated during transition)
  ✓ Stale frontmatter last_updated vs last git commit date (warn)

Platform: ${PLATFORM}
  `);
    process.exit(0);
  }

  const result = auditAgents(jsonMode);

  if (jsonMode) {
    printJsonResults(result);
  } else {
    printResults(result);
  }

  process.exit(result.errors.length > 0 ? 1 : 0);
}
