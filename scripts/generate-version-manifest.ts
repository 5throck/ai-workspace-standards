// @version 1.16.0
// v1.16.0 (2026-12-18, T-20261218-002): platform parity counts report the real tree — Gemini command parity probes `.gemini/commands/<name>.toml` (was `.md`, structurally 0/7), the skills parity numerator counts workspace skills whose four mirrors exist (46/47 instead of 0/47), and script versions use the shared header-first extractor (detect-backport.ts reads 1.0.1, not the mid-file 1.0.0).
// v1.15.0 (2026-12-14 — spec docs/designs/2026-12-14-version-manifest-determinism-design.md):
//          deterministic manifest content. renderManifest() no longer interpolates
//          `new Date().toISOString()` into the `**Generated**:` header line; it emits
//          a fixed provenance pointer instead, because the wall-clock stamp carried no
//          information (the "Last Modified" cells already derive from the committed
//          `git log`, and --check masks the date columns) and rewrote the exact same
//          file line on every /sync, colliding on every parallel PR — GitHub's
//          server-side merge ignores `.gitattributes merge=union`. writeManifest()
//          now compares the rendered bytes against the target file first and returns
//          without writing (no mtime churn, reported "unchanged" by the CLI) when they
//          are already identical; a legacy multi-stamp / timestamped file still
//          differs, so it is rewritten to the single deterministic stamp as before.
//          The exactly-one-`**Generated**:` invariant check is unchanged.
// v1.14.1 (2026-12-02, U-20261201-002 — spec docs/designs/2026-12-02-root-dependency-free-audit-chain-design.md):
//          replaced js-yaml with the shared dependency-free loadYamlSubset
//          engine (scripts/helpers/pm-md-parser.ts) so audit.ts's spawned
//          VERSION_MANIFEST drift check runs with only the root manifest installed.
// v1.14.0 (2026-12-01, T-20261201-002 — spec docs/designs/2026-12-01-validators-manifest-and-changelog-design.md):
//          single-stamp write-path invariant + union-merge duplicate warning.
//          Exported `renderManifest`, `countGeneratedStamps`, and `writeManifest`
//          so in-place regeneration is unit-pinned to emit and write exactly one
//          `**Generated**:` line (collapsing any prior multi-stamp duplicates
//          introduced by `.gitattributes` `merge=union` replays during rebases).
//          `checkManifest()` now logs a visible warning when on-disk manifests
//          carry >1 `**Generated**:` line while preserving D6 `diffManifests`
//          compatibility.
// v1.13.0 (2026-11-28, T-20261127-009): COMMAND_SKILL_EXEMPT gains
//          "security-check" — the variant-specific security-check command
//          (templates/co-develop/.claude/commands/security-check.md, also
//          carried by co-game/co-security) is an intentionally command-only
//          surface: it dispatches agents/security-monitor.md directly and has
//          no orchestration logic of its own beyond the two workflow modes,
//          so a same-name SKILL.md would duplicate the command (the drift rule
//          needs the sanctioned exemption shape per the ticket, not a new
//          skill). Fleet-level exemption; no per-project config.
// v1.12.1 (2026-11-12, U-20261112-009): collectAgents no longer counts locale READMEs (agents/README_ko.md etc.)
//          as agents — same filter as validate-agents.ts isAgentFile (/^README(_\w+)?\.md$/, `_`-prefixed excluded),
//          exported as isAgentFileName for unit pinning.
// v1.12.0 (2026-11-10, design docs/designs/2026-11-09-delivered-scripts-strict-profile-design.md
//          §4.4, U-20261108-001 / DEC-20261109-01): extractScriptDependencies rewritten
//          quote-agnostic and shape-complete. The old three-probe extractor's node-import
//          branch was dead (`/import \* from/` cannot match `import * as x from`), its bun
//          probe never matched a real line, bare builtins (fs/path) were misclassified as
//          external deps, and @scope/pkg was truncated to @scope. New classification:
//          relative skipped; `bun` → bun; `node:<name>` → <name> (protocol stripped, so the
//          import-protocol migration causes no manifest churn); bare builtins → builtin dep
//          (not external); @scope/pkg kept whole; else first path segment. Pinned by
//          tests/unit/extract-script-dependencies.test.ts over the shape corpus.
// v1.11.2 (2026-11-09, P0 correctness fix): the Bun Shell git probe now uses
//          gitCleanEnvForShell() instead of the deleted gitEnvUnset(). Bun Shell's
//          `.env(obj)` REPLACES the child environment, so the unset map ran `git`
//          with no PATH at all (`Executable not found in $PATH`). spawnSync sites
//          keep gitCleanEnv() — spawnSync merges over process.env. See
//          scripts/lib/git-env.ts v1.2.0.
// v1.11.1 (2026-11-09, rogue-commit incident): every git probe runs under
//          scripts/lib/git-env.ts (gitCleanEnv for spawns, gitEnvUnset for the
//          Bun Shell call). Inherited GIT_DIR made resolveRepoRoot() point at the
//          INVOKING repository, so a fixture run generated/wrote the wrong
//          manifest — the same class that produced 10 rogue commits on the PR
//          branch. See scripts/lib/git-env.ts for the incident write-up.
// v1.11.0 (2026-10-28, spec docs/designs/2026-10-28-platform-agent-mirror-design.md,
//          DEC-20261028-06 §4.4): the Agents table Model column renders the
//          registry-resolved model — the agents/*.md SSOT no longer carries a
//          `model:` frontmatter field (single-declaration tier only, ADR-0102),
//          so when the frontmatter field is absent the column resolves the tier
//          through docs/workspace-schema.json models.claude (full registry ID,
//          e.g. claude-opus-5-5) and renders '—' when tier or schema cannot
//          resolve (fail-open, deterministic from the committed schema).
//          detectDrift's "missing tier or model" warning narrows to tier-only:
//          an absent model field is the expected SSOT shape, not drift.
// v1.10.2 (2026-10-28, T-20261028-012 — spec
//           docs/designs/2026-10-28-dev-sync-staged-count-design.md D6):
//           normalizeManifestForCompare collapses any number of pre-existing
//           `**Generated**:` header lines to one placeholder, so a conflicted
//           merge that lands two headers (root PR #1672/#1673 class, commits
//           44532c325 / 44d801b5f) compares clean under --check and self-heals
//           at the next sync's regeneration instead of flagging a phantom line.
// v1.10.1 (2026-10-26, spec
//           docs/designs/2026-10-26-model-registry-platform-coverage-design.md §7):
//           parseAgentFrontmatter resolves the normalized scalar form
//           `tier: high|medium|low` (with the legacy per-platform block still
//           supported during the transition) so the VERSION_MANIFEST Agents
//           table keeps real tier values after the fleet normalizes instead of
//           drifting to 'N/A'. CRLF normalization (v1.6.1) runs before both.
// v1.10.0 (2026-10-01 project review H1): the repo root is resolved ONCE at
//           startup (`git rev-parse --show-toplevel` anchored at the caller's
//           process.cwd() — the walked tree — with a graceful cwd fallback) and
//           passed as `cwd` to EVERY git spawn (`git ls-files`, `git log`,
//           `git rev-parse --is-shallow-repository`). Previously the spawns
//           inherited the process cwd, so invoking the collector logic from a
//           subdirectory resolved the tracked set against the wrong tree and
//           silently corrupted the drift gate (verified in the review).
// v1.9.0 (T-20261001-007): machine-independent enumeration. The collectors now
//           filter candidates against one `git ls-files -z` query, so untracked
//           tool-managed directories (e.g. .claude/skills/graft on a machine
//           where graft installs itself without committing) no longer inflate
//           the counts or flip mirror flags; a clean tracked-only checkout
//           regenerates a byte-identical manifest. A null tracked set (git
//           missing / not a repository) is fail-open, preserving v1.8.0
//           behavior in non-git contexts. isTracked() is exported for unit
//           coverage with an injected set. Follow-up (PR #1271 E2E): per-root
//           fail-open via trackedFilterForRoot() — a walked root carrying ZERO
//           tracked entries is a fresh-scaffold context, not a drift context,
//           so its on-disk candidates are kept; the blanket filter previously
//           stripped every row from a fresh scaffold's manifest (test-new-project
//           E2E: dozens of "missing skills/<name>/" findings).
// v1.8.0 (spec docs/designs/2026-09-25-verifier-platform-expansion-design.md,
//           site 10 / D10): skills platform vocabulary extended to the four
//           mirror era — 'both' keeps meaning claude+gemini exactly (legacy,
//           test-pinned), 'all' means all four mirrors, any other partial
//           combination renders as '+'.joined descending platform names,
//           single-platform presence renders the platform name (agents/codex
//           joined the vocabulary). Command platform gains 'all' when the codex
//           prompts mapping carries the command (ADR-0077 D4). Platform Parity
//           Status section names all four surfaces with per-surface counts.
// v1.7.1: scripts-table sort gained a full-path tiebreaker — basename ties
//           (e.g. scripts/x.ts vs scripts/<variant>/x.ts) previously fell back
//           to readdir insertion order, which differs between macOS and Linux,
//           so the committed manifest and CI's regeneration ordered the tied
//           rows differently and the drift gate failed spuriously.
// v1.7.0 (ADR-0081 / T-20260918-001): --check masks the "Last Modified" columns
//           on BOTH comparison sides unconditionally — the shallow-only gating
//           is gone. Rationale: the cells derive from committed `git log`, but
//           dev-sync generates the manifest (step 4.7) before committing
//           (step 6), so the committed manifest always records the PRE-PR date
//           for every file the PR touches; a full-history CI merge preview then
//           regenerates with the PR commit as last toucher and the date cells
//           drift by one commit whenever the previous toucher predates the PR's
//           day (observed: PR #954 first CI run failed on "1 differing line";
//           recovery needed the eb6901ab convergence commit). Structural rows
//           (name/file/tier/model/version/location/triggers) are still compared
//           literally; published dates remain as informational content.
//           isShallowRepository() is retained (exported, unit-pinned) for
//           potential date-source work but is no longer consulted by --check.
// v1.6.0 (T-20260916-013): shallow-tolerant --check. In a shallow checkout
// v1.6.1 (T-20260917-review): parseAgentFrontmatter normalizes CRLF before tier/model regexes; on Windows working trees the nested `tier:` block parsed as tier=N/A and regenerated a drifting manifest. parseAgentFrontmatter is now exported for CRLF unit coverage.
//           (actions/checkout default depth=1) `git log` has no history, so the
//           per-file "Last Modified" dates fall back to checkout-time values and
//           the committed manifest (generated locally with full history) then
//           PERMANENTLY drifts against CI regeneration, failing the gate no
//           matter what is committed (real case: co-safety Documentation Audit
//           job — its ci.yml was fixed with fetch-depth: 0 during the fleet
//           resync, PR #149). The comparator now detects a shallow repository
//           (`git rev-parse --is-shallow-repository`) and switches to
//           ignoreDateColumns mode: the volatile "Last Modified" cell (column
//           index derived from each table's header row, never a hard-coded
//           position) is masked on BOTH sides, so structural drift (rows
//           added/removed, name/version/path changes) is still caught while the
//           git-depth-dependent dates are ignored. Full-history behavior is
//           byte-identical to v1.5.0 (dates compared). The audit.ts gate spawns
//           `--check` and inherits the fix with no changes of its own.
// v1.5.0 (T-20260915-004, finding M7): (a) scripts/experiments/** is excluded
//           from the CLI script collection (count AND table) — experiment files
//           without a CLI surface previously inflated the Scripts count (93 vs
//           real 92). (b) New `--check` mode: regenerates the manifest in memory
//           and compares it against docs/VERSION_MANIFEST.md on disk (exit 0 on
//           match, exit 1 with a concise line diff on drift). The generation
//           timestamp line (`**Generated**: ...`) is normalized on both sides so
//           the comparison is deterministic. Contexts without a committed
//           manifest self-skip (exit 0), mirroring the ADR-0073 Amendment 1
//           self-skip pattern.
// v1.4.1 (previous)
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { builtinModules } from "node:module";
import { $ } from "bun";
import { loadYamlSubset as yamlLoad } from "./helpers/pm-md-parser.ts";
import { gitCleanEnv, gitCleanEnvForShell } from "./lib/git-env.ts";
import { extractScriptVersionFromContent } from "./helpers/upgrade-versions.ts";

