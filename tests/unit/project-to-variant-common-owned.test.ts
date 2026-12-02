import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("project-to-variant common-inherited mapping (security docs consolidation C2)", () => {
  const src = readFileSync(resolve(import.meta.dir, "..", "..", "scripts", "project-to-variant.ts"), "utf-8");

  test("compares docs/<f> against the flattened docs/_common source", () => {
    expect(src).toContain("flattenCommonRelPath");
    expect(src).toContain("commonRelByDelivered");
  });
});
