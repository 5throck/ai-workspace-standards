/**
 * upgrade-project — country-scoped skill LIFECYCLE RECORD gating (T-20261207-023)
 * @version 1.0.0
 *
 * DEFECT: the COUNTRY-SCOPED SKILL PRUNE deleted skills/<name>/ + platform mirrors
 * for a non-matching project country, but docs/lifecycle/skills/<name>.md rides the
 * TEMPLATE TREE SYNC `WORKSPACE` claim (add-if-missing, runs earlier). A project
 * that deliberately removed the six KR records (co-work, supported: []) therefore
 * got six TOMBSTONED (ERROR) rows on EVERY upgrade — the engine forever offering
 * files the project intentionally deleted.
 *
 * Pinned claims:
 *   (a) a project with no KR support gets no k-* record delivered AND no TOMBSTONE row;
 *   (b) a KR project keeps receiving them;
 *   (c) variant.json skill_manifest.variant_specific keeps that record without KR support;
 *   (d) a non-country-scoped record is unaffected (its tombstone still fires).
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, test } from "bun:test";

import { baselineKeyFor } from "../../scripts/lib/upgrade-policy.ts";
import { loadCountryScopedSkills } from "../../scripts/lib/country-scoped-skill-records.ts";
import { gitCleanEnv } from "../../scripts/lib/git-env.ts";
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from "../helpers/fixture-git.ts";

const workspaceRoot = resolve(import.meta.dir, "..", "..");
const upgradeScript = join(workspaceRoot, "scripts", "upgrade-project.ts");
const VARIANT = "co-develop";
const KR_SKILLS = Object.keys(loadCountryScopedSkills()).sort();
const NON_SCOPED_RECORD = "docs/lifecycle/skills/sync.md";

const MANIFEST = join(".claude", "last-upgrade-delivery.json");
const created: string[] = [];

afterAll(() => {
  for (const tmp of created) rmSync(tmp, { recursive: true, force: true });
});

interface FixtureOptions {
  country: string;
  /** Record paths to seed into the delivery baseline as previously delivered. */
  deliveredRecords?: string[];
  /** Declare these skills in variant.json skill_manifest.variant_specific. */
  manifestSkills?: string[];
}

function makeProject(options: FixtureOptions): string {
  const tmp = mkdtempSync(join(tmpdir(), "upgrade-country-records-"));
  created.push(tmp);
  assertCallerEnvSafeForGitFixtures(tmp);
  spawnSync("git", ["init", "-q"], { cwd: tmp, env: gitCleanEnv(), stdio: ["ignore", "pipe", "pipe"] });
  assertFixtureGitIdentity(tmp);
  spawnSync("git", ["-C", tmp, "config", "user.email", "test@example.com"], { env: gitCleanEnv(), stdio: "ignore" });
  spawnSync("git", ["-C", tmp, "config", "user.name", "Test"], { env: gitCleanEnv(), stdio: "ignore" });
  mkdirSync(join(tmp, ".claude"), { recursive: true });
  writeFileSync(
    join(tmp, ".claude", "template-version.txt"),
    `variant=${VARIANT}\nversion=0.0.0\ncountry=${options.country}\n`,
  );
  if (options.manifestSkills?.length) {
    writeFileSync(
      join(tmp, "variant.json"),
      JSON.stringify(
        {
          name: VARIANT,
          skill_manifest: { variant_specific: options.manifestSkills.map((name) => ({ name })) },
        },
        null,
        2,
      ) + "\n",
    );
  }
  const records = options.deliveredRecords ?? [];
  if (records.length > 0) {
    const baselines: Record<string, { hash: string; templateVersion: string }> = {};
    for (const rel of records) {
      baselines[rel] = { hash: baselineKeyFor(rel, `# prior delivery fixture (${rel})\n`), templateVersion: "0.0.0" };
    }
    writeFileSync(
      join(tmp, MANIFEST),
      JSON.stringify(
        {
          schemaVersion: 2,
          timestamp: "fixture",
          project: "fixture",
          templateVersion: "0.0.0",
          templateSha: "",
          baseSha: "",
          files: records,
          baselines,
          decisions: [],
        },
        null,
        2,
      ) + "\n",
    );
  }
  spawnSync("git", ["-C", tmp, "add", "-A"], { env: gitCleanEnv(), stdio: "ignore" });
  spawnSync("git", ["-C", tmp, "commit", "-q", "-m", "chore: fixture"], {
    env: gitCleanEnv(),
    stdio: "ignore",
  });
  return tmp;
}

function run(tmp: string): { status: number; out: string } {
  const result = spawnSync("bun", [upgradeScript, tmp, "--variant", VARIANT, "--yes", "--dry-run"], {
    encoding: "utf-8",
    timeout: 600000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return { status: result.status ?? -1, out: `${result.stdout ?? ""}\n${result.stderr ?? ""}` };
}

describe("upgrade-project country-scoped skill lifecycle records (T-20261207-023)", () => {
  test("(a)+(d) no KR support: no k-* record seeded, no k-* tombstone; non-scoped record still tombstones", () => {
    const deliveredRecords = [...KR_SKILLS.map((s) => `docs/lifecycle/skills/${s}.md`), NON_SCOPED_RECORD];
    const tmp = makeProject({ country: "none", deliveredRecords });
    const { out } = run(tmp);

    for (const skill of KR_SKILLS) {
      const rel = `docs/lifecycle/skills/${skill}.md`;
      // Loud gating line, naming the skill and the country.
      expect(out).toContain(`SKIP   ${rel}  (KR-scoped skill lifecycle record — skill '${skill}', project country: none)`);
      // (a) no tombstone, no re-delivery.
      expect(out).not.toContain(`TOMBSTONE (SKIP): ${rel}`);
      expect(out).not.toContain(`NEW    ${rel}`);
      expect(out).not.toContain(`COPIED: ${rel}`);
    }
    // (d) the non-scoped record is unaffected — its tombstone still fires.
    expect(out).toContain(`TOMBSTONE (SKIP): ${NON_SCOPED_RECORD}`);
    // Nothing was written on disk (dry-run + gated).
    for (const skill of KR_SKILLS) {
      expect(existsSync(join(tmp, `docs/lifecycle/skills/${skill}.md`))).toBe(false);
    }
    expect(readFileSync(join(tmp, MANIFEST), "utf8")).toContain('"schemaVersion": 2');
  }, 600000);

  test("(b) a KR project keeps receiving the six records", () => {
    const tmp = makeProject({ country: "KR" });
    const { out } = run(tmp);
    for (const skill of KR_SKILLS) {
      const rel = `docs/lifecycle/skills/${skill}.md`;
      expect(out).toContain(`NEW    ${rel}  (workspace seed)`);
      expect(out).not.toContain(`SKIP   ${rel}  (`);
    }
  }, 600000);

  test("(c) skill_manifest.variant_specific keeps k-law without KR support", () => {
    const tmp = makeProject({ country: "none", manifestSkills: ["k-law"] });
    const { out } = run(tmp);
    expect(out).toContain("NEW    docs/lifecycle/skills/k-law.md  (workspace seed)");
    for (const skill of KR_SKILLS.filter((s) => s !== "k-law")) {
      const rel = `docs/lifecycle/skills/${skill}.md`;
      expect(out).toContain(`SKIP   ${rel}  (KR-scoped skill lifecycle record — skill '${skill}', project country: none)`);
    }
  }, 600000);
});
