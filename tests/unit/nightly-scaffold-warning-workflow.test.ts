import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const workflow = Bun.YAML.parse(
  readFileSync(resolve(import.meta.dir, "../../.github/workflows/nightly-scaffold-e2e.yml"), "utf8"),
) as { jobs: Record<string, { steps: Array<{ name?: string; run?: string }> }> };
const steps = workflow.jobs["scaffold-e2e-all-variants"].steps;
const shell = (name: string) => {
  const step = steps.find((s) => s.name === name);
  if (!step?.run) throw new Error(`missing workflow step: ${name}`);
  return step.run;
};

describe.skipIf(process.platform === "win32")("nightly warning workflow", () => {
  test("preserves pipeline failure, reports warnings without exposing contents, and identifies missing logs", () => {
    const dir = mkdtempSync(join(tmpdir(), "nightly-warnings-"));
    const bun = join(dir, "bun");
    const summary = join(dir, "summary");
    writeFileSync(bun, "#!/bin/sh\nprintf '[WARN] sensitive-fixture-marker\\n'\nexit 37\n");
    chmodSync(bun, 0o755);
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, GITHUB_STEP_SUMMARY: summary };
    const scaffold = Bun.spawnSync(["/bin/bash", "-e", "-c", shell("Run new-project E2E across every variant (single-variant harness loop)")], { env });
    expect(scaffold.exitCode).toBe(37);
    expect(readFileSync(join(dir, "nightly-scaffold-e2e.log"), "utf8")).toContain("sensitive-fixture-marker");

    const report = Bun.spawnSync(["/bin/bash", "-e", "-c", shell("Surface warning counts")], { env });
    expect(report.exitCode).toBe(0);
    const output = new TextDecoder().decode(report.stdout);
    const text = readFileSync(summary, "utf8");
    expect(output).toContain("::warning title=Nightly scaffold warnings::");
    expect(output).toContain("1 warning(s)");
    expect(text).toContain("nightly-template-validation.log: step did not produce a log");
    expect(output + text).not.toContain("sensitive-fixture-marker");
  });
});