const MANIFEST_PATH = path.join("docs", "VERSION_MANIFEST.md");
const MANIFEST_VERSION = "1.0";

// ── Repo root resolution (2026-10-01 review H1) ──────────────────────────────
// Every git spawn must run against the REPOSITORY ROOT, not whatever directory
// the process happens to sit in: `git ls-files` inside a subdirectory only
// lists that subtree, which silently emptied the tracked set (open in
// trackedFilterForRoot) and corrupted the drift gate. The anchor is
// process.cwd() — the caller's working tree — NOT import.meta.dir: the script
// file may live in an L0 workspace while enumerating a scaffolded project
// checkout, and anchoring at the file's own location would resolve the wrong
// repository. Falls back to process.cwd() itself when git is unavailable or
// this is not a repository (fail-open, same spirit as the v1.9.0 tracked-set
// fail-open); an explicit cwd fallback keeps every git spawn well-defined.
let repoRootCache: string | undefined;

export function resolveRepoRoot(): string {
  if (repoRootCache !== undefined) return repoRootCache;
  try {
    const { status, stdout } = spawnSync("git", ["rev-parse", "--show-toplevel"], {
      encoding: "utf-8",
      cwd: process.cwd(),
      env: gitCleanEnv() as NodeJS.ProcessEnv,
    });
    repoRootCache = status === 0 && stdout.trim() ? stdout.trim() : process.cwd();
  } catch {
    repoRootCache = process.cwd();
  }
  return repoRootCache;
}

