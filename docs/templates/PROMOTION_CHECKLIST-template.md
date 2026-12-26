# Promotion Checklist Template

**Version**: 1.2.0
**Purpose**: Define 8 criteria for variant promotion from Phase A (Prototype) to Phase C (Template Creation)
**Usage**: Copy this file to `Projects/[variant-name]/PROMOTION_CHECKLIST.md` and verify each criterion before promotion

---

## Promotion Checklist

Use this checklist to verify your variant is ready for promotion from Phase A (Prototype Development) to Phase C (Template Creation).

**Promotion Decision**: [ ] PASS / [ ] FAIL
**Reviewed By**: [Name]
**Review Date**: YYYY-MM-DD

---

### Criteria 1: Folder Structure Compliance

**Objective**: Variant follows workspace folder structure standards.

**Checklist**:
- [ ] Root configuration files present (`CLAUDE.md`, `GEMINI.md`, `AGENTS.md`, `CHANGELOG.md`)
- [ ] `agents/` directory contains all variant-specific agents
- [ ] `skills/` directory contains all variant-specific skills
- [ ] Variant-specific directories (e.g., `regulations/`, `industry-profiles/`) properly structured
- [ ] Country profiles (if shipped): `country_config` declared in `variant.json` with a `supported` list and `default: null` (region-neutral default), and every `supported` code has a `docs/countries/<CODE>.md` profile whose frontmatter `code` matches
- [ ] Country-specific assets (skills, env keys) registered in `country_scoped_assets` in both schema copies (`docs/workspace-schema.json` and `templates/common/docs/workspace-schema.json`) - never shipped unregistered; no variant-local forks of registry-governed scoped skills
- [ ] Docs and agents anchor to a jurisdiction only via the active country profile or explicit `(CC: ...)` markers - no hardcoded target-jurisdiction assumptions in region-neutral default paths
- [ ] **Context purified**: project-specific sections removed from the project's `docs/context.md` and moved into `docs/<variant>.context.md`; no `templates/<variant>/docs/context.md` exists (WS-07); the pipeline's Phase 4.7 purification gate passed
- [ ] `_ORIGIN.md` lists files copied from workspace root
- [ ] `_COMMON_VERSION.md` contains workspace common version snapshot

**Pass Criteria**: All items checked ✅

**Fail Criteria**: Any item unchecked ❌ → Fix folder structure before promotion

---

### Criteria 2: Agent Completeness

**Objective**: All required agents defined with proper 3-section structure.

**Checklist**:
- [ ] Variant-specific agents defined in `agents/`
- [ ] Each agent follows 3-section structure:
  - [ ] Section A: Role & Responsibility (platform-agnostic)
  - [ ] Section B: Claude Code Integration (skills, tools, Agent tool)
  - [ ] Section C: Antigravity Integration (activate_skill, agent_manager, tools)
- [ ] `AGENTS.md` includes variant agent roster
- [ ] PM agent (pm.md) includes variant context if needed

**Pass Criteria**: All agents have complete 3-section structure ✅

**Fail Criteria**: Any agent missing sections or incomplete ❌ → Complete agent definitions before promotion

---

### Criteria 3: Skill Completeness

**Objective**: All required skills defined with platform parity.

**Checklist**:
- [ ] Variant-specific skills defined in `skills/`
- [ ] Each skill has complete SKILL.md frontmatter:
  - [ ] `name`: Skill identifier
  - [ ] `description`: 1-line summary
  - [ ] `owner`: Responsible agent
  - [ ] `version`: Semantic version
  - [ ] `last_reviewed`: Review date
  - [ ] `metadata.type`: Skill type (process, domain, etc.)
  - [ ] `triggers`: Invocation triggers
- [ ] Skills work on both Claude Code and Antigravity
- [ ] No platform-specific hard-coded dependencies

**Pass Criteria**: All skills complete and platform-agnostic ✅

**Fail Criteria**: Any skill incomplete or platform-specific ❌ → Fix skill definitions before promotion

---

### Criteria 4: Common Drift Prevention

**Objective**: Files from workspace common/ are tracked and versioned.

**Checklist**:
- [ ] `_ORIGIN.md` exists and lists all files copied from workspace root
- [ ] `_COMMON_VERSION.md` exists and contains:
  - [ ] Workspace common version (from `scripts/SCRIPTS.md`)
  - [ ] Git commit hash of workspace root at copy time
- [ ] No drift: Files from common/ are still in sync with workspace root
- [ ] If drift detected: Document reasons and justify deviation

**Pass Criteria**: Common drift tracked and justified ✅

**Fail Criteria**: `_ORIGIN.md` or `_COMMON_VERSION.md` missing ❌ → Create tracking files before promotion

