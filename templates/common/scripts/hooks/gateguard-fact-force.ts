#!/usr/bin/env bun
/**
 * gateguard-fact-force.ts — Pre-edit fact-forcing quality gate.
 * Triggered by PreToolUse (Claude Code, Codex, Antigravity), BeforeTool (Gemini CLI),
 * or pre_tool_call (Hermes shell hook). Blocks first edit per file per session
 * until importers are investigated.
 *
 * Platform coverage:
 *   Claude Code CLI  — automatic via PreToolUse hook (ask mode)
 *   Claude Desktop App — should fire via bundled CLI (fallback: prompt)
 *   Codex CLI        — automatic via PreToolUse on `apply_patch` (deny mode), after the user
 *                      reviews the hooks with `/hooks`; Desktop App and IDE extension unverified
 *   Gemini CLI       — automatic via BeforeTool hook (deny mode), trusted folders only
 *   Antigravity      — automatic via workspace `.agents/hooks.json` PreToolUse (deny mode), folder trust required
 *   Hermes           — automatic via user-config `pre_tool_call` hook installed by `scripts/install-hermes-hooks.ts` (block)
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
 * @version 1.7.1
 *
 * v1.7.1 (2026-12-29): the safe list also applies to the absolute paths that hosts send.
 * A path is compared relative to the project root (the nearest directory at or above
 * the payload `cwd` that holds `.git`), with symlinks resolved. A path outside the root
 * or a nested look-alike such as `src/memory/x.ts` stays gated.
 *
 * v1.7.0 (2026-12-29, design docs/designs/2026-12-27-gateguard-platform-coverage-design.md, D5):
 * Codex arm: reads every V4A file header in `tool_input.command` of `apply_patch`
 * (Add, Update, Delete, Move to), resolves each path against `cwd`, denies once per
 * patch with exit 2 and the reason on stderr. The importer searches of one call share
 * a 6 s budget; a file that was not searched is allowed, and on a denial it is marked
 * too, so one retry passes for the whole patch.
 *
 * v1.6.0 (2026-12-27, T-20261227-015/-016 — design docs/designs/2026-12-27-gateguard-platform-coverage-design.md):
 * Antigravity arm: reads `toolCall.name` (write_file/edit_file) and `toolCall.args.Path`
 * with `conversationId` as the session id from `.agents/hooks.json`, replies with
 * `{"decision":"deny","reason":...}` on exit 0 per the vendor hooks contract.
 * Hermes arm: reads `write_file`/`patch` `tool_input.path` (or V4A patch headers)
 * with `session_id` (may be empty), replies `{"action":"block","message":...}` on
 * exit 0 per the user-config shell-hook contract.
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
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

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

// All searches for one Codex patch share this, so the hook stays inside its 10 s timeout.
const PATCH_SEARCH_BUDGET_MS = 6000;

// A marker older than this no longer counts.
const MARKER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface HookPayload {
  hook_event_name?: unknown;
  session_id?: unknown;
  cwd?: unknown;
  workspacePaths?: unknown;
  conversationId?: unknown;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  toolCall?: { name?: unknown; args?: Record<string, unknown> };
}

type Platform = "claude" | "gemini" | "antigravity" | "hermes" | "codex";

/** Git grep / importer-search working directory, set from the hook payload in main(). */
let searchCwd = process.cwd();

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

