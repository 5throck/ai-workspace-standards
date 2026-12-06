/**
 * Unit + CLI tests for scripts/audit-country-assets.ts — the fleet country-profile
 * drift gate (design docs/designs/2026-12-06-country-asset-drift-gate-design.md).
 *
 * Covers both defect directions:
 *   A — country-scoped assets in a region-neutral project (no ACTIVE.md, or an
 *       explicit neutral declaration);
 *   B — a missing ACTIVE.md is NEVER read as neutrality when assets are present
 *       (the co-safety case): `profile_missing_with_assets` fires.
 *
 * All fixtures are built in a temp directory. The real `Projects/` tree is never
 * touched, and the asset registry is always the committed schema SSOT.
 *
 * @version 1.0.0
 */

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  auditFleet,
  detectAssets,
  loadCountryScopedAssets,
  parseActiveProfile,
  renderTable,
} from "../../scripts/audit-country-assets.ts";

const SCRIPT = join(import.meta.dir, "..", "..", "scripts", "audit-country-assets.ts");
const REGISTRY = loadCountryScopedAssets();
const KR_KEYS = Object.keys(REGISTRY.env);
const KR_SKILLS = Object.keys(REGISTRY.skills);
const KR_DIRS = Object.keys(REGISTRY.dirs);
const KR_AGENTS = Object.keys(REGISTRY.agents);

const NEUTRAL_PROFILE = "# Active Country Profile\n\nActive jurisdiction: none\n";
const KR_PROFILE = "# Active Country Profile\n\nActive jurisdiction: KR — Republic of Korea.\n";
const KR_BULLET_PROFILE = "# Active Country Profile\n\n- **Active**: [KR](KR.md) — Republic of Korea, set 2026-12-06\n";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), "audit-country-assets-"));
  tempDirs.push(dir);
  return dir;
}

interface ProjectSpec {
  profile?: string | null;
  envSample?: string;
  env?: string;
  skillRoot?: string;
  skills?: string[];
  dirs?: string[];
  agents?: string[];
  extraFiles?: string[];
}

function makeProject(root: string, name: string, spec: ProjectSpec = {}): string {
  const dir = join(root, name);
  mkdirSync(join(dir, "docs", "countries"), { recursive: true });

  const profile = spec.profile === undefined ? KR_PROFILE : spec.profile;
  if (profile !== null) writeFileSync(join(dir, "docs", "countries", "ACTIVE.md"), profile, "utf8");

  const envSample =
    spec.envSample ??
    `${KR_KEYS.map((key) => `${key}=sample_value_for_${key.toLowerCase()}`).join("\n")}\nAPI_KEY=generic\n`;
  writeFileSync(join(dir, ".env.sample"), envSample, "utf8");
  if (spec.env !== undefined) writeFileSync(join(dir, ".env"), spec.env, "utf8");

  for (const skill of spec.skills ?? []) {
    const skillDir = join(dir, spec.skillRoot ?? "skills", skill);
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, "SKILL.md"), `# ${skill}\n`, "utf8");
  }
  for (const rel of spec.dirs ?? []) {
    mkdirSync(join(dir, rel), { recursive: true });
    writeFileSync(join(dir, rel, ".keep"), "", "utf8");
  }
  for (const agent of spec.agents ?? []) {
    mkdirSync(join(dir, "agents"), { recursive: true });
    writeFileSync(join(dir, "agents", `${agent}.md`), `# ${agent}\n`, "utf8");
  }
  for (const rel of spec.extraFiles ?? []) {
    mkdirSync(join(dir, rel, ".."), { recursive: true });
    writeFileSync(join(dir, rel), "# profile knowledge\n", "utf8");
  }
  return dir;
}

function fullKrProject(root: string, name: string, profile = KR_PROFILE): string {
  return makeProject(root, name, {
    profile,
    skills: KR_SKILLS,
    dirs: KR_DIRS,
    agents: KR_AGENTS,
  });
}

function runCli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("bun", [SCRIPT, ...args], { cwd: join(import.meta.dir, "..", ".."), encoding: "utf-8" });
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function codesOf(root: string, project: string): string[] {
  const report = auditFleet({ root, registry: REGISTRY });
  const entry = report.projects.find((item) => item.name === project);
  return (entry?.findings ?? []).map((finding) => finding.code);
}

