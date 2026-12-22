/**
 * Unit tests for check-protected-paths.ts (T-20261214-003).
 *
 * Defect pinned here: the auto-merge workflow carried a hand-copied PARTIAL
 * protected list and auto-merged PR #2578, which touched docs/governance/** and
 * prompts.manifest.json — both protected by the SSOT (docs/protected-paths.json,
 * ADR-0105 Decision 2). The guard must evaluate against the SSOT through
 * merge-gate.ts's matcher, and must fail closed (exit 2) when it cannot.
 *
 * @version 1.1.0
 */
import { describe, test, expect, afterAll } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  findProtectedHits,
  parsePathList,
  evaluateGuard,
} from "../../scripts/check-protected-paths.ts";

const ROOT = resolve(import.meta.dir, "..", "..");
const SCRIPT = join(ROOT, "scripts", "check-protected-paths.ts");
const SSOT = join(ROOT, "docs", "protected-paths.json");

/** The real SSOT list — the floor the workflow actually evaluates. */
const SSOT_GLOBS: string[] = (
  JSON.parse(readFileSync(SSOT, "utf8")) as { protectedPaths: string[] }
).protectedPaths;

const root = mkdtempSync(join(tmpdir(), "check-protected-paths-test-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const globsFor = (path: string): string | undefined => findProtectedHits([path], SSOT_GLOBS)[0]?.glob;

describe("findProtectedHits — SSOT globs (the PR #2578 defect class)", () => {
  test("docs/governance/** covers a governance doc (auto-merged by PR #2578)", () => {
    expect(globsFor("docs/governance/x")).toBe("docs/governance/**");
  });

  test("prompts.manifest.json is protected (the second PR #2578 path)", () => {
    expect(globsFor("prompts.manifest.json")).toBe("prompts.manifest.json");
  });

  test("memory/** covers a dated memory log", () => {
    expect(globsFor("memory/2026-12-14.md")).toBe("memory/**");
  });

  test("scripts/dev-sync.ts is protected as an exact path", () => {
    expect(globsFor("scripts/dev-sync.ts")).toBe("scripts/dev-sync.ts");
  });

  test("the merge predicate and its CI guard protect themselves (T-20261218-001)", () => {
    expect(globsFor("scripts/merge-gate.ts")).toBe("scripts/merge-gate.ts");
    expect(globsFor("scripts/check-protected-paths.ts")).toBe("scripts/check-protected-paths.ts");
  });

  test("Projects/*/external-deps.json covers a single fleet member", () => {
    expect(globsFor("Projects/co-x/external-deps.json")).toBe("Projects/*/external-deps.json");
  });

  test("non-matches stay clean — a sibling script and an ordinary doc", () => {
    expect(findProtectedHits(["scripts/skill-session-review.ts", "docs/report.md"], SSOT_GLOBS)).toEqual([]);
  });

  test("one hit per path, deterministic order, first matching glob wins", () => {
    const hits = findProtectedHits(
      ["prompts.manifest.json", "docs/adr/0001-x.md", "docs/governance/y.md", "scripts/audit.ts"],
      SSOT_GLOBS,
    );
    expect(hits.map((h) => h.path)).toEqual([
      "docs/adr/0001-x.md",
      "docs/governance/y.md",
      "prompts.manifest.json",
      "scripts/audit.ts",
    ]);
    expect(hits.every((h) => h.glob.length > 0)).toBe(true);
  });

  test("path normalization: leading ./ and backslashes reach the same verdict", () => {
    expect(findProtectedHits(["./docs/governance/x", "docs\\governance\\x"], SSOT_GLOBS).length).toBe(2);
  });
});

describe("parsePathList — both input shapes the workflow may hand over", () => {
  test("JSON array of strings (what the auto-merge workflow writes)", () => {
    expect(parsePathList('["docs/governance/x", "prompts.manifest.json"]')).toEqual([
      "docs/governance/x",
      "prompts.manifest.json",
    ]);
  });

  test("newline-separated text, blank lines and comments dropped", () => {
    expect(parsePathList("scripts/audit.ts\n\n# comment\nprompts.manifest.json\n")).toEqual([
      "scripts/audit.ts",
      "prompts.manifest.json",
    ]);
  });

  test("empty input reads as no paths", () => {
    expect(parsePathList("  \n")).toEqual([]);
  });

  test("a non-string JSON element is rejected", () => {
    expect(() => parsePathList("[1, 2]")).toThrow(/array of strings/);
  });
});

describe("evaluateGuard — fail closed on an unusable floor", () => {
  test("a missing config is exit 2, never a clean verdict", () => {
    const result = evaluateGuard(["prompts.manifest.json"], join(root, "absent.json"));
    expect(result.exitCode).toBe(2);
    expect(result.error).toContain("protected_paths_config_missing");
  });

  test("a config without protectedPaths[] is exit 2", () => {
    const p = join(root, "malformed.json");
    writeFileSync(p, JSON.stringify({ nope: [] }), "utf8");
    expect(evaluateGuard(["prompts.manifest.json"], p).exitCode).toBe(2);
  });

  test("an unreadable config is exit 2", () => {
    const p = join(root, "unparseable.json");
    writeFileSync(p, "{ not json", "utf8");
    expect(evaluateGuard(["prompts.manifest.json"], p).exitCode).toBe(2);
  });
});

describe("CLI exit codes (0 clean · 1 protected · 2 error)", () => {
  const configPath = join(root, "config.json");
  writeFileSync(configPath, JSON.stringify({ protectedPaths: ["docs/governance/**", "prompts.manifest.json"] }), "utf8");

  const run = (args: string[]) => {
    const proc = Bun.spawnSync(["bun", SCRIPT, ...args], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
    return { code: proc.exitCode, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
  };

  test("exit 0 when no changed path is protected", () => {
    const paths = join(root, "clean.json");
    writeFileSync(paths, JSON.stringify(["scripts/skill-session-review.ts", "docs/report.md"]), "utf8");
    const r = run(["--paths-file", paths, "--config", configPath]);
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toBe("");
  });

  test("exit 1 with one protected_path:<glob>\\t<path> line per hit", () => {
    const paths = join(root, "hit.json");
    writeFileSync(paths, JSON.stringify(["docs/governance/x", "prompts.manifest.json", "scripts/audit.ts"]), "utf8");
    const r = run(["--paths-file", paths, "--config", configPath]);
    expect(r.code).toBe(1);
    const lines = r.stdout.trim().split("\n");
    expect(lines).toEqual([
      "protected_path:docs/governance/**\tdocs/governance/x",
      "protected_path:prompts.manifest.json\tprompts.manifest.json",
    ]);
  });

  test("exit 1 also reads a newline-separated text file", () => {
    const paths = join(root, "hit.txt");
    writeFileSync(paths, "docs/report.md\ndocs/governance/y\n", "utf8");
    const r = run(["--paths-file", paths, "--config", configPath]);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("protected_path:docs/governance/**\tdocs/governance/y");
  });

  test("exit 2 on a usage error (unknown flag)", () => {
    const r = run(["--nonsense"]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("unknown argument");
  });

  test("exit 2 on an unusable config — callers must not auto-merge", () => {
    const paths = join(root, "clean.json");
    const r = run(["--paths-file", paths, "--config", join(root, "absent.json")]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("cannot evaluate the protected-path floor");
  });

  test("exit 2 when the paths file cannot be read", () => {
    const r = run(["--paths-file", join(root, "absent-paths.json"), "--config", configPath]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("cannot read changed-path list");
  });

  test("templates/common auto-merge workflow fails closed without the L0 SSOT guard and carries no inline protected list", () => {
    const templateWorkflow = readFileSync(join(ROOT, "templates/common/.github/workflows/auto-merge.yml"), "utf8");
    expect(templateWorkflow).not.toContain("protectedPatterns");
    expect(templateWorkflow).not.toContain("bun scripts/check-protected-paths.ts");
    expect(templateWorkflow).toContain("skip=true");
    expect(templateWorkflow).toContain("leaving for a human merge (fail closed)");
  });

  test("main() returns 0 for --help", () => {
    const r = run(["--help"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("usage: bun scripts/check-protected-paths.ts");
  });
});
