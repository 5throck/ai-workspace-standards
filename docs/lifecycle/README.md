# Lifecycle Documentation

## Purpose

Records and governs the lifecycle of agents, skills, and scripts.

> **Coverage**: per-component records are maintained for every agent and skill. Per-script records under `scripts/` are optional and best-effort — currently 31 records under `docs/lifecycle/scripts/`. `scripts/SCRIPTS.md` is the Single Source of Truth for script lifecycle state (see [§6.5 Script Lifecycle](../constitution/06.5-script-lifecycle.md)).

## File Structure

```
docs/lifecycle/
├── README.md (this file)
├── agents/
│   ├── architect.md
│   ├── auditor.md
│   ├── automation-engineer.md
│   ├── contract-gate-engineer.md
│   ├── design-system-lead.md
│   ├── docs-writer.md
│   ├── i18n-specialist.md
│   ├── lifecycle-manager.md
│   ├── pm.md
│   ├── public-data-analyst.md
│   ├── scaffolding-expert.md
│   ├── security-expert.md
│   └── skill-graph-analyst.md
├── scripts/
│   ├── agent-lifecycle-audit.md
│   ├── agent-model-gate.md
│   ├── commit-message.md
│   ├── dev-sync.md
│   ├── error-handling.md
│   ├── generate-skill-lifecycle-records.md
│   ├── generate-variant.md
│   ├── generate-version-manifest.md
│   ├── hook-dedupe.md
│   ├── lifecycle-sync-audit.md
│   ├── new-project.md
│   ├── orca-dispatch.md
│   ├── orca-model-gate.md
│   ├── pre-push.md
│   ├── repo-integrity.md
│   ├── schema-validator.md
│   ├── skill-session-review.md
│   ├── ssrf.md
│   ├── sync-agent-mirrors.md
│   ├── sync-model-registry.md
│   ├── team-builder.md
│   ├── test-platform-parity.md
│   ├── test-runner.md
│   ├── upgrade-project.md
│   ├── validate-model-registry.md
│   ├── validate-pm-extends.md
│   ├── validate-templates.md
│   ├── variant-feature.md
│   ├── verify-memory.md
│   ├── verify-prompt-integrity.md
│   └── watchdog-automation-stop.md
├── skills/
│   ├── accessibility-audit.md
│   ├── adopt-project.md
│   ├── agent-lifecycle-manager.md
│   ├── api-documentation.md
│   ├── audit-workspace.md
│   ├── ci-triage.md
│   ├── context-commonization-review.md
│   ├── create-variant.md
│   ├── decision-write-integrity.md
│   ├── delegate-to-hub.md
│   ├── design-foundation.md
│   ├── design-token-adoption.md
│   ├── documentation-writing.md
│   ├── explain-me.md
│   ├── finishing-a-development-branch.md
│   ├── fleet-backport-commonization.md
│   ├── gateguard.md
│   ├── handbook-sync-audit.md
│   ├── k-dart.md
│   ├── k-ecos.md
│   ├── k-kosis.md
│   ├── k-krx.md
│   ├── k-law.md
│   ├── k-opendata.md
│   ├── meeting-facilitation.md
│   ├── meeting.md
│   ├── migrate-project.md
│   ├── model-migration.md
│   ├── new-project.md
│   ├── platform-command-lifecycle-manager.md
│   ├── platform-skill-lifecycle-manager.md
│   ├── project-resync.md
│   ├── project-review.md
│   ├── project-to-variant.md
│   ├── promote-variant.md
│   ├── release-template.md
│   ├── research-analysis.md
│   ├── script-lifecycle-manager.md
│   ├── security-scan.md
│   ├── service-design.md
│   ├── simulate-l3-to-variant-promotion.md
│   ├── simulate-pipeline.md
│   ├── simulate-project-creation.md
│   ├── skill-graph-analytics.md
│   ├── skill-lifecycle-manager.md
│   ├── source-command-commit-push-pr.md
│   ├── standup-synthesizer.md
│   ├── sync.md
│   ├── team-builder.md
│   ├── ticket-run.md
│   ├── token-usage-lint.md
│   ├── trail.md
│   ├── translate.md
│   ├── ui-ux-design-intelligence.md
│   ├── update-bun-packages.md
│   ├── upgrade-project.md
│   ├── validate-docs-links.md
│   ├── variant-feature.md
│   └── zod-contract-gate.md
└── templates/
    ├── co-abap.md
    ├── co-architect.md
    ├── co-consult.md
    ├── co-deck.md
    ├── co-design.md
    ├── co-develop.md
    ├── co-export.md
    ├── co-game.md
    ├── co-hr.md
    ├── co-learning.md
    ├── co-newbiz.md
    ├── co-news.md
    ├── co-price.md
    ├── co-safety.md
    ├── co-security.md
    ├── co-utility.md
    ├── co-work.md
    └── common.md
```

> **L1 records**: common-layer skill records live in `templates/common/docs/lifecycle/skills/`
> (`decision-record`, `evidence-ledger`, `handbook`, `i18n-audit`, `i18n-formatting`,
> `i18n-layout`, `i18n-locale-config`) and the common PM agent record in
> `templates/common/docs/lifecycle/agents/pm.md` — they are delivered with the L1 tree
> and are not duplicated here.

