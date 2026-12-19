# AI Governance, Legal Compliance & IT Audit Assurance — Design

- **Spec id**: `2026-12-19-ai-governance-and-audit-design`
- **Date**: 2026-12-19
- **Status**: implemented (Claude Code design review + Automation Engineer independent inspection recorded)
- **Source**: user request (2026-12-19): inspect ai_workspace, templates and the fleet against AI legal/regulatory and IT audit requirements; embed the requirements in design principles; gate beta→stable template promotion; establish periodic inspection.
- **Scope**: L0 workspace root (`CONSTITUTION.md`, `docs/standards/`, `docs/constitution/`, `scripts/`, `docs/templates/`, `.github/workflows/`), L1 `templates/common/`, L2 `templates/co-*`, L3 fleet `Projects/co-*`.
- **Related**: ADR-0099 (template migration admission / readiness definition; proposed Amendment 2), `docs/designs/2026-12-07-stable-operational-readiness-design.md`, `docs/designs/2026-12-09-adr-implementation-readiness-gate-design.md`, `docs/standards/llm-interaction-standard.md`, ADR-0110 (private reporting), ADR-0074 (Design Gate).
- **Out of scope**: providing legal advice; automated legal interpretation; modifying project engagement repositories without explicit owner direction; retroactive failure of already-stable templates; new language/locale scope (existing §4 language policy applies unchanged).
- **Legal source note**: AI Basic Act enforcement date verified against the official law.go.kr text (Act No. 20676, effective 2026-01-22; digital medical-device provision 2026-01-24). Legal details must be re-verified by human counsel before implementation; this design does not provide legal advice.

## 1. Problem

The workspace and every template/project can exercise AI capabilities through agents, LLM API integrations, generated deliverables, and data processing. Current governance covers adjacent engineering controls (LLM work routing, prompt integrity, secret scanning, runner containment, security-sensitive content, evidence ledgers), but there is **no single testable answer** to:

1. Were the mandatory legal/regulatory domains screened before the design was built?
2. Are IT-audit controls (data governance, traceability, access/HITL, model reliability) designed in from the beginning rather than added later?
3. Is a template's beta→stable promotion blocked until those checks have recorded evidence?
4. Is there a recurring inspection across the workspace root, templates, and live fleet that detects gaps and regressions?

The requester supplied the baseline legal areas: labor law, personal information law, the AI Basic Act (effective 2026-01-22 per official law.go.kr text; Act No. 20676; certain digital-medical-device provisions effective 2026-01-24), intellectual property/unfair competition, network/financial regulation, fair trade/labeling/advertising, and industry-specific law. The requester also supplied the IT-audit areas: data governance/lineage/bias/de-identification; tamper-evident audit logging and traceability; least-privilege access with human-in-the-loop; and model reliability/red-teaming/AI impact assessment/risk-management documentation.

## 2. Baseline inspection (2026-12-19)

Preliminary scan of the tracked workspace/templates and fleet documentation:

