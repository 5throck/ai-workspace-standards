# Design: ticket-lock semaphore v2 — flock-primary, async acquisition, locked restore, observability, backoff

- **Spec id**: `2026-11-29-ticket-lock-semaphore-v2`
- **Date**: 2026-11-29
- **Status**: approved (owner confirmation 2026-11-29; defaults: auto mode, mkdir-mode test setup, doctor-only, intake-async deferred)
- **Author**: architect (dispatched per PM Gateway; design-only — no implementation in this delivery)
- **Landing order**: AFTER `fix/ticket-store-id-allocation` (ticket-store v1.18.0, T-20261129-016 — `withTicketPairLock` + candidate-existence guard). This spec builds directly on v1.18.0's lock structure (`withSingleTicketLock`, pair composition); none of it applies to v1.16.0.
- **Scope**: L0-only — `scripts/helpers/ticket-store.ts`, a new FFI helper, `scripts/mcp-upstream-server.ts` (lock call sites only), `scripts/ticket.ts` (doctor surface + restore-file subcommand), `scripts/dev-sync.ts` (repair-guidance wording only). `@l2-propagate: false` preserved.

## 1. Problem — four verified gaps (code refs at v1.18.0)

1. **Stale-takeover breaks mutual exclusion for >30s operations.**
   `withSingleTicketLock` steals any lock whose mtime is older than `TICKET_LOCK_STALE_MS = 30_000` via atomic rename (ticket-store.ts L252-272). A legitimate holder inside a >30s synchronous operation — a large store repair, a slow-disk write, a restore bulk-copy — keeps writing while a second holder acquires the freshly-taken-over lock and writes too. The owner-token check in the release path (L289-295) protects only RELEASE: it stops the stolen holder from deleting the new holder's lock, but does nothing about the concurrent WRITE WINDOW. The 30s threshold is a crash-heuristic guess, and it is wrong for any operation that legitimately exceeds it.
2. **Sync sleep blocks the MCP server event loop.**
   Contended acquisition polls with `Bun.sleepSync(TICKET_LOCK_POLL_MS)` (L279). For the short-lived CLI this is fine; the upstream MCP server (`scripts/mcp-upstream-server.ts`) is long-lived and its tool handlers are async (`dispatchToolCall`, L1928), but the merge path calls the SYNC `withTicketLock` inside that handler (L1414) — one contended ticket lock freezes ALL request handling for up to `TICKET_LOCK_TIMEOUT_MS` (default 5000ms). The server already accepts this pattern elsewhere (intake lock `Bun.sleepSync(25)`, L922/L952); the ticket lock is the highest-traffic contention point (every create/move/merge/triage across up to 6 concurrent agents observed on 2026-11-29).