/** Nearest directory at or above `start` that holds `.git`, or null. */
function projectRootFrom(start: string): string | null {
  let dir = resolve(start);
  while (!existsSync(join(dir, ".git"))) {
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return dir;
}

/** Real path of `p`; for a file that does not exist yet, symlinks resolve in the part that does. */
function realPath(p: string): string {
  try {
    return realpathSync.native(p);
  } catch {
    const parent = dirname(p);
    return parent === p ? p : join(realPath(parent), basename(p));
  }
}

/** Check if the file path is in the safe-list and should not be gated. */
function isSafePath(filePath: string): boolean {
  const normalized = normalizePath(filePath);
  if (SAFE_PATH_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true;
  // Hosts send absolute paths, so also compare relative to the project root.
  const root = projectRootFrom(searchCwd);
  if (!root) return false;
  const rel = normalizePath(relative(realPath(root), realPath(resolve(searchCwd, filePath))));
  return SAFE_PATH_PREFIXES.some((prefix) => (prefix.endsWith("/") ? rel.startsWith(prefix) : rel === prefix));
}

/** Check if the file is a governed config file (non-code, reference-based gating). */
function isGovernedConfig(filePath: string): boolean {
  const normalized = normalizePath(filePath);
  return GOVERNED_CONFIG_PATHS.some((name) => normalized.endsWith("/" + name) || normalized === name);
}

function payloadCwd(data: HookPayload | null | undefined): string {
  if (!data) return process.cwd();
  if (typeof data.cwd === "string" && data.cwd !== "") return data.cwd;
  if (
    Array.isArray(data.workspacePaths) &&
    typeof data.workspacePaths[0] === "string" &&
    data.workspacePaths[0] !== ""
  ) {
    return data.workspacePaths[0];
  }
  return process.cwd();
}

function sessionIdFor(data: HookPayload, platform: Platform): unknown {
  return platform === "antigravity" ? data.conversationId : data.session_id;
}

/** Marker path for one session and file, or null when the payload has no usable session id. */
function markerPathFor(data: HookPayload, filePath: string, platform: Platform = "claude"): string | null {
  const sessionId = sessionIdFor(data, platform);
  if (typeof sessionId !== "string" || sessionId === "") return null;
  const cwd = payloadCwd(data);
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
function findImporters(moduleName: string, timeoutMs = GREP_TIMEOUT_MS): string[] {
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
    cwd: searchCwd,
    timeout: timeoutMs,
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
function findConfigReferences(filePath: string, timeoutMs = GREP_TIMEOUT_MS): string[] {
  const b = basename(filePath);
  // Remove extension for broader matching (e.g., "CONSTITUTION" not just "context.md")
  const baseName = b.includes(".") ? b.slice(0, b.indexOf(".")) : b;

  const args: string[] = ["grep", "-l", "-F", b];
  for (const glob of [...GIT_GREP_GLOBS, "*.md", "*.json", "*.yaml", "*.yml"]) {
    args.push("--", glob);
  }

  const result = Bun.spawnSync(["git", ...args], {
    cwd: searchCwd,
    timeout: timeoutMs,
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
// Platform payload extraction
// ---------------------------------------------------------------------------

/** Paths named by V4A patch headers (Hermes multi-file `patch` form, Codex `apply_patch`). */
function parseV4aPaths(patch: string): string[] {
  const out: string[] = [];
  // Anchored at the line start: a changed line starts with "+", "-" or a space.
  const single = /^\*\*\*\s*(?:(?:Update|Add|Delete)\s+File|Move\s+to):\s*(.+)$/gm;
  for (const m of patch.matchAll(single)) {
    const p = m[1].trim();
    if (p) out.push(p);
  }
  const move = /^\*\*\*\s*Move\s+File:\s*(.+?)\s*->\s*(.+)$/gm;
  for (const m of patch.matchAll(move)) {
    for (const p of [m[1].trim(), m[2].trim()]) if (p) out.push(p);
  }
  return [...new Set(out)];
}

/** Edit paths from the payload in the platform's wire shape. */
function extractEditPaths(data: HookPayload, platform: Platform): string[] {
  if (platform === "antigravity") {
    const name = data.toolCall?.name;
    if (name !== "write_file" && name !== "edit_file") return [];
    const args = data.toolCall?.args ?? {};
    const raw = args.Path ?? args.path;
    return typeof raw === "string" && raw !== "" ? [raw] : [];
  }
  if (platform === "hermes") {
    if (data.tool_name !== "write_file" && data.tool_name !== "patch") return [];
    const input = data.tool_input ?? {};
    if (typeof input.path === "string" && input.path !== "") return [input.path];
    if (typeof input.patch === "string") return parseV4aPaths(input.patch);
    return [];
  }
  if (platform === "codex") {
    const input = data.tool_input ?? {};
    // A review or a remote target edits nothing in this checkout.
    const fields: Array<Record<string, unknown>> = [{ ...data }, input];
    const skipped = fields.some((f) => f.review_only === true || f.tool_target_is_remote === true);
    if (skipped || data.tool_name !== "apply_patch" || typeof input.command !== "string") return [];
    return parseV4aPaths(input.command);
  }
  const filePath = data.tool_input?.file_path;
  return typeof filePath === "string" && filePath !== "" ? [filePath] : [];
}

/** Codex patch paths relative to `cwd`, so the safe list applies to absolute paths too. */
function relativeToCwd(rawPath: string): string {
  const rel = normalizePath(relative(searchCwd, resolve(searchCwd, rawPath)));
  return rel.startsWith("../") || isAbsolute(rel) ? normalizePath(resolve(searchCwd, rawPath)) : rel;
}

/** Multi-file gate (Hermes, Codex): deny once for all first-edited files with importers, then let the retry pass. */
function runPatchGate(data: HookPayload, paths: string[], platform: "hermes" | "codex"): never {
  const deadline = platform === "codex" ? Date.now() + PATCH_SEARCH_BUDGET_MS : Number.POSITIVE_INFINITY;
  const files = new Set(paths.map((p) => (platform === "codex" ? relativeToCwd(p) : normalizePath(p))));
  let noSessionReason: string | null = null;
  const blocked: Array<{ path: string; label: string; refs: string[] }> = [];
  const markers: string[] = [];
  const unsearched: string[] = [];
  for (const normalized of files) {
    if (isSafePath(normalized)) continue;
    const marker = markerPathFor(data, normalized, platform);
    if (marker && hasValidMarker(marker)) continue;
    const isConfig = isGovernedConfig(normalized);
    const timeoutMs = Math.min(GREP_TIMEOUT_MS, deadline - Date.now());
    let refs: string[] = [];
    if (timeoutMs > 0) {
      refs = isConfig
        ? findConfigReferences(normalized, timeoutMs)
        : findImporters(moduleFromPath(normalized), timeoutMs);
    }
    if (refs.length === 0) {
      // An empty result at the deadline may be a cut-off search.
      if (marker && Date.now() >= deadline) unsearched.push(marker);
      continue;
    }
    const label = isConfig ? "reference(s)" : "importer(s)";
    if (!marker) {
      noSessionReason =
        `${GATEKEEP_TAG} First edit to '${normalized}'. Found ${refs.length} ${label}: ${refs.join(", ")}. ` +
        `Investigate ${label} before proceeding.`;
      break;
    }
    blocked.push({ path: normalized, label, refs });
    markers.push(marker);
  }
  if (noSessionReason) {
    process.stderr.write(`${noSessionReason} Allowed: the payload has no session_id.\n`);
    process.exit(0);
  }
  if (blocked.length === 0) process.exit(0);
  // Unsearched files are allowed, so they are marked too: the retry must not be denied again.
  if (![...markers, ...unsearched].every((m) => writeMarker(m))) {
    process.stderr.write(
      `${GATEKEEP_TAG} First edit to '${blocked[0].path}'. Allowed: the GateGuard marker could not be written.\n`,
    );
    process.exit(0);
  }
  const reason =
    blocked
      .map(
        (b) =>
          `${GATEKEEP_TAG} First edit to '${b.path}'. Found ${b.refs.length} ${b.label}: ${b.refs.join(", ")}. Investigate ${b.label} before proceeding.`,
      )
      .join(" ") + " Then retry the edit.";
  if (platform === "codex") {
    // Codex blocks on exit 2 and gives the model the reason from stderr.
    process.stderr.write(reason + "\n");
    process.exit(2);
  }
  process.stdout.write(JSON.stringify({ action: "block", message: reason }) + "\n");
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Main — fully synchronous
// ---------------------------------------------------------------------------

function main(): void {
  // 1. Determine platform and mode from CLI flags
  const args = process.argv.slice(2);
  const platformIdx = args.indexOf("--platform");
  const rawPlatform = platformIdx !== -1 ? args[platformIdx + 1] : "claude";
  const platform: Platform =
    rawPlatform === "gemini" || rawPlatform === "antigravity" || rawPlatform === "hermes" || rawPlatform === "codex"
      ? rawPlatform
      : "claude";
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

  if (!data || typeof data !== "object") {
    process.exit(0);
    return;
  }

  // 4. Extract edit path(s) in the platform's payload shape.
  searchCwd = payloadCwd(data);
  const editPaths = extractEditPaths(data, platform);
  if (editPaths.length === 0) {
    process.exit(0);
    return;
  }
  if (platform === "hermes" || platform === "codex") runPatchGate(data, editPaths, platform);
  const filePath = editPaths[0];

  // --record (PostToolUse): the edit succeeded, so remember it. Silent, always exit 0.
  if (args.includes("--record")) {
    const recorded = data.hook_event_name === "PostToolUse" ? markerPathFor(data, filePath, platform) : null;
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
  const markerPath = markerPathFor(data, filePath, platform);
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
  // Hermes and Codex already exited in runPatchGate above, so only Gemini/Antigravity/Claude remain.
  const denyPlatform = platform === "gemini" || platform === "antigravity";
  if (denyPlatform || mode === "deny") {
    if (!markerPath || !writeMarker(markerPath)) {
      const cause = markerPath ? "the GateGuard marker could not be written" : "the payload has no session_id";
      process.stderr.write(`${reason} Allowed: ${cause}.\n`);
      process.exit(0);
      return;
    }
    reason += " Then retry the edit.";
  }

  // Gemini/Antigravity always use deny mode regardless of --mode flag
  // Claude defaults to ask mode; --mode deny overrides to hard block
  if (platform === "gemini" || platform === "antigravity") {
    // Both contracts use decision JSON on stdout with exit 0 (exit 2 is a hook error there).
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
