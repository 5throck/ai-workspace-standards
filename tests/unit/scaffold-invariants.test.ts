// @version 1.0.0
// v1.0.0 (2026-12-22, design docs/designs/2026-12-22-scaffold-variant-context-invariants-design.md):
// pure pins for the scaffold/context invariants exposed by the 2026-12-21
// co-consult incident (variant.json retention, common-agent context rows,
// canonical QA iteration limit).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CANONICAL_QA_ITERATION_LIMIT,
  NEW_PROJECT_CLEANUP_FILES,
  NEW_PROJECT_WORKSPACE_ONLY_FILES,
  REQUIRED_CONTEXT_COMMON_AGENTS,
  findMissingCommonAgentContextRows,
  findQaIterationLimitFindings,
  newProjectVariantJsonRetentionIssues,
} from "../../scripts/helpers/scaffold-markers.ts";

const ROOT = join(import.meta.dir, "..", "..");

describe("scaffold variant.json retention", () => {
  test("variant.json is not removed by new-project cleanup lists", () => {
    expect(NEW_PROJECT_WORKSPACE_ONLY_FILES).not.toContain("variant.json");
    expect(NEW_PROJECT_CLEANUP_FILES).not.toContain("variant.json");
    expect(newProjectVariantJsonRetentionIssues()).toEqual([]);
  });
});

describe("context common-agent rows", () => {
  test("missing rows are reported when common agents appear only in prose", () => {
    const prose = "See agents/automation-engineer.md, agents/contract-gate-engineer.md and agents/design-system-lead.md.";
    expect(findMissingCommonAgentContextRows(prose)).toEqual([...REQUIRED_CONTEXT_COMMON_AGENTS]);
  });

  test("table rows for every required common agent satisfy the check", () => {
    const table = [
      "| Agent | File | Tier | Role |",
      "|-------|------|------|------|",
      "| Automation Engineer | `agents/automation-engineer.md` | Medium | Automation |",
      "| Contract Gate Engineer | `agents/contract-gate-engineer.md` | Medium | Contracts |",
      "| Design System Lead | `agents/design-system-lead.md` | Medium | Design system |",
    ].join("\n");
    expect(findMissingCommonAgentContextRows(table)).toEqual([]);
  });

  test("all 16 variant context docs carry the required common platform rows", () => {
    for (const variant of ["co-abap","co-architect","co-consult","co-deck","co-design","co-develop","co-export","co-game","co-hr","co-learning","co-news","co-price","co-safety","co-security","co-utility","co-work"]) {
      const content = readFileSync(join(ROOT, "templates", variant, "docs", `${variant}.context.md`), "utf-8");
      expect(findMissingCommonAgentContextRows(content), variant).toEqual([]);
    }
  });
});

describe("QA iteration limit consistency", () => {
  test("canonical limit is 2", () => {
    expect(CANONICAL_QA_ITERATION_LIMIT).toBe(2);
  });

  test("3-iteration QA declarations are flagged with path and line", () => {
    const findings = findQaIterationLimitFindings("sample.md", "x\n- **Maximum 3 iterations**: Allow maximum 3 fix iterations\n");
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0]!.path).toBe("sample.md");
    expect(findings[0]!.line).toBe(2);
    expect(findings.every((f) => f.count === 3)).toBe(true);
  });

  test("canonical 2 declarations pass and variant implementation-loop 3 is out of scope", () => {
    const canonical = "6. **Max QA iterations** - 2 per review cycle\n| 6 | Run audit | Fix issues (max 2 iterations) | PR |\n- **Maximum 2 iterations**: Allow maximum 2 fix iterations";
    expect(findQaIterationLimitFindings("ok.md", canonical)).toEqual([]);
    expect(findQaIterationLimitFindings("impl.md", "Track dev→test→debug loop (max 3 iterations)")).toEqual([]);
  });
});
