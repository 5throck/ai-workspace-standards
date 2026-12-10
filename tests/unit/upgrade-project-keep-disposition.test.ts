import {
  cpSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, test } from "bun:test";
import { baselineKeyFor } from "../../scripts/lib/upgrade-policy.ts";
import { gitCleanEnv } from "../../scripts/lib/git-env.ts";
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from "../helpers/fixture-git.ts";

const workspaceRoot = resolve(import.meta.dir, "../..");
const upgradeScript = join(workspaceRoot, "scripts", "upgrade-project.ts");
const verifyScript = join(workspaceRoot, "scripts", "verify-delivered-versions.ts");
const variant = "co-develop";
const keepPath = "docs/governance/agents/workflows.md";
const tmpDirs: string[] = [];

afterAll(() => {
  for (const dir of tmpDirs) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", ["-C", cwd, ...args], { env: gitCleanEnv(), encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout ?? "";
}

function commit(cwd: string, message: string): void {
  git(cwd, "add", "-A");
  // The engine installs project hooks into this disposable fixture. Keep hook
  // suppression scoped to the fixture commit command only.
  const result = spawnSync(
    "git",
    ["-C", cwd, "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", message],
    { env: gitCleanEnv(), encoding: "utf8" },
  );
  if (result.status !== 0) throw new Error(`fixture commit failed: ${result.stderr}`);
}

function makeProject(
  schemaVersion = 2,
  templateRoot = join(workspaceRoot, "templates"),
): string {
  const dir = mkdtempSync(join(tmpdir(), "upgrade-project-keep-"));
  tmpDirs.push(dir);
  assertCallerEnvSafeForGitFixtures(dir);
  spawnSync("git", ["init", "-q"], { cwd: dir, env: gitCleanEnv(), stdio: ["ignore", "pipe", "pipe"] });
  assertFixtureGitIdentity(dir);
  git(dir, "config", "user.email", "fixture@example.test");
  git(dir, "config", "user.name", "Fixture");
  // Detached auto-maintenance (repack) would race fullTreeSnapshot, which walks .git.
  git(dir, "config", "maintenance.auto", "false");
  git(dir, "config", "gc.auto", "0");
  mkdirSync(join(dir, ".claude"), { recursive: true });
  writeFileSync(join(dir, ".claude", "template-version.txt"), `variant=${variant}\nversion=0.0.0\ncountry=none\n`);

  const variantFile = join(templateRoot, variant, keepPath);
  const commonFile = join(templateRoot, "common", keepPath);
  const template = readFileSync(existsSync(variantFile) ? variantFile : commonFile, "utf8");
  mkdirSync(dirname(join(dir, keepPath)), { recursive: true });
  writeFileSync(join(dir, keepPath), `${template.trimEnd()}\nfixture-only project divergence\n`);

  const manifest = {
    schemaVersion,
    timestamp: "fixture",
    project: "fixture",
    templateVersion: "0.0.0",
    templateSha: "",
    baseSha: "",
    files: [keepPath],
    baselines: {
      [keepPath]: {
        hash: baselineKeyFor(keepPath, "fixture baseline bytes\n"),
        templateVersion: "0.0.0",
      },
    },
    decisions: [],
    tombstones: {},
  };
  writeFileSync(join(dir, ".claude", "last-upgrade-delivery.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  commit(dir, "seed fixture project");
  return dir;
}

function makeWorkspaceFixture(): { root: string; templatesRoot: string } {
  const root = mkdtempSync(join(tmpdir(), "upgrade-project-keep-workspace-"));
  tmpDirs.push(root);
  assertCallerEnvSafeForGitFixtures(root);

  // Keep this fixture COPY-ONLY. On Windows a directory symlink/junction is a
  // reparse point that Git traverses transparently, so `git add -A` over a
  // junctioned workspace walks the REAL workspace (docs/, skills/, .claude/,
  // every templates/co-* scope) and stalls for minutes on windows-latest. The
  // fixture therefore holds only the inputs upgrade-project.ts reads from its
  // workspace root: templates/{VERSION,common,<variant>}, the small docs files,
  // empty skill surfaces, and the whole scripts tree.
  mkdirSync(join(root, "templates"), { recursive: true });

  // Root-level FILES only (directories are represented explicitly below).
  // `.git` is a worktree gitdir POINTER file here — copying it would make the
  // fixture's `git init` re-enter the real repository's gitdir.
  for (const entry of readdirSync(workspaceRoot, { withFileTypes: true })) {
    if (entry.name === ".git") continue;
    if (entry.isFile()) copyFileSync(join(workspaceRoot, entry.name), join(root, entry.name));
  }

  // Whole scripts tree — the engine spawns scripts/upgrade-project.ts and its
  // helper/lib imports, and reads scripts/SCRIPTS.md + scripts/data/*.json.
  cpSync(join(workspaceRoot, "scripts"), join(root, "scripts"), {
    recursive: true,
    dereference: true,
  });

  // Templates: VERSION plus the two scopes the engine resolves (common and the
  // test variant). Other variant scopes are intentionally absent (no junctions).
  const sourceTemplates = join(workspaceRoot, "templates");
  const templatesRoot = join(root, "templates");
  copyFileSync(join(sourceTemplates, "VERSION"), join(templatesRoot, "VERSION"));
  for (const name of ["common", variant]) {
    cpSync(join(sourceTemplates, name), join(templatesRoot, name), {
      recursive: true,
      dereference: true,
    });
  }

  // Small workspace metadata the engine reads (absent-tolerant).
  for (const rel of [
    "docs/templates/common-contract.json",
    "docs/workspace-schema.json",
    "docs/fleet-membership.json",
  ]) {
    const source = join(workspaceRoot, rel);
    if (existsSync(source)) {
      mkdirSync(dirname(join(root, rel)), { recursive: true });
      copyFileSync(source, join(root, rel));
    }
  }

  // Empty skill/lifecycle surfaces the engine probes (contents are not read).
  for (const rel of [
    "docs/lifecycle/skills",
    "skills",
    ".claude/skills",
    ".gemini/skills",
    ".agents/skills",
    ".hermes/skills",
  ]) {
    mkdirSync(join(root, rel), { recursive: true });
  }

  spawnSync("git", ["init", "-q"], { cwd: root, env: gitCleanEnv(), stdio: ["ignore", "pipe", "pipe"] });
  assertFixtureGitIdentity(root);
  git(root, "config", "user.email", "fixture@example.test");
  git(root, "config", "user.name", "Fixture");
  // Detached auto-maintenance (repack) would race fullTreeSnapshot, which walks .git.
  git(root, "config", "maintenance.auto", "false");
  git(root, "config", "gc.auto", "0");
  commit(root, "seed isolated workspace fixture");
  return { root, templatesRoot };
}

function fullTreeSnapshot(root: string): string {
  const rows: Array<[string, string]> = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const rel = path.slice(root.length + 1).replaceAll("\\", "/");
      if (entry.isDirectory()) {
        rows.push([`${rel}/`, "directory"]);
        walk(path);
      } else if (entry.isSymbolicLink()) {
        rows.push([rel, `symlink:${readlinkSync(path)}`]);
      } else if (entry.isFile()) {
        rows.push([rel, `file:${readFileSync(path).toString("base64")}`]);
      }
    }
  };
  walk(root);
  return JSON.stringify(rows.sort(([a], [b]) => a.localeCompare(b)));
}

function runUpgrade(
  dir: string,
  args: string[] = [],
  engineRoot = workspaceRoot,
): { status: number; out: string } {
  const result = spawnSync("bun", [join(engineRoot, "scripts", "upgrade-project.ts"), dir, "--variant", variant, "--yes", ...args], {
    encoding: "utf8",
    timeout: 300_000,
    env: { ...process.env, LC_ALL: "C", LANG: "en", LANGUAGE: "en" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return { status: result.status ?? -1, out: `${result.stdout ?? ""}\n${result.stderr ?? ""}` };
}

function readManifest(dir: string): Record<string, any> {
  return JSON.parse(readFileSync(join(dir, ".claude", "last-upgrade-delivery.json"), "utf8"));
}

function stashCount(dir: string): number {
  return git(dir, "stash", "list").split("\n").filter(Boolean).length;
}

function reviewHash(output: string): string {
  const match = output.match(/review_hash=([0-9a-f]{64})/);
  if (!match) throw new Error(`review hash missing from output:\n${output}`);
  return match[1];
}

describe("upgrade-project keep-project integration", () => {
  test("dry-run leaves the full fixture tree unchanged, including ignored/generated files", () => {
    const dir = makeProject();
    writeFileSync(join(dir, ".gitignore"), "ignored-generated/\n");
    mkdirSync(join(dir, "ignored-generated"), { recursive: true });
    writeFileSync(join(dir, "ignored-generated", "fixture-output.json"), '{"generated":true}\n');
    mkdirSync(join(dir, "docs", "reports"), { recursive: true });
    writeFileSync(join(dir, "docs", "reports", "generated-report.md"), "fixture generated report\n");
    commit(dir, "seed ignored and generated dry-run sentinels");
    expect(git(dir, "check-ignore", "ignored-generated/fixture-output.json").trim()).toBe(
      "ignored-generated/fixture-output.json",
    );
    // Settle Git's stat cache before taking the complete project-tree snapshot.
    git(dir, "status", "--porcelain=v1", "-z", "-uall");
    const before = fullTreeSnapshot(dir);
    const statusBefore = git(dir, "status", "--porcelain=v1", "-z", "-uall");
    const targetBefore = readFileSync(join(dir, keepPath), "utf8");
    const manifestBefore = readFileSync(join(dir, ".claude", "last-upgrade-delivery.json"), "utf8");
    const stashBefore = git(dir, "stash", "list");
    const dryRun = runUpgrade(dir, ["--dry-run", "--disposition", `keep-project=${keepPath}`]);
    expect(dryRun.status).toBe(0);
    expect(fullTreeSnapshot(dir)).toBe(before);
    expect(readFileSync(join(dir, keepPath), "utf8")).toBe(targetBefore);
    expect(readFileSync(join(dir, ".claude", "last-upgrade-delivery.json"), "utf8")).toBe(manifestBefore);
    expect(git(dir, "status", "--porcelain=v1", "-z", "-uall")).toBe(statusBefore);
    expect(git(dir, "stash", "list")).toBe(stashBefore);
  });

  test(
    "a template-version-only bump stales an accepted keep and agrees with delivered-version verification",
    () => {
      const fixture = makeWorkspaceFixture();
      const dir = makeProject(2, fixture.templatesRoot);
      const projectFile = join(dir, keepPath);
      const manifestFile = join(dir, ".claude", "last-upgrade-delivery.json");

      const review = runUpgrade(dir, ["--dry-run", "--disposition", `keep-project=${keepPath}`], fixture.root);
      expect(review.status).toBe(0);
      const accepted = runUpgrade(
        dir,
        ["--disposition", `keep-project=${keepPath}`, "--keep-review", reviewHash(review.out)],
        fixture.root,
      );
      expect(accepted.status).toBe(0);
      commit(dir, "accept fixture keep for template-version regression");

      const acceptedManifest = readManifest(dir);
      const keep = acceptedManifest.projectKeeps[keepPath];
      const sourceFile = join(fixture.root, keep.templateSource);
      const sourceBytesBefore = readFileSync(sourceFile);
      const projectBytesBefore = readFileSync(projectFile);
      const manifestBefore = readFileSync(manifestFile, "utf8");
      const templateVersionFile = join(fixture.templatesRoot, "VERSION");
      const oldVersion = readFileSync(templateVersionFile, "utf8").trim();
      const nextVersion = oldVersion.replace(/(\d+)$/, (patch) => String(Number(patch) + 1));
      expect(nextVersion).not.toBe(oldVersion);

      writeFileSync(templateVersionFile, `${nextVersion}\n`);
      commit(fixture.root, "bump only fixture templates VERSION");
      expect(git(fixture.root, "diff", "--name-only", "HEAD^", "HEAD").trim()).toBe("templates/VERSION");
      expect(readFileSync(sourceFile)).toEqual(sourceBytesBefore);
      expect(readFileSync(projectFile)).toEqual(projectBytesBefore);
      expect(readFileSync(manifestFile, "utf8")).toBe(manifestBefore);

      git(dir, "status", "--porcelain=v1", "-z", "-uall");
      const treeBeforeDryRun = fullTreeSnapshot(dir);
      const statusBeforeDryRun = git(dir, "status", "--porcelain=v1", "-z", "-uall");
      const stashBeforeDryRun = git(dir, "stash", "list");
      const dryRun = runUpgrade(dir, ["--dry-run"], fixture.root);
      expect(dryRun.status).toBe(1);
      expect(dryRun.out).toContain(`PROJECT_KEEP_STALE ${keepPath}`);
      // T-20261207-020: the abort is framed as a refusal and carries the same
      // no-write assurance the other refusal paths print (a bare verdict line
      // left the operator guessing whether anything had been written).
      expect(dryRun.out).toContain("accepted keep-project review(s) are stale");
      expect(dryRun.out).toContain("--keep-review <path>=<hash>");
      expect(dryRun.out).toContain("project files were not modified.");
      expect(fullTreeSnapshot(dir)).toBe(treeBeforeDryRun);
      expect(git(dir, "status", "--porcelain=v1", "-z", "-uall")).toBe(statusBeforeDryRun);
      expect(git(dir, "stash", "list")).toBe(stashBeforeDryRun);
      expect(readFileSync(projectFile)).toEqual(projectBytesBefore);
      expect(readFileSync(manifestFile, "utf8")).toBe(manifestBefore);

      const verification = spawnSync(
        "bun",
        [verifyScript, "--project", dir, "--template", join(fixture.templatesRoot, variant), "--json"],
        {
          encoding: "utf8",
          timeout: 120_000,
          env: { ...process.env, LC_ALL: "C", LANG: "en", LANGUAGE: "en" },
        },
      );
      expect(verification.status).toBe(1);
      const report = JSON.parse(verification.stdout ?? "");
      expect(report.findings).toContainEqual(
        expect.objectContaining({ kind: "keep-stale", path: keepPath }),
      );
    },
    300_000,
  );

  test("core-delta audit rejects an unsupported future delivery schema", () => {
    const dir = makeProject();
    const manifestFile = join(dir, ".claude", "last-upgrade-delivery.json");
    writeFileSync(manifestFile, '{"schemaVersion":4,"baselines":{}}\n');
    const result = spawnSync("bun", [upgradeScript, "--audit-core-deltas", "--project", dir], {
      encoding: "utf8",
      timeout: 120_000,
      env: { ...process.env, LC_ALL: "C", LANG: "en", LANGUAGE: "en" },
    });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout ?? ""}\n${result.stderr ?? ""}`).toContain(
      "unsupported delivery manifest schemaVersion 4",
    );
  });

  test("keep-project cannot override core-script, tombstone, or LOCAL-PATCH marker-loss guards", () => {
    const coreProject = makeProject();
    const coreManifest = readFileSync(join(coreProject, ".claude", "last-upgrade-delivery.json"), "utf8");
    const core = runUpgrade(coreProject, ["--dry-run", "--disposition", "keep-project=scripts/audit.ts"]);
    expect(core.status).toBe(1);
    expect(core.out).toContain("core-script integrity protected");
    expect(stashCount(coreProject)).toBe(0);
    expect(readFileSync(join(coreProject, ".claude", "last-upgrade-delivery.json"), "utf8")).toBe(coreManifest);

    const tombstoneProject = makeProject();
    const tombstonePath = join(tombstoneProject, ".claude", "last-upgrade-delivery.json");
    const tombstoneManifest = readManifest(tombstoneProject);
    tombstoneManifest.tombstones[keepPath] = {
      hash: "d".repeat(64),
      templateVersion: "0.0.0",
      recordedAt: "2026-12-05",
      reason: "fixture deletion intent",
    };
    writeFileSync(tombstonePath, `${JSON.stringify(tombstoneManifest, null, 2)}\n`);
    commit(tombstoneProject, "seed fixture tombstone");
    const beforeTombstonePreview = readFileSync(tombstonePath, "utf8");
    const tombstone = runUpgrade(tombstoneProject, [
      "--dry-run",
      "--disposition",
      `keep-project=${keepPath}`,
    ]);
    expect(tombstone.status).toBe(1);
    expect(tombstone.out).toContain("keep-project cannot create, clear, or override tombstones");
    expect(readFileSync(tombstonePath, "utf8")).toBe(beforeTombstonePreview);
    expect(stashCount(tombstoneProject)).toBe(0);

    const markerProject = makeProject();
    const markerFile = join(markerProject, keepPath);
    writeFileSync(markerFile, `${readFileSync(markerFile, "utf8")}${"LOCAL-PATCH(project-local)\n".repeat(20)}`);
    commit(markerProject, "seed fixture marker loss");
    const markerBefore = readFileSync(markerFile, "utf8");
    const markerManifestBefore = readFileSync(join(markerProject, ".claude", "last-upgrade-delivery.json"), "utf8");
    const marker = runUpgrade(markerProject, [
      "--dry-run",
      "--disposition",
      `keep-project=${keepPath}`,
    ]);
    expect(marker.out).toContain("MARKER_LOSS");
    expect(marker.out).not.toContain("ACCEPTED DIVERGENCE (not delivered)");
    expect(readFileSync(markerFile, "utf8")).toBe(markerBefore);
    expect(readFileSync(join(markerProject, ".claude", "last-upgrade-delivery.json"), "utf8")).toBe(
      markerManifestBefore,
    );
    expect(stashCount(markerProject)).toBe(0);
  });

  test(
    "review/apply preserves bytes and baseline; stale reviews and dirty targets refuse before stash; stale records block and revoke is audited",
    () => {
      const dir = makeProject();
      const projectFile = join(dir, keepPath);
      const manifestFile = join(dir, ".claude", "last-upgrade-delivery.json");
      const originalProject = readFileSync(projectFile, "utf8");
      const originalManifest = readManifest(dir);
      const originalBaseline = structuredClone(originalManifest.baselines[keepPath]);

      const statusBeforeDryRun = git(dir, "status", "--porcelain=v1", "-z", "-uall");
      const dry = runUpgrade(dir, ["--dry-run", "--disposition", `keep-project=${keepPath}`]);
      expect(dry.out).toContain(`KEEP REVIEW ${keepPath}`);
      expect(dry.out).toContain("ACCEPTED DIVERGENCE (not delivered)");
      expect(git(dir, "status", "--porcelain=v1", "-z", "-uall")).toBe(statusBeforeDryRun);
      expect(stashCount(dir)).toBe(0);
      expect(readFileSync(manifestFile, "utf8")).toBe(`${JSON.stringify(originalManifest, null, 2)}\n`);
      expect(readFileSync(projectFile, "utf8")).toBe(originalProject);

      const hash = reviewHash(dry.out);
      const applied = runUpgrade(dir, [
        "--disposition",
        `keep-project=${keepPath}`,
        "--keep-review",
        hash,
      ]);
      expect(applied.out).toContain("ACCEPTED DIVERGENCE (not delivered)");
      expect(readFileSync(projectFile, "utf8")).toBe(originalProject);
      const accepted = readManifest(dir);
      expect(accepted.schemaVersion).toBe(3);
      expect(accepted.files).not.toContain(keepPath);
      expect(accepted.baselines[keepPath]).toEqual(originalBaseline);
      expect(accepted.projectKeeps[keepPath].status).toBe("accepted-divergence");
      expect(typeof accepted.projectKeeps[keepPath].projectSha256).toBe("string");
      expect(typeof accepted.projectKeeps[keepPath].effectiveTemplateSha256).toBe("string");
      expect(typeof accepted.projectKeeps[keepPath].templateSource).toBe("string");
      expect(accepted.projectKeeps[keepPath].reviewHash).toBe(hash);
      expect(accepted.projectKeeps[keepPath].priorBaseline).toEqual(originalBaseline);
      expect(
        accepted.decisions.some(
          (decision: any) =>
            decision.path === keepPath &&
            decision.verdict === "PROJECT_DIVERGENCE_ACCEPTED" &&
            decision.severity === "WARN" &&
            decision.reviewedHashes?.projectSha256 === accepted.projectKeeps[keepPath].projectSha256 &&
            decision.reviewedHashes?.effectiveTemplateSha256 ===
              accepted.projectKeeps[keepPath].effectiveTemplateSha256,
        ),
      ).toBe(true);
      expect(readFileSync(join(dir, ".claude", "last-upgrade-pr-body.md"), "utf8")).toContain(keepPath);
      commit(dir, "commit accepted fixture delivery");

      for (let i = 0; i < 2; i++) {
        const repeated = runUpgrade(dir, ["--dry-run"]);
        expect(repeated.out).toContain(`ACCEPTED DIVERGENCE (not delivered): ${keepPath}`);
        expect(repeated.out).not.toContain(`PROJECT_KEEP_STALE ${keepPath}`);
        expect(readManifest(dir).projectKeeps[keepPath]).toEqual(accepted.projectKeeps[keepPath]);
      }

      // Changing and committing the target after review invalidates the pinned
      // project hash. The old review must fail before manifest write or stash.
      writeFileSync(projectFile, `${originalProject}committed fixture edit\n`);
      commit(dir, "commit changed project bytes");
      const beforeStaleReviewManifest = readFileSync(manifestFile, "utf8");
      const staleReviewApply = runUpgrade(dir, [
        "--disposition",
        `keep-project=${keepPath}`,
        "--keep-review",
        hash,
      ]);
      expect(staleReviewApply.status).toBe(1);
      expect(staleReviewApply.out).toContain("missing or stale --keep-review");
      expect(readFileSync(manifestFile, "utf8")).toBe(beforeStaleReviewManifest);
      expect(readFileSync(projectFile, "utf8")).toBe(`${originalProject}committed fixture edit\n`);
      expect(stashCount(dir)).toBe(0);

      // The exact same path with changed bytes produces a new review hash. Apply
      // refuses a dirty target even when that newly rendered review is supplied.
      writeFileSync(projectFile, `${originalProject}committed fixture edit\ndirty fixture edit\n`);
      const dirtyStatus = git(dir, "status", "--porcelain=v1", "-z", "-uall");
      const dirtyDry = runUpgrade(dir, ["--dry-run", "--disposition", `keep-project=${keepPath}`]);
      expect(git(dir, "status", "--porcelain=v1", "-z", "-uall")).toBe(dirtyStatus);
      const beforeDirtyApply = readFileSync(manifestFile, "utf8");
      const dirtyApply = runUpgrade(dir, [
        "--disposition",
        `keep-project=${keepPath}`,
        "--keep-review",
        reviewHash(dirtyDry.out),
      ]);
      expect(dirtyApply.status).toBe(1);
      expect(dirtyApply.out).toContain("is dirty; commit or otherwise preserve it");
      expect(stashCount(dir)).toBe(0);
      expect(readFileSync(manifestFile, "utf8")).toBe(beforeDirtyApply);
      expect(readFileSync(projectFile, "utf8")).toBe(`${originalProject}committed fixture edit\ndirty fixture edit\n`);
      commit(dir, "commit changed fixture target");

      const beforeStale = readManifest(dir);
      const stale = runUpgrade(dir);
      expect(stale.status).toBe(1);
      expect(stale.out).toContain(`PROJECT_KEEP_STALE ${keepPath}`);
      // T-20261207-020: apply-mode abort assurance names the ONE write that did
      // happen (the v3 manifest decision rows) instead of claiming nothing changed.
      expect(stale.out).toContain("Stale keep preflight refused before stash or delivery;");
      expect(stale.out).toContain("no project file was modified");
      expect(stashCount(dir)).toBe(0);
      const staleManifest = readManifest(dir);
      expect(staleManifest.projectKeeps[keepPath]).toEqual(beforeStale.projectKeeps[keepPath]);
      expect(staleManifest.baselines[keepPath]).toEqual(originalBaseline);
      expect(staleManifest.files).toEqual(beforeStale.files);
      expect(staleManifest.decisions.at(-1)).toMatchObject({
        path: keepPath,
        verdict: "PROJECT_KEEP_STALE",
        severity: "ERROR",
      });

      commit(dir, "commit stale-keep audit fixture");
      const beforeRevoke = readManifest(dir);
      const revoke = runUpgrade(dir, ["--revoke-keep", keepPath]);
      expect(revoke.status).toBe(0);
      expect(revoke.out).toContain(`PROJECT_KEEP_REVOKED ${keepPath}`);
      const revoked = readManifest(dir);
      expect(revoked.projectKeeps).not.toHaveProperty(keepPath);
      expect(revoked.files).toEqual(beforeRevoke.files);
      expect(revoked.baselines).toEqual(beforeRevoke.baselines);
      expect(revoked.decisions).toHaveLength(beforeRevoke.decisions.length + 1);
      expect(revoked.decisions.at(-1)).toMatchObject({
        path: keepPath,
        verdict: "PROJECT_KEEP_REVOKED",
        severity: "INFO",
      });
      expect(readFileSync(projectFile, "utf8")).toBe(`${originalProject}committed fixture edit\ndirty fixture edit\n`);
      expect(stashCount(dir)).toBe(0);
    },
    300_000,
  );

  test("a stale accepted keep can be re-adopted through ordinary delivery guards", () => {
    const dir = makeProject();
    const projectFile = join(dir, keepPath);
    const manifestFile = join(dir, ".claude", "last-upgrade-delivery.json");
    const review = runUpgrade(dir, ["--dry-run", "--disposition", `keep-project=${keepPath}`]);
    const accepted = runUpgrade(dir, [
      "--disposition",
      `keep-project=${keepPath}`,
      "--keep-review",
      reviewHash(review.out),
    ]);
    expect(accepted.status).toBe(0);
    commit(dir, "accept fixture keep before adoption regression");

    const edited = `${readFileSync(projectFile, "utf8")}later committed project change\n`;
    writeFileSync(projectFile, edited);
    commit(dir, "make accepted keep stale");
    const staleManifest = readFileSync(manifestFile, "utf8");

    const dryAdopt = runUpgrade(dir, ["--dry-run", "--disposition", `adopt-template=${keepPath}`]);
    expect(dryAdopt.out).not.toContain(`PROJECT_KEEP_STALE ${keepPath}`);
    expect(dryAdopt.out).toContain("DISPOSITION (adopt-template)");
    expect(readFileSync(manifestFile, "utf8")).toBe(staleManifest);
    expect(readFileSync(projectFile, "utf8")).toBe(edited);

    const adopted = runUpgrade(dir, ["--disposition", `adopt-template=${keepPath}`]);
    expect(adopted.status).toBe(0);
    expect(readFileSync(projectFile, "utf8")).not.toBe(edited);
    const after = readManifest(dir);
    expect(after.projectKeeps).not.toHaveProperty(keepPath);
    expect(after.decisions.some((row: any) => row.path === keepPath && row.verdict === "ADOPT")).toBe(true);
    expect(after.baselines[keepPath]).toBeDefined();
  }, 300_000);

  test.each([1, 2])("v%d manifests migrate to v3 without losing baselines or tombstones", (schemaVersion) => {
    const dir = makeProject(schemaVersion);
    const manifestFile = join(dir, ".claude", "last-upgrade-delivery.json");
    const manifest = readManifest(dir);
    const tombstonePath = "docs/context.md";
    expect(existsSync(join(workspaceRoot, "templates", "common", tombstonePath))).toBe(true);
    manifest.baselines[tombstonePath] = {
      hash: "e".repeat(64),
      templateVersion: "0.0.0",
    };
    manifest.tombstones[tombstonePath] = {
      hash: "e".repeat(64),
      templateVersion: "0.0.0",
      recordedAt: "2026-12-05",
      reason: "migration preservation fixture",
    };
    writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
    commit(dir, `seed schema v${schemaVersion} tombstone`);

    const review = runUpgrade(dir, ["--dry-run", "--disposition", `keep-project=${keepPath}`]);
    const applied = runUpgrade(dir, [
      "--disposition",
      `keep-project=${keepPath}`,
      "--keep-review",
      reviewHash(review.out),
    ]);
    expect(applied.status).toBe(0);
    const migrated = readManifest(dir);
    expect(migrated.schemaVersion).toBe(3);
    expect(migrated.baselines[tombstonePath]).toEqual(manifest.baselines[tombstonePath]);
    expect(migrated.tombstones[tombstonePath]).toEqual(manifest.tombstones[tombstonePath]);
  }, 300_000);
});
