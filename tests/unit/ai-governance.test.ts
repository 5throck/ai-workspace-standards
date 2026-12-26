#!/usr/bin/env bun
// @version 1.0.0
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  deriveAssessmentSubjectFromRemote,
  deriveRiskTier,
  loadAiGovernanceSchema,
  openDelegatedRows,
  renderAssessmentSeed,
  validateAssessment,
  validateAssessmentFile,
  type AiGovernanceAssessment,
} from "../../scripts/lib/ai-governance.ts";
import { resolveClaim } from "../../scripts/lib/upgrade-policy.ts";
import { NEW_PROJECT_CLEANUP_FILES } from "../../scripts/helpers/scaffold-markers.ts";
import {
  AI_GOVERNANCE_AMENDMENT_DATE,
  aiGovernanceSoak,
  evaluateLocalCriteria,
  type Criterion,
} from "../../scripts/validate-variant-readiness.ts";

const schema = loadAiGovernanceSchema();
const LEGAL = [...schema.legalDomains];
const AUDIT = [...schema.itAuditControls];
const ROOT = join(import.meta.dir, "..", "..");

function baseAssessment(overrides: Partial<AiGovernanceAssessment> = {}): AiGovernanceAssessment {
  const resolved = (): AiGovernanceAssessment["legal_domains"][string] => ({
    status: "not_applicable",
    owner: "pm",
    reviewed_at: "2026-12-19",
    rationale: "fixture: no industry-specific obligation in scope",
  });
  return {
    schema_version: 1,
    scope: "project",
    subject: "co-test",
    jurisdictions: ["KR"],
    risk_tier: "low",
    risk_triggers: [],
    updated_at: "2026-12-19",
    legal_domains: Object.fromEntries(LEGAL.map((id) => [id, resolved()])),
    it_audit_controls: Object.fromEntries(AUDIT.map((id) => [id, resolved()])),
    legal_review: { required: false },
    ...overrides,
  };
}

