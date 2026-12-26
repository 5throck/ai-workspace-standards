#!/usr/bin/env bun
// @version 3.2.0
// v3.2.0 (2026-12-26, design docs/designs/2026-12-26-ai-governance-legal-delegation-design.md):
//          R13 requires delegated legal rows to name laws and adopter
//          checks; the PASS detail names delegated rows and counts them apart from reviewed rows.
// v3.1.0 (2026-12-23, design docs/designs/2026-12-23-variant-upgrade-tool-defects-design.md):
//          R4 counts a TOMBSTONE (SKIP) line only at severity ERROR; recorded
//          reports carry templateHash.
// v3.0.1 (2026-12-19): biome formatting only — no behavior change.
// v3.0.0 (2026-12-19, design
//          docs/designs/2026-12-19-ai-governance-and-audit-design.md): new
//          readiness criterion R13 `ai-governance-audit` — a template-scope
//          AI governance & IT-audit assessment at
//          docs/ai-governance/assessment.json must validate against the
//          schema SSOT (`docs/standards/ai-governance/assessment.schema.json`
//          at L0; `docs/ai-governance/assessment.schema.json` delivered) and
//          the promotion checklist must carry the AI governance row. The
//          amendment-date soak mirrors R12: stable transitions on/after
//          AI_GOVERNANCE_AMENDMENT_DATE FAIL, pre-date stable templates WARN,
//          and --require-ready applies R13 to beta promotion intent.
// v2.1.0 (2026-12-09, design
//          docs/designs/2026-12-09-adr-implementation-readiness-gate-design.md;
//          ADR-0117): new readiness criterion R12 `adr-implementation`. The
//          readiness layer measured whether a template can be operated, but never
//          read the template's own decision records: an Accepted ADR whose
//          decision has no implementation — or whose implementation was deleted —
//          promoted to `stable` with every gate green. R12 enumerates
//          docs/adr/*.md (and docs/_meta/adr/*.md), skips Proposed/Draft/
//          Superseded, and requires each accepted ADR to carry resolvable
//          implementation evidence: frontmatter `implements:`/`verified_by:`
//          paths (resolved against the template root, then the workspace root),
//          a non-empty `## Implementation`/`## Verification` section, or a
//          backticked body path that resolves. FAIL when an accepted ADR has ZERO
//          resolvable reference, WARN when declared paths are broken. Posture
//          mirrors the readiness amendment: ADR_IMPLEMENTATION_AMENDMENT_DATE
//          (2026-12-09) gates stable transitions on/after it, while pre-date
//          stable templates soak at WARN instead of being reddened retroactively.
//          A fourth criterion status `WARN` is added for that soak and for
//          partial-evidence rows: it never enters counts.fail, so it cannot gate
//          RDG-01, but it is printed and counted (never a silent pass).
//          evaluateReadinessGate gains an optional `criteria` input so the gate
//          reason names the failing ids (RDG-01 passes the recorded report's
//          rows through). No recorded report is rewritten.
// v2.0.3 (2026-12-08, 2026-12-08 template audit — CRITICAL): the country-default
//          predicate was INVERTED (it warned on `default: null`, the configuration
//          ADR-0057 :35 and ADR-0091 D2 mandate). Now a null default is silent and
//          compliant; only a non-null (or absent) default warns, and the message
//          names both ADRs. Also: the agent-orphan arm is top-level only — nested
//          agents/_shared/** and agents/domains/** are exempt, the same rule as
//          validate-templates findUndeclaredAgents (B-03a) and the co-safety
//          agents/README.md manifest-scope note.
// v2.0.2 (2026-12-07, Windows CI): the missing-manifest message normalizes the
//          path to POSIX separators, so the pinned exact string is identical on
//          Windows and POSIX (the windows-latest unit leg caught the backslash).
// v2.0.1 (2026-12-07, CodeQL js/regex-injection): the two dynamic RegExp
//          constructions (variant-membership match from the CLI argument; env-key
//          value extraction) are replaced with plain line parsing. No behavior
//          change — the same strings match — and the CLI argument can no longer
//          reach a compiled pattern.
// v2.0.0 (2026-12-07, T-20261005-022 — spec
//          docs/designs/2026-12-07-stable-operational-readiness-design.md; ADR-0099
//          Amendment 1): "status: stable" gets an operational definition and a
//          machine gate. The VRG structural checks are unchanged; a READINESS
//          layer is added on top with three scopes:
//            • template readiness   R1-R11 (`--readiness`, `--all`, `--deep`)
//            • service-bearing      S1-S8, conditional on detection (`co-design`,
//                                   `co-game` today) — SKIP when no app is detected
//            • workspace service    W1-W8 over services/* (`--workspace-service`)
//          `--record` writes docs/lifecycle/readiness/<name>.json; validate-templates
//          RDG-01 FAILs a `stable` variant whose report has a FAIL and a `stable`
//          transition made on/after 2026-12-07 without a report. `--require-ready`
//          makes a beta variant's FAIL exit non-zero (promotion intent).
//          `--all` covers every templates/co-* and prints each variant.json status;
//          beta/draft/planned/deprecated FAILs are REPORTED and never gate.
//          Service-bearing detection is path/dependency based (never hardcoded).
//          A template-less name (an unpromoted Phase A project variant such as
//          co-newbiz, T-20261207-022) reports a distinct SKIP verdict
//          (`not-a-template: no templates/<v> (self-declared project variant; see
//          T-20261207-022)`) — never a path/parse error. The v1.x structural
//          single-target `--json` shape ({variant,ready,errors,warnings,findings})
//          is preserved for existing consumers.
// v1.2.0 (2026-11-21, spec docs/designs/2026-11-21-co-utility-dedup-and-adoption-role-design.md
//          §2.2/§5.4): variant.json `consumption` shape/enum check — if present, the
//          only recognized value is "adoption-only" (absent key = scaffoldable default);
//          any other value is a blocking error (a silently ignored misconfiguration would
//          defeat the opt-out, same rule as the syncDetection gate). An adoption-only
//          variant MUST NOT declare a `syncDetection` block — automatic backport
//          detection is out of scope for adoption variants (design §5.4 flow table,
//          detect-backport row); declaring both is a blocking error.
/**
 * validate-variant-readiness.ts
 *
 * Variant Readiness Gate (VRG) + Stable Operational Readiness.
 *
 * Two layers, one entry point:
 *
 *   STRUCTURAL (always) — the v1.x VRG checks. A variant must be internally
 *   consistent before it is reflected, scaffolded, or upgraded:
 *     variant.json agents/skills resolve, PROMOTION_CHECKLIST.md / README.md /
 *     AGENTS.md present, country_config coherent, promotion hold respected.
 *
 *   OPERATIONAL (opt-in / --all) — can this template actually be used to run a
 *   project today? R1-R12 plus the conditional service-bearing section S1-S8.
 *   R12 additionally asks whether the template's own accepted ADRs are
 *   implemented (resolvable implementation evidence), gated from 2026-12-09.
 *
 *   WORKSPACE SERVICE (--workspace-service) — is the workspace's own service
 *   (services/*, ADR-0092) operable? W1-W8. Report-only at the root repo.
 *
 * Usage:
 *   bun scripts/validate-variant-readiness.ts --variant co-safety
 *   bun scripts/validate-variant-readiness.ts --dir templates/co-safety --json
 *   bun scripts/validate-variant-readiness.ts --variant co-work --readiness --json
 *   bun scripts/validate-variant-readiness.ts --variant co-work --readiness --record
 *   bun scripts/validate-variant-readiness.ts --variant co-work --deep --require-ready --record
 *   bun scripts/validate-variant-readiness.ts --all [--readiness] [--json]
 *   bun scripts/validate-variant-readiness.ts --workspace-service [--all] [--json] [--record]
 *
 * Exit codes: 0 = no in-scope FAIL, 1 = an in-scope FAIL (stable, or --require-ready),
 *             2 = usage error.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { listFleetProjects } from "./lib/fleet.ts";
import { templateContentHash } from "./lib/template-hash.ts";
import { PLATFORM_MIRROR_DIRS } from "./lib/platforms.ts";
import { checklistHasAiGovernanceRow, validateAssessmentFile } from "./lib/ai-governance.ts";

export const SCRIPT_VERSION = "3.1.0";
export const READINESS_AMENDMENT_DATE = "2026-12-07";
/** Stable transitions on/after this date must carry implemented ADRs (R12). */
export const ADR_IMPLEMENTATION_AMENDMENT_DATE = "2026-12-09";
/** Stable transitions on/after this date must carry a valid AI governance assessment (R13). */
export const AI_GOVERNANCE_AMENDMENT_DATE = "2026-12-19";
export const READINESS_SCHEMA_VERSION = 1;

const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const CYAN = "\x1b[36m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

const WORKSPACE_ROOT = path.resolve(import.meta.dir, "..");
const TEMPLATES_DIR = path.join(WORKSPACE_ROOT, "templates");
const SERVICES_DIR = path.join(WORKSPACE_ROOT, "services");
const READINESS_DIR = path.join(WORKSPACE_ROOT, "docs", "lifecycle", "readiness");

const VALID_STATUS = ["stable", "planned", "deprecated", "draft", "beta"];
const ADOPTION_ONLY = "adoption-only";

/** Runtime web/server frameworks that make a root package.json a service marker. */
export const RUNTIME_WEB_DEPS = [
  "express",
  "fastify",
  "koa",
  "@hapi/hapi",
  "@nestjs/core",
  "next",
  "nuxt",
  "hono",
  "elysia",
  "socket.io",
  "ws",
  "@apollo/server",
  "apollo-server",
  "graphql-yoga",
  "serve-handler",
  "http-server",
  "electron",
];

/** Directories never scanned for markers, placeholders or secrets. */
export const SCAN_EXCLUDES = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
  ".turbo",
  "external",
  ".sandbox",
  ".cache",
]);

/**
 * Criterion verdict. PASS and FAIL are gate-bearing; SKIP means "not applicable";
 * WARN means "checked, gap found, but the row does not gate in this variant's
 * posture" (R12 soak for pre-amendment stable templates, partial evidence).
 * WARN never enters counts.fail — see ADR_IMPLEMENTATION_AMENDMENT_DATE.
 */
export type CriterionStatus = "PASS" | "FAIL" | "SKIP" | "WARN";

export interface Criterion {
  id: string;
  title: string;
  status: CriterionStatus;
  /** Human-readable evidence: what was read or which command ran, and its exit. */
  evidence: string;
}

