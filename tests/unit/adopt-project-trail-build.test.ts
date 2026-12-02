import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("adopt-project index step (graft → trail rename, F1)", () => {
  const src = readFileSync(resolve(import.meta.dir, "..", "..", "scripts", "adopt-project.ts"), "utf-8");

  test("runs plain `trail build`, never the retired graft spellings", () => {
    expect(src).toContain('spawnSync("trail", ["build"]');
    expect(src).not.toContain('spawnSync("graft"');
    expect(src).not.toContain("@nanonets/graft");
  });
});
