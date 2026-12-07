---
status: Accepted
date: 2026-11-12
author: architect
---

# ADR-0105: The Unified 03:00 Batch Runner and Its CLEAN-Gated, Billing-Wall-Excepted Merge Authority

## Context

On 2026-11-12 the user directed an automation restructure (`memory/2026-11-12.md`): the
01:30 fleet review + resync runner (runCount 46) and the 04:00 governance-ticket runner
(runCount 57) were deleted and replaced by ONE unified local ZCode batch runner —
**automation-dfba3ff1** (<!-- validate-md-language:allowlist-begin reason="verbatim automation display name (proper noun) recorded as evidence; the Korean is the name itself, not document prose" -->"매일 오전 3시 통합 배치 — 티켓·리뷰·리싱크·업그레이드"<!-- validate-md-language:allowlist-end -->),
cron `0 3 * * *`, first fire 2026-11-13 03:00 KST — with an explicit merge-authority
pipeline. ADR-0082's never-merge contract was superseded for this runner by the same
user directive; ADR-0089's two-runner cadence table now describes runners that no
longer exist, and §9.8 of the operations workflow still documents them.

The restructure also dropped enforcement rails the retired fleet runner had: the
ADR-0089 degraded mode, the 04:45 wall (replaced by a 13:00 wall with no per-step
budgets), and the per-boundary secrets gate. A same-day multi-agent review meeting
(participants automation-engineer, security-expert, architect, auditor with the
designated dissent seat; two rounds, PM-facilitated) hardened the granted authority
before first fire. Per DEC-20261120-02 the transcript once cited for that session
(`memory/meeting-2026-11-12-unified-batch-runner.md`) was never landed and is NOT
reconstructed; the verbatim dissent blocks in §Preserved dissent below — the record
those rounds were actually answered from — plus the surviving same-day artifacts
(the registered design doc, T-20261112-001/-002/-003,
`docs/reports/2026-11-12-revert-drill.md`) are the authority for that session's
contested questions. Its findings shaped every term below:

- The billing wall is **ACTIVE** (onset 2026-11-03; 13 private repos fail CI with the
  account-level annotation; public repos succeed on the same runner pool —
  `T-20261110-008`, `DEC-20261110-03`). On night one the exception IS the gate:
  14–15 of the wave merges observed on 2026-11-08 (`memory/2026-11-08.md`) already
  merged under exception conditions with no authentication terms.
- ADR-0089's prose authority rotted within one restructure — it granted merge to "the
  01:30 runner only", and within weeks the prompt granted it to any CLEAN PR. Prose
  authority is not enforcement; the boundaries below are mechanical.
- The auditor's dissent position (needs-rework until an out-of-process watchdog and a
  launcher hash-manifest gate are mandatory, not options) was resolved by adopting
  both as mandatory — the watchdog lands with the first fire (T-20261112-002), the
  launcher-side prompt-integrity gate is an upstream request (T-20261112-003).

## Decision

1. **Unified cadence (all times KST)**: ONE local ZCode runner, daily 03:00
   (automation-dfba3ff1), executing the fixed pipeline order **A–J**: STEP A
   governance-ticket batch → STEP B root open-PR merges → STEP C root review+fix+PR
   +merge → STEP D fleet open-PR merges → STEP E sequential per-project reviews and
   upstream-ticket filing → STEP F fleet findings resolution → STEP G backporting →
   STEP H backport PR merge → STEP I upgrade waves (canary-first) → STEP J final CLEAN
   sweep. Per-step deadlines: A by 05:00; B–D by 06:30; E by 08:30 (hard 2-hour
   budget); F by 09:30; G–H by 10:30; I by 12:00; J by 12:45. The global wall clock is
   **13:00**, enforced out-of-process by the watchdog (below) — not self-judged.
   `fork-watch.yml` and `edu-sync.yml` (GitHub-hosted) are unaffected and keep the
   ADR-0089 schedule-change regime.
