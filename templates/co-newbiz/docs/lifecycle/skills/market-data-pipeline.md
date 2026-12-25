# market-data-pipeline Skill Lifecycle

## Metadata

- **Skill**: market-data-pipeline
- **Status**: active
- **Owner**: market-intelligence-agent
- **Created**: unrecorded

## Description

Implements the market-research activity (S1): sourcing, freshness checking and provenance recording of the market series that feed proxy-chain and market-sizing work. Does not estimate demand (systematic-market-sizing) or calibrate chains (proxy-industry-chain). Use when: "market data", "data pipeline", "data freshness", "series provenance".

## Phase History

| Date | From | To | Reason | Approver |
|------|------|----|--------|----------|
| unrecorded | - | experimental | Initial record derived from SKILL.md frontmatter | market-intelligence-agent |
| 2026-12-16 | experimental | production | Promoted to active: skill-existence bar met (distinct trigger, owner, non-trivial artifact); PM-approved recommendation | PM |
| 2026-12-24 | production | production | v1.2.1: restructured into the required skill sections and frontmatter fields; method unchanged | pending PR review |

## Acceptance Criteria

### Production Phase

- [x] Skill SKILL.md exists at `skills/market-data-pipeline/SKILL.md`
- [x] Frontmatter valid: name, description, status, scope, version, owner populated
- [x] Owner assigned: market-intelligence-agent
