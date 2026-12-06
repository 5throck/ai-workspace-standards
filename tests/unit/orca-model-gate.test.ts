/**
 * @version 1.1.0
 * v1.1.0 (2026-12-07, design docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md
 *           §11/§15): the guidance message names the 9-platform vocabulary plus the
 *           route ids, and a `--model`-without-`--effort` command now asks with the
 *           effort-warning sentence. The accepted residual bypass (a wrong but
 *           present `--model` still passes) is unchanged and pinned below.
 */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { loadRouteIds, evaluateOrcaBashCommand, splitShellSegments, tokenizeSegment } from "../../scripts/hooks/orca-model-gate.ts";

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

  test("allows `orca agent launch` with --model <val> AND --effort <val>", () => {
    const res = evaluateOrcaBashCommand(
      'orca agent launch --agent claude --model claude-haiku-5-5 --effort low --prompt "x"',
    );
    expect(res.blocked).toBe(false);
  });

  test("allows `orca agent launch` with --model=<val> and --effort=<val>", () => {
    const res = evaluateOrcaBashCommand("orca agent launch --agent claude --model=claude-sonnet-5-5 --effort=medium");
    expect(res.blocked).toBe(false);
  });

  test("asks when --model is present but --effort is absent (model default effort would apply)", () => {
    const res = evaluateOrcaBashCommand('orca agent launch --agent claude --model claude-opus-5-5 --prompt "x"');
    expect(res.blocked).toBe(true);
    expect(res.subcommand).toBe("orca agent launch");
    expect(res.reason).toContain("`--effort` is absent");
    expect(res.reason).toContain("default effort applies");
    expect(res.reason).toContain("orca-dispatch.ts");
    // Still an `ask`, not a deny: the caller can confirm a legitimate raw launch.
    expect(res.reason).not.toContain("[ORCA-MODEL-GATE] `orca agent launch` is missing a non-empty `--model`");
  });

  test("an empty --effort value counts as absent", () => {
    expect(evaluateOrcaBashCommand('orca agent launch --agent claude --model claude-opus-5-5 --effort ""').blocked).toBe(true);
    expect(evaluateOrcaBashCommand("orca agent launch --agent claude --model claude-opus-5-5 --effort=").blocked).toBe(true);
  });

  test("the guidance message is generated: 9 platforms, route ids, and the --route rule", () => {
    const res = evaluateOrcaBashCommand("orca agent launch --agent claude", undefined, {
      claude: ["claude"],
      gemini: [],
      deepseek: ["dsh", "dsh-account", "opencode-deepseek"],
      zai: ["opencode-zai", "zcode"],
    });
    expect(res.blocked).toBe(true);
    for (const platform of ["claude", "gemini", "antigravity", "gemini-cli", "codex", "deepseek", "hermes", "zai", "zcode"]) {
      expect(res.reason).toContain(platform);
    }
    expect(res.reason).toContain("deepseek: dsh, dsh-account, opencode-deepseek");
    expect(res.reason).toContain("gemini: none");
    expect(res.reason).toContain("`--route` is only needed when the platform has several routes");
  });

  test("loadRouteIds reads the workspace route table", () => {
    const routes = loadRouteIds();
    expect(routes.claude).toEqual(["claude"]);
    expect(routes.deepseek).toEqual(["dsh", "dsh-account", "opencode-deepseek"]);
    expect(routes.zai).toEqual(["opencode-zai", "zcode"]);
    expect(routes.gemini).toEqual([]);
  });

  test("blocks `orca orchestration worker-start` without --model", () => {
    const res = evaluateOrcaBashCommand("orca orchestration worker-start --agent codex");
    expect(res.blocked).toBe(true);
    expect(res.subcommand).toBe("orca orchestration worker-start");
  });

  test("allows `orca orchestration worker-start` with --model and --effort", () => {
    const res = evaluateOrcaBashCommand("orca orchestration worker-start --agent codex --model gpt-6-luna --effort low");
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

  test("allows `orca worktree create` WITH --agent, --model and --effort", () => {
    const res = evaluateOrcaBashCommand(
      "orca worktree create my-wt --agent claude --model claude-sonnet-5-5 --effort medium",
    );
    expect(res.blocked).toBe(false);
  });

  test("accepted residual bypass: a below-floor --model with --effort still passes (no tier in scope)", () => {
    // Design §15 item 3: a raw command carries no agent name, hence no tier — the
    // gate cannot tell a below-floor model from a correct one.
    expect(
      evaluateOrcaBashCommand("orca agent launch --agent claude --model claude-haiku-5-5 --effort low").blocked,
    ).toBe(false);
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
    expect(
      evaluateOrcaBashCommand("FOO=1 orca agent launch --agent claude --model claude-sonnet-5-5 --effort medium")
        .blocked,
    ).toBe(false);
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
      tool_input: { command: "orca agent launch --agent claude --model claude-haiku-5-5 --effort low" },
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
