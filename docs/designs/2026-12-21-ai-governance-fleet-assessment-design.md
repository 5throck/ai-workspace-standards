# Fleet AI governance assessment resolution — T-20261219-004

- **Spec id**: `2026-12-21-ai-governance-fleet-assessment-design`
- **Date**: 2026-12-21
- **Status**: implemented
- **Scope**: `Projects/co-*` project-scope `docs/ai-governance/assessment.json` resolution; `scripts/upgrade-project.ts` seed subject fix; local fleet enforce audit report.
- **Related**: `docs/designs/2026-12-19-ai-governance-and-audit-design.md`, `docs/standards/ai-governance-and-audit-standard.md`, `tickets/governance/T-20261219-004.yaml`, `DEC-20261219-01`.

## Context

The 2026-12-19 AI governance baseline accepted fleet project assessments as a residual: the 16 `Projects/co-*` repositories received the delivered standard, schema, and seeded `docs/ai-governance/assessment.json` in the fleet upgrade wave, but every seeded project assessment still had all eleven rows `open`, and local `ai-governance-audit.ts --scope fleet --mode enforce` failed all 16 subjects. One project (`co-newbiz`) also carried the wrong subject (`co-newbiz-upgrade-wt`) because its upgrade ran through a linked worktree and the seed used `basename(projectDir)`.

## Decision

1. **Resolve all 16 project-scope assessments** (`reviewed` or `not_applicable` only; `delegated_to_project` is template-scope only). Each project assessment records owner `pm`, review date `2026-12-21`, project-scope rationale, and existing project evidence paths (project context, `AGENTS.md`, `docs/security.md`, delivered governance/LLM standards, `.claude/settings.json`, plus project-specific security/authorization/ADR docs where present). Risk tier is `medium` with `agent_tool_side_effects`, consistent with the delivered variant template assessments. These are engineering governance screens, not legal advice; high-impact deployments must re-assess and escalate to human/counsel review.
2. **Deduplicate subject derivation in the seed**: `lib/ai-governance.ts` v1.0.2 exports pure `deriveAssessmentSubjectFromRemote(remoteUrl, dirName)`; `upgrade-project.ts` v1.142.0 passes the git `origin` remote URL (fallback `basename(projectDir)`), so an upgrade performed in a linked worktree seeds the canonical project name. Unit-pinned in `tests/unit/ai-governance.test.ts`.
3. **Verify with the local fleet enforce audit** and record the report at `docs/reports/2026-12-21-ai-governance-audit.md`.
4. **Close T-20261219-004** after the 16 project PRs merge and the enforce audit returns 16/16 pass.

## Per-project delivery

Each project received its own PR on its own repository lifecycle (15 merged through normal CI/auto-merge or documented billing-wall local-audit admin merge; co-newbiz via a clean checkout PR because its main working tree carried active foreign session work). Project-owned installs and unrelated project files were not modified.

## Verification

- `bun test tests/unit/ai-governance.test.ts tests/unit/upgrade-ai-governance-seed.test.ts` → pass (includes worktree-subject helper regression).
- Local validator: 16/16 fleet project assessments valid with 11/11 resolved rows and 0 open rows (after the final co-newbiz PR merge).
- `bun scripts/ai-governance-audit.ts --scope fleet --mode enforce --as-of 2026-12-21` → exit 0, 16/16 pass; report committed at `docs/reports/2026-12-21-ai-governance-audit.md`.
