#!/usr/bin/env bun
/**
 * gateguard-fact-force.ts — Pre-edit fact-forcing quality gate.
 * Triggered by PreToolUse (Claude Code) or BeforeTool (Gemini CLI).
 * Blocks first edit per file per session until importers are investigated.
 *
 * Platform coverage:
 *   Claude Code CLI  — automatic via PreToolUse hook (ask mode)
 *   Claude Desktop App — should fire via bundled CLI (fallback: prompt)
 *   Gemini CLI       — automatic via BeforeTool hook (deny mode), trusted folders only
 *   Antigravity      — hooks do not fire (prompt enforcement)
 *
 * State semantics: every tool call starts a new process, so "already asked" is a
 * marker file, one per session and file, outside the repository. Its name is
 * sha256(session_id + NUL + absolute file path) and its content is the write time.
 *   - ask mode: the marker is written after the edit succeeds (`--record`, started
 *     by the PostToolUse hook post-write-lifecycle-check.ts), so a denied edit
 *     asks again.
 *   - deny mode: the marker is written when the hook denies, so the retry passes.
 *     If it cannot be written, the edit is allowed with a warning on stderr.
 * A marker is valid for 7 days. The directory is GATEGUARD_STATE_DIR, or
 * <os.tmpdir()>/ai-workspace-gateguard. Without a `session_id` there is no marker:
 * ask mode gates every edit, deny mode allows the edit with a warning on stderr.
 * A damaged or unreadable marker counts as absent.
 * GateGuard is a reminder, not a security boundary.
 *
 * @version 1.5.0
 *
 * v1.5.0 (2026-12-27, spec docs/designs/2026-12-27-gateguard-platform-coverage-design.md):
 * Gemini reads `tool_input.file_path` (no Gemini edit tool sends `path`); a Gemini
 * denial is JSON on stdout with exit 0, which removes the "hook failed" warning;
 * deny mode without a `session_id` allows the edit, so no file can be locked.
 *
 * v1.4.0 (2026-12-27, spec docs/designs/2026-12-27-gateguard-session-state-design.md):
 * ask once per file per session. Marker files replace the in-memory Map, which was
 * empty in every new process; `--record` added for the PostToolUse step.
 *
 * v1.3.5 (2026-12-24): the importer search requires the literal module name on a line
 * before running the import regex (`-e name --and -e regex`). Same matches, a fraction
 * of the CPU: on a large tree the old search reached GREP_TIMEOUT_MS on CI runners,
 * and a timed-out search returns no importers, so the edit passed ungated.
 *
 * v1.3.4 (2026-12-05): Claude ask mode now prints the supported PreToolUse shape
 * (`hookSpecificOutput.permissionDecision: "ask"`) instead of top-level `decision: "ask"`,
 * which is not a valid PreToolUse value and made the harness report
 * "PreToolUse:Edit hook failed" on every first edit of a file with importers. Claude
 * `--mode deny` now exits 2 with the reason on stderr; the Gemini contract is unchanged.
 *
 * v1.3.1 (2026-11-02, Phase 4 hook-delivery wave): version bump only — carries
 * the line-137 comment correction (governance-marker wording, landed at root
 * in 7e7003c0d without a bump) to the L1 delivery source
 * templates/common/scripts/hooks/ (byte-identical modulo the sanctioned
 * CONSTITUTION scrub). The fleet's project copies (@1.3.0) refresh through
 * upgrade-project's version-gated SYNC_IF_NEWER: scripts/ pass, which needed
 * the bump. No behavior change.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const GATEKEEP_TAG = "[GATEGUARD]";

// Paths that are safe to edit without importer investigation
const SAFE_PATH_PREFIXES = ["memory/", "CHANGELOG.md", ".git/", "node_modules/"];

// High-value non-code files that should be gated via reference search.
// Lighter gating: searches for filename references instead of importers.
const GOVERNED_CONFIG_PATHS = ["CLAUDE.md", "GEMINI.md", "AGENTS.md", "CONSTITUTION.md", "package.json"];

// Glob patterns passed to git grep to limit file types
const GIT_GREP_GLOBS = ["*.ts", "*.tsx", "*.js", "*.jsx"];

// Timeout for git grep: 3 seconds
const GREP_TIMEOUT_MS = 3000;

// A marker older than this no longer counts.
const MARKER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface HookPayload {
  hook_event_name?: unknown;
  session_id?: unknown;
  cwd?: unknown;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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

/** Marker path for one session and file, or null when the payload has no usable session_id. */
function markerPathFor(data: HookPayload, filePath: string): string | null {
  const sessionId = data.session_id;
  if (typeof sessionId !== "string" || sessionId === "") return null;
  const cwd = typeof data.cwd === "string" && data.cwd !== "" ? data.cwd : process.cwd();
  const absolutePath = normalizePath(resolve(cwd, filePath));
  // Hashed, so untrusted input cannot traverse paths and two inputs cannot share a name.
  const name = createHash("sha256").update(`${sessionId}\0${absolutePath}`).digest("hex");
  const stateDir = process.env.GATEGUARD_STATE_DIR || join(tmpdir(), "ai-workspace-gateguard");
  return join(stateDir, `${name}.marker`);
}

