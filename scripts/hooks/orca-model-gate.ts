#!/usr/bin/env bun
// @version 1.0.1
// v1.0.1 (2026-12-05): ask verdicts print the supported PreToolUse shape
//           (hookSpecificOutput.permissionDecision) instead of top-level `decision: "ask"`,
//           which the harness reported as "PreToolUse:Bash hook failed".
/**
 * orca-model-gate.ts — PreToolUse gate enforcing explicit `--model` selection
 * on Orca agent-launching Bash commands (design
 * docs/designs/2026-12-04-orca-tier-model-dispatch-design.md §3.2).
 *
 * Matches Bash commands invoking:
 *   - `orca agent launch`
 *   - `orca orchestration worker-start`
 *   - `orca worktree create` WITH `--agent`
 *
 * If `--model` is missing or empty, the call is blocked in `ask` mode with a
 * message directing the caller to `bun scripts/orca-dispatch.ts`. Calls made
 * through the wrapper pass because the wrapper always supplies `--model`.
 *
 * No tier or model IDs are hardcoded here: available platforms are read from
 * `docs/workspace-schema.json` (`models.*`) intersected with the Orca-supported
 * platforms in `scripts/lib/orca-dispatch-lib.ts`.
 *
 * Fail-open policy: unreadable stdin, malformed JSON, or unreadable schema
 * never blocks unrelated Bash commands.
 *
 * Triggered by PreToolUse (Claude Code), matcher: "Bash".
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PLATFORMS, registryModels } from "../lib/orca-dispatch-lib.ts";

const WORKSPACE_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SCHEMA_PATH = `${WORKSPACE_ROOT}docs/workspace-schema.json`;

const TRANSPARENT_WRAPPERS = new Set(["env", "nohup", "nice", "command", "exec"]);

export interface OrcaGateResult {
  blocked: boolean;
  subcommand?: string;
  reason?: string;
}

/**
 * Split a shell command string on unquoted separators (`&&`, `||`, `;`, `|`,
 * newlines). Quotes (`'...'`, `"..."`) and backslash escapes are respected so
 * `echo "orca agent launch"` stays a single segment.
 */
export function splitShellSegments(command: string): string[] {
  const segments: string[] = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  const normalized = command.replace(/\r\n?/g, "\n");
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!;
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\" && !inSingle) {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      current += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      current += ch;
      continue;
    }
    if (!inSingle && !inDouble) {
      const next = normalized[i + 1];
      if ((ch === "&" && next === "&") || (ch === "|" && next === "|")) {
        if (current.trim().length > 0) segments.push(current.trim());
        current = "";
        i++; // consume second char
        continue;
      }
      if (ch === ";" || ch === "|" || ch === "\n") {
        if (current.trim().length > 0) segments.push(current.trim());
        current = "";
        continue;
      }
    }
    current += ch;
  }
  if (current.trim().length > 0) segments.push(current.trim());
  return segments;
}

/**
 * Tokenize a single shell segment, stripping outer quotes while preserving
 * empty quoted strings (`""` → `""`) so `--model ""` is detected as empty.
 */
export function tokenizeSegment(segment: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let hasToken = false;
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i]!;
    if (escaped) {
      current += ch;
      hasToken = true;
      escaped = false;
      continue;
    }
    if (ch === "\\" && !inSingle) {
      escaped = true;
      hasToken = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      hasToken = true;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      hasToken = true;
      continue;
    }
    if (!inSingle && !inDouble && /\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = "";
        hasToken = false;
      }
      continue;
    }
    if (!inSingle && !inDouble && ch === "#" && !hasToken) {
      // Rest of line is a shell comment.
      break;
    }
    current += ch;
    hasToken = true;
  }
  if (hasToken) tokens.push(current);
  return tokens;
}

function isOrcaBinary(token: string): boolean {
  const base = token.split(/[\\/]/).pop()?.toLowerCase() ?? "";
  return base === "orca" || base === "orca.exe";
}

function hasNonEmptyFlag(args: string[], flag: string): boolean {
  const prefix = `${flag}=`;
  for (let i = 0; i < args.length; i++) {
    const tok = args[i]!;
    if (tok === "--") break;
    if (tok.startsWith(prefix)) {
      const val = tok.slice(prefix.length).trim();
      if (val.length > 0) return true;
      continue;
    }
    if (tok === flag) {
      const next = args[i + 1];
      if (next !== undefined && next.trim().length > 0 && !next.startsWith("-")) {
        return true;
      }
    }
  }
  return false;
}

