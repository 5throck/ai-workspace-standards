#!/usr/bin/env bun
/**
 * gateguard-fact-force.ts — Pre-edit fact-forcing quality gate.
 * Triggered by PreToolUse (Claude Code) or BeforeTool (Gemini CLI).
 * Blocks first edit per file per session until importers are investigated.
 *
 * Platform coverage:
 *   Claude Code CLI  — automatic via PreToolUse hook (ask mode)
 *   Claude Desktop App — should fire via bundled CLI (fallback: prompt)
 *   Gemini CLI       — automatic via BeforeTool hook (deny mode)
 *   Antigravity      — hooks do not fire (prompt enforcement)
 *
 * State semantics: the hook process is spawned fresh on every tool call, so
 * an in-memory Map alone cannot track "first edit" across calls. When the
 * PreToolUse payload carries a `session_id`, seen-file state is persisted to
 * a per-session JSON file under GATEGUARD_STATE_DIR (override) or
 * <os.tmpdir()>/ai-workspace-gateguard, mirroring the pm-role-bootstrap/
 * pm-dispatch-gate marker pattern — so a file gates only on its true first
 * edit in the session, not on every edit. Absent `session_id` (standalone
 * invocation, tests) falls back to the previous in-memory-only behavior.
 * Fail-open throughout: any state read/write error is treated as "not seen
 * yet" / silently dropped and never blocks the edit.
 *
 * @version 1.4.0
 *
 * v1.4.0 (2026-12-04): fix — the documented "first edit per file per
 * session" behavior never worked across real sessions because the hook is
 * re-spawned per tool call and the in-memory Map reset every time, so every
 * edit to a file with importers asked, not just the first (root cause of
 * recurring GateGuard popups reported in session). Seen-file state now
 * persists per `session_id` under a tmp-dir JSON marker file, matching the
 * PM gateway marker convention. No change when `session_id` is absent.
 *
 * v1.3.1 (2026-11-02, Phase 4 hook-delivery wave): version bump only — carries
 * the line-137 comment correction (governance-marker wording, landed at root
 * in 7e7003c0d without a bump) to the L1 delivery source
 * templates/common/scripts/hooks/ (byte-identical modulo the sanctioned
 * CONSTITUTION scrub). The fleet's project copies (@1.3.0) refresh through
 * upgrade-project's version-gated SYNC_IF_NEWER: scripts/ pass, which needed
 * the bump. No behavior change.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const GATEKEEP_TAG = "[GATEGUARD]";

// Session-scoped persisted "seen" state, mirroring the PM gateway marker
// convention (pm-role-bootstrap.ts / pm-dispatch-gate.ts). Lives outside the
// repo on purpose — session state, not source.
const STATE_DIR = process.env.GATEGUARD_STATE_DIR ?? join(tmpdir(), "ai-workspace-gateguard");

// Paths that are safe to edit without importer investigation
const SAFE_PATH_PREFIXES = ["memory/", "CHANGELOG.md", ".git/", "node_modules/"];

// High-value non-code files that should be gated via reference search.
// Lighter gating: searches for filename references instead of importers.
const GOVERNED_CONFIG_PATHS = ["CLAUDE.md", "GEMINI.md", "AGENTS.md", "CONSTITUTION.md", "package.json"];

// Glob patterns passed to git grep to limit file types
const GIT_GREP_GLOBS = ["*.ts", "*.tsx", "*.js", "*.jsx"];

// Timeout for git grep: 3 seconds
const GREP_TIMEOUT_MS = 3000;

// ---------------------------------------------------------------------------
// Module-level state — tracks first edit per file per process.
// The hook is spawned as a new process for every tool call, so this Map
// effectively holds state only for the duration of a single invocation.
// ---------------------------------------------------------------------------

const _firstEditSeen = new Map<string, boolean>();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface SeenState {
  seen?: unknown;
}

/** Sanitized per-session state file path; null when no usable session id. */
function sessionStatePath(sessionId: string | null): string | null {
  if (!sessionId) return null;
  const safe = sessionId.replace(/[^A-Za-z0-9_-]/g, "_");
  if (!safe || !/[A-Za-z0-9_-]/.test(safe)) return null;
  return join(STATE_DIR, `${safe}.json`);
}

/** Load the set of files already gated in this session. Fail-open: any
 * read/parse error is treated as "nothing seen yet". */
