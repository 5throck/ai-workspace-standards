#!/usr/bin/env bun
// @version 1.2.0
// v1.2.0 (2026-12-26, same design): openDelegatedRows() for the upgrade notice.
// v1.1.0 (2026-12-26, design docs/designs/2026-12-26-ai-governance-legal-delegation-design.md):
// legal_domains rows are delegable; schema nonDelegableRows locks access_control_hitl;
// delegated rows require owner + reviewed_at (freshness applies); the summary counts
// reviewed/not_applicable/delegated rows; renderAssessmentSeed carries a variant
// template's delegated obligations, triggers and tier into the project seed.
// A delegated legal row must name, for every declared jurisdiction, the law or
// regulation and what the adopter has to check (`obligations`).
// v1.0.2 (2026-12-21, T-20261219-004): add pure deriveAssessmentSubjectFromRemote(remoteUrl, dirName) — canonical project assessment subject from the git origin URL (fallback directory name) for worktree-safe seeding.
// v1.0.1 (2026-12-19): biome formatting only — no behavior change.
// v1.0.0 (2026-12-19, design docs/designs/2026-12-19-ai-governance-and-audit-design.md):
// Pure schema-driven validator for AI governance & IT-audit assessments.
// The JSON Schema (`docs/standards/ai-governance/assessment.schema.json` at L0,
// `docs/ai-governance/assessment.schema.json` in projects) is the single source
// for legal-domain and IT-audit-control IDs, status enums and risk triggers.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";

export interface AiGovernanceSchema {
  legalDomains: readonly string[];
  itAuditControls: readonly string[];
  statuses: readonly string[];
  evidenceTypes: readonly string[];
  riskTriggers: { low: readonly string[]; medium: readonly string[]; high: readonly string[] };
  riskTierOrder: readonly string[];
  freshnessDays: Record<string, number>;
  jurisdictionsPattern: string;
  scopes: readonly string[];
  reviewerRoles: readonly string[];
  topLevelFields: readonly string[];
  industrySpecificDomain: string;
  delegableGroups: readonly string[];
  nonDelegableRows: readonly string[];
  rowFields: readonly string[];
  raw: Record<string, unknown>;
}

export interface AssessmentEvidence {
  type: string;
  value: string;
}

export interface LegalObligation {
  jurisdiction: string;
  instrument: string;
  adopter_check: string;
  verification: "verified" | "unverified";
  source?: string;
}

export interface AssessmentRow {
  status: string;
  owner?: string;
  reviewed_at?: string;
  evidence?: AssessmentEvidence[];
  rationale?: string;
  delegated_to?: string;
  obligations?: LegalObligation[];
}

export interface AiGovernanceAssessment {
  schema_version: number;
  scope: string;
  subject: string;
  jurisdictions: string[];
  risk_tier: string;
  risk_triggers: string[];
  updated_at: string;
  legal_domains: Record<string, AssessmentRow>;
  it_audit_controls: Record<string, AssessmentRow>;
  legal_review: {
    required: boolean;
    reviewer_role?: string;
    ref?: string;
    reviewed_at?: string;
  };
  notes?: string;
}

export interface AssessmentFinding {
  code: string;
  severity: "error" | "warn";
  field?: string;
  message: string;
}

export interface AssessmentValidationSummary {
  subject?: string;
  scope?: string;
  risk_tier?: string;
  risk_triggers?: string[];
  jurisdictions?: string[];
  resolvedRows: number;
  reviewedRows: number;
  notApplicableRows: number;
  /** Row ids delegated to the adopting project (also counted in resolvedRows). */
  delegatedRows: string[];
  /** Named laws/regulations on delegated legal rows, and how many are unverified. */
  legalReferences: number;
  unverifiedReferences: number;
  openRows: number;
  totalRows: number;
}

export interface AssessmentValidationResult {
  exists: boolean;
  valid: boolean;
  findings: AssessmentFinding[];
  summary: AssessmentValidationSummary;
}