2. **Merge authority — supersedes ADR-0082's "the runner never merges" FOR THIS
   RUNNER ONLY.** ADR-0082's four validation gates, PR-only landing, ticket state
   machine, and `review → done` human-only rule carry over unchanged; the CLEAN
   discipline (never merge red) is kept and made stricter. The runner may merge a
   generic open PR only when the **merge predicate** passes:
   - **Checks**: the PR's status rollup contains at least one completed check and
     zero failures. An empty rollup is NOT CLEAN — "no checks appeared" never merges.
   - **Worktree integrity (mechanical)**: `assertWorkTreeHealthy` plus the
     repository-config snapshot (`scripts/lib/repo-integrity.ts`), taken BEFORE the
     compensation battery on any exception night; mid-rebase / wrong-branch /
     `core.bare` classes abort the sweep.
   - **Foreign-author ride detection**: PRs authored by non-allowlisted authors, or
     whose branch carries foreign/ridden commits (dependabot class), are excluded
     from unattended merges.
   - **Secrets gate on the merge pathspec**: the full-config gitleaks scan
     (`.github/gitleaks-full.toml`) runs before any merge, scoped to the exported
     changed-path contents — never the raw worktree. The default `.gitleaks.toml`
     (which allowlists `Projects/` entirely) is never a fallback.
   - **Protected paths — hold-for-human-merge**: a PR touching any path in
     `docs/protected-paths.json` (the machine-readable SSOT: `docs/adr/**`,
     `AGENTS.md`, `CONSTITUTION.md`, `docs/governance/**`, `memory/**`,
     `docs/fleet-membership.json`, `scripts/dev-sync.ts`, `scripts/audit.ts`, the
     automation prompts, `.github/workflows/**`, `.github/gitleaks*.toml`,
     `.githooks/**`, `scripts/hooks/**`, `CODEOWNERS`, project external-deps
     manifests) is NEVER merged by the runner. CLEAN discipline is kept on top of
     this — protected paths are a human-merge floor, not a substitute for gates.
     **Amended 2026-12-07**: the floor is now mechanical — `scripts/merge-gate.ts`
     evaluates it against the PR's changed files and refuses with
     `protected_path:<glob>` — and narrow carve-outs exist so that `/sync`'s
     machine-written memory content (the always-appended session block, the
     step 3.96c `memory/skill-review/**` report, and `--fix-structure` separator
     repairs) does not hold every runner PR forever. Each is purely additive and
     each has its own mechanical predicate (see §Amendment 2026-12-07 and §5 of
     that amendment). Every `memory/**` change that removes or alters a line —
     including a same-branch block replacement — remains a hold.
     For the out-of-repo automation-prompt surface (preserved dissent S2),
     `prompts.manifest.json` is the integrity SSOT — the expected SHA256 of each
     authority-bearing automation prompt, checked daily at 06:00 KST by the
     prompt-integrity verifier (T-20261112-003, §Prompt-Integrity); any prompt
     change updates the manifest in the same governance change set.
   - **Ledger-and-delivery integrity (ONE invariant; meeting 2026-11-20,
     T-20261120-001 — consolidates the v4 prompt predicate items 7 and 8)**: a
     merge is recorded with `run-manifest.ts merge` BEFORE the merge command; at
     run end `run-manifest.ts verify --require-merged` must exit 0; a wave
     delivery PR is recorded as a success only when `verify-delivered-versions.ts`
     exited 0 for that project before the merge. A missing required field fails
     the merge rather than logging a gap.
   - **STEP I admission — freshness gate (DEC-20261120-03)**: admission requires
     a fresh ledger review pass per project — a review row with `outcome: pass`
     whose basis HEAD is fresh (the wave's dry-run tree HEAD, or a pass recorded
     within the last 2 nights with no unresolved Critical/High finding since). A
     same-run STEP E pass is expressly NOT required — this supersedes the
     2026-11-18 option-2 phrasing, which remains on record in T-20261119-010.
     Machine-checkable as the ledger's `gateChecks[]` freshness rows (registered
     design AC-14).