// ── Registry (SSOT) ──────────────────────────────────────────────────────────

describe("registry (docs/workspace-schema.json -> country_scoped_assets)", () => {
  test("loads every asset class from the committed schema, no hardcoded list", () => {
    expect(REGISTRY.skills["k-law"]).toBe("KR");
    expect(REGISTRY.env.DART_API_KEY).toBe("KR");
    expect(REGISTRY.dirs["regulations/KR"]).toBe("KR");
    expect(REGISTRY.agents["public-data-analyst"]).toBe("KR");
    expect(KR_KEYS.length).toBeGreaterThanOrEqual(6);
  });
});

// ── Profile parsing ──────────────────────────────────────────────────────────

describe("parseActiveProfile", () => {
  test("bullet form: - **Active**: [KR](KR.md) — ...", () => {
    expect(parseActiveProfile(KR_BULLET_PROFILE)).toMatchObject({ state: "country", country: "KR" });
  });
  test("one-line form: Active jurisdiction: KR — ...", () => {
    expect(parseActiveProfile(KR_PROFILE)).toMatchObject({ state: "country", country: "KR" });
  });
  test("one-line form without a trailing description", () => {
    expect(parseActiveProfile("Active jurisdiction: US\n")).toMatchObject({ state: "country", country: "US" });
  });
  test("explicit neutrality is its own state", () => {
    expect(parseActiveProfile(NEUTRAL_PROFILE).state).toBe("neutral");
    expect(parseActiveProfile("- **Active**: region-neutral\n").state).toBe("neutral");
    expect(parseActiveProfile("- **Active**: n/a\n").state).toBe("neutral");
  });
  test("a file with no declaration is unparsable, never neutral", () => {
    expect(parseActiveProfile("# Active Country Profile\n\nTBD\n").state).toBe("unparsable");
  });
});

// ── Direction A: assets without a profile ────────────────────────────────────

describe("direction A — assets without a profile", () => {
  test("clean neutral project produces no findings", () => {
    const root = makeRoot();
    makeProject(root, "neutral-clean", { profile: NEUTRAL_PROFILE, envSample: "API_KEY=generic\n" });

    const report = auditFleet({ root, registry: REGISTRY });
    expect(report.projects[0].profile.state).toBe("neutral");
    expect(report.projects[0].findings).toEqual([]);
    expect(report.summary.errors).toBe(0);
  });

  test("neutral project with one KR env key flags asset_without_profile (file is present, so no profile_missing)", () => {
    const root = makeRoot();
    makeProject(root, "neutral-env", {
      profile: NEUTRAL_PROFILE,
      envSample: "DART_API_KEY=abc123\nAPI_KEY=generic\n",
    });

    const report = auditFleet({ root, registry: REGISTRY });
    const findings = report.projects[0].findings;
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: "asset_without_profile",
      severity: "error",
      asset: "env-key:DART_API_KEY",
      path: ".env.sample",
    });
    expect(findings.map((finding) => finding.code)).not.toContain("profile_missing_with_assets");
  });

  test("neutral project with a k-* skill flags asset_without_profile at the skill root", () => {
    const root = makeRoot();
    makeProject(root, "neutral-skill", { profile: NEUTRAL_PROFILE, envSample: "API_KEY=generic\n", skills: ["k-law"] });

    const report = auditFleet({ root, registry: REGISTRY });
    expect(report.projects[0].findings).toHaveLength(1);
    expect(report.projects[0].findings[0]).toMatchObject({
      code: "asset_without_profile",
      asset: "skill:k-law",
      path: "skills/k-law",
    });
  });

  test("skill detection follows every platform mirror root in registry order", () => {
    const root = makeRoot();
    makeProject(root, "mirror-skill", {
      profile: NEUTRAL_PROFILE,
      envSample: "API_KEY=generic\n",
      skillRoot: ".hermes/skills",
      skills: ["k-dart"],
    });
    const assets = detectAssets(join(root, "mirror-skill"), REGISTRY);
    expect(assets.map((asset) => asset.path)).toContain(".hermes/skills/k-dart");
  });
});

// ── Direction B: a profile that was never recorded (co-safety) ───────────────

