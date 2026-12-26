# ai-governance-audit.ts Script Lifecycle

## Metadata

- **Script**: ai-governance-audit (scripts/ai-governance-audit.ts)
- **Status**: active
- **Version**: 1.1.0
- **Owner**: automation-engineer
- **Last Updated**: 2026-12-26
- **Note**: optional record (SCRIPTS.md is the lifecycle SSOT).

## Description

Periodic AI governance & IT-audit auditor (design `docs/designs/2026-12-19-ai-governance-and-audit-design.md`). Supports `--scope workspace|templates|fleet|all|comma-list`, `--mode baseline|enforce`, `--json`, `--report`, `--as-of`, `--root`. Fleet enumeration goes through `scripts/lib/fleet.ts` with an explicit SKIP when `Projects/` is absent. Unit-pinned by `tests/unit/ai-governance-audit.test.ts`.

## Phase History

| Date | From | To | Reason | Approver |
|------|------|----|--------|----------|
| 2026-12-19 | - | production | v1.0.0 initial release — workspace/templates/fleet baseline & enforce audit, schema-driven validation, weekly workflow + local runner hook | automation-engineer |
| 2026-12-26 | production | production | v1.1.0 — lists the rows each template delegates to the adopting project (design `docs/designs/2026-12-26-ai-governance-legal-delegation-design.md`) | automation-engineer |

## Adoption note

`adopt-project.ts` PHASE 5 delegates delivery to `upgrade-project.ts`, so adoption inherits the `docs/ai-governance/assessment.json` AI GOVERNANCE SEED behavior (rendered from `assessment.template.json`, add-if-missing, project-owned; template-scope assessment remains TEMPLATE_ONLY/never delivered).
