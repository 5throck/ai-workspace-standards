---
title: Outside-project dry-run consent guidance
status: implemented
date: 2026-12-03
---

# Outside-project dry-run consent guidance

## Problem

T-20261203-010 reports that an unattended dry run of a checkout outside
`Projects/` waits at a confirmation prompt. The engine already accepts `--yes`
for this case, including when standard input remains open, but the upgrade
skill describes this flag only for a missing version marker.

## Decision

Document `--yes` as the explicit scripted consent for both the outside-target
confirmation and the missing-version confirmation, and give a dry-run example.
Preserve the outside-target warning and the default confirmation in dry-run and
apply modes. The realpath guard design requires the prompt even for previews:
an unintended target can otherwise produce a plausible but misleading plan.

## Acceptance

- The upgrade skill describes both effects of `--yes` and gives the unattended
  outside-target dry-run command.
- A real child process with its standard input kept open, an external fixture,
  and `--dry-run --yes` exits without waiting for either confirmation.
- The same guard continues to refuse closed input without explicit consent.
- The dry-run fixture's files are unchanged.

## References

- `docs/designs/2026-09-16-upgrade-target-realpath-guard-design.md` §4.2
- `tickets/governance/T-20261203-010.yaml`
