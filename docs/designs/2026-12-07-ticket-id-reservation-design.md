# Design: push-based ticket id reservation (closing the open-PR residual of T-20261207-013)

- **Spec id**: `2026-12-07-ticket-id-reservation-design`
- **Date**: 2026-12-07
- **Status**: implemented (2026-12-07; `scripts/helpers/ticket-id-reservation.ts` v1.0.0, `scripts/helpers/ticket-store.ts` v1.30.0, `scripts/ticket.ts` v1.30.0, `scripts/hooks/pre-push.ts` v1.10.0, `scripts/SCRIPTS.md`)
- **Ticket**: T-20261207-014 (governance, this PR)
- **Owner design**: `docs/designs/2026-12-07-ticket-id-allocation-design.md` (union allocation against `origin/main`; §Accepted residual risk item 2)
- **Scope**: L0 only. `ticket.ts`, `helpers/ticket-store.ts`, `helpers/ticket-remote-store.ts` and the new helper carry `@l2-propagate: false`; `hooks/pre-push.ts` is L0+L1 and its mirror is updated in lockstep. No variant behaviour changes.

## Context

T-20261207-013 moved allocation onto `origin/main` and closed the lagging-checkout
class: after that change an id that has *landed* can no longer be reissued. It left
one accepted residual open — **two PRs that are both OPEN see neither ticket**.

Allocation reads the last fetched `origin/main`. A ticket that exists only in another
session's open PR (or in an unpushed checkout) is invisible to that read, so both
sessions compute the same `max + 1` and both allocate it. That is the residual
recorded in the owner design:

> **A peer's unpushed work is invisible.** Ids claimed in an unmerged PR cannot be
> seen by any read of a local ref. Detection lands at merge time.

The 2026-12-07 landing paid for it four times (T-20261206-003, T-20261206-004/-005,
T-20261207-002, T-20261207-008): every collision surfaced at merge and cost a
renumber, which rewrites ids that PR bodies and memory logs already cite.

Detection at merge time is too late. The claim has to be published **before** the id
is used, to a place every checkout can see without merging anything.

## Decision

**Reserve an id by creating a git ref on `origin` before writing the ticket.**

`git push origin <commit>:refs/ticket-reservations/<ID>` is an atomic
compare-and-swap the remote already implements: the ref namespace is namespace-wide,
creating a ref that does not exist succeeds, and a second push of different content
to the same ref is rejected non-fast-forward. No lock service, no new database, no
fetch, and no change to how tickets are stored.

### D1 — The ref is the reservation, and the push is the CAS

```
refs/ticket-reservations/<T-YYYYMMDD-NNN>     →  a root commit (empty tree)
```

The commit is a **root commit with the empty tree**, created with
`git commit-tree` at reservation time:

- empty tree → the push transfers one small commit object and no repository content;
- root (no parent) → any second push of a *different* reservation commit to the same
  ref is a non-fast-forward and is rejected client-side, so the losing push cannot
  silently overwrite the winner;
- a per-push nonce (`nonce: <uuid>`) in the message makes the commit unique, so a
  re-push can never be reported "up to date" (a no-op push exits 0, which would look
  like a win without being one).

The commit message carries the **identity fingerprint, never the title**:

```
ticket-id-reservation
id: T-20261207-014
fp: sha256:…            (or "none" for a service ticket)
at: 2026-12-07T10:00:00.000Z
nonce: 1f0c…
```

A fingerprint is `sha256` over `[kind, project, subject]` (ticket-schema v1.16.0), so
the public remote learns a hash, not a private ticket title. That matters because the
reservation is visible to anyone who can read the repository.

**Never force.** The reservation path issues a plain `git push`. A rejection is the
signal we want; there is no `--force` and no `--force-with-lease` anywhere in it.

### D2 — Allocation order

`createTicketUnlocked` keeps its existing shape and gains one step between the
remote-view guards and the write:

```
1. pair lock, duplicate-title refusal                          [unchanged]
2. remote view  ── unreadable → REMOTE_ID_VIEW_UNAVAILABLE (zero writes)  [unchanged]
3. candidate = max(local scan, origin/main max + 1)             [unchanged]
4. loop (MAX_ATTEMPTS = 50)
   a. ref-advance probe / refresh                               [unchanged]
   b. candidate present locally          → skip                 [unchanged]
   c. candidate present on origin/main   → skip                 [unchanged]
   d. RESERVE candidate on origin        → taken → skip+1        [NEW]
   e. build + validate + atomic write     → EEXIST → release, skip+1  [unchanged mechanics]
   f. post-write race verification        → lost → release, skip+1    [unchanged mechanics]
```

A reservation is taken **before** the write, so no id can reach the working tree
without a published claim. Losing a reservation is an ordinary allocation retry: the
typed notice names the id and the reservation ref, and the loop advances by one.

`reservation` is skipped, exactly as today, when the remote view status is
`no-git-repository` or `no-origin-remote` — a store with no peer checkout has nothing
to race. This is the boundary that keeps a purely local store working unchanged.

