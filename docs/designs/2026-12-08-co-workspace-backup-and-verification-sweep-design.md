# co-workspace backup automation and verification sweep - design

- **Date**: 2026-12-08
- **Status**: implemented
- **Source**: governance tickets `T-20261208-003` (no scheduled backup with retention
  pruning) and `T-20261208-004` (abandoned `pending_verifications` rows retain raw email),
  filed by the operational readiness pass.
- **Related**: ADR-0092 (the service), ADR-0074 (design gate), ADR-0078 (LLM work
  routing), design `docs/designs/2026-12-08-co-workspace-operational-readiness-design.md`
  (W3/W7 gaps; manual procedure and restore test), design
  `docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md` (migration runner),
  service docs `docs/backup-restore.md` and `docs/data-handling.md`.

## Problem

Two operational gaps remained after the readiness documentation pass:

1. **Backup.** `services/co-workspace` had only a manual procedure: stop the stack,
   `cp -a` the data dir, start again. A plain copy of a live WAL database can be torn,
   nothing verified the copy, and nothing pruned old copies. The ticket asked for a
   consistent backup method, a bounded retention policy, integrity verification, and a
   failure signal.
2. **Abandoned verification rows.** `pending_verifications` holds a raw email address with
   a 24 h logical expiry. The row is deleted when its token is presented, but a signup or
   email change that is never completed leaves the row — and the raw email — in `users.db`
   indefinitely. `reset_tokens` rows have the same "deleted only on presentation" shape.

## Decision

### D1 — Backup with SQLite's online snapshot, not a stop-the-world copy

`services/co-workspace/scripts/backup.ts` snapshots every `tenants/*.db` with
`VACUUM INTO` over a **read-only** database connection. `VACUUM INTO` reads the committed
database through the pager, so WAL frames that have not been checkpointed are included,
and a live service is safe. The read-only connection guarantees the script cannot mutate
the live store even by mistake. The script then copies the rest of the data dir (`storage/`,
`turn-config.json`, `mail-outbox/`, legacy seed files) with `cp -a` semantics unless
`--db-only` is passed. The SQLite snapshots are the consistency guarantee; the non-DB file
copy is best-effort while agents write, which the doc states.

Rejected:

- **Stop, `cp -a`, start** as the only method — an availability cost on every backup and
  it cannot be scheduled safely without coordinating the gateway lifecycle.
- **Copying `.db` + `-wal` + `-shm` by hand** — safe only when stopped, and a moving target
  between the three files.
- **`db.serialize()` in memory** — same snapshot intent but allocates the whole database in
  the backup process; `VACUUM INTO` streams to disk and is the SQLite-documented online
  copy.
- **Filesystem/volume snapshot** — not portable across bind and named-volume deployments,
  and the repository has no snapshot provider.

### D2 — Retention: daily plus weekly, with a floor

Defaults: keep the newest backup of each of the **7** most recent calendar days, plus the
newest backup of each of the **4** most recent ISO weeks older than the daily window. The
**2** newest backups are always kept. Configurable through
`CO_WORKSPACE_BACKUP_KEEP_DAILY` / `CO_WORKSPACE_BACKUP_KEEP_WEEKLY` or
`--keep-daily` / `--keep-weekly`. A backup whose name has no parseable timestamp (legacy
names such as `data.bak-133734-postmigrate`) is never a prune candidate.

Rejected: keep-N-flat (no age shaping), and time-only "keep one older anchor" (the prior
manual policy) because it cannot be expressed as a deterministic, testable selection.

### D3 — Verification and fail-closed behaviour

Every new copy is checked with `PRAGMA integrity_check`; `user_version` is recorded in
`manifest.json`. A failed snapshot or verification removes the partially written backup
directory (it was created by this run) and exits 1, so a partial copy can never look like a
recovery point. Before deleting any older backup, the script verifies that backup too. A
copy that fails verification is **kept**, reported, and makes the command exit 1 — never
deleted.

### D4 — A verification row is abandoned once `expires_at` has passed

`services/co-workspace/scripts/prune-verifications.ts` deletes `pending_verifications` and
`reset_tokens` rows with `expires_at < now - grace`. Past `expires_at` the token is already
rejected by `verifyEmail` / `verifyEmailChange`, so the row is residue and its only privacy
value is the raw email. Dry-run is the default; `--apply` deletes in one transaction. The
grace window (default 0 h, `CO_WORKSPACE_VERIFICATION_GRACE_HOURS` / `--grace-hours`) lets
an operator keep recently expired rows for support. The command prints counts only, never
an email address. The boundary is strict `<`: a row exactly at the cutoff and an in-flight
row inside its TTL are kept.

Accepted trade-off: once a row is swept, `POST /auth/resend` can no longer re-issue a
verification token for that unverified account; the user restarts signup. The account row
already keeps the login ID reserved today, so the sweep does not create a new permanent
state — it only makes the expiry real.

### D5 — Scheduling stays a host responsibility

The repository ships no scheduler and installs no cron entry. Both commands are documented
as invocations (cron/systemd example in `docs/backup-restore.md` §2.2; the sweep is
referenced next to it and in `docs/data-handling.md` §4.1). Claiming an installed schedule
would be a false control; the ticket evidence is the command run, not a running timer.

## Consequences

- `bun run backup` and `bun run prune-verifications` are the operator surface; both are
  TypeScript on Bun with no new dependency, and the service `tsconfig.json` now includes
  `scripts/**/*.ts` so CI typechecks them.
- The backup's `storage/` half is a live file copy. A team writing during the copy can
  produce a file that is new in the backup or missing from it; the SQLite state and its
  references are consistent. A fully quiescent copy still uses the stop procedure.
- The sweep cannot reach rows that were never expired (a live signup inside 24 h), by
  design.
- No off-host copy and no encryption: unchanged limits, still documented.
- Docker named-volume mode (`CO_WORKSPACE_DATA_VOLUME`) is not reachable by a host-path
  script; the volume export in `backup-restore.md` remains the method there.

## Tests and evidence (2026-12-08)

- `tests/unit/co-workspace-backup.test.ts` — 10 tests: verified pair with row preservation,
  corrupt source fails closed with no partial dir, dry-run writes/deletes nothing,
  multi-store verification, daily/weekly selection, two-newest floor, protected and
  unparseable names, integration prune with a corrupt candidate kept, timestamp parsing.
- `tests/unit/co-workspace-prune-verifications.test.ts` — 6 tests: dry-run counts only,
  apply deletes exactly the expired row set, boundary row (`expires_at == cutoff`) and
  in-flight row survive, grace postpones deletion, missing store fails loudly, reset-token
  arm absent reports null.
- `cd services/co-workspace && bun run typecheck` — clean.
- CLI smoke on a temp fixture: `backup.ts` created and verified a two-store pair;
  `prune-verifications.ts` reported `expired=1 deleted=0`, and `--apply` reported
  `expired=1 deleted=1`.