3. **Out-of-band writers bypass the lock.**
   Byte-identical restore copies — a sanctioned repair class used repeatedly on 2026-11-29 (dev-sync step 3.88's repair guidance: "restore the named block(s) INTO `<file>` … verbatim, then re-run /sync"; the same class applies to ticket-file repairs) — and any external `cp`/`git checkout` write land in the stores without holding `.ticket-lock`. The v1.18.0 `existsSync` candidate bump guard in `createTicketUnlocked` is AFTER-THE-FACT defense: it prevents an overwrite but cannot prevent the restore and a concurrent create from interleaving badly (restore materializes without `linkSync`, exactly the writer class the bump guard exists to absorb).
4. **No observability.**
   Lock contention (waited >N ms) and stale-lock states are invisible. There is no lock surface in `ticket.ts` at all — the CLI's subcommands are `create|list|show|next|move|triage|resolve|reprioritize|board|doctor|archive|repair-history` (L839); the diagnostic arm is `doctor`.

## 2. Verified API probe (decides improvement A's shape)

Bun **1.4.5** (darwin arm64, `bun --version`; repo constraint `>=1.0.0` in package.json). Probed 2026-11-29 with `bun -e` / probe scripts (kept in `/tmp/flock-probe/`, not the repo).

**Probe 1 — first-class Bun lock surface: NONE.**

```
Bun.fileLock: undefined
Bun.flock:    undefined
FileSink prototype: close,flush,end,start,write,ref,unref,_getFd,sinkId   ← no lock/unlock/exclusive methods
```

`Bun.file(p).writer({ exclusive: true })` is silently ACCEPTED but exposes no locking
semantics — treated as an undocumented no-op, NOT a lock primitive. No first-class API exists.

**Probe 2 — kernel flock via `bun:ffi` (libc): WORKS, and is death-safe.**

```
1. A: dlopen("libc.dylib").symbols.flock(fd, LOCK_EX)        → rc=0   (A holds)
2. B: flock(fd2, LOCK_EX|LOCK_NB)  [separate process]        → rc=-1  (EWOULDBLOCK — cross-process exclusion)
3. kill -9 A  (death while holding)
4. B: flock(fd2, LOCK_EX|LOCK_NB)                            → rc=0   (kernel auto-released on death)
```

`bun:ffi` is available (`dlopen`). Conclusion: **a kernel-managed, death-safe exclusive
file lock IS available on macOS/Linux via FFI `flock`** — there is no Bun-native API, and
none is needed. Windows has no `flock` → the existing mkdir semaphore becomes the
documented fallback (same divergence-row precedent as `renameWithRetry`'s Windows EBUSY
handling). NFS-hosted lock files would make flock unreliable → explicit non-goal
(single-machine, single-checkout semantics; cross-checkout races remain covered by the
EEXIST backstop exactly as documented in v1.16.0/v1.18.0).

## 3. Design

### A — Death-safe locking primitive: flock-primary, mkdir-semaphore fallback

New helper `scripts/helpers/flock.ts` (L0-only, `@l2-propagate: false`):

- `tryLockExclusive(path: string): number | null` — opens `path` `O_CREAT|O_RDWR`,
  calls `flock(fd, LOCK_EX | LOCK_NB)`; returns the fd on success, `null` on
  `EWOULDBLOCK`/`EAGAIN`. `unlockExclusive(fd)` closes the fd (kernel drops the lock).
  `libc` is dlopen'd lazily once per process (`libc.dylib` on darwin, `libc.so.6` on
  Linux); any load failure flips a process-sticky `mode = "mkdir"`.