| Scope | What exists today | Gap against the requested baseline |
|-------|-------------------|-------------------------------------|
| Workspace root (L0) | `CONSTITUTION.md` §8 coding/design rules; `docs/standards/llm-interaction-standard.md`; `security-scan` skill; secret/prompt-integrity/containment gates; privacy-sensitive reporting policy (ADR-0110); Design Gate; evidence ledger | No AI legal/regulatory baseline; no IT-audit control standard; no assessment artifact; no beta→stable AI governance criterion; no periodic AI governance audit |
| `templates/common` (L1) | Common context, `llm-interaction-standard`, shared skills (`gateguard`, lifecycle/decision-record), common scripts | No AI governance standard or assessment seed/schema delivered to templates/projects |
| `templates/co-*` (L2) — 16 templates: 12 stable (`co-abap`, `co-consult`, `co-deck`, `co-design`, `co-develop`, `co-export`, `co-game`, `co-hr`, `co-news`, `co-safety`, `co-security`, `co-work`), 4 beta (`co-architect`, `co-learning`, `co-price`, `co-utility`) | Scattered variant-domain assets: co-hr carries substantial labor-law content; co-develop and co-learning carry privacy design checklists; co-security carries security-audit/STRIDE/vendor-notice/data-isolation docs; co-safety, co-consult, co-architect and co-price carry domain/regulatory material | None of the 16 templates carries a unified assessment covering all requested legal domains and IT-audit controls; **zero** templates contain `docs/ai-governance/assessment.json`; the four beta checklists have no AI governance/IT-audit criterion |
| Fleet `Projects/co-*` (L3, 16 members; `co-abap-plugin` and worktree husks excluded by membership rules) | Partial domain documents in project-specific docs (examples: co-hr labor, co-security security, co-develop/co-learning privacy, co-consult/co-safety regulatory material) | No fleet project carries the common standard or a structured AI governance/IT-audit assessment; fleet is untracked in the root repo, so hosted CI cannot inspect it (a local check is required) |

The baseline is **fragmented, domain-local, and unaudited as a system**. Existing controls are useful inputs, not substitutes for a unified assessment.

## 3. Design principles to adopt

Add a normative section to workspace design principles and deliver its concise form to every template:

- **Canonical standard**: `docs/standards/ai-governance-and-audit-standard.md` (English canonical per §4.1; official Korean statute names may appear where legal accuracy requires them).
- **Delivered copy**: `templates/common/docs/standards/ai-governance-and-audit-standard.md` (L1 mirror with layer-scoping note, following the `llm-interaction-standard.md` precedent).
- **Workspace pointers**: add an `AI Governance, Legal Compliance & Audit-by-Design` paragraph to `CONSTITUTION.md` §8 and detailed SHALL rules to `docs/constitution/08-coding-guidelines.md` (§8.21).
- **Delivered context**: add an `AI Governance & Audit-by-Design` section to `templates/common/docs/context.md` linking to the standard.
- **Promotion and review guides**: update `docs/governance/variant-lifecycle.md`, `skills/promote-variant/SKILL.md`, `docs/lifecycle/README.md`, and `docs/templates/PROMOTION_CHECKLIST-template.md`.

The principles are SHALL statements:

1. **Screen all required legal domains at design time.** Every AI-capable design evaluates labor law, personal information law, the AI Basic Act (effective 2026-01-22), intellectual property/unfair competition, network/financial regulation, fair trade/labeling/advertising, and industry-specific law. Each domain is `reviewed` with evidence or `not_applicable` with a written rationale. High-risk designs require human/legal sign-off; agents never substitute for legal counsel.
2. **Design IT-audit controls before implementation.** Data governance (lineage/provenance, bias assessment, de-identification, retention), audit logging/traceability (prompt/input, model version/configuration, inference/output, agent/tool access; tamper-evident logs and retention policy), access control (least privilege, API-key management, agent read/write/delete permissions, human-in-the-loop for critical actions), and model reliability (hallucination controls, drift monitoring, adversarial/red-team testing, AI impact assessment, risk-management plan) are design deliverables, not post-launch add-ons.
3. **Evidence over assertion.** Each control maps to an owner, review date, and concrete evidence path or reference. An assessment may track `open` items, but `open` never satisfies a promotion gate.
4. **Risk-tiered human oversight.** Derive the risk tier from explicit triggers (see §4.1). High-tier triggers require documented human/counsel review; medium-tier triggers require documented owner/security review; automated decisions and critical actions carry human-in-the-loop approval.
5. **Data responsibility and transparency.** Document lawful data acquisition/licenses, prohibit unlicensed training-data use, document generated-output ownership/indemnity positions, evaluate algorithmic fairness/self-preferencing, and apply AI-generated-content labeling/watermark and advertising-accuracy obligations where applicable.
6. **Jurisdiction extensibility.** Key legal domains by stable domain IDs and jurisdictions by country/region code, with jurisdiction profiles under `docs/standards/ai-governance/jurisdictions/<CODE>.md` (KR baseline). A new jurisdiction extends profiles and assessments without a schema change.