export interface ValidateAssessmentOptions {
  root: string;
  schema?: AiGovernanceSchema;
  schemaPath?: string;
  now?: Date;
  asOf?: string;
  expectedScope?: string;
  expectedSubject?: string;
  allowDelegatedToProject?: boolean;
  gapSeverity?: "error" | "warn";
}

const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const DEFAULT_SCHEMA_CANDIDATES = [
  ["..", "..", "docs", "standards", "ai-governance", "assessment.schema.json"],
  ["..", "..", "docs", "ai-governance", "assessment.schema.json"],
];

function moduleDir(): string {
  return import.meta.dir;
}

/** Locate the schema in the L0 or delivered-project layout, or at an explicit path. */
export function resolveAssessmentSchemaPath(schemaPath?: string, root?: string): string {
  if (schemaPath) return schemaPath;
  const base = moduleDir();
  const candidates = DEFAULT_SCHEMA_CANDIDATES.map((p) => resolve(base, ...p));
  if (root) {
    candidates.push(resolve(root, "docs/standards/ai-governance/assessment.schema.json"));
    candidates.push(resolve(root, "docs/ai-governance/assessment.schema.json"));
  }
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error(`AI governance assessment schema not found (tried: ${candidates.join(", ")})`);
  return found;
}

/** Derive the helper's lookup tables from the JSON Schema SSOT. */
export function schemaFromObject(raw: Record<string, unknown>): AiGovernanceSchema {
  const props = (raw.properties ?? {}) as Record<string, Record<string, unknown>>;
  const legal = props.legal_domains ?? {};
  const audit = props.it_audit_controls ?? {};
  const row = (raw.$defs as Record<string, { properties?: Record<string, { enum?: unknown }> }> | undefined)
    ?.assessmentRow;
  const statuses = row?.properties?.status?.enum;
  const evidence = (raw.$defs as Record<string, { properties?: Record<string, { enum?: unknown }> }> | undefined)
    ?.evidence;
  const evidenceTypes = evidence?.properties?.type?.enum;
  const x = (raw["x-ai-governance"] ?? {}) as {
    riskTierOrder?: unknown;
    riskTriggers?: { high?: unknown; medium?: unknown };
    freshnessDays?: Record<string, unknown>;
  };
  const asStrings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  if (!Array.isArray(legal.required) || !Array.isArray(audit.required) || !Array.isArray(statuses)) {
    throw new Error("AI governance schema malformed: legal_domains/it_audit_controls/status enum missing");
  }
  const freshness: Record<string, number> = {};
  for (const [k, v] of Object.entries(x.freshnessDays ?? {})) {
    if (typeof v === "number") freshness[k] = v;
  }
  const scopes = asStrings(props.scope?.enum);
  const reviewerRoles = asStrings(
    (props.legal_review?.properties as Record<string, { enum?: unknown }> | undefined)?.reviewer_role?.enum,
  );
  const xgo = x as {
    riskTierOrder?: unknown;
    riskTriggers?: { high?: unknown; medium?: unknown };
    freshnessDays?: Record<string, unknown>;
    industrySpecificDomain?: unknown;
    delegableGroups?: unknown;
    nonDelegableRows?: unknown;
  };
  return {
    legalDomains: legal.required as string[],
    itAuditControls: audit.required as string[],
    statuses: statuses as string[],
    evidenceTypes: Array.isArray(evidenceTypes) ? (evidenceTypes as string[]) : ["path", "ref"],
    riskTriggers: {
      low: [],
      medium: asStrings(x.riskTriggers?.medium),
      high: asStrings(x.riskTriggers?.high),
    },
    riskTierOrder: asStrings(x.riskTierOrder).length ? asStrings(x.riskTierOrder) : ["low", "medium", "high"],
    freshnessDays: freshness,
    jurisdictionsPattern: String(
      (props.jurisdictions?.items as { pattern?: unknown } | undefined)?.pattern ?? "^[A-Z]{2}$",
    ),
    scopes: scopes.length ? scopes : ["workspace", "template", "project"],
    reviewerRoles: reviewerRoles.length ? reviewerRoles : ["counsel", "legal", "owner"],
    topLevelFields: Object.keys(props),
    industrySpecificDomain:
      typeof xgo.industrySpecificDomain === "string" ? xgo.industrySpecificDomain : "industry_specific",
    delegableGroups: asStrings(xgo.delegableGroups).length ? asStrings(xgo.delegableGroups) : ["it_audit_controls"],
    nonDelegableRows: asStrings(xgo.nonDelegableRows),
    rowFields: Object.keys(
      (raw.$defs as Record<string, { properties?: Record<string, unknown> }> | undefined)?.assessmentRow?.properties ??
        {},
    ),
    raw,
  };
}