- Lock file: `<storeDir>/.ticket-lock.flock` (empty file — deliberately a DIFFERENT name
  from the mkdir lock's `.ticket-lock` directory so the two mechanisms never collide).
- `withSingleTicketLock` becomes mode-dispatched; `TICKET_LOCK_MODE=flock|mkdir|auto`
  env (default `auto` = flock when the FFI loads, mkdir otherwise; `mkdir` forces the
  legacy path for tests/ops).

**flock mode (primary):**

- Acquire loop: `tryLockExclusive` → on failure, back off (E) and retry until the
  fail-closed deadline. There is NO `EEXIST`, NO mtime check, **NO stale takeover**.
  This is the core win for gap 1: the kernel holds the lock until the fd closes, so a
  >30s synchronous operation can never lose mutual exclusion mid-flight. A
  stuck-but-alive holder simply holds; the waiter still fails closed at the deadline
  with the same error text (message pinned by tests, unchanged).
- Owner file: flock mode still best-effort writes `<storeDir>/.ticket-lock.owner`
  (JSON `{pid, token, holder, at, mode}`) for observability only (D) — never gates
  exclusion. Release removes it when the token still matches ours (same discipline as
  today; protects the D reader from reporting a dead owner after takeover-by-death).
- Crash safety: `kill -9` → kernel releases → next waiter acquires cleanly (probe step
  4). A crashed holder leaves only a stale `.ticket-lock.owner` file, which D reports as
  `free (stale owner)` — no takeover heuristic anywhere.

**mkdir mode (fallback: Windows, FFI unavailable, or `TICKET_LOCK_MODE=mkdir`):**
byte-identical to today's `withSingleTicketLock` — stale takeover retained, owner-token
release retained. The stale-takeover mid-flight-mutex break of gap 1 REMAINS on this
path and is documented as the accepted fallback-mode residual (it is the status quo).

**Backward-compat ruling (tests):** exactly two test files simulate the mkdir lock
directly — `tests/unit/ticket-upstream-triage.test.ts` (3 tests: fail-closed L213,
stale-takeover L233, release-cleanup L210) and `tests/unit/ticket-id-allocation-guard.test.ts`
(pair-lock fail-closed test). Under flock-primary those simulations would no longer
block (flock and mkdir are different objects). Ruling: these tests set
`TICKET_LOCK_MODE=mkdir` in their setup — their ASSERTIONS are unchanged; the
stale-takeover test additionally becomes the documented fallback-path test. New tests
cover flock mode (spawned two-process contention + kill-9 death, mirroring probe 2).
Assertions untouched, semantics per mode explicit.

**Re-entrancy: NOT re-entrant, unchanged in both modes.** flock is granted per
open-file-description — a nested acquisition opens a NEW fd and blocks on itself. The
existing documented contract stands; flock does not change it.

### B — Async acquisition for the MCP server

- `withTicketLockAsync(dir, holder, fn)` and `withTicketPairLockAsync(dir, holder, fn)`:
  same acquisition/release logic, but the wait loop `await Bun.sleep(delayMs)` instead of
  `Bun.sleepSync`, and `fn` may be sync or async (result awaited before release).
- Consumers: `mcp-upstream-server.ts` ticket-lock call sites only — the merge path
  (L1414) and any other store mutation reached from the async tool handlers. The event
  loop keeps serving requests while a ticket lock is contended (gap 2 closed for the
  ticket lock).
- Acquisition ORDER unchanged: intake lock → ticket lock nesting is preserved (both
  inside one handler; making the inner lock async does not invert the order, so the
  existing deadlock-freedom argument stands). The server's own intake lock
  (`mkdirSync` + `Bun.sleepSync(25)`) is a separate mechanism — explicitly OUT of scope,
  noted as follow-up (same event-loop hazard, lower traffic).
- CLI keeps the sync path (short-lived process; blocking is harmless and keeps
  `ticket.ts` single-threaded-simple).

### C — Sanctioned locked restore helper

- `export function restoreTicketFile(targetStoreDir: string, sourcePath: string): Ticket` —
  runs under `withTicketPairLock(targetStoreDir, "restore-file", ...)`:
  1. `basename(sourcePath)` must match `^(T|U)-\d{8}-\d{3,4}\.yaml$` — the same
     path-escape guard as `ticketPath`.
  2. Refuse when the live target exists (restoreTicket's idempotence guard, same error
     text class).
  3. **Byte-identical copy**: `readFileSync(sourcePath)` → write to `<target>.tmp-<pid>-<ts>`
     → `renameSync` (atomic; the content is never re-dumped, so byte-identity holds by
     construction).
  4. Parse + `validateTicket` the copy as a WARNING to stderr only (not a refusal) —
     repair restores legitimately re-materialize historical bytes that may predate a
     schema bump; refusing them would block sanctioned repairs.
- This converts gap 3's repair class into a LOCKED operation: a concurrent create can no
  longer allocate or scan-past the restored id between the existence check and the
  rename (restore materializes WITHOUT `linkSync` — exactly the writer class the v1.18.0
  bump guard absorbs after the fact; the pair lock makes the interaction before-the-fact).
- Callers: a new `ticket.ts restore-file <sourcePath> [storeDir]` subcommand (storeDir
  defaults by derivation from the path when unambiguous) and the dev-sync repair-guidance
  wording (3.88 text gains "use `bun scripts/ticket.ts restore-file …`" alongside the
  verbatim-restore instruction). Gate-repair flows get a sanctioned tool instead of raw `cp`.
- The v1.18.0 `existsSync` bump guard STAYS unchanged — defense in depth against writers
  this helper cannot reach (unknown external tools).

### D — Observability

- `inspectTicketLocks(storeDir): LockReport[]` with per lock object
  `{ dir, kind: "flock" | "mkdir" | "free", held: boolean, holder?: string, pid?: number, at?: string, ageMs?: number, stale: boolean, mode?: string }`:
  flock → probe `LOCK_EX|LOCK_NB` on `.ticket-lock.flock` (held iff it fails) + read the
  owner file (an absent probe-block with a stale owner file = `free` + `stale owner`);
  mkdir → `existsSync(.ticket-lock)` + owner + mtime age vs `TICKET_LOCK_STALE_MS`.
- `ticket.ts doctor` gains a **Locks section** reporting the report per store (held/free,
  holder, age, stale). Note: the dispatch asked for "`ticket.ts status`" — no `status`
  subcommand exists; `doctor` is the store-status diagnostic surface, so the section
  lands there (a standalone `locks` subcommand is listed as an open question, not designed in).
- `withTicketLock` / `withTicketLockAsync` record wait duration and emit a stderr warning
  `[ticket-store] lock contention: waited <X>ms for <dir> (held by …)` when wait > 1000ms.
  Warning only — never throws, never gates. Pair lock reports each acquisition's wait
  separately (order + hot lock visible).

### E — Backoff with jitter

- Replace the fixed `Bun.sleepSync(TICKET_LOCK_POLL_MS)` (20ms) poll with
  `delay = min(BASE * 2^attempt, CEILING) * (0.5 + Math.random() * 0.5)`,
  `BASE = TICKET_LOCK_POLL_MS` (20ms, env-overridable name kept), `CEILING = 200ms`.
  Applied in ALL wait loops: sync flock retries, sync mkdir retries, and the async
  variants (`Bun.sleep` with the same schedule).
- Decorrelates the thundering herd (up to 6 concurrent agents on 2026-11-29 all polling
  the same 20ms cadence today); worst-case per-waiter latency is bounded by CEILING.
- Fail-closed deadline (`ticketLockTimeoutMs`, default 5000) and its error text unchanged.

## 4. Backward compatibility

- **Store file format unchanged** — no yaml/schema change; locks live outside ticket files.
- **v1.18.0 semantics preserved**: pair-lock canonical order (service → governance,
  released reverse) unchanged; bump-guard untouched; `createTicket` still fails closed;
  timeout error text pinned by tests unchanged.
- **All existing tests green** — with ONE documented adaptation class: the two
  contention-simulation files listed in §3-A set `TICKET_LOCK_MODE=mkdir` (setup-only
  change; assertions and coverage unchanged). This is called out for the approval gate.
- **NOT re-entrant stays documented** (§3-A ruling: flock is per-open-file-description;
  the contract does not change).
- **Mode-mixing risk, stated honestly**: flock holders and mkdir holders do not exclude
  each other. In practice every process in a checkout imports the same `scripts/` tree at
  runtime, so mode is checkout-uniform; the residual window (a process on an older
  revision mid-landing, or an exotic platform) is an accepted risk made DETECTABLE via
  the owner file's `mode` field (D). The landing should be a single commit (no
  mixed-revision window beyond process start races).