## 4. Normative assessment model

### 4.1 Assessment artifact and schema

Every assessed subject (workspace, template, project) carries a machine-readable record at:

`docs/ai-governance/assessment.json`

The JSON Schema is the **single source of truth** for required domain/control IDs, status enums, and required fields:

- L1 delivered copy: `templates/common/docs/ai-governance/assessment.schema.json`
- L0 canonical copy: `docs/standards/ai-governance/assessment.schema.json` (byte-identical to the L1 copy; parity enforced)
- Seed template: `templates/common/docs/ai-governance/assessment.template.json`

`scripts/lib/ai-governance.ts` (L0+L1 shared pure helper) reads the schema enums/fields and never duplicates the ID lists. The implementation ships the schema alongside the helper so delivered validators (`validate-variant-readiness.ts` in `templates/common/scripts/`) resolve it locally.

Top-level shape:

```json
{
  "schema_version": 1,
  "scope": "workspace | template | project",
  "subject": "<co-name or workspace>",
  "jurisdictions": ["KR"],
  "risk_tier": "low | medium | high",
  "risk_triggers": ["personal_data_processing", "autonomous_employment_evaluation", "external_model_transfer"],
  "updated_at": "YYYY-MM-DD",
  "legal_domains": { "<domain-id>": { "status": "reviewed | not_applicable | delegated_to_project | open", "owner": "...", "reviewed_at": "YYYY-MM-DD", "evidence": [{"type": "path | ref", "value": "..."}], "rationale": "..." } },
  "it_audit_controls": { "<control-id>": { "status": "...", "owner": "...", "reviewed_at": "YYYY-MM-DD", "evidence": [{"type": "path | ref", "value": "..."}], "rationale": "..." } },
  "legal_review": { "required": false, "reviewer_role": "counsel | legal | owner", "ref": "<opaque private record id>", "reviewed_at": "YYYY-MM-DD" },
  "notes": "..."
}
```

Required legal domain IDs (seven): `labor_law`, `privacy`, `ai_basic_act`, `ip_unfair_competition`, `network_financial`, `fair_trade_labeling`, `industry_specific`.

Required IT-audit control IDs (four): `data_governance`, `audit_logging_traceability`, `access_control_hitl`, `model_reliability_validation`.

**Risk tiers and triggers:**

- **High** (`legal_review.required: true`): `autonomous_employment_evaluation`, `credit_or_financial_decision`, `medical_or_safety_function`, `biometric_analysis`, `public_sector_decision`, `education_student_evaluation`, `critical_infrastructure_or_transport_control`, `public_sector_or_large_scale_personal_data`.
- **Medium**: `personal_data_processing`, `external_model_transfer`, `generative_public_content`, `user_facing_recommendation_or_ranking`, `agent_tool_side_effects`, `intellectual_property_training_data`.
- **Low**: no declared trigger.
- `risk_tier` is validated against the selected triggers (derived max severity; explicit tier lower than trigger severity is a schema error).

**Status and evidence rules:**

