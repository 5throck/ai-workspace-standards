#!/usr/bin/env bun
// @version 1.1.0
// v1.1.0 (2026-12-26, design docs/designs/2026-12-26-ai-governance-legal-delegation-design.md):
// report the rows each template delegates to the adopting project (no finding).
// v1.0.0 (2026-12-19, design docs/designs/2026-12-19-ai-governance-and-audit-design.md):
// Periodic AI governance & IT-audit inspector for the workspace root, templates,
// and fleet. Reads the schema SSOT (docs/standards/ai-governance/assessment.schema.json
// / delivered docs/ai-governance/assessment.schema.json) and every subject's
// docs/ai-governance/assessment.json. Never mutates repository files except an
// explicit --report <path> output. Fleet enumeration uses scripts/lib/fleet.ts only.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { listFleetProjects } from "./lib/fleet.ts";
import {
  checklistHasAiGovernanceRow,
  isValidIsoDate,
  loadAiGovernanceSchema,
  validateAssessmentFile,
  type AiGovernanceSchema,
  type AssessmentFinding,
} from "./lib/ai-governance.ts";

export const SCRIPT_VERSION = "1.1.0";
const STANDARD_REL = "docs/standards/ai-governance-and-audit-standard.md";
const COMMON_STANDARD_REL = "templates/common/docs/standards/ai-governance-and-audit-standard.md";
const SCHEMA_REL = "docs/standards/ai-governance/assessment.schema.json";
const COMMON_SCHEMA_REL = "templates/common/docs/ai-governance/assessment.schema.json";
const CHECKLIST_TEMPLATE_REL = "docs/templates/PROMOTION_CHECKLIST-template.md";

export type AuditScope = "workspace" | "templates" | "fleet";
export type AuditMode = "baseline" | "enforce";

export interface AuditFinding {
  scope: AuditScope;
  subject: string;
  code: string;
  severity: "error" | "warn" | "skip";
  message: string;
  evidence?: string;
}

export interface DelegatedSubject {
  scope: AuditScope;
  subject: string;
  rows: string[];
}

export interface AuditReport {
  tool: string;
  version: string;
  asOf: string;
  mode: AuditMode;
  scopes: AuditScope[];
  findings: AuditFinding[];
  delegated: DelegatedSubject[];
  counts: { subjects: number; pass: number; warn: number; fail: number; skip: number };
  exitCode: number;
}

function readText(p: string): string | null {
  try {
    return existsSync(p) ? readFileSync(p, "utf8") : null;
  } catch {
    return null;
  }
}

/** Convert assessment-validation findings into audit findings with scope-level gap posture. */
function mapAssessmentFindings(scope: AuditScope, subject: string, findings: AssessmentFinding[]): AuditFinding[] {
  return findings.map((f) => ({
    scope,
    subject,
    code: f.code,
    severity: f.severity === "warn" ? "warn" : "error",
    message: f.message,
    evidence: f.field,
  }));
}

function gapSeverity(mode: AuditMode): "warn" | "error" {
  return mode === "enforce" ? "error" : "warn";
}

export function auditWorkspace(
  root: string,
  mode: AuditMode,
  schema: AiGovernanceSchema,
  asOf: string,
  seen?: Set<string>,
): AuditFinding[] {
  const out: AuditFinding[] = [];
  seen?.add("workspace/ai_workspace");
  const add = (code: string, severity: AuditFinding["severity"], message: string, evidence?: string) =>
    out.push({ scope: "workspace", subject: "ai_workspace", code, severity, message, evidence });

  const std = readText(join(root, STANDARD_REL));
  const commonStd = readText(join(root, COMMON_STANDARD_REL));
  if (std === null) add("standard-missing", "error", `${STANDARD_REL} is missing`);
  if (commonStd === null) add("standard-missing", "error", `${COMMON_STANDARD_REL} is missing`);
  if (std !== null) {
    for (const id of [...schema.legalDomains, ...schema.itAuditControls]) {
      if (!std.includes(`\`${id}\``))
        add("standard-incomplete", "error", `standard does not name required backticked id '${id}'`, STANDARD_REL);
    }
  }
  if (std !== null && commonStd !== null && !commonStd.startsWith(std.trimEnd())) {
    add(
      "standard-parity",
      "error",
      "L1 standard does not carry the L0 standard body verbatim (expected L1 = L0 + layer-scoping note)",
    );
  }
  const rootSchema = readText(join(root, SCHEMA_REL));
  const commonSchema = readText(join(root, COMMON_SCHEMA_REL));
  if (rootSchema === null) add("schema-missing", "error", `${SCHEMA_REL} is missing`);
  if (commonSchema === null) add("schema-missing", "error", `${COMMON_SCHEMA_REL} is missing`);
  if (rootSchema !== null && commonSchema !== null && rootSchema !== commonSchema) {
    add("schema-parity", "error", "L0 and L1 assessment.schema.json copies differ (must be byte-identical)");
  }
  for (const [rel, needle] of [
    ["CONSTITUTION.md", "ai-governance-and-audit-standard"],
    ["templates/common/docs/context.md", "ai-governance-and-audit-standard"],
    [CHECKLIST_TEMPLATE_REL, "AI Governance"],
  ] as const) {
    const text = readText(join(root, rel));
    if (text === null) add("reference-missing", "error", `${rel} is missing`);
    else if (!text.includes(needle)) add("reference-missing", "error", `${rel} does not reference ${needle}`, rel);
  }
  const assessmentPath = join(root, "docs", "ai-governance", "assessment.json");
  const result = validateAssessmentFile(assessmentPath, {
    root,
    schema,
    expectedScope: "workspace",
    expectedSubject: "ai_workspace",
    allowDelegatedToProject: false,
    gapSeverity: gapSeverity(mode),
    asOf,
  });
  out.push(...mapAssessmentFindings("workspace", "ai_workspace", result.findings));
  return out;
}

