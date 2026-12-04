---
title: Cooperative repository sync lock
status: implemented
date: 2026-12-03
---

# Cooperative repository sync lock

## Problem

T-20261203-009 records that linked worktrees share repository configuration and
that concurrent dev-sync runs can collide with the configuration guard. A
worktree-relative lock would not protect other linked worktrees.

## Decision

Before the configuration snapshot, a dev-sync process creates an exclusive
lock directory in the real Git common directory. A second participating run
refuses immediately and names the lock; it does not wait or steal by age.
The process writes an owner token and removes only its own lock on normal exit.
If a process dies without running its exit handler, the lock stays in place:
the operator must verify that its owner is no longer active before removing it.
Malformed or missing owner data is never treated as evidence of abandonment.

### Recovery after an interrupted process

Termination by a signal or host failure may leave the directory in place; the
next sync refuses rather than guessing that the owner is dead. An operator
should inspect `owner.json` in the named lock directory and verify the host,
process identity and all participating worktrees. A PID alone can be reused;
an old timestamp, an unreachable foreign host, or an unreadable owner record
does not prove that a lock is safe to remove. If ownership cannot be verified,
leave the lock intact and investigate. Only after proving no sync owns it,
remove the known owner file and the empty lock directory non-recursively. If
the record changes or the directory contains unexpected files, stop and
reassess instead of deleting them. No automatic stale takeover is provided.

The lock serializes cooperating dev-sync processes, not arbitrary Git writers.
The existing configuration snapshot gate continues to reject every delta. In
particular, this change does not close T-20261202-024 or attribute a config
change to a particular process. A worktree creator that supports it should use
`git worktree add --no-track ...` to avoid adding a branch
upstream automatically; this option does not add upstream keys to the
repository configuration. Orca-managed worktrees use Orca's supported
creation interface and are not assumed to obey that Git command's option.

## Acceptance

- Two linked worktrees cannot hold the cooperative sync lock simultaneously.
- An unrelated repository can acquire its own lock at the same time.
- A second process cannot acquire a live lock, and a normal exit releases it.
- A lock with an unknown owner is never automatically removed.
- A signal-terminated owner can leave a fail-closed lock requiring the
  operator recovery above; Windows signal behavior requires CI verification.
- Both root and delivered dev-sync entry points acquire the lock before the
  configuration baseline; neither relaxes the snapshot guard.

## References

- `tickets/governance/T-20261203-009.yaml`
- `docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md` §11