- `reviewed` requires non-empty `owner`, valid `reviewed_at`, and non-empty `evidence`; a `path` entry is resolved relative to the subject root and must exist; a `ref` entry is an identifier/reference (PR/ticket/private-record pointer/URL) and is not required to resolve locally.
- `not_applicable` requires `owner`, `reviewed_at`, and non-empty `rationale`.
- `open` is allowed for tracking only; it is reported as a gap and blocks promotion.
- `delegated_to_project` is allowed **only for template scope** and only for runtime/data controls that cannot exist at template level; it requires `delegated_to: "project"` and a `rationale` naming the project obligation. Project/workspace scope must resolve to `reviewed` or `not_applicable`.
- **Template scope meaning**: a template has no deployed data, logs, or model runtime. Template-scope assessments cover **design-level controls only**: default agent permissions/settings, human-approval/HITL hooks, logging/audit hooks, secret/access posture, default model/config and prompt controls, and generated-output handling. Runtime/data obligations are `delegated_to_project` and become the project's responsibility (checked by project audit).
- `industry_specific` is `not_applicable` only with a domain rationale; otherwise it names the applicable regime(s).
- `legal_review` is a human-only field (`reviewer_role` + opaque reference; no confidential counsel material is committed — use a `PRIV-` pointer or private record ID). The auditor checks presence/freshness, not legal adequacy.
- Freshness: `reviewed_at` no older than 365 days (180 days for high risk). Freshness is checked by periodic audit; a stale assessment on an already-stable template is an audit finding, **never** a retroactive R13 promotion FAIL.

### 4.2 Standard structure

`docs/standards/ai-governance-and-audit-standard.md` contains:

1. Applicability and legal disclaimer; roles (PM, architect, security-expert, auditor, domain expert, human counsel).
2. Legal/regulatory review matrix with the seven domain IDs, mandatory questions, and required evidence.
3. IT-audit design control matrix with the four control IDs, required controls, and evidence examples.
4. Risk-tier trigger table and required human approvals.
5. Assessment artifact rules, template-vs-project scope, review cadence.
6. Design-gate, beta→stable, and periodic-audit usage.

The standard is the human SSOT; the JSON Schema is the machine SSOT for field names/enums.

## 5. Beta→stable promotion gate

Extend `scripts/validate-variant-readiness.ts` with criterion **R13 `ai-governance-audit`** (L0+L1 mirror updated), backed by `scripts/lib/ai-governance.ts` v1.0.0.

R13 checks (transition gate):

1. `templates/<variant>/docs/ai-governance/assessment.json` exists and validates against the schema.
2. All seven legal domains and four IT-audit controls are resolved (`reviewed`, `not_applicable`, or template-scope `delegated_to_project`); no `open` rows; evidence/rationale/owner/date present; high-risk legal review present when required.
3. `PROMOTION_CHECKLIST.md` carries the AI Governance & IT Audit readiness row referencing the assessment path.
4. Amendment date: `AI_GOVERNANCE_AMENDMENT_DATE` is set to the **actual implementation landing date**, not this draft date. Stable transitions on/after that date FAIL when R13 fails. Stable templates promoted before it use the existing R12 soak mechanism (WARN, not FAIL, and not counted in `counts.fail`). `--require-ready` applies R13 to beta promotion intent immediately, including a test for a stable transition on exactly the amendment date.
5. Post-promotion staleness is handled by the periodic auditor, not by re-failing R13; R13 evaluates the transition evidence snapshot and recorded readiness report.

Integration updates:

- `docs/governance/variant-lifecycle.md`: add AI governance/IT audit to Beta→Stable transition criteria and matrix.
- `docs/templates/PROMOTION_CHECKLIST-template.md` (v1.2.0): add Criterion 8 (AI Governance & IT Audit Readiness) with schema/standard references; add the row to the **four beta templates'** `PROMOTION_CHECKLIST.md` (`co-architect`, `co-learning`, `co-price`, `co-utility`) only; stable templates are not retroactively edited.
- `skills/promote-variant/SKILL.md` (v1.7.0): Step 7.5 requires R13 in the readiness command/result; post-promotion checklist references the committed assessment and R13.
- `docs/lifecycle/README.md`: stable transition requires R13 (with R1–R12) in the recorded readiness report.
- ADR-0099 Amendment 2: define R13, scope the amendment-date soak, and record human legal-review boundaries.

## 6. Periodic inspection system

### 6.1 Auditor script

Create `scripts/ai-governance-audit.ts` v1.0.0 (L0-only central auditor) using `scripts/lib/ai-governance.ts`.