export function auditTemplates(
  root: string,
  mode: AuditMode,
  schema: AiGovernanceSchema,
  asOf: string,
  seen?: Set<string>,
  delegated?: DelegatedSubject[],
): AuditFinding[] {
  const out: AuditFinding[] = [];
  const templatesDir = join(root, "templates");
  if (!existsSync(templatesDir)) {
    out.push({
      scope: "templates",
      subject: "templates",
      code: "templates-dir-missing",
      severity: "error",
      message: "templates/ directory is missing",
    });
    return out;
  }
  const dirs = readdirSync(templatesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name.startsWith("co-"))
    .map((e) => e.name)
    .sort();
  for (const name of dirs) {
    const tplDir = join(templatesDir, name);
    if (!existsSync(join(tplDir, "variant.json"))) continue;
    seen?.add(`templates/${name}`);
    const assessmentPath = join(tplDir, "docs", "ai-governance", "assessment.json");
    const result = validateAssessmentFile(assessmentPath, {
      root: tplDir,
      schema,
      expectedScope: "template",
      expectedSubject: name,
      allowDelegatedToProject: true,
      gapSeverity: gapSeverity(mode),
      asOf,
    });
    out.push(...mapAssessmentFindings("templates", name, result.findings));
    if (result.summary.delegatedRows.length > 0)
      delegated?.push({ scope: "templates", subject: name, rows: result.summary.delegatedRows });
    // Checklist-row check applies to beta templates only: stable templates are
    // grandfathered (not retroactively edited) per the design's beta-only update rule.
    let tplStatus = "";
    try {
      tplStatus = String(
        (JSON.parse(readText(join(tplDir, "variant.json")) ?? "{}") as { status?: unknown }).status ?? "",
      );
    } catch {
      tplStatus = "";
    }
    if (tplStatus === "beta") {
      const checklist = readText(join(tplDir, "PROMOTION_CHECKLIST.md"));
      if (checklist === null) {
        out.push({
          scope: "templates",
          subject: name,
          code: "promotion-checklist-missing",
          severity: gapSeverity(mode),
          message: "PROMOTION_CHECKLIST.md is missing",
        });
      } else if (!checklistHasAiGovernanceRow(checklist)) {
        out.push({
          scope: "templates",
          subject: name,
          code: "promotion-checklist-row-missing",
          severity: gapSeverity(mode),
          message: "PROMOTION_CHECKLIST.md has no AI Governance & IT Audit readiness row (with assessment path)",
        });
      }
    }
  }
  return out;
}

