import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolveReferenceFile } from "../../scripts/co-newbiz/import-base-rates";

describe("base-rate reference paths", () => {
  test("explicit file wins even in an image", () => {
    expect(resolveReferenceFile("custom.json", true)).toBe("custom.json");
  });
  test("host reference is independent of the working directory", () => {
    expect(existsSync(resolveReferenceFile(undefined, false))).toBe(true);
  });
  test("container default is outside the masked data volume", () => {
    expect(resolveReferenceFile(undefined, true)).toStartWith("/opt/co-newbiz/reference/base-rates/");
  });
  test("missing legacy input reports the migration without accessing the database", () => {
    const result = Bun.spawnSync({
      cmd: [
        "bun",
        "scripts/co-newbiz/import-base-rates.ts",
        "--file",
        "data/base-rates/2026-10-28-initial-public.json",
        "--actor",
        "unused",
      ],
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("moved to db/data/base-rates/");
  });
});