CLI (scopes accept a comma-separated list or repeatable `--scope`):

```bash
bun scripts/ai-governance-audit.ts [--scope workspace|templates|fleet|all|workspace,templates]
  [--mode baseline|enforce] [--json] [--report <path>] [--as-of YYYY-MM-DD] [--root <path>]
```

Checks:

- **workspace**: standard exists at L0 and L1; assessment at `docs/ai-governance/assessment.json` exists/valid; `CONSTITUTION.md` / common context / promotion checklist template references present.
- **templates**: enumerate `templates/co-*` via existing discovery patterns; assessment and schema resolve; required rows resolved; freshness; checklist row present; report status/findings per template.
- **fleet**: enumerate fleet members via `scripts/lib/fleet.ts` only (never a raw Projects glob); each project has the standard delivered/pointer and a project assessment; report per-project findings. When `Projects/` is absent (hosted CI checkout), emit one explicit `SKIP fleet — Projects/ absent (local-only checkout)` and contribute no failure for that scope.
- Findings carry `scope`, `subject`, `code`, `severity`, `detail`, `evidence`. Exit codes: 0 = no in-scope FAIL; 1 = in-scope FAIL; 2 = usage error.
- `--mode baseline`: missing/open/stale coverage gaps are WARN; malformed schema/JSON and missing standard are FAIL.
- `--mode enforce`: coverage gaps are FAIL.

### 6.2 Scheduled and operator surfaces

1. **Weekly hosted check** — add a step to `.github/workflows/weekly-health-check.yml`: `bun scripts/ai-governance-audit.ts --scope workspace,templates --mode baseline --json` (or text) and append a concise summary to `$GITHUB_STEP_SUMMARY`. Structural failures exit nonzero and use the existing "Open issue on failure" path. Switch to `--mode enforce` at Phase 2.
2. **Local fleet check** — `Projects/` is untracked, so hosted CI cannot see it. Add `bun scripts/ai-governance-audit.ts --scope fleet --mode baseline --report docs/reports/YYYY-MM-DD-ai-governance-audit.md` to the local unified batch runner's weekly (Friday) work in the next prompt snapshot/manifest/live update (assign the version at implementation; do not pin a version number in this design) and to the §9.1 Weekly Health Check procedure. In Phase 2 enforce mode, fleet FAILs are surfaced to the local weekly health run and filed as governance tickets; they never block unrelated per-project `/sync` runs.
3. **Workspace health procedure** — update `docs/constitution/09-operations-workflow.md` §9.1 with the command and checklist item; findings are logged in `memory/YYYY-MM-DD.md` under `## Weekly Health Check`.
4. **No new skill in v1** — reuse §9.1 procedure, the existing weekly runner, and the promotion skill; add a dedicated skill only if the procedure proves insufficient. Avoid over-engineering.

### 6.3 Reporting, rollout, and enforcement

- **Phase 1 (initial landing)**: standard, assessment schema/seed, `lib/ai-governance`, auditor, R13 readiness gate, weekly CI step (`baseline`), local runner procedure, and baseline report (`docs/reports/2026-12-19-ai-governance-audit.md`); assessment backfill is tracked by governance ticket `T-20261219-003`. The workspace itself gets `docs/ai-governance/assessment.json` (created in the implementation change set).
- **Phase 2 (enforcement)**: the flip is an explicit owner decision recorded as a decision record/ADR addendum; entry criteria: backfill tickets resolved (or explicitly accepted as residual) and a baseline report shows no structural errors. Flip weekly hosted and local runner to `--mode enforce`.
- **Immediate hard gate**: beta→stable R13 is enforced as soon as the change lands; existing stable templates are grandfathered as WARN soak until reviewed.

## 7. Implementation map

