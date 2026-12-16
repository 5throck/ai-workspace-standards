#!/usr/bin/env bun
/**
 * humanize-lint.test.ts — the serverless `lint` surface (adapter v1.3.0).
 * @version 1.0.0
 *
 * Why this suite exists: `analyze` needs the Humanize HTTP server and degrades
 * to "lint unavailable" (exit 0) when nothing is listening, which is every CI
 * run and most headless agent runs. `lint` loads the clone's own engine
 * in-process, so these tests pin BOTH the result shape and the fail-loudly
 * posture (missing clone → exit 1, not a silent pass).
 *
 * The engine lives in the gitignored clone (external/humanize), so the suite
 * skips cleanly on a bare checkout — same posture as the other contract suites.
 */

import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, test } from "bun:test";
import { LINT_GATE_EXIT, LOCAL_ENGINE, lintText } from "../humanize-adapter.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const ENGINE_PRESENT = existsSync(join(ROOT, LOCAL_ENGINE));
const WORK = mkdtempSync(join(tmpdir(), "humanize-lint-"));
afterAll(() => rmSync(WORK, { recursive: true, force: true }));

const whenEngine = ENGINE_PRESENT ? describe : describe.skip;

/** Three connective-ending commas — the C-11 cluster threshold is 3+. */
const TELL = "일정은 확인했고, 예산은 정리했고, 인력은 마무리했고, 나머지는 보류했다.";
const CLEAN = "일정은 확인했고 예산은 정리했고 인력은 마무리했다.";

function tmpFile(name: string, text: string): string {
  const p = join(WORK, name);
  writeFileSync(p, text, "utf8");
  return p;
}

whenEngine("lintText — in-process rule engine", () => {
  test("clean text yields zero findings", async () => {
    const r = await lintText(ROOT, CLEAN);
    expect(r.total).toBe(0);
    expect(r.s1).toBe(0);
    expect(r.s2).toBe(0);
  });

  test("connective-comma cluster is reported as C-11 (S1)", async () => {
    const r = await lintText(ROOT, TELL);
    expect(r.total).toBeGreaterThan(0);
    expect(r.findings.some((f) => f.id === "C-11" && f.severity === 1)).toBe(true);
    expect(r.s1).toBeGreaterThan(0);
  });

  test("missing engine throws with the install remediation", async () => {
    const empty = mkdtempSync(join(tmpdir(), "humanize-empty-"));
    try {
      await expect(lintText(empty, CLEAN)).rejects.toThrow(/clone\/engine missing/);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});

whenEngine("lint CLI — advisory by default, gate on demand", () => {
  const run = (...args: string[]) =>
    spawnSync("bun", [join(ROOT, "scripts/humanize/humanize-adapter.ts"), "lint", ...args], {
      cwd: ROOT,
      encoding: "utf8",
    });

  test("clean file exits 0", () => {
    const r = run(tmpFile("clean.txt", CLEAN));
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("0 finding(s)");
  });

  test("findings stay advisory without --gate", () => {
    const r = run(tmpFile("tell.txt", TELL));
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("C-11");
  });

  test("--gate turns findings into the GATE exit code", () => {
    const r = run(tmpFile("tell-gate.txt", TELL), "--gate");
    expect(r.status).toBe(LINT_GATE_EXIT);
    expect(r.stderr).toContain("lint gate FAILED");
  });

  test("--json emits the analyze shape plus the file", () => {
    const r = run(tmpFile("tell-json.txt", TELL), "--json");
    const parsed = JSON.parse(r.stdout) as { file: string; total: number; findings: unknown[] };
    expect(parsed.file.endsWith("tell-json.txt")).toBe(true);
    expect(parsed.total).toBeGreaterThan(0);
    expect(Array.isArray(parsed.findings)).toBe(true);
  });
});
