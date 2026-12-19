/**
 * T-20261219-001 regression pin: a non-English --body-file must be rejected
 * BEFORE the pipeline writes the memory session block and commits/pushes.
 * dev-sync.ts is a monolithic top-level-await script, so the placement is
 * pinned textually (house pattern) and the shared detector is tested directly.
 *
 * @version 1.0.0
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hasNonEnglish } from "../../scripts/lib/language-guard.ts";

const root = join(import.meta.dir, "..", "..");
const src = readFileSync(join(root, "scripts", "dev-sync.ts"), "utf-8");

describe("dev-sync early --body-file language gate (T-20261219-001)", () => {
  const marker = "PR body language gate (T-20261219-001)";
  const start = src.indexOf(marker);
  const preflight = src.indexOf("// ── Pre-flight main-drift detection", start);
  const block = start >= 0 ? src.slice(start, preflight) : "";

  test("rejects non-English non-empty body files with exit 1", () => {
    expect(start).toBeGreaterThan(-1);
    expect(block).toContain("if (bodyFilePath && fs.existsSync(bodyFilePath))");
    expect(block).toContain("hasNonEnglish(earlyBody)");
    expect(block).toContain("Agent-written PR body must be written in English");
    expect(block).toContain("process.exit(1)");
  });

  test("runs before the step-2 memory write and before commit/push", () => {
    const memoryWrite = src.indexOf('const memoryFile = path.join("memory"');
    const commit = src.indexOf("git commit -m ${msg}");
    const push = src.indexOf("git push -u origin ${branch}");
    expect(memoryWrite).toBeGreaterThan(-1);
    expect(commit).toBeGreaterThan(-1);
    expect(push).toBeGreaterThan(-1);
    expect(start).toBeLessThan(memoryWrite);
    expect(start).toBeLessThan(commit);
    expect(start).toBeLessThan(push);
  });

  test("step 7 retains its late body-language guard as defense in depth", () => {
    const push = src.indexOf("git push -u origin ${branch}");
    const late = src.indexOf("Agent-written PR body must be written in English", push);
    expect(late).toBeGreaterThan(-1);
    expect(late).toBeGreaterThan(push);
  });

  test("shared detector flags Korean PR-body content and accepts English", () => {
    expect(hasNonEnglish("## 요약\n변경 사항")).toBe(true);
    expect(hasNonEnglish("## Summary\nChanges and verification")).toBe(false);
  });
});
