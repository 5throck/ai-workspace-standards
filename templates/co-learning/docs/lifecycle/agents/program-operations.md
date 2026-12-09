# Agent Governance Record — program-operations

## Overview

- **Agent Name**: program-operations
- **Role**: LMS program operations — cohorts, enrollment, progress, learner support, notifications
- **Phase**: production
- **Tier**: medium

## Phase History

- **2026-10-07**: Initial release — co-learning education-operations expansion
  (owner go same day).

## Acceptance Criteria

- [x] Defined in `agents/program-operations.md`
- [x] Follows standard agent frontmatter structure
- [x] Registered in AGENTS.md variant roster/details blocks and phase-gate table
- [x] Owner of skill `skills/lms-operations`

## Constraints

- Admin API only: no code changes, no direct data/ access (stream-boundary rules)
- Destructive or PII-bearing operations require explicit owner approval via PM