/** True when the marker holds a write time within the last MARKER_TTL_MS. Errors count as absent. */
function hasValidMarker(markerPath: string): boolean {
  try {
    const text = readFileSync(markerPath, "utf-8");
    if (!/^\d+$/.test(text)) return false;
    const age = Date.now() - Number(text);
    return age >= 0 && age <= MARKER_TTL_MS;
  } catch {
    return false;
  }
}

/** Write through a temporary file and a rename. Returns false instead of throwing. */
function writeMarker(markerPath: string): boolean {
  const tmpPath = `${markerPath}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(markerPath), { recursive: true });
    writeFileSync(tmpPath, String(Date.now()), "utf-8");
    renameSync(tmpPath, markerPath);
    return true;
  } catch {
    try {
      rmSync(tmpPath, { force: true });
    } catch {
      // Nothing to clean up: the state directory itself is unusable.
    }
    return false;
  }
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

  // A plain name occurs literally in every regex match, so it is a safe prefilter.
  // A name with regex metacharacters (e.g. "[id]") searches with the regex alone.
  const prefilter = /^[A-Za-z0-9_-]+$/.test(moduleName) ? ["-e", moduleName, "--and"] : [];
  const args: string[] = ["grep", "-l", "-E", ...prefilter, "-e", extRegex];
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
  let data: HookPayload;
  try {
    data = JSON.parse(stdinJson) as HookPayload;
  } catch {
    // Malformed JSON — don't block
    process.exit(0);
    return;
  }

  // 4. Extract file path — Claude Code and Gemini CLI edit tools both send `file_path`
  const toolInput = data?.tool_input ?? {};
  const filePath = toolInput.file_path as string | undefined;

  if (typeof filePath !== "string" || filePath === "") {
    process.exit(0);
    return;
  }

  // --record (PostToolUse): the edit succeeded, so remember it. Silent, always exit 0.
  if (args.includes("--record")) {
    const recorded = data.hook_event_name === "PostToolUse" ? markerPathFor(data, filePath) : null;
    if (recorded) writeMarker(recorded);
    process.exit(0);
    return;
  }

  const normalizedFile = normalizePath(filePath);

  // 5. Safe paths pass through without gating
  if (isSafePath(normalizedFile)) {
    process.exit(0);
    return;
  }

  // 6. Already handled in this session — stay silent, so the normal permission flow applies.
  // Checked before the importer search, which can take up to GREP_TIMEOUT_MS.
  const markerPath = markerPathFor(data, filePath);
  if (markerPath && hasValidMarker(markerPath)) {
    process.exit(0);
    return;
  }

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
  let reason = `${GATEKEEP_TAG} First edit to '${normalizedFile}'. Found ${references.length} ${refLabel}: ${refList}. Investigate ${refLabel} before proceeding.`;

  // Deny mode has no user answer, so the denial itself is what gets remembered.
  // If it cannot be remembered, every retry would be denied and the file could
  // never be edited: allow with a warning instead.
  if (platform === "gemini" || mode === "deny") {
    if (!markerPath || !writeMarker(markerPath)) {
      const cause = markerPath ? "the GateGuard marker could not be written" : "the payload has no session_id";
      process.stderr.write(`${reason} Allowed: ${cause}.\n`);
      process.exit(0);
      return;
    }
    reason += " Then retry the edit.";
  }

  // Gemini always uses deny mode regardless of --mode flag
  // Claude defaults to ask mode; --mode deny overrides to hard block
  if (platform === "gemini") {
    // Gemini BeforeTool contract: top-level decision JSON on stdout, exit 0.
    // Exit 2 also blocks, but the CLI then warns the user that the hook failed.
    const response = { decision: "deny" as const, reason };
    process.stdout.write(JSON.stringify(response) + "\n");
    process.exit(0);
  } else if (mode === "deny") {
    // Claude hard block — exit 2 routes stderr to Claude as the denial reason
    process.stderr.write(reason + "\n");
    process.exit(2);
  } else {
    // Claude ask mode (default). Top-level `decision: "ask"` is not part of the PreToolUse
    // schema (only the deprecated approve/block map there) and surfaces as "hook failed";
    // the supported form is hookSpecificOutput.permissionDecision.
    const response = {
      hookSpecificOutput: {
        hookEventName: "PreToolUse" as const,
        permissionDecision: "ask" as const,
        permissionDecisionReason: reason,
      },
    };
    process.stdout.write(JSON.stringify(response) + "\n");
    process.exit(0);
  }
}

// Execute synchronously — no async, no import.meta.main guard needed
// (this script is always the entry point when invoked as a hook)
main();