function loadSeen(statePath: string | null): Set<string> {
  if (!statePath || !existsSync(statePath)) return new Set();
  try {
    const parsed = JSON.parse(readFileSync(statePath, "utf-8")) as SeenState;
    return new Set(Array.isArray(parsed.seen) ? (parsed.seen as unknown[]).filter((v) => typeof v === "string") : []);
  } catch {
    return new Set();
  }
}

/** Persist the updated seen-set (atomic tmp+rename). Best-effort: a write
 * failure only means this file re-gates next time — never blocks the edit. */
function persistSeen(statePath: string | null, seen: Set<string>): void {
  if (!statePath) return;
  try {
    mkdirSync(STATE_DIR, { recursive: true });
    const tmp = `${statePath}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmp, JSON.stringify({ seen: [...seen] }), "utf-8");
    renameSync(tmp, statePath);
  } catch {
    // fail-open: persistence is an optimization for the gate, not the contract
  }
}

/** Normalize Windows backslashes to forward slashes for consistent matching. */
function normalizePath(p: string): string {
  return p.replace(/\\/g, "/");
}

/** Extract basename without extension (e.g. "my-utils" from "/src/my-utils.ts"). */
function moduleFromPath(filePath: string): string {
  const b = basename(filePath);
  // Strip all extensions: "my-utils.ts" → "my-utils", "index.test.ts" → "index.test"
  const dotIdx = b.indexOf(".");
  return dotIdx === -1 ? b : b.slice(0, dotIdx);
}

/** Check if the file path is in the safe-list and should not be gated. */
function isSafePath(filePath: string): boolean {
  const normalized = normalizePath(filePath);
  return SAFE_PATH_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

/** Check if the file is a governed config file (non-code, reference-based gating). */
function isGovernedConfig(filePath: string): boolean {
  const normalized = normalizePath(filePath);
  return GOVERNED_CONFIG_PATHS.some((name) => normalized.endsWith("/" + name) || normalized === name);
}

/**
 * Synchronous search for importers using git grep via Bun.spawnSync.
 * git grep is fast (only searches tracked files) and avoids the ZCode
 * shell-function grep wrapper that breaks -E regex on this platform.
 * Returns array of matching file paths (unique).
 */
function findImporters(moduleName: string): string[] {
  // Build ERE pattern covering common import/require syntaxes.
  // git grep uses POSIX extended regex by default with -E.
  // Allow optional .ts/.js/.tsx extension between module name and closing quote.
  const extRegex =
    `from ['"].*${moduleName}(\\.[tj]sx?)?['"]` +
    `|require\\(['"].*${moduleName}(\\.[tj]sx?)?['"]\\)` +
    `|import ['"].*${moduleName}(\\.[tj]sx?)?['"]`;

  const args: string[] = ["grep", "-l", "-E", extRegex];
  for (const glob of GIT_GREP_GLOBS) {
    args.push("--", glob);
  }

  const result = Bun.spawnSync(["git", ...args], {
    cwd: process.cwd(),
    timeout: GREP_TIMEOUT_MS,
    stdout: "pipe",
    stderr: "pipe",
  });

  // git grep exit code 1 = no matches (valid, empty result).
  // exit code 128/129 = not in a git repo or other git error.
  // success false with signal = timeout.
  if (!result.success) {
    return [];
  }
  if (result.exitCode === 1 || result.exitCode === 128 || result.exitCode === 129) {
    return [];
  }

  const stdout = result.stdout as Uint8Array;
  const output = new TextDecoder().decode(stdout);
  if (!output.trim()) return [];

  // git grep -l outputs one filepath per line (no colon-separated content).
  const importers = output
    .split("\n")
    .filter(Boolean)
    .map((p) => normalizePath(p));

  return importers;
}

/**
 * Reference-based search for governed config files.
 * Searches for filename references (e.g., "CLAUDE.md" appearing in source code).
 * Returns array of referencing file paths.
 */
function findConfigReferences(filePath: string): string[] {
  const b = basename(filePath);
  // Remove extension for broader matching (e.g., "CONSTITUTION" not just "context.md")
  const baseName = b.includes(".") ? b.slice(0, b.indexOf(".")) : b;

  const args: string[] = ["grep", "-l", "-F", b];
  for (const glob of [...GIT_GREP_GLOBS, "*.md", "*.json", "*.yaml", "*.yml"]) {
    args.push("--", glob);
  }

  const result = Bun.spawnSync(["git", ...args], {
    cwd: process.cwd(),
    timeout: GREP_TIMEOUT_MS,
    stdout: "pipe",
    stderr: "pipe",
  });

  if (!result.success) return [];
  if (result.exitCode === 1 || result.exitCode === 128 || result.exitCode === 129) return [];

  const stdout = result.stdout as Uint8Array;
  const output = new TextDecoder().decode(stdout);
  if (!output.trim()) return [];

  return output
    .split("\n")
    .filter(Boolean)
    .map((p) => normalizePath(p))
    .filter((p) => normalizePath(p) !== normalizePath(filePath)); // Exclude self
}

// ---------------------------------------------------------------------------
// Main — fully synchronous
// ---------------------------------------------------------------------------

function main(): void {
  // 1. Determine platform and mode from CLI flags
  const args = process.argv.slice(2);
  const platformIdx = args.indexOf("--platform");
  const platform: "claude" | "gemini" = platformIdx !== -1 && args[platformIdx + 1] === "gemini" ? "gemini" : "claude";
  const modeIdx = args.indexOf("--mode");
  const mode: "ask" | "deny" = modeIdx !== -1 && args[modeIdx + 1] === "deny" ? "deny" : "ask";

  // 2. Read all of stdin synchronously
  let stdinJson: string;
  try {
    stdinJson = readFileSync(0, "utf-8"); // fd 0 = stdin
  } catch {
    // Cannot read stdin — don't block
    process.exit(0);
    return; // TypeScript unreachable guard
  }

  // 3. Parse JSON
  let data: { tool_name?: string; tool_input?: Record<string, unknown>; session_id?: string };
  try {
    data = JSON.parse(stdinJson) as typeof data;
  } catch {
    // Malformed JSON — don't block
    process.exit(0);
    return;
  }

  // 4. Extract file path based on platform
  const toolInput = data.tool_input ?? {};
  let filePath: string | undefined;

  if (platform === "claude") {
    filePath = toolInput.file_path as string | undefined;
  } else {
    filePath = toolInput.path as string | undefined;
  }

  if (!filePath) {
    process.exit(0);
    return;
  }

  const normalizedFile = normalizePath(filePath);

  // 5. Safe paths pass through without gating
  if (isSafePath(normalizedFile)) {
    process.exit(0);
    return;
  }

  // 6. Check if this is the first edit to this file in this session.
  // Session-scoped persisted state (when session_id is available) survives
  // across the per-call process respawn; the in-memory map is the fallback
  // for standalone invocations (e.g. tests) with no session_id.
  const sessionId = typeof data.session_id === "string" && data.session_id.length > 0 ? data.session_id : null;
  const statePath = sessionStatePath(sessionId);
  const seen = loadSeen(statePath);

  if (seen.has(normalizedFile) || _firstEditSeen.has(normalizedFile)) {
    // Subsequent edit — pass through
    process.exit(0);
    return;
  }

  // Mark as seen (in-memory for this process, persisted for the session)
  _firstEditSeen.set(normalizedFile, true);
  seen.add(normalizedFile);
  persistSeen(statePath, seen);

  // 7. First edit — determine gating strategy
  const isConfig = isGovernedConfig(normalizedFile);
  let references: string[];
  let refLabel: string;

  if (isConfig) {
    // Governed config file — use reference-based search
    references = findConfigReferences(normalizedFile);
    refLabel = "reference(s)";
  } else {
    // Code file — use importer search
    const moduleName = moduleFromPath(normalizedFile);
    references = findImporters(moduleName);
    refLabel = "importer(s)";
  }

  if (references.length === 0) {
    // No references/importers — pass through, no investigation needed
    process.exit(0);
    return;
  }

  // 8. References found — block or ask depending on platform and mode
  const refList = references.join(", ");
  const reason = `${GATEKEEP_TAG} First edit to '${normalizedFile}'. Found ${references.length} ${refLabel}: ${refList}. Investigate ${refLabel} before proceeding.`;

  // Gemini always uses deny mode regardless of --mode flag
  // Claude defaults to ask mode; --mode deny overrides to hard block
  if (platform === "gemini" || mode === "deny") {
    // Hard block — output deny JSON to stdout, exit 2
    const response = { decision: "deny" as const, reason };
    process.stdout.write(JSON.stringify(response) + "\n");
    process.exit(2);
  } else {
    // Claude ask mode (default) — output ask JSON to stdout, exit 0
    const response = { decision: "ask" as const, reason };
    process.stdout.write(JSON.stringify(response) + "\n");
    process.exit(0);
  }
}

// Execute synchronously — no async, no import.meta.main guard needed
// (this script is always the entry point when invoked as a hook)
main();
