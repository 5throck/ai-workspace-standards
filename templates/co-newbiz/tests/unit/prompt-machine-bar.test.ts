// @version 1.0.0
/**
 * Shared prompt machine bar (ADR-0230 / design §5.4, §10): Hangul ban,
 * 5-section skeleton, closed heading vocabulary. Used by both the registry
 * generator and the Flow Console's pm.flow_suggest proposal validation.
 */
import { describe, expect, test } from "bun:test";
import { promptMachineBarViolations } from "../../app/web-next/lib/prompt-machine-bar.ts";
import { validatePromptEntries, type PromptEntry } from "../../scripts/co-newbiz/generate-prompt-registry.ts";

const VALID = [
  "# Evidence boundary",
  "Use only the evidence provided.",
  "",
  "# Task",
  "Improve the instruction.",
  "",
  "# Output contract",
  "Return ONE JSON object and nothing else. No prose. No code fences.",
  "",
  "# Language",
  "{{> _shared.language_directive}}",
  "",
  "# Proposal-only disclaimer",
  "This output is a proposal.",
].join("\n");

describe("promptMachineBarViolations", () => {
  test("a five-section, English, closed-heading prompt passes", () => {
    expect(promptMachineBarViolations(VALID)).toEqual([]);
  });

  test("Hangul anywhere is reported as a hangul violation", () => {
    const violations = promptMachineBarViolations(VALID.replace("Improve the instruction.", "검증 필요"));
    expect(violations.some((v) => v.code === "hangul")).toBe(true);
    expect(violations.find((v) => v.code === "hangul")?.message).toContain("contains Hangul");
  });

  test("missing required section markers are reported (disclaimer optional only when gate-unlinked)", () => {
    const noDisclaimer = VALID.replace("\n# Proposal-only disclaimer\nThis output is a proposal.", "");
    expect(promptMachineBarViolations(noDisclaimer).some((v) => v.code === "missing_section")).toBe(true);
    expect(promptMachineBarViolations(noDisclaimer, { gateUnlinked: true })).toEqual([]);
    const noTask = VALID.replace("# Task", "# Job");
    expect(promptMachineBarViolations(noTask).some((v) => v.code === "missing_section")).toBe(true);
  });

  test("duplicate and out-of-order section markers are reported", () => {
    const duplicate = VALID.replace("# Task", "# Task\n# Task");
    expect(promptMachineBarViolations(duplicate).some((v) => v.code === "duplicate_section")).toBe(true);
    const swapped = VALID.replace("# Task", "# OUTPUT_TEMP")
      .replace("# Output contract", "# Task")
      .replace("# OUTPUT_TEMP", "# Output contract");
    expect(promptMachineBarViolations(swapped).some((v) => v.code === "section_order")).toBe(true);
  });

  test("closed heading vocabulary rejects undeclared headings", () => {
    const rogue = VALID.replace("# Task", "# Role\nYou are an analyst.\n\n# Task");
    const violation = promptMachineBarViolations(rogue).find((v) => v.code === "undeclared_heading");
    expect(violation?.message).toContain("# Role");
  });

  test("the registry generator rejects through the same bar", () => {
    const directive: PromptEntry = {
      key: "_shared.language_directive",
      kind: "fragment",
      text: "Write every narrative value in {{languageName}}.",
      params: [{ name: "languageName", type: "string", source: "locale", required: true }],
    };
    const prompt: PromptEntry = {
      key: "fixture.prompt",
      kind: "prompt",
      agent: "pm",
      purpose: "fixture purpose",
      system: VALID,
      localePolicy: "request",
      params: [],
    };
    expect(() => validatePromptEntries([directive, prompt], { now: new Date("2026-12-16T00:00:00Z") })).not.toThrow();
    const rogue = { ...prompt, system: VALID.replace("# Task", "# Role\nAnalyst.\n\n# Task") };
    expect(() => validatePromptEntries([directive, rogue], { now: new Date("2026-12-16T00:00:00Z") })).toThrow(
      /undeclared section marker/,
    );
  });
});