export function loadAiGovernanceSchema(schemaPath?: string, root?: string): AiGovernanceSchema {
  const p = resolveAssessmentSchemaPath(schemaPath, root);
  const raw = JSON.parse(readFileSync(p, "utf8")) as Record<string, unknown>;
  return schemaFromObject(raw);
}

export function deriveRiskTier(triggers: readonly string[], schema: AiGovernanceSchema): "low" | "medium" | "high" {
  if (triggers.some((t) => schema.riskTriggers.high.includes(t))) return "high";
  if (triggers.some((t) => schema.riskTriggers.medium.includes(t))) return "medium";
  return "low";
}

function validDate(s: unknown): s is string {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  if (!Number.isFinite(d.getTime())) return false;
  return d.toISOString().slice(0, 10) === s;
}

export const isValidIsoDate = validDate;

function dateDays(from: string, to: string): number {
  return Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function evidenceValueResolves(root: string, value: string): boolean {
  if (isAbsolute(value)) return false;
  const abs = resolve(root, value);
  const rel = relative(root, abs);
  if (!rel || /^\.\.(?:[\\/]|$)/.test(rel) || isAbsolute(rel)) return false;
  if (!existsSync(abs)) return false;
  try {
    const realRoot = realpathSync(root);
    const realAbs = realpathSync(abs);
    const realRel = relative(realRoot, realAbs);
    if (!realRel || /^\.\.(?:[\\/]|$)/.test(realRel) || isAbsolute(realRel)) return false;
  } catch {
    return false;
  }
  return true;
}

function emptyValidationSummary(): AssessmentValidationSummary {
  return {
    resolvedRows: 0,
    reviewedRows: 0,
    notApplicableRows: 0,
    delegatedRows: [],
    legalReferences: 0,
    unverifiedReferences: 0,
    openRows: 0,
    totalRows: 0,
  };
}

const PLACEHOLDER_RE =
  /^(?:tbd|tba|todo|fixme|n\/?a|none|unknown|placeholder|x+|[.?*_-]+)$|\{\{|\}\}|<[^>]*>|\b(?:TBD|TODO|FIXME)\b|lorem ipsum/i;
const OBLIGATION_FIELDS = ["jurisdiction", "instrument", "adopter_check", "verification", "source"];
const OBLIGATION_LENGTHS = { instrument: [4, 200], adopter_check: [20, 400] } as const;

/** Validate one assessment object against the schema-derived rules. */
export function validateAssessment(data: unknown, opts: ValidateAssessmentOptions): AssessmentValidationResult {
  const schema = opts.schema ?? loadAiGovernanceSchema(opts.schemaPath, opts.root);
  const findings: AssessmentFinding[] = [];
  const err = (code: string, field: string, message: string) =>
    findings.push({ code, severity: "error", field, message });
  const gap = (code: string, field: string, message: string) =>
    findings.push({ code, severity: opts.gapSeverity ?? "error", field, message });
  const summary = emptyValidationSummary();

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    err("schema-invalid", "(root)", "assessment must be a JSON object");
    return { exists: true, valid: false, findings, summary };
  }
  const obj = data as Record<string, unknown>;
  if (obj.schema_version !== 1) err("schema-version", "schema_version", "schema_version must be 1");
  if (typeof obj.scope !== "string" || !schema.scopes.includes(obj.scope))
    err("schema-invalid", "scope", "scope must be workspace|template|project");
  if (typeof obj.subject !== "string" || !obj.subject.trim()) err("schema-invalid", "subject", "subject is required");
  if (opts.expectedScope && obj.scope !== opts.expectedScope)
    err("scope-mismatch", "scope", `expected scope '${opts.expectedScope}', got '${String(obj.scope)}'`);
  if (opts.expectedSubject && obj.subject !== opts.expectedSubject)
    err("subject-mismatch", "subject", `expected subject '${opts.expectedSubject}', got '${String(obj.subject)}'`);

  const jurisdictions = obj.jurisdictions;
  if (!Array.isArray(jurisdictions) || jurisdictions.length === 0) {
    err("schema-invalid", "jurisdictions", "jurisdictions must be a non-empty array");
  } else {
    const re = new RegExp(schema.jurisdictionsPattern);
    for (const j of jurisdictions)
      if (typeof j !== "string" || !re.test(j))
        err("schema-invalid", "jurisdictions", `invalid jurisdiction '${String(j)}'`);
  }
  const triggers = obj.risk_triggers;
  if (!Array.isArray(triggers)) {
    err("schema-invalid", "risk_triggers", "risk_triggers must be an array");
  } else {
    const allowed = new Set([...schema.riskTriggers.high, ...schema.riskTriggers.medium]);
    for (const t of triggers)
      if (typeof t !== "string" || !allowed.has(t))
        err("schema-invalid", "risk_triggers", `unknown trigger '${String(t)}'`);
    if (new Set(triggers).size !== triggers.length)
      err("schema-invalid", "risk_triggers", "risk_triggers must not contain duplicates");
  }
  const declaredTier = typeof obj.risk_tier === "string" ? obj.risk_tier : "";
  if (!schema.riskTierOrder.includes(declaredTier))
    err("schema-invalid", "risk_tier", `risk_tier must be one of ${schema.riskTierOrder.join("|")}`);
  if (Array.isArray(triggers) && triggers.every((t) => typeof t === "string")) {
    const derived = deriveRiskTier(triggers as string[], schema);
    if (declaredTier && derived !== declaredTier)
      err(
        "risk-tier-mismatch",
        "risk_tier",
        `risk_tier '${declaredTier}' does not match derived tier '${derived}' from risk_triggers`,
      );
  }
  const today = (opts.now ?? new Date()).toISOString().slice(0, 10);
  const asOf = opts.asOf ?? today;
  if (!validDate(asOf)) throw new Error(`invalid asOf date '${asOf}'`);
  const freshDays = schema.freshnessDays[declaredTier] ?? 365;

  if (!validDate(obj.updated_at)) err("schema-invalid", "updated_at", "updated_at must be YYYY-MM-DD");
  else {
    if (dateDays(obj.updated_at, today) < 0)
      err("invalid-date", "updated_at", `updated_at '${obj.updated_at}' is in the future`);
    else if (dateDays(obj.updated_at, asOf) > freshDays)
      gap(
        "assessment-stale",
        "updated_at",
        `assessment updated_at ${obj.updated_at} is ${dateDays(obj.updated_at, asOf)} days old (max ${freshDays} for ${declaredTier})`,
      );
  }
  summary.subject = typeof obj.subject === "string" ? obj.subject : undefined;
  summary.scope = typeof obj.scope === "string" ? obj.scope : undefined;
  summary.risk_tier = declaredTier || undefined;
  summary.risk_triggers = Array.isArray(triggers) ? triggers.filter((t): t is string => typeof t === "string") : [];
  summary.jurisdictions = Array.isArray(jurisdictions)
    ? jurisdictions.filter((j): j is string => typeof j === "string")
    : [];

  const checkReviewAge = (field: string, reviewedAt: string) => {
    if (dateDays(reviewedAt, today) < 0)
      err("invalid-date", `${field}.reviewed_at`, `reviewed_at '${reviewedAt}' is in the future`);
    const age = dateDays(reviewedAt, asOf);
    if (age > freshDays)
      gap(
        "row-stale",
        `${field}.reviewed_at`,
        `reviewed_at ${reviewedAt} is ${age} days old (max ${freshDays} for ${declaredTier})`,
      );
  };
  /** Shape check of `obligations`; `required` also demands one per declared jurisdiction. */
  const checkObligations = (field: string, value: unknown, required: boolean) => {
    const at = `${field}.obligations`;
    if (value === undefined || (Array.isArray(value) && value.length === 0)) {
      if (required)
        err(
          "missing-obligations",
          at,
          "a delegated legal row must name the laws/regulations and what the adopter must check",
        );
      return;
    }
    if (!Array.isArray(value)) {
      err("schema-invalid", at, "obligations must be an array");
      return;
    }
    const declared = Array.isArray(jurisdictions) ? jurisdictions.filter((j) => typeof j === "string") : [];
    const covered = new Set<string>();
    for (const [i, entry] of value.entries()) {
      const here = `${at}[${i}]`;
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        err("schema-invalid", here, "obligation must be an object");
        continue;
      }
      const o = entry as Record<string, unknown>;
      for (const k of Object.keys(o))
        if (!OBLIGATION_FIELDS.includes(k)) err("schema-invalid", `${here}.${k}`, `unknown obligation field '${k}'`);
      let complete = true;
      for (const [key, [min, max]] of Object.entries(OBLIGATION_LENGTHS)) {
        const text = typeof o[key] === "string" ? (o[key] as string).trim() : "";
        if (!text || PLACEHOLDER_RE.test(text) || text.length < min || text.length > max) {
          complete = false;
          err("placeholder-obligation", `${here}.${key}`, `${key} must be real text of ${min}-${max} characters`);
        }
      }
      if (typeof o.jurisdiction !== "string" || !declared.includes(o.jurisdiction)) {
        err("schema-invalid", `${here}.jurisdiction`, `jurisdiction '${String(o.jurisdiction)}' is not declared`);
      } else if (complete) covered.add(o.jurisdiction);
      if (o.verification !== "verified" && o.verification !== "unverified")
        err("schema-invalid", `${here}.verification`, "verification must be verified|unverified");
      const source = typeof o.source === "string" ? o.source.trim() : "";
      if (o.verification === "verified" && (!source || PLACEHOLDER_RE.test(source)))
        err("placeholder-obligation", `${here}.source`, "a verified reference needs the source it was checked against");
      if (required) {
        summary.legalReferences++;
        if (o.verification !== "verified") summary.unverifiedReferences++;
      }
    }
    if (!required) return;
    for (const j of declared)
      if (!covered.has(j as string))
        err("missing-obligations", at, `no named law/regulation for declared jurisdiction '${String(j)}'`);
  };
  const checkGroup = (groupName: "legal_domains" | "it_audit_controls", requiredIds: readonly string[]) => {
    const delegable = schema.delegableGroups.includes(groupName);
    const group = obj[groupName];
    if (!group || typeof group !== "object" || Array.isArray(group)) {
      err("schema-invalid", groupName, `${groupName} must be an object`);
      return;
    }
    const g = group as Record<string, unknown>;
    for (const k of Object.keys(g)) {
      if (!requiredIds.includes(k)) err("schema-invalid", `${groupName}.${k}`, `unknown ${groupName} id '${k}'`);
    }
    for (const id of requiredIds) {
      const field = `${groupName}.${id}`;
      summary.totalRows++;
      const row = g[id];
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        err("missing-row", field, `missing ${groupName} row '${id}'`);
        continue;
      }
      const r = row as Record<string, unknown>;
      for (const k of Object.keys(r)) {
        if (!schema.rowFields.includes(k)) err("schema-invalid", `${field}.${k}`, `unknown row field '${k}'`);
      }
      const status = typeof r.status === "string" ? r.status : "";
      if (!schema.statuses.includes(status)) {
        err("schema-invalid", `${field}.status`, `invalid status '${status}' (allowed: ${schema.statuses.join(",")})`);
        continue;
      }
      const delegatedLegal =
        status === "delegated_to_project" &&
        groupName === "legal_domains" &&
        delegable &&
        !!opts.allowDelegatedToProject &&
        !schema.nonDelegableRows.includes(id);
      checkObligations(field, r.obligations, delegatedLegal);
      if (status === "open") {
        summary.openRows++;
        gap("row-open", field, `row '${id}' is still open`);
        continue;
      }
      if (status === "delegated_to_project") {
        if (!opts.allowDelegatedToProject || !delegable) {
          err(
            "delegated-not-allowed",
            field,
            delegable
              ? "delegated_to_project is allowed only for template-scope assessments"
              : `delegated_to_project is allowed only in ${schema.delegableGroups.join("/")}`,
          );
          continue;
        }
        if (schema.nonDelegableRows.includes(id)) {
          err(
            "delegated-not-allowed",
            field,
            `row '${id}' describes the template's own behaviour and cannot be delegated`,
          );
          continue;
        }
        if (r.delegated_to !== "project")
          err("schema-invalid", `${field}.delegated_to`, "delegated_to_project requires delegated_to: 'project'");
        if (typeof r.rationale !== "string" || !r.rationale.trim())
          err(
            "missing-rationale",
            `${field}.rationale`,
            "delegated_to_project requires a rationale naming the project obligation",
          );
        else {
          summary.resolvedRows++;
          summary.delegatedRows.push(id);
        }
        if (typeof r.owner !== "string" || !r.owner.trim())
          err("missing-owner", `${field}.owner`, "delegated_to_project requires owner");
        if (!validDate(r.reviewed_at))
          err("invalid-date", `${field}.reviewed_at`, "delegated_to_project requires valid reviewed_at YYYY-MM-DD");
        else checkReviewAge(field, r.reviewed_at);
        continue;
      }
      if (status === "reviewed") {
        const ev = r.evidence;
        if (typeof r.owner !== "string" || !r.owner.trim())
          err("missing-owner", `${field}.owner`, "reviewed requires owner");
        if (!validDate(r.reviewed_at))
          err("invalid-date", `${field}.reviewed_at`, "reviewed requires valid reviewed_at YYYY-MM-DD");
        if (!Array.isArray(ev) || ev.length === 0) {
          err("missing-evidence", `${field}.evidence`, "reviewed requires non-empty evidence");
        } else {
          for (const e of ev) {
            if (!e || typeof e !== "object" || Array.isArray(e)) {
              err("schema-invalid", `${field}.evidence`, "evidence entries must be objects");
              continue;
            }
            const entry = e as Record<string, unknown>;
            if (typeof entry.type !== "string" || !schema.evidenceTypes.includes(entry.type))
              err("schema-invalid", `${field}.evidence`, `evidence type must be ${schema.evidenceTypes.join("|")}`);
            if (typeof entry.value !== "string" || !entry.value.trim()) {
              err("missing-evidence", `${field}.evidence`, "evidence value must be non-empty");
            } else if (entry.type === "path" && !evidenceValueResolves(opts.root, entry.value)) {
              err(
                "evidence-path-missing",
                `${field}.evidence`,
                `evidence path '${entry.value}' does not exist under subject root`,
              );
            }
          }
        }
        if (validDate(r.reviewed_at)) checkReviewAge(field, r.reviewed_at);
        summary.resolvedRows++;
        summary.reviewedRows++;
        continue;
      }
      if (status === "not_applicable") {
        if (typeof r.owner !== "string" || !r.owner.trim())
          err("missing-owner", `${field}.owner`, "not_applicable requires owner");
        if (!validDate(r.reviewed_at))
          err("invalid-date", `${field}.reviewed_at`, "not_applicable requires valid reviewed_at YYYY-MM-DD");
        if (typeof r.rationale !== "string" || !r.rationale.trim())
          err("missing-rationale", `${field}.rationale`, "not_applicable requires a written rationale");
        if (
          id === schema.industrySpecificDomain &&
          typeof r.rationale === "string" &&
          !/industry|sector|vertical|업종|산업/i.test(r.rationale)
        ) {
          err(
            "missing-rationale",
            `${field}.rationale`,
            "industry_specific not_applicable requires a domain-specific rationale naming the industry/sector scope",
          );
        }
        if (validDate(r.reviewed_at)) checkReviewAge(field, r.reviewed_at);
        summary.resolvedRows++;
        summary.notApplicableRows++;
      }
    }
  };
  checkGroup("legal_domains", schema.legalDomains);
  checkGroup("it_audit_controls", schema.itAuditControls);

  const lr = obj.legal_review;
  if (
    !lr ||
    typeof lr !== "object" ||
    Array.isArray(lr) ||
    typeof (lr as Record<string, unknown>).required !== "boolean"
  ) {
    err("schema-invalid", "legal_review", "legal_review.required boolean is required");
  } else {
    const review = lr as Record<string, unknown>;
    const highRisk =
      declaredTier === "high" ||
      (Array.isArray(triggers) && triggers.some((t) => schema.riskTriggers.high.includes(String(t))));
    if (highRisk && review.required !== true)
      err(
        "legal-review-required",
        "legal_review.required",
        "high risk requires legal_review.required=true with human counsel/legal review",
      );
    if (review.required === true) {
      if (!schema.reviewerRoles.includes(String(review.reviewer_role)))
        err(
          "legal-review-incomplete",
          "legal_review.reviewer_role",
          `required legal_review needs reviewer_role ${schema.reviewerRoles.join("|")}`,
        );
      if (validDate(review.reviewed_at) && dateDays(review.reviewed_at, today) < 0)
        err(
          "invalid-date",
          "legal_review.reviewed_at",
          `legal_review.reviewed_at '${review.reviewed_at}' is in the future`,
        );
      if (validDate(review.reviewed_at) && dateDays(review.reviewed_at, asOf) > freshDays)
        gap(
          "legal-review-stale",
          "legal_review.reviewed_at",
          `legal review reviewed_at ${review.reviewed_at} is ${dateDays(review.reviewed_at, asOf)} days old (max ${freshDays} for ${declaredTier})`,
        );
      if (typeof review.ref !== "string" || !review.ref.trim())
        err("legal-review-incomplete", "legal_review.ref", "required legal_review needs an opaque ref");
      if (!validDate(review.reviewed_at))
        err(
          "legal-review-incomplete",
          "legal_review.reviewed_at",
          "required legal_review needs reviewed_at YYYY-MM-DD",
        );
    }
  }

  // Additional unexpected top-level keys (schema has additionalProperties: false).
  const allowedTop = new Set(schema.topLevelFields);
  for (const k of Object.keys(obj)) if (!allowedTop.has(k)) err("schema-invalid", k, `unknown top-level field '${k}'`);

  return { exists: true, valid: findings.every((f) => f.severity !== "error"), findings, summary };
}

