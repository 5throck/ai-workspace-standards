# Ticket Create Usage Documents `--manual` for Non-Executable Work

- **Spec ID**: `2026-12-15-ticket-create-manual-usage-design`
- **Status**: Implemented
- **Date**: 2026-12-15
- **Ticket**: T-20261214-006
- **Scope**: `scripts/ticket.ts` v1.31.0, `scripts/SCRIPTS.md`,
  `tests/unit/ticket-cli-create-usage.test.ts`

## Problem

`services.yaml` is a runnable service catalog (`run: { type: script|skill, ref }`
is mandatory). `ticket.ts create <service-id>` validates the id against that
catalog and only `audit` is declared, so docs/skill/template/governance work has
no honest service id. `bun scripts/ticket.ts create` printed only the
service form (`usage: ticket.ts create <service-id> ...`) — `--manual` existed
but was invisible in the usage that agents see, and an observed defect ticket
was misfiled as a service ticket with `service: audit`.

## Decision

Make the existing manual store the documented default for non-executable work
instead of adding a new ticket kind or schema.

1. **Combined `CREATE_USAGE` constant** in `scripts/ticket.ts` lists both forms
   side by side: `create --manual "<title>" ...` for non-executable work (docs,
   skills, templates, governance — no runnable service needed) and
   `create <service-id> ...` for runnable services declared in `services.yaml`.
2. **No-arg `create`** and **`create --manual` without a title** print the
   combined usage.
3. **Unknown service id** error keeps the id and `services.yaml` pointer and
   adds the escape hatch: `— for work with no runnable service, use --manual:
   ticket.ts create --manual "<title>"`.
4. No store schema, kind vocabularies, or execution semantics change; service
   tickets remain the runnable `ticket-run` queue and manual tickets remain the
   governance store.

## Alternatives

- **Add a new explicit kind (e.g. `task`) that needs no `run` ref** — rejected:
  duplicates the manual store (already the non-executable class, tracked under
  `tickets/governance/`) and forces schema/store migration for no new behavior.
- **Add a `manual` entry to `services.yaml`** — rejected: the catalog's schema
  requires a runnable `run` ref by design; a non-runnable pseudo-service would
  break `ticket-run`'s contract and misdescribe the work again.
- **Documentation only (no CLI change)** — rejected: the usage string is the
  surface agents hit at the moment of filing; the observed misfiling happened
  with `--manual` already existing in skills.

## Tests

`tests/unit/ticket-cli-create-usage.test.ts` spawns the CLI against a temp
`TICKET_WORKSPACE_ROOT` fixture and asserts: bare `create` shows both forms and
names `--manual` for non-executable work; `create --manual` with no title shows
the combined usage; an unknown service id suggests `--manual`.
