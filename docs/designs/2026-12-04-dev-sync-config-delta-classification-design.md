# Repo-Config Delta Classification and Fresh-Worktree Ticket-Store Bootstrap — Design

- **Status**: implemented
- **Date**: 2026-12-04
- **Owner**: architect (dispatched by PM)
- **Related**: `T-20261202-024` (normal), `scripts/lib/repo-integrity.ts`, dev-sync step 4.88 Arm 1 and step 3.87, `docs/designs/2026-12-03-config-delta-diagnostic-design.md` (PR #2345, commit c37dcf2f0 — diagnostics only, explicitly defers this fix), `docs/designs/2026-11-29-ticket-store-root-resolution-design.md` §3.1/§3.3, `scripts/ticket.ts mirror-store` (ticket-store helper v1.20.0 feature; helper file now v1.21.0), ADR-0065 / ADR-0070 (UI scope)
- **UI exemption**: script/docs change only, no UI surface — exempt per ADR-0065 and ADR-0070.
- **Secrecy rule**: this document contains no credential, secret, or key value.

## 1. Problem

Two gaps in the dev-sync gates turn legitimate states into hard failures:

**(A) Every repo-config delta FATALs, including benign concurrent-branch writes.** Step 4.88 Arm 1 snapshots the repository's local git config at run start and again after the test steps; `snapshotRepoConfig` (`scripts/lib/repo-integrity.ts:332-368`) captures all local `key=value` rows and `diffRepoConfig` (`:405-427`) is key-level and multi-value aware — but ANY delta is FATAL (`scripts/dev-sync.ts:2629`; delta computed at `:2625-2626`). The diagnostic-only fix in PR #2345 (`docs/designs/2026-12-03-config-delta-diagnostic-design.md`, dev-sync 1.59.1) improved the printed evidence and explicitly deferred classification; it also objects that ignoring sibling-branch keys would hide spawned-child writes to a spawned child's own section. That objection must be answered here.

The motivating benign case: `git switch`/`git checkout` of a branch whose `<branch>.merge` / `<branch>.remote` rows differ from the previous branch writes new rows into the shared local config. That is git's own bookkeeping about which branch tracks what — not repository corruption — yet it trips the FATAL and blocks the sync.

**(B) Gate 3.87 is cwd-relative and fresh worktrees lack the ticket store's ignored/untracked halves.** Gate 3.87 (`scripts/dev-sync.ts:1599-1633`) resolves the ticket store with `path.join` from the cwd. Fresh linked worktrees do not have the gitignored/untracked store halves (`.gitignore:172-181`), so every cited ticket id resolves nowhere and the gate FATALs until the store is hand-copied (7+ trains on 2026-11-29). The sanctioned remedy is `bun scripts/ticket.ts mirror-store --from <main-checkout-root>` (`scripts/ticket.ts:963`; usage `:979` — byte-identical, source pair-locked, all-or-nothing, `--absent-only` mode per the root-resolution design §3.1), and §3.3 of that design ruled implicit auto-mirror INSIDE the gate band OFF: the 3.x band stays read-only and lock-free. The remedy is still manual, which the 2026-11-29 incidents show agents get wrong (one proposed rewriting memory citations instead of copying the store).

## 2. Verified facts

| Fact | Evidence |
|---|---|
| `snapshotRepoConfig` reads all local config rows (plus the effective bare probe and worktree-extension probe). | `scripts/lib/repo-integrity.ts:332-368` |
| `diffRepoConfig` is key-level and multi-value aware: added/removed are key-level; changed keys print before→after value sets. | `scripts/lib/repo-integrity.ts:405-427` |
| Any config delta (local or `wt:` per-worktree scope) is FATAL in step 4.88 Arm 1. | `scripts/dev-sync.ts:2625-2626` (diff), `:2629` (FATAL line); Arm 1 rationale comment `:2588-2610` |
| There is NO environment skip path for either 4.88 arm — the contract is explicit. | `scripts/dev-sync.ts:2610` |
| Gate 3.87's store dirs are cwd-relative; fresh detached worktrees FATALed until the store was hand-copied; auto-mirror inside the band was ruled out (guidance-only). | `scripts/dev-sync.ts:1599-1633` (v1.59.0 comment block incl. the AUTO-MIRROR RULING and the root-anchored-resolution rejection) |
| The ticket store's ignored/untracked halves are declared in `.gitignore`. | `.gitignore:172-181` (`tickets/*.yaml`, `tickets/.ticket-lock*`, flock-mode artifacts) |
| `mirror-store` is byte-identical, source pair-locked, all-or-nothing, supports `--absent-only` ("copies only files the target lacks and never overwrites"), takes `--from <workspaceRoot>`. | `scripts/ticket.ts:963` (case), `:979` (usage string), `:991` (dry-run plan); helper `scripts/helpers/ticket-store.ts` (v1.21.0) |
| PR #2345 changed diagnostics only and deferred this classification; its design objects that ignoring sibling-branch keys would hide spawned-child writes. | `docs/designs/2026-12-03-config-delta-diagnostic-design.md` (dev-sync 1.59.1, commit c37dcf2f0) |
| Worktrees share `.git` but not untracked/ignored files; that sharing is exactly how the historical `core.bare=true` corruption happened. | step 4.88 Arm 1 rationale, `scripts/dev-sync.ts:2588-2596`; `git worktree list --porcelain` distinguishes bare/main vs linked checkouts (git builtin) |

## 3. Decision

### 3.1 `classifyRepoConfigDelta(delta, ownBranchSection)` in `repo-integrity.ts`

New exported classifier over the existing `RepoConfigDelta` shape. `ownBranchSection` is captured at run start: `git branch --show-current` is recorded into the start snapshot (new field alongside `entries`/`worktreeEntries`), and the subsection is matched exactly and case-sensitively (git config subsections are case-sensitive).

- **`benign-concurrent`**: every added/removed/changed row is exactly `branch.<subsection>.merge` or `branch.<subsection>.remote` where `<subsection>` is NOT the run's own branch. These are git's own switch/checkout bookkeeping for other branches. The FATAL is downgraded to a LOUD WARN block that lists every row verbatim for audit — visible, searchable, and answerable to the PR #2345 objection: rows are shown, not hidden, and any row outside the two trusted keys in a foreign section still classifies `fatal`. A spawned child writing a SIBLING branch's `merge`/`remote` is indistinguishable from git's own write, but such a write is also what `git switch` produces; the loud row listing preserves the audit trail, and the hostile case (child rewriting THIS run's section) is `fatal` via the next rule.
- **`fatal`** (fail-closed, everything else): any `core.*` row (`core.bare`, `core.hooksPath`, …), `user.*`, `remote.*`, `url.*`, `credential.*`, `gpg.*` / `commit.gpgsign`, `alias.*`, `extensions.*`, `include.*`, any `branch.<own-branch>.*` mutation (the run's own tracking rows are never "benign" during a run), any `branch.<subsection>.*` key other than `.merge`/`.remote`, and any unrecognized namespace. The current FATAL path, exit code, and wording are kept verbatim; classification only decides whether the run reaches it.
- **No env skip path**: there is no environment variable or flag to suppress either classification outcome, preserving the explicit no-bypass contract (`scripts/dev-sync.ts:2610`).

Step 4.88 Arm 1 consumes the classifier for the local scope; the `wt:` per-worktree scope keeps its existing ANY-delta-FATAL semantics (worktree-scoped rows are never benign — that scope is how the historical corruption surfaced).

### 3.2 Gate 3.87 fresh-worktree store bootstrap (pre-flight step, outside the 3.x read-only band)

New PRE-FLIGHT step before 3.87, explicitly outside the read-only/lock-free 3.x band (reconciling with the §3.3 auto-mirror ruling, which rejected implicit in-band mirroring; this step is explicit, bounded, and reports as its own step):

1. **Trigger condition (all three)**: memory citations exist (`memory/` with ticket-id citation pattern, same detector 3.87 uses) AND store resolution fails under cwd (the fresh-worktree silent-loss signal) AND `git worktree list --porcelain` identifies the cwd as a linked worktree with an existing main checkout (porcelain `worktree <path>` rows with the `bare`/`detached` markers distinguishing them).
2. **Remediation**: only `mirrorTicketStore(mainRoot, cwd, { apply: true })` in `--absent-only` mode (copies only what the target lacks, never overwrites) under the source pair lock with a short try-lock timeout. On lock occupation: skip remediation and print guidance naming `ticket.ts mirror-store --from <mainRoot>`; never wedge, never wait indefinitely.
3. **Toggle**: workspace-config flag, default ON; `bootstrap_ticket_store: false` disables the step (documented escape for owners who prefer manual mirroring).
4. **Reporting**: one transcript line per run (performed / skipped-reason / disabled). A mirror failure reports as THIS step's own failure — distinct from 3.87's verdict; 3.87's detection and exit semantics are unchanged, so the gate keeps its single definition of the silent-loss signal.

## 4. Non-goals

- Classifying `wt:`-scoped deltas (they stay FATAL unconditionally).
- Auto-mirroring when the source store is occupied (skip + guidance; a wedged run is worse than a failed one).
- Root-anchored store resolution inside worktrees (rejected in the root-resolution design; not revisited).

## 5. Implementation plan

| File | Action | Description |
|------|--------|-------------|
| `scripts/lib/repo-integrity.ts` | modify | `classifyRepoConfigDelta`; own-branch capture into the snapshot type; bump version |
| `scripts/dev-sync.ts` | modify | Arm 1 consumes the classifier (WARN block vs existing FATAL); new pre-flight bootstrap step (§3.2); config toggle; bump version |
| `scripts/helpers/ticket-store.ts` | modify | No behavior change expected — expose the try-lock entry point if not already exported |
| `tests/unit/repo-config-delta.test.ts` (or existing suite) | modify | Pins: sibling add → warn-only; `branch.<own>.merge` change → fatal; `core.hooksPath` add → fatal; `user.name` change → fatal; dotted/case subsection edges (`branch.a.b.merge` vs `branch.A.merge`); bootstrap seeding on a fresh-worktree fixture |

Platform impact: Claude Code / Antigravity — none (scripts only); `templates/common` — propagates via the standard publish pipeline.

## 6. Acceptance

- [ ] Adding `branch.other.merge`/`branch.other.remote` during a run produces the loud WARN block listing the rows and the sync proceeds.
- [ ] Changing `branch.<own-branch>.merge` during a run FATALs with the existing wording.
- [ ] Adding `core.hooksPath` or changing `user.name` during a run FATALs.
- [ ] Subsection matching is exact and case-sensitive (fixture rows for `branch.A.B.merge` do not classify as own-branch `a.b`).
- [ ] A fresh linked worktree fixture with memory citations gets its store seeded in `--absent-only` mode; one transcript line; a lock-occupied source skips with guidance and the run does not wedge.
- [ ] With `bootstrap_ticket_store: false`, the step is skipped and 3.87 behaves exactly as today.
- [ ] 3.87 detection/exit semantics unchanged (existing tests green).

## 7. Risks

- **False benign**: a malicious/buggy child writing a sibling branch's `merge`/`remote` would now warn instead of fatal. Accepted and mitigated: rows are printed verbatim every occurrence, the run's own section remains fatal, and the pathological namespaces stay fail-closed.
- **Bootstrap races**: two concurrent dev-sync runs in the same worktree could both attempt seeding. The source pair lock plus `--absent-only` (never overwrite) makes the second attempt a no-op copy-skip; lock occupation degrades to guidance.
- **Snapshot shape change**: adding own-branch to the start snapshot is backward-compatible (new optional field); older recorded snapshots classify with unknown own-branch only in replay tooling, which passes `fatal`-conservatively.

## 8. Open questions

1. Should the WARN block also fire when the delta REMOVES a sibling branch's rows (branch deletion)? Recommended: yes — same classification, same listing.
2. Should the bootstrap step also run when `memory/` is absent (fresh scaffold)? Recommended: no — absent memory is a documented no-op; seeding an unused store adds lock traffic.