export function validateAssessmentFile(filePath: string, opts: ValidateAssessmentOptions): AssessmentValidationResult {
  const emptySummary = emptyValidationSummary();
  if (!existsSync(filePath)) {
    const shown = relative(opts.root, filePath).replace(/\\/g, "/") || filePath;
    return {
      exists: false,
      valid: false,
      findings: [
        {
          code: "assessment-missing",
          severity: opts.gapSeverity ?? "error",
          field: "(file)",
          message: `assessment file not found: ${shown}`,
        },
      ],
      summary: emptySummary,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(filePath, "utf8"));
  } catch (e) {
    return {
      exists: true,
      valid: false,
      findings: [
        {
          code: "assessment-unparsable",
          severity: "error",
          field: "(file)",
          message: `assessment JSON unparsable: ${(e as Error).message}`,
        },
      ],
      summary: emptySummary,
    };
  }
  return validateAssessment(parsed, opts);
}

/** Derive the canonical project assessment subject from a git remote URL.
 *  A linked-worktree checkout directory name (e.g. co-newbiz-upgrade-wt) is not
 *  the project identity; the remote repo basename is. Falls back to dirName. */
export function deriveAssessmentSubjectFromRemote(remoteUrl: string | null | undefined, dirName: string): string {
  const url = (remoteUrl ?? "").trim();
  if (url) {
    const base = url
      .replace(/\/+$/, "")
      .replace(/\.git$/, "")
      .split(/[/:]/)
      .pop();
    if (base) return base;
  }
  return dirName;
}

