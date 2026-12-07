# Design: ticket id allocation against `origin/main`, not the local checkout

- **Spec id**: `2026-12-07-ticket-id-allocation`
- **Date**: 2026-12-07
- **Status**: implemented (2026-12-07; `scripts/helpers/ticket-remote-store.ts` v1.0.0, `scripts/helpers/ticket-store.ts` v1.29.0, `scripts/ticket.ts` v1.29.0, `scripts/SCRIPTS.md`)
- **Ticket**: T-20261207-013
- **Owner design**: `docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md` (store scan scope), `docs/designs/2026-12-06-ticket-identity-reconcile-design.md` (identity + reconcile)
- **Scope**: L0 only (`ticket.ts` and `helpers/ticket-store.ts` are `@l2-propagate: false`; the new helper is L0). No template propagation.

## Context

Ticket ids are minted by scanning the local working tree. `createTicket` runs
`nextSeqGuess` (both live stores + both archives, since v1.16.0), takes `max + 1`,
and writes with an atomic `linkSync` (EEXIST is the in-tree backstop). The scan
has no view of `origin/main`, so the id space it sees is whatever the checkout
happens to hold.

Four collisions on 2026-12-07 trace to exactly that gap:

| Instance | Shape |
|---|---|
| T-20261206-003 | a soak-decision ticket landed `003` on main while a battery ticket was being minted as `003` locally; the battery became `008` |
| T-20261206-004/-005 | existed only as untracked files in a shared checkout, later renumbered to `006`/`007`, which then collided with another session's tickets |
| T-20261207-002 | re-minted in a second PR as `003`, collided again, became `007` |
| T-20261207-008 | allocated in a lagging checkout, adopted and closed on main by PR #2446, then re-allocated as `008` from an older tree |

Two mechanisms, one root cause:

1. **Lag** — a checkout behind `origin/main` does not see ids that already landed,
   so `max + 1` is below the true maximum.
2. **Adoption frees the number locally** — moving a ticket file into a PR removes
   it from the tree it left, so that tree's `max` drops and the id is minted again.

`ticket.ts doctor` today compares local stores only (identity reconcile, duplicate
title scan), so a same-id/different-content pair split across a checkout and
`origin/main` is invisible.

Cost so far is renumbering time, not data loss — but renumbering rewrites ids that
memory logs and PR bodies already cite, and each renumber re-arms the drift gates.

## Decision

**Allocate against the union of the local store and the tracked store on the
already-fetched `origin/main` ref, and fail closed when that remote view cannot be
read.**

Five parts:

### D1 — Union allocation

`nextSeqGuess`'s local scan stays as-is. A new helper
(`scripts/helpers/ticket-remote-store.ts`) resolves the remote view:

```
git rev-parse --show-toplevel                     → repo root (or "not a repo")
git remote                                        → is "origin" a remote?
git rev-parse --verify origin/main               → the ref's commit
git ls-tree -r -z --name-only <commit> -- tickets → every tracked ticket path
```

The candidate sequence becomes `max(local scan, remote scan) + 1`. The remote scan
covers the same four subtrees the local scan covers (`tickets/`,
`tickets/governance/`, and both `archive/` directories), so an id that exists on
`origin/main` **only** because it was archived there is still protected.

No network call: only the ref that is already fetched is read. `create` never
fetches; the caller's sync pipeline owns fetching.

### D2 — Fail closed on an unreadable remote view

Three states, three behaviours:

| View state | Cause | Behaviour |
|---|---|---|
| `available` | ref read, tree listed | union allocation |
| `no-git-repository` / `no-origin-remote` | fixture store, tarball export, foreign consumer | legacy local-only allocation (unchanged) |
| `unreadable` | repo has an `origin` remote but `origin/main` cannot be read | **refuse to mint** — typed `REMOTE_ID_VIEW_UNAVAILABLE` naming the reason and the remedy, zero writes |