| File | Change |
|------|--------|
| `docs/standards/ai-governance-and-audit-standard.md` | New canonical standard |
| `templates/common/docs/standards/ai-governance-and-audit-standard.md` | L1 mirror |
| `docs/standards/ai-governance/assessment.schema.json` | L0 schema SSOT |
| `templates/common/docs/ai-governance/assessment.schema.json` | L1 byte-identical schema (delivered; single enum/field source) |
| `templates/common/docs/ai-governance/assessment.template.json` | Seed assessment template |
| `docs/ai-governance/assessment.json` | Workspace-scope baseline assessment |
| `templates/co-*/docs/ai-governance/assessment.json` | Template-scope assessments (seed/backfill in implementation) |
| `docs/templates/PROMOTION_CHECKLIST-template.md` | Add Criterion 8 |
| `CONSTITUTION.md`, `docs/constitution/08-coding-guidelines.md`, `templates/common/docs/context.md` | Design principles |
| `scripts/lib/ai-governance.ts` (+ L1 mirror) | Schema-driven parser/validator helper |
| `scripts/validate-variant-readiness.ts` (+ L1 mirror) | R13 criterion + amendment-date soak |
| `scripts/ai-governance-audit.ts` | Periodic auditor |
| `docs/governance/variant-lifecycle.md`, `skills/promote-variant/SKILL.md`, `docs/lifecycle/README.md`, `docs/adr/0099-*.md` | Promotion gate integration + ADR-0099 Amendment 2 |
| `templates/co-architect/PROMOTION_CHECKLIST.md`, `templates/co-learning/PROMOTION_CHECKLIST.md`, `templates/co-price/PROMOTION_CHECKLIST.md`, `templates/co-utility/PROMOTION_CHECKLIST.md` | Add AI governance row (beta templates only) |
| `scripts/new-project.ts`, `scripts/upgrade-project.ts` | Seed `docs/ai-governance/assessment.json` add-if-missing (variant template assessments stay template-only/scaffold-excluded); preserve project-owned assessment on upgrade; include seed in delivery manifest/policy. `scripts/adopt-project.ts` needs no direct edit: PHASE 5 delegates delivery to `upgrade-project.ts`, so adoption receives the same seed and TEMPLATE_ONLY protection. `scripts/create-l3-scaffold.ts` copies `docs/ai-governance/assessment.schema.json` so the delivered standard's schema pointer resolves in L3 drafts |
| `.github/workflows/weekly-health-check.yml` | Weekly hosted audit step (workspace+templates) |
| `docs/constitution/09-operations-workflow.md` | §9.1 weekly command/checklist |
| Orca runner prompt snapshot/manifest/live sync | Friday fleet audit hook (version assigned at implementation) |
| `docs/README.md` / docs folder manifest / `scripts/SCRIPTS.md` / lifecycle records / tests | Registration and lifecycle updates for new paths, scripts |

## 8. Acceptance criteria

- [x] Root and `templates/common` carry the standard; `CONSTITUTION.md`, coding guidelines, and delivered common context state the AI governance/IT-audit principles.
- [x] Schema SSOT (L0/L1 byte-identical) + seed template exist; parser/validator handles required domains/controls, statuses, evidence/rationale, delegated-to-project rules, risk-trigger tier derivation, freshness, and high-risk human legal review.
- [x] R13 gates beta→stable transitions on/after the implementation amendment date; pre-amendment stable templates soak as WARN; `--require-ready` applies R13 to beta promotion intent; exact-date test included.
- [x] Four beta templates' checklists and promotion skill/documentation reference R13 and the assessment artifact.
- [x] New project/adopt/upgrade paths seed and preserve the project assessment without overwriting; workspace assessment exists.
- [x] `ai-governance-audit.ts` audits workspace/templates/fleet with the documented modes, safe fleet enumeration, explicit fleet SKIP when `Projects/` is absent, and baseline report generation; weekly CI and local fleet cadence are wired.
- [x] Baseline inspection and remediation/backfill tickets are recorded; Phase 2 enforce flip is documented as an owner decision.
- [x] Tests cover R13 pass/fail/soak/exact-date, schema validation, risk-tier derivation, delegated-to-project, fleet skip, and workflow wiring.