export interface DelegatedObligation {
  group: "legal_domains" | "it_audit_controls";
  id: string;
  rationale: string;
  references?: LegalObligation[];
}

export interface VariantAssessment {
  risk_triggers: string[];
  obligations: DelegatedObligation[];
}

/** Read the parts of a variant template assessment that carry into a project.
 *  Returns null when the text is missing or is not a usable assessment. */
export function parseVariantAssessment(text: string | null | undefined): VariantAssessment | null {
  if (!text) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  if (!isObject(parsed) || !Array.isArray(parsed.risk_triggers)) return null;
  const obligations: DelegatedObligation[] = [];
  for (const group of ["legal_domains", "it_audit_controls"] as const) {
    const rows = parsed[group];
    if (!isObject(rows)) return null;
    for (const [id, row] of Object.entries(rows)) {
      if (isObject(row) && row.status === "delegated_to_project")
        obligations.push({
          group,
          id,
          rationale: typeof row.rationale === "string" ? row.rationale : "",
          ...(Array.isArray(row.obligations) ? { references: row.obligations as LegalObligation[] } : {}),
        });
    }
  }
  return {
    risk_triggers: parsed.risk_triggers.filter((t): t is string => typeof t === "string"),
    obligations,
  };
}

/** Ids of delegated obligations that are `open` or missing in a project assessment.
 *  An unreadable project assessment yields none; the auditor reports that case. */