const GREEN = "\x1b[32m";
const CYAN = "\x1b[36m";
const RED = "\x1b[31m";
const RESET = "\x1b[0m";

export interface AgentInfo {
  name: string;
  file: string;
  tier: string;
  model: string;
  last_modified: string;
}

// v1.11.0 (spec docs/designs/2026-10-28-platform-agent-mirror-design.md §4.4):
// tier → registry-ID resolution for the Agents table Model column. Cached per
// process; any failure is fail-open (resolveAgentModel renders '—') so manifest
// generation stays deterministic from the committed schema and never blocks on
// a schema hiccup.
let claudeModelsCache: Record<string, string> | null | undefined;
function loadClaudeModels(): Record<string, string> | null {
  if (claudeModelsCache !== undefined) return claudeModelsCache;
  try {
    const schema = JSON.parse(fs.readFileSync(path.join("docs", "workspace-schema.json"), "utf-8")) as {
      models?: Record<string, Record<string, string>>;
    };
    claudeModelsCache = schema.models?.claude ?? null;
  } catch {
    claudeModelsCache = null;
  }
  return claudeModelsCache;
}

/**
 * The Model column value: the frontmatter `model:` field when one is present
 * (pre-sweep shape, back-compat), else the registry-resolved models.claude
 * registry ID for the tier, else '—' when neither can resolve.
 */
function resolveAgentModel(tier: string | undefined, model: string | undefined): string {
  if (model && model !== "N/A") return model;
  if (!tier || tier === "N/A") return "—";
  return loadClaudeModels()?.[tier] ?? "—";
}

export interface SkillInfo {
  name: string;
  version: string;
  location: string;
  platform: string;
  triggers: string[];
  owner: string;
  status?: string;
  parseError?: string;
  /** Raw four-mirror presence; kept alongside the display-oriented `platform` so parity counts see workspace skills too. */
  mirrors?: { claude: boolean; gemini: boolean; agents: boolean; codex: boolean };
}

export interface ScriptInfo {
  name: string;
  version: string;
  location: string;
  dependencies: string[];
}

export interface CommandInfo {
  name: string;
  file: string;
  platform: string;
  skill_integration: string;
}

async function getGitTimestamp(filePath: string): Promise<string> {
  try {
    const { stdout } = await $`git -C ${resolveRepoRoot()} log -1 --format=%ct ${filePath}`
      .env(gitCleanEnvForShell())
      .quiet()
      .nothrow();
    if (!stdout.toString().trim()) return "N/A";
    const timestamp = parseInt(stdout.toString().trim(), 10);
    return new Date(timestamp * 1000).toISOString().split("T")[0];
  } catch {
    return "N/A";
  }
}

/**
 * Shallow-repository detection (T-20260916-013): `git rev-parse
 * --is-shallow-repository` prints "true" for a shallow clone (actions/checkout
 * default depth=1) and "false" for a full one. Anything else — non-zero exit,
 * empty/unexpected output, git missing (spawnSync throws → caught) — is treated
 * as a FULL repository so behavior stays byte-identical to v1.5.0.
 */
export function isShallowRepository(): boolean {
  try {
    const { status, stdout } = spawnSync("git", ["rev-parse", "--is-shallow-repository"], {
      encoding: "utf-8",
      cwd: resolveRepoRoot(),
      env: gitCleanEnv() as NodeJS.ProcessEnv,
    });
    return status === 0 && stdout.trim() === "true";
  } catch {
    return false;
  }
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, "/");
}

/**
 * Trim a YAML scalar and drop a trailing `# comment` (T-20260910-028): the
 * manifest previously leaked inline comments straight into the Tier/Model
 * columns. A `#` only opens a comment when preceded by whitespace (YAML rule),
 * so `a#b`-style values are left intact.
 */
function scalarValue(raw: string): string {
  const hash = raw.indexOf(" #");
  return (hash === -1 ? raw : raw.slice(0, hash)).trim().replace(/\s+/g, " ");
}

export function parseAgentFrontmatter(content: string): { tier?: string; model?: string } {
  // Normalize CRLF first (T-20260917-review): on Windows working trees the
  // nested `tier:` block is `tier:\r\n  claude: ...` and a bare `\n` in the
  // regex silently parsed tier as 'N/A', regenerating a drifting manifest.
  const normalized = content.replace(/\r\n/g, "\n");
  // v1.10.1 (spec 2026-10-26-model-registry-platform-coverage §7): agent
  // frontmatter normalizes to ONE scalar `tier: high|medium|low` line; the
  // legacy per-platform block stays supported during the transition. The two
  // forms are mutually exclusive (the scalar requires inline content, the
  // block requires a bare `tier:` line), so the parse order is irrelevant.
  const tierMatch = /^tier:[ \t]+(.+)$/m.exec(normalized) ?? /^tier:[ \t]*\n[ \t]+claude:[ \t]+(.+)$/m.exec(normalized);
  const modelMatch = /^model:[ \t]+(.+)$/m.exec(normalized);
  return {
    tier: tierMatch ? scalarValue(tierMatch[1]) : "N/A",
    model: modelMatch ? scalarValue(modelMatch[1]) : "N/A",
  };
}

function extractFrontmatterBlock(content: string): string | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  return match ? match[1] : null;
}

export function parseSkillFrontmatter(content: string): {
  version?: string;
  triggers?: string[];
  owner?: string;
  status?: string;
  parseError?: string;
} {
  const block = extractFrontmatterBlock(content);
  if (!block) {
    return { parseError: "No YAML frontmatter block found" };
  }

  let doc: any;
  try {
    doc = yamlLoad(block);
  } catch (err) {
    return { parseError: err instanceof Error ? err.message : String(err) };
  }

  if (!doc || typeof doc !== "object") {
    return { parseError: "Frontmatter did not parse to an object" };
  }

  const rawTriggers = doc.metadata?.triggers ?? doc.triggers;
  const triggers = Array.isArray(rawTriggers) ? rawTriggers.map((t: unknown) => String(t).trim()).filter(Boolean) : [];

  return {
    version: doc.version !== undefined ? String(doc.version).trim() : undefined,
    triggers,
    owner: doc.owner !== undefined ? String(doc.owner).trim() : undefined,
    status: doc.status !== undefined ? String(doc.status).trim() : undefined,
  };
}

export function extractScriptVersion(content: string): string {
  return extractScriptVersionFromContent(content) || "N/A";
}

/**
 * Import-statement scanner used by extractScriptDependencies. Quote-agnostic
 * (['"]) and shape-complete over the real corpus: namespace
 * (`import * as fs from "node:fs"`), default (`import x from "y"`),
 * default+named mixed (`import x, { a } from "y"`), named — including
 * multi-line named bodies (`import {\n a,\n b\n} from "node:fs"`; ~290 closer
 * lines across scripts/ as of 2026-11-09) — and bare side-effect
 * (`import "y"`). The statement must start at line start (^) so prose
 * mentioning imports is not matched; the `[^}]*` character class is
 * newline-permitting, which is what lets the named-import clause span lines
 * (design 2026-11-09-delivered-scripts-strict-profile-design §4.4).
 */
