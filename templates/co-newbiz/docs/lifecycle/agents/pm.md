# Agent Governance Record — pm

## Overview

- **Agent Name**: pm
- **Formal Name**: Project Manager (PM) Agent
- **Role**: Orchestrates multi-agent workflows and enforces the PM Gateway quality gates; acts as New Business Review Lead
- **Phase**: production
- **Domain**: _core
- **Tier**: medium

## Scope

Cross-team orchestrator and sole user entry point for the co-newbiz variant. Owns triage, workflow selection, specialist dispatch, quality-gate enforcement, and governance workflow. Inherits the common PM body via `extends` and supplies variant-specific governance, roster and dispatch deltas.

## Phase History

- **2026-08-19**: Initial release as the project PM agent during the co-newbiz Stage 0.2 agent roster build-out.
- **2026-12-24**: Template consolidation to version 1.4.8 — variant governance workflow override (process/flow.spec.yaml gate authority, human-only gate verdicts, finalization via `/sync` hand-off) aligned with the exported template.
- **2026-12-26**: Governance record added for template readiness R6 (T-20261226-001); role/domain frontmatter documented as co-newbiz PM metadata (T-20261226-004).

## Acceptance Criteria

- [x] Defined in `agents/pm.md` with `extends` to the common PM agent and variant governance override
- [x] Carries variant frontmatter (`name`, `variant`, `role`, `domain`, `status`, `version`, `tier`, `last_updated`)
- [x] Registered in `AGENTS.md` roster and `variant.json` agents list
- [x] Carries a `docs/lifecycle/agents/pm.md` governance record
- [ ] Exercised in a real engagement (pending)
