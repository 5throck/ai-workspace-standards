# AI Governance, Legal Compliance & IT Audit Assurance Standard

**Status:** Adopted
**Version:** 1.1.0 (2026-12-19; Phase 2 enforce per DEC-20261219-01; design `docs/designs/2026-12-19-ai-governance-and-audit-design.md`; ADR-0099 Amendment 2)
**Scope:** Every layer of this workspace: L0 workspace root, L1 `templates/common`, L2 variant templates (`templates/co-*`), and L3 projects (`Projects/co-*` and scaffolded/adopted projects).
**Normative artifact:** `docs/standards/ai-governance/assessment.schema.json` (L0) and its byte-identical L1 copy `templates/common/docs/ai-governance/assessment.schema.json` are the machine SSOT for required IDs, enums, risk triggers, and required fields.

> **Legal disclaimer.** This standard structures engineering and governance review. It is not legal advice. High-risk decisions require human legal/counsel review recorded by opaque reference (for example a `PRIV-YYYYMMDD-NN` pointer or private record ID). Never commit confidential legal material to the repository. Re-verify statute text and enforcement dates with counsel before implementation; the AI Basic Act enforcement date recorded here was checked against law.go.kr (Act No. 20676, effective 2026-01-22; digital medical-device provision effective 2026-01-24).

## 1. Applicability

Apply this standard to any project, template, or workspace change that uses or enables AI/LLM capabilities, processes personal data, generates public content, makes or supports decisions affecting people, or exposes agents to tools with side effects. Every assessment records applicability per domain (`reviewed` or `not_applicable` with a rationale). `open` is a tracked gap and never satisfies a gate.

## 2. Design principles (SHALL)

1. **Screen all legal domains at design time.** Evaluate every domain in §3.1 before implementation; record evidence or a written `not_applicable` rationale.
2. **Design IT-audit controls before implementation.** Evaluate every control in §3.2 as a design deliverable, not a post-launch retrofit.
3. **Evidence over assertion.** Each row names an owner, review date, and concrete evidence (`path` or `ref`). `open` blocks promotion.
4. **Risk-tiered human oversight.** Derive the risk tier from triggers (§4); high-tier triggers require documented human/counsel review; critical actions require human-in-the-loop approval.
5. **Data responsibility and transparency.** Document lawful data acquisition/licenses, output ownership/indemnity positions, algorithmic fairness/self-preferencing checks, and AI-generated-content labeling/watermark and advertising-accuracy obligations.
6. **Jurisdiction extensibility.** Store `jurisdictions` as region/country codes and extend legal profiles (`docs/standards/ai-governance/jurisdictions/<CODE>.md`) without a schema change; KR is the baseline profile.

## 3. Review matrix

### 3.1 Legal and regulatory domains (`legal_domains`)

| Domain ID | Mandatory review questions | Minimum evidence |
|-----------|----------------------------|------------------|
| `labor_law` | Workplace AI monitoring/evaluation, automated employment decisions, worker consultation, working-time and safety impacts | Labor-law impact note / policy / counsel reference |
| `privacy` | Personal information processing basis, minimization, consent/notice, retention/deletion, de-identification, cross-border transfer, PIA/DPIA where applicable | Data map/lineage, privacy design checklist, retention/transfer note |
| `ai_basic_act` | High-impact AI applicability, transparency/disclosure, generative-output labeling, human oversight, risk management, incident response, domestic representative where applicable | AI-impact assessment, risk-management plan, transparency checklist |
| `ip_unfair_competition` | Lawful training-data collection/license, scraping restrictions, output ownership/third-party right indemnity, competitive-conduct risk | Data provenance/license record, terms/contract clause reference |
| `network_financial` | External SaaS/IaaS AI integration, data transfer/network-separation controls, financial-sector AI guideline and security review where applicable | Architecture/data-flow note, security review or control mapping |
| `fair_trade_labeling` | Algorithmic pricing/recommendation/ranking fairness, collusion/self-preferencing risk, AI-generated-content disclosure/watermark, advertising accuracy | Algorithm-feature inventory, disclosure/watermark design, advertising review |
| `industry_specific` | Sector approvals and safety standards (e.g., medical device, product liability, autonomous driving, energy, public sector) | Regime list and applicability rationale; counsel/domain review |

### 3.2 IT-audit design controls (`it_audit_controls`)

