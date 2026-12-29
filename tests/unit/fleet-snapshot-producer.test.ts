import { afterEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { atomicWriteFile } from "../../scripts/lib/atomic-file.ts";
import { kstDate } from "../../scripts/helpers/kst-time.ts";
import { parseArgs } from "../../scripts/skill-graph-fleet-report.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

describe("fleet snapshot producer", () => {
  test("validates explicit dates and accepts a scheduled KST date", () => {
    for (const value of ["2026-02-29", "2026-13-01", "2026-04-31", "2026-1-01", "../bad", "0000-01-01"]) {
      expect(() => parseArgs(["--expected-date", value])).toThrow();
    }
    expect(() => parseArgs(["--expected-date"])).toThrow();
    const scheduled = kstDate(new Date("2026-12-28T15:00:00Z"));
    expect(parseArgs(["--expected-date", scheduled]).expectedDate).toBe("2026-12-29");
    expect(parseArgs(["--expected-date", "2024-02-29"]).expectedDate).toBe("2024-02-29");
    expect(parseArgs([]).expectedDate).toBeNull();
  });

  test("replaces successfully and preserves old bytes on write, flush, or rename failure", () => {
    const dir = fs.mkdtempSync(join(tmpdir(), "fleet-atomic-")); dirs.push(dir);
    const path = join(dir, "snapshot.json");
    for (const fail of ["writeFileSync", "fsyncSync", "renameSync"] as const) {
      fs.writeFileSync(path, "old");
      const ops = { ...fs, [fail]: () => { throw new Error(`injected ${fail}`); } };
      expect(() => atomicWriteFile(path, "new", ops)).toThrow(`injected ${fail}`);
      expect(fs.readFileSync(path, "utf8")).toBe("old");
      expect(fs.readdirSync(dir)).toEqual(["snapshot.json"]);
    }
    atomicWriteFile(path, "new");
    expect(fs.readFileSync(path, "utf8")).toBe("new");
    expect(fs.readdirSync(dir)).toEqual(["snapshot.json"]);
  });
});