describe("direction B — missing ACTIVE.md is never neutrality", () => {
  test("missing ACTIVE.md + regulations/KR emits profile_missing_with_assets AND asset_without_profile", () => {
    const root = makeRoot();
    makeProject(root, "co-safety-like", {
      profile: null,
      envSample: "API_KEY=generic\n",
      dirs: ["regulations/KR"],
    });

    const report = auditFleet({ root, registry: REGISTRY });
    const project = report.projects[0];
    expect(project.profile.state).toBe("missing");
    expect(project.profile.country).toBeNull();

    const codes = project.findings.map((finding) => finding.code).sort();
    expect(codes).toEqual(["asset_without_profile", "profile_missing_with_assets"]);

    const decision = project.findings.find((finding) => finding.code === "profile_missing_with_assets");
    expect(decision?.severity).toBe("error");
    expect(decision?.path).toBe("docs/countries/ACTIVE.md");
    expect(decision?.message).toContain("region-neutral");
    expect(decision?.message).toContain("country-scoped");
  });

  test("the restored co-safety shape (KR profile + KR assets) is clean", () => {
    const root = makeRoot();
    fullKrProject(root, "co-safety-restored", KR_BULLET_PROFILE);
    const report = auditFleet({ root, registry: REGISTRY });
    expect(report.projects[0].findings).toEqual([]);
  });
});

// ── Country mismatch + opt-out warnings ──────────────────────────────────────

describe("country mismatch and missing expected assets", () => {
  test("US profile with KR assets flags asset_country_mismatch", () => {
    const root = makeRoot();
    makeProject(root, "us-project", {
      profile: "Active jurisdiction: US\n",
      envSample: "API_KEY=generic\n",
      skills: ["k-law"],
      dirs: ["regulations/KR"],
    });

    const report = auditFleet({ root, registry: REGISTRY });
    const findings = report.projects[0].findings;
    expect(findings.every((finding) => finding.code === "asset_country_mismatch")).toBe(true);
    expect(findings.map((finding) => finding.path).sort()).toEqual(["regulations/KR", "skills/k-law"]);
  });

  test("KR profile with registered assets absent is a warning, never a failure", () => {
    const root = makeRoot();
    makeProject(root, "kr-optout", { profile: KR_PROFILE, envSample: `${KR_KEYS[0]}=x\n` });

    const report = auditFleet({ root, registry: REGISTRY });
    const findings = report.projects[0].findings;
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((finding) => finding.code === "missing_expected_asset")).toBe(true);
    expect(findings.every((finding) => finding.severity === "warning")).toBe(true);
    expect(report.summary.errors).toBe(0);
    expect(report.summary.warnings).toBe(findings.length);
  });

  test("a KR profile with a matching asset never warns about that asset", () => {
    const root = makeRoot();
    makeProject(root, "kr-one-skill", {
      profile: KR_PROFILE,
      envSample: `${KR_KEYS[0]}=x\n`,
      skills: ["k-law"],
    });
    const report = auditFleet({ root, registry: REGISTRY });
    const paths = report.projects[0].findings.map((finding) => finding.path);
    expect(paths).not.toContain("skills/k-law");
  });
});

// ── Profile knowledge files are not assets ───────────────────────────────────

describe("docs/countries/<CC>.md is profile knowledge, not a country-scoped asset", () => {
  test("a neutral project carrying docs/countries/KR.md is not flagged", () => {
    const root = makeRoot();
    makeProject(root, "neutral-with-profile-doc", {
      profile: NEUTRAL_PROFILE,
      envSample: "API_KEY=generic\n",
      extraFiles: ["docs/countries/KR.md"],
    });

    const report = auditFleet({ root, registry: REGISTRY });
    expect(report.projects[0].findings).toEqual([]);
  });
});

// ── Env blocks ───────────────────────────────────────────────────────────────

describe("country-scoped env blocks", () => {
  test("a block with no registered keys is reported once as an env-block asset", () => {
    const root = makeRoot();
    makeProject(root, "block-only", {
      profile: NEUTRAL_PROFILE,
      envSample: "# >>> country-scoped:KR\nSOME_UNREGISTERED_KEY=x\n# <<< country-scoped:KR\nAPI_KEY=generic\n",
    });

    const report = auditFleet({ root, registry: REGISTRY });
    const findings = report.projects[0].findings;
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ code: "asset_without_profile", asset: "env-block:KR", path: ".env.sample" });
  });

  test("a block whose keys are all registered is not double-reported", () => {
    const root = makeRoot();
    makeProject(root, "block-covered", {
      profile: NEUTRAL_PROFILE,
      envSample: `# >>> country-scoped:KR\n${KR_KEYS.map((key) => `${key}=x`).join("\n")}\n# <<< country-scoped:KR\n`,
    });

    const report = auditFleet({ root, registry: REGISTRY });
    const assets = report.projects[0].findings.map((finding) => finding.asset);
    expect(assets).toContain(`env-key:${KR_KEYS[0]}`);
    expect(assets.filter((asset) => asset.startsWith("env-block:"))).toHaveLength(0);
  });
});