3. **Billing-wall exception — nine authentication conditions.** **SUSPENDED at
   meeting 2026-11-20; RE-AUTHORIZED 2026-12-06 under the automated gate (see the
   2026-12-06 Addendum) after explicit owner re-authorization
   (DEC-20261206-01). The nine conditions remain the standing terms; the
   mechanical expiry (condition 9 / predicate (vii)) is
   unchanged.** While the account-level GitHub Actions billing wall makes real CI
   impossible, merges may proceed only when ALL nine hold:
   1. **Evidence class**: a startup_failure-class failure event recorded for the
      PR's head SHA (job annotation "recent account payments have failed or your
      spending limit needs to be increased", runner_id 0, zero steps). "No checks
      appeared" is not evidence.
   2. **Account-wide scope**: the wall is the diagnosed account-level Actions
      billing state (private repos fail, public repos succeed on the same hosted
      pool) — tracked in `T-20261110-008` / `DEC-20261110-03`, not re-diagnosed
      per PR.
   3. **Compensation battery**: what only CI provides (the 3-OS matrix, dependency
      audit, external-deps drift/verify) is executed locally — once per repo per
      night, BEFORE that repo's merge sweep, re-run only on battery-relevant paths
      (per-merge across a many-PR night would blow the B–D window).
   4. **Author allowlist**: only PRs from allowlisted authors (the user's own
      automation and the user) are eligible for exception merges.
   5. **Foreign-author ride detection**: a PR whose branch carries foreign or
      ridden commits is never merged under the exception.
   6. **Full-config secrets scan on the merge pathspec**: `.github/gitleaks-full.toml`
      over the exported changed-path contents before every exception merge.
   7. **Cap 16, wave-atomic**: at most 16 exception merges per night, and a
      canary-approved wave merges atomically — the cap never strands a half-merged
      wave (cap 3 was rejected on exactly this ground; the auditor's cap-3 position
      is preserved as partial dissent below for re-examination).
   8. **Manifest record**: every exception merge, with its gh-CLI evidence output,
      lands in the run manifest. Wall evidence comes from `gh` CLI output only —
      no credential or token is ever stored in prompt or prompt-adjacent files.
   9. **Event-based expiry (mechanical)**: the exception is not perpetually armed.
      It auto-expires on the first real green CI run; the gate script reads the
      tracked ticket's state (mechanical), and the wall's resolution is the
      user-only billing fix recorded in `T-20261110-008`.
4. **Degraded-mode kill-switch**: the stop-file `.pipeline-state/automation-stop`
   (JSON: reason, ISO timestamp, pid; written by `scripts/watchdog-automation-stop.ts`)
   is the single enforcement point for degraded mode. When present, the runner
   enters degraded mode — no further merges; in-flight atomic units finish. The
   watchdog writes it at the 13:00 wall (killing the run past deadline + 15 minutes
   and stamping the automation lock dead for `--break-stale` recovery, never
   mid-merge), and the runner writes it on the >2-gate-failures stop condition.
   This restores the ADR-0089 degraded-mode intent that the unified prompt dropped.
5. **First-fire precondition**: the governance PR carrying this ADR, the §9.8
   rewrite, `docs/protected-paths.json`, and the registered design doc must be
   merged by **02:00 KST 2026-11-13**. If not merged, the runner aborts no-op and
   re-arms its skip guard — unratified authority does not run.
6. **Self-authority limits (mechanical)**: STEP E is review-and-file only — it never
   claims or processes any ticket, including its own; all fix work belongs to STEP F
   under the nightly cap. `U-` upstream tickets are out of scope (they belong to hub
   triage). Upstream filing requires the dedup pre-check (open `U-` tickets plus
   LOCAL-PATCH markers). The protected-paths floor means the runner can never merge
   changes to its own authority, gates, or this ADR.