The distinction matters: a store with no origin can never race a peer checkout
(there is no peer), so local-only is correct there. A store *with* an origin but no
readable ref is precisely the lagging-checkout case that produced all four
incidents — guessing there is the defect, so it refuses.

Escape hatch, loud by design: `TICKET_ID_ALLOCATION_MODE=local` opts a genuinely
offline worktree into local-only allocation and prints one warning line naming the
mode and the collision exposure. Any other value is a typed error (a typo must not
silently pick a mode).

### D3 — Typed refusal naming the id and the path

The id a candidate would take is proven free on both sides before the write:

- present locally → bump (existing behaviour, unchanged)
- present on `origin/main` → `RemoteIdTakenError` (`REMOTE_ID_TAKEN`) naming the id
  and its `origin/main` path; the loop re-allocates deterministically (bump) and
  prints the typed message once to stderr
- unprovable (view unreadable) → `RemoteIdViewUnavailableError`, zero writes

No partial write in any branch: every refusal is raised before `writeFileSync` of
the temp file, and the existing `linkSync` EEXIST retry remains the in-tree
backstop.

### D4 — Race handling (see the next section)

### D5 — `ticket.ts doctor` cross-checkout arm

Doctor gains a report-only section that compares the local live stores against the
remote view, classifying each same-id pair:

- **identity divergence** (listed, one line per id): the identity projection
  differs — `fingerprint` when both sides carry one, otherwise
  `(kind, title, service, created_at)`. This is a reissued id: two different
  tickets share a number, which is the harmful class the incidents produced.
- **content divergence** (counted, not listed): same identity, different bytes — an
  in-flight edit of the ticket being closed in the current PR. Every PR touches
  ticket files, so listing these would bury the signal; the count keeps it honest.
- **lag** (counted): ids on `origin/main` absent locally — direct evidence of a
  checkout behind origin.

Report-only: it never mutates and never changes the doctor exit code, matching
every other doctor arm.

## Ordering and race

The allocation is ordered so that no candidate can be below a value a peer has
already claimed, and so that a lost race is *detected* rather than silently
overwritten.

```
createTicket
  1. withTicketPairLock(service + governance)                 [existing]
  2. duplicate-title refusal                                  [existing]
  3. resolve remote view  ── unreadable → REFUSE (D2)
  4. localNext = nextSeqGuess(local)
     remoteMax = max seq on origin/main for today's prefix
     candidate = max(localNext, remoteMax + 1)
  5. attempt loop (MAX_ATTEMPTS = 50)
     a. re-read origin/main commit; if it advanced, rebuild the view (bump)
     b. candidate exists locally            → attempt += 1
     c. candidate exists on origin/main     → typed MAIN_ADVANCED notice, attempt += 1
     d. write atomically via linkSync (EEXIST → attempt += 1)   [existing]
  6. post-write check: re-read origin/main; if the ref advanced and the just-minted
     id is now on it → unlink the file we wrote, rebuild the view, go to 5
  7. return the ticket
```

**Why the remote max is folded into the candidate rather than checked afterwards:**
a check-after-write would have to undo a write that a caller might already have
observed. Folding it into `max` makes the common case (a lagging checkout) a
single correct guess instead of a detected failure.

**Why step 5a re-reads the ref each attempt:** the view is a snapshot. Between the
snapshot and the write, a peer session in another worktree may have merged, and any
`git fetch` in this repo moves `origin/main` for every worktree at once. Re-reading
the ref (one `git rev-parse`, no tree walk) detects that; a change invalidates the
snapshot and the loop re-derives the candidate. This is the "the remote ref
advanced" detection required of the loser.

**Why step 6 unlinks our own file:** the file was created by this invocation, in
this tree, under the pair lock, so removing it cannot destroy another writer's
work. Re-allocation is deterministic — the next candidate is again
`max(local, remote) + 1` — so the loser converges on an id both sides agree is
free, instead of landing a duplicate.