## 5. Non-goals

- No distributed locking, no NFS support, no cross-checkout id reservation (single-machine,
  single-checkout; the v1.16.0 cross-checkout documented limit stands).
- No re-entrant lock API.
- The server's intake lock (its own mkdir + `sleepSync(25)` scheme) is untouched —
  separate mechanism, separate follow-up.
- No change to archive/restore existing functions (`archiveTickets`/`restoreTicket`) —
  they keep composing `withTicketLock` per store; only the new restore helper is pair-locked.

## 6. Files touched (implementation phase — not this delivery)

| File | Change |
|------|--------|
| `scripts/helpers/flock.ts` (new) | FFI flock primitive + lazy mode detection |
| `scripts/helpers/ticket-store.ts` → v1.19.0 | mode dispatch in `withSingleTicketLock`; `withTicketLockAsync` / `withTicketPairLockAsync`; `restoreTicketFile`; `inspectTicketLocks`; backoff |
| `scripts/mcp-upstream-server.ts` | ticket-lock call sites → async variants (intake lock untouched) |
| `scripts/ticket.ts` | doctor Locks section; `restore-file` subcommand |
| `scripts/dev-sync.ts` | 3.88 repair guidance wording (restore-file pointer) |
| `tests/unit/ticket-upstream-triage.test.ts`, `tests/unit/ticket-id-allocation-guard.test.ts` | `TICKET_LOCK_MODE=mkdir` in setup (assertions unchanged) |
| `tests/unit/ticket-flock-lock.test.ts` (new) | two-process flock contention + kill-9 death + backoff schedule |
| `tests/unit/ticket-restore-file.test.ts` (new) | locked restore: pair-lock exclusivity, byte-identity, exists-refusal, schema warn |

## 7. Open questions (approval gate)

1. **Default mode**: `auto` (flock-primary) as designed — confirm, vs. conservative
   `mkdir` default with production wrappers opting in via env. (Design ruling: `auto`;
   the probe evidence is strong and the fallback is behaviorally the status quo.)
2. **Test adaptation**: the two mkdir-simulation files gain `TICKET_LOCK_MODE=mkdir`
   setup. Acceptable under "all existing tests green"? (Design ruling: yes — assertions
   untouched; the stale-takeover test is re-scoped explicitly to the fallback path.)
3. **`locks` subcommand**: doctor-only section as designed, or also a standalone
   `ticket.ts locks` for scripting? (Design ruling: doctor-only, add the subcommand only
   on demonstrated need.)
4. **MCP intake lock**: leave on its sync scheme this delivery (follow-up ticket), or
   fold the async conversion in? (Design ruling: leave out — keep this delivery
   reviewable; the intake lock is a different mechanism with different ownership.)
