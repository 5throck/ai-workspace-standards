# Design: Orca Unified Runner Safety Controls

- **Spec id**: `2026-12-02-orca-unified-runner-safety`
- **Date**: 2026-12-02
- **Status**: implemented for the shipped controls (2026-12-07; `8ea9381cc`, PR #2335). Activation remains gated by §5 release criteria — the controls exist and are enforced where they apply, but the Orca automation is still not enabled.
- **Source**: owner request to harden the unified 03:00 KST runner before adopting it in Orca.
- **Related**: ADR-0105; `2026-11-12-unified-batch-runner-design`; `2026-11-20-runner-hardening-integrity-design`; `2026-11-25-upgrade-runner-machinery-batch-design`.

## 1. Objective and scope

Make unattended execution fail closed when the lock, watchdog, ledger, review admission, secret scan, delivery verification, or live prompt integrity cannot be demonstrated. Preserve the owner's dirty worktrees and the existing protected-path and merge policies. This design specifies root automation machinery; it does not authorize changing the standing prompt, activating a scheduler, or merging protected paths without the applicable governance path. Until all release criteria in §5 are demonstrated, keep the Orca automation disabled.

## 2. Observed gaps

1. The `automation-lock.ts acquire` CLI writes its own short-lived process ID. After exit, a concurrent runner and the watchdog can regard an active run as stale.
2. `run-manifest.ts merge` appends a merge row before the remote merge; the row is not independent proof of the outcome. Date-family verification can be satisfied by a different run and treats a no-merge run as failure under `--require-merged`.
3. The Step I gate checks review rows in the current manifest only. Recent cross-night reviews and unresolved findings cannot be established solely from that row. Counts alone do not prove that each admitted project has a passing gate for its actual basis.
4. A final-tree scan plus final-range deletions misses sensitive blobs introduced and then removed within the range.
5. The historical prompt simultaneously describes delivery verification after merge and as a prerequisite to merge. Its existing prompt verifier targets a different automation store, so it cannot be presumed to cover Orca.

## 3. Design decisions

### 3.1 Process ownership and state

A persistent supervisor owns a fixed, shared lock for the whole run. Its identity must include host, process identity robust against PID reuse, and an unguessable per-run owner token. Acquire is exclusive; release checks the owner token. Atomic creation and stale takeover must resist concurrent contenders. A foreign or ambiguous owner is not automatically broken. Lock files and watchdog stop state live in a deliberately shared state directory, not a per-worktree directory. Recovery documents how to establish owner death; no blind `--force` or foreign-host takeover is permitted.

The independent watchdog checks the actual supervisor and can issue an authenticated run-scoped stop at the wall. The supervisor and children must honor the stop at safe boundaries and deadlines; no claim of independent enforcement may rely solely on an agent instruction. Test crashes, concurrent starts, PID reuse, stale tokens, ownership mismatch, clock boundaries, and watchdog activation. Any corrupt or unreadable stop record, or any nonzero stop-gate exit, aborts mutations. Do not silently treat malformed events as stale heartbeats.

### 3.2 Ledger and remote merge reconciliation

Separate durable `intent` from `confirmed` merge events. Capture run ID, repository identity, PR number, approved head/base, intent time and a stable attempt ID before the command. Confirm only after independently querying remote PR state and storing actual merged SHA and time. A failed or interrupted attempt remains unresolved until reconciliation; it cannot appear in the confirmed reverse-order revert list. Verification identifies this run, requires every intent to be terminal and confirmed rows to match remote evidence, and explicitly accepts a run with zero attempts. Historical records remain readable without treating old intent-like rows as new confirmations. Document migration and compatibility; never hand-edit ledger JSON.

### 3.3 Review admission and scope

Record project identity, review outcome, tier, exact reviewed tree, timestamp, and finding evidence. Search verified prior ledgers as well as this run. Reject unknown, future, corrupt, ambiguous, failed, or superseded records. When an older pass refers to a different tree, admit only with independently verifiable evidence of no unresolved Critical/High finding since the review and no change requiring review under the review skill; otherwise re-review or skip. A runner-supplied SHA alone is not proof of the current tree. Reassert the tree at dry-run and before real delivery. Each admitted project needs its own passing gate row, and each skipped project its own skip row; reject duplicate, count-only, or other-run coverage. Scope closure classifies every fleet project against its variant or documented exclusion.

### 3.4 History-wide secret scanning

For the exact base-to-head history, enumerate every commit being introduced and every changed blob, including blobs later deleted or replaced and add-then-remove paths. Read blobs by object ID into an isolated temporary export without executing repo contents or following symlinks. Apply the repository's required full configuration to every export with `--redact`; never print blob contents. Check credential path patterns independently across the same history, including renames and non-printable/case-normalized paths. Missing config, unsupported object type, truncated enumeration, tool failure, or scan failure denies the merge. Recheck the remote head/base before merge. Tests include a synthetic secret removed within a surviving file and a file added and removed entirely.

### 3.5 Delivery, containment and prompt authority

Pre-merge verification runs on the exact candidate tree with the correct template. Post-merge verification runs separately against the actual merged default-branch tree. A post-merge failure records an incomplete delivery and its merge SHA and routes follow-up or revert work; a conflict-preserved file is never blindly overwritten. The containment boundary covers every path that can invoke project-controlled code, including hooks and spawned package scripts. Read-only checks must reject unexpected tree changes; controlled delivery must have an explicit authorized mutation contract.

The ratified prompt snapshot and `prompts.manifest.json` hash must change together. The verifier must retrieve the exact live prompt bytes from the actual Orca automation identified by immutable ID, fail closed on lookup failure or ambiguity, and compare them to the registered hash; a verifier for another app is not evidence. Test UTF-8 byte identity, a changed prompt, missing automation, CLI errors and manual-run bypass of scheduler prechecks. Record the deployment and verifier evidence before enabling the schedule. A disabled draft is not a ratified production prompt.

### 3.6 Scheduling and reporting

All run dates, deadlines, late starts, and carryovers use `Asia/Seoul`. Define and test the scheduled-night calendar, exact previous-night date, missing-manifest exits, restart behavior, and persisted carried Step I scope. Report failed control evidence accurately. In degraded mode, no prohibited publication occurs; findings without verified origin state are labeled as local handoff items. Never mark a run successful on the strength of a row or report alone.

## 4. Alternatives and impact

| Alternative | Benefit | Rejected because |
| --- | --- | --- |
| Keep short-lived CLI lock and trust prompt serialization | Small change | Does not retain a live owner or protect concurrent automation sessions. |
| Treat intent as merged and reconcile only by human | Compatible with old rows | A crash can create false audit and revert evidence. |
| Scan only final tree and deleted paths | Fast | Intermediate blobs can remain permanently in Git history. |
| Enable the existing draft immediately | Preserves schedule | The independent enforcement and integrity prerequisites are unproven. |

These are workspace-root operational controls. No template propagation is implied. Claude Code and Antigravity may invoke the same root tools but need no platform-specific instruction changes; Orca's integration requires explicit verification rather than assuming identical behavior across platforms.

## 5. Acceptance and rollout

- [ ] Supervisor ownership, stale recovery and independently enforced watchdog are implemented and tested with concurrent processes and interruption.
- [ ] Stop handling fails closed on all malformed and unreadable states.
- [ ] Ledger intent, remote confirmation, reconciliation, zero-merge runs, legacy data and per-run verification have meaningful tests.
- [ ] Step I gate checks each actual project basis and verified prior-review/finding evidence, and coverage compares identities and verdicts rather than arithmetic counts.
- [ ] Full-config redacted secret checks cover all introduced history and deny credential paths, including deleted and transient files.
- [ ] Pre-merge and post-merge delivery verification and containment have passing positive and negative tests.
- [ ] Actual Orca prompt bytes, registered manifest hash, and deployed verifier are reconciled in an approved governance change set.
- [ ] Schedule, watchdog installation, alerting, wake policy, late starts and interruption/restart behavior are exercised in a non-mutating rehearsal.
- [ ] Existing worktrees and foreign changes remain untouched. Every incomplete item remains visible in the handoff. Keep the automation disabled until all release criteria pass.
