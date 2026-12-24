# Agent Governance Record — process-governance-manager

## Overview

- **Agent Name**: process-governance-manager
- **Formal Name**: Process Governance Manager
- **Role**: Functional-domain lead and process authority — design and review owner of the rules the pipeline runs on, not a dispatcher
- **Phase**: production
- **Domain**: functional / _lead
- **Tier**: high

## Scope

Domain lead for functional. Owns the five-layer governance document hierarchy (policy/procedure/guideline/checklist/template), the RAG scoring framework, and control over how regulation changes propagate into the system.

## Phase History

- **2026-08-19**: Initial release. Created during Stage 0.2 (agent roster build-out) per design v1.0 section 5.
- **2026-10-25**: Definition rewritten from stub to the canonical 9-section standard (design 2026-10-25-agent-and-context-ssot-upgrade, v1.0.0 → v1.1.0): Legal Basis / Role / Responsibilities / Protocols / Constraints / Meeting Participation / Engagement Context / Deliverable Standards / Special Instructions; frontmatter gains role, color, examples, phases, handoff wiring, required_skills.

- **2026-12-17**: v1.2.0 — read-only gate-precheck/staleness-report/execution-brief workflow; decision-record and evidence-ledger mapped.

## Acceptance Criteria

- [x] Defined in `agents/process-governance-manager.md`
- [x] Carries `lifecycle` frontmatter with `phase` and `governance`
- [x] Validated by `scripts/validate-agents.ts`
- [x] Registered in `AGENTS.md` roster
- [ ] Exercised in a Stage 1 planning meeting

## References

- Design of record: [`docs/designs/2026-08-19-co-newbiz-design_ko.md`](https://github.com/5throck/ai-workspace-standards/blob/main/docs/designs/2026-08-19-co-newbiz-design_ko.md) section 5