**Why two worktrees can still both mint the same id:** a peer that has not fetched
since the claim is invisible to this process — no read of a local ref can see an
unpushed commit. That window is closed at the *push* boundary, not here: the merge
side runs `ticket.ts reconcile --check` (existing `/sync` step) and doctor's new
divergence arm. Both are wired to the same remote view, so the loser is caught
where the duplicate first becomes visible. Recorded as an accepted residual below.

**Blocking order is deliberate:** take the lock, then read the remote view. Reading
before the lock would let two local processes both snapshot and then serialize on
the lock, with both holding the same stale snapshot.

## Rejected alternatives

| Option | Why rejected |
|---|---|
| Reserve-by-push (push a stub row, then fill it) | Requires network inside `create`, fails offline, and leaves a half-written remote row when the create aborts — a worse state than a renumber |
| Shared lock file in the repository | A lock file can only exclude writers that see the same file; a checkout behind origin does not, and a tracked lock is a merge conflict magnet |
| Network fetch inside `create` | Hidden latency and failure modes in a hot path; also makes create non-deterministic under offline CI. Fetch stays with the sync pipeline |
| A committed counter file | Reintroduces the same race one level up (two checkouts increment the same counter) and makes every create a commit |
| `--force` re-allocation flag on create | Self-bypassable; the typed notice plus deterministic re-allocation is the same outcome without a bypass surface |

## Accepted residual risk

1. **Offline worktree without a fetched `origin/main`.** Allocation refuses
   (`REMOTE_ID_VIEW_UNAVAILABLE`). The operator either fetches or sets
   `TICKET_ID_ALLOCATION_MODE=local` explicitly, which prints the exposure. This is
   the intended trade: an explicit, logged guess instead of a silent one.
2. **A peer's unpushed work is invisible.** Ids claimed in an unmerged PR cannot be
   seen by any read of a local ref. Detection lands at merge time (reconcile
   `--check`, doctor divergence arm), which is where the duplicate first exists in
   one place. Before this change nothing detected it at all.
   **Superseded 2026-12-07 by T-20261207-014** — see the Amendment below: claims are
   now published to `origin` at allocation time.
3. **A stored view is a snapshot.** A long-running process that creates tickets
   across a fetch boundary re-reads the ref per attempt (step 5a) and after the
   write (step 6), which bounds — but does not eliminate — the window.
4. **`origin/main` is only as fresh as the last fetch.** A checkout that has not
   fetched for days sees a stale remote max; strictly better than no remote view,
   and doctor's lag count makes staleness visible.

## Amendment 2026-12-07 — the open-PR residual is closed by push-based reservation

**Ticket**: T-20261207-014 · **Spec**: [`2026-12-07-ticket-id-reservation-design.md`](2026-12-07-ticket-id-reservation-design.md)

Residual risk item 2 above (a peer's claim in an unmerged PR is invisible to every
read of a local ref) no longer stands. Allocation now **publishes the claim to
`origin` before the ticket is written**:

```
git push origin <root-commit, empty tree>:refs/ticket-reservations/<ID>
```

Creating an absent ref succeeds; a second push of different content to it is rejected
non-fast-forward. That rejection is an atomic compare-and-swap implemented by the
remote, so exactly one of two sessions that computed the same candidate can win — the
loser sees `taken`, advances one sequence and retries. No fetch, no lock service, no
force push.

What this changes in the pipeline above:

- step 5 gains (d) **reserve** between the remote guard (c) and the atomic write (e);
- a lost reservation is an ordinary retry, not a merge-time discovery;
- a store with no `origin` (or `TICKET_ID_ALLOCATION_MODE=local`) does not reserve —
  unchanged local-only allocation, because there is no peer checkout to race;
- a readable `origin/main` whose push fails **refuses** to mint
  (`RESERVATION_UNAVAILABLE`) instead of degrading — the `local` mode remains the
  explicit, logged opt-out.

