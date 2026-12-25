// Prompt-literal lint tests (ADR-0230 / design §5.5, §11.1).
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  baselineUpdateRefusals,
  findPromptLiteralsInSource,
  lintPromptLiterals,
  loadAllowlist,
  loadBaseline,
  type PromptLiteralAllowEntry,
  type PromptLiteralScan,
} from "../../scripts/co-newbiz/prompt-literal-lint.ts";

const PROJECT_ROOT = join(import.meta.dirname, "../..");
const FILE = "app/web-next/lib/fixture.ts";

/** Pinned baseline total at lint introduction (design §5.5: only shrinks). */
const PINNED_BASELINE_TOTAL = 0;

describe("prompt-literal lint — live tree", () => {
  test("is green against the committed baseline and allowlist", () => {
    const result = lintPromptLiterals();
    expect(result.violations).toEqual([]);
    expect(result.expiredAllowlist).toEqual([]);
  });

  test("baseline total is pinned to the introduction count (only shrinks)", () => {
    const baseline = loadBaseline();
    const total = Object.values(baseline).reduce((a, b) => a + b, 0);
    expect(total).toBe(PINNED_BASELINE_TOTAL);
    expect(Object.keys(baseline)).toEqual([]);
    for (const file of Object.keys(baseline)) expect(existsSync(join(PROJECT_ROOT, file))).toBe(true);
    expect(loadAllowlist()).toEqual([]);
  });
});

describe("prompt-literal lint — R1 message content", () => {
  test("fires for Hangul, >= 4 Latin words, or a line break in role/content literals", () => {
    const src = `
      const a = { role: "system", content: "검증 필요" };
      const b = { role: "user", content: "You are a helpful analyst." };
      const c = { role: "assistant", content: "line one\\nline two" };
      const d = { role: "system", content: \`multi
      line\` };
      const e = { role: "system" as const, content: "You are a routing classifier." };
    `;
    const findings = findPromptLiteralsInSource(src, FILE);
    expect(findings.filter((f) => f.rule === "R1")).toHaveLength(5);
  });

  test("does not fire for short plain content or renderPrompt results", () => {
    const src = `
      const a = { role: "system", content: "sys" };
      const b = { role: "user", content: "hello world" };
      const c = { role: "user", content: renderPrompt("s2.discover", { outputLocale: "ko" }).messages[0].content };
      const d = { role: "assistant", content: renderPrompt("s2.discover", { outputLocale: "en" }).messages[1]?.content ?? "" };
    `;
    const findings = findPromptLiteralsInSource(src, FILE);
    expect(findings.filter((f) => f.rule === "R1")).toEqual([]);
  });
});

describe("prompt-literal lint — R2 instruction-shaped literals", () => {
  test("fires in files importing llm.ts / prompts.ts / llm-json.ts for English and Korean instruction literals", () => {
    const src = `
      import { complete } from "./llm.ts";
      const a = "Respond with one JSON object.";
      const b = "Do not fabricate figures.";
      const c = "JSON: {\\"ok\\":true}";
      const d = "결과를 반환하세요";
      const e = "산업명을 출력";
    `;
    const findings = findPromptLiteralsInSource(src, FILE).filter((f) => f.rule === "R2");
    expect(findings).toHaveLength(5);
    expect(findings[0]?.text).toContain("Respond");
  });

  test("fires for literals reaching known LLM wrappers even without an llm import", () => {
    const src = `
      askJson(industry, "Return only the requested fields", purpose);
      askJsonTracked(industry, "Never invent a source");
      buildMessages(rows, "Use only these rows");
    `;
    const findings = findPromptLiteralsInSource(src, FILE).filter((f) => f.rule === "R2");
    expect(findings).toHaveLength(3);
  });

  test("does not fire for ordinary literals outside llm-importing files", () => {
    const src = `
      const label = "Report";
      const message = "Saved successfully.";
      const note = "No data";
    `;
    expect(findPromptLiteralsInSource(src, FILE).filter((f) => f.rule === "R2")).toEqual([]);
  });

  test("does not fire for an import of an unrelated module", () => {
    const src = `
      import { x } from "./util.ts";
      const a = "Respond with one JSON object.";
    `;
    expect(findPromptLiteralsInSource(src, FILE).filter((f) => f.rule === "R2")).toEqual([]);
  });
});