A reservation acquired for an id that this invocation then fails to write (EEXIST, a
validation error, a lost post-write race) is **released best-effort** in the same
attempt: `git push origin :refs/ticket-reservations/<ID>`. A release failure cannot
fail the create — the ticket is already written — so it prints the manual delete
command and leaves the ref for the prune pass.

### D3 — Offline / remote-unreachable: refuse (strict), with the existing explicit escape

The two reachable shapes are distinguished deliberately:

| Shape | Meaning | Behaviour |
|---|---|---|
| no git repo / no `origin` | fixture store, tarball export, foreign consumer | reservation not attempted — local-only allocation, unchanged |
| `origin` exists but push fails | remote unreachable, credentials missing, ref creation refused | **refuse to mint** — `RESERVATION_UNAVAILABLE`, naming the ref, the git error and the remedy; zero writes |
| `TICKET_ID_ALLOCATION_MODE=local` | explicit offline opt-out | reservation not attempted; the existing loud warning prints |

**Why refuse rather than degrade.** A minted-but-unreserved id is precisely the defect
this change exists to remove. Degrading silently would restore the four-collision
exposure invisibly, at the exact moment (a network blip) when the operator is least
likely to notice. The `local` mode is already the workspace's explicit, logged
opt-out, so an offline operator has an honest path that says out loud what it gives
up. The alternative — a new `TICKET_ID_RESERVATION_MODE` — would create a third
matrix of allocation postures whose combinations nobody can reason about.

Consequence, stated plainly: **`create` now needs network write access to `origin`.**
The owner design's "no network inside create" property is traded for the guarantee.
That is the point of the change; the trade is recorded in Consequences.

### D4 — Prune is explicit, never automatic

Once a ticket lands on `origin/main` its reservation is redundant. Deleting refs
during `create` would add a second network mutation to the hot path and could race a
peer's fresh reservation, so pruning is a separate, human-run command:

```
bun scripts/ticket.ts reservation-prune              # plan only (house idiom)
bun scripts/ticket.ts reservation-prune --apply      # delete refs whose id is on origin/main
bun scripts/ticket.ts reservation-prune --id <ID> --apply   # delete one named ref
```

The plan comes from `git ls-remote origin 'refs/ticket-reservations/*'` intersected
with the ids in the already-fetched `origin/main` store view; nothing else is ever
deleted. `--id` exists for the one case the intersection cannot cover: an abandoned
reservation whose ticket will never land (see Residual).

Deletion of reservation refs is a pure ref-deletion push, which the pre-push hook
already exempts from the content gate.

### D5 — `doctor` reports reservation state

A report-only arm, like every other doctor arm (never mutates, never changes the exit
code), prints:

- **pending** — a reservation whose id is NOT on `origin/main`: an in-flight claim,
  expected while a PR is open. Listed, with the subject when the commit object is
  local.
- **landed** — a reservation whose id IS on `origin/main`: redundant, a prune
  candidate. Counted.
- **double-claimed** — an id whose reservation fingerprint does not match the
  fingerprint of the ticket that currently holds that id (locally, or on
  `origin/main`). This is the harmful class: someone minted an id that was already
  reserved, with different content.
- **unverified** — reservations whose commit object is not in this clone (a peer's
  claim; the namespace is not fetched), so the fingerprint cannot be compared. Counted
  honestly instead of being reported as clean.

The reservation namespace is a remote namespace: `ls-remote` reaches it, a local ref
read does not. Doctor therefore needs the network for this arm and degrades to
"reservation state unavailable — <reason>" when the remote cannot be reached.

## Rejected alternatives

| Option | Why rejected |
|---|---|
| Push a stub ticket file, then fill it in the PR | Leaves a half-written ticket on a branch nobody reviews, and needs a force push or a second commit to correct; the ref row is atomic and content-free |
| A committed counter file | Reintroduces the race one level up (two checkouts increment the same counter) and makes every create a commit |
| A lock file/branch on `refs/heads/` | Pollutes the branch list and interacts with branch protection; `refs/ticket-reservations/` is explicitly not a branch |
| `--force-with-lease=<ref>:` (create-only) | It is the same CAS, but it is a force push; the brief and the house rule both forbid force. The plain push of a unique root commit gets the same atomicity without it |
| Server-side service / database | New infrastructure, new credentials, new failure modes for a problem git refs already solve |
| Auto-prune during create | Second network mutation in the hot path, and it can delete a peer's fresh reservation for an id that lands after their push |
| Silent local degradation on push failure | Restores the exact exposure this closes, invisibly, at the moment attention is elsewhere |

## Residual risks (accepted)

1. **An abandoned reservation holds its id until pruned.** A `create` that dies
   between the reservation push and the write (process kill, disk full after the push)
   leaves `refs/ticket-reservations/<ID>` with no ticket. The id is blocked for every
   checkout until `reservation-prune --id <ID> --apply` runs. Deliberate: a false
   block costs one id and one command; a false release costs a collision at merge.
2. **Doctor cannot verify a peer's reservation content.** The commit object is on the
   remote, not in this clone; only `ls-remote`'s ref name and sha are readable. The
   double-claim arm therefore verifies locally-created reservations and counts the
   rest as `unverified`.
