import { describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const source = resolve(import.meta.dir, "../..");
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ticket-index-"));
  const run = (cmd: string, args: string[]) => spawnSync(cmd, args, { cwd: root, encoding: "utf8" });
  expect(run("git", ["init", "-q"]).status).toBe(0);
  mkdirSync(join(root, "scripts/lib"), { recursive: true });
  mkdirSync(join(root, "docs/governance"), { recursive: true });
  mkdirSync(join(root, "tickets/governance/archive"), { recursive: true });
  cpSync(join(source, "scripts/validate-ticket-content.ts"), join(root, "scripts/validate-ticket-content.ts"));
  for (const name of ["ticket-content-guard.ts", "ticket-content-config.ts", "ticket-content-evaluate.ts"]) cpSync(join(source, "scripts/lib", name), join(root, "scripts/lib", name));
  symlinkSync(join(source, "node_modules"), join(root, "node_modules"), "dir");
  writeFileSync(join(root, "docs/governance/ticket-content-gate.json"), JSON.stringify({ patterns: "enforce", denylist: "off", keywords: "off" }));
  return { root, run };
}

describe("ticket staged content gate", () => {
  test("reads staged blob even when the working tree is clean", () => {
    const { root, run } = fixture();
    const path = "tickets/governance/archive/T-20261202-999.yaml";
    const secret = "madeup" + "value123456";
    writeFileSync(join(root, path), `id: T-20261202-999\ntitle: password = ${secret}\n`);
    expect(run("git", ["add", "docs/governance/ticket-content-gate.json", path]).status).toBe(0);
    writeFileSync(join(root, path), "id: T-20261202-999\ntitle: harmless\n");
    const result = run("bun", ["scripts/validate-ticket-content.ts", "--staged"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("P:secret-assignment");
    expect(result.stderr).not.toContain(secret);
  });
  test("ignores a secret added only to the unstaged working tree", () => {
    const { root, run } = fixture();
    const path = "tickets/governance/T-20261202-999.yaml";
    writeFileSync(join(root, path), "id: T-20261202-999\ntitle: harmless\n");
    expect(run("git", ["add", "docs/governance/ticket-content-gate.json", path]).status).toBe(0);
    writeFileSync(join(root, path), `id: T-20261202-999\ntitle: password = ${"madeup" + "value123456"}\n`);
    expect(run("bun", ["scripts/validate-ticket-content.ts", "--staged"]).status).toBe(0);
  });
  test("shadow reports without blocking", () => {
    const { root, run } = fixture();
    const path = "tickets/governance/T-20261202-999.yaml";
    writeFileSync(join(root, "docs/governance/ticket-content-gate.json"), JSON.stringify({ patterns: "shadow", denylist: "off", keywords: "off" }));
    writeFileSync(join(root, path), `id: T-20261202-999\ntitle: password = ${"madeup" + "value123456"}\n`);
    expect(run("git", ["add", "docs/governance/ticket-content-gate.json", path]).status).toBe(0);
    const result = run("bun", ["scripts/validate-ticket-content.ts", "--staged"]);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("would_block:P:secret-assignment");
  });
});