export function auditFleet(
  root: string,
  mode: AuditMode,
  schema: AiGovernanceSchema,
  asOf: string,
  seen?: Set<string>,
): AuditFinding[] {
  const out: AuditFinding[] = [];
  const projectsDir = join(root, "Projects");
  if (!existsSync(projectsDir)) {
    seen?.add("fleet/fleet");
    out.push({
      scope: "fleet",
      subject: "fleet",
      code: "fleet-skip",
      severity: "skip",
      message: "SKIP fleet — Projects/ absent (local-only checkout); hosted CI cannot inspect fleet projects",
    });
    return out;
  }
  let members: string[];
  try {
    members = listFleetProjects(root);
  } catch (e) {
    seen?.add("fleet/fleet");
    out.push({
      scope: "fleet",
      subject: "fleet",
      code: "fleet-registry-error",
      severity: "error",
      message: `fleet registry failure: ${(e as Error).message}`,
    });
    return out;
  }
  for (const rel of members) {
    const projectDir = rel.startsWith(root) ? rel : join(root, rel);
    const name = projectDir.split(/[\\/]/).pop() ?? rel;
    seen?.add(`fleet/${name}`);
    const stdOk = existsSync(join(projectDir, "docs", "standards", "ai-governance-and-audit-standard.md"));
    if (!stdOk) {
      out.push({
        scope: "fleet",
        subject: name,
        code: "standard-not-delivered",
        severity: gapSeverity(mode),
        message: "project does not carry docs/standards/ai-governance-and-audit-standard.md (upgrade pending)",
      });
    }
    const assessmentPath = join(projectDir, "docs", "ai-governance", "assessment.json");
    const result = validateAssessmentFile(assessmentPath, {
      root: projectDir,
      schema,
      expectedScope: "project",
      expectedSubject: name,
      allowDelegatedToProject: false,
      gapSeverity: gapSeverity(mode),
      asOf,
    });
    out.push(...mapAssessmentFindings("fleet", name, result.findings));
  }
  return out;
}

function subjectStatus(findings: AuditFinding[]): "pass" | "warn" | "fail" | "skip" {
  if (findings.length === 0) return "pass";
  if (findings.some((f) => f.severity === "error")) return "fail";
  if (findings.some((f) => f.severity === "warn")) return "warn";
  return "skip";
}

export function escapeMarkdownCell(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function renderMarkdown(report: AuditReport): string {
  const bySubject = new Map<string, AuditFinding[]>();
  for (const f of report.findings) {
    const key = `${f.scope}/${f.subject}`;
    const arr = bySubject.get(key) ?? [];
    arr.push(f);
    bySubject.set(key, arr);
  }
  const lines: string[] = [
    `# AI Governance & IT Audit Periodic Report — ${report.asOf}`,
    "",
    `- Tool: \`${report.tool}@${report.version}\``,
    `- Mode: \`${report.mode}\``,
    `- Scopes: ${report.scopes.join(", ")}`,
    `- Counts: subjects=${report.counts.subjects}, pass=${report.counts.pass}, warn=${report.counts.warn}, fail=${report.counts.fail}, skip=${report.counts.skip}`,
    "",
    "## Findings",
    "",
    "| Scope / subject | Status | Code | Severity | Detail |",
    "|---|---|---|---|---|",
  ];
  for (const [key, fs] of [...bySubject.entries()].sort()) {
    const st = subjectStatus(fs);
    for (const f of fs)
      lines.push(
        `| ${escapeMarkdownCell(key)} | ${st} | ${f.code} | ${f.severity} | ${escapeMarkdownCell(f.message)} |`,
      );
  }
  if (bySubject.size === 0) lines.push("| (none) | pass | — | — | no findings |");
  lines.push("");
  lines.push(
    "## Delegated to the adopting project",
    "",
    "Delegated rows are not assessed by the template. They are listed here and are not findings.",
    "",
    "| Scope / subject | Count | Rows |",
    "|---|---|---|",
  );
  for (const d of report.delegated)
    lines.push(`| ${escapeMarkdownCell(`${d.scope}/${d.subject}`)} | ${d.rows.length} | ${d.rows.join(", ")} |`);
  if (report.delegated.length === 0) lines.push("| (none) | 0 | — |");
  lines.push("");
  return `${lines.join("\n")}`;
}

export function runAudit(opts: { root: string; scopes: AuditScope[]; mode: AuditMode; asOf: string }): AuditReport {
  const root = resolve(opts.root);
  const schema = loadAiGovernanceSchema(undefined, root);
  const findings: AuditFinding[] = [];
  const seen = new Set<string>();
  const delegated: DelegatedSubject[] = [];
  const scopes = opts.scopes;
  if (scopes.includes("workspace")) findings.push(...auditWorkspace(root, opts.mode, schema, opts.asOf, seen));
  if (scopes.includes("templates"))
    findings.push(...auditTemplates(root, opts.mode, schema, opts.asOf, seen, delegated));
  if (scopes.includes("fleet")) findings.push(...auditFleet(root, opts.mode, schema, opts.asOf, seen));

  const subjects = new Map<string, AuditFinding[]>();
  for (const key of seen) subjects.set(key, []);
  for (const f of findings) {
    const key = `${f.scope}/${f.subject}`;
    const arr = subjects.get(key) ?? [];
    arr.push(f);
    subjects.set(key, arr);
  }
  const counts = { subjects: 0, pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const fs of subjects.values()) {
    if (fs.length > 0 && fs.every((f) => f.severity === "skip")) {
      counts.subjects++;
      counts.skip++;
      continue;
    }
    counts.subjects++;
    counts[subjectStatus(fs)]++;
  }
  const exitCode = findings.some((f) => f.severity === "error") ? 1 : 0;
  return {
    tool: "ai-governance-audit.ts",
    version: SCRIPT_VERSION,
    asOf: opts.asOf,
    mode: opts.mode,
    scopes,
    findings,
    delegated,
    counts,
    exitCode,
  };
}

const USAGE = `usage: bun scripts/ai-governance-audit.ts [--scope workspace|templates|fleet|all|workspace,templates] [--mode baseline|enforce] [--json] [--report <path>] [--as-of YYYY-MM-DD] [--root <path>]
  Audits AI governance & IT-audit assessments for workspace, templates, and fleet (fleet via lib/fleet.ts; explicit SKIP when Projects/ is absent).
  baseline (default): missing/open/stale coverage gaps are WARN; structural errors FAIL.
  enforce: coverage gaps FAIL.
  Exit 0 no FAIL · 1 in-scope FAIL · 2 usage error.`;

function parseScopes(rawValues: string[]): AuditScope[] | null {
  const set = new Set<AuditScope>();
  for (const raw of rawValues) {
    for (const token of raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)) {
      if (token === "all") {
        set.add("workspace");
        set.add("templates");
        set.add("fleet");
      } else if (token === "workspace" || token === "templates" || token === "fleet") {
        set.add(token);
      } else return null;
    }
  }
  return set.size ? [...set] : null;
}

