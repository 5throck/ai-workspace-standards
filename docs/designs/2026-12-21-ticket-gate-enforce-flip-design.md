---
status: implemented
---

# Ticket Gate Default Enforcement Flip (T-20261214-004)

- **Status**: implemented
- **Date**: 2026-12-21
- **Spec id**: `2026-12-21-ticket-gate-enforce-flip-design`
- **Ticket**: `T-20261214-004` (supersedes `T-20261206-003`; ruling `DEC-20261214-01`)
- **Related**: `docs/designs/2026-12-06-ticket-completion-evidence-design.md` §6, `docs/designs/2026-12-06-ticket-identity-reconcile-design.md` stage 0/2, `tickets/governance/U-20261220-001.yaml`

## Context

`T-20261214-004` owns the staged flip of `TICKET_EVIDENCE_MODE` (`shadow` → `enforce`)
and `TICKET_RECONCILE_MODE` (`report` → `enforce`). `DEC-20261214-01` held the stricter
design gate: at least 14 days of soak from `2026-12-06T23:23:24+09:00`, zero
evidence-less closes after the gate, zero unacknowledged duplicate findings, zero
blocking reconcile classes, and two full weekly sync cycles.

## Gate re-verification (2026-12-21)

- Soak: `2026-12-06T23:23:24+09:00` → `2026-12-21T21:12+09:00` = **14.9 days** (≥14).
- `bun scripts/ticket.ts doctor` → no stale/capped/corrupt tickets; 0 duplicate,
  0 id-collision, 0 unparseable; only ones unfingerprinted (T-20261214-008, backfilled
  separately); all 103 evidence-less done tickets predate the gate instant.
- Completion evidence: **103** CLI done transitions at/after the gate in the governance
  store, every one carrying evidence; **0** evidence-less closes after the gate.
  Service store: 10 observed done records, the post-gate transition carries evidence.
- `bun scripts/ticket.ts reconcile --check` → 10 advisory `title-similar` findings only;
  **0** blocking classes (`id-collision`, `duplicate`, `unparseable`, `unmerged`).
- Two full weekly sync cycles have printed since `2026-12-06` (dev-sync step 3.89b).

## Decision

Flip the unset/empty defaults in `scripts/ticket.ts` v1.33.0:

- `TICKET_EVIDENCE_MODE`: unset/empty → **enforce** (a `done` move without `--evidence`
  is refused; an explicit `shadow` remains accepted for rollback).
- `TICKET_RECONCILE_MODE`: unset/empty → **enforce** (a blocking identity finding exits
  1; an explicit `report` remains accepted for rollback).

`scripts/dev-sync.ts` v1.67.5 (and the L1 mirror) updates its step-3.89b fallback and
comments to match the new default; no step logic changed. Invalid values still fail
loudly. No gate was weakened and no caller was acknowledged around a finding.

## Verification

- `bun test tests/unit/ticket-completion-evidence.test.ts tests/unit/ticket-reconcile.test.ts tests/unit/ticket-reconcile-fixture-repo.test.ts` → 62 pass.
- `bun test tests/unit/ticket-*.test.ts tests/unit/mcp-governance-server.test.ts tests/unit/delegation-filing-gate.test.ts tests/unit/mcp-upstream-server.test.ts` → pass after pin updates.
- Default-mode pins: CLI `move done` without evidence refused; reconcile `--check` with
  blocking finding exits 1; explicit `shadow`/`report` overrides remain.
- `bun scripts/ticket.ts reconcile --check` exits 0 on the live store (advisory only);
  `bun scripts/audit.ts`, `bun scripts/validate-templates.ts` clean.
