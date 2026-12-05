import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { evaluateOrcaBashCommand, splitShellSegments, tokenizeSegment } from "../../scripts/hooks/orca-model-gate.ts";

const HOOK_PATH = resolve(import.meta.dir, "../../scripts/hooks/orca-model-gate.ts");

function runHook(stdin: string): { status: number | null; stdout: string; stderr: string } {
  const res = spawnSync("bun", [HOOK_PATH], {
    input: stdin,
    encoding: "utf-8",
  });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

describe("orca-model-gate — pure evaluation", () => {
  test("blocks `orca agent launch` without --model and names orca-dispatch.ts", () => {
    const res = evaluateOrcaBashCommand('orca agent launch --agent claude --prompt "x"');
    expect(res.blocked).toBe(true);
    expect(res.subcommand).toBe("orca agent launch");
    expect(res.reason).toContain("--model");
    expect(res.reason).toContain("orca-dispatch.ts");
  });

  test("allows `orca agent launch` with --model <val>", () => {
    const res = evaluateOrcaBashCommand('orca agent launch --agent claude --model claude-haiku-5-5 --prompt "x"');
    expect(res.blocked).toBe(false);
  });

  test("allows `orca agent launch` with --model=<val>", () => {
    const res = evaluateOrcaBashCommand("orca agent launch --agent claude --model=claude-sonnet-5-5");
    expect(res.blocked).toBe(false);
  });

  test("blocks `orca orchestration worker-start` without --model", () => {
    const res = evaluateOrcaBashCommand("orca orchestration worker-start --agent codex");
    expect(res.blocked).toBe(true);
    expect(res.subcommand).toBe("orca orchestration worker-start");
  });

  test("allows `orca orchestration worker-start` with --model", () => {
    const res = evaluateOrcaBashCommand("orca orchestration worker-start --agent codex --model gpt-6-luna");
    expect(res.blocked).toBe(false);
  });

  test("blocks `orca worktree create` WITH --agent and without --model", () => {
    const res = evaluateOrcaBashCommand("orca worktree create my-wt --agent claude");
    expect(res.blocked).toBe(true);
    expect(res.subcommand).toBe("orca worktree create --agent");
  });

  test("allows `orca worktree create` WITHOUT --agent", () => {
    const res = evaluateOrcaBashCommand("orca worktree create my-wt");
    expect(res.blocked).toBe(false);
  });

  test("allows `orca worktree create` WITH --agent and --model", () => {
    const res = evaluateOrcaBashCommand("orca worktree create my-wt --agent claude --model claude-sonnet-5-5");
    expect(res.blocked).toBe(false);
  });

  test("allows `bun scripts/orca-dispatch.ts ...`", () => {
    const res = evaluateOrcaBashCommand('bun scripts/orca-dispatch.ts docs-writer --platform claude -- "hi"');
    expect(res.blocked).toBe(false);
  });

  test("blocks chained command `cd /tmp && orca agent launch --agent claude`", () => {
    const res = evaluateOrcaBashCommand("cd /tmp && orca agent launch --agent claude");
    expect(res.blocked).toBe(true);
    expect(res.subcommand).toBe("orca agent launch");
  });

  test("blocks --model with empty quoted value or followed by another flag", () => {
    expect(evaluateOrcaBashCommand('orca agent launch --agent claude --model ""').blocked).toBe(true);
    expect(evaluateOrcaBashCommand("orca agent launch --agent claude --model=").blocked).toBe(true);
    expect(evaluateOrcaBashCommand('orca agent launch --agent claude --model --prompt "x"').blocked).toBe(true);
  });

  test("allows quoted / non-orca commands", () => {
    expect(evaluateOrcaBashCommand('echo "orca agent launch"').blocked).toBe(false);
    expect(evaluateOrcaBashCommand("git status").blocked).toBe(false);
    expect(evaluateOrcaBashCommand("# orca agent launch --agent claude").blocked).toBe(false);
  });

  test("handles env vars and transparent wrappers before orca", () => {
    expect(evaluateOrcaBashCommand("FOO=1 env orca agent launch --agent claude").blocked).toBe(true);
    expect(evaluateOrcaBashCommand("FOO=1 orca agent launch --agent claude --model claude-sonnet-5-5").blocked).toBe(
      false,
    );
  });

  test("splitShellSegments and tokenizeSegment respect quotes", () => {
    expect(splitShellSegments('echo "a && b" && ls')).toEqual(['echo "a && b"', "ls"]);
    expect(tokenizeSegment('orca agent launch --model ""')).toEqual(["orca", "agent", "launch", "--model", ""]);
  });
});

describe("orca-model-gate — subprocess stdin/stdout", () => {
  test("returns ask JSON on blocked Bash payload", () => {
    const payload = JSON.stringify({
      tool_name: "Bash",
      tool_input: { command: 'orca agent launch --agent claude --prompt "x"' },
    });
    const res = runHook(payload);
    expect(res.status).toBe(0);
    const out = JSON.parse(res.stdout.trim());
    // Supported PreToolUse shape; top-level `decision` is schema-invalid.
    expect(out.decision).toBeUndefined();
    expect(out.hookSpecificOutput.hookEventName).toBe("PreToolUse");
    expect(out.hookSpecificOutput.permissionDecision).toBe("ask");
    expect(out.hookSpecificOutput.permissionDecisionReason).toContain("orca-dispatch.ts");
  });

  test("exits 0 silently on allowed Bash payload", () => {
    const payload = JSON.stringify({
      tool_name: "Bash",
      tool_input: { command: "orca agent launch --agent claude --model claude-haiku-5-5" },
    });
    const res = runHook(payload);
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });

  test("fails open on malformed JSON stdin", () => {
    const res = runHook("{not valid json");
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe("");
  });
});