export interface ReadinessReport {
  schemaVersion: number;
  tool: string;
  scope: "variant" | "workspace-service";
  name: string;
  /** variant.json status for template scope; "service" for workspace scope. */
  status: string;
  profile: "structural" | "readiness" | "deep";
  generatedAt: string;
  /** Content hash of the evaluated template (absent in reports recorded before v3.1.0). */
  templateHash?: string;
  serviceBearing: boolean;
  counts: { pass: number; fail: number; skip: number; warn: number };
  verdict: "READY" | "NOT-READY" | "SKIP";
  criteria: Criterion[];
  workspaceFindings?: string[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Pure helpers (exported — unit-pinned by tests/unit/validate-variant-readiness.test.ts)
// ─────────────────────────────────────────────────────────────────────────────

export function countCriteria(criteria: Criterion[]): { pass: number; fail: number; skip: number; warn: number } {
  return {
    pass: criteria.filter((c) => c.status === "PASS").length,
    fail: criteria.filter((c) => c.status === "FAIL").length,
    skip: criteria.filter((c) => c.status === "SKIP").length,
    warn: criteria.filter((c) => c.status === "WARN").length,
  };
}

/** Verdict from counts + scope semantics. Adoption-only variants report SKIP. */
export function verdictFor(input: { adoptionOnly: boolean; counts: { fail: number } }): "READY" | "NOT-READY" | "SKIP" {
  if (input.adoptionOnly) return "SKIP";
  return input.counts.fail > 0 ? "NOT-READY" : "READY";
}

/**
 * RDG-01 gate decision — the single definition shared by validate-templates and the
 * tests. A stable variant gates; anything else is report-only.
 *
 * `criteria` is optional and additive: when the caller passes the recorded report's
 * rows, a failing gate names the criterion ids (R8, R12, ...) instead of only a
 * count. Passing it is how R12 surfaces by name at the stable transition.
 */
export function evaluateReadinessGate(input: {
  status: string;
  statusSince: string | null;
  report: {
    counts: { pass: number; fail: number; skip: number; warn?: number };
    generatedAt: string;
    verdict: string;
    criteria?: Array<{ id: string; status: string }>;
  } | null;
  amendmentDate?: string;
  criteria?: Array<{ id: string; status: string }>;
}): { gate: boolean; reasons: string[]; grandfather: boolean } {
  const amendment = input.amendmentDate ?? READINESS_AMENDMENT_DATE;
  if (input.status !== "stable") return { gate: false, reasons: [], grandfather: false };
  const reasons: string[] = [];
  if (!input.report) {
    if (input.statusSince && input.statusSince >= amendment) {
      reasons.push(
        `stable transition on ${input.statusSince} is on/after the readiness amendment (${amendment}) but no readiness report exists — run: bun scripts/validate-variant-readiness.ts --variant <v> --readiness --record`,
      );
      return { gate: false, reasons, grandfather: false };
    }
    return { gate: false, reasons, grandfather: true };
  }
  if (input.report.counts.fail > 0) {
    const rows = input.criteria ?? input.report.criteria ?? [];
    const failing = rows.filter((c) => c.status === "FAIL").map((c) => c.id);
    const named = failing.length > 0 ? ` [${failing.join(", ")}]` : "";
    reasons.push(
      `readiness report has ${input.report.counts.fail} FAIL criterion/criteria${named} (re-run --readiness --record after fixing)`,
    );
  }
  if (input.statusSince) {
    const reportDay = String(input.report.generatedAt).slice(0, 10);
    if (reportDay < input.statusSince) {
      reasons.push(
        `readiness report (${reportDay}) predates the stable transition (${input.statusSince}) — the report must be re-recorded after the transition`,
      );
    }
  }
  return { gate: false, reasons, grandfather: false };
}

/** True when a skill's SKILL.md declares mirror parity exemption. */
export function declaresMirrorParitySkip(frontmatter: string): boolean {
  return /^\s*mirror-parity:\s*skip\s*$/im.test(frontmatter);
}

/** Frontmatter field extraction (single-line `key: value`, quotes stripped). */
export function frontmatterField(text: string, key: string): string | null {
  if (!text.startsWith("---")) return null;
  const end = text.indexOf("\n---", 3);
  if (end === -1) return null;
  const fm = text.slice(3, end);
  const line = fm.split("\n").find((l) => l.startsWith(`${key}:`));
  if (!line) return null;
  return line
    .slice(key.length + 1)
    .trim()
    .replace(/^["']|["']$/g, "");
}

/** Headings of a markdown document, lowercased (for topic coverage checks). */
export function headingsOf(text: string): string[] {
  return text
    .split("\n")
    .filter((l) => /^#{1,6}\s+/.test(l))
    .map((l) =>
      l
        .replace(/^#{1,6}\s+/, "")
        .trim()
        .toLowerCase(),
    );
}

/** `.env*` key names (KEY=value → KEY). Sample/example files included. */
export function envKeys(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map(
      (l) =>
        l
          .replace(/^export\s+/, "")
          .split("=")[0]
          ?.trim() ?? "",
    )
    .filter((k) => /^[A-Z][A-Z0-9_]*$/.test(k));
}

/** Secret-looking env keys that must never be client-exposed (Vite/Next public prefix). */
export function clientExposedSecrets(text: string): string[] {
  return envKeys(text).filter(
    (k) => /^(VITE_|NEXT_PUBLIC_|PUBLIC_|REACT_APP_)/.test(k) && /(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/.test(k),
  );
}

const PLACEHOLDER_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: "{{template}}", re: /\{\{[^}]{1,80}\}\}/ },
  { name: "<PROJECT_NAME>", re: /<PROJECT_NAME>/ },
  { name: "TODO:", re: /\bTODO:/ },
  { name: "TBD", re: /\bTBD\b/ },
  { name: "FIXME", re: /\bFIXME\b/ },
  { name: "PENDING_REVIEW", re: /PENDING_REVIEW/ },
];

/**
 * Unresolved scaffold placeholders in delivered prose. Fenced code blocks and
 * frontmatter are skipped — they legitimately carry template syntax.
 */
export function findPlaceholders(text: string): string[] {
  const out: string[] = [];
  let inFence = false;
  const lines = text.split("\n");
  let start = 0;
  if (lines[0]?.trim() === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) start = end + 1;
  }
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    for (const p of PLACEHOLDER_PATTERNS) {
      if (p.re.test(line)) out.push(`${p.name} at line ${i + 1}`);
    }
  }
  return out;
}

/**
 * Checklist rows that use the ADR-0099 waiver vocabulary but ALSO claim the
 * criterion was met ("waived, not claimed" is the rule). Returns offending rows.
 */
export function findWaivedButMetRows(checklist: string): string[] {
  const out: string[] = [];
  for (const line of checklist.split("\n")) {
    if (!/N\/A per ADR-0099/i.test(line)) continue;
    const met =
      /\[\s*x\s*\]/i.test(line) ||
      /\|\s*(done|complete|completed|met|passed|verified)\s*\|/i.test(line) ||
      /\b(met|satisfied|verified)\b/i.test(line.replace(/N\/A per ADR-0099[^|]*/i, ""));
    if (met) out.push(line.trim().slice(0, 160));
  }
  return out;
}

/** Extract the body of a `## Heading` markdown section (null when absent). */
export function markdownSection(text: string, heading: RegExp): string | null {
  const lines = text.split("\n");
  const idx = lines.findIndex((l) => heading.test(l));
  if (idx === -1) return null;
  const rest = lines.slice(idx + 1);
  const end = rest.findIndex((l) => /^##\s+/.test(l));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}

// ─────────────────────────────────────────────────────────────────────────────
// ADR implementation evidence (R12) — pure helpers, unit-pinned
// Design: docs/designs/2026-12-09-adr-implementation-readiness-gate-design.md
// ─────────────────────────────────────────────────────────────────────────────

/** The YAML frontmatter block (without the `---` fences), or null. */
export function frontmatterBlock(text: string): string | null {
  if (!text.startsWith("---")) return null;
  const end = text.indexOf("\n---", 3);
  return end === -1 ? null : text.slice(3, end);
}

/**
 * The ADR's status string. Variant ADRs write five different forms, so read them
 * in order: frontmatter `status:`, an inline `**Status**:`/`**Status:**` line, then
 * a `## Status` heading whose first non-empty line is the value.
 */
export function adrStatusOf(text: string): string | null {
  const fm = frontmatterBlock(text);
  if (fm) {
    const line = fm.split("\n").find((l) => /^status\s*:/.test(l));
    if (line) {
      const value = line
        .slice(line.indexOf(":") + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
      if (value) return value;
    }
  }
  const inline = text.match(/^\s*>?\s*\*\*Status:?\*\*:?\s*(.+)$/im);
  if (inline) return inline[1].trim();
  const heading = text.match(/^##\s+Status\s*$/im);
  if (heading) {
    const after = text.slice((heading.index ?? 0) + heading[0].length).split("\n");
    for (const raw of after) {
      const value = raw.trim().replace(/^[-*]\s*/, "");
      if (!value) continue;
      if (/^#{1,6}\s/.test(value)) break;
      if (/^>?\s*\*\*/.test(value)) continue;
      return value;
    }
  }
  return null;
}

/** ADR statuses that put the record out of R12 scope (nothing in force to verify). */
const ADR_OUT_OF_SCOPE =
  /^(proposed|draft|superseded|deprecated|withdrawn|rejected|retired|obsolete|pending|design proposed|not started)\b/i;

/** ADR statuses that assert a decision is in force, so its evidence must resolve. */
const ADR_IN_SCOPE = /(accepted|decided|adopted|approved|implemented|ratified|active|frozen|done|complete)/i;

/** True when an ADR status is an accepted/decided decision (R12 in scope). */
export function adrInScope(status: string | null): boolean {
  if (!status) return false;
  if (ADR_OUT_OF_SCOPE.test(status.trim())) return false;
  return ADR_IN_SCOPE.test(status);
}

/**
 * Normalize a raw token into a candidate repo-relative path. Returns "" for prose,
 * URLs, placeholders, globs and bare words — a markdown backtick is not a path.
 */
export function cleanPathToken(raw: string): string {
  let s = raw
    .trim()
    .replace(/^["'`]|["'`]$/g, "")
    .trim();
  s = s.replace(/^[`(<]+/g, "").replace(/[`)>]+$/g, "");
  s = s.replace(/[,;.]+$/g, "");
  s = s.replace(/:\d+(?:-\d+)?$/, "");
  if (!s) return "";
  if (/^(https?:|mailto:|#)/i.test(s)) return "";
  if (/[<>{}$*|\s]/.test(s)) return "";
  const fileExt = /\.(ts|tsx|js|jsx|mjs|cjs|py|md|json|ya?ml|toml|sh|bash|sql|css|html|txt|cfg|ini|lock|example)$/i;
  if (!/[/\\]/.test(s) && !fileExt.test(s)) return "";
  return s.replace(/^\.\//, "").replace(/\\/g, "/");
}

/** A frontmatter path list: `key: value`, `key: [a, b]`, or a `- item` block. */
export function yamlPathList(fm: string, key: string): string[] {
  const lines = fm.split("\n");
  const idx = lines.findIndex((l) => new RegExp(`^${key}\\s*:`).test(l));
  if (idx === -1) return [];
  const inline = lines[idx].slice(lines[idx].indexOf(":") + 1).trim();
  if (inline) {
    const bracket = inline.match(/^\[(.*)\]$/);
    const raw = bracket ? bracket[1] : inline;
    return raw.split(",").map(cleanPathToken).filter(Boolean);
  }
  const out: string[] = [];
  for (let i = idx + 1; i < lines.length; i++) {
    const item = lines[i].match(/^\s*-\s+(.+)$/);
    if (!item) break;
    const token = cleanPathToken(item[1]);
    if (token) out.push(token);
  }
  return out;
}

/** Backticked repo-relative paths in a markdown fragment, de-duplicated. */
export function extractBacktickedPaths(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    const token = cleanPathToken(m[1]);
    if (token) out.push(token);
  }
  return [...new Set(out)];
}

/** Markdown body without the frontmatter block (frontmatter keys are not prose). */
function markdownBody(text: string): string {
  const fm = frontmatterBlock(text);
  if (!fm) return text;
  const end = text.indexOf("\n---", 3);
  return end === -1 ? text : text.slice(end + 4);
}

function pathResolves(rel: string, bases: string[]): boolean {
  for (const base of bases) {
    try {
      if (fs.existsSync(path.join(base, rel))) return true;
    } catch {
      /* unreadable base — try the next */
    }
  }
  return false;
}

/**
 * Should an R12 FAIL be soaked to WARN? Pre-amendment stable templates are
 * grandfathered (WARN), matching evaluateReadinessGate's no-report posture.
 */
export function adrImplementationSoak(input: {
  status: string;
  statusSince: string | null;
  amendmentDate?: string;
}): boolean {
  const amendment = input.amendmentDate ?? ADR_IMPLEMENTATION_AMENDMENT_DATE;
  if (input.status !== "stable") return false;
  if (!input.statusSince) return true;
  return input.statusSince < amendment;
}

/** v3.0.0: pre-amendment stable template grandfathering for R13 (mirrors R12 soak). */
export function aiGovernanceSoak(input: {
  status: string;
  statusSince: string | null;
  amendmentDate?: string;
}): boolean {
  const amendment = input.amendmentDate ?? AI_GOVERNANCE_AMENDMENT_DATE;
  if (input.status !== "stable") return false;
  if (!input.statusSince) return true;
  return input.statusSince < amendment;
}

export interface AdrVerdict {
  file: string;
  /** Extracted status text (or "(none)"). */
  adrStatus: string;
  inScope: boolean;
  status: CriterionStatus;
  resolved: string[];
  broken: string[];
  evidence: string;
}

/**
 * Evaluate one ADR's implementation evidence. Priority: declared frontmatter paths,
 * then an Implementation/Verification section, then backticked body paths.
 */
export function evaluateAdrFile(
  fileName: string,
  text: string,
  opts: { variantDir: string; workspaceRoot: string },
): AdrVerdict {
  const adrStatus = adrStatusOf(text);
  const inScope = adrInScope(adrStatus);
  const verdict: AdrVerdict = {
    file: fileName,
    adrStatus: adrStatus ?? "(none)",
    inScope,
    status: "SKIP",
    resolved: [],
    broken: [],
    evidence: `status "${adrStatus ?? "(none)"}" is not an accepted/decided decision — out of scope`,
  };
  if (!inScope) return verdict;

  const bases = [opts.variantDir, opts.workspaceRoot];
  const fm = frontmatterBlock(text) ?? "";
  const declared = [...yamlPathList(fm, "implements"), ...yamlPathList(fm, "verified_by")];
  const resolvedDeclared = declared.filter((p) => pathResolves(p, bases));
  const brokenDeclared = declared.filter((p) => !pathResolves(p, bases));

  if (declared.length > 0) {
    verdict.resolved = resolvedDeclared;
    verdict.broken = brokenDeclared;
    if (resolvedDeclared.length === 0) {
      verdict.status = "FAIL";
      verdict.evidence = `implements/verified_by declares ${declared.length} path(s), none resolve (template root or workspace root): ${declared.join(", ")}`;
    } else if (brokenDeclared.length > 0) {
      verdict.status = "WARN";
      verdict.evidence = `implements/verified_by resolves ${resolvedDeclared.length} path(s); declared but missing: ${brokenDeclared.join(", ")}`;
    } else {
      verdict.status = "PASS";
      verdict.evidence = `implements/verified_by resolves ${resolvedDeclared.join(", ")}`;
    }
    return verdict;
  }

  const section = [
    markdownSection(text, /^##\s+Implementation\b/i) ?? "",
    markdownSection(text, /^##\s+Verification\b/i) ?? "",
  ].join("\n");
  if (section.trim().length > 0) {
    const sectionPaths = extractBacktickedPaths(section);
    const resolvedSection = sectionPaths.filter((p) => pathResolves(p, bases));
    verdict.resolved = resolvedSection;
    verdict.broken = sectionPaths.filter((p) => !pathResolves(p, bases));
    if (sectionPaths.length > 0 && resolvedSection.length === 0) {
      verdict.status = "WARN";
      verdict.evidence = `## Implementation/## Verification present, but every path it names is missing: ${verdict.broken.join(", ")}`;
    } else {
      verdict.status = "PASS";
      verdict.evidence =
        sectionPaths.length > 0
          ? `## Implementation/## Verification present; resolves ${resolvedSection.join(", ")}`
          : "## Implementation/## Verification section present (no paths named)";
    }
    return verdict;
  }

  const bodyPaths = extractBacktickedPaths(markdownBody(text));
  const resolvedBody = bodyPaths.filter((p) => pathResolves(p, bases));
  verdict.resolved = resolvedBody;
  verdict.broken = bodyPaths.filter((p) => !pathResolves(p, bases));
  if (resolvedBody.length > 0) {
    // The fallback is deliberately permissive (design §Evidence): one resolving
    // reference accepts the ADR. Unresolved backticks in prose are not "broken
    // declarations" — only frontmatter `implements:`/`verified_by:` errors are.
    verdict.status = "PASS";
    verdict.evidence = `heuristic: backticked implementation path(s) resolve (e.g. ${resolvedBody[0]})`;
    return verdict;
  }
  verdict.status = "FAIL";
  verdict.evidence =
    bodyPaths.length > 0
      ? `no resolvable implementation reference — backticked path(s) all missing: ${bodyPaths.slice(0, 3).join(", ")}`
      : "no resolvable implementation reference — add frontmatter implements:/verified_by:, an ## Implementation section, or a backticked path to the code";
  return verdict;
}

/** Unresolved upgrade rows in a dry-run transcript (CONFLICT/refusal markers). */
export function findUnresolvedUpgradeRows(output: string): string[] {
  const patterns = [
    /CONFLICT DISPOSITION \(SKIP\)/,
    // Severity decides: an honoured (recorded) tombstone is INFO and resolved.
    /TOMBSTONE \(SKIP\).*severity ERROR/,
    /DELIVERY CONFLICTS/,
    /delivery REFUSED/,
    /CONFLICT \(ERROR\)/,
    /delivery SKIPPED/,
    /PROJECT_KEEP_STALE/,
    /blocking conflict/i,
    /refus(?:ed|ing)\b/i,
  ];
  return output
    .split("\n")
    .filter((l) => patterns.some((re) => re.test(l)))
    .map((l) => l.replace(/\x1b\[[0-9;]*m/g, "").trim())
    .filter(Boolean);
}

/**
 * Service-bearing detection (design Scope B). Path/dependency based, never
 * hardcoded to a variant. Returns the markers that fired.
 */
export function detectServiceBearing(
  variantDir: string,
  exists: (p: string) => boolean = fs.existsSync,
  readText: (p: string) => string | null = (p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf-8") : null),
): { bearing: boolean; markers: string[] } {
  const markers: string[] = [];
  const at = (rel: string) => path.join(variantDir, rel);

  for (const f of [
    "playground/index.html",
    "playground/vite.config.ts",
    "playground/vite.config.js",
    "playground/vite.config.mjs",
    "playground/vite.config.mts",
  ]) {
    if (exists(at(f))) markers.push(f);
  }

  // projects/*/index.html or projects/*/vite.config.*
  const projectsDir = at("projects");
  if (exists(projectsDir)) {
    try {
      for (const entry of fs.readdirSync(projectsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        for (const f of ["index.html", "vite.config.ts", "vite.config.js", "vite.config.mjs", "vite.config.mts"]) {
          const rel = `projects/${entry.name}/${f}`;
          if (exists(at(rel))) markers.push(rel);
        }
      }
    } catch {
      /* unreadable projects/ — no marker */
    }
  }

  for (const d of ["app", "apps", "services", "server", "api"]) {
    if (exists(at(d)) && fs.statSync(at(d)).isDirectory()) markers.push(`${d}/`);
  }

  try {
    for (const f of fs.readdirSync(variantDir)) {
      if (/^Dockerfile/.test(f)) markers.push(f);
      if (/^(docker-)?compose.*\.ya?ml$/.test(f)) markers.push(f);
    }
  } catch {
    /* unreadable root */
  }

  const pkgText = readText(at("package.json"));
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      const hit = RUNTIME_WEB_DEPS.filter((d) => d in deps);
      if (hit.length > 0) markers.push(`package.json deps: ${hit.join(", ")}`);
    } catch {
      /* unparseable package.json — no marker */
    }
  }

  return { bearing: markers.length > 0, markers };
}

/** Workspace-integrity finding: projects whose declared variant has no template. */
export function findOrphanVariantClaims(fleetRoot: string | null): string[] {
  if (!fleetRoot) return [];
  const templatesDir = path.join(WORKSPACE_ROOT, "templates");
  const findings: string[] = [];
  // One membership derivation (design 2026-11-07-fleet-membership-ssot-design §5).
  for (const rel of listFleetProjects(fleetRoot).sort()) {
    const projectPath = path.isAbsolute(rel) ? rel : path.join(fleetRoot, rel);
    const tvPath = path.join(projectPath, "template-version.txt");
    if (!fs.existsSync(tvPath)) continue;
    const m = fs.readFileSync(tvPath, "utf-8").match(/^variant=(.+)$/m);
    if (!m) continue;
    const variant = m[1].trim();
    if (!variant) continue;
    if (!fs.existsSync(path.join(templatesDir, variant))) {
      findings.push(
        `Projects/${path.basename(projectPath)}/template-version.txt declares variant=${variant} but templates/${variant} does not exist (workspace-integrity finding — not a template criterion)`,
      );
    }
  }
  return findings.sort();
}

// ─────────────────────────────────────────────────────────────────────────────
// Execution helpers
// ─────────────────────────────────────────────────────────────────────────────

interface RunResult {
  exit: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

function run(
  scriptRel: string,
  args: string[],
  opts: { cwd?: string; timeoutMs?: number; env?: Record<string, string> } = {},
): RunResult {
  const script = path.isAbsolute(scriptRel) ? scriptRel : path.join(WORKSPACE_ROOT, scriptRel);
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: opts.cwd ?? WORKSPACE_ROOT,
    encoding: "utf8",
    timeout: opts.timeoutMs ?? 180_000,
    env: { ...process.env, ...(opts.env ?? {}) },
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    exit: r.status,
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? "",
    timedOut: r.error !== undefined && /ETIMEDOUT|timed out/i.test(String(r.error)),
  };
}

/** A workspace-root script exists (L1 copies are delivered into projects without them). */
function hasWorkspaceScript(name: string): boolean {
  return fs.existsSync(path.join(WORKSPACE_ROOT, "scripts", `${name}.ts`));
}

function readTextOrNull(p: string): string | null {
  try {
    return fs.readFileSync(p, "utf-8");
  } catch {
    return null;
  }
}

function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Fleet checkout root: this root when it has Projects/, else the main worktree. */
function resolveFleetRoot(root: string): string | null {
  if (isDir(path.join(root, "Projects"))) return root;
  const r = spawnSync("git", ["-C", root, "rev-parse", "--git-common-dir"], { encoding: "utf8" });
  if (r.status === 0) {
    const commonDirRaw = (r.stdout ?? "").trim();
    if (commonDirRaw) {
      const commonDir = path.isAbsolute(commonDirRaw) ? commonDirRaw : path.resolve(root, commonDirRaw);
      const mainRoot = path.dirname(commonDir);
      if (isDir(path.join(mainRoot, "Projects"))) return mainRoot;
    }
  }
  return null;
}

/** Representative fleet project for a variant (exact name first, then declaration order). */
export function findRepresentativeProject(fleetRoot: string | null, variant: string): string | null {
  if (!fleetRoot) return null;
  // Fleet membership SSOT (design 2026-11-07-fleet-membership-ssot-design §5):
  // listFleetProjects is the only Projects/ enumeration — registry exclusions and
  // linked-worktree skipping come from the shared derivation, never a local glob.
  const members = listFleetProjects(fleetRoot)
    .sort()
    .map((p) => (path.isAbsolute(p) ? p : path.join(fleetRoot, p)));
  const declares = (p: string): boolean => {
    const txt = readTextOrNull(path.join(p, "template-version.txt")) ?? "";
    // Line equality, never a RegExp built from the CLI argument (CodeQL js/regex-injection).
    return txt.split("\n").some((line) => line.trim() === `variant=${variant}`);
  };
  const exact = members.find((p) => path.basename(p) === variant);
  if (exact && declares(exact)) return exact;
  return members.find(declares) ?? null;
}

function listVariantDirs(): string[] {
  if (!isDir(TEMPLATES_DIR)) return [];
  return fs
    .readdirSync(TEMPLATES_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name.startsWith("co-"))
    .map((e) => e.name)
    .sort();
}

function skillDirsUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (SCAN_EXCLUDES.has(e.name)) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name === "SKILL.md") out.push(path.dirname(full));
    }
  };
  if (isDir(dir)) walk(dir);
  return out;
}

function walkFiles(dir: string, cap = 4000): string[] {
  const out: string[] = [];
  if (!isDir(dir)) return out;
  const walk = (d: string) => {
    if (out.length >= cap) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (out.length >= cap) return;
      if (SCAN_EXCLUDES.has(e.name)) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else out.push(full);
    }
  };
  walk(dir);
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Criteria — template operational readiness
// ─────────────────────────────────────────────────────────────────────────────

interface VariantContext {
  name: string;
  dir: string;
  manifest: Record<string, unknown>;
  status: string;
  adoptionOnly: boolean;
  deep: boolean;
  fleetRoot: string | null;
  project: string | null;
  declarations: Record<string, unknown>;
  /** Root of the lifecycle records (docs/lifecycle). Test seam for fixtures. */
  lifecycleRoot: string;
}

function crit(id: string, title: string, status: CriterionStatus, evidence: string): Criterion {
  return { id, title, status, evidence };
}

function evaluateR1(ctx: VariantContext): Criterion {
  const title = "Targetable by new-project";
  if (ctx.adoptionOnly) {
    return crit("R1", title, "SKIP", "variant.json declares consumption=adoption-only — not scaffoldable by design");
  }
  const problems: string[] = [];
  if (ctx.manifest.name !== ctx.name)
    problems.push(`manifest name "${String(ctx.manifest.name)}" ≠ directory "${ctx.name}"`);
  for (const k of ["name", "description", "status"]) {
    if (!ctx.manifest[k]) problems.push(`missing required field "${k}"`);
  }
  if (!isDir(path.join(WORKSPACE_ROOT, "templates", "common"))) problems.push("templates/common missing");
  const skeleton = [".claude", ".gemini"].filter((p) => isDir(path.join(ctx.dir, p)));
  if (skeleton.length === 0) problems.push("no platform skeleton (.claude/.gemini) in the variant");
  if (problems.length) return crit("R1", title, "FAIL", problems.join("; "));
  return crit(
    "R1",
    title,
    "PASS",
    `variant.json valid (name/dir match, required fields), templates/common present, skeleton: ${skeleton.join(", ")}; real instantiation covered by R7 --deep`,
  );
}

function evaluateR2(ctx: VariantContext): Criterion {
  const title = "Template validity (validate-templates)";

  if (!hasWorkspaceScript("validate-templates"))
    return crit(
      "R2",
      title,
      "SKIP",
      "workspace-root script validate-templates.ts is not present in this checkout (L1/project context)",
    );

  const r = run("scripts/validate-templates.ts", ["--variant", ctx.name, "--json"], {
    env: { VARIANT_READINESS_CHILD: "1" },
  });
  let errors: Array<{ variant?: string; code?: string; message?: string }> = [];
  try {
    const parsed = JSON.parse(r.stdout) as { errors?: Array<{ variant?: string; code?: string; message?: string }> };
    errors = parsed.errors ?? [];
  } catch {
    return crit(
      "R2",
      title,
      "FAIL",
      `validate-templates --variant ${ctx.name} --json produced unparseable output (exit ${r.exit})`,
    );
  }
  const mine = errors.filter((e) => e.variant === ctx.name);
  if (r.exit !== 0 || mine.length > 0) {
    const sample = mine
      .slice(0, 3)
      .map((e) => e.code ?? "?")
      .join(", ");
    return crit(
      "R2",
      title,
      "FAIL",
      `bun scripts/validate-templates.ts --variant ${ctx.name} --json → exit ${r.exit}; ${mine.length} error(s)${sample ? ` (${sample})` : ""}`,
    );
  }
  return crit(
    "R2",
    title,
    "PASS",
    `bun scripts/validate-templates.ts --variant ${ctx.name} --json → exit 0; 0 error(s) for ${ctx.name}`,
  );
}

function evaluateR3(ctx: VariantContext): Criterion {
  const title = "Variant claims (validate-variant-claims)";

  if (!hasWorkspaceScript("validate-variant-claims"))
    return crit(
      "R3",
      title,
      "SKIP",
      "workspace-root script validate-variant-claims.ts is not present in this checkout (L1/project context)",
    );

  const r = run("scripts/validate-variant-claims.ts", ["--template", ctx.name]);
  if (r.exit === 0)
    return crit("R3", title, "PASS", `bun scripts/validate-variant-claims.ts --template ${ctx.name} → exit 0`);
  const line = (r.stdout + r.stderr)
    .split("\n")
    .filter((l) => /Result:|finding/i.test(l))
    .slice(0, 2)
    .join(" | ");
  return crit(
    "R3",
    title,
    "FAIL",
    `bun scripts/validate-variant-claims.ts --template ${ctx.name} → exit ${r.exit}${line ? `; ${line}` : ""}`,
  );
}

function evaluateR4(ctx: VariantContext): Criterion {
  const title = "Upgrade readiness (representative project dry-run)";

  if (!hasWorkspaceScript("upgrade-project"))
    return crit(
      "R4",
      title,
      "SKIP",
      "workspace-root script upgrade-project.ts is not present in this checkout (L1/project context)",
    );

  if (!ctx.project) {
    return crit("R4", title, "SKIP", "no representative project in this checkout (Projects/<variant> absent)");
  }
  const r = run("scripts/upgrade-project.ts", [ctx.project, "--dry-run", "--yes"], { timeoutMs: 240_000 });
  const rows = findUnresolvedUpgradeRows(r.stdout + r.stderr);
  const rel = path.basename(ctx.project);
  if (r.timedOut) return crit("R4", title, "FAIL", `upgrade dry-run timed out for ${rel}`);
  if (r.exit !== 0 || rows.length > 0) {
    const sample = rows.slice(0, 3).join(" | ");
    return crit(
      "R4",
      title,
      "FAIL",
      `bun scripts/upgrade-project.ts ${rel} --dry-run --yes → exit ${r.exit}; ${rows.length} unresolved CONFLICT/refusal row(s)${sample ? `: ${sample}` : ""}`,
    );
  }
  return crit(
    "R4",
    title,
    "PASS",
    `bun scripts/upgrade-project.ts ${rel} --dry-run --yes → exit 0; no CONFLICT/refusal rows`,
  );
}

function evaluateR5(ctx: VariantContext): Criterion {
  const title = "Delivery completeness (fleet-script-parity)";
  if (!ctx.project) return crit("R5", title, "SKIP", "no representative project in this checkout");
  if (!ctx.fleetRoot) return crit("R5", title, "SKIP", "no fleet checkout with Projects/ found");
  const parityScript = path.join(ctx.fleetRoot, "scripts", "fleet-script-parity.ts");
  if (!fs.existsSync(parityScript))
    return crit("R5", title, "SKIP", `fleet checkout has no ${path.relative(ctx.fleetRoot, parityScript)}`);
  const r = run(parityScript, ["--json"], { cwd: ctx.fleetRoot });
  let gaps: Array<{ script: string; projects: string[] }> = [];
  try {
    const parsed = JSON.parse(r.stdout) as { deliveryGaps?: Array<{ script: string; projects: string[] }> };
    gaps = parsed.deliveryGaps ?? [];
  } catch {
    return crit("R5", title, "FAIL", `fleet-script-parity --json produced unparseable output (exit ${r.exit})`);
  }
  const projectName = path.basename(ctx.project);
  const mine = gaps.filter((g) => (g.projects ?? []).includes(projectName));
  if (mine.length > 0) {
    return crit(
      "R5",
      title,
      "FAIL",
      `bun scripts/fleet-script-parity.ts --json → ${mine.length} delivery gap(s) for ${projectName}: ${mine
        .slice(0, 4)
        .map((g) => g.script)
        .join(", ")}`,
    );
  }
  return crit("R5", title, "PASS", `bun scripts/fleet-script-parity.ts --json → 0 delivery gap(s) for ${projectName}`);
}

function evaluateR6(ctx: VariantContext): Criterion {
  const title = "Skill/agent registration + platform mirror parity";
  const problems: string[] = [];
  const skillsRoot = path.join(ctx.dir, "skills");
  for (const sk of skillDirsUnder(skillsRoot)) {
    const name = path.basename(sk);
    const text = readTextOrNull(path.join(sk, "SKILL.md")) ?? "";
    for (const k of ["name", "description", "scope"]) {
      if (!frontmatterField(text, k)) problems.push(`${name}/SKILL.md missing frontmatter "${k}"`);
    }
    const version = frontmatterField(text, "version");
    if (version && !/^\d+\.\d+\.\d+$/.test(version))
      problems.push(`${name}/SKILL.md version "${version}" is not semver`);
    // Common-inherited skills are governed by the workspace-level record; a
    // variant-exclusive skill needs its own record under the variant docs/.
    const scope = frontmatterField(text, "scope");
    if (scope && scope !== "common") {
      const record = path.join(ctx.dir, "docs", "lifecycle", "skills", `${name}.md`);
      if (!fs.existsSync(record) && !fs.existsSync(path.join(ctx.lifecycleRoot, "skills", `${name}.md`))) {
        problems.push(`skill "${name}" (scope ${scope}) has no lifecycle record (docs/lifecycle/skills/${name}.md)`);
      }
    }
  }

  const agents = Array.isArray(ctx.manifest.agents)
    ? (ctx.manifest.agents as Array<{ name?: string; file?: string }>)
    : [];
  for (const a of agents) {
    if (!a.name) continue;
    if (a.file && !fs.existsSync(path.join(ctx.dir, a.file)))
      problems.push(`agent "${a.name}" file does not resolve: ${a.file}`);
    if (!fs.existsSync(path.join(ctx.dir, "docs", "lifecycle", "agents", `${a.name}.md`))) {
      problems.push(`agent "${a.name}" has no lifecycle record (docs/lifecycle/agents/${a.name}.md)`);
    }
  }

  const ssotSkills = path.join(ctx.dir, PLATFORM_MIRROR_DIRS[0]);
  if (isDir(ssotSkills)) {
    const ssot = new Set(
      fs
        .readdirSync(ssotSkills, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name),
    );
    for (const mirrorRel of PLATFORM_MIRROR_DIRS.slice(1)) {
      const mirrorSkills = path.join(ctx.dir, mirrorRel);
      if (!isDir(mirrorSkills)) {
        problems.push(`platform mirror ${mirrorRel} missing`);
        continue;
      }
      const present = new Set(
        fs
          .readdirSync(mirrorSkills, { withFileTypes: true })
          .filter((e) => e.isDirectory())
          .map((e) => e.name),
      );
      for (const s of ssot) {
        if (present.has(s)) continue;
        const fm = readTextOrNull(path.join(ssotSkills, s, "SKILL.md")) ?? "";
        if (declaresMirrorParitySkip(fm)) continue;
        problems.push(`${mirrorRel} missing "${s}"`);
      }
    }
  }

  if (problems.length)
    return crit("R6", title, "FAIL", `${problems.length} finding(s): ${problems.slice(0, 5).join("; ")}`);
  return crit(
    "R6",
    title,
    "PASS",
    `${skillDirsUnder(skillsRoot).length} skill(s) with valid frontmatter + lifecycle records, ${agents.length} agent(s) with records, ${PLATFORM_MIRROR_DIRS.length}-mirror parity clean`,
  );
}

function evaluateR7(ctx: VariantContext): Criterion {
  const title = "Instantiation + test baseline";

  if (!hasWorkspaceScript("test-runner"))
    return crit(
      "R7",
      title,
      "SKIP",
      "workspace-root script test-runner.ts is not present in this checkout (L1/project context)",
    );

  const optOut = ctx.declarations.test_baseline_optout;
  if (optOut !== undefined) {
    const reason =
      typeof optOut === "object" && optOut !== null
        ? String((optOut as Record<string, unknown>).reason ?? "")
        : String(optOut);
    if (!reason.trim())
      return crit("R7", title, "FAIL", "readiness_declarations.test_baseline_optout is declared without a reason");
    return crit("R7", title, "SKIP", `declared opt-out: ${reason.trim()}`);
  }
  if (!ctx.deep)
    return crit(
      "R7",
      title,
      "SKIP",
      "fast profile — run with --deep to execute the scaffolded project's test baseline",
    );
  if (!ctx.project) return crit("R7", title, "SKIP", "no representative project to instantiate in this checkout");
  const r = run("scripts/test-runner.ts", ["all"], { cwd: ctx.project, timeoutMs: 900_000 });
  const summary = (r.stdout + r.stderr)
    .split("\n")
    .filter((l) => l.includes("TEST-RUN-SUMMARY"))
    .slice(-1)[0];
  if (r.exit !== 0) {
    return crit(
      "R7",
      title,
      "FAIL",
      `bun scripts/test-runner.ts all (cwd ${path.basename(ctx.project)}) → exit ${r.exit}${summary ? `; ${summary.trim()}` : ""}`,
    );
  }
  return crit(
    "R7",
    title,
    "PASS",
    `bun scripts/test-runner.ts all (cwd ${path.basename(ctx.project)}) → exit 0${summary ? `; ${summary.trim()}` : ""}`,
  );
}

function evaluateR8(ctx: VariantContext): Criterion {
  const title = "Docs completeness (delivered prose)";
  const required = [
    `docs/${ctx.name}.context.md`,
    "docs/user-guide.md",
    "docs/user-guide_ko.md",
    "docs/phase-definitions.md",
  ];
  const problems: string[] = [];
  const placeholders: string[] = [];
  for (const rel of required) {
    const p = path.join(ctx.dir, rel);
    if (!fs.existsSync(p)) {
      problems.push(`missing ${rel}`);
      continue;
    }
    placeholders.push(...findPlaceholders(readTextOrNull(p) ?? "").map((f) => `${rel}: ${f}`));
  }
  if (problems.length || placeholders.length) {
    return crit("R8", title, "FAIL", [...problems, ...placeholders].slice(0, 6).join("; "));
  }
  return crit("R8", title, "PASS", `${required.length} required doc(s) present, no unresolved placeholders`);
}

function evaluateR9(ctx: VariantContext): Criterion {
  const title = "External dependencies (external-deps verify)";

  if (!hasWorkspaceScript("external-deps"))
    return crit(
      "R9",
      title,
      "SKIP",
      "workspace-root script external-deps.ts is not present in this checkout (L1/project context)",
    );

  const manifestPath = path.join(ctx.dir, "external-deps.json");
  if (!fs.existsSync(manifestPath)) return crit("R9", title, "SKIP", "no external-deps.json — variant declares none");
  const target = ctx.project ?? ctx.dir;
  const r = run("scripts/external-deps.ts", ["verify", "--manifest-only", "--project", target, "--json"]);
  let findings: Array<{ check?: string; severity?: string; message?: string }> = [];
  try {
    const parsed = JSON.parse(r.stdout) as {
      findings?: Array<{ check?: string; severity?: string; message?: string }>;
    };
    findings = parsed.findings ?? [];
  } catch {
    return crit("R9", title, "FAIL", `external-deps verify --json produced unparseable output (exit ${r.exit})`);
  }
  // V3 is the install-dir gitignore arm: a project-provisioning concern, only
  // evaluated when the target is a real project (the scaffold heals the ignore).
  const inScope = findings.filter((f) => f.severity === "fail" && (ctx.project ? true : f.check !== "V3"));
  if (inScope.length > 0) {
    return crit(
      "R9",
      title,
      "FAIL",
      `bun scripts/external-deps.ts verify --manifest-only --project ${path.basename(target)} → ${inScope.length} finding(s): ${inScope
        .slice(0, 3)
        .map((f) => f.check)
        .join(", ")}`,
    );
  }
  return crit(
    "R9",
    title,
    "PASS",
    `bun scripts/external-deps.ts verify --manifest-only --project ${path.basename(target)} → 0 in-scope finding(s)`,
  );
}

function evaluateR10(ctx: VariantContext): Criterion {
  const title = "Country profiles";
  const cc = ctx.manifest.country_config as { profiles_dir?: string; supported?: string[] } | undefined;
  const supported = Array.isArray(cc?.supported) ? (cc!.supported as string[]) : [];
  if (supported.length === 0)
    return crit("R10", title, "SKIP", "country_config.supported is empty — region-neutral variant");
  const dir = path.join(ctx.dir, cc?.profiles_dir ?? path.join("docs", "countries"));
  const problems: string[] = [];
  for (const code of supported) {
    const p = path.join(dir, `${code}.md`);
    if (!fs.existsSync(p)) {
      problems.push(`missing ${path.relative(ctx.dir, p)}`);
      continue;
    }
    const actual = frontmatterField(readTextOrNull(p) ?? "", "code");
    if (actual !== code)
      problems.push(`${path.relative(ctx.dir, p)} frontmatter code "${actual ?? "(none)"}" ≠ "${code}"`);
  }
  if (problems.length) return crit("R10", title, "FAIL", problems.join("; "));
  return crit(
    "R10",
    title,
    "PASS",
    `${supported.length} profile(s) present with matching frontmatter (${supported.join(", ")})`,
  );
}

function evaluateR11(ctx: VariantContext): Criterion {
  const title = "Admission attestation (ADR-0099)";
  const recordPath = path.join(ctx.lifecycleRoot, "templates", `${ctx.name}.md`);
  const record = readTextOrNull(recordPath);
  const checklistPath = path.join(ctx.dir, "PROMOTION_CHECKLIST.md");
  const checklist = readTextOrNull(checklistPath);
  if (!record) return crit("R11", title, "FAIL", `missing lifecycle record docs/lifecycle/templates/${ctx.name}.md`);
  if (!checklist) return crit("R11", title, "FAIL", "missing PROMOTION_CHECKLIST.md");
  const problems: string[] = [];
  const phaseRows = (markdownSection(record, /^##\s+Phase History/i) ?? "")
    .split("\n")
    .filter((l) => /^\|\s*\d{4}-\d{2}-\d{2}/.test(l));
  if (phaseRows.length === 0) problems.push("lifecycle record has no Phase History data row");
  const history = markdownSection(checklist, /^##\s+Review History/i);
  if (!history || !/\|\s*\d{4}-\d{2}-\d{2}/.test(history))
    problems.push("checklist Review History has no dated data row");
  const usesWaiver = /N\/A per ADR-0099/i.test(checklist);
  if (usesWaiver && !/ADR-0099/i.test(record)) {
    problems.push(
      "checklist waives criteria per ADR-0099 but the lifecycle record carries no ADR-0099 ratification row",
    );
  }
  const waivedMet = findWaivedButMetRows(checklist);
  if (waivedMet.length) problems.push(`waived criterion claimed as met: ${waivedMet[0]}`);
  if (problems.length) return crit("R11", title, "FAIL", problems.join("; "));
  return crit(
    "R11",
    title,
    "PASS",
    `lifecycle record + dated Review History row present${usesWaiver ? "; ADR-0099 waiver ratification recorded" : ""}; no waived-as-met claim`,
  );
}

/**
 * R12 — ADR implementation evidence. A stable template's accepted ADRs must point at
 * code that exists. Posture: FAIL for a stable transition on/after
 * ADR_IMPLEMENTATION_AMENDMENT_DATE; WARN (soak) for a pre-date stable template;
 * non-stable templates are reported only (they gate under --require-ready).
 */
function evaluateR12(ctx: VariantContext): Criterion {
  const title = "ADR implementation evidence";
  const dirs = [path.join(ctx.dir, "docs", "adr"), path.join(ctx.dir, "docs", "_meta", "adr")].filter(isDir);
  if (dirs.length === 0)
    return crit("R12", title, "SKIP", "no docs/adr (or docs/_meta/adr) — the template records no ADRs");

  const files: string[] = [];
  for (const dir of dirs) {
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith(".md") || /^readme\.md$/i.test(f)) continue;
      files.push(path.join(dir, f));
    }
  }
  if (files.length === 0)
    return crit("R12", title, "SKIP", `${path.relative(ctx.dir, dirs[0])} holds no ADR files (README/.gitkeep only)`);

  const verdicts = files.sort().map((f) =>
    evaluateAdrFile(path.relative(ctx.dir, f), readTextOrNull(f) ?? "", {
      variantDir: ctx.dir,
      workspaceRoot: WORKSPACE_ROOT,
    }),
  );
  const inScope = verdicts.filter((v) => v.inScope);
  if (inScope.length === 0) {
    return crit(
      "R12",
      title,
      "SKIP",
      `${files.length} ADR(s), none accepted/decided (statuses: ${[...new Set(verdicts.map((v) => v.adrStatus))].join(", ").slice(0, 120)})`,
    );
  }

  const lifecycle = ctx.manifest.lifecycle as { statusSince?: unknown } | undefined;
  const statusSince = typeof lifecycle?.statusSince === "string" ? lifecycle.statusSince : null;
  const soak = adrImplementationSoak({ status: ctx.status, statusSince });
  const fails = inScope.filter((v) => v.status === "FAIL");
  const warns = inScope.filter((v) => v.status === "WARN");
  const listAdrs = (vs: AdrVerdict[], n = 3) =>
    vs
      .slice(0, n)
      .map((v) => `${path.basename(v.file)}: ${v.evidence}`)
      .join(" | ");

  if (fails.length > 0) {
    const summary = `${fails.length}/${inScope.length} accepted ADR(s) have no resolvable implementation reference — ${listAdrs(fails)}`;
    if (soak) {
      return crit(
        "R12",
        title,
        "WARN",
        `SOAK (pre-amendment stable template, statusSince ${statusSince ?? "(none)"} < ${ADR_IMPLEMENTATION_AMENDMENT_DATE}; this row FAILs for stable transitions on/after that date) — ${summary}`,
      );
    }
    return crit(
      "R12",
      title,
      "FAIL",
      `${summary}; add frontmatter implements:/verified_by:, an ## Implementation section, or a backticked path to the implementation (design 2026-12-09-adr-implementation-readiness-gate-design)`,
    );
  }
  if (warns.length > 0) {
    return crit(
      "R12",
      title,
      "WARN",
      `${warns.length}/${inScope.length} accepted ADR(s) declare implementation paths that do not resolve — ${listAdrs(warns)}`,
    );
  }
  return crit(
    "R12",
    title,
    "PASS",
    `${inScope.length} accepted ADR(s), every one carries resolvable implementation evidence`,
  );
}

function evaluateR13(ctx: VariantContext): Criterion {
  const title = "AI governance and IT audit assessment";
  const assessmentPath = path.join(ctx.dir, "docs", "ai-governance", "assessment.json");
  const lifecycle = ctx.manifest.lifecycle as { statusSince?: unknown } | undefined;
  const statusSince = typeof lifecycle?.statusSince === "string" ? lifecycle.statusSince : null;
  const soak = aiGovernanceSoak({ status: ctx.status, statusSince });

  // Evaluate R13 at the transition evidence snapshot for stable templates: statusSince
  // is the promotion date, so post-promotion freshness drift is a periodic-audit finding
  // and never a retroactive R13 FAIL. Beta promotion intent evaluates as of today.
  const stableSnapshot =
    ctx.status === "stable" && statusSince && /^\d{4}-\d{2}-\d{2}$/.test(statusSince) ? statusSince : undefined;
  const result = validateAssessmentFile(assessmentPath, {
    root: ctx.dir,
    expectedScope: "template",
    expectedSubject: ctx.name,
    allowDelegatedToProject: true,
    gapSeverity: "error",
    ...(stableSnapshot ? { asOf: stableSnapshot } : {}),
  });
  const errors = result.findings.filter((f) => f.severity === "error");
  const checklistPath = path.join(ctx.dir, "PROMOTION_CHECKLIST.md");
  const checklist = readTextOrNull(checklistPath) ?? "";
  const hasChecklistRow = checklistHasAiGovernanceRow(checklist);
  const problems: string[] = [];
  if (!hasChecklistRow) problems.push("PROMOTION_CHECKLIST.md has no AI Governance & IT Audit readiness row");
  if (errors.length > 0) {
    const sample = errors
      .slice(0, 4)
      .map((f) => `${f.field ?? "assessment"}: [${f.code}] ${f.message}`)
      .join("; ");
    problems.push(`${errors.length} assessment finding(s): ${sample}`);
  }
  if (problems.length > 0) {
    const summary = problems.join(" | ");
    if (soak) {
      return crit(
        "R13",
        title,
        "WARN",
        `SOAK (pre-amendment stable template, statusSince ${statusSince ?? "(none)"} < ${AI_GOVERNANCE_AMENDMENT_DATE}; this row FAILs for stable transitions on/after that date) — ${summary}`,
      );
    }
    return crit(
      "R13",
      title,
      "FAIL",
      `${summary}; complete docs/ai-governance/assessment.json against the schema and add the checklist row (design 2026-12-19-ai-governance-and-audit-design)`,
    );
  }
  const s = result.summary;
  return crit(
    "R13",
    title,
    "PASS",
    `assessment valid: ${s.resolvedRows}/${s.totalRows} rows resolved (${s.reviewedRows} reviewed, ${s.notApplicableRows} not applicable, ${s.delegatedRows.length} delegated to the project${s.delegatedRows.length ? `: ${s.delegatedRows.join(", ")}` : ""}), ${s.legalReferences} legal reference(s) for the adopter (${s.unverifiedReferences} unverified), risk_tier ${s.risk_tier ?? "?"}, jurisdictions ${(s.jurisdictions ?? []).join(",") || "?"}; checklist row present`,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Criteria — service-bearing template section (S1-S8)
// ─────────────────────────────────────────────────────────────────────────────

function effectiveCiText(dir: string): string {
  const own = path.join(dir, ".github", "workflows");
  const common = path.join(WORKSPACE_ROOT, "templates", "common", ".github", "workflows");
  const from = isDir(own) ? own : common;
  if (!isDir(from)) return "";
  return fs
    .readdirSync(from)
    .filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"))
    .map((f) => readTextOrNull(path.join(from, f)) ?? "")
    .join("\n");
}

function appPackages(ctx: VariantContext): string[] {
  const out: string[] = [];
  const candidates = [path.join(ctx.dir, "package.json"), path.join(ctx.dir, "playground", "package.json")];
  const projects = path.join(ctx.dir, "projects");
  if (isDir(projects)) {
    for (const e of fs.readdirSync(projects, { withFileTypes: true })) {
      if (e.isDirectory()) candidates.push(path.join(projects, e.name, "package.json"));
    }
  }
  for (const c of candidates) if (fs.existsSync(c)) out.push(c);
  return out;
}

function declaration(ctx: VariantContext, key: string): string | null {
  const v = ctx.declarations[key];
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "object" && v !== null) {
    const reason = (v as Record<string, unknown>).reason ?? (v as Record<string, unknown>).evidence;
    if (typeof reason === "string" && reason.trim()) return reason.trim();
  }
  return null;
}

function evaluateServiceSection(ctx: VariantContext): { bearing: boolean; markers: string[]; criteria: Criterion[] } {
  const detected = detectServiceBearing(ctx.dir);
  if (!detected.bearing) {
    return {
      bearing: false,
      markers: [],
      criteria: [
        crit(
          "S-DETECT",
          "Service-bearing detection",
          "SKIP",
          "no app/service marker under the design detection rule — section not applicable",
        ),
      ],
    };
  }

  const criteria: Criterion[] = [];
  const ci = effectiveCiText(ctx.dir);
  const readme = readTextOrNull(path.join(ctx.dir, "README.md")) ?? "";

  // S1 — Security
  {
    const title = "Service security";
    const problems: string[] = [];
    const details: string[] = [];
    const hasLock = walkFiles(ctx.dir).some((f) => /(^|\/)(bun|package-lock|pnpm-lock|yarn)\.lock$/.test(f));
    if (hasLock) {
      const r = run("scripts/dependency-audit.ts", [], { cwd: ctx.dir, timeoutMs: 180_000 });
      if (r.exit === 0) details.push(`dependency-audit exit 0`);
      else {
        const tail = (r.stdout + r.stderr).split("\n").filter(Boolean).slice(-2).join(" | ");
        problems.push(`dependency-audit exit ${r.exit}${tail ? ` (${tail.slice(0, 160)})` : ""}`);
      }
    } else {
      details.push("dependency-audit skipped (no auditable lockfile)");
    }

    // secret leakage
    const envFiles = walkFiles(ctx.dir).filter((f) => /(^|\/)\.env(\.|$)/.test(path.basename(f)));
    const realEnv = envFiles.filter((f) => !/\.(sample|example|template)$/.test(f));
    if (realEnv.length)
      problems.push(`committed .env file(s): ${realEnv.map((f) => path.relative(ctx.dir, f)).join(", ")}`);
    const secretKeys = new Set<string>();
    for (const f of envFiles) {
      for (const k of envKeys(readTextOrNull(f) ?? "")) {
        const exposed = clientExposedSecrets(`${k}=1`);
        if (exposed.length) problems.push(`client-exposed secret key ${exposed[0]} in ${path.relative(ctx.dir, f)}`);
        if (/(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/.test(k)) secretKeys.add(k);
      }
    }
    const bundleDirs = ["dist", "build", "out", path.join(".next", "static")].map((d) => path.join(ctx.dir, d));
    for (const bd of bundleDirs) {
      if (!isDir(bd)) continue;
      const bundleText = walkFiles(bd, 800)
        .map((f) => readTextOrNull(f) ?? "")
        .join("\n");
      for (const k of secretKeys) {
        const value = envFiles
          .map((f) => {
            const line = (readTextOrNull(f) ?? "")
              .split("\n")
              .map((l) => l.trim())
              .find((l) => l.startsWith(`${k}=`));
            return line ? line.slice(k.length + 1).trim() : "";
          })
          .find((v) => v && v.length >= 8 && !/^\$|your_|placeholder|change_?me/i.test(v));
        if (value && bundleText.includes(value))
          problems.push(`secret value for ${k} present in built assets (${path.relative(ctx.dir, bd)})`);
      }
    }

    // CI security coverage
    const ciSecurity = /(codeql|dependency-audit|security audit|secret scan|gitleaks)/i.test(ci);
    if (!ciSecurity && !declaration(ctx, "ci_security"))
      problems.push("no CI security/dependency-audit/secret-scan job and no service_declarations.ci_security");

    // auth documented when auth exists
    const authEvidence =
      /(passport|jsonwebtoken|next-auth|iron-session|cookie-session|bcrypt|argon2)/i.test(
        appPackages(ctx)
          .map((p) => readTextOrNull(p) ?? "")
          .join("\n"),
      ) || existsAny(ctx.dir, ["src/auth.ts", "src/auth.js", "auth.ts", "server/auth.ts"]);
    if (authEvidence) {
      const documented =
        /(auth|sign[- ]?in|session|login)/i.test(readme) ||
        walkFiles(path.join(ctx.dir, "docs")).some((f) => /(auth|sign[- ]?in|session)/i.test(readTextOrNull(f) ?? ""));
      if (!documented) problems.push("auth/session handling present in code but undocumented");
    }

    criteria.push(
      crit(
        "S1",
        title,
        problems.length ? "FAIL" : "PASS",
        problems.length
          ? problems.slice(0, 4).join("; ")
          : `${details.join("; ")}; no secret leak; CI security coverage present`,
      ),
    );
  }

  // S2 — CI/CD
  {
    const title = "Service CI/CD + version identification";
    const problems: string[] = [];
    const appMarker = detectServiceBearing(ctx.dir).markers.some((m) => /playground|projects\//.test(m));
    const ciBuild =
      /(vite build|bun run build|npm run build|test)/i.test(ci) &&
      (appMarker ? /(playground|projects\/)/.test(ci) : true);
    if (!ciBuild && !declaration(ctx, "ci_build"))
      problems.push("CI does not build/test the detected app and no service_declarations.ci_build");
    const deployDoc =
      /##\s*(docker\s+)?deployment/i.test(readme) ||
      /deploy/i.test(
        walkFiles(path.join(ctx.dir, "docs"))
          .map((f) => readTextOrNull(f) ?? "")
          .join("\n"),
      );
    if (!deployDoc) problems.push("no deploy procedure in docs/README");
    const rollbackDoc =
      /rollback|roll back|revert/i.test(readme) ||
      walkFiles(path.join(ctx.dir, "docs")).some((f) => /rollback|roll back|revert/i.test(readTextOrNull(f) ?? "")) ||
      declaration(ctx, "rollback");
    if (!rollbackDoc) problems.push("no rollback procedure and no service_declarations.rollback");
    for (const p of appPackages(ctx)) {
      try {
        const pkg = JSON.parse(readTextOrNull(p) ?? "{}") as { name?: string; version?: string };
        if (!pkg.name || !pkg.version) problems.push(`${path.relative(ctx.dir, p)} lacks name/version`);
      } catch {
        problems.push(`${path.relative(ctx.dir, p)} unparseable`);
      }
    }
    criteria.push(
      crit(
        "S2",
        title,
        problems.length ? "FAIL" : "PASS",
        problems.length ? problems.join("; ") : "CI build/test, deploy + rollback docs, app name/version present",
      ),
    );
  }

  // S3 — Backup & recovery
  {
    const title = "Backup & recovery";
    const problems: string[] = [];
    const declaredStore = declaration(ctx, "data_store");
    const depsText = appPackages(ctx)
      .map((p) => readTextOrNull(p) ?? "")
      .join("\n");
    const detectedStore = /(sqlite|better-sqlite3|prisma|@prisma|postgres|\bpg\b|mysql|mongo|redis)/i.test(depsText);
    const stateful = declaredStore ? declaredStore !== "none" : detectedStore;
    if (!stateful) {
      if (declaredStore === "none" && !declaration(ctx, "stateless_reason")) {
        problems.push("service_declarations.data_store=none has no stateless_reason");
      }
      criteria.push(
        crit(
          "S3",
          title,
          problems.length ? "FAIL" : "PASS",
          problems.length
            ? problems.join("; ")
            : declaredStore === "none"
              ? "declared stateless with a reason"
              : "no data store detected in the app manifests — stateless by inspection",
        ),
      );
    } else {
      const docsText = [readme, ...walkFiles(path.join(ctx.dir, "docs")).map((f) => readTextOrNull(f) ?? "")].join(
        "\n",
      );
      const backupDoc = declaration(ctx, "backup_doc") ?? (/backup/i.test(docsText) ? "docs (backup mention)" : null);
      if (!backupDoc) problems.push("no backup procedure documented");
      const restore = declaration(ctx, "restore_test");
      if (!restore || !/\d{4}-\d{2}-\d{2}/.test(restore))
        problems.push("no dated restore test recorded (service_declarations.restore_test)");
      criteria.push(
        crit(
          "S3",
          title,
          problems.length ? "FAIL" : "PASS",
          problems.length ? problems.join("; ") : `store declared; backup: ${backupDoc}; restore: ${restore}`,
        ),
      );
    }
  }

  // S4 — User manual
  {
    const title = "App user manual";
    const manualPath = declaration(ctx, "user_manual") ?? "docs/user-guide.md";
    const p = path.isAbsolute(manualPath) ? manualPath : path.join(ctx.dir, manualPath);
    const manual = readTextOrNull(p);
    const appMarker = detectServiceBearing(ctx.dir).markers.some((m) => /playground|projects\//.test(m));
    const covers =
      manual !== null && (appMarker ? /(playground|projects\/|the app|this app|web app)/i.test(manual) : true);
    criteria.push(
      crit(
        "S4",
        title,
        covers ? "PASS" : "FAIL",
        covers
          ? `${path.relative(ctx.dir, p)} covers the app`
          : `${path.relative(ctx.dir, p)} is missing or does not cover the detected app`,
      ),
    );
  }

  // S5 — Operator runbook
  {
    const title = "Operator runbook";
    const runbookPath =
      declaration(ctx, "runbook") ??
      (fs.existsSync(path.join(ctx.dir, "docs", "operations.md")) ? "docs/operations.md" : "docs/runbook.md");
    const p = path.join(ctx.dir, runbookPath);
    const text = readTextOrNull(p);
    const topics = [
      { key: "deploy", re: /deploy/i },
      { key: "credentials/rotation", re: /(rotation|credential)/i },
      { key: "backup", re: /backup/i },
      { key: "restore", re: /restore/i },
      { key: "upgrade", re: /upgrade/i },
      { key: "incident/escalation", re: /(incident|escalat)/i },
      { key: "known limitations", re: /(limitation|known issue)/i },
    ];
    if (!text) {
      criteria.push(crit("S5", title, "FAIL", `no runbook at ${runbookPath}`));
    } else {
      const covered = topics.filter((t) => t.re.test(text)).map((t) => t.key);
      const linked = readme.includes(runbookPath);
      const ok = covered.length >= 6 && linked;
      criteria.push(
        crit(
          "S5",
          title,
          ok ? "PASS" : "FAIL",
          ok
            ? `${runbookPath} covers ${covered.length}/7 topics, linked from README`
            : `${runbookPath} covers ${covered.length}/7 topics (${topics
                .map((t) => t.key)
                .filter((k) => !covered.includes(k))
                .join(", ")} missing)${linked ? "" : ", not linked from README"}`,
        ),
      );
    }
  }

  // S6 — Observability
  {
    const title = "Observability";
    const srcText = [
      ...walkFiles(path.join(ctx.dir, "playground")),
      ...walkFiles(path.join(ctx.dir, "projects")),
      ...walkFiles(path.join(ctx.dir, "src")),
    ]
      .filter((f) => /\.(ts|js|mjs|html)$/.test(f))
      .map((f) => readTextOrNull(f) ?? "")
      .join("\n");
    const staticOnly = declaration(ctx, "observability") === "static";
    if (staticOnly) {
      criteria.push(
        crit("S6", title, "PASS", "declared purely static app (service_declarations.observability = static)"),
      );
    } else {
      const problems: string[] = [];
      if (!/(\/health|healthcheck)/i.test(srcText)) problems.push("no health endpoint/check");
      if (!/(logger|logEvent|console\.log\(\s*JSON|pino|winston)/i.test(srcText))
        problems.push("no structured logging");
      if (!/(sentry|error[- ]?report|onerror|error handler)/i.test(srcText + readme))
        problems.push("no error-reporting path");
      criteria.push(
        crit(
          "S6",
          title,
          problems.length ? "FAIL" : "PASS",
          problems.length ? problems.join("; ") : "health endpoint, structured logs, error path present",
        ),
      );
    }
  }

  // S7 — Web-facing quality
  {
    const title = "Web-facing quality (a11y + i18n)";
    const problems: string[] = [];
    const a11yDecl = declaration(ctx, "a11y");
    const a11yFile = walkFiles(path.join(ctx.dir, "docs")).some((f) => /(a11y|accessibility)/i.test(path.basename(f)));
    if (!a11yDecl && !a11yFile)
      problems.push("no accessibility evidence (docs/reports/*a11y* or service_declarations.a11y)");
    const i18nDecl = declaration(ctx, "i18n");
    const i18nEvidence = /(i18n|intl|locale)/i.test(
      [
        ...appPackages(ctx).map((p) => readTextOrNull(p) ?? ""),
        ...walkFiles(path.join(ctx.dir, "playground")).map((f) => readTextOrNull(f) ?? ""),
      ].join("\n"),
    );
    if (!i18nDecl && !i18nEvidence) problems.push("no i18n handling or statement");
    criteria.push(
      crit(
        "S7",
        title,
        problems.length ? "FAIL" : "PASS",
        problems.length ? problems.join("; ") : "a11y evidence + i18n statement present",
      ),
    );
  }

  // S8 — Third-party/licensing
  {
    const title = "Third-party notices";
    const problems: string[] = [];
    const declared = declaration(ctx, "third_party");
    const file = [
      "THIRD_PARTY_NOTICES.md",
      "THIRD-PARTY-NOTICES.md",
      "NOTICE",
      path.join("docs", "third-party-notices.md"),
    ].find((f) => fs.existsSync(path.join(ctx.dir, f)));
    const pkgs = appPackages(ctx);
    const allLicensed =
      pkgs.length > 0 &&
      pkgs.every((p) => {
        try {
          return Boolean((JSON.parse(readTextOrNull(p) ?? "{}") as { license?: string }).license);
        } catch {
          return false;
        }
      });
    if (!declared && !file && !allLicensed)
      problems.push("no third-party notices / NOTICE file and app package.json files declare no license");
    criteria.push(
      crit(
        "S8",
        title,
        problems.length ? "FAIL" : "PASS",
        problems.length
          ? problems.join("; ")
          : file
            ? `${file} present`
            : declared
              ? `declared: ${declared}`
              : "app package license fields present",
      ),
    );
  }

  return { bearing: true, markers: detected.markers, criteria };
}

function existsAny(dir: string, rels: string[]): boolean {
  return rels.some((r) => fs.existsSync(path.join(dir, r)));
}

// ─────────────────────────────────────────────────────────────────────────────
// Workspace service readiness (W1-W8)
// ─────────────────────────────────────────────────────────────────────────────

interface ServiceContext {
  name: string;
  dir: string;
  declarations: Record<string, unknown>;
}

function evalWorkspaceService(ctx: ServiceContext): Criterion[] {
  const out: Criterion[] = [];
  const ci = [readTextOrNull(path.join(WORKSPACE_ROOT, ".github", "workflows", "test.yml")) ?? ""].join("\n");
  const readme = readTextOrNull(path.join(ctx.dir, "README.md")) ?? "";
  const agentsMd = readTextOrNull(path.join(ctx.dir, "AGENTS.md")) ?? "";
  const docsText = walkFiles(path.join(ctx.dir, "docs"))
    .map((f) => readTextOrNull(f) ?? "")
    .join("\n");
  const allServiceText = [readme, agentsMd, docsText].join("\n");
  const svcRel = path.relative(WORKSPACE_ROOT, ctx.dir).replace(/\\/g, "/");
  const decl = (k: string): string | null => {
    const v = ctx.declarations[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "object" && v !== null) {
      const r = (v as Record<string, unknown>).reason ?? (v as Record<string, unknown>).evidence;
      if (typeof r === "string" && r.trim()) return r.trim();
    }
    return null;
  };

  // W1
  {
    const problems: string[] = [];
    const depAudit = /dependency-audit\.ts/.test(ci) && ci.includes(svcRel);
    if (!depAudit && !decl("ci_dependency_audit"))
      problems.push(`CI dependency-audit leg does not name ${svcRel} and no declaration`);
    const envSample = existsAny(ctx.dir, ["docker/.env.sample", ".env.sample"]);
    const secretDoc = /(security model|configuration \(environment\)|credentials)/i.test(readme);
    if (!envSample || !secretDoc)
      problems.push("secret handling not documented (.env.sample + security/config section)");
    const authFile = walkFiles(path.join(ctx.dir, "src")).some((f) => /auth/i.test(path.basename(f)));
    const authDoc = /(accounts & sign-in|sign[- ]?in|session|login)/i.test(readme);
    if (authFile && !authDoc) problems.push("auth code present but the auth model is undocumented");
    const dockerfile = readTextOrNull(path.join(ctx.dir, "docker", "Dockerfile")) ?? "";
    // Only the FINAL stage matters for the runtime identity: build stages
    // legitimately run as root to install packages.
    const stages = dockerfile.split(/^FROM\s+/m);
    const finalStage = stages[stages.length - 1] ?? "";
    const finalUsers = [...finalStage.matchAll(/^USER\s+(\S+)/gm)].map((m) => m[1]);
    const effectiveUser = finalUsers[finalUsers.length - 1];
    const nonRoot =
      effectiveUser !== undefined && effectiveUser !== "root" && effectiveUser !== "0" && effectiveUser !== "0:0";
    if (!nonRoot) problems.push("final container stage does not run as a non-root USER");
    const secretDefaults = [
      ...dockerfile.matchAll(/^(?:ARG|ENV)\s+([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*)(?:=(\S+))?/gm),
    ]
      .filter((m) => m[2] && !/^\$/.test(m[2]) && !/^(x|placeholder|changeme|ci-stub)$/i.test(m[2]))
      .map((m) => m[1]);
    if (secretDefaults.length) problems.push(`Dockerfile carries credential defaults: ${secretDefaults.join(", ")}`);
    out.push(
      crit(
        "W1",
        "Workspace service security",
        problems.length ? "FAIL" : "PASS",
        problems.length
          ? problems.join("; ")
          : "CI audit leg, secret handling doc, auth doc, non-root USER, no credential defaults",
      ),
    );
  }

  // W2
  {
    const problems: string[] = [];
    const buildJob =
      /co-workspace service typecheck \+ compose validation/.test(ci) ||
      (ci.includes(svcRel) && /bun run typecheck/.test(ci) && /compose/.test(ci)) ||
      Boolean(decl("ci_build"));
    if (!buildJob) problems.push("no CI build/typecheck + compose validation job naming the service");
    if (!/##\s*Docker deployment/i.test(readme)) problems.push("no documented deploy procedure");
    if (
      !/rollback|roll back|revert/i.test(
        allServiceText + (readTextOrNull(path.join(ctx.dir, "docker", "rebuild.sh")) ?? ""),
      )
    )
      problems.push("no documented rollback");
    const driftWf = readTextOrNull(path.join(WORKSPACE_ROOT, ".github", "workflows", "cli-version-drift.yml"));
    if (!driftWf || !driftWf.includes("services/")) {
      if (!decl("pin_strategy")) problems.push("pin strategy not tracked by a CLI drift workflow naming the service");
    }
    out.push(
      crit(
        "W2",
        "Workspace service CI/CD",
        problems.length ? "FAIL" : "PASS",
        problems.length
          ? problems.join("; ")
          : "CI build/compose job, deploy + rollback docs, pin drift workflow present",
      ),
    );
  }

  // W3
  {
    const problems: string[] = [];
    const storeDoc = /(sqlite|\.db\b|data\/)/i.test(allServiceText) || Boolean(decl("data_store"));
    if (!storeDoc) problems.push("data store and location undocumented");
    const backupPolicy =
      (/backup/i.test(allServiceText) && /(retention|keep\s+\d+|prune|daily|weekly)/i.test(allServiceText)) ||
      Boolean(decl("backup_policy"));
    if (!backupPolicy) problems.push("no automated backup procedure with a retention policy");
    const restoreTest =
      /(restore test|restore verified|restored from|tested restore)/i.test(allServiceText) ||
      Boolean(decl("restore_test"));
    if (!restoreTest) problems.push("no recorded restore test");
    out.push(
      crit(
        "W3",
        "Workspace service backup & recovery",
        problems.length ? "FAIL" : "PASS",
        problems.length ? problems.join("; ") : "store documented, retention-backed backup, restore test recorded",
      ),
    );
  }

  // W4
  {
    const guide =
      decl("user_manual") ??
      ["docs/user-guide.md", "docs/user-manual.md", "docs/using-the-ui.md"].find((f) =>
        fs.existsSync(path.join(ctx.dir, f)),
      ) ??
      null;
    out.push(
      crit(
        "W4",
        "Workspace service user manual",
        guide ? "PASS" : "FAIL",
        guide ? `${guide} present` : "no non-developer end-user guide under the service docs/",
      ),
    );
  }

  // W5
  {
    const runbook =
      decl("runbook") ??
      ["docs/operations.md", "docs/runbook.md", "docs/operator-runbook.md"].find((f) =>
        fs.existsSync(path.join(ctx.dir, f)),
      ) ??
      null;
    if (!runbook) {
      out.push(crit("W5", "Workspace service operator runbook", "FAIL", "no operator runbook under the service docs/"));
    } else {
      const text = readTextOrNull(path.join(ctx.dir, runbook)) ?? "";
      const topics = [
        /deploy/i,
        /(rotation|credential)/i,
        /backup/i,
        /restore/i,
        /upgrade/i,
        /(incident|escalat)/i,
        /(limitation|known issue)/i,
      ];
      const covered = topics.filter((r) => r.test(text)).length;
      const linked = readme.includes(runbook);
      const ok = covered >= 6 && linked;
      out.push(
        crit(
          "W5",
          "Workspace service operator runbook",
          ok ? "PASS" : "FAIL",
          ok
            ? `${runbook}: ${covered}/7 topics, linked from README`
            : `${runbook}: ${covered}/7 topics${linked ? "" : ", not linked from README"}`,
        ),
      );
    }
  }

  // W6
  {
    const problems: string[] = [];
    const srcText = walkFiles(path.join(ctx.dir, "src"))
      .filter((f) => /\.(ts|js|mjs)$/.test(f))
      .map((f) => readTextOrNull(f) ?? "")
      .join("\n");
    const compose = readTextOrNull(path.join(ctx.dir, "docker", "docker-compose.yml")) ?? "";
    if (!/\/health/.test(srcText) && !/healthcheck/.test(compose)) problems.push("no health endpoint or healthcheck");
    if (!/(logger|logEvent|console\.log\(\s*JSON|pino|winston|structured)/i.test(srcText))
      problems.push("no structured logging");
    if (!/(compose logs|docker logs|where logs|log file)/i.test(allServiceText) && !decl("log_access"))
      problems.push("no documented way to see failures/logs");
    out.push(
      crit(
        "W6",
        "Workspace service observability",
        problems.length ? "FAIL" : "PASS",
        problems.length ? problems.join("; ") : "health endpoint + healthcheck, structured logs, documented log access",
      ),
    );
  }

  // W7
  {
    const problems: string[] = [];
    const declared = decl("data_handling");
    if (!declared) {
      if (!/(personal data|pii|customer data|tenant data)/i.test(allServiceText))
        problems.push("no statement of the data classes the store holds");
      if (!/retention/i.test(allServiceText)) problems.push("no retention policy");
      if (!/(deletion|delete path|data deletion|right to erasure)/i.test(allServiceText))
        problems.push("no deletion path");
    }
    out.push(
      crit(
        "W7",
        "Workspace service data handling",
        problems.length ? "FAIL" : "PASS",
        problems.length
          ? problems.join("; ")
          : declared
            ? `declared: ${declared}`
            : "data classes, retention and deletion path documented",
      ),
    );
  }

  // W8
  {
    const problems: string[] = [];
    const migrations = walkFiles(path.join(ctx.dir, "src")).find((f) => /migrat/i.test(path.basename(f)));
    const versioned = migrations
      ? /user_version|schema_version|migration/i.test(readTextOrNull(migrations) ?? "")
      : false;
    if (!versioned) problems.push("no schema versioning in code");
    if (!/(upgrade|migrate)/i.test(allServiceText)) problems.push("store upgrade procedure undocumented");
    if (!/(rollback|downgrade|restore)/i.test(allServiceText)) problems.push("store rollback procedure undocumented");
    out.push(
      crit(
        "W8",
        "Workspace service migrations",
        problems.length ? "FAIL" : "PASS",
        problems.length
          ? problems.join("; ")
          : `versioned migrations (${migrations ? path.relative(ctx.dir, migrations) : "?"}) + upgrade/rollback documented`,
      ),
    );
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
/** Verdict for a variant with no template: a self-declared project variant, not a path error. */
export function notATemplateEvidence(variant: string): string {
  return `not-a-template: no templates/${variant} (self-declared project variant; see T-20261207-022)`;
}

/** Variant name a directory declares (variant.json name, else template-version.txt). */
export function declaredVariantName(dir: string): string | null {
  const tv = readTextOrNull(path.join(dir, "template-version.txt"));
  if (tv) {
    const m = tv.match(/^variant=(.+)$/m);
    if (m && m[1].trim()) return m[1].trim();
  }
  const vj = readTextOrNull(path.join(dir, "variant.json"));
  if (vj) {
    try {
      const parsed = JSON.parse(vj) as { name?: string };
      if (typeof parsed.name === "string" && parsed.name.trim()) return parsed.name.trim();
    } catch {
      /* unparseable — no declaration */
    }
  }
  return null;
}

/** A template-less name (e.g. an unpromoted Phase A project variant) is a SKIP, never a FAIL. */
export function notATemplateReport(variant: string): ReadinessReport {
  const counts = { pass: 0, fail: 0, skip: 1, warn: 0 };
  return {
    schemaVersion: READINESS_SCHEMA_VERSION,
    tool: `validate-variant-readiness.ts@${SCRIPT_VERSION}`,
    scope: "variant",
    name: variant,
    status: "not-a-template",
    profile: "structural",
    generatedAt: new Date().toISOString(),
    serviceBearing: false,
    counts,
    verdict: "SKIP",
    criteria: [crit("DETECT", "Template presence", "SKIP", notATemplateEvidence(variant))],
  };
}

/** Summary grouped by status class (stable gates; every other status is report-only). */
export function summarizeByStatus(reports: ReadinessReport[]): {
  stable: { count: number; pass: number; fail: number; skip: number; warn: number; notReady: string[] };
  nonStable: { count: number; pass: number; fail: number; skip: number; warn: number };
} {
  const sum = (rs: ReadinessReport[]) => ({
    pass: rs.reduce((n, r) => n + r.counts.pass, 0),
    fail: rs.reduce((n, r) => n + r.counts.fail, 0),
    skip: rs.reduce((n, r) => n + r.counts.skip, 0),
    warn: rs.reduce((n, r) => n + (r.counts.warn ?? 0), 0),
  });
  const stable = reports.filter((r) => r.status === "stable");
  const nonStable = reports.filter((r) => r.status !== "stable");
  return {
    stable: {
      count: stable.length,
      ...sum(stable),
      notReady: stable.filter((r) => r.counts.fail > 0).map((r) => r.name),
    },
    nonStable: { count: nonStable.length, ...sum(nonStable) },
  };
}

// Structural checks (v1.x VRG — unchanged semantics)
// ─────────────────────────────────────────────────────────────────────────────

interface StructuralFinding {
  severity: "error" | "warn";
  code: string;
  message: string;
}

function structuralFindings(variantDir: string): StructuralFinding[] {
  const findings: StructuralFinding[] = [];
  const err = (code: string, message: string) => findings.push({ severity: "error", code, message });
  const warn = (code: string, message: string) => findings.push({ severity: "warn", code, message });

  const variantJsonPath = path.join(variantDir, "variant.json");
  if (!fs.existsSync(variantJsonPath)) {
    // POSIX-normalized so the message is identical on Windows and POSIX (pinned by test).
    err(
      "variant-json-missing",
      `${path.relative(WORKSPACE_ROOT, variantDir).replace(/\\/g, "/")}/variant.json is missing`,
    );
    return findings;
  }
  let vj: Record<string, unknown>;
  try {
    vj = JSON.parse(fs.readFileSync(variantJsonPath, "utf-8")) as Record<string, unknown>;
  } catch (e) {
    err("variant-json-parse", `variant.json is not valid JSON: ${(e as Error).message}`);
    return findings;
  }

  const missingFields = ["name", "description", "status"].filter((k) => !vj[k]);
  if (missingFields.length)
    err("variant-json-fields", `variant.json missing required field(s): ${missingFields.join(", ")}`);
  if (typeof vj.status === "string" && !VALID_STATUS.includes(vj.status)) {
    err("variant-status", `variant.json status "${vj.status}" is invalid (allowed: ${VALID_STATUS.join(", ")})`);
  }

  const hold = vj.promotionHold as { hold?: boolean; reason?: string } | undefined;
  if (hold && hold.hold === true) {
    err(
      "promotion-hold",
      `promotion is ON HOLD by the project owner — explicit user permission is required before promoting${hold.reason ? `: ${hold.reason}` : ""}`,
    );
  }

  if (vj.consumption !== undefined) {
    if (vj.consumption !== ADOPTION_ONLY) {
      err(
        "variant-consumption",
        `variant.json consumption "${String(vj.consumption)}" is invalid — the only recognized value is "${ADOPTION_ONLY}" (absent key = scaffoldable default)`,
      );
    } else if (vj.syncDetection !== undefined) {
      err(
        "variant-consumption-syncdetection",
        "adoption-only variant must NOT declare a syncDetection block — automatic backport detection is out of scope for adoption variants",
      );
    }
  }

  const agents = Array.isArray(vj.agents) ? (vj.agents as Array<{ name?: string; file?: string }>) : [];
  if (!Array.isArray(vj.agents)) warn("agents-missing", "variant.json has no agents array");
  for (const a of agents) {
    if (!a.file) {
      err("agent-file-missing", `agent "${a.name ?? "?"}" has no file field`);
      continue;
    }
    if (!fs.existsSync(path.join(variantDir, a.file)))
      err("agent-file-unresolved", `agent "${a.name ?? "?"}" file does not resolve: ${a.file}`);
  }
  const skills = Array.isArray(vj.skills) ? (vj.skills as Array<{ name?: string; file?: string }>) : [];
  for (const s of skills) {
    if (!s.file) {
      err("skill-file-missing", `skill "${s.name ?? "?"}" has no file field`);
      continue;
    }
    if (!fs.existsSync(path.join(variantDir, s.file)))
      err("skill-file-unresolved", `skill "${s.name ?? "?"}" file does not resolve: ${s.file}`);
  }

  if (typeof vj.promotionChecklist === "string" && !fs.existsSync(path.join(variantDir, vj.promotionChecklist))) {
    warn(
      "promotion-checklist-ref",
      `variant.json promotionChecklist references missing file: ${vj.promotionChecklist}`,
    );
  }

  if (!fs.existsSync(path.join(variantDir, "PROMOTION_CHECKLIST.md")))
    err("promotion-checklist-missing", "PROMOTION_CHECKLIST.md is required for a valid variant");
  if (!fs.existsSync(path.join(variantDir, "README.md")))
    err("readme-missing", "README.md is required for a valid variant");
  const agentsMdPath = path.join(variantDir, "AGENTS.md");
  if (!fs.existsSync(agentsMdPath)) {
    err("agents-md-missing", "AGENTS.md is required for a valid variant");
  } else {
    const content = fs.readFileSync(agentsMdPath, "utf-8");
    if (content.trim().length < 50) err("agents-md-empty", "AGENTS.md appears to be an empty stub");
    else if (!/<!--\s*VARIANT-AGENTS-START\s*-->/.test(content))
      warn(
        "agents-md-markers",
        "AGENTS.md is missing VARIANT-* injection markers (regenerate with scripts/regenerate-agents-md.ts)",
      );
  }

  const countriesDir = path.join(variantDir, "docs", "countries");
  if (fs.existsSync(countriesDir)) {
    const profiles = fs
      .readdirSync(countriesDir)
      .filter((f) => f.endsWith(".md") && f !== "ACTIVE.md" && !f.startsWith("_"));
    const cc = vj.country_config as
      | { profiles_dir?: string; supported?: string[]; default?: string | null }
      | undefined;
    if (!cc) {
      err(
        "country-config-missing",
        `docs/countries has ${profiles.length} profile(s) but variant.json country_config is missing`,
      );
    } else {
      if (!cc.profiles_dir) warn("country-config-profiles_dir", "country_config.profiles_dir is missing");
      if (!Array.isArray(cc.supported) || cc.supported.length === 0)
        err("country-config-supported", "country_config.supported is empty");
      else {
        const missingProfiles = profiles.map((p) => p.replace(".md", "")).filter((p) => !cc.supported!.includes(p));
        if (missingProfiles.length)
          err("country-config-mismatch", `country_config.supported missing profile(s): ${missingProfiles.join(", ")}`);
      }
      // ADR-0057 (:35) and ADR-0091 D2: the region-neutral default MUST stay
      // null. A non-null (or absent) default hardcodes a target jurisdiction, so
      // only that state warns — a null default is compliant and silent.
      if (cc.default === undefined) {
        warn(
          "country-config-default",
          "country_config.default is missing — declare it explicitly as null; ADR-0057 and ADR-0091 D2 require the region-neutral default to stay null",
        );
      } else if (cc.default !== null) {
        warn(
          "country-config-default",
          `country_config.default is "${String(cc.default)}" — ADR-0057 and ADR-0091 D2 require the region-neutral default to stay null (null = no hardcoded target jurisdiction)`,
        );
      }
    }
  }

  const agentsDir = path.join(variantDir, "agents");
  if (fs.existsSync(agentsDir)) {
    // Top-level roster only — the same rule as validate-templates'
    // findUndeclaredAgents (B-03a, T-20260912-014): variant.json agents[] lists
    // flat agents/<name>.md entries; the nested agents/_shared/** and
    // agents/domains/** trees are cross-cutting/indexed specialists governed by
    // AGENTS.md (documented in templates/co-safety/agents/README.md), not roster
    // entries. A recursive walk here false-flagged co-safety's intentional shape.
    const declaredNames = new Set(agents.map((a) => (a.name ?? "").toLowerCase()));
    const declaredFiles = new Set(agents.map((a) => (a.file ?? "").replace(/\\/g, "/").toLowerCase()));
    const orphans = fs
      .readdirSync(agentsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith(".md") && !/^README(_ko)?\.md$/.test(e.name))
      .map((e) => e.name)
      .filter(
        (f) =>
          !declaredNames.has(f.replace(/\.md$/, "").toLowerCase()) && !declaredFiles.has(`agents/${f}`.toLowerCase()),
      );
    if (orphans.length)
      warn(
        "agent-orphans",
        `top-level agent file(s) on disk not declared in variant.json: ${orphans.join(", ")} (nested _shared/ and domains/ trees are exempt — indexed via AGENTS.md)`,
      );
  }

  return findings;
}

// ─────────────────────────────────────────────────────────────────────────────
// Assembly
// ─────────────────────────────────────────────────────────────────────────────

/** Names of service directories under a services/ root (empty array = SKIP). */
export function listServiceDirNames(servicesDir: string): string[] {
  if (!isDir(servicesDir)) return [];
  return fs
    .readdirSync(servicesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

function variantContextFor(
  variantDir: string,
  opts: { deep: boolean; fleetRoot: string | null; lifecycleRoot?: string },
): VariantContext {
  const name = path.basename(variantDir);
  const manifest = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(variantDir, "variant.json"), "utf-8")) as Record<string, unknown>;
    } catch {
      return {} as Record<string, unknown>;
    }
  })();
  const declarations =
    (manifest.service_declarations as Record<string, unknown>) ??
    (manifest.readiness_declarations as Record<string, unknown>) ??
    {};
  return {
    name,
    dir: variantDir,
    manifest,
    status: typeof manifest.status === "string" ? manifest.status : "unknown",
    adoptionOnly: manifest.consumption === ADOPTION_ONLY,
    deep: opts.deep,
    fleetRoot: opts.fleetRoot,
    project: findRepresentativeProject(opts.fleetRoot, name),
    declarations,
    lifecycleRoot: opts.lifecycleRoot ?? path.join(WORKSPACE_ROOT, "docs", "lifecycle"),
  };
}

/**
 * The filesystem-only criteria (no subprocess). Exported so the fixture tests can
 * pin criterion evaluation without spawning the real gate scripts. Used by
 * buildVariantReport for the same rows — one definition.
 */
export function evaluateLocalCriteria(
  variantDir: string,
  opts: { deep?: boolean; fleetRoot?: string | null; lifecycleRoot?: string } = {},
): Criterion[] {
  const ctx = variantContextFor(variantDir, {
    deep: opts.deep ?? false,
    fleetRoot: opts.fleetRoot ?? null,
    lifecycleRoot: opts.lifecycleRoot,
  });
  const criteria = [
    evaluateR1(ctx),
    evaluateR6(ctx),
    evaluateR8(ctx),
    evaluateR10(ctx),
    evaluateR11(ctx),
    evaluateR12(ctx),
    evaluateR13(ctx),
  ];
  const svc = evaluateServiceSection(ctx);
  criteria.push(...svc.criteria);
  return criteria;
}

export function buildVariantReport(
  variantDir: string,
  opts: { deep: boolean; readiness: boolean; fleetRoot: string | null },
): {
  report: ReadinessReport;
  structural: StructuralFinding[];
} {
  const ctx = variantContextFor(variantDir, { deep: opts.deep, fleetRoot: opts.fleetRoot });
  const { name, manifest, status, adoptionOnly } = ctx;

  const structural = structuralFindings(variantDir);

  let criteria: Criterion[] = [];
  let serviceBearing = false;
  if (opts.readiness) {
    if (adoptionOnly) {
      criteria = [
        crit("R1", "Targetable by new-project", "SKIP", "adoption-only variant — no scaffold path by design"),
        crit(
          "R-ALL",
          "Operational readiness criteria",
          "SKIP",
          "adoption-only variant: readiness gate not applicable (adopt-project path)",
        ),
      ];
    } else {
      criteria = [
        evaluateR1(ctx),
        evaluateR2(ctx),
        evaluateR3(ctx),
        evaluateR4(ctx),
        evaluateR5(ctx),
        evaluateR6(ctx),
        evaluateR7(ctx),
        evaluateR8(ctx),
        evaluateR9(ctx),
        evaluateR10(ctx),
        evaluateR11(ctx),
        evaluateR12(ctx),
        evaluateR13(ctx),
      ];
      const svc = evaluateServiceSection(ctx);
      serviceBearing = svc.bearing;
      criteria.push(...svc.criteria);
    }
  }

  const counts = countCriteria(criteria);
  const report: ReadinessReport = {
    schemaVersion: READINESS_SCHEMA_VERSION,
    tool: `validate-variant-readiness.ts@${SCRIPT_VERSION}`,
    scope: "variant",
    name,
    status,
    profile: opts.deep ? "deep" : opts.readiness ? "readiness" : "structural",
    generatedAt: new Date().toISOString(),
    templateHash: templateContentHash(variantDir),
    serviceBearing,
    counts,
    verdict: verdictFor({ adoptionOnly, counts }),
    criteria,
  };
  return { report, structural };
}

export function buildWorkspaceServiceReport(serviceDir: string): ReadinessReport {
  const name = path.basename(serviceDir);
  const declarationsPath = path.join(serviceDir, "readiness-declarations.json");
  let declarations: Record<string, unknown> = {};
  if (fs.existsSync(declarationsPath)) {
    try {
      declarations = JSON.parse(fs.readFileSync(declarationsPath, "utf-8")) as Record<string, unknown>;
    } catch {
      declarations = {};
    }
  }
  const criteria = evalWorkspaceService({ name, dir: serviceDir, declarations });
  const counts = countCriteria(criteria);
  return {
    schemaVersion: READINESS_SCHEMA_VERSION,
    tool: `validate-variant-readiness.ts@${SCRIPT_VERSION}`,
    scope: "workspace-service",
    name,
    status: "service",
    profile: "readiness",
    generatedAt: new Date().toISOString(),
    serviceBearing: true,
    counts,
    verdict: counts.fail > 0 ? "NOT-READY" : "READY",
    criteria,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI
// ─────────────────────────────────────────────────────────────────────────────

function writeReport(report: ReadinessReport): string {
  fs.mkdirSync(READINESS_DIR, { recursive: true });
  const file = path.join(
    READINESS_DIR,
    `${report.scope === "workspace-service" ? "workspace-service-" : ""}${report.name}.json`,
  );
  fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, "utf-8");
  return file;
}

function printReport(
  report: ReadinessReport,
  structural: StructuralFinding[],
  opts: { requireReady?: boolean } = {},
): void {
  const label =
    report.scope === "workspace-service"
      ? `workspace service ${report.name}`
      : `${report.name} (status: ${report.status})`;
  console.log(
    `\n${CYAN}=== ${report.scope === "workspace-service" ? "Workspace Service" : "Stable Operational"} Readiness: ${label} ===${RESET}`,
  );
  if (structural.length) {
    for (const f of structural) {
      const head = f.severity === "error" ? `${RED}[ERROR]${RESET}` : `${YELLOW}[WARN ]${RESET}`;
      console.log(`${head} ${f.code}: ${f.message}`);
    }
  }
  for (const c of report.criteria) {
    const color = c.status === "PASS" ? GREEN : c.status === "FAIL" ? RED : YELLOW;
    console.log(`  ${color}${c.status.padEnd(4)}${RESET} ${c.id.padEnd(8)} ${c.title} — ${DIM}${c.evidence}${RESET}`);
  }
  const { pass, fail, skip, warn } = report.counts;
  const color = fail > 0 ? RED : GREEN;
  const warnLabel = warn > 0 ? `  ${YELLOW}WARN ${warn}${RESET}` : "";
  console.log(
    `\n  ${color}PASS ${pass}  FAIL ${fail}  SKIP ${skip}${RESET}${warnLabel} → ${color}${report.verdict}${RESET}` +
      (report.scope === "variant" && report.status !== "stable"
        ? opts.requireReady
          ? ` ${YELLOW}(--require-ready: promotion intent — a FAIL exits non-zero despite status ${report.status})${RESET}`
          : ` ${YELLOW}(report-only — status ${report.status} does not gate)${RESET}`
        : ""),
  );
}

function usage(): never {
  console.error(
    `${RED}Usage:${RESET}
  bun scripts/validate-variant-readiness.ts --variant <name> [--readiness] [--deep] [--json] [--record] [--require-ready]
  bun scripts/validate-variant-readiness.ts --dir <path> [--json]
  bun scripts/validate-variant-readiness.ts --all [--readiness] [--deep] [--json]
  bun scripts/validate-variant-readiness.ts --workspace-service [<name>|--all] [--json] [--record]`,
  );
  process.exit(2);
}

function main(argv: string[]): number {
  const getArg = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i !== -1 && i + 1 < argv.length && !argv[i + 1].startsWith("--") ? argv[i + 1] : undefined;
  };
  const has = (flag: string) => argv.includes(flag);
  const JSON_OUT = has("--json");
  const RECORD = has("--record");
  const DEEP = has("--deep");
  const REQUIRE_READY = has("--require-ready");
  const ALL = has("--all");
  const variantArg = getArg("--variant");
  const dirArg = getArg("--dir");
  const wsIdx = argv.indexOf("--workspace-service");
  const wsMode = wsIdx !== -1;
  const wsName = wsMode && argv[wsIdx + 1] && !argv[wsIdx + 1].startsWith("--") ? argv[wsIdx + 1] : undefined;
  const READINESS = has("--readiness") || DEEP || ALL || REQUIRE_READY;

  const fleetRoot = resolveFleetRoot(WORKSPACE_ROOT);
  const workspaceFindings = findOrphanVariantClaims(fleetRoot);

  // ---- workspace service mode ----
  if (wsMode) {
    const services = isDir(SERVICES_DIR)
      ? fs
          .readdirSync(SERVICES_DIR, { withFileTypes: true })
          .filter((e) => e.isDirectory())
          .map((e) => e.name)
          .sort()
      : [];
    const targets = wsName ? [wsName] : services;
    const reports: ReadinessReport[] = [];
    for (const s of targets) {
      const dir = path.join(SERVICES_DIR, s);
      if (!isDir(dir)) {
        console.error(`${RED}Unknown workspace service: ${s}${RESET}`);
        return 2;
      }
      const report = buildWorkspaceServiceReport(dir);
      report.workspaceFindings = workspaceFindings;
      if (RECORD) writeReport(report);
      reports.push(report);
    }
    if (JSON_OUT) {
      console.log(JSON.stringify({ scope: "workspace-service", reports, workspaceFindings }, null, 2));
    } else if (reports.length === 0) {
      console.log(`${YELLOW}No workspace services under services/ — section SKIP.${RESET}`);
    } else {
      for (const r of reports) printReport(r, []);
      console.log(
        `${YELLOW}Report-only at the workspace root: a FAIL here is WARN, not a /sync gate. ` +
          `Promote to a hard gate once services/* reaches 0 FAIL (design 2026-12-07-stable-operational-readiness §Scope C).${RESET}`,
      );
    }
    if (!JSON_OUT && workspaceFindings.length) {
      console.log(`\n${YELLOW}Workspace integrity findings (reported, not gated):${RESET}`);
      for (const f of workspaceFindings) console.log(`  ${YELLOW}-${RESET} ${f}`);
    }
    // Report-only: never a non-zero exit from the workspace service section.
    return 0;
  }

  // ---- template scope ----
  let targets: string[] = [];
  if (dirArg) {
    const variantDir = path.isAbsolute(dirArg) ? dirArg : path.join(WORKSPACE_ROOT, dirArg);
    if (!isDir(variantDir)) {
      console.error(`${RED}Not a directory: ${dirArg}${RESET}`);
      return 2;
    }
    // A project dir (L3 marker: template-version.txt) whose declared variant has no
    // template (an unpromoted Phase A prototype) is a SKIP with an accurate verdict —
    // never a path/parse error. A bare variant.json fixture is not a project.
    if (
      !variantDir.startsWith(TEMPLATES_DIR + path.sep) &&
      fs.existsSync(path.join(variantDir, "template-version.txt"))
    ) {
      const declared = declaredVariantName(variantDir);
      if (declared && !isDir(path.join(TEMPLATES_DIR, declared))) {
        const report = notATemplateReport(declared);
        if (JSON_OUT) console.log(JSON.stringify(report, null, 2));
        else printReport(report, []);
        return 0;
      }
    }
    targets = [variantDir];
  } else if (variantArg) {
    const variantDir = path.join(TEMPLATES_DIR, variantArg);
    if (!isDir(variantDir)) {
      const report = notATemplateReport(variantArg);
      if (JSON_OUT) console.log(JSON.stringify(report, null, 2));
      else printReport(report, []);
      return 0;
    }
    targets = [variantDir];
  } else if (ALL) {
    targets = listVariantDirs().map((v) => path.join(TEMPLATES_DIR, v));
  } else {
    usage();
  }

  const results: Array<{ report: ReadinessReport; structural: StructuralFinding[] }> = [];
  for (const t of targets) results.push(buildVariantReport(t, { deep: DEEP, readiness: READINESS, fleetRoot }));

  const gatedFailures: string[] = [];
  for (const { report, structural } of results) {
    const structuralErrors = structural.filter((f) => f.severity === "error");
    const isGated = report.status === "stable" || REQUIRE_READY;
    const hasFail = report.counts.fail > 0 || structuralErrors.length > 0;
    if (isGated && hasFail) gatedFailures.push(report.name);
    if (RECORD && !ALL) {
      report.workspaceFindings = workspaceFindings;
      const file = writeReport(report);
      if (!JSON_OUT) console.log(`${DIM}recorded: ${path.relative(WORKSPACE_ROOT, file)}${RESET}`);
    }
  }

  if (JSON_OUT) {
    // Backward-compatible shape for the v1.x structural single-target contract
    // (new-project preflight consumers and tests/unit/variant-consumption.test.ts
    // read { variant, ready, errors, warnings, findings }).
    if (!READINESS && targets.length === 1) {
      const { report, structural } = results[0];
      const errors = structural.filter((f) => f.severity === "error");
      const warns = structural.filter((f) => f.severity === "warn");
      console.log(
        JSON.stringify(
          {
            variant: report.name,
            ready: errors.length === 0,
            errors: errors.length,
            warnings: warns.length,
            findings: structural,
          },
          null,
          2,
        ),
      );
      return errors.length > 0 ? 1 : 0;
    }
    console.log(
      JSON.stringify(
        {
          scope: "variant",
          profile: DEEP ? "deep" : READINESS ? "readiness" : "structural",
          reports: results.map((r) => ({ ...r.report, structuralFindings: r.structural })),
          workspaceFindings,
          gatedFailures,
          summary: summarizeByStatus(results.map((r) => r.report)),
        },
        null,
        2,
      ),
    );
  } else if (ALL) {
    console.log(`\n${CYAN}=== Stable Operational Readiness — all templates ===${RESET}`);
    console.log(
      `${DIM}GATE: a status=stable template FAIL blocks promotion. beta/draft/planned/deprecated FAILs are reported for visibility only and never gate.${RESET}\n`,
    );
    const header = `${"template".padEnd(14)} ${"status".padEnd(11)} ${"service".padEnd(8)} ${"PASS".padStart(4)} ${"FAIL".padStart(4)} ${"SKIP".padStart(4)} ${"WARN".padStart(4)}  verdict`;
    console.log(header);
    console.log("-".repeat(header.length));
    for (const { report } of results) {
      const verdict =
        report.status === "stable"
          ? report.verdict
          : report.counts.fail > 0
            ? "NOT-READY (report-only)"
            : report.verdict;
      console.log(
        `${report.name.padEnd(14)} ${report.status.padEnd(11)} ${(report.serviceBearing ? "yes" : "no").padEnd(8)} ${String(report.counts.pass).padStart(4)} ${String(report.counts.fail).padStart(4)} ${String(report.counts.skip).padStart(4)} ${String(report.counts.warn ?? 0).padStart(4)}  ${report.counts.fail > 0 ? RED : GREEN}${verdict}${RESET}`,
      );
    }
    const summary = summarizeByStatus(results.map((r) => r.report));
    console.log(
      `\n${CYAN}stable (${summary.stable.count}):${RESET} PASS ${summary.stable.pass} · FAIL ${summary.stable.fail} · SKIP ${summary.stable.skip} · WARN ${summary.stable.warn} — ` +
        (summary.stable.fail > 0
          ? `${RED}${summary.stable.notReady.length} template(s) NOT-READY (gated)${RESET}`
          : `${GREEN}all READY${RESET}`),
    );
    console.log(
      `${CYAN}non-stable (${summary.nonStable.count}):${RESET} PASS ${summary.nonStable.pass} · FAIL ${summary.nonStable.fail} · SKIP ${summary.nonStable.skip} · WARN ${summary.nonStable.warn} — report-only (never gates)`,
    );
    if (workspaceFindings.length) {
      console.log(`\n${YELLOW}Workspace integrity findings (reported, not gated):${RESET}`);
      for (const f of workspaceFindings) console.log(`  ${YELLOW}-${RESET} ${f}`);
    }
  } else {
    for (const { report, structural } of results) printReport(report, structural, { requireReady: REQUIRE_READY });
    if (workspaceFindings.length) {
      console.log(`\n${YELLOW}Workspace integrity findings (reported, not gated):${RESET}`);
      for (const f of workspaceFindings) console.log(`  ${YELLOW}-${RESET} ${f}`);
    }
  }

  const structuralErrors = results.flatMap((r) => r.structural.filter((f) => f.severity === "error"));
  return gatedFailures.length > 0 || (results.length === 1 && !READINESS && structuralErrors.length > 0) ? 1 : 0;
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)));
}