---

### Criteria 5: Platform Parity

**Objective**: Variant works on both Claude Code and Antigravity platforms.

**Checklist**:
- [ ] All agents have 3-section structure (Section A/B/C)
- [ ] All skills are platform-agnostic
- [ ] No Claude-only or Antigravity-only hard-coded dependencies
- [ ] Platform-specific code properly isolated (Section B vs Section C)
- [ ] Run `bun run scripts/verify-platform-lifecycle.ts` → All checks pass

**Pass Criteria**: Full platform parity achieved ✅

**Fail Criteria**: Platform-specific code not isolated ❌ → Fix platform parity before promotion

---

### Criteria 6: Documentation Completeness

**Objective**: All required documentation present and up-to-date.

**Checklist**:
- [ ] Platform config (`CLAUDE.md` / `GEMINI.md`) inherited from `templates/common/` (no variant-local copies — removed by design in commit `2d860f05`)
- [ ] `AGENTS.md` includes variant agent roster
- [ ] `docs/<variant>.context.md` carries the variant-specific sections extracted at promotion (purification ledger in `_pipeline_report.json`)
- [ ] `CHANGELOG.md` exists with [Unreleased] section
- [ ] `memory/[variant-name]-plan.md` (design document) complete
- [ ] `PROMOTION_CHECKLIST.md` (this file) complete

**Pass Criteria**: All documentation files present ✅

**Fail Criteria**: Any documentation file missing ❌ → Complete documentation before promotion

---

### Criteria 7: Test Coverage

**Objective**: Basic integration tests pass to validate variant functionality.

**Checklist**:
- [ ] Run `bun run scripts/audit.ts` → All checks pass
- [ ] Run `bun run scripts/validate-templates.ts` → No errors (if template exists)
- [ ] Run `bun run scripts/verify-platform-lifecycle.ts` → Platform parity confirmed
- [ ] Manual test: Invoke variant-specific skill → Works correctly
- [ ] Manual test: Dispatch variant-specific agent → Works correctly

**Pass Criteria**: All tests pass ✅

**Fail Criteria**: Any test fails ❌ → Fix issues before promotion

---

### Criteria 8: AI Governance & IT Audit Readiness

**Objective**: The relevant laws and regulations are reflected in the template so that the adopting individual or organization can review them, and beta→stable promotion is blocked until the assessment is resolved.

**Checklist**:
- [ ] `docs/ai-governance/assessment.json` exists and validates against `docs/ai-governance/assessment.schema.json`
- [ ] All seven legal/regulatory domains and four IT-audit controls are `reviewed` with evidence, `not_applicable` with a written rationale, or delegated; no `open` rows
- [ ] A template delegates use, not its own behaviour: a template-scope row about use may be `delegated_to_project` (with `owner`, `reviewed_at` and a rationale naming the project obligation; a legal row also names the laws per jurisdiction and what the adopter must check); `access_control_hitl` describes the template's own behaviour and may not be delegated
- [ ] High-risk triggers carry human/counsel `legal_review` with opaque reference and date
- [ ] `bun scripts/validate-variant-readiness.ts --variant <co-name> --deep --require-ready --record` reports R13 PASS

**Pass Criteria**: R13 PASS with a committed readiness report (`docs/lifecycle/readiness/<variant>.json`)

**Fail Criteria**: Missing/invalid/open assessment or R13 FAIL ❌ → Complete the assessment before promotion

---

## Promotion Decision

### Summary

| Criterion | Status | Notes |
|-----------|--------|-------|
| 1. Folder Structure Compliance | [ ] PASS / [ ] FAIL | |
| 2. Agent Completeness | [ ] PASS / [ ] FAIL | |
| 3. Skill Completeness | [ ] PASS / [ ] FAIL | |
| 4. Common Drift Prevention | [ ] PASS / [ ] FAIL | |
| 5. Platform Parity | [ ] PASS / [ ] FAIL | |
| 6. Documentation Completeness | [ ] PASS / [ ] FAIL | |
| 7. Test Coverage | [ ] PASS / [ ] FAIL | |
| 8. AI Governance & IT Audit Readiness | [ ] PASS / [ ] FAIL | |

### Overall Decision

**[ ] PASS** → Proceed to Phase C (Template Creation)
**[ ] FAIL** → Rollback to Phase A (fix issues and repeat refinement)

### Decision Notes

[Additional comments, justifications for failures, or promotion conditions]

---

## References

- Variant Creation Workflow: `docs/guides/variant-creation-workflow.md`
- Workspace Audit Script: `scripts/audit.ts`
- Platform Validation: `scripts/verify-platform-lifecycle.ts`

---

*Template Owner: pm*
*Last Updated: 2026-12-26*
