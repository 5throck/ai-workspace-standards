# legal-risk-register Skill Lifecycle

## Metadata

- **Skill**: legal-risk-register
- **Status**: active
- **Owner**: risk-officer
- **Created**: unrecorded

## Description

Implements the risk-review activity (S11) for entity and group investment review: consolidates open legal findings from DD into a register with severity and mitigation status for the IC package. Does not perform legal due diligence (legal-due-diligence) or statute research (k-law). Use when: "legal risk register", "legal issues", "risk register", "IC legal risk summary".

## Phase History

| Date | From | To | Reason | Approver |
|------|------|----|--------|----------|
| unrecorded | - | experimental | Initial record derived from SKILL.md frontmatter | risk-officer |
| 2026-12-16 | experimental | production | Promoted to active: skill-existence bar met (distinct trigger, owner, non-trivial artifact); PM-approved recommendation | PM |
| 2026-12-24 | production | production | v1.1.2: restructured into the required skill sections and frontmatter fields; method unchanged | pending PR review |

## Acceptance Criteria

### Production Phase

- [x] Skill SKILL.md exists at `skills/legal-risk-register/SKILL.md`
- [x] Frontmatter valid: name, description, status, scope, version, owner populated
- [x] Owner assigned: risk-officer
