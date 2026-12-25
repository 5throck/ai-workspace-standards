# deal-execution-playbook Skill Lifecycle

## Metadata

- **Skill**: deal-execution-playbook
- **Status**: active
- **Owner**: brownfield-agent
- **Created**: unrecorded

## Description

Implements the route-strategy (S4) and deal-shape-evaluation (S7) activities: turning the selected route and deal shape into an execution sequence of counterparties, approvals and dependencies. Does not structure a JV (jv-structuring) or source partners (partner-sourcing-strategy). Use when: "deal execution", "closing steps", "execution playbook", "deal shape evaluation".

## Phase History

| Date | From | To | Reason | Approver |
|------|------|----|--------|----------|
| unrecorded | - | experimental | Initial record derived from SKILL.md frontmatter | brownfield-agent |
| 2026-12-16 | experimental | production | Promoted to active: skill-existence bar met (distinct trigger, owner, non-trivial artifact); PM-approved recommendation | PM |
| 2026-12-24 | production | production | v1.2.2: restructured into the required skill sections and frontmatter fields; method unchanged | pending PR review |

## Acceptance Criteria

### Production Phase

- [x] Skill SKILL.md exists at `skills/deal-execution-playbook/SKILL.md`
- [x] Frontmatter valid: name, description, status, scope, version, owner populated
- [x] Owner assigned: brownfield-agent