7. **Amendments**:
   - **Supersedes ADR-0082** cadence references and its never-merge rule **for this
     runner only**; ADR-0082's safety rules (four gates, PR-only landing, ticket
     state machine, deferral while a manual dispatch runs) carry over unchanged.
   - **Amends ADR-0089**: Decision 1's two-runner cadence table and the 01:30/04:00
     schedules are superseded by the unified runner; Decision 2's unattended merge
     policy (CLEAN-only, canary-first upgrades) is carried forward INTO this ADR's
     stricter predicate rather than left attached to the retired runner; Decision 3's
     schedule-change rule (ADR + §9.8 + prompts move together) stays in force and its
     scope now names this ADR's surfaces — `docs/protected-paths.json` and the
     registered design doc join the same-change-set requirement.
   - **Amendment 2026-11-25 (fleet delivery of the full-scan config; design
     `docs/designs/2026-11-25-upgrade-runner-machinery-batch-design.md` §4.7,
     T-20261124-007)**: merge predicate 4 names `.github/gitleaks-full.toml`, and no
     fleet repository carried it, so no fleet pull request could satisfy the
     predicate. The engine now delivers the file to every fleet repository from
     `templates/common/.github/gitleaks-full.toml`, a byte copy of the root file
     (a drift test fails CI on divergence). The fail-closed rule and the predicate
     text are unchanged: there is one scanning configuration. The path joins
     `fleetParityCarveOut.paths` in `docs/protected-paths.json` so a fleet upgrade
     wave may carry it under the carve-out's conditions (passed STEP I gates, blob
     byte-identical to the template source, `verify-delivered-versions.ts` exit 0);
     it carries the engine's LOCKED claim, which the parity-closure guard requires
     of every carve-out entry. Root-repository merges that touch the path stay
     hold-for-human-merge under `docs/adr/**` and `.github/gitleaks*.toml`.
8. **Mechanics bound by artifacts, not prose** (design doc
   `docs/designs/2026-11-12-unified-batch-runner-design.md`, spec-registered): the
   run manifest (`.pipeline-state/run-manifest-<date>.json`, written at STEP 0 with
   pre-run SHAs before any merge) records pre/post HEAD per repo, merged PR SHAs,
   the sanctioned-repair log, and billing-wall evidence; the checked-in expected-
   failure list `docs/expected-gate-failures.json` defines "sanctioned repair" —
   routine repairs against that list are logged, not escalated, and every sanctioned
   repair still passes the secrets gate; more than 2 gate failures outside the list
   trips the stop-file. A revert runbook (reverse-order revert, CLEAN-gated, executed
   by the next night's STEP 0 or a human) covers any merged night, and one revert
   drill is required before first fire — an untested runbook is documentation, not a
   control.

## Residual-risk register (meeting 2026-11-20, security-expert)

- Pre-review containment (`scripts/contained-run.ts` v1) does NOT close unrestricted
  filesystem reads (`~/.ssh`, `../..`), arbitrary egress, or a project-authored
  `scripts/audit.ts` deciding its own verdict; full sandbox/tmp-mirror containment
  is deferred to v2.

## Preserved dissent (verbatim; per DEC-20261120-02 the session transcript was never landed — these blocks are the authority of record)

> **S2 (residual, ISSUE 2):** "in-repo self-amendment vector closed by mechanical
> protected paths + never-claim; out-of-repo prompt self-edit vector remains open —
> launcher hash-manifest gate is a required addition, not an option." … "automation
> prompts are not git-tracked, so the diff gate cannot cover them; their protection
> stays procedural … A cross-run authority escalation invisible to every in-repo gate."

> **S5 (ISSUE 4, partial):** "every rail is enforced by the thing it guards (P1)" —
> "The runner verifies CLEAN and executes merges in that same mutable worktree; the
> 13:00 wall, the '>2 failing projects' stop, and 'unexpected gate failure'
> classification are all self-judged by the agent — a hung `bun install` blows the
> wall because nothing outside the agent enforces it."

> **Cap 16 vs cap 3 (ISSUE 1, partial):** the auditor's cap-3 was not withdrawn — it
> was superseded by security-expert's wave-atomicity rebuttal (cap 3 strands a
> canary-approved wave half-merged). Recorded as partial dissent pending
> re-examination at the next review cycle. The 9 authentication conditions address
> the auditor's underlying concern (unauthenticated merge-anyway); the cap number
> remains contested.