function main(): number {
  const args = process.argv.slice(2);
  const scopeValues: string[] = [];
  let mode: AuditMode = "baseline";
  let json = false;
  let reportPath: string | undefined;
  let asOf = new Date().toISOString().slice(0, 10);
  let root = resolve(import.meta.dir, "..");
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--help" || a === "-h") {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    } else if (a === "--scope") {
      const v = args[++i];
      if (!v) {
        process.stderr.write(`--scope requires a value\n${USAGE}\n`);
        return 2;
      }
      scopeValues.push(v);
    } else if (a.startsWith("--scope=")) scopeValues.push(a.slice("--scope=".length));
    else if (a === "--mode") {
      const v = args[++i];
      if (v !== "baseline" && v !== "enforce") {
        process.stderr.write(`--mode must be baseline|enforce\n${USAGE}\n`);
        return 2;
      }
      mode = v;
    } else if (a.startsWith("--mode=")) {
      const v = a.slice("--mode=".length);
      if (v !== "baseline" && v !== "enforce") return 2;
      mode = v;
    } else if (a === "--json") json = true;
    else if (a === "--report") {
      reportPath = args[++i];
      if (!reportPath) return 2;
    } else if (a.startsWith("--report=")) reportPath = a.slice("--report=".length);
    else if (a === "--as-of") {
      asOf = args[++i] ?? "";
      if (!isValidIsoDate(asOf)) {
        process.stderr.write(`--as-of requires a valid YYYY-MM-DD date\n${USAGE}\n`);
        return 2;
      }
    } else if (a.startsWith("--as-of=")) {
      asOf = a.slice("--as-of=".length);
      if (!isValidIsoDate(asOf)) {
        process.stderr.write(`--as-of requires a valid YYYY-MM-DD date\n${USAGE}\n`);
        return 2;
      }
    } else if (a === "--root") {
      const v = args[++i];
      if (!v) return 2;
      root = resolve(v);
    } else if (a.startsWith("--root=")) root = resolve(a.slice("--root=".length));
    else {
      process.stderr.write(`unknown argument: ${a}\n${USAGE}\n`);
      return 2;
    }
  }
  const scopes = scopeValues.length ? parseScopes(scopeValues) : (["workspace", "templates", "fleet"] as AuditScope[]);
  if (!scopes) {
    process.stderr.write(`invalid --scope value\n${USAGE}\n`);
    return 2;
  }
  const report = runAudit({ root, scopes, mode, asOf });
  if (reportPath) {
    const abs = resolve(reportPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, renderMarkdown(report), "utf8");
  }
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    for (const f of report.findings) {
      const mark = f.severity === "error" ? "✗" : f.severity === "warn" ? "⚠️" : "–";
      process.stdout.write(`${mark} [${f.scope}/${f.subject}] ${f.code}: ${f.message}\n`);
    }
    process.stdout.write(
      `AI governance audit (${report.mode}, asOf ${report.asOf}): subjects=${report.counts.subjects} pass=${report.counts.pass} warn=${report.counts.warn} fail=${report.counts.fail} skip=${report.counts.skip}\n`,
    );
  }
  return report.exitCode;
}

if (import.meta.main) {
  process.exit(main());
}