const IMPORT_STATEMENT_RE =
  /^import\s+(?:type\s+)?(?:\*\s+as\s+[\w$]+|[\w$]+\s*,\s*\{[^}]*\}|\{[^}]*\}|[\w$]+)?\s*(?:from\s*)?['"]([^'"]+)['"]/gm;

/**
 * extractScriptDependencies — quote-agnostic, shape-complete import classification
 * (design 2026-11-09-delivered-scripts-strict-profile-design §4.4, U-20261108-001).
 *
 * Replaces the previous three-probe extractor whose node-import branch was dead
 * (`/import \* from/` cannot match the real `import * as x from` shape), whose
 * bun probe never matched a real line (`/^\$ from 'bun'$/`), and which classified
 * bare builtins as external deps and truncated `@scope/pkg` to `@scope`.
 *
 * Classification (first match wins):
 *   - relative (`./x`, `../x`, `/x`)      → skipped (in-repo or absolute)
 *   - specifier `bun`                     → dep `bun`
 *   - `node:<name>` / `node:<name>/sub`   → dep `<name>` (protocol stripped — the
 *     manifest's deps column keeps rendering builtin names, so an import-protocol
 *     migration causes no VERSION_MANIFEST churn)
 *   - bare Node builtin (`fs`, `path`, …) → dep `<name>` (builtin, NOT external —
 *     the previous misclassification; list from node:module builtinModules)
 *   - `@scope/pkg` (and subpaths)         → dep `@scope/pkg` (full scoped name)
 *   - anything else                       → dep `<first-path-segment>` (external)
 */
export function extractScriptDependencies(content: string): string[] {
  const deps = new Set<string>();
  const builtins = new Set(builtinModules);
  for (const match of content.matchAll(IMPORT_STATEMENT_RE)) {
    const spec = match[1];
    if (!spec || spec.startsWith(".") || spec.startsWith("/")) continue;
    if (spec === "bun") {
      deps.add("bun");
      continue;
    }
    if (spec.startsWith("node:")) {
      deps.add(spec.slice("node:".length).split("/")[0]);
      continue;
    }
    const firstSegment = spec.split("/")[0];
    if (builtins.has(firstSegment)) {
      deps.add(firstSegment);
      continue;
    }
    if (firstSegment.startsWith("@")) {
      const segments = spec.split("/");
      if (segments.length >= 2) deps.add(`${segments[0]}/${segments[1]}`);
      continue;
    }
    deps.add(firstSegment);
  }
  return Array.from(deps).sort();
}

// Simple, single-action commands with no orchestration logic — intentionally
// have no dedicated SKILL.md. See detectDrift() for rationale.
// commit-push-pr: pure redirect stub to /sync (workspace enforcement banner);
// flagged as drift in variants that lack the source-command-<name> alias skill
// (fixed at L0 because core scripts are immutable at L2/L3).
// T-20261001-007: the manifest must be machine-independent. Tools (e.g. graft)
// install skill directories into .claude/skills/ without committing them, so a
// machine carrying such untracked directories counted more skills than a clean
// tracked-only checkout and the --check drift gate failed on whichever side
// regenerated. One `git ls-files -z` query builds the tracked set; collectors
// drop any candidate that is not in it. Cached per process.
let trackedFilesCache: Set<string> | null | undefined;

export function getTrackedFiles(): Set<string> | null {
  if (trackedFilesCache !== undefined) return trackedFilesCache;
  try {
    const { status, stdout } = spawnSync("git", ["ls-files", "-z"], {
      encoding: "utf-8",
      cwd: resolveRepoRoot(),
      env: gitCleanEnv() as NodeJS.ProcessEnv,
    });
    trackedFilesCache = status === 0 ? new Set(stdout.split("\0").filter(Boolean).map(normalizePath)) : null;
  } catch {
    trackedFilesCache = null;
  }
  return trackedFilesCache;
}

/**
 * True when filePath is git-tracked. Untracked (tool-managed) files must never
 * enter the manifest. A null tracked set (git unavailable / not a repository)
 * is fail-open: every candidate passes, preserving v1.8.0 behavior in
 * non-git contexts. Exported for unit coverage with an injected set.
 */
export function isTracked(tracked: Set<string> | null, filePath: string): boolean {
  if (tracked === null) return true;
  return tracked.has(normalizePath(filePath));
}

/**
 * Per-root fail-open (T-20261001-007 follow-up, PR #1271 E2E): a freshly
 * scaffolded project has ZERO tracked files, so the blanket tracked-set filter
 * stripped every skill/agent/script/command from the generated manifest and
 * registry-parity checks failed with dozens of "missing skills/<name>/"
 * findings. A root that carries no tracked entries is a fresh-scaffold
 * context, not a drift context — enumeration must keep its on-disk candidates.
 * When at least one entry under the root IS tracked (the workspace case:
 * .claude/skills with 56 committed + graft untracked), the filter applies
 * normally. Returns a per-path predicate scoped to one walked root.
 */
export function trackedFilterForRoot(tracked: Set<string> | null, root: string): (filePath: string) => boolean {
  if (tracked === null) return () => true;
  const prefix = normalizePath(root) + "/";
  let anyTracked = false;
  for (const file of tracked) {
    if (file.startsWith(prefix)) {
      anyTracked = true;
      break;
    }
  }
  if (!anyTracked) return () => true;
  return (filePath) => tracked.has(normalizePath(filePath));
}

// T-20261127-009: "security-check" joins the exempt set — the variant-specific
// command dispatches agents/security-monitor.md and is command-only by design
// (no same-name skill; a SKILL.md would duplicate the command surface).
const COMMAND_SKILL_EXEMPT = new Set([
  "changelog",
  "meeting",
  "memlog",
  "new-task",
  "commit-push-pr",
  "security-check",
]);
// Empty since the ADR-0076 amendment moved graft (its only entry) into the skills/ SSOT with
// full workspace lifecycle frontmatter. Kept as the mechanism for a future tool-owned skill.
const SKILL_METADATA_EXEMPT = new Set<string>();

function hasGeminiParitySkip(content: string): boolean {
  return /^gemini-parity:\s*skip/m.test(content);
}

// Same predicate as validate-agents.ts isAgentFile (inlined: that module runs validation on import).
export function isAgentFileName(file: string): boolean {
  return file.endsWith(".md") && !/^README(_\w+)?\.md$/.test(file) && !file.startsWith("_");
}

