#!/usr/bin/env bun
// @version 1.0.0
import { afterEach, describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { escapeMarkdownCell } from "../../scripts/ai-governance-audit.ts";

const ROOT = join(import.meta.dir, "..", "..");
const SCRIPT = join(ROOT, "scripts", "ai-governance-audit.ts");
const SCHEMA = join(ROOT, "docs", "standards", "ai-governance", "assessment.schema.json");
const STANDARD = join(ROOT, "docs", "standards", "ai-governance-and-audit-standard.md");
const temps: string[] = [];
afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function assessment(scope: string, subject: string, open = false): string {
  const ids = [
    "labor_law",
    "privacy",
    "ai_basic_act",
    "ip_unfair_competition",
    "network_financial",
    "fair_trade_labeling",
    "industry_specific",
  ];
  const audit = ["data_governance", "audit_logging_traceability", "access_control_hitl", "model_reliability_validation"];
  const row = open ? { status: "open", owner: "pm" } : { status: "not_applicable", owner: "pm", reviewed_at: "2026-12-19", rationale: "fixture: no industry-specific obligation in scope" };
  return JSON.stringify(
    {
      schema_version: 1,
      scope,
      subject,
      jurisdictions: ["KR"],
      risk_tier: "low",
      risk_triggers: [],
      updated_at: "2026-12-19",
      legal_domains: Object.fromEntries(ids.map((id) => [id, row])),
      it_audit_controls: Object.fromEntries(audit.map((id) => [id, row])),
      legal_review: { required: false },
    },
    null,
    2,
  );
}

function fixture(opts: { workspaceOpen?: boolean; templateOpen?: boolean; withFleet?: boolean; fleetOpen?: boolean } = {}): string {
  const root = mkdtempSync(join(tmpdir(), "aigov-audit-"));
  temps.push(root);
  mkdirSync(join(root, "docs", "standards", "ai-governance"), { recursive: true });
  mkdirSync(join(root, "templates", "common", "docs", "standards"), { recursive: true });
  mkdirSync(join(root, "templates", "common", "docs", "ai-governance"), { recursive: true });
  mkdirSync(join(root, "docs", "templates"), { recursive: true });
  mkdirSync(join(root, "docs", "ai-governance"), { recursive: true });
  copyFileSync(SCHEMA, join(root, "docs", "standards", "ai-governance", "assessment.schema.json"));
  copyFileSync(SCHEMA, join(root, "templates", "common", "docs", "ai-governance", "assessment.schema.json"));
  copyFileSync(STANDARD, join(root, "docs", "standards", "ai-governance-and-audit-standard.md"));
  copyFileSync(STANDARD, join(root, "templates", "common", "docs", "standards", "ai-governance-and-audit-standard.md"));
  writeFileSync(join(root, "CONSTITUTION.md"), "AI governance standard: ai-governance-and-audit-standard.md\n");
  writeFileSync(join(root, "templates", "common", "docs", "context.md"), "ai-governance-and-audit-standard.md\n");
  writeFileSync(join(root, "docs", "templates", "PROMOTION_CHECKLIST-template.md"), "AI Governance & IT Audit Readiness\n");
  writeFileSync(join(root, "docs", "ai-governance", "assessment.json"), assessment("workspace", "ai_workspace", opts.workspaceOpen));
  // template fixture
  mkdirSync(join(root, "templates", "co-test", "docs", "ai-governance"), { recursive: true });
  writeFileSync(
    join(root, "templates", "co-test", "variant.json"),
    JSON.stringify({ name: "co-test", status: "beta" }),
  );
  writeFileSync(
    join(root, "templates", "co-test", "PROMOTION_CHECKLIST.md"),
    "| 11 | AI governance & IT audit readiness (R13) | Pending | docs/ai-governance/assessment.json |\n",
  );
  writeFileSync(
    join(root, "templates", "co-test", "docs", "ai-governance", "assessment.json"),
    assessment("template", "co-test", opts.templateOpen),
  );
  if (opts.withFleet) {
    const p = join(root, "Projects", "co-test");
    mkdirSync(join(p, ".git"), { recursive: true });
    mkdirSync(join(p, "docs", "standards"), { recursive: true });
    mkdirSync(join(p, "docs", "ai-governance"), { recursive: true });
    copyFileSync(STANDARD, join(p, "docs", "standards", "ai-governance-and-audit-standard.md"));
    writeFileSync(join(p, "docs", "ai-governance", "assessment.json"), assessment("project", "co-test", opts.fleetOpen));
  }
  return root;
}

function cli(args: string[], cwd = ROOT): { exit: number; stdout: string; stderr: string } {
  const res = Bun.spawnSync(["bun", SCRIPT, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  return { exit: res.exitCode, stdout: res.stdout.toString(), stderr: res.stderr.toString() };
}

describe("ai-governance-audit.ts", () => {
  test("delegated template rows are reported apart and add no finding", () => {
    const root = fixture();
    const path = join(root, "templates", "co-test", "docs", "ai-governance", "assessment.json");
    const a = JSON.parse(readFileSync(path, "utf8"));
    a.legal_domains.privacy = {
      status: "delegated_to_project",
      delegated_to: "project",
      owner: "pm",
      reviewed_at: "2026-12-19",
      rationale: "the adopting project must set the processing basis",
      obligations: [{ jurisdiction: "KR", instrument: "Fixture Protection Act", adopter_check: "Check the legal basis before any personal data is processed.", verification: "unverified" }],
    };
    writeFileSync(path, JSON.stringify(a));
    const reportPath = join(root, "report.md");
    const res = cli(["--root", root, "--scope", "templates", "--mode", "enforce", "--json", "--report", reportPath]);
    expect(res.exit).toBe(0);
    const report = JSON.parse(res.stdout);
    expect(report.findings).toEqual([]);
    expect(report.delegated).toEqual([{ scope: "templates", subject: "co-test", rows: ["privacy"] }]);
    expect(readFileSync(reportPath, "utf8")).toContain("| templates/co-test | 1 | privacy |");
  });

  test("resolved workspace + template pass in baseline", () => {
    const root = fixture();
    const res = cli(["--root", root, "--scope", "workspace,templates", "--mode", "baseline", "--json"]);
    expect(res.exit).toBe(0);
    const report = JSON.parse(res.stdout);
    expect(report.counts.fail).toBe(0);
    expect(report.counts.pass).toBeGreaterThanOrEqual(2);
    expect(report.findings.filter((f: { severity: string }) => f.severity === "error")).toEqual([]);
  });

  test("open coverage rows are baseline WARN and enforce FAIL", () => {
    const root = fixture({ workspaceOpen: true, templateOpen: true });
    const baseline = cli(["--root", root, "--scope", "workspace,templates", "--mode", "baseline", "--json"]);
    expect(baseline.exit).toBe(0);
    expect(JSON.parse(baseline.stdout).findings.some((f: { code: string; severity: string }) => f.code === "row-open" && f.severity === "warn")).toBe(true);
    const enforce = cli(["--root", root, "--scope", "workspace,templates", "--mode", "enforce", "--json"]);
    expect(enforce.exit).toBe(1);
    expect(JSON.parse(enforce.stdout).findings.some((f: { severity: string }) => f.severity === "error")).toBe(true);
  });

  test("fleet is explicitly SKIPped when Projects/ is absent", () => {
    const root = fixture();
    const res = cli(["--root", root, "--scope", "fleet", "--mode", "baseline", "--json"]);
    expect(res.exit).toBe(0);
    const report = JSON.parse(res.stdout);
    expect(report.findings[0].code).toBe("fleet-skip");
    expect(report.findings[0].severity).toBe("skip");
    expect(report.counts.skip).toBe(1);
  });

  test("fleet project audit uses lib/fleet member derivation and validates project scope", () => {
    const root = fixture({ withFleet: true });
    const ok = cli(["--root", root, "--scope", "fleet", "--mode", "enforce", "--json"]);
    expect(ok.exit).toBe(0);
    expect(JSON.parse(ok.stdout).counts.pass).toBe(1);
    const openRoot = fixture({ withFleet: true, fleetOpen: true });
    const bad = cli(["--root", openRoot, "--scope", "fleet", "--mode", "enforce", "--json"]);
    expect(bad.exit).toBe(1);
  });

  test("--report writes a markdown summary and text mode prints a contract line", () => {
    const root = fixture();
    const report = join(root, "out.md");
    const res = cli(["--root", root, "--scope", "workspace,templates", "--report", report]);
    expect(res.exit).toBe(0);
    expect(res.stdout).toContain("AI governance audit (baseline");
    expect(readFileSync(report, "utf8")).toContain("# AI Governance & IT Audit Periodic Report");
  });

  test("schema parity drift is a structural error", () => {
    const root = fixture();
    writeFileSync(join(root, "templates", "common", "docs", "ai-governance", "assessment.schema.json"), "{}");
    const res = cli(["--root", root, "--scope", "workspace", "--json"]);
    expect(res.exit).toBe(1);
    expect(JSON.parse(res.stdout).findings.some((f: { code: string }) => f.code === "schema-parity")).toBe(true);
  });

  test("--as-of threads into freshness validation", () => {
    const root = fixture();
    // Rewrite workspace assessment updated_at older than max freshness.
    const p = join(root, "docs", "ai-governance", "assessment.json");
    const a = JSON.parse(readFileSync(p, "utf8"));
    a.updated_at = "2020-01-01";
    writeFileSync(p, JSON.stringify(a));
    const res = cli(["--root", root, "--scope", "workspace", "--as-of", "2026-12-19", "--mode", "baseline", "--json"]);
    expect(JSON.parse(res.stdout).findings.some((f: { code: string }) => f.code === "assessment-stale")).toBe(true);
  });

  test("markdown table cells escape backslashes, pipes and newlines", () => {
    expect(escapeMarkdownCell("a\\b|c\nd")).toBe("a\\\\b\\|c d");
  });

  test("invalid scope and invalid --as-of dates return usage error 2", () => {
    const root = fixture();
    expect(cli(["--root", root, "--scope", "bogus"]).exit).toBe(2);
    expect(cli(["--root", root, "--scope", "workspace", "--as-of", "2026-13-45"]).exit).toBe(2);
    expect(cli(["--root", root, "--scope", "workspace", "--as-of", "2026-02-31"]).exit).toBe(2);
  });

  test("weekly health check wires the baseline periodic audit", () => {
    const workflow = readFileSync(join(ROOT, ".github", "workflows", "weekly-health-check.yml"), "utf8");
    expect(workflow).toContain("bun scripts/ai-governance-audit.ts --scope workspace,templates --mode enforce");
  });
});