export function openDelegatedRows(projectText: string, obligations: readonly DelegatedObligation[]): string[] {
  let parsed: Record<string, Record<string, AssessmentRow> | undefined>;
  try {
    parsed = JSON.parse(projectText);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object") return [];
  return obligations.filter((o) => (parsed[o.group]?.[o.id]?.status ?? "open") === "open").map((o) => o.id);
}

/** Build a project seed assessment from the common template. With `variant`, each
 *  row the variant template delegated arrives `open` with the obligation text, and
 *  the template's triggers and derived tier carry over. Evidence, owner and dates
 *  never carry over: they would look like a review by the adopter. */
export function renderAssessmentSeed(
  templateText: string,
  opts: {
    subject: string;
    scope?: "project" | "template" | "workspace";
    date?: string;
    variant?: { name: string; assessmentText: string | null };
    schema?: AiGovernanceSchema;
    onWarning?: (message: string) => void;
  },
): string {
  const parsed = JSON.parse(templateText) as Record<string, unknown>;
  parsed.subject = opts.subject;
  parsed.scope = opts.scope ?? "project";
  parsed.updated_at = opts.date ?? new Date().toISOString().slice(0, 10);
  if (opts.variant) {
    const variant = parseVariantAssessment(opts.variant.assessmentText);
    let schema = opts.schema;
    let problem = variant ? "" : "is missing or cannot be parsed";
    if (variant && !schema) {
      try {
        schema = loadAiGovernanceSchema();
      } catch {
        problem = "cannot be applied without the assessment schema";
      }
    }
    if (!variant || !schema) {
      opts.onWarning?.(`template assessment of ${opts.variant.name} ${problem}; writing the blank seed`);
    } else {
      const tier = deriveRiskTier(variant.risk_triggers, schema);
      parsed.risk_triggers = variant.risk_triggers;
      parsed.risk_tier = tier;
      parsed.legal_review = { required: tier === "high" };
      for (const o of variant.obligations) {
        const rows = parsed[o.group] as Record<string, AssessmentRow> | undefined;
        if (!rows?.[o.id]) continue;
        rows[o.id] = {
          status: "open",
          owner: "",
          rationale: `Delegated by template ${opts.variant.name}: ${o.rationale}`,
          ...(o.references?.length ? { obligations: o.references } : {}),
        };
      }
    }
  }
  return `${JSON.stringify(parsed, null, 2)}\n`;
}

export function isAssessmentFilePresent(path: string): boolean {
  return existsSync(path);
}

/** Shared checklist-row predicate (R13 + auditor): the row must name the AI governance/IT audit criterion and the assessment path. */
export function checklistHasAiGovernanceRow(text: string): boolean {
  return (
    /AI\s+governance|AI\s+거버넌스/i.test(text) &&
    /IT[ -]?audit|IT\s+감사/i.test(text) &&
    text.includes("ai-governance/assessment.json")
  );
}
