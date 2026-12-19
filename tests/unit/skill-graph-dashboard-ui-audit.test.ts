import { test, expect, describe } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// QA round 3 (4): every data-field version interpolated into HTML must be
// esc()ed. A source audit pins the rule at the exact defect sites.
const appJs = readFileSync(join(import.meta.dir, "..", "..", "scripts", "skill-graph-dashboard-ui", "app.js"), "utf-8");

function unescapedInterpolations(field: string): string[] {
  // line-based audit: any template line interpolating the data field must
  // esc() it (nested templates defeat whole-match regexes; lines are the
  // reliable unit for this guard).
  return appJs
    .split("\n")
    // only TEMPLATE lines render into the page; plain data-model lines are
    // consumed by esc()ed render sites elsewhere
    .filter((line) => line.includes("`") && line.includes("${"))
    .filter((line) => new RegExp(`\\b${field.replace(".", "\\.")}\\b`).test(line))
    .filter((line) => !line.includes("esc(") && !line.includes("esc ("));
}

describe("UI escaping audit (QA round 3 item 4)", () => {
  test("d.version, c.version and n.version interpolations are escaped", () => {
    for (const field of ["d.version", "c.version", "n.version"]) {
      expect(unescapedInterpolations(field)).toEqual([]);
    }
  });
});
