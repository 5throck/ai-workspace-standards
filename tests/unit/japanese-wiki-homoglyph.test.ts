import { describe, expect, test } from "bun:test";
import { detectAuditHomoglyphs, detectHomoglyphs } from "../../scripts/lib/encoding-utils.ts";

const path = "docs/wiki/ja/example.md";
const pair = "\uFF08\u4F8B\uFF09";

describe("Japanese wiki audit exception", () => {
  test("allows only fullwidth parentheses in parsed prose", () => {
    expect(detectAuditHomoglyphs(`\u8AAC\u660E${pair}`, path)).toHaveLength(0);
    expect(detectHomoglyphs(`\u8AAC\u660E${pair}`)).toHaveLength(2);
    expect(detectAuditHomoglyphs(`\u8AAC\u660E${pair} \uFF21 \u0430`, path).map((m) => m.codePoint)).toEqual(["U+FF21", "U+0430"]);
  });
  test("retains matches in code, links, URLs and HTML", () => {
    for (const source of [`\`${pair}\``, `\`\`\`\n${pair}\n\`\`\``, `> \`\`\`\n> ${pair}\n> \`\`\``, `    ${pair}`, `[label](https://example.com/${pair})`, `https://example.com/${pair}`, `example.com${pair}`, `<span>${pair}</span>`, `<script>\n${pair}\n</script>`]) {
      expect(detectAuditHomoglyphs(source, path)).toHaveLength(2);
    }
  });
  test("keeps all checks outside the exact locale and rejects ambiguous paths", () => {
    for (const other of ["docs/wiki/en/example.md", "scripts/a.ts", "docs/wiki/ja/../en/x.md"]) {
      expect(detectAuditHomoglyphs(pair, other)).toHaveLength(2);
    }
  });
  test("fails closed for markers and large candidate sets", () => {
    expect(detectAuditHomoglyphs(`\uE000${pair}`, path)).toHaveLength(2);
    expect(detectAuditHomoglyphs(pair.repeat(129), path)).toHaveLength(258);
  });
});