3. **The reservation namespace is not fetched, so it cannot participate in a purely
   local read.** Allocation's push *is* the read-back: a rejected push is how the
   loser learns. No additional fetch is needed, which is why allocation stays at one
   network operation.
4. **`create` needs network write access in strict mode.** Covered by D3; the escape
   exists and is audible.
5. **A reservation does not gate a merge.** Two PRs that both bypassed `create`
   (hand-written ticket files) can still collide; reconcile `--check` and doctor's
   identity arm remain the merge-side backstop.

## Implementation

| File | Action | Description |
|---|---|---|
| `scripts/helpers/ticket-id-reservation.ts` | create | Reservation transport: commit creation, plain push (CAS), rejection classification, typed `ReservationUnavailableError`, release, `ls-remote` listing, prune plan, doctor state (pending/landed/double-claimed/unverified), test seams |
| `scripts/helpers/ticket-store.ts` | modify | `createTicketUnlocked` reserves before writing, releases on a failed write/validation/lost race, skips reservation when the remote view is absent or `local` mode is set |
| `scripts/ticket.ts` | modify | `reservation-prune [--apply] [--id <ID>]`; doctor reservation arm; usage line; imports |
| `scripts/hooks/pre-push.ts` (+ `templates/common` mirror) | modify | a push whose every ref update is under `refs/ticket-reservations/` carries no repository content — exit early instead of running the content gate on every ticket create |
| `scripts/SCRIPTS.md` | modify | new helper row; bump `ticket-store.ts`, `ticket.ts`, `hooks/pre-push.ts` |
| `docs/designs/2026-12-07-ticket-id-allocation-design.md` | modify | dated amendment: residual 2 closed by reservation; what remains |
| `tests/unit/ticket-id-reservation.test.ts` | create | fixtures (a)–(e) against a local bare repository |

## Tests

Fixture remote is a **local bare repository**; no network is used.

| # | Fixture | Assertion |
|---|---|---|
| a | two clean clones of one bare origin, both created concurrently | the two ids are distinct (001 and 002) even though both checkouts scanned an empty store — the loser's push was rejected and it re-allocated |
| b | a reservation ref for the candidate already exists | create mints the next sequence; the winner's reservation is intact; the typed notice names the blocked id |
| c | `origin/main` is readable locally but the remote URL is unwritable | `RESERVATION_UNAVAILABLE`, zero writes, remedy named; `TICKET_ID_ALLOCATION_MODE=local` allocates instead, loudly |
| d | reservations for 001 and 002, ticket 001 landed on `origin/main` | prune's plan removes only 001; `--apply` deletes only 001; 002 survives |
| e | clean store, both sides aligned | create mints exactly the next id, writes exactly one ticket file and exactly one reservation ref |

Pinned alongside: the pre-push reservation-only early exit (ref-name predicate), the
release-on-EEXIST path, and the message parser (fingerprint, no plaintext title).

## Platform Impact

| Platform | Impact | Files Affected |
|---|---|---|
| Claude Code | None — no agent, command or skill surface changes; the change is inside L0 scripts plus one L0+L1 hook | N/A |
| Antigravity (GEMINI.md) | None — same reason: no prompt, command or platform wiring is touched. The behaviour is reached only through `bun scripts/ticket.ts` and the git hook, both platform-neutral | N/A |
| templates/common | `hooks/pre-push.ts` mirror updated byte-identically (L0+L1 registry row). No other delivery | `templates/common/scripts/hooks/pre-push.ts` |

## Consequences

- An id is claimed on the remote before it is used, so two open PRs can no longer
  both mint it.
- `create` performs one network push in strict mode (a few hundred milliseconds); the
  unit suite and CI never do, because fixtures use a bare repository on disk.
- Reservation refs accumulate until someone runs `reservation-prune` (documented in
  the command's own output and in this design).
- The pre-push hook learns one ref class: reservation-only pushes skip the content
  gate, because the empty-tree root commit carries no repository content.
- The reservation push happens while the ticket pair lock is held, so a concurrent
  `create` in the same checkout now waits for one network round trip. The lock's
  fail-closed deadline is unchanged: a slow or hanging remote turns into a lock
  timeout instead of a mint, which is the same safe direction as a refusal.
- The four-collision class is closed at the point of claim; the merge-side gates
  (reconcile `--check`, doctor identity arm) remain as the backstop for hand-written
  ticket files.

## Pre-write exception cleanup — T-20261209-016

Once a reservation is acquired, ticket construction, fingerprinting, content receipt
validation, schema validation, and the atomic write share the existing cleanup boundary.
Any exception before a successful write triggers best-effort reservation release and
rethrows the original failure; the collision retry and post-write race paths remain
unchanged. A local bare-origin regression test verifies that an invalid receipt leaves
no ticket or reservation and that the same ID can be reused. Process termination and
a failed best-effort release remain existing residual risks.

A separate review is needed for reservation ownership during release: the current
release helper accepts a commit argument but deletes the ref without comparing that
commit. This change does not alter that behavior.
