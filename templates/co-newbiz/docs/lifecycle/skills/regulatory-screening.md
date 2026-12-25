# regulatory-screening Skill Lifecycle

## Metadata

- **Skill**: regulatory-screening
- **Status**: active
- **Owner**: legal-counsel
- **Created**: unrecorded

## Description

Implements step 6.5 of `brownfield-dd` and the regulatory screens of S7 and S9: regional labor law review, works council and employment transfer regimes, plus foreign-investment and sanctions screens, read from the region profile and confirmed against source texts. Does not cover merger control filings (antitrust-screening) or certification (certification-roadmap). Use when: "regional labor law review", "works council", "employment transfer regime", "regulatory screening".

## Phase History

| Date | From | To | Reason | Approver |
|------|------|----|--------|----------|
| unrecorded | - | experimental | Initial record derived from SKILL.md frontmatter | legal-counsel |
| 2026-12-16 | experimental | production | Promoted to active: skill-existence bar met (distinct trigger, owner, non-trivial artifact); PM-approved recommendation | PM |
| 2026-12-24 | production | production | v1.1.3: restructured into the required skill sections and frontmatter fields; method unchanged | pending PR review |

## Acceptance Criteria

### Production Phase

- [x] Skill SKILL.md exists at `skills/regulatory-screening/SKILL.md`
- [x] Frontmatter valid: name, description, status, scope, version, owner populated
- [x] Owner assigned: legal-counsel