describe("prompt-literal lint — R3 prompt-adjacent identifiers", () => {
  test("fires when a prompt/system/instruction const is initialized with an instruction-shaped literal", () => {
    const src = `
      const SYSTEM_PROMPT = "You are a market analyst.";
      export const RETRY_REMINDER: string = "Return only JSON.";
      const instruction = \`Choose one candidate\`;
    `;
    const findings = findPromptLiteralsInSource(src, FILE).filter((f) => f.rule === "R3");
    expect(findings.map((f) => f.symbol).sort()).toEqual(["RETRY_REMINDER", "SYSTEM_PROMPT", "instruction"]);
  });

  test("does not fire for non-prompt names or non-instruction literals", () => {
    const src = `
      const REPORT_TITLE = "You are a market analyst.";
      const SYSTEM_NAME = "market";
      let prompt = "You are a market analyst.";
    `;
    expect(findPromptLiteralsInSource(src, FILE).filter((f) => f.rule === "R3")).toEqual([]);
  });
});

describe("prompt-literal lint — R4 wrapper escape", () => {
  test("fires when a literal is passed to an instruction/prompt parameter or an LlmMessage[] parameter", () => {
    const src = `
      type LlmMessage = { role: "system" | "user"; content: string };
      function runInstruction(instruction: string) {}
      function sendMessages(messages: LlmMessage[]) {}
      function whatever(prompt: string) {}
      runInstruction("Do this now");
      sendMessages(["literal message"]);
      whatever(\`literal template\`);
    `;
    const findings = findPromptLiteralsInSource(src, FILE).filter((f) => f.rule === "R4");
    expect(findings).toHaveLength(3);
  });

  test("does not fire when callers pass variables or functions without flagged parameters", () => {
    const src = `
      type LlmMessage = { role: "system" | "user"; content: string };
      function runInstruction(instruction: string) {}
      function sendMessages(messages: LlmMessage[]) {}
      function other(value: string) {}
      const instruction = "from elsewhere";
      runInstruction(instruction);
      sendMessages(messages);
      other("Do this now");
    `;
    expect(findPromptLiteralsInSource(src, FILE).filter((f) => f.rule === "R4")).toEqual([]);
  });
});

describe("prompt-literal lint — governance", () => {
  const finding = {
    file: "app/web-next/lib/fixture.ts",
    line: 1,
    rule: "R2" as const,
    symbol: "fn",
    text: "Respond",
  };
  const scan: PromptLiteralScan = {
    findings: [finding],
    counts: { "app/web-next/lib/fixture.ts": 1 },
    scannedFiles: 1,
  };

  test("a finding not in the baseline or above its count fails; below is a shrink", () => {
    const none = lintPromptLiterals({ baseline: {}, allowlist: [], scan, now: new Date("2026-12-16T00:00:00Z") });
    expect(none.violations[0]).toContain("file not in baseline");
    const lower = lintPromptLiterals({
      baseline: { "app/web-next/lib/fixture.ts": 2 },
      allowlist: [],
      scan,
      now: new Date("2026-12-16T00:00:00Z"),
    });
    expect(lower.violations).toEqual([]);
    expect(lower.shrunk.length).toBe(1);
  });

  test("baseline --update refuses to raise a count or add a new file", () => {
    expect(baselineUpdateRefusals({ a: 2 }, { a: 3 })).toEqual(["a: refusing to raise baseline 2 → 3"]);
    expect(baselineUpdateRefusals({ a: 2 }, { a: 2, b: 1 })).toEqual(["b: refusing to add a new baseline entry (1)"]);
    expect(baselineUpdateRefusals({ a: 2 }, { a: 1 })).toEqual([]);
  });

  test("an active allowlist entry suppresses its finding; an expired entry is a violation", () => {
    const base: Record<string, number> = {};
    const active: PromptLiteralAllowEntry[] = [
      {
        file: finding.file,
        symbol: finding.symbol,
        reason: "provider plumbing not prose",
        owner: "backend-engineer",
        expires: "2026-12-20",
      },
    ];
    const ok = lintPromptLiterals({ baseline: base, allowlist: active, scan, now: new Date("2026-12-16T00:00:00Z") });
    expect(ok.violations).toEqual([]);
    expect(ok.counts).toEqual({});

    const expired = lintPromptLiterals({
      baseline: base,
      allowlist: active,
      scan,
      now: new Date("2026-12-21T00:00:00Z"),
    });
    expect(expired.expiredAllowlist.length).toBe(1);
    expect(expired.violations.some((v) => v.includes("expired on 2026-12-20"))).toBe(true);
    expect(expired.violations.some((v) => v.includes("file not in baseline"))).toBe(true);
  });

  test("allowlist entries require file/symbol/reason/owner/valid expires", () => {
    const bad = lintPromptLiterals({
      baseline: {},
      allowlist: [{ file: finding.file, symbol: finding.symbol, reason: "short", owner: "", expires: "bad" }],
      scan: { findings: [], counts: {}, scannedFiles: 1 },
      now: new Date("2026-12-16T00:00:00Z"),
    });
    expect(bad.violations.length).toBeGreaterThanOrEqual(3);
  });
});
