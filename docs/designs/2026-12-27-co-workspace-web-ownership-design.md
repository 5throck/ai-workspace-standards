# Co-workspace web async ownership + empty team list + compose log bounds

- **Status**: implemented (design 2026-12-27).
- **Spec id**: `2026-12-27-co-workspace-web-ownership-design`.
- **Scope**: reliability wave for the modular workspace UI (`services/co-workspace/web/ws/`)
  and the Docker compose logging posture. LibreChat removal already on this branch is
  intentional and out of scope here. No new runtime npm dependencies; API contract unchanged;
  existing user-facing languages preserved (no new strings needed — fixes reuse existing
  i18n keys).

## Problem

Three reliability defects, all observed with ordinary user interaction:

1. **Stale async completions leak across a team switch** (`web/ws/chat.js`). After a team
   switch detaches an in-flight turn, the old `send()` / `uploadFiles()` / Stop-handler
   continuations still mutate mount-global state:
   - `send()`'s `finally` clears the single activity timer and unconditionally calls
     `setBusy(false)` — it can kill the *new* turn's activity timer, hide the new turn's
     busy indicator, and re-enable the composer while a new turn is running.
   - `send()`'s dispatch-acknowledged path runs `pendingAttachments = []` and rotates
     `attachmentTurnId` after an await — a stale send succeeding after a switch wipes the
     *new* team's staged attachments (A-B-A: switching back to the original team does not
     save it, because the guard is tenant equality only).
   - `uploadFiles()`'s error path shows the *old* team's upload failure on the *new*
     team's status line.
   - Selecting the empty state (`teamSelected(null)`) returns *before* the active-turn
     detach: the old turn keeps its controller, its activity timer keeps painting the
     global activity chip, and the composer stays blocked (or, after completion,
     re-enabled against nothing).

2. **Empty authorized team list leaves a stale selection** (`web/ws/shell.js`). When
   `/tenants?mine=1` returns zero teams (last team deleted, entitlement lost), `app.selectTeam(null)`
   early-returns, so `state.currentTenantId`, the `#/team/<id>` hash, the transcript, the
   composer controls and the stale sidebar selection all survive; a late response must not
   repopulate any of them.

3. **Container logs are unbounded** (`docker/`). Neither the gateway nor the isolation
   broker sets a logging driver or rotation limit; the runbook records this as a
   documented gap. The verified online backup + host-cron instructions
   (`docs/backup-restore.md` §2.1–§2.2) are already in place and are referenced, not rewritten.

## Design

### 1. View-generation ownership in `chat.js`

A mount-local generation counter `viewGen` is bumped on **every** `teamSelected(team)`
call (including the null selection). Every async flow captures `gen = viewGen` at entry
and treats any later await boundary as unowned unless the turn is still the view's active
turn. Ownership predicate: `activeTurn === turn` (identity, not tenant equality — this is
what makes A-B-A safe).

- `send()`: the dispatch-acknowledged attachment rotation runs only while
  `activeTurn === turn` and `currentTeam?.tenantId === tenantId`. The `finally` block
  splits: turn-owned teardown (clear the activity timer only if the timer slot still
  belongs to this turn, hide the activity chip, `setBusy(false)`, voice hooks,
  `loadTeams()`) runs only for the current owner; a stale completion only detaches local
  remnants (no composer, timer, busy, or voice mutation).
- Activity timer: `armActivity(turn)` records the owner turn; `clearActivity(turn)` clears
  and hides only when the slot still belongs to that turn. `teamSelected` detaches with
  `clearActivity(activeTurn)` so a stale interval can never repaint the global chip.
- `uploadFiles()`/`removeAttachment()`: tenant id and attachment turn id are snapshotted
  at entry (already the case); the stale error path drops the `app.say` call when the view
  generation moved on. Composer/busy recomputation stays (the counters are real).
- Stop handler: the run-scoped cancel request is still sent (cancelling the server-side
  run is correct even after a switch); the post-await state mutation on the turn bubble
  and the stop-button state are guarded by generation so a stale cancel cannot paint the
  current view.
- Existing semantics preserved: run-scoped Stop only (x-run-id, never tenant-wide), the
  SSE-disconnect-cancels behavior, history-replay sequencing (`dispatchSeq`), and the
  "never claim completion on an unterminated stream" rule.

### 2. Empty selection clearing in `shell.js`

`app.selectTeam(team)` gains a real null branch: clear `state.currentTenantId`, clear the
`#/team/...` hash (replaceState back to the plain path — no `hashchange` event fires, so
no loop), and call `app.hooks.teamSelected?.(null)`. `chat.teamSelected(null)` then clears
the transcript, shows the select hint, disables the composer controls (send, input,
attach), and detaches any active turn via the same path as a team change. Repopulation
paths are all generation-guarded already: `loadTeams()` uses the `teams` view scope, chat
history uses `dispatchSeq`, and the hashchange handler only selects teams resolvable
against the fresh list.

### 3. Compose log bounds

- `docker-compose.yml` (gateway `co-workspace` service — inherited by the dev, isolation
  and volume overlays): `logging: { driver: json-file, options: { max-size: "10m",
  max-file: "3" } }`.
- `docker-compose.isolation.yml` (broker `docker-broker` service — present in both bind
  and volume deployments, which both layer this file): same limits.
- `docs/operator-runbook.md` §8.1: replace the documented "log retention gap" with the
  configured limits (30 MiB ceiling per container) and cross-reference the existing
  verified backup + host-cron instructions in `docs/backup-restore.md` §2.1–§2.2
  (online `VACUUM INTO` backup with `PRAGMA integrity_check` verification, retention
  prune, and the host-owned cron/systemd scheduling section) as the data-durability
  counterpart — unchanged, verified instructions, not restated.

## Verification table

| Claim | Check |
|---|---|
| Stale send cannot mutate the new team's composer/busy/activity/attachments | Playwright regression: dispatch a delayed turn on team A, switch to team B mid-turn, assert B's composer state, attachments and activity chip are untouched by A's completion (and A-B-A: back to A) |
| Stale upload error does not paint the current team's status | Same regression, upload variant |
| Run-scoped Stop still works; SSE disconnect still cancels | Existing suite (`co-workspace-sse-cancel.test.ts`, workspace-ui stop-contract source guards) plus the new browser regression |
| Empty team list clears selection, hash, transcript, composer; no late repopulation | Playwright regression on a fixture whose only team is deleted; static guards for the selectTeam(null) branch |
| Log bounds on gateway + broker across base/bind/volume | `docker compose config` resolves all three variants with the logging block present; runbook updated |
| No new runtime deps; API unchanged; languages preserved | `bun install` state untouched; unit suites + typecheck pass; no i18n key added |

## Risks and accepted trade-offs

- Uploads already in flight against a departed tenant continue server-side (snapshot
  semantics); the server's one-hour staging TTL reaps them. Client-side they are detached
  objects only.
- A stale stop-click still cancels the old team's server-side run — intended: the user
  asked for it, and the response paints nothing.
- The json-file log caps are per-container and survive `docker compose down` log loss
  limits are the same trade the Docker daemon default makes; 3 × 10 MiB per service keeps
  incident triage viable.
