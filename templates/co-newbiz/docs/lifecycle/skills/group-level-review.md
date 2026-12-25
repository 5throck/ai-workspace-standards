# group-level-review Skill Lifecycle

## Metadata

- **Skill**: group-level-review
- **Status**: active
- **Owner**: group-review-agent
- **Created**: unrecorded

## Description

Implements the group-review activity (S11) of `group-investment-review`: ranks concurrent proposals for Group IC and screens portfolio overlap at group level, distinct from entity-level review. Does not cover portfolio-fit scoring (portfolio-fit-assessment) or affiliate transaction screens (intra-group-transaction-compliance). Use when: "group review", "group IC", "proposal ranking", "capital allocation priority".

## Phase History

| Date | From | To | Reason | Approver |
|------|------|----|--------|----------|
| unrecorded | - | experimental | Initial record derived from SKILL.md frontmatter | group-review-agent |
| 2026-12-16 | experimental | production | Promoted to active: skill-existence bar met (distinct trigger, owner, non-trivial artifact); PM-approved recommendation | PM |
| 2026-12-24 | production | production | v1.1.2: restructured into the required skill sections and frontmatter fields; method unchanged | pending PR review |

## Acceptance Criteria

### Production Phase

- [x] Skill SKILL.md exists at `skills/group-level-review/SKILL.md`
- [x] Frontmatter valid: name, description, status, scope, version, owner populated
- [x] Owner assigned: group-review-agent