The S5 and cap concerns convert to conditional-adopted with implementation pending:
the watchdog stop-file is mandatory and lands before first fire (T-20261112-002);
the launcher hash-manifest gate is T-20261112-003; cap 16 vs cap 3 re-examines after
one week of observed runs.

Supersession note (2026-11-20, DEC-20261120-02): the meeting transcript this section
was once said to quote (`memory/meeting-2026-11-12-unified-batch-runner.md`) NEVER
existed in the git record; no reconstruction is made. These verbatim blocks ARE the
authority of record for the session's contested questions, together with the
registered design doc and the action-item tickets T-20261112-001/-002/-003 (plus
`docs/reports/2026-11-12-revert-drill.md`). The v5 prompt ratification (2026-11-20)
carries this corrected citation into the runner's authority prompt; the surviving
artifacts of the T-20261112 action-item era are the honest map of what exists.

## Governance

- The merge predicate and the nine billing-wall conditions are decision-of-record
  here; the runner prompt cites them by reference, it does not restate them as
  convention.
- `docs/protected-paths.json` is the machine-readable SSOT for the protected-path
  floor (same pattern as `docs/fleet-membership.json`); changes to it are themselves
  protected (human merge only).
- Sanctioned repairs are list-backed (`docs/expected-gate-failures.json`); the list
  is versioned in git and grows only through the PR path.
- The watchdog (`scripts/watchdog-automation-stop.ts` + the host 13:00 cron entry)
  is operator-managed; its crontab entry is host state, recorded in the drill/report
  evidence, not in the repo.
- The cap 16 vs cap 3 re-examination (Preserved dissent) is DUE — one week of
  observed runs elapsed (2026-11-20) without the review being held; it is scheduled
  with the next runner review (meeting 2026-11-20).

## Consequences

- Positive: the workspace's most powerful automation (generic unattended merges
  across root and a 16-project fleet) operates under an authenticated, mechanically
  bounded, externally enforced authority instead of prompt prose; the billing wall —
  currently the DOMINANT merge path — gains authentication terms before first fire
  rather than after an incident.
- Cost: nightly throughput is capped and windowed (per-step deadlines; wall 13:00);
  exception nights carry a real local compensation battery; one governance artifact
  set (this ADR, §9.8, the SSOT JSON, the design doc) must be maintained in the same
  change set as any future schedule or authority change; three follow-up items remain
  open (T-20261112-003 launcher gate; cap re-examination; `gh` never-started
  predicate one-liner to be published as a DEC annotation riding this PR).
- Neutral: the 03:00 governance-ticket batch's ADR-0082 contract (gates, state
  machine, human-only `review → done`) is unchanged — only the merge prohibition
  moves, and only for this runner.

## Accessibility Impact

No accessibility impact — governance/automation cadence and merge-policy change with
no UI (ADR-0065/0070 posture; runner and watchdog output remains plain text).

## Addendum (2026-12-06): Billing-wall exception re-authorized with an automated gate

Decision 3's suspension is lifted by explicit owner re-authorization (DEC-20261206-01). The nine authentication conditions are unchanged; what changes is that the fallback now has a machine gate instead of a shell harness.

1. **Single classifier.** `scripts/merge-gate.ts` (new, layer `L0+L1`) classifies one PR as `GREEN`, `BILLING_WALL`, `RED`, `PENDING`, `EMPTY`, `REFUSED`, or `UNKNOWN`. Condition (i) evidence is enforced mechanically: a `startup_failure` workflow run for the head SHA whose jobs all carry `runner_id 0` and zero steps, plus a check-run annotation matching the account-level billing message. "No checks appeared" is never evidence.
2. **Verdict-only.** The gate never runs `gh pr merge`; it exits `0` when a merge is permitted and `1` when refused. The caller (sync skill, batch runner) remains the only merge actor, which preserves this ADR's merge-authority model.
3. **Battery is delivered.** `scripts/battery.ts` moves from layer `L0` to `L0+L1`, so the compensation battery in condition (iii) is available in `templates/common` and fleet projects instead of only at the workspace root. Exit codes remain the verdict.
4. **Caller confirmations.** Account-wide scope (condition ii) stays a caller assertion (`--account-scope-confirmed`) because the wall is diagnosed once per run in `T-20261110-008`, not per PR. The per-night cap (condition v), author allowlist (condition iv), fork refusal, optional full-config secrets scan (condition vi), and external-deps verify are enforced by the gate.
5. **Exception marker.** Every `BILLING_WALL` merge carries `test-integrity: unverified` plus the gate's evidence JSON in the run or task log (condition viii). No credential is stored.
6. **Expiry unchanged.** Condition (ix) still voids the exception on the first real green CI run; the gate is not armed beyond that event.

