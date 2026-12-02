import { test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const script = join(import.meta.dir, "../../scripts/run-manifest.ts");
const sha = "a".repeat(40);
const mergeSha = "b".repeat(40);

test("intent is not a merge; confirmation and close verify actual remote state", () => {
  const root = mkdtempSync(join(tmpdir(), "manifest-merge-"));
  mkdirSync(join(root, "bin"));
  const gh = join(root, "bin", process.platform === "win32" ? "gh.exe" : "gh");
  const response = join(root, "response.json");
  if (process.platform === "win32") {
    const source = join(root, "fake-gh.ts");
    writeFileSync(source, `process.stdout.write(require("node:fs").readFileSync(${JSON.stringify(response)}, "utf8"));`);
    const build = Bun.spawnSync([process.execPath, "build", "--compile", source, "--outfile", gh], { stdout: "pipe", stderr: "pipe" });
    if (build.exitCode !== 0) throw new Error(`fake gh compilation failed: ${build.stderr.toString()}`);
  } else {
    writeFileSync(gh, `#!/bin/sh\ncat '${response}'\n`);
    chmodSync(gh, 0o755);
  }
  const run = (...args: string[]) => Bun.spawnSync(["bun", script, ...args], {
    cwd: root, env: { ...process.env, PATH: `${join(root, "bin")}${delimiter}${process.env.PATH}` }, stdout: "pipe", stderr: "pipe",
  });
  expect(run("init", "--run", "t", "--date", "2026-12-02").exitCode).toBe(0);
  const verify = () => run("verify", "--date", "2026-12-02", "--require-merged");
  expect(verify().exitCode).toBe(0); // A no-op run is valid.
  expect(run("merge", "--date", "2026-12-02", "--pr", "7", "--repo", "owner/repo", "--sha", sha).exitCode).toBe(0);
  const ledger = () => JSON.parse(readFileSync(join(root, ".pipeline-state/run-manifest-2026-12-02.json"), "utf8"));
  expect(ledger().mergedPRs).toHaveLength(0);
  expect(verify().exitCode).toBe(3);
  writeFileSync(response, JSON.stringify({ state: "OPEN", headRefOid: sha, mergeCommit: { oid: mergeSha } }));
  expect(run("confirm-merge", "--date", "2026-12-02", "--pr", "7", "--repo", "owner/repo").exitCode).not.toBe(0);
  writeFileSync(response, JSON.stringify({ state: "MERGED", headRefOid: sha, mergeCommit: { oid: mergeSha } }));
  expect(run("confirm-merge", "--date", "2026-12-02", "--pr", "7", "--repo", "owner/repo").exitCode).toBe(0);
  expect(ledger().mergedPRs[0].mergeSha).toBe(mergeSha);
  expect(verify().exitCode).toBe(0);
  writeFileSync(response, JSON.stringify({ state: "MERGED", headRefOid: "c".repeat(40), mergeCommit: { oid: mergeSha } }));
  expect(verify().exitCode).not.toBe(0);
}, 30000);

test("coverage requires a passing gate or a project-specific skip in this run", () => {
  const root = mkdtempSync(join(tmpdir(), "manifest-coverage-"));
  const run = (...args: string[]) => Bun.spawnSync(["bun", script, ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const date = ["--date", "2026-12-02"];
  expect(run("init", "--run", "t", ...date).exitCode).toBe(0);
  expect(run("review", ...date, "--project", "co-a", "--tier", "full", "--outcome", "fail", "--basis", sha).exitCode).toBe(0);
  expect(run("skip", ...date, "--step", "STEP_I", "--reason", "unrelated", "--project", "co-b").exitCode).toBe(0);
  expect(run("verify", ...date).exitCode).toBe(4);
  expect(run("skip", ...date, "--step", "STEP_I", "--reason", "review failed", "--project", "co-a").exitCode).toBe(0);
  expect(run("verify", ...date).exitCode).toBe(0);
});

test("a previous-night review is found but cannot bypass the unresolved-findings gate", () => {
  const root = mkdtempSync(join(tmpdir(), "manifest-history-"));
  const run = (...args: string[]) => Bun.spawnSync(["bun", script, ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  expect(run("init", "--run", "yesterday", "--date", "2026-12-01").exitCode).toBe(0);
  expect(run("review", "--date", "2026-12-01", "--project", "co-a", "--tier", "full", "--outcome", "pass", "--basis", sha).exitCode).toBe(0);
  expect(run("init", "--run", "today", "--date", "2026-12-02").exitCode).toBe(0);
  const gate = run("gate-step-i", "--date", "2026-12-02", "--project", "co-a", "--basis", sha);
  expect(gate.exitCode).toBe(1);
  expect(gate.stdout.toString()).toContain("review found");
  expect(gate.stdout.toString()).toContain("cannot be independently verified");
});

test("missing or malformed new-ledger fields cannot silently downgrade verification", () => {
  const root = mkdtempSync(join(tmpdir(), "manifest-version-"));
  const run = (...args: string[]) => Bun.spawnSync(["bun", script, ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const date = ["--date", "2026-12-02"];
  expect(run("init", "--run", "today", ...date).exitCode).toBe(0);
  const path = join(root, ".pipeline-state/run-manifest-2026-12-02.json");
  const original = JSON.parse(readFileSync(path, "utf8"));
  for (const mutation of [
    (m: any) => { delete m.mergeIntents; },
    (m: any) => { m.mergeIntents = {}; },
    (m: any) => { delete m.ledgerVersion; delete m.mergeIntents; },
    (m: any) => { m.mergeIntents = [{ repo: "owner/repo", pr: "7", sha: "broken" }]; },
    (m: any) => { m.mergedPRs = [{ repo: "owner/repo", pr: "7" }]; },
  ]) {
    const damaged = structuredClone(original);
    mutation(damaged);
    writeFileSync(path, JSON.stringify(damaged));
    expect(run("verify", ...date).exitCode).toBe(2);
    expect(run("verify", ...date, "--require-merged").exitCode).toBe(2);
  }
});
