#!/usr/bin/env bun
// @version 1.0.0 (2026-12-19: upgrade AI governance assessment seed dry-run parity + never-overwrite)
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { gitCleanEnv } from "../../scripts/lib/git-env.ts";
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from "../helpers/fixture-git.ts";

const workspaceRoot = resolve(import.meta.dir, "..", "..");
const upgradeScript = join(workspaceRoot, "scripts", "upgrade-project.ts");
const created: string[] = [];
afterAll(() => {
  for (const d of created) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function makeProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "upgrade-aigov-seed-"));
  created.push(dir);
  assertCallerEnvSafeForGitFixtures(dir);
  spawnSync("git", ["init", "-q"], { cwd: dir, env: gitCleanEnv(), stdio: "ignore" });
  assertFixtureGitIdentity(dir);
  spawnSync("git", ["-C", dir, "config", "user.email", "test@example.com"], { env: gitCleanEnv(), stdio: "ignore" });
  spawnSync("git", ["-C", dir, "config", "user.name", "Test"], { env: gitCleanEnv(), stdio: "ignore" });
  spawnSync("git", ["-C", dir, "config", "gc.auto", "0"], { env: gitCleanEnv(), stdio: "ignore" });
  spawnSync("git", ["-C", dir, "config", "maintenance.auto", "false"], { env: gitCleanEnv(), stdio: "ignore" });
  mkdirSync(join(dir, ".claude"), { recursive: true });
  writeFileSync(join(dir, ".claude", "template-version.txt"), "variant=co-develop\nversion=0.0.0\ncountry=none\n");
  spawnSync("git", ["-C", dir, "add", "-A"], { env: gitCleanEnv(), stdio: "ignore" });
  spawnSync("git", ["-C", dir, "commit", "-q", "-m", "chore: fixture"], { env: gitCleanEnv(), stdio: "ignore" });
  return dir;
}

function apply(dir: string, ...extra: string[]): string {
  const r = spawnSync("bun", [upgradeScript, dir, "--variant", "co-develop", "--yes", ...extra], {
    encoding: "utf8",
    timeout: 600000,
    env: gitCleanEnv(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  return `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
}

function dryRun(dir: string): string {
  const r = spawnSync("bun", [upgradeScript, dir, "--variant", "co-develop", "--yes", "--dry-run"], {
    encoding: "utf8",
    timeout: 600000,
    env: gitCleanEnv(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  return `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
}

describe("AI governance assessment seed — upgrade-project dry-run", () => {
  test("absent project assessment: dry-run plans the seed exactly once and writes nothing", () => {
    const dir = makeProject();
    const out = dryRun(dir);
    expect(out).toContain("NEW    docs/ai-governance/assessment.json  (AI governance seed — add-if-missing)");
    expect(existsSync(join(dir, "docs", "ai-governance", "assessment.json"))).toBe(false);
  }, 600000);

  test("existing project assessment is preserved: no seed row in dry-run", () => {
    const dir = makeProject();
    mkdirSync(join(dir, "docs", "ai-governance"), { recursive: true });
    const existing = JSON.stringify({ schema_version: 1, scope: "project", subject: "fixture" });
    writeFileSync(join(dir, "docs", "ai-governance", "assessment.json"), existing);
    spawnSync("git", ["-C", dir, "add", "-A"], { env: gitCleanEnv(), stdio: "ignore" });
    spawnSync("git", ["-C", dir, "commit", "-q", "-m", "chore: existing assessment"], { env: gitCleanEnv(), stdio: "ignore" });
    const out = dryRun(dir);
    expect(out).not.toContain("NEW    docs/ai-governance/assessment.json");
    expect(readFileSync(join(dir, "docs", "ai-governance", "assessment.json"), "utf8")).toBe(existing);
  }, 600000);

  test("existing assessment with an open delegated row: notice only, file byte-identical", () => {
    const dir = makeProject();
    mkdirSync(join(dir, "docs", "ai-governance"), { recursive: true });
    const existing = JSON.stringify({
      it_audit_controls: { data_governance: { status: "open" }, audit_logging_traceability: { status: "reviewed" } },
    });
    writeFileSync(join(dir, "docs", "ai-governance", "assessment.json"), existing);
    spawnSync("git", ["-C", dir, "add", "-A"], { env: gitCleanEnv(), stdio: "ignore" });
    spawnSync("git", ["-C", dir, "commit", "-q", "-m", "chore: existing assessment"], { env: gitCleanEnv(), stdio: "ignore" });
    const out = dryRun(dir);
    expect(out).toContain("'data_governance' is delegated by template co-develop and still open");
    expect(out).toContain("'model_reliability_validation' is delegated by template co-develop and still open");
    expect(out).not.toContain("'audit_logging_traceability' is delegated");
    expect(readFileSync(join(dir, "docs", "ai-governance", "assessment.json"), "utf8")).toBe(existing);
  }, 600000);
});