The sync skill's auto-merge close-out and the batch-runner prompt (v7) call the gate. Protected paths remain a human-merge floor.

## Amendment (2026-12-07): Protected-path enforcement point and the memory session-append carve-out

Decision 2's protected-path floor was prose with no implementation: `scripts/merge-gate.ts`
carried no protected-path logic, while `/sync` step 2 always appends a
`memory/YYYY-MM-DD.md` session block. Taken literally, every PR the runner produces
touched `memory/**` and was hold-for-human-merge forever — the exact contradiction
observed on 2026-12-07, and a standing denial of this ADR's premise that the runner
merges nightly. `T-20261207-007` recorded the conflict and its three candidate
resolutions.

1. **The rule stays.** `memory/**` remains protected. The rule exists because an
   agent must not rewrite or delete session history in a PR it merges itself: memory
   is the durable record an unattended merge could otherwise launder. Exempting the
   path, or narrowing it to a hand-curated subset, would remove that guarantee for
   the machine-appended content too.
2. **The auto-append is permitted by a precise carve-out, not by an exemption.** A
   `memory/**` diff is permitted only when ALL of the following hold, each
   mechanically checkable from the PR diff:
   - the path is a dated session log, `memory/YYYY-MM-DD.md` (one path segment);
   - the diff is purely additive: no removed lines, no deletion, no rename;
   - the additions form one contiguous block — at end of file, or placed mid-file
     with the block's own `---` separator as its last added line, so it cannot
     fuse two pre-existing blocks into one segment;
   - the block's first content line is the dev-sync session marker for THIS PR's
     head branch (`<!-- dev-sync:session branch=<head-ref> -->`) and it carries a
     `## Session Summary` heading.
   Anything else under `memory/**` still yields the hold. Explicitly held:
   `memory/MEMORY.md` index rows (a cross-branch collision surface whose rows are a
   curated index), `memory/archive/**`, `memory/skill-review/**` (agent-authored
   evidence, not a machine append), `memory/.structure-baseline.json`, edits to a
   pre-existing block or heading, and any deletion.
3. **Enforcement point: `scripts/merge-gate.ts` (v1.1.0).** It is the only in-repo
   gate that receives the PR's changed files and, when the carve-out is claimed, its
   diff. Placing the predicate there makes it mechanical and auditable instead of
   prompt prose: the runner's prompt lives in an out-of-repo store (preserved
   dissent S2 — `prompts.manifest.json` records the expected SHA256 of each
   authority-bearing prompt, and `scripts/verify-prompt-integrity.ts` reconciles the
   live text against it daily at 06:00 KST, out-of-process, so a prompt self-edit is
   detected; detection is not audit, so the predicate itself still belongs in the
   gate, where it is testable offline). The arm runs
   after the author checks and before the check-rollup arms, so no protected PR can
   report GREEN; it refuses with `protected_path:<glob>`, keeps every existing
   verdict arm unchanged, and fails closed — a missing or unreadable
   `docs/protected-paths.json` refuses, and a carve-out candidate whose diff cannot
   be read refuses (`protected_path_diff_unavailable`).
   **Resolution rule (v1.2.0, `T-20261207-011`)**: the SSOT is L0-only and is never
   delivered, so a `Projects/*` fleet checkout reads the **workspace-root**
   `docs/protected-paths.json`, and the root file wins over any project-local copy
   so a project cannot supply a laxer floor. A standalone checkout keeps its own
   local file; `--protected-paths <path>` overrides both. Every config refusal names
   the path it attempted.