| Control ID | Mandatory design questions | Minimum evidence |
|------------|----------------------------|------------------|
| `data_governance` | Data source lineage/provenance, preprocessing history, bias assessment/mitigation, personal-data de-identification, retention and deletion | Lineage record/table, preprocessing log, bias test plan/results, retention policy |
| `audit_logging_traceability` | Capture prompt/input, model version/configuration, inference/output, tool/agent actions; tamper-evident storage (append-only/WORM/hash chain) and retention period | Logging schema, retention policy, integrity/tamper-evidence design, log access review |
| `access_control_hitl` | Least privilege, API-key/secret lifecycle and rotation, agent read/write/delete permissions, separation of duties, human approval for critical actions | Permission matrix, secret-management design, HITL flow and approval record design |
| `model_reliability_validation` | Hallucination controls/grounding, evaluation tests, data-drift and performance monitoring, adversarial/red-team defense, periodic AI impact assessment, risk-management plan | Test plan/results, red-team record, monitoring/drift design, impact-assessment and risk-plan references |

## 4. Risk tier and triggers

The schema's `x-ai-governance.riskTriggers` is the SSOT. `risk_tier` is derived as the maximum severity of the declared triggers (`low` when none):

- **High triggers** (require `legal_review.required = true`, `reviewer_role`, opaque `ref`, and `reviewed_at`): `autonomous_employment_evaluation`, `credit_or_financial_decision`, `medical_or_safety_function`, `biometric_analysis`, `public_sector_decision`, `education_student_evaluation`, `critical_infrastructure_or_transport_control`, `public_sector_or_large_scale_personal_data`.
- **Medium triggers** (documented owner/security review): `personal_data_processing`, `external_model_transfer`, `generative_public_content`, `user_facing_recommendation_or_ranking`, `agent_tool_side_effects`, `intellectual_property_training_data`.
- **Low**: no declared trigger.

## 5. Assessment artifact

Every assessed subject maintains `docs/ai-governance/assessment.json` (`scope: workspace|template|project`, `subject`, `jurisdictions`, `risk_tier`, `risk_triggers`, `updated_at`, `legal_domains`, `it_audit_controls`, `legal_review`, `notes`). Validation rules:

- `reviewed`: requires `owner`, valid `reviewed_at`, and non-empty evidence. `path` evidence resolves relative to the subject root and must exist; `ref` evidence is an identifier/reference (ticket/PR/private record pointer/URL) and is not resolved locally.
- `not_applicable`: requires `owner`, `reviewed_at`, and non-empty `rationale`.
- `delegated_to_project`: template scope only, requires `delegated_to: "project"` and a rationale naming the project obligation; project/workspace scope may not use it.
- `open`: tracking only; blocks beta→stable promotion and is a periodic-audit gap.
- Freshness: `reviewed_at` ≤365 days (≤180 days for high risk) at promotion/audit time. Staleness after promotion is a periodic-audit finding, never a retroactive promotion FAIL.
- Template scope assesses design-level controls only (default agent permissions/settings, HITL hooks, logging/audit hooks, secret/access posture, default model/prompt/config, generated-output handling); runtime/data controls are `delegated_to_project`.

## 6. Gate usage

- **Design gate:** new AI/data/automation designs include the legal and IT-audit impact in the design doc and update the affected assessment rows.
- **Beta→stable promotion:** readiness criterion R13 (`validate-variant-readiness.ts --deep --require-ready --record`) requires a complete template assessment and checklist row. Transitions on/after the implementation amendment date FAIL when R13 fails; pre-date stable templates soak as WARN.
- **Periodic audit:** `bun scripts/ai-governance-audit.ts --scope workspace,templates` (hosted weekly) and `--scope fleet` (local weekly) report gaps and regressions. Phase 2 (`--mode enforce`) is active per DEC-20261219-01; workspace/templates are backfilled, and fleet enforcement gaps are surfaced as findings/tickets without blocking unrelated per-project `/sync` runs.

## 7. Roles

| Role | Duty |
|------|------|
| PM / project owner | Own the assessment, assign row owners, track open gaps, escalate high-risk review |
| Architect | Ensure design principles and controls are in the design; resolve risk tier |
| Security-expert | Review access/secret/logging/audit controls |
| Domain expert / counsel | Review applicable legal domain; record human legal review reference for high risk |
| Auditor | Verify evidence, periodic audit findings, promotion gate integrity |

---

> **Layer scoping note (L1 delivered copy).** This file ships verbatim to scaffolded
> projects at `docs/standards/ai-governance-and-audit-standard.md`. In a project, the
> schema lives at `docs/ai-governance/assessment.schema.json` and the project
> assessment at `docs/ai-governance/assessment.json`; references to the origin
> workspace root describe provenance, not a local dependency. All behavioral rules
> apply unchanged at every layer.