async function collectAgents(): Promise<AgentInfo[]> {
  const agents: AgentInfo[] = [];
  const agentsDir = "agents";
  if (!fs.existsSync(agentsDir)) return agents;
  const tracked = getTrackedFiles();
  const keep = trackedFilterForRoot(tracked, agentsDir);

  for (const file of fs.readdirSync(agentsDir)) {
    if (!isAgentFileName(file)) continue;
    const filePath = path.join(agentsDir, file);
    if (!keep(filePath)) continue;
    const content = fs.readFileSync(filePath, "utf-8");
    const { tier, model } = parseAgentFrontmatter(content);
    const lastModified = await getGitTimestamp(filePath);
    agents.push({
      name: path.basename(file, ".md"),
      file: normalizePath(filePath),
      tier: tier || "N/A",
      model: resolveAgentModel(tier, model),
      last_modified: lastModified,
    });
  }
  return agents.sort((a, b) => a.name.localeCompare(b.name));
}

// Priority order matches AGENTS.md §6 Skill Resolution Priority: workspace-level
// skills/ is the SSOT; .claude/skills/ carries platform-specific-only skills.
// Each unique skill name is reported exactly once (fixes duplicate drift-issue
// reporting that previously emitted one row/issue per distribution copy).
const SKILL_SCAN_DIRS = ["skills", path.join(".claude", "skills"), path.join("templates", "common", "skills")];

/**
 * Derive the skills-table `platform` vocabulary for one skill (D10):
 *   'workspace' — present in the skills/ SSOT (highest priority, unchanged)
 *   'common'    — common-template scan context without an SSOT copy (unchanged)
 *   'both'      — claude+gemini mirrors exactly (LEGACY value, test-pinned)
 *   'all'       — all four mirrors carry the skill
 *   <name>      — exactly one mirror carries it ('claude' | 'gemini' | 'agents' | 'codex')
 *   n+m         — any other partial combination, '+'.joined in DESCENDING
 *                 platform-name order (e.g. claude+codex → 'codex+claude')
 * @version 1.8.0
 */
export function deriveSkillsPlatform(opts: {
  inWorkspace: boolean;
  inCommonTemplate: boolean;
  mirrors: { claude: boolean; gemini: boolean; agents: boolean; codex: boolean };
}): string {
  if (opts.inWorkspace) return "workspace";
  if (opts.inCommonTemplate) return "common";
  const present = (Object.entries(opts.mirrors) as Array<[string, boolean]>).filter(([, v]) => v).map(([k]) => k);
  if (present.length === 0) return "workspace";
  if (present.length === 4) return "all";
  if (present.length === 2 && present.includes("claude") && present.includes("gemini")) return "both";
  if (present.length === 1) return present[0];
  return [...present].sort((a, b) => b.localeCompare(a)).join("+");
}

/**
 * Derive the commands-table `platform` vocabulary for one command (D10):
 * 'claude' (no mirror carries it) | 'both' (gemini 1:1 mirror, legacy value) |
 * 'all' (gemini mirror AND the codex prompts mapping both carry it).
 * @version 1.8.0
 */
export function deriveCommandPlatform(hasGemini: boolean, hasCodexPrompt: boolean): string {
  if (hasGemini && hasCodexPrompt) return "all";
  if (hasGemini) return "both";
  return "claude";
}

async function collectSkills(): Promise<SkillInfo[]> {
  const seen = new Map<string, SkillInfo>();
  const tracked = getTrackedFiles();
  const keepWorkspace = trackedFilterForRoot(tracked, "skills");
  const keepClaude = trackedFilterForRoot(tracked, path.join(".claude", "skills"));
  const keepGemini = trackedFilterForRoot(tracked, path.join(".gemini", "skills"));
  const keepAgentsMirror = trackedFilterForRoot(tracked, path.join(".agents", "skills"));
  const keepCodex = trackedFilterForRoot(tracked, path.join(".codex", "skills"));

  for (const skillsDir of SKILL_SCAN_DIRS) {
    if (!fs.existsSync(skillsDir)) continue;
    const keep = trackedFilterForRoot(tracked, skillsDir);
    for (const dir of fs.readdirSync(skillsDir)) {
      if (seen.has(dir)) continue; // already recorded from a higher-priority dir
      const skillPath = path.join(skillsDir, dir);
      if (!fs.statSync(skillPath).isDirectory()) continue;
      const skillMd = path.join(skillPath, "SKILL.md");
      if (!fs.existsSync(skillMd)) continue;
      if (!keep(skillMd)) continue;

      const content = fs.readFileSync(skillMd, "utf-8");
      const { version, triggers, owner, status, parseError } = parseSkillFrontmatter(content);

      const inWorkspace =
        fs.existsSync(path.join("skills", dir, "SKILL.md")) && keepWorkspace(path.join("skills", dir, "SKILL.md"));
      const mirrors = {
        claude:
          fs.existsSync(path.join(".claude", "skills", dir, "SKILL.md")) &&
          keepClaude(path.join(".claude", "skills", dir, "SKILL.md")),
        gemini:
          fs.existsSync(path.join(".gemini", "skills", dir, "SKILL.md")) &&
          keepGemini(path.join(".gemini", "skills", dir, "SKILL.md")),
        agents:
          fs.existsSync(path.join(".agents", "skills", dir, "SKILL.md")) &&
          keepAgentsMirror(path.join(".agents", "skills", dir, "SKILL.md")),
        codex:
          fs.existsSync(path.join(".codex", "skills", dir, "SKILL.md")) &&
          keepCodex(path.join(".codex", "skills", dir, "SKILL.md")),
      };
      const inCommonTemplate = skillsDir.startsWith(path.join("templates", "common"));

      const platform = deriveSkillsPlatform({ inWorkspace, inCommonTemplate, mirrors });

      seen.set(dir, {
        name: dir,
        version: version || "N/A",
        location: normalizePath(skillMd),
        platform,
        triggers: triggers || [],
        owner: owner || "N/A",
        status,
        parseError,
        mirrors,
      });
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name));
}

async function collectScripts(): Promise<ScriptInfo[]> {
  const scripts: ScriptInfo[] = [];
  const scriptsDir = "scripts";
  if (!fs.existsSync(scriptsDir)) return scripts;
  const tracked = getTrackedFiles();
  const keep = trackedFilterForRoot(tracked, scriptsDir);

  // Subdirectories excluded from the CLI script collection. Library/helper
  // modules (helpers, lib, validators, hooks) are not standalone executable
  // scripts. scripts/experiments/** holds CLI-less experiment files (T-20260915-004,
  // finding M7) that previously inflated the Scripts count (93 vs real 92).
  // None of these appear in the manifest count or table — scripts/SCRIPTS.md is
  // the full registry.
  const EXCLUDED_SUBDIRS = new Set(["helpers", "lib", "validators", "hooks", "experiments"]);

  function walkDir(dir: string, callback: (filePath: string) => void) {
    for (const item of fs.readdirSync(dir)) {
      const itemPath = path.join(dir, item);
      if (fs.statSync(itemPath).isDirectory()) {
        // Skip excluded subdirectories — their modules are not standalone CLI scripts
        if (EXCLUDED_SUBDIRS.has(item)) continue;
        walkDir(itemPath, callback);
      } else if (item.endsWith(".ts") && keep(itemPath)) {
        callback(itemPath);
      }
    }
  }

  walkDir(scriptsDir, (filePath) => {
    const content = fs.readFileSync(filePath, "utf-8");
    scripts.push({
      name: path.basename(filePath),
      version: extractScriptVersion(content),
      location: normalizePath(filePath),
      dependencies: extractScriptDependencies(content),
    });
  });
  return scripts.sort((a, b) => a.name.localeCompare(b.name) || a.location.localeCompare(b.location));
}

