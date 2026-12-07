# Governance Record Fixes — Constitution/Templates Audit Follow-up

- **Spec ID:** `2026-12-08-governance-record-fixes-design`
- **Status:** Implemented
- **Date:** 2026-12-08
- **Scope:** L0 governance prose (`CONSTITUTION.md`, `docs/constitution/**`, `docs/governance/**`, `AGENTS.md`, `agents/pm.md`, `templates/common/**`) plus one script fix (`scripts/test-platform-parity.ts`). Docs-only except the parity checker.
- **Related:** `docs/adr/0102-agent-tier-scalar-declaration.md`, `docs/adr/0103-hub-spoke-delegation-channel.md`, `docs/adr/0105-unified-batch-runner.md` (Decision 2 + Amendments 2026-12-06/07), `docs/adr/0106-*` (merge gate), `docs/decisions/DEC-20261206-01.md`.

## Summary

Three read-only audits (code/services, templates, constitution) surfaced a class of defects where
a governance doc states a rule that the code no longer implements, or states a count/name that
drift left stale. Left alone, these rot into contradictory instructions across platforms, because
Codex and Hermes sessions read different rule sets than Claude/Gemini. This change makes the
**code the source of truth** and rewrites the docs to match, without weakening any gate.

The design follows one principle: keep `CONSTITUTION.md` thin. Only items 2–5 add normative text
(the gate-bypass prohibition, §8.20 fixture containment, hub-and-spoke authority, decision-record
duty); every other item is a correction to existing prose pointing at the already-implemented
mechanism.

## Requirements

1. `CONSTITUTION.md §3` must not read as a literal deadlock of every `/sync` PR. It must name the
   four mechanical carve-outs `scripts/merge-gate.ts` v1.3.0 evaluates/skips, and confirm everything
   else still holds.
2. `CONSTITUTION.md §3` must carry one platform-neutral gate-bypass prohibition binding every
   session (today only the per-platform files carry it).
3. `CONSTITUTION.md §8.20` must document the fixture-containment rule already enforced by
   `dev-sync.ts` steps 4.88 / 6.4.
4. `CONSTITUTION.md §5.5` must state the hub-and-spoke authority norm and the decision-record duty.
5. `CONSTITUTION.md §5.6` must use the canonical agent state `archived` (not `retired`).
6. `docs/constitution/05-multi-agent-architecture.md` must stop contradicting ADR-0102
   (`model` field), the PM tier (`medium`), the model registry, and the variant count (16).
7. `docs/governance/pr-workflow.md` merge rules must describe the merge-gate model, not a
   non-existent auto-merge-on-approvals model.
8. `docs/governance/pm-orchestrator-parameters.md` must not grant PM direct edits the
   `pm-dispatch-gate.ts` and §5.5 forbid.
9. No governance doc may tell readers to run the non-existent `/new-project` command or to add
   `Co-Authored-By` trailers.
10. `scripts/test-platform-parity.ts` and `docs/governance/platform-parity-rules.md` must not
    hardcode five variants when `templates/` holds 16.
11. `docs/governance/LIFECYCLE_GOVERNANCE.md` must reflect that `audit.ts` calls
    `verify-scripts.ts` and `readme-lifecycle-audit.ts`, and must reconcile 5 vs 8 domains.
12. Dead `AGENTS.md §5.1.1` pointers must resolve to
    `docs/governance/agents/execution-plan-templates.md §5.1.1`.
13. The competing branch-type lists (`feat/`, `fix/`, `release/`, `hotfix/`, `skill-update/`) must be
    labelled as borrowed conventions not used by the `pr/<YYYYMMDD-HHmmss>-<slug>` pipeline.

## Decision

Apply each correction at the file that owns it. Cite the enforcing code in the PR body so a
reviewer can verify the doc against the implementation. Do not change any gate's behaviour; the
only code change (`test-platform-parity.ts`) widens coverage from 5 to all `templates/co-*`
variants, which can only add checks, never remove one.

## Consequences

- Every session, on every platform, reads the same gate-bypass prohibition and fixture rule.
- The parity checker now covers all 16 variants; a new variant is covered the day it lands.
- The lifecycle matrix is honest: L0 Script and README domains are active, not gaps.
- `docs/governance/**`, `AGENTS.md`, and `CONSTITUTION.md` are under the protected-path floor, so
  this PR is held for human merge by design. It lands only on explicit owner authorisation.

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — reads the same docs | N/A |
| Antigravity (GEMINI.md) | None — the gate-bypass rule now lives in the shared `CONSTITUTION.md` all platforms read; `GEMINI.md` was not edited | N/A |
| templates/common | Propagation required: the `templates/common/agents/pm.md` finalization line drops the `Co-Authored-By` phrase; `templates/common/docs/context.md` intentional-duplicate marker re-seeded after the §3 edit | `templates/common/agents/pm.md`, `templates/common/docs/context.md`, `templates/common/docs/variant.context.template.md` |

## Acceptance Criteria

- [x] `bun scripts/audit.ts` passes.
- [x] `bun scripts/audit.ts --spec-check` passes.
- [x] `bun scripts/verify-adr-governance.ts --strict` exits 0 (intentional-duplicate markers re-seeded).
- [x] `bun scripts/typecheck.ts` at baseline (0 errors).
- [x] `bun scripts/test-platform-parity.ts` passes and derives the L2 list from `templates/co-*`.
- [x] No `templates/**/*.md` line references `CONSTITUTION.md` (audit rule preserved).