const temps: string[] = [];
function tempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}
afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("AI governance schema + helper", () => {
  test("schema SSOT exposes required legal domains, IT-audit controls and risk triggers", () => {
    expect(LEGAL).toEqual([
      "labor_law",
      "privacy",
      "ai_basic_act",
      "ip_unfair_competition",
      "network_financial",
      "fair_trade_labeling",
      "industry_specific",
    ]);
    expect(AUDIT).toEqual([
      "data_governance",
      "audit_logging_traceability",
      "access_control_hitl",
      "model_reliability_validation",
    ]);
    expect(schema.riskTriggers.high).toContain("autonomous_employment_evaluation");
    expect(schema.riskTriggers.medium).toContain("personal_data_processing");
  });

  test("deriveRiskTier uses the highest severity trigger", () => {
    expect(deriveRiskTier([], schema)).toBe("low");
    expect(deriveRiskTier(["personal_data_processing"], schema)).toBe("medium");
    expect(deriveRiskTier(["personal_data_processing", "medical_or_safety_function"], schema)).toBe("high");
  });

  test("a resolved assessment passes in project scope", () => {
    const dir = tempDir("aigov-valid-");
    const res = validateAssessment(baseAssessment(), { root: dir, schema, expectedScope: "project", expectedSubject: "co-test" });
    expect(res.valid).toBe(true);
    expect(res.findings.filter((f) => f.severity === "error")).toEqual([]);
    expect(res.summary.resolvedRows).toBe(11);
  });

  test("reviewed requires concrete evidence; path evidence resolves from subject root", () => {
    const dir = tempDir("aigov-evidence-");
    const a = baseAssessment();
    a.legal_domains.privacy = {
      status: "reviewed",
      owner: "pm",
      reviewed_at: "2026-12-19",
      evidence: [{ type: "path", value: "docs/privacy-note.md" }],
    };
    const missing = validateAssessment(a, { root: dir, schema });
    expect(missing.valid).toBe(false);
    expect(missing.findings.some((f) => f.code === "evidence-path-missing")).toBe(true);
    mkdirSync(join(dir, "docs"), { recursive: true });
    writeFileSync(join(dir, "docs", "privacy-note.md"), "note\n");
    expect(validateAssessment(a, { root: dir, schema }).valid).toBe(true);
    a.legal_domains.privacy = {
      status: "reviewed",
      owner: "pm",
      reviewed_at: "2026-12-19",
      evidence: [{ type: "ref", value: "PRIV-20261219-01" }],
    };
    expect(validateAssessment(a, { root: dir, schema }).valid).toBe(true);
  });

  test("evidence path symlinks that escape the subject root are rejected", () => {
    const root = tempDir("aigov-symlink-root-");
    const outside = tempDir("aigov-symlink-outside-");
    writeFileSync(join(outside, "secret.md"), "outside\n");
    symlinkSync(outside, join(root, "docs"));
    const a = baseAssessment();
    a.legal_domains.privacy = {
      status: "reviewed",
      owner: "pm",
      reviewed_at: "2026-12-19",
      evidence: [{ type: "path", value: "docs/secret.md" }],
    };
    const res = validateAssessment(a, { root, schema });
    expect(res.findings.some((f) => f.code === "evidence-path-missing")).toBe(true);
  });

  test("unknown row fields and weak industry-specific rationale are rejected", () => {
    const dir = tempDir("aigov-rows-");
    const unknownKey = baseAssessment();
    (unknownKey.legal_domains.privacy as Record<string, unknown>).unexpected = "x";
    const u = validateAssessment(unknownKey, { root: dir, schema });
    expect(u.findings.some((f) => f.code === "schema-invalid" && f.field === "legal_domains.privacy.unexpected")).toBe(true);
    const weak = baseAssessment();
    weak.legal_domains.industry_specific = {
      status: "not_applicable",
      owner: "pm",
      reviewed_at: "2026-12-19",
      rationale: "not applicable to this domain",
    };
    const w = validateAssessment(weak, { root: dir, schema });
    expect(w.findings.some((f) => f.code === "missing-rationale" && f.field === "legal_domains.industry_specific.rationale")).toBe(true);
    weak.legal_domains.industry_specific.rationale = "no industry-specific obligation in this manufacturing sector";
    expect(validateAssessment(weak, { root: dir, schema }).valid).toBe(true);
  });

  test("open rows are gap findings (warn in baseline, error in promotion/enforce)", () => {
    const a = baseAssessment();
    a.legal_domains.labor_law = { status: "open", owner: "pm" };
    const warn = validateAssessment(a, { root: "/tmp", schema, gapSeverity: "warn" });
    expect(warn.valid).toBe(true);
    expect(warn.findings.filter((f) => f.code === "row-open").every((f) => f.severity === "warn")).toBe(true);
    const err = validateAssessment(a, { root: "/tmp", schema, gapSeverity: "error" });
    expect(err.valid).toBe(false);
  });

  test("delegated_to_project is template-only and requires delegated_to + rationale", () => {
    const dir = tempDir("aigov-delegated-");
    const a = baseAssessment({ scope: "template" });
    a.it_audit_controls.data_governance = {
      status: "delegated_to_project",
      delegated_to: "project",
      owner: "pm",
      reviewed_at: "2026-12-19",
      rationale: "runtime data lineage belongs to the adopting project",
    };
    expect(validateAssessment(a, { root: dir, schema, allowDelegatedToProject: true }).valid).toBe(true);
    const project = baseAssessment();
    project.it_audit_controls.data_governance = a.it_audit_controls.data_governance;
    expect(validateAssessment(project, { root: dir, schema }).valid).toBe(false);
    const legalDelegated = baseAssessment({ scope: "template" });
    legalDelegated.legal_domains.privacy = { ...a.it_audit_controls.data_governance, obligations: [{ jurisdiction: "KR", instrument: "Fixture Protection Act", adopter_check: "Check the legal basis before any personal data is processed.", verification: "unverified" }] as const } as AiGovernanceAssessment["legal_domains"][string];
    expect(validateAssessment(legalDelegated, { root: dir, schema, allowDelegatedToProject: true }).valid).toBe(true);
  });

  const delegatedRow = (reviewedAt = "2026-12-19") => ({
    status: "delegated_to_project",
    delegated_to: "project",
    owner: "pm",
    reviewed_at: reviewedAt,
    rationale: "the adopting project must complete this review",
    obligations: [obligation()],
  });
  const obligation = () => ({
    jurisdiction: "KR",
    instrument: "Fixture Protection Act",
    adopter_check: "Check the legal basis before any personal data is processed.",
    verification: "unverified" as const,
  });
  const allLegalDelegated = (overrides: Partial<AiGovernanceAssessment> = {}) =>
    baseAssessment({
      scope: "template",
      legal_domains: Object.fromEntries(LEGAL.map((id) => [id, delegatedRow()])),
      ...overrides,
    });
  const templateOpts = (dir: string) => ({ root: dir, schema, allowDelegatedToProject: true, asOf: "2026-12-26" });

  test("all seven legal rows delegable at template scope, and counted apart", () => {
    const dir = tempDir("aigov-legal-delegated-");
    const res = validateAssessment(allLegalDelegated(), templateOpts(dir));
    expect(res.valid).toBe(true);
    expect(res.summary.delegatedRows).toEqual(LEGAL);
    expect(res.summary.resolvedRows).toBe(11);
    expect(res.summary.notApplicableRows).toBe(4);
    expect(res.summary.reviewedRows).toBe(0);
  });

  test("a delegated legal row must name a law and an adopter check for every declared jurisdiction", () => {
    const dir = tempDir("aigov-obligations-");
    const codesFor = (a: AiGovernanceAssessment) =>
      validateAssessment(a, templateOpts(dir)).findings.map((f) => `${f.code}:${f.field}`);
    const at = "legal_domains.privacy.obligations";

    const none = allLegalDelegated();
    none.legal_domains.privacy = { ...delegatedRow(), obligations: undefined };
    expect(codesFor(none)).toEqual([`missing-obligations:${at}`]);

    const placeholder = allLegalDelegated();
    placeholder.legal_domains.privacy = {
      ...delegatedRow(),
      obligations: [{ ...obligation(), instrument: "TBD", adopter_check: "too short" }],
    };
    expect(codesFor(placeholder)).toEqual([
      `placeholder-obligation:${at}[0].instrument`,
      `placeholder-obligation:${at}[0].adopter_check`,
      `missing-obligations:${at}`,
    ]);

    const second = allLegalDelegated({ jurisdictions: ["KR", "US"] });
    expect(codesFor(second)).toContain(`missing-obligations:${at}`);

    const unsourced = allLegalDelegated();
    unsourced.legal_domains.privacy = {
      ...delegatedRow(),
      obligations: [{ ...obligation(), verification: "verified" }],
    };
    expect(codesFor(unsourced)).toEqual([`placeholder-obligation:${at}[0].source`]);

    const ok = validateAssessment(allLegalDelegated(), templateOpts(dir));
    expect(ok.summary.legalReferences).toBe(7);
    expect(ok.summary.unverifiedReferences).toBe(7);
  });

  test("a delegated row needs an owner and a fresh, valid date", () => {
    const dir = tempDir("aigov-delegated-owner-");
    const a = allLegalDelegated();
    a.legal_domains.privacy = { ...delegatedRow(), owner: "" };
    a.legal_domains.labor_law = { ...delegatedRow(), reviewed_at: undefined };
    a.legal_domains.industry_specific = delegatedRow("2025-01-01");
    const codes = validateAssessment(a, templateOpts(dir)).findings.map((f) => `${f.code}:${f.field}`);
    expect(codes).toContain("missing-owner:legal_domains.privacy.owner");
    expect(codes).toContain("invalid-date:legal_domains.labor_law.reviewed_at");
    expect(codes).toContain("row-stale:legal_domains.industry_specific.reviewed_at");
  });

  test("access_control_hitl cannot be delegated", () => {
    const dir = tempDir("aigov-locked-");
    const a = allLegalDelegated();
    a.it_audit_controls.access_control_hitl = delegatedRow();
    const res = validateAssessment(a, templateOpts(dir));
    expect(res.valid).toBe(false);
    expect(res.findings.map((f) => `${f.code}:${f.field}`)).toEqual([
      "delegated-not-allowed:it_audit_controls.access_control_hitl",
    ]);
  });

  test("a delegated legal row is refused at workspace and project scope", () => {
    const dir = tempDir("aigov-scope-");
    for (const scope of ["workspace", "project"]) {
      const res = validateAssessment(allLegalDelegated({ scope }), { root: dir, schema });
      expect(res.findings.filter((f) => f.code === "delegated-not-allowed").length).toBe(7);
    }
  });

  test("delegating every legal row does not remove the high-risk legal review", () => {
    const dir = tempDir("aigov-delegated-high-");
    const res = validateAssessment(
      allLegalDelegated({ risk_tier: "high", risk_triggers: ["medical_or_safety_function"] }),
      templateOpts(dir),
    );
    expect(res.findings.map((f) => f.code)).toContain("legal-review-required");
  });

  describe("project seed carry-over", () => {
    const seed = () =>
      Bun.file(join(ROOT, "templates/common/docs/ai-governance/assessment.template.json")).text();
    const variantText = JSON.stringify(
      allLegalDelegated({ risk_tier: "medium", risk_triggers: ["agent_tool_side_effects"] }),
    );

    test("delegated rows arrive open with the template text, triggers and tier", async () => {
      const out = JSON.parse(
        renderAssessmentSeed(await seed(), {
          subject: "my-project",
          date: "2026-12-26",
          variant: { name: "co-test", assessmentText: variantText },
          schema,
        }),
      ) as AiGovernanceAssessment;
      expect(out.risk_triggers).toEqual(["agent_tool_side_effects"]);
      expect(out.risk_tier).toBe("medium");
      expect(out.legal_review).toEqual({ required: false });
      expect(out.legal_domains.privacy).toEqual({
        status: "open",
        owner: "",
        rationale: "Delegated by template co-test: the adopting project must complete this review",
        obligations: [obligation()],
      });
      expect(out.it_audit_controls.access_control_hitl).toEqual({ status: "open", owner: "" });
    });

    test("open or missing delegated rows are listed; resolved ones are not", () => {
      const obligations = (["privacy", "labor_law", "ai_basic_act"] as const).map((id) => ({
        group: "legal_domains" as const,
        id,
        rationale: "x",
      }));
      const project = JSON.stringify({ legal_domains: { privacy: { status: "open" }, labor_law: { status: "reviewed" } } });
      expect(openDelegatedRows(project, obligations)).toEqual(["privacy", "ai_basic_act"]);
      expect(openDelegatedRows("{not json", obligations)).toEqual([]);
    });

    test("a high trigger requires legal review in the seed", async () => {
      const out = JSON.parse(
        renderAssessmentSeed(await seed(), {
          subject: "my-project",
          variant: {
            name: "co-test",
            assessmentText: JSON.stringify(allLegalDelegated({ risk_triggers: ["medical_or_safety_function"] })),
          },
          schema,
        }),
      ) as AiGovernanceAssessment;
      expect(out.risk_tier).toBe("high");
      expect(out.legal_review).toEqual({ required: true });
    });

    test("a missing or invalid template assessment warns and writes the blank seed", async () => {
      const text = await seed();
      const blank = renderAssessmentSeed(text, { subject: "p", date: "2026-12-26" });
      for (const assessmentText of [null, "{not json", "{}"]) {
        const warnings: string[] = [];
        const out = renderAssessmentSeed(text, {
          subject: "p",
          date: "2026-12-26",
          variant: { name: "co-test", assessmentText },
          onWarning: (m) => warnings.push(m),
        });
        expect(out).toBe(blank);
        expect(warnings.length).toBe(1);
      }
    });
  });

  test("high-risk trigger requires a human legal review reference", () => {
    const dir = tempDir("aigov-highrisk-");
    const a = baseAssessment({
      risk_tier: "high",
      risk_triggers: ["medical_or_safety_function"],
      legal_review: { required: false },
    });
    const res = validateAssessment(a, { root: dir, schema });
    expect(res.valid).toBe(false);
    expect(res.findings.some((f) => f.code === "legal-review-required")).toBe(true);
    const reviewed = baseAssessment({
      risk_tier: "high",
      risk_triggers: ["medical_or_safety_function"],
      legal_review: { required: true, reviewer_role: "counsel", ref: "PRIV-20261219-02", reviewed_at: "2026-12-19" },
    });
    expect(validateAssessment(reviewed, { root: dir, schema }).valid).toBe(true);
  });

  test("risk_tier mismatch and staleness are caught", () => {
    const dir = tempDir("aigov-tier-");
    const a = baseAssessment({ risk_tier: "low", risk_triggers: ["personal_data_processing"] });
    const mismatch = validateAssessment(a, { root: dir, schema });
    expect(mismatch.findings.some((f) => f.code === "risk-tier-mismatch")).toBe(true);
    const stale = baseAssessment();
    stale.legal_domains.privacy = { status: "not_applicable", owner: "pm", reviewed_at: "2024-01-01", rationale: "x" };
    const res = validateAssessment(stale, { root: dir, schema, asOf: "2026-12-19", gapSeverity: "warn" });
    expect(res.findings.some((f) => f.code === "row-stale" && f.severity === "warn")).toBe(true);
  });

  test("assessment updated_at freshness uses asOf and gap severity", () => {
    const dir = tempDir("aigov-age-");
    const a = baseAssessment({ updated_at: "2025-01-01" });
    const warn = validateAssessment(a, { root: dir, schema, asOf: "2026-12-19", gapSeverity: "warn" });
    expect(warn.findings.some((f) => f.code === "assessment-stale" && f.severity === "warn")).toBe(true);
    const err = validateAssessment(a, { root: dir, schema, asOf: "2026-12-19", gapSeverity: "error" });
    expect(err.valid).toBe(false);
  });

  test("snapshot asOf uses today for future-date checks, not the promotion snapshot date", () => {
    const dir = tempDir("aigov-snapshot-");
    const a = baseAssessment();
    a.legal_domains.privacy = {
      status: "not_applicable",
      owner: "pm",
      reviewed_at: "2027-01-10",
      rationale: "refreshed after promotion",
    };
    const laterNow = new Date("2027-01-15T00:00:00Z");
    const ok = validateAssessment(a, { root: dir, schema, asOf: "2026-12-19", now: laterNow, gapSeverity: "error" });
    expect(ok.findings.filter((f) => f.code === "invalid-date")).toEqual([]);
    const future = validateAssessment(a, { root: dir, schema, asOf: "2026-12-19", now: new Date("2027-01-01T00:00:00Z") });
    expect(future.findings.some((f) => f.code === "invalid-date")).toBe(true);
  });

  test("impossible calendar dates are rejected", () => {
    const dir = tempDir("aigov-baddate-");
    const a = baseAssessment({ updated_at: "2026-02-31" });
    const res = validateAssessment(a, { root: dir, schema });
    expect(res.findings.some((f) => f.code === "schema-invalid" && f.field === "updated_at")).toBe(true);
  });

  test("future updated_at and legal_review.reviewed_at are errors", () => {
    const dir = tempDir("aigov-future-");
    const a = baseAssessment({ updated_at: "2027-01-10" });
    a.legal_review = { required: true, reviewer_role: "counsel", ref: "PRIV-20261219-02", reviewed_at: "2027-01-10" };
    const res = validateAssessment(a, { root: dir, schema, now: new Date("2027-01-01T00:00:00Z") });
    expect(res.findings.some((f) => f.code === "invalid-date" && f.field === "updated_at")).toBe(true);
    expect(res.findings.some((f) => f.code === "invalid-date" && f.field === "legal_review.reviewed_at")).toBe(true);
  });

  test("validateAssessmentFile handles missing and malformed JSON", () => {
    const dir = tempDir("aigov-file-");
    expect(validateAssessmentFile(join(dir, "missing.json"), { root: dir, schema }).exists).toBe(false);
    writeFileSync(join(dir, "bad.json"), "{bad");
    const malformed = validateAssessmentFile(join(dir, "bad.json"), { root: dir, schema });
    expect(malformed.valid).toBe(false);
    expect(malformed.findings[0]?.code).toBe("assessment-unparsable");
  });

  test("deriveAssessmentSubjectFromRemote uses remote basename, fallback dir name", () => {
    expect(deriveAssessmentSubjectFromRemote("https://github.com/5throck/co-newbiz.git", "co-newbiz-upgrade-wt")).toBe("co-newbiz");
    expect(deriveAssessmentSubjectFromRemote("git@github.com:5throck/co-abap.git", "tmp")).toBe("co-abap");
    expect(deriveAssessmentSubjectFromRemote("https://github.com/5throck/co-work/", "tmp")).toBe("co-work");
    expect(deriveAssessmentSubjectFromRemote("", "co-newbiz-upgrade-wt")).toBe("co-newbiz-upgrade-wt");
    expect(deriveAssessmentSubjectFromRemote(undefined, "my-project")).toBe("my-project");
  });

  test("renderAssessmentSeed fills subject/scope/date", () => {
    const tpl = JSON.stringify({ subject: "{{projectName}}", scope: "project", updated_at: "{{date}}" });
    const out = JSON.parse(renderAssessmentSeed(tpl, { subject: "my-app", date: "2026-12-19" }));
    expect(out).toEqual({ subject: "my-app", scope: "project", updated_at: "2026-12-19" });
  });
});