## 9. Rejected alternatives and risks

- **Put legal text in every template**: duplicates 16 copies and drifts; rejected in favor of one L0/L1 standard plus schema-driven assessment.
- **Rely only on prompt instructions**: no evidence artifact or gate; rejected because beta→stable and periodic checks must be testable.
- **Immediately fail existing templates/fleet**: all 16 templates and fleet lack unified assessments; retroactive hard failure would block unrelated work. Phased baseline→enforce with R13 immediate on promotion is chosen.
- **Hosted CI only**: cannot inspect untracked `Projects/`; fleet needs a local runner/weekly procedure.
- **Legal assessment by an agent alone**: unacceptable for high-risk items; human/counsel review is recorded by opaque reference and checked for presence/freshness.
- **Markdown checklist as a second SSOT**: rejected; the schema + standard are the sources of truth (no duplicate checklist template).

## 10. Design review record

- **Reviewer**: Claude Code (`claude-opus-5-5`, effort `low`), read-only review, 2026-12-19.
- **Verdict**: approve with changes.
- **Disposition**: all critical/important findings accepted and reflected in this revision:
  - schema shipped in `templates/common` and treated as single source for domain/control IDs;
  - template-scope semantics + `delegated_to_project` status defined;
  - seeding/protection map added for `new-project.ts`/`adopt-project.ts`/`upgrade-project.ts` and workspace assessment creation;
  - AI Basic Act date corrected after official source check (2026-01-22; digital medical-device provision 2026-01-24);
  - risk triggers split into high/medium, `risk_tier` derived/validated, `ai_system` field dropped, `jurisdictions` added;
  - multi-scope CLI syntax fixed; typed evidence (`path|ref`) defined; counsel references by opaque ID only;
  - staleness-after-promotion separated from R13; R12 soak reuse and exact-date test required;
  - human-only legal review field defined; Phase 2 trigger and local fleet gating semantics defined;
  - Markdown checklist template and new skill removed; beta-only checklist updates; ADR-0099 Amendment 2 chosen; stable/beta split listed.

## 11. Implementation inspection record

- **Reviewer**: separate Automation Engineer agent via Claude Code (`claude-sonnet-5-5`, effort `medium`), read-only inspection, 2026-12-19; four passes as findings were fixed.
- **Verdict**: approve (final pass, no blocking correctness/security/governance/test/consistency defects).
- **Findings resolved**: template assessment leakage into projects (TEMPLATE_ONLY + project seed), `--as-of` threading, R13 transition-snapshot semantics (future-date checks use the real current date while freshness uses `statusSince`), schema-derived IDs/enums/row fields, delegated-to-project group restriction, evidence symlink-escape guard, unknown row/date validation, adopt coverage via upstream upgrade engine, L0/L1 mirror parity, snapshot tests that fail if `asOf` is removed, and workflow wiring test.
- **Operational handoff**: the live Orca automation must be updated to `orca-runner-v13` with `--workspace-mode new-per-run` after this PR merges; exact command is carried in the PR body/handoff.

## 12. Execution update (2026-12-19)

- **Assessment backfill**: workspace and all 16 template assessments resolved at design level (0 open rows); evidence/rationale recorded per the standard. Fleet project assessments remain the accepted residual delivered by the next template upgrade wave.
- **Phase 2 enforcement**: activated by DEC-20261219-01. Hosted weekly audit runs `--scope workspace,templates --mode enforce`; local §9.1 procedure and Orca runner v14 run `--scope all --mode enforce`, filing fleet findings as governance tickets without blocking unrelated project syncs.
- **Residual tracking**: governance ticket `T-20261219-004` tracks the fleet template-release/upgrade/assessment wave; `T-20261219-003` closes the workspace/template backfill and Phase 2 activation.
