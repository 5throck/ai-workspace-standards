import { describe, expect, test } from "bun:test";
import { detectAuditHomoglyphs, detectHomoglyphs } from "../../scripts/lib/encoding-utils.ts";

const path = "docs/wiki/ja/example.md";
const pair = "\uFF08\u4F8B\uFF09";
const punctuation = "\uFF01\uFF1A\uFF1F\uFF0B\uFF0F\uFF1D\uFF5E\uFF3B\uFF3D";

describe("Japanese wiki audit exception", () => {
  test("allows fullwidth punctuation in prose contexts; alphanumerics and other scripts stay flagged", () => {
    for (const source of [
      `\u8AAC\u660E${pair}`,
      `## \u898B\u51FA\u3057${pair}`,
      `- \u9805\u76EE${pair}`,
      `| \u5217${pair} |\n|---|\n| \u5024${pair} |`,
      `> \u5F15\u7528${pair}`,
      `**\u5F37\u8ABF${pair}**`,
      `\u8AAC\u660E${punctuation}`,
      `\`\u30E9\u30D9\u30EB${pair}\``,
      `\u30C6\u30AD\u30B9\u30C8\uFF1A\`\u30E9\u30D9\u30EB\`${pair}`,
      `[link](https://example.com)${pair}`,
    ]) {
      expect(detectHomoglyphs(source).length).toBeGreaterThan(0);
      expect(detectAuditHomoglyphs(source, path)).toHaveLength(0);
    }
    // Fullwidth letters/digits are never exempt (they can disguise identifiers/numbers).
    expect(detectAuditHomoglyphs(`\u8AAC\u660E\uFF21\uFF11`, path).map((m) => m.codePoint)).toEqual(["U+FF21", "U+FF11"]);
    // Cyrillic/Greek confusables remain flagged beside exempt punctuation.
    expect(detectAuditHomoglyphs(`\u8AAC\u660E${pair} \uFF21 \u0430`, path).map((m) => m.codePoint)).toEqual([
      "U+FF21",
      "U+0430",
    ]);
  });

  test("retains matches in code blocks, links, URLs, images and HTML", () => {
    for (const source of [
      `\`\`\`\n${pair}\n\`\`\``,
      `> \`\`\`\n> ${pair}\n> \`\`\``,
      `    ${pair}`,
      `[label](https://example.com/${pair})`,
      `https://example.com/${pair}`,
      `example.com${pair}`,
      `![alt](./image${pair}.png)`,
      `<span>${pair}</span>`,
      `<script>\n${pair}\n</script>`,
    ]) {
      expect(detectAuditHomoglyphs(source, path)).toHaveLength(2);
    }
    // URLs inside inline-code quoted labels are still treated as URLs.
    expect(detectAuditHomoglyphs(`\`https://example.com/${pair}\``, path)).toHaveLength(2);
  });

  test("keeps all checks outside the exact locale and rejects ambiguous paths", () => {
    for (const other of ["docs/wiki/en/example.md", "scripts/a.ts", "docs/wiki/ja/../en/x.md"]) {
      expect(detectAuditHomoglyphs(pair, other)).toHaveLength(2);
    }
  });

  test("fails closed for markers and candidate overflow", () => {
    expect(detectAuditHomoglyphs(`\uE000${pair}`, path)).toHaveLength(2);
    // 4096 candidates stay exempt; above the bounded cap everything is flagged again.
    expect(detectAuditHomoglyphs(pair.repeat(2048), path)).toHaveLength(0);
    expect(detectAuditHomoglyphs(pair.repeat(2049), path)).toHaveLength(4098);
  });
});