async function collectCommands(): Promise<CommandInfo[]> {
  const commands: CommandInfo[] = [];
  const commandsDir = path.join(".claude", "commands");
  if (!fs.existsSync(commandsDir)) return commands;
  const tracked = getTrackedFiles();
  const keep = trackedFilterForRoot(tracked, commandsDir);
  const keepGemini = trackedFilterForRoot(tracked, path.join(".gemini", "commands"));
  const keepCodex = trackedFilterForRoot(tracked, path.join(".codex", "prompts"));

  for (const file of fs.readdirSync(commandsDir)) {
    if (!file.endsWith(".md")) continue;
    const filePath = path.join(commandsDir, file);
    if (!keep(filePath)) continue;
    const content = fs.readFileSync(filePath, "utf-8");
    const geminiCmd = path.join(".gemini", "commands", file.replace(/\.md$/, ".toml"));
    const hasGemini = fs.existsSync(geminiCmd) && keepGemini(geminiCmd);
    // Codex consumes .claude/commands as .codex/prompts (ADR-0077 D4 mapping)
    const codexPrompt = path.join(".codex", "prompts", file);
    const hasCodexPrompt = fs.existsSync(codexPrompt) && keepCodex(codexPrompt);

    const platform = deriveCommandPlatform(hasGemini, hasCodexPrompt);

    const skillMatch = /^>.*?Skill:\s*(.+?)$/m.exec(content);
    commands.push({
      name: file.replace(".md", ""),
      file: normalizePath(filePath),
      platform,
      skill_integration: skillMatch ? skillMatch[1].trim() : "N/A",
    });
  }
  return commands.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Detects drift issues, each prefixed with a severity level:
 * - [ERROR]: data is unrecoverable (e.g. frontmatter failed to parse) — a
 *   future CI gate can fail the build on ERROR-level drift.
 * - [WARNING]: data parsed successfully but a field is incomplete (e.g. no
 *   triggers defined) — informational, not build-blocking.
 * Issues are deduplicated by their exact text (dedup of skill-name based
 * checks is already guaranteed upstream by collectSkills() returning one
 * entry per unique skill name).
 */
export function detectDrift(agents: AgentInfo[], skills: SkillInfo[], commands: CommandInfo[]): string[] {
  const issues = new Set<string>();

  // Check for agents without tier metadata. v1.11.0 (agent-mirror design
  // §4.4): narrowed to tier-only — an absent frontmatter `model:` field is
  // the expected SSOT shape since the sweep (the Model column resolves the
  // registry instead), so its absence is no longer drift.
  for (const agent of agents) {
    if (agent.tier === "N/A") {
      issues.add(`[WARNING] Agent ${agent.name} missing tier metadata`);
    }
  }

  // Check for skills with unparseable frontmatter or incomplete metadata
  for (const skill of skills) {
    if (SKILL_METADATA_EXEMPT.has(skill.name)) continue;
    if (skill.parseError) {
      issues.add(`[ERROR] Skill ${skill.name} frontmatter YAML parse error: ${skill.parseError}`);
      continue; // version/triggers are unreliable if frontmatter didn't parse
    }
    if (skill.version === "N/A") {
      issues.add(`[WARNING] Skill ${skill.name} missing version`);
    }
    if (skill.triggers.length === 0) {
      issues.add(`[WARNING] Skill ${skill.name} has no triggers defined`);
    }
  }

  // Check for command-skill integration drift. Per CLAUDE.md §2, every
  // .claude/commands/<name>.md file is automatically registered as a
  // <name> Skill — so integration is verified by name match against the
  // collected skills list, not by an in-file "> Skill: ..." annotation
  // (no command file in this repo uses that annotation format, which made
  // the previous check a permanent false positive for every command).
  // Migrated Antigravity source commands are registered under a
  // `source-command-<name>` skill directory (see .claude/skills/source-command-commit-push-pr) —
  // that alias also counts as integrated.
  // COMMAND_SKILL_EXEMPT lists commands that are intentionally simple,
  // single-action helpers (memory-log append, single changelog edit, task
  // creation) with no orchestration logic — they don't warrant a dedicated
  // SKILL.md, so their lack of a matching skill is an accepted state, not
  // drift, and is excluded from the report rather than re-flagged every run.
  const skillNames = new Set(skills.map((s) => s.name));
  for (const cmd of commands) {
    if (COMMAND_SKILL_EXEMPT.has(cmd.name)) continue;
    const integrated = skillNames.has(cmd.name) || skillNames.has(`source-command-${cmd.name}`);
    if (!integrated) {
      issues.add(`[WARNING] Command ${cmd.name} has no matching skill of the same name`);
    }
  }

  return Array.from(issues);
}

interface ManifestData {
  agents: AgentInfo[];
  skills: SkillInfo[];
  scripts: ScriptInfo[];
  commands: CommandInfo[];
  driftIssues: string[];
}

export async function collectManifestData(): Promise<ManifestData> {
  const [agents, skills, scripts, commands] = await Promise.all([
    collectAgents(),
    collectSkills(),
    collectScripts(),
    collectCommands(),
  ]);
  return { agents, skills, scripts, commands, driftIssues: detectDrift(agents, skills, commands) };
}

// The only historically nondeterministic content in the rendered manifest was
// the generation timestamp. Since v1.15.0 the renderer emits a fixed stamp line
// (no wall-clock value), so a manifest regenerated from the same committed tree
// is byte-identical; `--check` still normalizes the line on BOTH sides for
// back-compat with older on-disk manifests and for the duplicate-stamp collapse
// below (T-20260915-004). In shallow mode the volatile "Last Modified" date
// cells are masked on BOTH sides too (T-20260916-013).
const GENERATED_LINE_RE = /^\*\*Generated\*\*: .*$/;
const GENERATED_PLACEHOLDER = "**Generated**: <timestamp>";

// Deterministic stamp line: stable across runs, matches GENERATED_LINE_RE, and
// carries no wall-clock value — provenance lives in git history (spec
// docs/designs/2026-12-14-version-manifest-determinism-design.md).
const GENERATED_STAMP_LINE = "**Generated**: deterministic (from the committed tree; provenance in git history)";

export function normalizeManifestForCompare(content: string): string {
  const normalized = content.split("\n").map((line) => (GENERATED_LINE_RE.test(line) ? GENERATED_PLACEHOLDER : line));
  // Input-collapsing (D6, T-20261028-012): a conflicted merge can land two
  // `**Generated**:` header lines — both sides of the resolution carry their
  // own timestamp line (root PR #1672/#1673 merge class, commits 44532c325 /
  // 44d801b5f). Collapse any number of them to one placeholder so the
  // --check comparison matches the single-header regenerated output and the
  // next sync's regeneration self-heals the duplicate instead of flagging a
  // phantom extra line. A well-formed manifest has exactly one header, so
  // keeping the first occurrence and dropping the rest is lossless.
  const collapsed: string[] = [];
  let seenHeader = false;
  for (const line of normalized) {
    if (line === GENERATED_PLACEHOLDER) {
      if (seenHeader) continue;
      seenHeader = true;
    }
    collapsed.push(line);
  }
  return collapsed.join("\n");
}

// ── Date-column masking (T-20260916-013) ─────────────────────────────────────
// The per-row "Last Modified" value is derived from `git log`, which is
// environment-dependent in a shallow clone (checkout-time fallback / N/A).
// Masking is header-derived, never positional: for every markdown table, the
// header row is scanned for a cell whose text is exactly "Last Modified"
// (case-insensitive) and only that column's DATA cells are replaced. Tables
// without such a header are returned untouched, so adding a date column to
// another table later needs no comparator change.

const DATE_COLUMN_HEADER_RE = /^last modified$/i;
const MASKED_DATE_CELL = "<date>";

/** Split a markdown table row into trimmed cells; null when not a table row. */
function splitTableRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;
  return trimmed
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

function isTableSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell));
}