// ── CLI contract ─────────────────────────────────────────────────────────────

describe("CLI contract", () => {
  test("strict (default) exits 1 on findings; --no-strict exits 0", () => {
    const root = makeRoot();
    makeProject(root, "drifted", { profile: NEUTRAL_PROFILE, envSample: "DART_API_KEY=secret\n" });

    expect(runCli(["--root", root]).status).toBe(1);
    expect(runCli(["--root", root, "--strict"]).status).toBe(1);
    expect(runCli(["--root", root, "--no-strict"]).status).toBe(0);
  });

  test("warnings alone never fail a strict run", () => {
    const root = makeRoot();
    makeProject(root, "kr-optout", { profile: KR_PROFILE, envSample: `${KR_KEYS[0]}=x\n` });
    expect(runCli(["--root", root]).status).toBe(0);
  });

  test("--json emits the stable report schema and exits 0 on a clean fleet", () => {
    const root = makeRoot();
    fullKrProject(root, "clean-kr");
    const result = runCli(["--root", root, "--json"]);
    expect(result.status).toBe(0);

    const report = JSON.parse(result.stdout);
    expect(Object.keys(report)).toEqual(["version", "generatedAt", "root", "projects", "summary"]);
    expect(report.version).toBe("1.0.0");
    expect(report.projects[0]).toMatchObject({ name: "clean-kr", profile: { state: "country", country: "KR" } });
    expect(report.summary).toMatchObject({ projects: 1, cleanProjects: 1, errors: 0, warnings: 0 });
  });

  test("--project filters the scan; an unknown project is a usage error (exit 2)", () => {
    const root = makeRoot();
    makeProject(root, "one", { profile: NEUTRAL_PROFILE, envSample: "API_KEY=x\n" });
    makeProject(root, "two", { profile: NEUTRAL_PROFILE, envSample: "API_KEY=x\n" });

    const filtered = runCli(["--root", root, "--project", "one", "--json"]);
    expect(filtered.status).toBe(0);
    expect(JSON.parse(filtered.stdout).projects.map((project: { name: string }) => project.name)).toEqual(["one"]);

    expect(runCli(["--root", root, "--project", "nope"]).status).toBe(2);
  });

  test("a missing root and an unknown flag exit 2", () => {
    expect(runCli(["--root", join(makeRoot(), "absent")]).status).toBe(2);
    expect(runCli(["--bogus"]).status).toBe(2);
  });

  test("secret values never appear in human or JSON output", () => {
    const root = makeRoot();
    const canary = "SUPER_SECRET_VALUE_9f3a";
    makeProject(root, "secret-check", { profile: NEUTRAL_PROFILE, envSample: `DART_API_KEY=${canary}\n` });

    const human = runCli(["--root", root, "--no-strict"]);
    const json = runCli(["--root", root, "--json", "--no-strict"]);
    for (const output of [human.stdout, human.stderr, json.stdout, json.stderr]) {
      expect(output).not.toContain(canary);
    }
    expect(human.stdout).toContain("DART_API_KEY");
    expect(json.stdout).toContain("DART_API_KEY");
  });
});

// ── Table rendering ──────────────────────────────────────────────────────────

describe("renderTable", () => {
  test("uses the four contract columns and collapses repeated env rows", () => {
    const root = makeRoot();
    makeProject(root, "neutral-env", { profile: NEUTRAL_PROFILE, envSample: "DART_API_KEY=a\nLAW_API_OC=b\n" });
    const report = auditFleet({ root, registry: REGISTRY });
    const table = renderTable(report);

    expect(table.split("\n")[0]).toMatch(/^project\s+\| profile\s+\| finding\s+\| path$/);
    expect(table).toContain("asset_without_profile");
    expect(table).toContain(".env.sample x2");
  });
});