describe("R13 ai-governance-audit readiness criterion", () => {
  const r13 = (dir: string): Criterion | undefined => evaluateLocalCriteria(dir).find((c) => c.id === "R13");
  function templateFixture(opts: {
    status: string;
    statusSince: string;
    assessment?: AiGovernanceAssessment;
    checklist?: string;
  }): string {
    const dir = tempDir("r13-");
    const subject = dir.split(/[\\/]/).pop()!;
    mkdirSync(join(dir, "docs", "ai-governance"), { recursive: true });
    writeFileSync(
      join(dir, "variant.json"),
      JSON.stringify({ name: subject, description: "fixture", status: opts.status, lifecycle: { statusSince: opts.statusSince } }),
    );
    writeFileSync(
      join(dir, "PROMOTION_CHECKLIST.md"),
      opts.checklist ??
        "# Checklist\n\n| 11 | AI governance & IT audit readiness (R13) | Pending | `docs/ai-governance/assessment.json` |\n",
    );
    if (opts.assessment) {
      const a = { ...opts.assessment, scope: "template", subject };
      writeFileSync(join(dir, "docs", "ai-governance", "assessment.json"), JSON.stringify(a, null, 2));
    }
    return dir;
  }

  test("amendment date and soak helper", () => {
    expect(AI_GOVERNANCE_AMENDMENT_DATE).toBe("2026-12-19");
    expect(aiGovernanceSoak({ status: "stable", statusSince: "2026-12-18" })).toBe(true);
    expect(aiGovernanceSoak({ status: "stable", statusSince: "2026-12-19" })).toBe(false);
    expect(aiGovernanceSoak({ status: "beta", statusSince: "2026-12-18" })).toBe(false);
  });

  test("complete assessment + checklist row passes", () => {
    const c = r13(templateFixture({ status: "beta", statusSince: "2026-12-19", assessment: baseAssessment() }));
    expect(c?.status).toBe("PASS");
    expect(c?.evidence).toContain("rows resolved");
  });

  test("open row fails beta promotion intent", () => {
    const a = baseAssessment();
    a.legal_domains.privacy = { status: "open", owner: "pm" };
    const c = r13(templateFixture({ status: "beta", statusSince: "2026-12-19", assessment: a }));
    expect(c?.status).toBe("FAIL");
    expect(c?.evidence).toContain("row-open");
  });

  test("pre-amendment stable template soaks to WARN; exact amendment date FAILs", () => {
    const a = baseAssessment();
    a.legal_domains.privacy = { status: "open", owner: "pm" };
    const soak = r13(templateFixture({ status: "stable", statusSince: "2026-12-18", assessment: a }));
    expect(soak?.status).toBe("WARN");
    expect(soak?.evidence).toContain("SOAK");
    const exact = r13(templateFixture({ status: "stable", statusSince: "2026-12-19", assessment: a }));
    expect(exact?.status).toBe("FAIL");
  });

  test("missing assessment fails beta; missing checklist row fails", () => {
    expect(r13(templateFixture({ status: "beta", statusSince: "2026-12-19" }))?.status).toBe("FAIL");
    const noRow = r13(
      templateFixture({ status: "beta", statusSince: "2026-12-19", assessment: baseAssessment(), checklist: "# no row\n" }),
    );
    expect(noRow?.status).toBe("FAIL");
    expect(noRow?.evidence).toContain("AI Governance & IT Audit");
  });

  test("delivery policy: template assessment and seed template are TEMPLATE_ONLY, cleanup list covers seed", () => {
    expect(resolveClaim("docs/ai-governance/assessment.json").policy).toBe("TEMPLATE_ONLY");
    expect(resolveClaim("docs/ai-governance/assessment.template.json").policy).toBe("TEMPLATE_ONLY");
    expect(NEW_PROJECT_CLEANUP_FILES).toContain("docs/ai-governance/assessment.template.json");
  });

  test("stable promotion snapshot at statusSince passes and is not retroactively failed by current-date staleness", () => {
    const dir = templateFixture({ status: "stable", statusSince: "2026-12-19", assessment: baseAssessment() });
    const c = r13(dir);
    expect(c?.status).toBe("PASS");
  });

  test("R13 evaluates post-promotion assessment at the statusSince snapshot, not today's freshness", () => {
    const refreshed = baseAssessment({ updated_at: "2025-06-01" });
    for (const group of [refreshed.legal_domains, refreshed.it_audit_controls]) {
      for (const row of Object.values(group)) row.reviewed_at = "2025-06-01";
    }
    // statusSince 2026-05-01: snapshot age 334d <= 365d; as of 2026-12-19 it is stale (>365d),
    // so removing asOf=statusSince from evaluateR13 would turn this PASS into FAIL.
    const c = r13(templateFixture({ status: "stable", statusSince: "2026-05-01", assessment: refreshed }));
    expect(c?.status).toBe("PASS");
    const highRisk = baseAssessment({
      updated_at: "2026-04-01",
      risk_tier: "high",
      risk_triggers: ["medical_or_safety_function"],
      legal_review: { required: true, reviewer_role: "counsel", ref: "PRIV-20261219-02", reviewed_at: "2026-04-01" },
    });
    for (const group of [highRisk.legal_domains, highRisk.it_audit_controls]) {
      for (const row of Object.values(group)) row.reviewed_at = "2026-04-01";
    }
    // statusSince 2026-09-01: high-risk snapshot age 153d <= 180d; today it is stale (>180d).
    const h = r13(templateFixture({ status: "stable", statusSince: "2026-09-01", assessment: highRisk }));
    expect(h?.status).toBe("PASS");
  });

  test("workspace schema exists in both L0 and L1 and is byte-identical", async () => {
    const l0 = await Bun.file(join(ROOT, "docs/standards/ai-governance/assessment.schema.json")).text();
    const l1 = await Bun.file(join(ROOT, "templates/common/docs/ai-governance/assessment.schema.json")).text();
    expect(l1).toBe(l0);
  });
});
