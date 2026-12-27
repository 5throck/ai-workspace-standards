/**
 * Unit tests for the validate-templates.ts `instruction-file-parity` check
 * (design docs/designs/2026-12-25-variant-hermes-single-source-design.md), and
 * for the upgrade merge of the co-abap SAP block that the check protects.
 *
 * @version 1.2.0
 * v1.2.0 (2026-12-27, T-20261227-022): `gemini-hooks-parity` matcher and shape cases.
 * v1.1.0 (design docs/designs/2026-12-26-instruction-delivery-gaps-design.md):
 *         CODEX.md parity, `codex-hooks-parity`, and Orca section delivery.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mergeManagedBlocks } from "../../scripts/lib/managed-block-merge.ts";
import {
  collectCodexHooksParityIssues,
  collectGeminiHooksParityIssues,
  collectInstructionFileParityIssues,
  instructionFileParityVerdict,
} from "../../scripts/validate-templates.ts";

const ROOT = resolve(import.meta.dir, "..", "..");
const read = (...parts: string[]): string => readFileSync(join(ROOT, ...parts), "utf-8").replace(/\r\n/g, "\n");

const tmp = mkdtempSync(join(tmpdir(), "vt-parity-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const COMMON = [
  "# HERMES.md",
  "",
  "Text outside a zone.",
  "",
  "<!-- COMMON-HERMES:START -->",
  "### 1. Role",
  "",
  "Common policy.",
  "<!-- COMMON-HERMES:END -->",
  "",
  "---",
  "",
].join("\n");

const BLOCK = "<!-- VARIANT-INJECT: co_demo_rules -->\n### 2. Demo rules\n\nRule.\n<!-- END VARIANT-INJECT -->";
const withBlock = (text: string, block = BLOCK): string =>
  text.replace("<!-- COMMON-HERMES:END -->\n", `<!-- COMMON-HERMES:END -->\n\n${block}\n`);

describe("instructionFileParityVerdict", () => {
  test("an identical copy is redundant", () => {
    expect(instructionFileParityVerdict(COMMON, COMMON)).toBe("redundant");
  });

  test("a copy that differs only in blank lines and line endings is redundant", () => {
    const copy = COMMON.replace("Text outside a zone.\n", "Text outside a zone.\n\n\n").replace(/\n/g, "\r\n");
    expect(instructionFileParityVerdict(copy, COMMON)).toBe("redundant");
  });

  test("a copy with a VARIANT-INJECT block and equal remainder is ok", () => {
    expect(instructionFileParityVerdict(withBlock(COMMON), COMMON)).toBe("ok");
  });

  test("a changed line inside the zone is drift", () => {
    const next = COMMON.replace("Common policy.", "New common policy.");
    expect(instructionFileParityVerdict(withBlock(COMMON), next)).toBe("drift");
  });

  test("a changed line outside every zone is drift", () => {
    const next = COMMON.replace("Text outside a zone.", "New text outside a zone.");
    expect(instructionFileParityVerdict(withBlock(COMMON), next)).toBe("drift");
  });

  test("variant text outside a VARIANT-INJECT block is drift", () => {
    const copy = COMMON.replace("Common policy.", "Common policy.\n\nVariant rule.");
    expect(instructionFileParityVerdict(copy, COMMON)).toBe("drift");
  });

  test("a hyphenated block key is not a block the upgrade engine reads, so it is drift", () => {
    const copy = withBlock(COMMON, BLOCK.replace("co_demo_rules", "co-demo-rules"));
    expect(instructionFileParityVerdict(copy, COMMON)).toBe("drift");
  });
});

describe("collectInstructionFileParityIssues", () => {
  const dir = join(tmp, "templates");
  for (const d of ["common", "co-same", "co-stale", "co-extra", "co-none"]) mkdirSync(join(dir, d), { recursive: true });
  for (const file of ["CLAUDE.md", "GEMINI.md", "HERMES.md"]) writeFileSync(join(dir, "common", file), COMMON);
  writeFileSync(join(dir, "co-same", "CLAUDE.md"), COMMON);
  writeFileSync(join(dir, "co-stale", "GEMINI.md"), COMMON.replace("Common policy.", "Old policy."));
  writeFileSync(join(dir, "co-extra", "HERMES.md"), withBlock(COMMON));

  test("reports each redundant or drifted copy and nothing else", () => {
    const found = collectInstructionFileParityIssues(dir).map((i) => `${i.variant}/${i.file}:${i.verdict}`);
    expect(found.sort()).toEqual(["co-same/CLAUDE.md:redundant", "co-stale/GEMINI.md:drift"]);
  });

  test("the live template tree has no issue", () => {
    expect(collectInstructionFileParityIssues(join(ROOT, "templates"))).toEqual([]);
  });
});

describe("co-abap HERMES.md", () => {
  const common = read("templates", "common", "HERMES.md");
  const abap = read("templates", "co-abap", "HERMES.md");
  const block = abap.match(/<!-- VARIANT-INJECT: co_abap_sap_safety -->\n([\s\S]*?)\n<!-- END VARIANT-INJECT -->/);
  const sapText = block?.[1] ?? "";
  const sapLines = sapText.split("\n").filter((l) => l.trim().length > 0);
  // The shape co-abap projects hold before this change: the SAP sections sit
  // inside the common zone.
  const oldProject = common.replace("<!-- COMMON-HERMES:END -->", () => `\n${sapText}\n<!-- COMMON-HERMES:END -->`);
  const count = (haystack: string, line: string): number => haystack.split("\n").filter((l) => l === line).length;

  test("carries the SAP sections in the VARIANT-INJECT block", () => {
    expect(sapText).toContain("### 7. SAP safety (proxy) & approvals");
    expect(sapText).toContain("### 8. Parallel dispatch");
  });

  test("an upgrade keeps every SAP line exactly once, and a second upgrade changes nothing", () => {
    expect(sapLines.length).toBeGreaterThan(0);
    const first = mergeManagedBlocks(oldProject, abap, common, "HERMES.md", false);
    for (const line of sapLines) expect(count(first.content, line)).toBe(count(abap, line));
    const second = mergeManagedBlocks(first.content, abap, common, "HERMES.md", false);
    expect(second.content).toBe(first.content);
  });

  test("a one-line change in the common file is drift until co-abap matches", () => {
    const next = common.replace("You ARE the PM agent for this session.", "You ARE the PM agent.");
    expect(next).not.toBe(common);
    expect(instructionFileParityVerdict(abap, next)).toBe("drift");
    expect(instructionFileParityVerdict(abap, common)).toBe("ok");
  });
});

describe("CODEX.md parity", () => {
  const dir = join(tmp, "codex-md");
  for (const d of ["common", "co-same", "co-old"]) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, "common", "CODEX.md"), COMMON);
  writeFileSync(join(dir, "co-same", "CODEX.md"), COMMON);
  writeFileSync(join(dir, "co-old", "CODEX.md"), COMMON.replace("Common policy.", "Old policy."));

  test("a redundant and a drifted CODEX.md are reported", () => {
    const found = collectInstructionFileParityIssues(dir).map((i) => `${i.variant}/${i.file}:${i.verdict}`);
    expect(found.sort()).toEqual(["co-old/CODEX.md:drift", "co-same/CODEX.md:redundant"]);
  });
});

describe("codex-hooks-parity", () => {
  const hook = (command: string) => ({ hooks: [{ type: "command", command }] });
  const common = { hooks: { SessionStart: [hook("bootstrap")], UserPromptSubmit: [hook("gate")] } };
  const write = (dir: string, name: string, value: unknown): void => {
    mkdirSync(join(dir, name, ".codex"), { recursive: true });
    writeFileSync(join(dir, name, ".codex", "hooks.json"), JSON.stringify(value));
  };
  const dir = join(tmp, "codex-hooks");
  write(dir, "common", common);
  write(dir, "co-extra", {
    hooks: {
      SessionStart: [{ matcher: "", ...hook("git config") }, hook("bootstrap")],
      UserPromptSubmit: [hook("gate")],
    },
  });
  write(dir, "co-missing", { hooks: { SessionStart: [hook("bootstrap")] } });
  write(dir, "co-moved", { hooks: { SessionStart: [hook("bootstrap"), hook("gate")] } });
  write(dir, "co-matcher", {
    hooks: { SessionStart: [{ matcher: "resume", ...hook("bootstrap") }], UserPromptSubmit: [hook("gate")] },
  });
  mkdirSync(join(dir, "co-none"), { recursive: true });

  test("reports each common hook a variant file lacks, compared by event, matcher and command", () => {
    const found = collectCodexHooksParityIssues(dir).map((i) => `${i.variant}:${i.event}:${i.command}`);
    expect(found.sort()).toEqual([
      "co-matcher:SessionStart:bootstrap",
      "co-missing:UserPromptSubmit:gate",
      "co-moved:UserPromptSubmit:gate",
    ]);
  });

  test("the live template tree has no issue", () => {
    expect(collectCodexHooksParityIssues(join(ROOT, "templates"))).toEqual([]);
  });

  test("co-architect runs the git hooks setup, the PM bootstrap and the dispatch gate", () => {
    const hooks = read("templates", "co-architect", ".codex", "hooks.json");
    expect(hooks).toContain("git config core.hooksPath .githooks");
    expect(hooks).toContain("scripts/hooks/pm-role-bootstrap.ts");
    expect(hooks).toContain("scripts/hooks/codex-user-prompt-gate.ts");
  });
});

describe("gemini-hooks-parity (T-20261227-022)", () => {
  const group = (matcher: string, command: string, withMatcher = true) => ({
    ...(withMatcher ? { matcher } : {}),
    hooks: [{ type: "command", command }],
  });
  const common = {
    hooks: {
      BeforeTool: [
        group("run_shell_command", "bun $GEMINI_PROJECT_DIR/scripts/hooks/delete-guard.ts --platform gemini"),
        group("^(write_file|replace)$", "bun $GEMINI_PROJECT_DIR/scripts/hooks/gateguard-fact-force.ts --platform gemini"),
        group("invoke_agent", "bun $GEMINI_PROJECT_DIR/scripts/hooks/pm-dispatch-gate.ts"),
      ],
      SessionStart: [
        {
          hooks: [{ type: "command", command: "git config core.hooksPath .githooks", statusMessage: "x" }],
        },
        group("", "bun $GEMINI_PROJECT_DIR/scripts/hooks/pm-role-bootstrap.ts", false),
      ],
      AfterTool: [
        group("^(write_file|replace)$", "bun $GEMINI_PROJECT_DIR/scripts/hooks/post-write-lifecycle-check.ts --platform gemini"),
      ],
    },
  };
  const write = (dir: string, name: string, value: unknown): void => {
    mkdirSync(join(dir, name, ".gemini"), { recursive: true });
    writeFileSync(join(dir, name, ".gemini", "settings.json"), JSON.stringify(value));
  };
  const dir = join(tmp, "gemini-hooks");
  write(dir, "common", common);
  write(dir, "co-ok", { hooks: { ...common.hooks, AfterTool: [...common.hooks.AfterTool, group("^(write_file|replace)$", "bun $GEMINI_PROJECT_DIR/scripts/audit.ts")] } });
  write(dir, "co-stale-matcher", {
    hooks: {
      ...common.hooks,
      BeforeTool: [group("run_shell_command", "bun $GEMINI_PROJECT_DIR/scripts/hooks/delete-guard.ts --platform gemini"), { hooks: common.hooks.BeforeTool[1].hooks }, group("invoke_agent", "bun $GEMINI_PROJECT_DIR/scripts/hooks/pm-dispatch-gate.ts")],
    },
  });
  write(dir, "co-missing-dispatch", {
    hooks: {
      ...common.hooks,
      BeforeTool: common.hooks.BeforeTool.slice(0, 2),
    },
  });
  write(dir, "co-flat", {
    hooks: {
      ...common.hooks,
      SessionStart: [
        { type: "command", command: "git config core.hooksPath .githooks", statusMessage: "x" },
        common.hooks.SessionStart[1],
      ],
    },
  });
  mkdirSync(join(dir, "co-none"), { recursive: true });

  test("reports a missing matcher, a missing hook and a flat entry; extra hooks are allowed", () => {
    const found = collectGeminiHooksParityIssues(dir).map(
      (i) => `${i.variant}:${i.event}:${i.reason}:${i.command}`,
    );
    expect(found.sort()).toEqual([
      "co-flat:SessionStart:flat-entry:git config core.hooksPath .githooks",
      "co-missing-dispatch:BeforeTool:missing:bun $GEMINI_PROJECT_DIR/scripts/hooks/pm-dispatch-gate.ts",
      "co-stale-matcher:BeforeTool:matcher-mismatch:bun $GEMINI_PROJECT_DIR/scripts/hooks/gateguard-fact-force.ts --platform gemini",
    ]);
  });

  test("the live template tree has no issue", () => {
    expect(collectGeminiHooksParityIssues(join(ROOT, "templates"))).toEqual([]);
  });
});

describe("Orca Tier Dispatch delivery", () => {
  const templates = join(ROOT, "templates");
  const files = [
    ["AGENTS.md"],
    ["templates", "common", "AGENTS.md"],
    ...readdirSync(templates)
      .filter((name) => name.startsWith("co-") && existsSync(join(templates, name, "AGENTS.md")))
      .map((name) => ["templates", name, "AGENTS.md"]),
  ];

  test.each(files.map((f) => [f.join("/"), f] as const))("%s has the section once, inside the zone", (_, parts) => {
    const text = read(...parts);
    const zone = text.match(/<!-- COMMON-AGENTS:START -->[\s\S]*?<!-- COMMON-AGENTS:END -->/)?.[0] ?? "";
    expect(text.split(/^#+ Orca Tier Dispatch$/m).length - 1).toBe(1);
    expect(zone).toMatch(/^### Orca Tier Dispatch$/m);
    expect(zone).not.toMatch(/\]\([^)]*docs\/(guides|designs)\//);
  });
});
