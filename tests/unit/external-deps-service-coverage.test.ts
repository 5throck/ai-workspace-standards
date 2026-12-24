/**
 * external-deps service coverage: the weekly drift job scans service manifests as well as
 * template seeds, and `external-deps.ts test --id <id>` runs a declared compatibility_test.
 * The workflow script runs here with stub `bun` and `gh`.
 *
 * @version 1.0.0
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const CLI = join(ROOT, "scripts/external-deps.ts");
let dir = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "extdeps-cov-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function put(path: string, content: string, mode?: number): void {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), content);
  if (mode) chmodSync(join(dir, path), mode);
}

describe.skipIf(process.platform === "win32")("external-deps-drift workflow", () => {
  function runScan(): { summary: string; gh: string } {
    const workflow = Bun.YAML.parse(readFileSync(join(ROOT, ".github/workflows/external-deps-drift.yml"), "utf8")) as {
      jobs: { drift: { steps: Array<{ name?: string; run?: string }> } };
    };
    const script = workflow.jobs.drift.steps.find((s) => s.name?.startsWith("Scan "))!.run!;
    put("templates/co-x/external-deps.json", "{}");
    put("services/co-svc/external-deps.json", "{}");
    put("bin/bun", '#!/bin/sh\necho "[UPDATE] app-$(basename "$4"): v1.0.0 → v1.1.0 available"\n', 0o755);
    put("bin/gh", '#!/bin/sh\necho "$*" >> gh.log\n[ "$2" = list ] && echo 0\nexit 0\n', 0o755);
    put("gh.log", "");
    const r = Bun.spawnSync(["bash", "-c", script], {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH}`,
        GITHUB_STEP_SUMMARY: join(dir, "summary.md"),
      },
    });
    expect(r.exitCode).toBe(0);
    return { summary: readFileSync(join(dir, "summary.md"), "utf8"), gh: readFileSync(join(dir, "gh.log"), "utf8") };
  }

  test("scans template and service manifests and labels each finding with its folder", () => {
    const { summary } = runScan();
    expect(summary).toContain("- **templates/co-x** `app-co-x: v1.0.0 → v1.1.0 available`");
    expect(summary).toContain("- **services/co-svc** `app-co-svc: v1.0.0 → v1.1.0 available`");
  });

  test("opens an issue whose title fits services as well as templates", () => {
    const { gh } = runScan();
    expect(gh).toContain("issue create --title [external-deps] pins drifted from upstream releases");
    expect(gh).not.toContain("[templates]");
  });
});

describe("external-deps.ts test --id", () => {
  function manifest(compatibilityTest?: string): void {
    put(
      "external-deps.json",
      JSON.stringify({
        schema_version: 2,
        dependencies: [
          {
            id: "app",
            type: "image",
            image: "registry.example.test/org/app",
            pin: "v1.0.0",
            propagation: "never",
            license: "MIT",
            usage: "as-is",
            adapter: "a.ts",
            ...(compatibilityTest ? { compatibility_test: compatibilityTest } : {}),
          },
        ],
      }),
    );
  }
  function cli(args: string[]): { code: number; out: string } {
    const r = Bun.spawnSync([process.execPath, CLI, ...args, "--project", dir]);
    return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
  }

  test("runs the declared test from the project folder", () => {
    put("check.ts", 'console.log("ran in " + process.cwd());\n');
    manifest("bun check.ts");
    const r = cli(["test", "--id", "app"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("ran in ");
    expect(r.out).toContain(dir.split("/").pop()!);
  });

  test("returns the exit code of the test", () => {
    put("check.ts", "process.exit(3);\n");
    manifest("bun check.ts");
    expect(cli(["test", "--id", "app"]).code).toBe(3);
  });

  test("exits 1 and says so when no test is declared", () => {
    manifest();
    const r = cli(["test", "--id", "app"]);
    expect(r.code).toBe(1);
    expect(r.out).toContain("no compatibility_test declared");
  });

  test("exits 1 for an unknown id", () => {
    manifest();
    expect(cli(["test", "--id", "nope"]).code).toBe(1);
  });

  test("needs --id", () => {
    manifest();
    expect(cli(["test"]).code).toBe(2);
  });
});
