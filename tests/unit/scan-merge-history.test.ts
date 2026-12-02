import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const script = resolve(import.meta.dir, "../../scripts/scan-merge-history.ts");
const roots: string[] = [];
function exec(cwd: string, program: string, ...args: string[]): string {
  const p = spawnSync(program, args, { cwd, encoding: "utf8" });
  if (p.status !== 0) throw new Error(`${program} fixture failed: ${p.stderr}`);
  return p.stdout.trim();
}
function repo(): string {
  const root = mkdtempSync(join(tmpdir(), "scan-merge-test-")); roots.push(root);
  exec(root, "git", "init", "-q");
  exec(root, "git", "config", "user.name", "Test");
  exec(root, "git", "config", "user.email", "test@example.invalid");
  mkdirSync(join(root, ".github"));
  writeFileSync(join(root, ".github/gitleaks-full.toml"), 'title = "test"\n[[rules]]\nid = "fixture"\ndescription = "test"\nregex = "SECRET_TEST_VALUE_[A-Z]+"\n');
  writeFileSync(join(root, "file.txt"), "clean\n");
  commit(root, "base"); return root;
}
function commit(root: string, message: string): void { exec(root, "git", "add", "-A"); exec(root, "git", "commit", "-qm", message); }
function scan(root: string, base: string) {
  return spawnSync("bun", [script, "--repo", root, "--base", base, "--head", "HEAD"], { encoding: "utf8" });
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
describe("merge history secret scan", () => {
  test("detects a secret removed in a later commit without exposing it", () => {
    const root = repo(), base = exec(root, "git", "rev-parse", "HEAD");
    writeFileSync(join(root, "file.txt"), "SECRET_TEST_VALUE_ABC\n"); commit(root, "add");
    writeFileSync(join(root, "file.txt"), "clean again\n"); commit(root, "remove");
    const p = scan(root, base);
    expect(p.status).toBe(1); expect(p.stdout + p.stderr).not.toContain("SECRET_TEST_VALUE_ABC");
  });
  test("allows a clean change", () => {
    const root = repo(), base = exec(root, "git", "rev-parse", "HEAD");
    writeFileSync(join(root, "file.txt"), "another clean value\n"); commit(root, "clean");
    expect(scan(root, base).status).toBe(0);
  });
  test("denies an env file even when later deleted", () => {
    const root = repo(), base = exec(root, "git", "rev-parse", "HEAD");
    writeFileSync(join(root, ".env.local"), "safe\n"); commit(root, "add env");
    rmSync(join(root, ".env.local")); commit(root, "remove env");
    expect(scan(root, base).status).toBe(1);
  });
  test.each([".npmrc", ".git-credentials", "id_rsa", "id_ed25519", "service-account-prod.json"])('denies credential path %s', (path) => {
    const root = repo(), base = exec(root, "git", "rev-parse", "HEAD");
    writeFileSync(join(root, path), "not a secret\n"); commit(root, "add credential path");
    const p = scan(root, base);
    expect(p.status).toBe(1); expect(p.stderr).toContain("forbidden credential path");
  });
  test("fails when full config is absent from base", () => {
    const root = repo(); rmSync(join(root, ".github/gitleaks-full.toml")); commit(root, "remove config");
    const base = exec(root, "git", "rev-parse", "HEAD");
    writeFileSync(join(root, "file.txt"), "updated\n"); commit(root, "change");
    expect(scan(root, base).status).toBe(1);
  });
});

test("delivery verification refuses success when the delivery manifest is absent", () => {
  const root = mkdtempSync(join(tmpdir(), "delivery-manifest-test-")); roots.push(root);
  mkdirSync(join(root, "project")); mkdirSync(join(root, "template"));
  const verifier = resolve(import.meta.dir, "../../scripts/verify-delivered-versions.ts");
  const p = spawnSync("bun", [verifier, "--project", join(root, "project"), "--template", join(root, "template")], { encoding: "utf8" });
  expect(p.status).toBe(1);
  expect(p.stderr).toContain("delivery completeness cannot be proven");
});
