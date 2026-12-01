// @version 1.0.0
import { describe, expect, test, afterEach } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  dumpYamlSubset,
  extractVariantOverrides,
  loadYamlSubset,
  parsePmMd,
} from "../../scripts/helpers/pm-md-parser.ts";

// U-20261201-002: pm-md-parser and the audit.ts spawn chain must be
// dependency-free (project CI audit jobs install only the root package.json,
// whose dependencies are {}). These tests pin the YAML-subset engine promoted
// from co-architect PR #429 (27 baseline cases + 5 root-corpus regressions).

function loadBetween(yamlText: string): unknown {
  return loadYamlSubset(yamlText);
}

describe("loadYamlSubset — scalar shapes", () => {
  test("simple keys: plain scalars, booleans, numbers, dates stay strings", () => {
    expect(
      loadBetween(
        ["name: pm", "tier: medium", "session_hosted: true", "version: 1.3.0", "last_updated: 2026-11-26"].join("\n"),
      ),
    ).toEqual({
      name: "pm",
      tier: "medium",
      session_hosted: true,
      version: "1.3.0",
      last_updated: "2026-11-26",
    });
  });

  test("single-quoted scalar keeps embedded colons and double quotes", () => {
    const fm = loadBetween(
      [`description: 'Orchestrates Phases. Use when: "Managing workflow", "PM orchestration needed"'`].join("\n"),
    ) as Record<string, string>;
    expect(fm.description).toBe('Orchestrates Phases. Use when: "Managing workflow", "PM orchestration needed"');
  });

  test("double-quoted scalar handles escaped quotes", () => {
    const fm = loadBetween([`desc: "a \\"quoted\\" word"`].join("\n")) as Record<string, string>;
    expect(fm.desc).toBe('a "quoted" word');
  });

  test("plain scalar trailing comment is stripped", () => {
    const fm = loadBetween(["tier: medium # floor for session-hosted agents"].join("\n")) as Record<string, string>;
    expect(fm.tier).toBe("medium");
  });

  test("multi-line double-quoted scalar folds continuation lines (co-export agent shape)", () => {
    const fm = loadBetween(
      [
        "examples:",
        '  - user: "Create a checklist"',
        '    assistant: "Compiling the required document set,',
        "      including invoices and packing lists,",
        '      against the HS code."',
      ].join("\n"),
    ) as { examples: Array<{ user: string; assistant: string }> };
    expect(fm.examples[0].assistant).toBe(
      "Compiling the required document set, including invoices and packing lists, against the HS code.",
    );
  });
});

describe("loadYamlSubset — collections", () => {
  test("block list of scalars", () => {
    expect(loadBetween(["capabilities:", "  - communication", "  - task-management"].join("\n"))).toEqual({
      capabilities: ["communication", "task-management"],
    });
  });

  test("block list of quoted scalars containing colons stays strings (not list-of-maps)", () => {
    expect(
      loadBetween(
        [
          "quality_gates:",
          '  - "Equality check: embedded HTML data equals slidedata.json."',
          '  - "1981: OECD Council Decision"',
        ].join("\n"),
      ),
    ).toEqual({
      quality_gates: [
        "Equality check: embedded HTML data equals slidedata.json.",
        "1981: OECD Council Decision",
      ],
    });
  });

  test("list of maps (examples: shape)", () => {
    expect(
      loadBetween(
        [
          "examples:",
          '  - user: "Start a new feature implementation"',
          '    assistant: "I\'ll orchestrate Phase 0"',
        ].join("\n"),
      ),
    ).toEqual({
      examples: [{ user: "Start a new feature implementation", assistant: "I'll orchestrate Phase 0" }],
    });
  });

  test("nested map (lifecycle: shape)", () => {
    expect(
      loadBetween(["lifecycle:", "  phase: production", '  created: "2026-06-23"', "  governance: docs/x.md"].join("\n")),
    ).toEqual({ lifecycle: { phase: "production", created: "2026-06-23", governance: "docs/x.md" } });
  });

  test("flow sequence and mapping on one line (including trailing comments)", () => {
    expect(loadBetween(["flow: [a, b] # trailing comment", "empty: []   # empty flow", "map: {k: v}"].join("\n"))).toEqual(
      { flow: ["a", "b"], empty: [], map: { k: "v" } },
    );
  });

  test("bare key followed by inline comment still parses indented block child", () => {
    expect(
      loadBetween(["inputs: # required outputs", "  - spec_doc", "  - test_report"].join("\n")),
    ).toEqual({ inputs: ["spec_doc", "test_report"] });
  });
});