4. **Residual, recorded honestly.** A PR that changes `memory/MEMORY.md` (the
   first sync of a day, before the index row exists on main) still holds for a human.
   That is deliberate: the index is a curated table, and an unattended merge of index
   rows from parallel branches is a conflict and staleness surface. The carve-out
   covers the session log only.
5. **Extension to the remaining machine-written additive shapes (2026-12-07,
   `T-20261207-010`).** Two of the three shapes the first amendment left held are
   machine-written **additive** content, and the carve-out now names them; the
   third is refused on evidence.
   - **`memory/skill-review/YYYY-MM-DD.md` is permitted** when the diff is purely
     additive and the added block is the generator's own block: the heading
     `# Skill Session Review — <the file's date>`, the
     `scripts/skill-session-review.ts v<semver>` attribution line, and a
     `## Summary` section. Step 3.96c writes this file append-only
     (`fs.appendFileSync`), so no shape it produces removes or rewrites a line. The
     predicate is checkable from the diff alone, and a line change inside the file
     still holds.
   - **`--fix-structure` separator repairs are permitted** when the diff adds
     nothing but `---` lines and changes no other line, and each inserted separator
     is immediately followed by a `## Session Summary` heading — the mechanical
     signature of `helpers/memory-structure-fix.ts`, which only ever inserts
     separators. A separator inserted directly after another separator holds
     (it would create an empty segment). This shape composes with the session-block
     append inside one dated log, which is the shape live PRs actually carry.
   - **The same-branch block replacement stays held.** `gh pr diff` is a merge-base
     diff, so any removal inside a dated log necessarily touches content that
     already exists on the base branch — a *landed* block. A within-PR re-run whose
     earlier block lives only on the PR branch nets out as a purely additive
     append, so the shape as originally framed does not reach the gate at all.
     Measured over the last 200 first-parent merges on 2026-12-07: **0** PRs removed
     their own branch's marker while **21** removed a foreign one, i.e. every
     observed removal was a rewrite of another branch's landed record. Admitting
     the shape would answer the test this floor exists for with "yes": an agent
     could rewrite landed session history in a PR it merges itself. A human merges
     such a PR, or the branch is re-synced so its diff is additive again.
   
   The extension adds no removal arm, no exemption, and no environment-variable or
   caller-flag skip path: every rule of item 2 is unchanged, the new shapes are
   additive-only, and any added run the gate cannot classify refuses.

## References

- Hardening session record: the transcript file once cited here
  (`memory/meeting-2026-11-12-unified-batch-runner.md`) was never landed; per
  DEC-20261120-02 the authority of record is this ADR's §Preserved-dissent plus the
  registered design doc and T-20261112-001/-002/-003
- Restructure record: `memory/2026-11-12.md` (automation-dfba3ff1 creation; deletions
  automation-a440106a, automation-3c442369)
- Supersedes (merge prohibition, this runner only): ADR-0082
  `docs/adr/0082-local-only-governance-ticket-processing.md`
- Amends: ADR-0089 `docs/adr/0089-local-automation-cadence-and-unattended-merge-policy.md`
- Billing wall: `tickets/governance/T-20261110-008.yaml`, `docs/decisions/DEC-20261110-03.md`,
  `docs/reports/2026-11-08-project-resync-daily.md`
- Protected-path SSOT: `docs/protected-paths.json`; expected-failure list:
  `docs/expected-gate-failures.json`
- Protected-path enforcement and the memory session-append carve-out (Amendment
  2026-12-07, T-20261207-007): `docs/designs/2026-12-07-protected-path-memory-carveout-design.md`
- Residual machine-written memory shapes (Amendment 2026-12-07 §5,
  T-20261207-010): the same design doc, §Amendment 2026-12-07b
- Design doc (spec `2026-11-12-unified-batch-runner`): `docs/designs/2026-11-12-unified-batch-runner-design.md`
- Watchdog: `scripts/watchdog-automation-stop.ts` (T-20261112-002); launcher
  prompt-integrity gate: T-20261112-003
- Workflow rewrite: `docs/constitution/09-operations-workflow.md` §9.8
