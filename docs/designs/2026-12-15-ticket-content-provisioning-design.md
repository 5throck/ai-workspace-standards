# Ticket Content Denylist Provisioning Guide and Missing-File Behavior

- **Spec ID**: `2026-12-15-ticket-content-provisioning-design`
- **Status**: Implemented
- **Date**: 2026-12-15
- **Ticket**: T-20261214-007
- **Scope**: `docs/guides/ticket-content-provisioning.md` (new),
  `scripts/lib/ticket-content-config.ts` v1.1.0 (warning text + guide pointer),
  `scripts/SCRIPTS.md`, `tests/unit/ticket-content-guard.test.ts`
- **Related**: ADR-0110; `docs/designs/2026-12-02-no-security-sensitive-tickets-design.md`
  §5.4.4 (denylist location/format and the missing-file warning) and §12 OQ3
  (CI stays pattern-only)

## Problem

`readSensitiveTerms()` in `scripts/lib/ticket-content-config.ts` returns
`{ terms: [], warning: "Sensitive terms file missing; denylist checks
skipped" }` when the private file is absent. Observed on 2026-12-14:
`ticket.ts create` printed the warning and the `D:` hard-block family could not
fire, while no setup or onboarding document existed (the only mention was
the design doc §5.4.4). The gate file sets all three families to `shadow`, so
even a provisioned list would only report findings until the OQ4 soak flip.

## Decision

1. **Document the provisioning procedure** in
   `docs/guides/ticket-content-provisioning.md`: private directory and file
   permissions (`700`/`600`), UTF-8 one-term-per-line format with `#` comments,
   path resolution order (`AIWS_SENSITIVE_TERMS_FILE` → `$XDG_CONFIG_HOME` →
   `~/.config`), the outside-every-git-working-tree requirement and how the
   resolver enforces it (symlink-resolved ancestor probe with `GIT_*` env
   stripped), verification commands, and the current `shadow` mode context.
   The guide does not prescribe or list any client terms.
2. **Missing-file behavior is explicit**: keep the existing visible
   degradation — one `[ticket-content] WARN` line per process/run, skip only the
   `denylist` family (`patterns` and `keywords` still evaluate), never silent
   and never refuse. This matches design §5.4.4 and ADR-0110 OQ3 (CI stays
   pattern-only). A path inside a git working tree stays a fail-closed config
   error.
3. **Make the warning self-locating**: `ticket-content-config.ts` v1.1.0
   appends `(see docs/guides/ticket-content-provisioning.md)` to the warning
   string and documents the decision in its header. Tests assert the pointer.

## Alternatives rejected

- **Refuse when the file is missing** — rejected: breaks every non-owner
  machine and CI, contradicting OQ3's pattern-only CI ruling.
- **Degrade silently** — rejected: a missing denylist would look like a clean
  guard; §5.4.4 requires a visible WARN.
- **Commit a sample or salted-hash denylist** — rejected for the reasons in
  design §4 D2 (publishes the names or exposes a dictionary-attackable list).
- **Flip the denylist family to `enforce` here** — out of scope; OQ4 requires
  14+ days in shadow, 10+ writes, zero unexplained would-blocks, and a decision
  record. Provisioning the file is a prerequisite, not the flip.

## Tests

`tests/unit/ticket-content-guard.test.ts`: missing-file warning is truthy and
names the provisioning guide path; existing git-working-tree refusal and
`GIT_DIR` isolation cases stay green.