## Required Sections

Each `[agent/skill/template].md` file MUST include the following sections:

### 1. Creation Date

**Format**:
```markdown
Created: [YYYY-MM-DD]
```

**Purpose**: Records when the agent/skill was created

**Example**:
```markdown
Created: 2026-05-15
```

### 2. Phase History

**Format**:
```markdown
## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| [YYYY-MM-DD] | [from-phase] | [to-phase] | [reason] | [approver] |
```

**Purpose**: Tracks phase change history and records approvers

**Phases**:
- **design**: Initial design phase
- **review**: Review and validation phase
- **production**: Available for use in production environment
- **deprecated**: No longer in use (usually has a replacement)

**Vocabulary mapping (ADR-0099 era, SSOT)**: a template variant's `variant.json status: "stable"` is the same lifecycle state as this record's **production** phase (pre-production: variant `beta` ≡ record `review`). Record the state in both places consistently; a migration fast-track admission is ratified per [ADR-0099](../adr/0099-template-migration-admission-policy.md).

**`stable` requires the operational-readiness gate (ADR-0099 Amendment 1, 2026-12-07; Amendment 2, 2026-12-19)**: `stable` means the template can be used to run a project today, not only that its promotion was admitted. A `stable` transition is valid only with a recorded readiness report — `docs/lifecycle/readiness/<variant>.json`, produced by `bun scripts/validate-variant-readiness.ts --variant <variant> --deep --require-ready --record` — whose criteria all PASS (or are explicitly declared SKIP). `validate-templates.ts` check `RDG-01` fails a `stable` variant whose report has a FAIL, whose report predates the transition, or whose post-2026-12-07 transition has no report; pre-amendment stable variants are grandfathered with a WARN until the follow-up audit records them. Amendment 2 adds **R13 `ai-governance-audit`**: the template's `docs/ai-governance/assessment.json` must resolve all 7 legal/regulatory domains and 4 IT-audit controls and carry the checklist row; transitions on/after the implementation amendment date fail without it, pre-date stable templates soak as WARN, and `--require-ready` gates beta promotion intent. Admission (ADR-0099) and readiness are separate: a ratified migration or waiver still has to pass readiness.

**Example**:
```markdown
## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-05-15 | - | design | Initial creation | pm |
| 2026-05-20 | design | review | Design complete, ready for review | architect |
| 2026-05-25 | review | production | Acceptance criteria met | auditor |
```

### 3. Acceptance Criteria

**Format**:
```markdown
## Acceptance Criteria

### [Phase Name] Phase

- [x] [criterion-1]
- [x] [criterion-2]
- [ ] [criterion-3] (optional)
```

**Purpose**: Defines the satisfaction criteria for each phase

**Example**:
```markdown
## Acceptance Criteria

### Design Phase

- [x] Agent role clearly defined
- [x] Tier assignment justified
- [x] Dispatch protocol specified

### Review Phase

- [x] Architect reviewed design
- [x] No role overlap with existing agents
- [x] Template structure validated

### Production Phase

- [x] All acceptance criteria from review phase met
- [x] Successfully tested in real scenario
- [x] Documentation complete (README, examples)
```

### 4. Dependencies (Optional)

**Format**:
```markdown
## Dependencies

- [dependency-1]
- [dependency-2]
```

**Purpose**: Specifies dependencies on other agents/skills

**Example**:
```markdown
## Dependencies

- architect (for design validation)
- automation-engineer (for script implementation)
- skill-lifecycle-manager (for lifecycle tracking)
```

## Phase Transition Rules

### 1. Design → Review

**Trigger**: Approved by Architect or Domain Expert
**Requirements**:
- Agent role clearly defined
- Tier assignment justified
- Dispatch protocol specified
- No critical design gaps

**Approver**: Architect, Domain Expert, or PM

### 2. Review → Production

**Trigger**: Approved by Auditor after validating acceptance criteria
**Requirements**:
- All review phase acceptance criteria met
- Successfully tested in real scenario
- Documentation complete
- No known critical bugs

**Approver**: Auditor

### 3. Production → Design (Rollback)

**Trigger**: Lifecycle-manager initiates rollback when a fix is required
**Requirements**:
- Bug discovered that requires design change
- Feature addition that changes agent role
- Performance issue requiring architectural change

**Approver**: Lifecycle-manager, Architect

### 4. Production → Deprecated

**Trigger**: Replacement available or no longer needed
**Requirements**:
- New agent/skill replaces this one
- Or agent/skill no longer aligns with current architecture

**Approver**: PM, Architect

## Validation

### Automated Validation

**Scripts**:
- `scripts/validate-skills.ts`: Validates required sections in all `skills/*.md` files
- `scripts/validate-agents.ts`: Validates required sections in all `agents/*.md` files
- `scripts/validate-doc-folder.ts`: Confirms no lifecycle-related files exist in the workspace root

