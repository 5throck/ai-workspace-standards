/**
 * Unit tests for the validate-templates.ts `instruction-file-parity` check
 * (design docs/designs/2026-12-25-variant-hermes-single-source-design.md), and
 * for the upgrade merge of the co-abap SAP block that the check protects.
 *
 * @version 1.0.0
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mergeManagedBlocks } from "../../scripts/lib/managed-block-merge.ts";
import {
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