describe("loadYamlSubset — block scalars", () => {
  test("literal clip: content kept verbatim incl. #-leading lines, single trailing newline", () => {
    const fm = loadBetween(
      ["role: |", "  ## Role", "  Line one.", "", "  Line two.", "next: value"].join("\n"),
    ) as Record<string, string>;
    expect(fm.role).toBe("## Role\nLine one.\n\nLine two.\n");
    expect(fm.next).toBe("value");
  });

  test("literal strip: no trailing newline (|-)", () => {
    const fm = loadBetween(["role: |-", "  a", "  b", "next: v"].join("\n")) as Record<string, string>;
    expect(fm.role).toBe("a\nb");
  });

  test("folded clip: single newlines become spaces, blank lines become breaks (>|-)", () => {
    const fm = loadBetween(["text: >-", "  a", "  b", "", "  c", "next: v"].join("\n")) as Record<string, string>;
    expect(fm.text).toBe("a b\nc");
  });
});

describe("loadYamlSubset — edge cases", () => {
  test("empty text yields null (empty frontmatter)", () => {
    expect(loadBetween("")).toBeNull();
    expect(loadBetween("\n\n")).toBeNull();
  });

  test("bare key with no value yields null", () => {
    expect(loadBetween(["empty_key:", "other: v"].join("\n"))).toEqual({ empty_key: null, other: "v" });
  });

  test("null/tilde values", () => {
    expect(loadBetween(["a: null", "b: ~", "c: NULL"].join("\n"))).toEqual({ a: null, b: null, c: null });
  });

  test("full-line comments and blank lines are skipped between entries", () => {
    expect(loadBetween(["# leading comment", "a: 1", "", "# middle", "b: 2"].join("\n"))).toEqual({ a: 1, b: 2 });
  });

  test("real L2 variant_overrides block-scalar shape parses end-to-end", () => {
    const fm = loadBetween(
      [
        "variant_overrides:",
        "  governance_workflow: |",
        "    ## Governance Workflow",
        "    Co-Export uses a Trade Engagement Leader model.",
        "  agent_roster: |",
        "    ## Agent Roster",
        "    Core roster: PM plus trade documentation specialists.",
      ].join("\n"),
    ) as Record<string, Record<string, string>>;
    expect(fm.variant_overrides.governance_workflow).toContain("## Governance Workflow");
    expect(fm.variant_overrides.agent_roster).toContain("## Agent Roster");
  });
});

describe("dumpYamlSubset — round-trip", () => {
  test("dump → load is value-equal for mixed shapes", () => {
    const value = {
      name: "pm",
      tier: "medium",
      count: 3,
      ok: true,
      nothing: null,
      list: ["a", "b"],
      nested: { phase: "production", governance: "docs/lifecycle/agents/pm.md" },
      desc: 'Orchestrates. Use when: "y"',
      empty_map: {},
      empty_list: [],
    };
    expect(loadYamlSubset(dumpYamlSubset(value))).toEqual(value);
  });

  test("plain-safe strings stay unquoted (role: Orchestrates contract)", () => {
    const dumped = dumpYamlSubset({ role: "Orchestrates things." });
    expect(dumped).toBe("role: Orchestrates things.\n");
  });

  test("strings that would re-type (bool/number lookalikes) are quoted", () => {
    const dumped = dumpYamlSubset({ a: "true", b: "123", c: "2026-11-26" });
    expect(loadYamlSubset(dumped)).toEqual({ a: "true", b: "123", c: "2026-11-26" });
    expect(dumped).toContain('"true"');
    expect(dumped).toContain('"123"');
  });
});

describe("extractVariantOverrides", () => {
  test("extracts known override keys and ignores unknown ones", () => {
    const fm = loadBetween(
      [
        "variant_overrides:",
        "  governance_workflow: |",
        "    ## Governance Workflow",
        "  dispatch_protocol: Dispatch by risk.",
        "  single_entry_point: |",
        "    ## YOU ARE THE SINGLE ENTRY POINT",
      ].join("\n"),
    ) as Parameters<typeof extractVariantOverrides>[0];
    const overrides = extractVariantOverrides(fm);
    expect(Object.keys(overrides).sort()).toEqual(["dispatch_protocol", "governance_workflow"]);
  });

  test("no variant_overrides yields empty object", () => {
    expect(extractVariantOverrides({})).toEqual({});
  });
});