**Pre-commit hook**:
```bash
# .git/hooks/pre-commit
bun scripts/validate-skills.ts
bun scripts/validate-agents.ts
bun scripts/validate-doc-folder.ts
```

**Validation failures**:
- ❌ Missing required sections → commit blocked
- ⚠️ Optional sections missing → commit allowed with warning

### Manual Validation

**Before phase transition**:
1. Review phase history completeness
2. Verify all acceptance criteria met
3. Check dependencies are still valid
4. Ensure documentation is up-to-date

## Lifecycle Templates

### Agent Lifecycle Template

```markdown
# [Agent Name] Lifecycle

## Created

[YYYY-MM-DD]

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| [YYYY-MM-DD] | - | design | Initial creation | [creator] |

## Acceptance Criteria

### Design Phase

- [x] Agent role clearly defined
- [x] Tier assignment justified
- [x] Dispatch protocol specified
- [x] No role overlap with existing agents

### Review Phase

- [x] Architect reviewed design
- [x] No role overlap with existing agents
- [x] Template structure validated
- [x] Integration with workflow verified

### Production Phase

- [x] All review phase criteria met
- [x] Successfully tested in real scenario
- [x] Documentation complete
- [x] No known critical bugs

## Dependencies

- [dependency-1]
- [dependency-2]

## Metadata

- **Current Phase**: [design/review/production/deprecated]
- **Version**: [X.Y.Z]
- **Owner**: [agent-name]
- **Last Updated**: [YYYY-MM-DD]
- **Last Reviewer**: [reviewer-name]
```

### Skill Lifecycle Template

```markdown
# [Skill Name] Lifecycle

## Created

[YYYY-MM-DD]

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| [YYYY-MM-DD] | - | design | Initial creation | [creator] |

## Acceptance Criteria

### Design Phase

- [x] Skill purpose clearly defined
- [x] Trigger conditions specified
- [x] Examples provided
- [x] No overlap with existing skills

### Review Phase

- [x] Skill description ≥ 50 characters
- [x] ## Trigger or ## When to Use section exists
- [x] At least 1 example provided
- [x] Agent-skill version consistency checked

### Production Phase

- [x] All review phase criteria met
- [x] Successfully tested in real scenario
- [x] Documentation complete
- [x] No known critical bugs

## Dependencies

- [agent-dependency-1]
- [skill-dependency-2]

## Usage Statistics

- **First Used**: [YYYY-MM-DD]
- **Last Used**: [YYYY-MM-DD]
- **Total Invocations**: [count] (if tracked)

## Metadata

- **Current Phase**: [design/review/production/deprecated]
- **Version**: [X.Y.Z]
- **Owner**: [agent-name]
- **Last Updated**: [YYYY-MM-DD]
- **Last Reviewer**: [reviewer-name]
```

## Governance

### Phase Promotion Workflow

1. **Create** (Design phase):
   - Create agent/skill file
   - Create lifecycle document in `docs/lifecycle/`
   - Set phase to "design"

2. **Review**:
   - Submit for architectural review
   - Address feedback
   - Update lifecycle document with review history
   - Set phase to "review"

3. **Production**:
   - Auditor validates acceptance criteria
   - Update lifecycle document with promotion history
   - Set phase to "production"

4. **Rollback** (if needed):
   - Lifecycle-manager initiates rollback
   - Update lifecycle document with rollback reason
   - Set phase back to "design"

### Post-Promotion Tasks

**After promotion to production**:
- [ ] Update AGENTS.md (for agents)
- [ ] Update .claude/commands/ (for skills that are commands)
- [ ] Run integration tests
- [ ] Document in project CHANGELOG.md
- [ ] Archive meeting transcript (if from meeting)

## Maintenance

### Regular Reviews

**Quarterly review**:
- Check all production agents/skills for continued relevance
- Update dependencies if needed
- Validate acceptance criteria still met
- Archive or deprecate if no longer needed

### Deprecation Process

**When to deprecate**:
- Agent/skill replaced by newer version
- Agent/skill no longer aligns with current architecture
- Agent/skill has critical unfixable issues

**Deprecation steps**:
1. Update lifecycle document with deprecation reason
2. Set phase to "deprecated"
3. Document replacement (if any)
4. Update references in other files
5. Communicate deprecation to team

## Emergency Procedures

### Rollback Procedure

**If production agent/skill has critical issue**:

1. **Immediate rollback**:
   - Lifecycle-manager changes phase to "design"
   - Document rollback reason and timestamp
   - Notify team via meeting or PR comment

2. **Issue investigation**:
   - Architect investigates root cause
   - Auditor validates fix approach
   - Update lifecycle document with findings

3. **Re-promotion**:
   - Fix must pass full review → production cycle
   - Update lifecycle document with new promotion history
   - Ensure acceptance criteria updated if needed

### Hotfix Procedure

**For minor fixes without full rollback**:

1. **Document hotfix**:
   - Update lifecycle document Phase History
   - Note "hotfix" in reason column
   - Keep phase as "production"

2. **Validate**:
   - Auditor validates hotfix
   - Run targeted tests
   - Document in meeting transcript

3. **Monitor**:
   - Track hotfix effectiveness
   - Full review if issues persist