/**
 * Replace every "Last Modified" DATA cell with a constant placeholder. The
 * column index comes from the current table's header row (first row of each
 * contiguous table block); header and separator rows are never masked.
 */
export function maskDateColumns(content: string): string {
  let dateColumnIndex = -1;
  let sawHeader = false;
  return content
    .split("\n")
    .map((line) => {
      const cells = splitTableRow(line);
      if (!cells) {
        // Blank line / heading / prose: the current table block ends.
        dateColumnIndex = -1;
        sawHeader = false;
        return line;
      }
      if (!sawHeader) {
        sawHeader = true;
        dateColumnIndex = cells.findIndex((cell) => DATE_COLUMN_HEADER_RE.test(cell));
        return line;
      }
      if (isTableSeparatorRow(cells)) return line;
      if (dateColumnIndex >= 0 && cells.length > dateColumnIndex) {
        cells[dateColumnIndex] = MASKED_DATE_CELL;
        return `| ${cells.join(" | ")} |`;
      }
      return line;
    })
    .join("\n");
}

export interface ManifestLineDiff {
  line: number;
  onDisk: string;
  regenerated: string;
}

export interface DiffManifestsOptions {
  /**
   * Date-masked mode (default behavior of --check since ADR-0081 /
   * T-20260918-001): mask the volatile "Last Modified" cells on BOTH sides
   * before comparing, so the git-log-derived dates — which always lag the
   * generating PR's own commit by one commit — are ignored while structural
   * drift (rows added/removed, name/version/path changes) is still caught.
   * Default false at the function level (raw comparison remains available
   * for tests); checkManifest() always passes true.
   */
  ignoreDateColumns?: boolean;
  /** Max reported diffs (default 20). */
  limit?: number;
}

/**
 * Line-wise comparison of the on-disk manifest against a fresh regeneration
 * (both timestamp-normalized; date columns additionally masked on both sides in
 * ignoreDateColumns mode). Line-wise — not LCS — is deliberate: manifest
 * drift is overwhelmingly in-place cell changes (version bumps, counts), and a
 * shifted insertion shows up as the shifted region, which is still actionable.
 * Output is capped at `limit` diffs to keep gate output concise.
 */
export function diffManifests(
  onDisk: string,
  regenerated: string,
  options: DiffManifestsOptions = {},
): ManifestLineDiff[] {
  const limit = options.limit ?? 20;
  const prepare = (content: string): string[] => {
    const normalized = normalizeManifestForCompare(content);
    return (options.ignoreDateColumns ? maskDateColumns(normalized) : normalized).split("\n");
  };
  const diskLines = prepare(onDisk);
  const regenLines = prepare(regenerated);
  const diffs: ManifestLineDiff[] = [];
  const max = Math.max(diskLines.length, regenLines.length);
  for (let i = 0; i < max && diffs.length < limit; i++) {
    if (diskLines[i] !== regenLines[i]) {
      diffs.push({ line: i + 1, onDisk: diskLines[i] ?? "<missing>", regenerated: regenLines[i] ?? "<missing>" });
    }
  }
  return diffs;
}

/** Count `**Generated**:` header lines in a manifest string (T-20261201-002). */
export function countGeneratedStamps(content: string): number {
  return content
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((line) => GENERATED_LINE_RE.test(line)).length;
}

export function renderManifest(data: ManifestData): string {
  const { agents, skills, scripts, commands, driftIssues } = data;

  let markdown = `# VERSION_MANIFEST.md

${GENERATED_STAMP_LINE}
**Manifest Version**: ${MANIFEST_VERSION}
**Location**: ${normalizePath(MANIFEST_PATH)}

---

## Summary

- **Agents**: ${agents.length}
- **Skills**: ${skills.length}
- **Scripts**: ${scripts.length} *(top-level CLI scripts; library/helper modules under \`scripts/lib/\`, \`scripts/helpers/\`, \`scripts/hooks/\`, and \`scripts/validators/\` plus experiment files under \`scripts/experiments/\` are excluded here — \`scripts/SCRIPTS.md\` is the full registry)*
- **Commands**: ${commands.length}

---

## Agents

| Name | File | Tier | Model | Last Modified |
|------|------|------|-------|---------------|
`;

  for (const agent of agents) {
    markdown += `| ${agent.name} | ${normalizePath(agent.file)} | ${agent.tier} | ${agent.model} | ${agent.last_modified} |\n`;
  }

  markdown += `
---

<!-- validate-md-language:allowlist-begin reason="Triggers column embeds verbatim Korean search keywords copied from k-* SKILL.md frontmatter (proper-noun data values, not prose). Generated region — a whole-file lang: ko exception would be dishonest and would un-validate the rest of the manifest, so scripts/validate-md-language.ts exempts only this marked section (T-20260912-015)." -->
## Skills

| Name | Version | Status | Location | Platform | Triggers | Owner |
|------|---------|--------|----------|----------|----------|-------|
`;

  for (const skill of skills) {
    markdown += `| ${skill.name} | ${skill.version} | ${skill.status || "active"} | ${normalizePath(skill.location)} | ${skill.platform} | ${skill.triggers.join(", ") || "N/A"} | ${skill.owner} |\n`;
  }

  markdown += `
<!-- validate-md-language:allowlist-end -->

---

## Scripts

| Name | Version | Location | Dependencies |
|------|---------|----------|--------------|
`;

  for (const script of scripts) {
    markdown += `| ${script.name} | ${script.version} | ${normalizePath(script.location)} | ${script.dependencies.join(", ") || "N/A"} |\n`;
  }

  markdown += `
---

## Commands

| Name | File | Platform | Skill Integration |
|------|------|----------|-------------------|
`;

  for (const cmd of commands) {
    markdown += `| ${cmd.name} | ${normalizePath(cmd.file)} | ${cmd.platform} | ${cmd.skill_integration} |\n`;
  }

  const paritySkills = skills.filter((s) => s.platform !== "common");
  markdown += `
---

## Platform Parity Status

**Checked**: Claude (.claude/), Gemini (.gemini/), Antigravity (.agents/), Codex (.codex/ prompts mapping)

- **Commands with parity (gemini mirror)**: ${commands.filter((c) => c.platform === "both" || c.platform === "all").length} / ${commands.length}
- **Commands with codex prompts mapping**: ${commands.filter((c) => c.platform === "all").length} / ${commands.length}
- **Skills in all four mirrors**: ${paritySkills.filter((s) => (s.mirrors ? s.mirrors.claude && s.mirrors.gemini && s.mirrors.agents && s.mirrors.codex : s.platform === "all")).length} / ${paritySkills.length}
- **Skills in claude+gemini only (both)**: ${paritySkills.filter((s) => (s.mirrors ? s.mirrors.claude && s.mirrors.gemini && !s.mirrors.agents && !s.mirrors.codex : s.platform === "both")).length} / ${paritySkills.length} (common-template skills are parity-exempt)

---

## Drift Detection
`;

  if (driftIssues.length === 0) {
    markdown += `
✅ No drift detected. All components are properly versioned and integrated.
`;
  } else {
    markdown += `
⚠️ **Drift detected**:

`;
    for (const issue of driftIssues) {
      markdown += `- ${issue}\n`;
    }
  }

  return markdown;
}

