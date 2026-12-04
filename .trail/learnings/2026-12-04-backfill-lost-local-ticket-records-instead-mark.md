---
title: Backfill lost local ticket records instead of editing memory citations when work is verifiably already landed
author: Mark
date: 2026-12-04
branch: main
cost: { minutes: 15, tokens: 63986 }
id: l-b928e24e
scope: repo
status: active
src: agent
touches:
  - tickets/governance/archive/T-20261113-002.yaml
  - scripts/helpers/ticket-schema.ts
  - memory/2026-11-27.md
---

## Decided
When dev-sync's ticket-store memory-drift gate (step 3.87) FATALs on ticket IDs cited in memory/*.md that resolve in no store or archive, first check whether the underlying work actually landed in git (session-summary file lists, grep for the deliverable files). If it did land, backfill a minimal status:done stub ticket (kind: manual) into tickets/governance/<id>.yaml with a description explicitly marked as a 2026-12-04 backfill reconstruction, rather than editing the memory citations. Confirmed root cause for all 14 ids in this incident: the original tickets lived in the gitignored, worktree-local tickets/ store, and the worktrees they were created in (e.g. /tmp/wt-extllm for T-20261129-001) were since removed — a benign, by-design loss of ephemeral local bookkeeping, not a loss of real governance history.

## Tried and ruled out
- Editing/removing the memory.md citations as if they were typos: ruled out — git history confirms every cited id corresponds to real, already-committed work; rewriting the citation would erase a true historical pointer.
- Fabricating full ticket histories with plausible-but-invented timestamps as if newly discovered work: avoided — used a flat status chain stamped at the same backfill timestamp and an explicit description disclosing it's a reconstruction, so nobody downstream mistakes it for a contemporaneous record.

## Watch out
- This pattern (worktree-local ephemeral ticket loss on worktree cleanup) will recur for any future session that files tickets inside a temporary worktree and then removes that worktree — the design's own dev-sync comments call this out as expected/benign, not a bug to fix.
- A separate, unrelated schema violation surfaced during triage: tickets/governance/archive/T-20261113-002.yaml (gitignored, local-only) has a description field of 3271 chars, over the 2000-char cap enforced by scripts/helpers/ticket-schema.ts. `ticket.ts doctor` reports it but dev-sync's step 3.87 does not consume it (3.87 only calls driftCheck, not full schema validation), so it does not block /sync — left untouched as out of scope for this task.

In the code:
- Files created: tickets/governance/T-20261127-{001,003,004,005,006,007,008,009,010,011}.yaml, T-20261128-{001,003,004}.yaml, T-20261129-001.yaml
