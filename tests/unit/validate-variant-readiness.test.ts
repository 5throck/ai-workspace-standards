/**
 * Unit tests for validate-variant-readiness.ts (v2.0.0) — the stable operational
 * readiness layer (design 2026-12-07-stable-operational-readiness-design.md,
 * ADR-0099 Amendment 1).
 *
 * Pinned here:
 *  - the pure gate decision (evaluateReadinessGate) — the single definition
 *    validate-templates RDG-01 uses;
 *  - criterion evaluation against fixtures: passing, failing, adoption-only,
 *    country-profile failure, service-bearing pass/fail, non-service SKIP;
 *  - the workspace-service section against passing/failing/empty fixtures;
 *  - the parsers (placeholders, waived-as-met, client-exposed secrets, upgrade rows).
 *
 * Command-backed rows (R2/R3/R4/R5/R9) are not spawned here — the fixtures are not
 * real variants. evaluateLocalCriteria is the filesystem-only subset (one
 * definition shared with buildVariantReport).
 *
 * @version 1.0.0
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ADR_IMPLEMENTATION_AMENDMENT_DATE,
  READINESS_AMENDMENT_DATE,
  adrImplementationSoak,
  adrInScope,
  adrStatusOf,
  buildVariantReport,
  buildWorkspaceServiceReport,
  cleanPathToken,
  clientExposedSecrets,
  countCriteria,
  declaredVariantName,
  detectServiceBearing,
  evaluateAdrFile,
  evaluateLocalCriteria,
  evaluateReadinessGate,
  extractBacktickedPaths,
  findPlaceholders,
  findOrphanVariantClaims,
  findRepresentativeProject,
  findUnresolvedUpgradeRows,
  findWaivedButMetRows,
  listServiceDirNames,
  notATemplateEvidence,
  notATemplateReport,
  summarizeByStatus,
  verdictFor,
  yamlPathList,
  type Criterion,
} from "../../scripts/validate-variant-readiness.ts";

const FIXTURES = join(import.meta.dir, "..", "fixtures", "readiness");
const LIFECYCLE = join(FIXTURES, "lifecycle");
const fixture = (name: string) => join(FIXTURES, name);
const local = (name: string) => evaluateLocalCriteria(fixture(name), { lifecycleRoot: LIFECYCLE });
const byId = (criteria: Criterion[], id: string) => criteria.find((c) => c.id === id);

describe("evaluateReadinessGate (single gate definition)", () => {
  test("a non-stable variant never gates and is never grandfathered", () => {
    const d = evaluateReadinessGate({ status: "beta", statusSince: "2026-12-01", report: null });
    expect(d.reasons).toEqual([]);
    expect(d.grandfather).toBe(false);
  });

  test("stable after the amendment with no report is a gate failure", () => {
    const d = evaluateReadinessGate({ status: "stable", statusSince: "2026-12-07", report: null });
    expect(d.reasons.length).toBe(1);
    expect(d.reasons[0]).toContain("no readiness report");
  });

  test("stable before the amendment with no report is grandfathered (WARN, not FAIL)", () => {
    const d = evaluateReadinessGate({ status: "stable", statusSince: "2026-11-30", report: null });
    expect(d.reasons).toEqual([]);
    expect(d.grandfather).toBe(true);
  });

  test("a recorded report with a FAIL blocks regardless of promotion date", () => {
    const d = evaluateReadinessGate({
      status: "stable",
      statusSince: "2026-11-30",
      report: { counts: { pass: 9, fail: 1, skip: 0 }, generatedAt: "2026-12-07T00:00:00.000Z", verdict: "NOT-READY" },
    });
    expect(d.reasons.some((r) => r.includes("1 FAIL"))).toBe(true);
  });

  test("a report recorded before the stable transition is stale", () => {
    const d = evaluateReadinessGate({
      status: "stable",
      statusSince: "2026-12-08",
      report: { counts: { pass: 11, fail: 0, skip: 0 }, generatedAt: "2026-12-07T00:00:00.000Z", verdict: "READY" },
    });
    expect(d.reasons.some((r) => r.includes("predates"))).toBe(true);
  });

  test("a fresh passing report clears the gate", () => {
    const d = evaluateReadinessGate({
      status: "stable",
      statusSince: "2026-12-07",
      report: { counts: { pass: 11, fail: 0, skip: 0 }, generatedAt: "2026-12-07T12:00:00.000Z", verdict: "READY" },
    });
    expect(d.reasons).toEqual([]);
    expect(d.grandfather).toBe(false);
  });

  test("the amendment date constant matches the design/ADR date", () => {
    expect(READINESS_AMENDMENT_DATE).toBe("2026-12-07");
  });
});

describe("countCriteria / verdictFor", () => {
  const criteria: Criterion[] = [
    { id: "a", title: "a", status: "PASS", evidence: "" },
    { id: "b", title: "b", status: "FAIL", evidence: "" },
    { id: "c", title: "c", status: "SKIP", evidence: "" },
  ];

  test("counts by status", () => {
    expect(countCriteria(criteria)).toEqual({ pass: 1, fail: 1, skip: 1, warn: 0 });
  });

  test("any FAIL is NOT-READY", () => {
    expect(verdictFor({ adoptionOnly: false, counts: { fail: 1 } })).toBe("NOT-READY");
  });

  test("adoption-only always reports SKIP", () => {
    expect(verdictFor({ adoptionOnly: true, counts: { fail: 0 } })).toBe("SKIP");
  });
});

describe("fixture: passing variant", () => {
  const criteria = local("passing-variant");

  test("no FAIL across the filesystem criteria", () => {
    expect(criteria.filter((c) => c.status === "FAIL")).toEqual([]);
  });

  test("docs completeness passes and country profile matches", () => {
    expect(byId(criteria, "R8")?.status).toBe("PASS");
    expect(byId(criteria, "R10")?.status).toBe("PASS");
  });

  test("agent registration and admission attestation pass", () => {
    expect(byId(criteria, "R6")?.status).toBe("PASS");
    expect(byId(criteria, "R11")?.status).toBe("PASS");
  });

  test("a non-service template SKIPs the service-bearing section", () => {
    expect(byId(criteria, "S-DETECT")?.status).toBe("SKIP");
  });
});

describe("fixture: failing variant", () => {
  const criteria = local("failing-variant");

  test("missing phase-definitions + unresolved placeholder fail docs completeness", () => {
    const r8 = byId(criteria, "R8");
    expect(r8?.status).toBe("FAIL");
    expect(r8?.evidence).toContain("phase-definitions");
    expect(r8?.evidence).toContain("TODO:");
  });

  test("a profile whose frontmatter code disagrees fails R10", () => {
    const r10 = byId(criteria, "R10");
    expect(r10?.status).toBe("FAIL");
    expect(r10?.evidence).toContain("KR");
  });
});

describe("fixture: country-profile failure", () => {
  test("missing supported codes and a mismatched frontmatter both fail", () => {
    const r10 = byId(local("country-profile-failure"), "R10");
    expect(r10?.status).toBe("FAIL");
    expect(r10?.evidence).toContain("US");
    expect(r10?.evidence).toContain("DE");
  });
});

describe("fixture: adoption-only variant", () => {
  test("the report is SKIP and no readiness command runs", () => {
    const { report } = buildVariantReport(fixture("adoption-only-variant"), {
      deep: false,
      readiness: true,
      fleetRoot: null,
    });
    expect(report.verdict).toBe("SKIP");
    expect(report.criteria.every((c) => c.status === "SKIP")).toBe(true);
  });
});

describe("fixture: service-bearing detection and criteria", () => {
  test("detection fires on playground/index.html + vite.config.ts", () => {
    const d = detectServiceBearing(fixture("service-bearing-passing"));
    expect(d.bearing).toBe(true);
    expect(d.markers).toContain("playground/index.html");
    expect(d.markers).toContain("playground/vite.config.ts");
  });

  test("a passing service-bearing template passes S1-S8", () => {
    const criteria = local("service-bearing-passing");
    for (const id of ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"]) {
      expect({ id, status: byId(criteria, id)?.status }).toEqual({ id, status: "PASS" });
    }
  });

  test("a failing service-bearing template fails on backup/restore and runbook", () => {
    const criteria = local("service-bearing-failing");
    expect(byId(criteria, "S3")?.status).toBe("FAIL");
    expect(byId(criteria, "S5")?.status).toBe("FAIL");
    expect(byId(criteria, "S7")?.status).toBe("FAIL");
  });

  test("real templates: co-design and co-game are service-bearing", () => {
    const root = join(import.meta.dir, "..", "..");
    expect(detectServiceBearing(join(root, "templates", "co-design")).bearing).toBe(true);
    const game = detectServiceBearing(join(root, "templates", "co-game"));
    expect(game.bearing).toBe(true);
    expect(game.markers.some((m) => m.startsWith("projects/"))).toBe(true);
  });
});

describe("workspace service readiness", () => {
  test("an empty services/ root is a SKIP (no directories)", () => {
    expect(listServiceDirNames(join(FIXTURES, "services", "services-empty"))).toEqual([]);
  });

  test("the passing service fixture is READY", () => {
    const report = buildWorkspaceServiceReport(join(FIXTURES, "services", "services-passing"));
    expect(report.counts.fail).toBe(0);
    expect(report.verdict).toBe("READY");
  });

  test("the failing service fixture fails the runbook and user-manual criteria", () => {
    const report = buildWorkspaceServiceReport(join(FIXTURES, "services", "services-failing"));
    expect(report.counts.fail).toBeGreaterThan(0);
    expect(report.criteria.find((c) => c.id === "W4")?.status).toBe("FAIL");
    expect(report.criteria.find((c) => c.id === "W5")?.status).toBe("FAIL");
  });

  test("service directory names are sorted", () => {
    expect(listServiceDirNames(join(FIXTURES, "services"))).toEqual(["services-empty", "services-failing", "services-passing"]);
  });
});

describe("template-less variant (self-declared project variant, T-20261207-022)", () => {
  const ROOT = join(import.meta.dir, "..", "..");
  const runCli = (args: string[]) => {
    const r = Bun.spawnSync([process.execPath, join(ROOT, "scripts", "validate-variant-readiness.ts"), ...args], {
      cwd: ROOT,
      stdout: "pipe",
      stderr: "pipe",
    });
    return { status: r.exitCode, out: `${r.stdout.toString()}${r.stderr.toString()}` };
  };
  const expected = "not-a-template: no templates/co-no-such-variant (self-declared project variant; see T-20261207-022)";

  test("the evidence string names the self-declared project variant", () => {
    expect(notATemplateEvidence("co-no-such-variant")).toBe(expected);
    expect(notATemplateReport("co-no-such-variant").verdict).toBe("SKIP");
  });

  test("--variant on a name with no template is a SKIP verdict, exit 0 (not a path error)", () => {
    const r = runCli(["--variant", "co-no-such-variant", "--json"]);
    expect(r.status).toBe(0);
    const parsed = JSON.parse(r.out) as { verdict: string; status: string; criteria: Criterion[] };
    expect(parsed.verdict).toBe("SKIP");
    expect(parsed.status).toBe("not-a-template");
    expect(parsed.criteria[0].evidence).toBe(expected);
    expect(r.out).not.toContain("templates/templates");
  });

  test("the human output carries the exact SKIP line and never a doubled templates/ path", () => {
    const r = runCli(["--variant", "co-no-such-variant"]);
    expect(r.status).toBe(0);
    expect(r.out).toContain(expected);
    expect(r.out).not.toContain("templates/templates/");
    expect(r.out).not.toContain("variant-json-missing");
  });

  test("--dir on a project whose declared variant has no template says the same thing", () => {
    const r = runCli(["--dir", join(FIXTURES, "not-a-template-project"), "--json"]);
    expect(r.status).toBe(0);
    const parsed = JSON.parse(r.out) as { verdict: string; criteria: Criterion[] };
    expect(parsed.verdict).toBe("SKIP");
    expect(parsed.criteria[0].evidence).toBe(
      "not-a-template: no templates/not-a-template-fixture (self-declared project variant; see T-20261207-022)",
    );
  });

  test("declaredVariantName reads template-version.txt before variant.json", () => {
    expect(declaredVariantName(join(FIXTURES, "not-a-template-project"))).toBe("not-a-template-fixture");
  });

  test("a missing variant.json names the real path exactly once", () => {
    const r = runCli(["--dir", join(FIXTURES, "no-variant-json"), "--json"]);
    expect(r.status).toBe(1);
    const parsed = JSON.parse(r.out) as { findings: Array<{ code: string; message: string }> };
    const finding = parsed.findings.find((f) => f.code === "variant-json-missing");
    expect(finding?.message).toBe(
      "tests/fixtures/readiness/no-variant-json/variant.json is missing",
    );
    expect(JSON.stringify(parsed)).not.toContain("tests/fixtures/readiness/tests/fixtures/readiness");
  });
});

describe("fleet membership (relative paths from lib/fleet.ts)", () => {
  test("findRepresentativeProject resolves a relative member against the fleet root", () => {
    const root = mkdtempSync(join(tmpdir(), "readiness-fleet-"));
    try {
      mkdirSync(join(root, "docs"), { recursive: true });
      writeFileSync(join(root, "docs", "fleet-membership.json"), JSON.stringify({ version: 1, excluded: [] }));
      const project = join(root, "Projects", "co-fixture");
      // v1.4.0: a fleet member is an independent git checkout (.git DIRECTORY)
      mkdirSync(join(project, ".git"), { recursive: true });
      mkdirSync(project, { recursive: true });
      writeFileSync(join(project, "template-version.txt"), "variant=co-fixture\nversion=0.1.0\n");
      expect(findRepresentativeProject(root, "co-fixture")).toBe(project);
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  test("findOrphanVariantClaims names a declared variant with no template", () => {
    const root = mkdtempSync(join(tmpdir(), "readiness-fleet-"));
    try {
      mkdirSync(join(root, "docs"), { recursive: true });
      writeFileSync(join(root, "docs", "fleet-membership.json"), JSON.stringify({ version: 1, excluded: [] }));
      const project = join(root, "Projects", "co-ghost");
      // v1.4.0: fleet membership requires a .git DIRECTORY
      mkdirSync(join(project, ".git"), { recursive: true });
      mkdirSync(project, { recursive: true });
      writeFileSync(join(project, "template-version.txt"), "variant=co-ghost-absent\nversion=0.1.0\n");
      const findings = findOrphanVariantClaims(root);
      expect(findings.length).toBe(1);
      expect(findings[0]).toContain("Projects/co-ghost/template-version.txt declares variant=co-ghost-absent");
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});

describe("structural checks — country default and roster scope", () => {
  const ROOT = join(import.meta.dir, "..", "..");
  const mkdir = (p: string) => mkdirSync(p, { recursive: true });
  const baseVariant = (dir: string, cc: Record<string, unknown>, agents: Array<{ name: string; file: string }>) => {
    writeFileSync(
      join(dir, "variant.json"),
      JSON.stringify(
        { name: "fixture", description: "fixture", status: "beta", agents, country_config: cc },
        null,
        2,
      ),
    );
    mkdir(join(dir, "docs", "countries"));
    writeFileSync(join(dir, "docs", "countries", "KR.md"), "---\ncode: KR\n---\n# KR\n");
  };
  const structural = (dir: string) => {
    const r = Bun.spawnSync([process.execPath, join(ROOT, "scripts", "validate-variant-readiness.ts"), "--dir", dir, "--json"], {
      cwd: ROOT,
      stdout: "pipe",
      stderr: "pipe",
    });
    const parsed = JSON.parse(r.stdout.toString()) as { findings: Array<{ code: string; message: string }> };
    return parsed.findings;
  };

  test("a null country default is compliant and silent (ADR-0057 / ADR-0091 D2)", () => {
    const dir = mkdtempSync(join(tmpdir(), "readiness-cc-"));
    try {
      mkdir(join(dir, "agents"));
      writeFileSync(join(dir, "agents", "pm.md"), "# pm\n");
      baseVariant(dir, { profiles_dir: "docs/countries", supported: ["KR"], default: null }, [{ name: "pm", file: "agents/pm.md" }]);
      const findings = structural(dir);
      expect(findings.filter((f) => f.code === "country-config-default")).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  test("a non-null country default warns and names ADR-0057 / ADR-0091", () => {
    const dir = mkdtempSync(join(tmpdir(), "readiness-cc-"));
    try {
      mkdir(join(dir, "agents"));
      writeFileSync(join(dir, "agents", "pm.md"), "# pm\n");
      baseVariant(dir, { profiles_dir: "docs/countries", supported: ["KR"], default: "KR" }, [{ name: "pm", file: "agents/pm.md" }]);
      const finding = structural(dir).find((f) => f.code === "country-config-default");
      expect(finding).toBeDefined();
      expect(finding?.message).toContain("ADR-0057");
      expect(finding?.message).toContain("ADR-0091");
      expect(finding?.message).toContain("null");
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  test("nested _shared/ and domains/ agents are exempt; a top-level undeclared agent is not", () => {
    const dir = mkdtempSync(join(tmpdir(), "readiness-roster-"));
    try {
      mkdir(join(dir, "agents", "_shared"));
      mkdir(join(dir, "agents", "domains", "safety"));
      writeFileSync(join(dir, "agents", "pm.md"), "# pm\n");
      writeFileSync(join(dir, "agents", "_shared", "auditor.md"), "# auditor\n");
      writeFileSync(join(dir, "agents", "domains", "safety", "gmp.md"), "# gmp\n");
      baseVariant(dir, { profiles_dir: "docs/countries", supported: [], default: null }, [{ name: "pm", file: "agents/pm.md" }]);
      let findings = structural(dir).filter((f) => f.code === "agent-orphans");
      expect(findings).toEqual([]);

      writeFileSync(join(dir, "agents", "stray.md"), "# stray\n");
      findings = structural(dir).filter((f) => f.code === "agent-orphans");
      expect(findings.length).toBe(1);
      expect(findings[0].message).toContain("stray.md");
      expect(findings[0].message).not.toContain("_shared/auditor");
      expect(findings[0].message).not.toContain("domains/safety");
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});

describe("summarizeByStatus (--all summary shape)", () => {
  test("groups stable vs non-stable and lists the gated NOT-READY names", () => {
    const mk = (name: string, status: string, pass: number, fail: number): ReadinessReport => ({
      schemaVersion: 1,
      tool: "t",
      scope: "variant",
      name,
      status,
      profile: "readiness",
      generatedAt: "2026-12-07T00:00:00.000Z",
      serviceBearing: false,
      counts: { pass, fail, skip: 0, warn: 0 },
      verdict: fail > 0 ? "NOT-READY" : "READY",
      criteria: [],
    });
    const s = summarizeByStatus([mk("a", "stable", 8, 1), mk("b", "beta", 5, 3), mk("c", "stable", 9, 0)]);
    expect(s.stable).toEqual({ count: 2, pass: 17, fail: 1, skip: 0, warn: 0, notReady: ["a"] });
    expect(s.nonStable).toEqual({ count: 1, pass: 5, fail: 3, skip: 0, warn: 0 });
  });
});

describe("R12 adr-implementation (design 2026-12-09-adr-implementation-readiness-gate-design)", () => {
  const r12 = (name: string) => byId(local(name), "R12");

  test("the amendment date constant matches the design date", () => {
    expect(ADR_IMPLEMENTATION_AMENDMENT_DATE).toBe("2026-12-09");
  });

  test("accepted ADR with resolvable implements:/verified_by: passes", () => {
    expect(r12("adr-implemented")?.status).toBe("PASS");
  });

  test("a template whose only ADR is Proposed is out of scope", () => {
    expect(r12("adr-proposed")?.status).toBe("SKIP");
  });

  test("a template with no ADR directory is a SKIP", () => {
    expect(r12("adr-none")?.status).toBe("SKIP");
  });

  test("an accepted ADR with zero resolvable reference FAILs after the amendment", () => {
    const c = r12("adr-unimplemented");
    expect(c?.status).toBe("FAIL");
    expect(c?.evidence).toContain("no resolvable implementation reference");
  });

  test("the same gap soaks to WARN for a pre-amendment stable template", () => {
    const c = r12("adr-unimplemented-soak");
    expect(c?.status).toBe("WARN");
    expect(c?.evidence).toContain("SOAK");
  });

  test("a declared-but-missing path WARNs (references present, some broken)", () => {
    const c = r12("adr-broken-declared");
    expect(c?.status).toBe("WARN");
    expect(c?.evidence).toContain("src/missing.ts");
  });

  test("a ## Verification section naming existing code is evidence", () => {
    expect(r12("adr-verification-section")?.status).toBe("PASS");
  });

  test("the gate names R12 when the recorded report carries a failing R12 row", () => {
    const d = evaluateReadinessGate({
      status: "stable",
      statusSince: "2026-12-10",
      report: {
        counts: { pass: 9, fail: 1, skip: 1, warn: 0 },
        generatedAt: "2026-12-10T00:00:00.000Z",
        verdict: "NOT-READY",
      },
      criteria: [
        { id: "R8", status: "PASS" },
        { id: "R12", status: "FAIL" },
      ],
    });
    expect(d.reasons.some((r) => r.includes("[R12]"))).toBe(true);
  });

  test("the gap is actually caught: stripping the evidence from the same ADR flips PASS to FAIL", () => {
    const dir = mkdtempSync(join(tmpdir(), "readiness-r12-"));
    try {
      mkdirSync(join(dir, "docs", "adr"), { recursive: true });
      mkdirSync(join(dir, "src"), { recursive: true });
      writeFileSync(join(dir, "src", "impl.ts"), "export const implemented = true;\n");
      writeFileSync(
        join(dir, "variant.json"),
        JSON.stringify({ name: "r12", description: "fixture", status: "stable", lifecycle: { statusSince: "2026-12-10" } }),
      );
      const adrPath = join(dir, "docs", "adr", "0001.md");
      const withFrontmatter = "---\nstatus: Accepted\nimplements:\n  - src/impl.ts\n---\n\n# ADR-0001\n\n## Decision\n\nUse `src/impl.ts`.\n";
      writeFileSync(adrPath, withFrontmatter);
      expect(byId(evaluateLocalCriteria(dir, { lifecycleRoot: LIFECYCLE }), "R12")?.status).toBe("PASS");

      // Removing the frontmatter still passes: the backticked body path is the fallback.
      writeFileSync(adrPath, withFrontmatter.replace("implements:\n  - src/impl.ts\n", ""));
      expect(byId(evaluateLocalCriteria(dir, { lifecycleRoot: LIFECYCLE }), "R12")?.status).toBe("PASS");

      // Removing the last reference makes the accepted ADR unimplemented.
      writeFileSync(adrPath, "---\nstatus: Accepted\n---\n\n# ADR-0001\n\n## Decision\n\nUse the helper.\n");
      const after = byId(evaluateLocalCriteria(dir, { lifecycleRoot: LIFECYCLE }), "R12");
      expect(after?.status).toBe("FAIL");
      expect(after?.evidence).toContain("0001.md");
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});

describe("R12 parsers", () => {
  test("ADR status is read from frontmatter, inline bold, or a ## Status heading", () => {
    expect(adrStatusOf('---\nstatus: "Accepted"\n---\n\n# ADR\n')).toBe("Accepted");
    expect(adrStatusOf("# ADR\n\n> **Status**: Implemented — V3 is the sole path\n")).toContain("Implemented");
    expect(adrStatusOf("# ADR\n\n**Status:** Accepted\n")).toBe("Accepted");
    expect(adrStatusOf("# ADR\n\n## Status\n\nAccepted\n\n## Context\n")).toBe("Accepted");
    expect(adrStatusOf("# ADR\n\n## Context\n")).toBeNull();
  });

  test("only accepted/decided statuses are in scope", () => {
    for (const s of ["Accepted", "Accepted — Implemented", "Decided", "Implemented", "Design approved", "Active (v14)"]) {
      expect({ s, inScope: adrInScope(s) }).toEqual({ s, inScope: true });
    }
    for (const s of ["Proposed", "Draft", "Superseded by ADR-0002", "Rejected", "Deprecated", null]) {
      expect({ s, inScope: adrInScope(s) }).toEqual({ s, inScope: false });
    }
  });

  test("path tokens reject prose, placeholders, URLs and globs", () => {
    expect(cleanPathToken("src/impl.ts")).toBe("src/impl.ts");
    expect(cleanPathToken("`scripts/audit.ts:42`")).toBe("scripts/audit.ts");
    expect(cleanPathToken("./docs/")).toBe("docs/");
    for (const bad of ["dataclasses.replace", "graph.add_node(", "https://example.com/x.ts", "<record-type>", "{{path}}", "the decision"]) {
      expect({ bad, token: cleanPathToken(bad) }).toEqual({ bad, token: "" });
    }
  });

  test("frontmatter path lists support inline, bracketed and block forms", () => {
    expect(yamlPathList("implements: a/b.ts", "implements")).toEqual(["a/b.ts"]);
    expect(yamlPathList("implements: [a/b.ts, c/d.ts]", "implements")).toEqual(["a/b.ts", "c/d.ts"]);
    expect(yamlPathList("implements:\n  - a/b.ts\n  - c/d.ts", "implements")).toEqual(["a/b.ts", "c/d.ts"]);
    expect(yamlPathList("status: Accepted", "implements")).toEqual([]);
  });

  test("backticked body paths are extracted and de-duplicated", () => {
    expect(extractBacktickedPaths("see `src/a.ts` and `src/a.ts`, not `x y`")).toEqual(["src/a.ts"]);
  });

  test("the soak predicate keys on stable + pre-amendment (missing date soaks)", () => {
    expect(adrImplementationSoak({ status: "stable", statusSince: "2026-10-01" })).toBe(true);
    expect(adrImplementationSoak({ status: "stable", statusSince: "2026-12-09" })).toBe(false);
    expect(adrImplementationSoak({ status: "stable", statusSince: null })).toBe(true);
    expect(adrImplementationSoak({ status: "beta", statusSince: "2026-10-01" })).toBe(false);
  });

  test("evaluateAdrFile reports resolved and broken declared paths", () => {
    const v = evaluateAdrFile("0001.md", "---\nstatus: Accepted\nimplements: [src/impl.ts, src/missing.ts]\n---\n", {
      variantDir: fixture("adr-broken-declared"),
      workspaceRoot: join(import.meta.dir, "..", ".."),
    });
    expect(v.status).toBe("WARN");
    expect(v.resolved).toEqual(["src/impl.ts"]);
    expect(v.broken).toEqual(["src/missing.ts"]);
  });
});

describe("parsers", () => {  test("placeholders outside fences/frontmatter are found; fenced examples are ignored", () => {
    const md = ["---", "title: {{template}}", "---", "# Doc", "TODO: fix", "```", "TBD in code", "```"].join("\n");
    const found = findPlaceholders(md);
    expect(found.some((f) => f.includes("TODO:"))).toBe(true);
    expect(found.some((f) => f.includes("TBD"))).toBe(false);
    expect(found.some((f) => f.includes("{{template}}"))).toBe(false);
  });

  test("a waived ADR-0099 row claimed as Done is a violation", () => {
    const clean = "| 6 | Engagement | N/A per ADR-0099 — ratified admission | waived |";
    expect(findWaivedButMetRows(clean)).toEqual([]);
    const bad = "| 6 | Engagement | Done — N/A per ADR-0099 waived | claimed met |";
    expect(findWaivedButMetRows(bad).length).toBe(1);
    const checked = "- [x] Engagement (N/A per ADR-0099)";
    expect(findWaivedButMetRows(checked).length).toBe(1);
  });

  test("client-exposed secret keys are flagged, public names are not", () => {
    const env = "VITE_API_KEY=abc\nVITE_APP_NAME=demo\nNEXT_PUBLIC_AUTH_TOKEN=x\nVITE_PUBLIC_TITLE=t\n";
    expect(clientExposedSecrets(env)).toEqual(["VITE_API_KEY", "NEXT_PUBLIC_AUTH_TOKEN"]);
  });

  test("unresolved upgrade rows are extracted (conflicts, tombstones, refusals)", () => {
    const out = [
      "  ⏭️  CONFLICT DISPOSITION (SKIP): scripts/x.ts — preserved",
      "  ⏭️  TOMBSTONE (SKIP): docs/y.md — delivery refused",
      "ERROR: refusing the upgrade until re-reviewed",
      "  ✓ all good",
    ].join("\n");
    expect(findUnresolvedUpgradeRows(out).length).toBe(3);
  });
});
