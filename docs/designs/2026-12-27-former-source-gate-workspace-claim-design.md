# Former-Source Gate: Seed-Only Workspace Files

- **Status**: implemented
- **Date**: 2026-12-27
- **Scope**: `scripts/upgrade-project.ts` (the former-source baseline gate) and its tests.

## Context

A project that was the source of a variant template needs a delivery baseline for every
variant file it holds a different copy of, so an upgrade cannot overwrite newer source work
(`2026-12-23-co-newbiz-variant-template-design.md` §9.3).

The gate skips the policies `PROJECT_STATE`, `TEMPLATE_ONLY`, `ADD_IF_MISSING` and
`PRESERVE`. It does not skip `WORKSPACE`. The TEMPLATE TREE SYNC pass never overwrites an
existing `WORKSPACE` file (`SEED_SKIP`). A former source was therefore refused for
`docs/lifecycle/agents/pm.md`, a file the upgrade would not touch.

## Decision

The gate also skips `WORKSPACE` files, except `docs/lifecycle/skills/`. The skills pass can
rewrite a skill lifecycle record when it delivers the skill
(`reconcileSkillLifecycleRecord`), so those records still need a baseline.

## Alternatives rejected

- Skip every `WORKSPACE` file: a differing skill record could be rewritten without warning.
- Record a baseline for the file in the project: it works around the gate in one project and
  leaves the false refusal for the next former source.

## Verification

- `tests/unit/upgrade-variant-delivery.test.ts`: a differing agent lifecycle record is not
  listed by the gate; a differing skill lifecycle record is.