function hasAnyFlag(args: string[], flag: string): boolean {
  const prefix = `${flag}=`;
  for (const tok of args) {
    if (tok === "--") break;
    if (tok === flag || tok.startsWith(prefix)) return true;
  }
  return false;
}

/**
 * Load Orca-supported platforms that have complete tier mappings in
 * `docs/workspace-schema.json`. Fail-open: returns `PLATFORMS` if the schema
 * is unreadable.
 */
export function loadConfiguredPlatforms(schemaPath = SCHEMA_PATH): readonly string[] {
  try {
    const schema = JSON.parse(readFileSync(schemaPath, "utf-8"));
    const configured = PLATFORMS.filter((p) => registryModels(schema, p) !== null);
    return configured.length > 0 ? configured : PLATFORMS;
  } catch {
    return PLATFORMS;
  }
}

/**
 * Evaluate a Bash command string for Orca agent-launching invocations missing
 * `--model`. Pure and directly unit-testable.
 */
export function evaluateOrcaBashCommand(command: string, platforms: readonly string[] = PLATFORMS): OrcaGateResult {
  const platformList = platforms.join("|");

  for (const segment of splitShellSegments(command)) {
    const tokens = tokenizeSegment(segment);
    if (tokens.length === 0) continue;

    // Skip leading env assignments (FOO=bar) and transparent wrappers.
    let idx = 0;
    while (idx < tokens.length) {
      const tok = tokens[idx]!;
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tok)) {
        idx++;
        continue;
      }
      if (TRANSPARENT_WRAPPERS.has(tok)) {
        idx++;
        // Skip wrapper flags (e.g. `nice -n 10`, `env -i`).
        while (idx < tokens.length && tokens[idx]!.startsWith("-")) {
          idx++;
        }
        continue;
      }
      break;
    }

    if (idx >= tokens.length || !isOrcaBinary(tokens[idx]!)) continue;

    const sub1 = tokens[idx + 1];
    const sub2 = tokens[idx + 2];
    const rest = tokens.slice(idx + 3);

    let subcommand: string | null = null;
    if (sub1 === "agent" && sub2 === "launch") {
      subcommand = "orca agent launch";
    } else if (sub1 === "orchestration" && sub2 === "worker-start") {
      subcommand = "orca orchestration worker-start";
    } else if (sub1 === "worktree" && sub2 === "create" && hasAnyFlag(rest, "--agent")) {
      subcommand = "orca worktree create --agent";
    }

    if (!subcommand) continue;

    if (!hasNonEmptyFlag(rest, "--model")) {
      return {
        blocked: true,
        subcommand,
        reason:
          `[ORCA-MODEL-GATE] \`${subcommand}\` is missing a non-empty \`--model\` flag. ` +
          `Omitting \`--model\` silently falls back to Orca's default model instead of the agent's declared tier. ` +
          `Use \`bun scripts/orca-dispatch.ts <agent> --platform ${platformList} -- "<prompt>"\` ` +
          `(see AGENTS.md §3.6 and docs/designs/2026-12-04-orca-tier-model-dispatch-design.md).`,
      };
    }
  }

  return { blocked: false };
}

function main(): void {
  let stdinJson: string;
  try {
    stdinJson = readFileSync(0, "utf-8");
  } catch {
    process.exit(0);
    return;
  }

  let data: { tool_name?: string; tool_input?: Record<string, unknown> };
  try {
    data = JSON.parse(stdinJson) as typeof data;
  } catch {
    process.exit(0);
    return;
  }

  if (data.tool_name !== "Bash" && data.tool_name !== "run_shell_command") {
    process.exit(0);
    return;
  }

  const command = data.tool_input?.command;
  if (typeof command !== "string" || command.trim().length === 0) {
    process.exit(0);
    return;
  }

  const result = evaluateOrcaBashCommand(command, loadConfiguredPlatforms());
  if (result.blocked && result.reason) {
    // Supported PreToolUse shape; top-level `decision: "ask"` is schema-invalid and
    // surfaces as "PreToolUse:Bash hook failed".
    const response = {
      hookSpecificOutput: {
        hookEventName: "PreToolUse" as const,
        permissionDecision: "ask" as const,
        permissionDecisionReason: result.reason,
      },
    };
    process.stdout.write(JSON.stringify(response) + "\n");
  }
  process.exit(0);
}

if (import.meta.main) {
  main();
}