/**
 * Render and write `manifestPath` in place with exactly one `**Generated**:`
 * header stamp (collapsing any pre-existing union-merge duplicate stamps).
 *
 * Deterministic no-op write (v1.15.0, spec
 * docs/designs/2026-12-14-version-manifest-determinism-design.md): when the
 * target file already carries byte-identical rendered content, nothing is
 * written — no mtime churn, no git-visible change on a sync that changed no
 * version or row. A legacy file (wall-clock stamp, multiple stamps) differs
 * and is rewritten as before. Returns the rendered content either way.
 */
export function writeManifest(data: ManifestData, manifestPath: string = MANIFEST_PATH): string {
  const rendered = renderManifest(data);
  const stamps = countGeneratedStamps(rendered);
  if (stamps !== 1) {
    throw new Error(`VERSION_MANIFEST invariant violated: expected 1 **Generated** stamp, rendered ${stamps}`);
  }
  if (fs.existsSync(manifestPath) && fs.readFileSync(manifestPath, "utf-8") === rendered) {
    return rendered;
  }
  const docsDir = path.dirname(manifestPath);
  if (!fs.existsSync(docsDir)) {
    fs.mkdirSync(docsDir, { recursive: true });
  }
  fs.writeFileSync(manifestPath, rendered, "utf-8");
  return rendered;
}

async function generateManifest() {
  console.log(`${CYAN}Collecting workspace data...${RESET}`);
  const data = await collectManifestData();

  const before = fs.existsSync(MANIFEST_PATH) ? fs.readFileSync(MANIFEST_PATH, "utf-8") : null;
  const rendered = writeManifest(data, MANIFEST_PATH);
  // Deterministic render (v1.15.0): a run that changed no version or row leaves
  // the file (and its mtime) untouched and reports "unchanged" instead of the
  // old per-sync "generated" churn.
  if (before === rendered) {
    console.log(`${CYAN}= Manifest unchanged: ${MANIFEST_PATH} already matches the deterministic render${RESET}`);
  } else {
    console.log(`${GREEN}✓ Manifest generated: ${MANIFEST_PATH}${RESET}`);
  }
  console.log(
    `${GREEN}✓ ${data.agents.length} agents, ${data.skills.length} skills, ${data.scripts.length} scripts, ${data.commands.length} commands${RESET}`,
  );
  if (data.driftIssues.length > 0) {
    console.log(`${CYAN}⚠ ${data.driftIssues.length} drift issues detected${RESET}`);
  }
}

// --check reconciliation gate (T-20260915-004): regenerate the manifest in
// memory and compare against the committed docs/VERSION_MANIFEST.md. Exit 0 on
// match (or self-skip when this context carries no committed manifest —
// mirroring the ADR-0073 Amendment 1 self-skip pattern), exit 1 with a concise
// diff list on drift. audit.ts auto-activates this gate in the same style as
// the skill-graph drift gate (ADR-0060).
async function checkManifest(): Promise<void> {
  if (!fs.existsSync(MANIFEST_PATH)) {
    console.log(
      `${CYAN}VERSION_MANIFEST check: ${MANIFEST_PATH} not present in this context — skipping (exit 0)${RESET}`,
    );
    return;
  }
  const data = await collectManifestData();
  const regenerated = renderManifest(data);
  const onDisk = fs.readFileSync(MANIFEST_PATH, "utf-8");
  const diskStamps = countGeneratedStamps(onDisk);
  if (diskStamps > 1) {
    console.warn(
      `${CYAN}⚠ VERSION_MANIFEST has ${diskStamps} **Generated** header lines (union-merge artifact) — run bun scripts/generate-version-manifest.ts to collapse to one${RESET}`,
    );
  }
  // Date-column masking (ADR-0081 / T-20260918-001): the "Last Modified"
  // cells derive from committed `git log`, but the manifest is generated
  // BEFORE the commit that touches these files (dev-sync step 4.7 vs 6), so
  // the recorded dates always lag the PR's own commit by one commit and
  // drift on CI merge previews across day boundaries. The comparison drops
  // the date columns (masked on BOTH sides) unconditionally and verifies
  // structural content only; published dates remain informational.
  console.log(`ℹ️ Last Modified columns excluded from comparison (informational; ADR-0081/T-20260918-001)`);
  const diffs = diffManifests(onDisk, regenerated, { ignoreDateColumns: true });
  if (diffs.length === 0) {
    console.log(`${GREEN}✓ VERSION_MANIFEST check: ${MANIFEST_PATH} matches the regenerated output${RESET}`);
    return;
  }
  const truncated = diffs.length >= 20;
  console.error(
    `${RED}✗ VERSION_MANIFEST drift: ${MANIFEST_PATH} is stale (${truncated ? "20+" : diffs.length} differing line(s)) — run bun scripts/generate-version-manifest.ts, review, and commit${RESET}`,
  );
  for (const d of diffs.slice(0, 10)) {
    console.error(`  line ${d.line}:`);
    console.error(`    disk: ${d.onDisk.slice(0, 160)}`);
    console.error(`    regen: ${d.regenerated.slice(0, 160)}`);
  }
  process.exit(1);
}

if (import.meta.main) {
  if (process.argv.slice(2).includes("--check")) {
    checkManifest().catch((err) => {
      console.error(err);
      process.exit(1);
    });
  } else {
    generateManifest().catch(console.error);
  }
}
