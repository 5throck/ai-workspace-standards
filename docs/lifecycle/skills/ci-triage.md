# Ci-Triage Skill Lifecycle

## Metadata
- **Skill**: ci-triage
- **Status**: active
- **Version**: 0.2.2
- **Created**: 2026-09-08
- **Last Updated**: 2026-12-06

## Description
Lightweight CI / audit / scaffold failure triage loop: deterministic reproduction,
minimal repro, provenance tracing, root-cause fix, re-verification with a
validator-hardening ratchet. Pilot from the 2026-09-08 project-review ecosystem
gap analysis (design: docs/designs/2026-09-08-ci-triage-skill-design.md).

## Changelog

- **0.2.2** (2026-12-06): patch bump — Step 5's governance-closure example now passes `--evidence "<check> → <outcome>"`, matching the `done` close-path guidance (spec 2026-12-06-ticket-completion-evidence-design amendment §13).

- **0.2.1** (2026-11-26): patch bump — port the canonical L0-only ticket.ts note (co-develop wording, adjudication rows 2-3) template-side so both divergent project wordings converge (pair-program row P1, design 2026-11-26-skill-drift-structural-fixes-design.md).

- **0.2.0** (2026-10-04): minor bump — adds Step 6 "Merge with CI watch" merge-time healing loop (T-20261004-006).

- **0.1.2** (2026-09-21): patch bump — deliver accumulated template content that predated this version to the fleet (equal-version content drift measured 2026-09-21; upgrade-project 1.37 UPDATE delivery).

- **0.1.1** (2026-09-21): patch bump — deliver accumulated template content that predated this version to the fleet (equal-version content drift measured 2026-09-21; upgrade-project 1.37 UPDATE delivery).
- 2026-09-08: 0.1.0 — initial pilot version

## Dependencies
- project-review (escalation path for multi-domain failures)
- sync (fix landing pipeline)
- scripts/ticket.ts (validator-hardening ratchet tickets)

## Phase History
| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-09-08 | - | production | Pilot created from project-review v1.2.0 ecosystem gap analysis; procedure codified from 2026-09-07 proven practice | pm |

## Acceptance Criteria

### Active Phase
- [x] SKILL.md exists at `skills/ci-triage/SKILL.md`
- [x] Frontmatter valid; triggers distinct from project-review's
- [x] Design doc present (docs/designs/2026-09-08-ci-triage-skill-design.md)
- [x] Registered in docs/VERSION_MANIFEST.md and distributed to platform mirrors
- [ ] First real triage invocation recorded (pilot success criterion)

## Usage Statistics
- **First Used**: (pending first invocation)
- **Last Used**: —
- **Total Invocations**: 0

## Metadata
- **Current Phase**: production
- **Version**: 0.2.2
- **Owner**: pm
- **Last Updated**: 2026-12-06
- **Last Reviewer**: pm