describe("parsePmMd — file-level behavior", () => {
  let tmpDir: string;

  afterEach(() => {
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  function writePm(rel: string, body: string): string {
    tmpDir = join(tmpdir(), `pm-md-parser-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    const p = join(tmpDir, rel);
    mkdirSync(p, { recursive: true });
    writeFileSync(join(p, "pm.md"), body, "utf8");
    return join(p, "pm.md");
  }

  test("frontmatter with extends/remove_sections/variant_overrides", () => {
    const p = writePm(
      "v",
      [
        "---",
        "extends: ../agents/pm.md",
        "name: pm",
        "status: active",
        "remove_sections:",
        "  - Lifecycle Management",
        "variant_overrides:",
        "  role: |",
        "    ## Role",
        "    Variant role body.",
        "---",
        "",
        "Variant body.",
      ].join("\n"),
    );
    const parsed = parsePmMd(p);
    expect(parsed.isValid).toBe(true);
    expect(parsed.error).toBeUndefined();
    expect(parsed.frontmatter.name).toBe("pm");
    expect(parsed.extendsPath).toBe(join(tmpDir, "agents", "pm.md"));
    expect(parsed.removeSections).toEqual(["Lifecycle Management"]);
    expect(Object.keys(parsed.variantOverrides)).toEqual(["role"]);
    expect(parsed.content.startsWith("Variant body.")).toBe(true);
  });

  test("frontmatter with only a comment parses to empty frontmatter", () => {
    const p = writePm("e", "---\n# nothing to declare\n---\n\nBody only.\n");
    const parsed = parsePmMd(p);
    expect(parsed.isValid).toBe(true);
    expect(parsed.frontmatter).toEqual({});
    expect(parsed.content).toBe("Body only.");
  });

  test("adjacent fences (--- ---) behave as missing frontmatter (pre-existing regex contract)", () => {
    const p = writePm("e2", "---\n---\n\nBody only.\n");
    const parsed = parsePmMd(p);
    expect(parsed.isValid).toBe(true);
    expect(parsed.frontmatter).toEqual({});
    expect(parsed.content).toContain("Body only.");
  });

  test("missing frontmatter: whole content is body, still valid", () => {
    const p = writePm("m", "# No frontmatter\n\nPlain body.\n");
    const parsed = parsePmMd(p);
    expect(parsed.isValid).toBe(true);
    expect(parsed.frontmatter).toEqual({});
    expect(parsed.content).toContain("Plain body.");
  });

  test("malformed frontmatter surfaces error and keeps isValid false", () => {
    const p = writePm("bad", "---\nkey with no colon separator here\n---\n\nBody.\n");
    const parsed = parsePmMd(p);
    expect(parsed.isValid).toBe(false);
    expect(parsed.error).toContain("Failed to parse YAML frontmatter");
  });

  test("nonexistent file reports error", () => {
    const parsed = parsePmMd("/nonexistent/pm-md-parser-test/pm.md");
    expect(parsed.isValid).toBe(false);
    expect(parsed.error).toContain("File not found");
  });
});

describe("audit spawn chain — zero js-yaml imports (U-20261201-002)", () => {
  const AUDIT_CHAIN_SCRIPTS = [
    "scripts/helpers/pm-md-parser.ts",
    "scripts/helpers/resolve-pm-stub.ts",
    "scripts/design-lint.ts",
    "scripts/generate-skill-graph.ts",
    "scripts/generate-version-manifest.ts",
    "scripts/lifecycle-sync-audit.ts",
    "scripts/sync-agent-mirrors.ts",
    "scripts/propagate-to-templates.ts",
    "scripts/validators/capability-validator.ts",
    "scripts/validators/extends-validator-wrapper.ts",
    "scripts/validators/orphan-reference-validator.ts",
    "scripts/validators/schema-validator.ts",
  ];

  test("no audit-chain script imports js-yaml", () => {
    const root = join(import.meta.dir, "..", "..");
    const importRe = /^\s*(?:import|export)\s+[\s\S]*?from\s+["']js-yaml["']/m;
    const offenders = AUDIT_CHAIN_SCRIPTS.filter((rel) => importRe.test(readFileSync(join(root, rel), "utf8")));
    expect(offenders).toEqual([]);
  });
});
