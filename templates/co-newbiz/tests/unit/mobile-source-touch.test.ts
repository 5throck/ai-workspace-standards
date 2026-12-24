import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const component = readFileSync("app/web-next/components/SourceTooltip.tsx", "utf8");
const wacc = readFileSync("app/web-next/components/wacc/WaccPanel.tsx", "utf8");

test("WACC explicitly opts in both figures and no-provenance still renders bare", () => {
  expect((wacc.match(/<SourceTooltip\s+mobileTouchTarget\b/g) ?? []).length).toBe(2);
  expect(component).toContain("if (fields.length === 0) return <>{children}</>");
  expect(component).toContain("mobileTouchTarget = false");
});