**What remains** (recorded in the new design's Residual risks):

1. **An abandoned reservation holds its id until pruned.** A `create` that dies between
   the reservation push and the write leaves a ref with no ticket; the id stays blocked
   until `bun scripts/ticket.ts reservation-prune --id <ID> --apply`. Deliberate: a
   false block costs one id and one command, a false release costs a merge-time
   collision.
2. **The claim is only as good as the reservation.** A ticket file written outside
   `create` (hand-authored, or copied in) still bypasses the mechanism, so
   `reconcile --check` and doctor's identity/divergence arms stay as the merge-side
   backstop.
3. Doctor cannot compare a peer's reservation identity when the commit object is not in
   this clone (the namespace is not fetched) — those are counted as `unverified`, never
   reported as clean.

## Implementation

| File | Action | Description |
|---|---|---|
| `scripts/helpers/ticket-remote-store.ts` | create | Remote view resolution (`git` reads via `gitCleanEnv`), union max, typed `RemoteIdTakenError` / `RemoteIdViewUnavailableError`, doctor divergence scan |
| `scripts/helpers/ticket-store.ts` | modify | `createTicketUnlocked` folds the remote max into the candidate, re-reads the ref per attempt, verifies after write and re-allocates on a lost race |
| `scripts/ticket.ts` | modify | `doctor` gains the cross-checkout arm; `create` surfaces the new typed refusals through the CLI's existing top-level error path (`❌ <message>`, exit 1) |
| `scripts/SCRIPTS.md` | modify | register the new helper, bump both rows |
| `tests/unit/ticket-remote-id-allocation.test.ts` | create | fixtures (a)–(e) below |

## Tests

| # | Fixture | Assertion |
|---|---|---|
| a | local store has 001; `origin/main` carries 001–004 | create mints 005, never an id present on origin; the typed notice names each blocked id and its `origin/main` path |
| b | git repo with an `origin` remote and no `origin/main` ref | create refuses with `REMOTE_ID_VIEW_UNAVAILABLE`, names the remedy, writes nothing |
| c | create 001 → simulate a peer landing 002 on origin/main → create again | second id is 003 (distinct); and a stale snapshot injected mid-create is detected post-write and re-allocated to 003 with 002 left untouched |
| d | same id on both sides with different identity | doctor reports the id, both paths, identity class; and a content-only edit of the same identity is counted, not listed |
| e | clean store, both sides aligned | create mints exactly `max + 1` |

Two more cases pin the escape hatch: `TICKET_ID_ALLOCATION_MODE=local` still
allocates (with the loud warning) where strict mode would refuse, and any other
value is refused rather than silently resolved. Nine cases in total.

Existing suites that must stay green: id allocation guard, nextid store scan, id
namespacing, fingerprint, archive, completion evidence, flock lock, store, schema,
reconcile.

## Platform Impact

| Platform | Impact | Files Affected |
|---|---|---|
| Claude Code | None — no agent, command or skill surface changes; the fix is inside an L0 script pair | N/A |
| Antigravity (GEMINI.md) | None — same reason: no platform wiring, prompt or command surface is touched. The behaviour is reached only through `bun scripts/ticket.ts`, which is platform-neutral | N/A |
| templates/common | None — `ticket.ts` and `helpers/ticket-store.ts` carry `@l2-propagate: false` (workspace-root store only), so there is no L1 delivery to keep in sync | N/A |

## Consequences

- A lagging checkout can no longer reissue an id that already landed.
- Creating a ticket now requires a readable `origin/main` in a repo that has an
  `origin` remote — the fail-closed trade above.
- Four extra local `git` reads per create (repo root, remote list, ref commit, the
  tree) plus one cheap ref probe per attempt, in a path that already takes a
  cross-process lock; each is a local read, tens of milliseconds at most.
- Doctor can name the class of today's incidents after the fact, which is the
  detection backstop for the residual windows.
