# Persist a Supplied `result` on Every Ticket Transition

- **Spec ID:** `2026-12-07-ticket-result-persist-design`
- **Status:** Implemented
- **Date:** 2026-12-07
- **Scope:** `scripts/helpers/ticket-store.ts` (L0) only; `scripts/ticket.ts` CLI grammar unchanged
- **Related:** `T-20261206-003` (motivating case); `docs/designs/2026-12-06-ticket-completion-evidence-design.md` (§3.2/§3.3 — the silent-loss rule this aligns with)

## Summary

`ticket.ts move <id> <status>` accepts `--result "<text>"` for any target status, but
`moveTicketUnlocked` wrote `ticket.result` only when the target was `done`:

```ts
if (to === "done" && opts.result !== undefined) ticket.result = opts.result;
```

Every other transition therefore discarded an explicitly supplied record with no error and
no advisory. Observed live on 2026-12-07 while deferring `T-20261206-003`: the CLI reported
`✅ T-20261206-003 -> waiting`, `move --result` carried the full deferral record (measured
counts, soak end date, verification command), and the landed ticket read `result: null`.

The completion-evidence design already refuses an explicitly supplied artifact it cannot
store (`--evidence` on a non-`done` transition is a usage error in every mode, §3.2). A
`--result` that is silently dropped is the same failure shape, one field over.

## Requirements

1. A supplied `result` MUST persist verbatim on every transition, in the same locked atomic
   write as the history entry.
2. `move <id> done` MUST keep its non-empty `--result` requirement; that gate is the CLI's
   and is unchanged.
3. No new flag, no new field, no schema change.

## Decision

`if (opts.result !== undefined) ticket.result = opts.result;`

The field is a free-text record, not a `done`-only outcome. A `waiting` deferral record is a
legitimate use: whoever evaluates a deferred decision point needs the measurement, the
deadline and the re-check command beside the ticket, in the store that `ticket.ts show`
renders. Narrowing the write to `done` served no invariant — no reader assumes `result` is
set only on `done` (the doctor and archive arms key on `status`, not on `result`), and the
schema validates the field when present on any ticket.

Storing the value is only half the requirement: `show` rendered `description` and `evidence`
but never `result`, so a stored deferral record stayed invisible on the surface an operator
actually reads. `show` now renders a `Result:` block (indented, multi-line, the same shape
as the description and evidence blocks) whenever `result` is a non-empty string, on any
status. `list` and `board` keep their one-line contract.

Rejected alternatives:

| Alternative | Why rejected |
|---|---|
| Refuse `--result` on a non-`done` transition (parity with `--evidence`) | Loses a legitimate record kind rather than recording it; the field is optional and content-agnostic. |
| Add a new `note` field or subcommand | A second free-text channel beside `result` with no distinct semantics; the CLI already accepts the input. |
| Hand-edit `tickets/governance/*.yaml` for the deferral | Forbidden by the store's write discipline; the value would not survive the next `ticket.ts` write predictably. |

## Verification

- `tests/unit/ticket-store.test.ts` — new case: a `waiting` transition with a result
  persists it on the returned object and on disk (`readTicket`). The existing `done` cases
  are unchanged and still pass.
- Live: `bun scripts/ticket.ts move T-20261206-003 waiting --force --result "<record>"` on
  2026-12-07 left `result:` populated on the landed ticket, and `ticket.ts show` renders it.

## Risks

- A caller that previously passed `--result` on a non-`done` transition and relied on it
  being dropped now stores it. No such reliance exists in-repo (no `waiting` ticket carried a
  non-null `result` before this change), and storing a supplied value is the conservative
  direction.
- Rollback is a one-line revert; already-written results stay valid because the field is
  optional and content-agnostic.
