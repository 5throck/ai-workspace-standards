# Design: Sanctioned ticket-store mirror for fresh-worktree trains

- **Spec ID**: `2026-11-29-ticket-store-root-resolution`
- **Date**: 2026-11-29
- **Author**: Automation Engineer (design + implementation, same train)
- **Status**: implemented (option (b) ruled; auto-mirror ruled OFF — guidance-only; yaml-only scope amended during the apply train's own dogfood, see §3.1)
- **Tickets**: T-20261129-028 (backlog at design time)
- **Related**: `docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md` §3-C (`restoreTicketFile` — this design's direct companion), `docs/designs/2026-11-04-project-loss-hardening-design.md` §5.3b (step 3.87 origin), `docs/designs/2026-11-05-merge-integrity-design.md` §5.1 (step 3.88 origin), `docs/designs/2026-10-04-ticket-archive-design.md` (store/archive layout), `.gitignore` lines 172-181 (store residency)

## 0. Conclusion

dev-sync steps 3.87/3.88 run in whatever working tree the sync is invoked from, and 3.87's store resolution is cwd-relative, so a fresh detached git worktree of this repo fails 3.87 on every train: the live store's gitignored half (`tickets/*.yaml`, `tickets/archive/`) and the not-yet-committed half of the governance store physically exist only in the shared checkout's tree — worktrees share `.git` but NOT untracked/ignored files. Seven+ landing trains on 2026-11-29 hand-fixed this with unsanctioned `cp -R`, and one agent misread the gate's "cited id resolves in NO store" output as data loss and proposed rewriting memory citations (rejected — the tickets were fine, the store was elsewhere).

Ruling — **option (b): a sanctioned `mirrorTicketStore` helper**, the store-resolution companion to semaphore-v2's `restoreTicketFile`: `bun scripts/ticket.ts mirror-store --from <workspaceRoot> [--dry-run]` byte-identically copies the live store (service live + service archive + governance live + governance archive) into the current workspace pre-sync, acquiring the **pair lock on the SOURCE store** during an apply, refusing wholesale (all-or-nothing, zero partial writes) when any target file exists with differing bytes, skipping byte-identical targets, never staging anything, and excluding lock objects and tmp residue.

Option (a) — root-anchored store resolution (derive the store path from the workspace root instead of cwd) — is **rejected on a factual ground, not taste**: root-discovery from inside a worktree correctly finds THAT worktree's root, so it would point 3.87 at the worktree's own empty `tickets/` — the same failure with a better-looking justification. The alternative (point at the SHARED checkout's store across worktrees) is cross-worktree store aliasing: two worktrees mutating one live store under one pair-lock scope is exactly the lost-update shape semaphore-v2 closed, and it makes gate verdicts depend on a directory outside the tree being synced.

**Auto-mirror ruling: guidance-only — dev-sync does NOT auto-mirror.** The 3.x band is documented read-only and lock-free (dev-sync.ts step 3.87/3.88 headers); an implicit mirror would (i) mutate state and take pair locks inside that band, (ii) block on `TICKET_LOCK_TIMEOUT_MS` against a foreign-occupied shared checkout mid-sync, (iii) snapshot a live store that a concurrent train is actively mutating — stale-on-arrival, re-run thrash, and (iv) conflate gate failures with remediation failures. The explicit subcommand is one line, lock-safe, and visible in the train recipe; the 3.87/3.88 fix strings name it verbatim so the remedy is prescribed, not improvised.

## 1. Problem (verified evidence)

### 1.1 How 3.87 resolves the stores — cwd-relative

- `scripts/dev-sync.ts` step 3.87 (v1.58.0, lines ~1556-1607): `driftCheck({ memoryDir: path.join("memory"), serviceDir: path.join("tickets"), governanceDir: path.join("tickets", "governance") })` — every path is cwd-relative; the sync runs in the invoking tree.
- `scripts/helpers/ticket-drift.ts:132-185` (`driftCheck`): scans `memoryDir` for `\b[TU]-\d{8}-\d{3,4}\b` citations and resolves each via the store's `resolveTicketLocation(serviceDir, governanceDir, id)`. A directory that does not exist "simply contributes no resolutions" — which in a fresh worktree means every cited id is `unresolved` → `reportDriftFindings` returns `"fatal"` → dev-sync exits 1.
- `scripts/helpers/ticket-store.ts:548+` (`resolveTicketLocation`): reads `<serviceDir>/<id>.yaml` and `<governanceDir>/<id>.yaml` plus both `archiveDirFor(dir)` fallbacks. There is no root-discovery input at all — resolution is exactly as smart as the two directory arguments it is handed.

### 1.2 What a fresh worktree actually contains

`.gitignore:172-181`: `tickets/*.yaml` (service live — gitignored), `tickets/.ticket-lock*` (locks — untracked), `tickets/archive/` (service archive — gitignored, "stays local-only"); governance live + `tickets/governance/archive/` are deliberately git-tracked. A worktree checked out at origin/main therefore has: tracked governance yamls as of the branch point, and NOTHING from the store's gitignored/untracked halves, nor any governance yaml created in the shared checkout after the branch point. `memory/*.md` is tracked, so the worktree's memory logs carry citations to ids whose files live only in the shared checkout → 3.87 FATALs with "resolve in NO store or archive", which reads like data loss. (It is not: `ticket.ts` resolves its own workspace root from `import.meta.dir` — scripts/ticket.ts:152-156 — so even running the shared checkout's ticket CLI against the worktree cwd would operate on the worktree's empty store, and pointing `TICKET_WORKSPACE_ROOT` at the shared checkout would alias the live store across trees — ruled out, §0.)

### 1.3 Step 3.88's relationship — guidance, not resolution

`scripts/helpers/memory-union-verify.ts` (`unionScan`, `wellFormedScan`) has NO ticket-store import: Arm A reads merge-commit memory blobs from git objects; Arm B reads working-tree `memory/*.md`. 3.88's detection is store-independent, but its Arm A blocking fix string (dev-sync.ts:1629) tells the agent to restore blocks verbatim and — for the ticket-file repair class — to use `restore-file` (v1.56.1). In a fresh worktree that recipe restores memory blocks whose ticket citations then fail 3.87, so 3.88's guidance also needs the store-presence prerequisite named. That is the "same resolution" coupling: both gates assume the live store is present in the invoking tree, and neither says what to do when it is not.

### 1.4 The proven remedy, unsanctioned

Every 2026-11-29 fresh-worktree train (T-20261129-019, T-025, U-003/-004, prune, U-005, co-newbiz, README-skeleton) manually `cp`-mirrored the shared checkout's store into the worktree before gates passed. The remedy is correct (byte-identical copy, same tree, no aliasing) but unsanctioned: raw `cp` takes no lock (torn copy against a live store — the exact hazard `restoreTicketFile` closes), has no exists-refusal (silent overwrite), no dry-run, and no exclusion of lock artifacts.

## 2. Goals and non-goals

Goals: one sanctioned command that brings a fresh worktree's store up to the shared checkout's live store, byte-identically, under the source pair lock, with conflict refusal and a dry-run; the 3.87/3.88 fix strings prescribe it verbatim; L0-only.

Non-goals: changing 3.87/3.88 detection or exit semantics; root-anchored resolution (ruled out, §0); cross-worktree store sharing; touching the MCP governance server or any variant template (`ticket.ts`/`ticket-store.ts` are `@l2-propagate: false`; dev-sync.ts and ticket-drift.ts are L0+L1 byte-identical mirrors and their mirrored copies update in the same commit).

## 3. Design decision

### 3.1 Option (b) RULED: `mirrorTicketStore` + `ticket.ts mirror-store`

Helper — `scripts/helpers/ticket-store.ts` v1.20.0, `mirrorTicketStore(sourceRoot, targetRoot, opts: { apply?: boolean })`:

- **Scope**: exactly four subtrees, mirrored 1:1 under the same relative layout (so the existing `.gitignore` rules govern residency naturally — mirrored service files stay ignored, mirrored governance files surface as ordinary untracked/modified files the sync pipeline stages):
  1. `tickets/*.yaml` (service live)
  2. `tickets/archive/**` (service archive)
  3. `tickets/governance/*.yaml` (governance live)
  4. `tickets/governance/archive/**` (governance archive)
  The two live roots are non-recursive (a live store is a flat `<id>.yaml` directory — recursion would drag in sibling scratch dirs); the archive roots recurse. **Only `*.yaml` entries travel** (apply-train amendment, dogfood finding: the source store's `.DS_Store`/editor noise is local state and must not propagate) — a ticket store is by definition ticket yaml files plus lock artifacts, nothing else.
- **Exclusions at every level**: names starting `.ticket-lock` (covers the mkdir lock dir, `.ticket-lock.flock`, `.ticket-lock.owner`) and any name containing `.tmp-` (the `${final}.tmp-${pid}-${ts}` atomic-write residue pattern shared by `writeTicketAtomic`/`restoreTicketFile`). Nothing else is special-cased.
- **Classification per file**: target absent → `copy`; target present with identical bytes → `skip-identical` (idempotent re-run); target present with differing bytes → `conflict`.
- **All-or-nothing**: if ANY conflict exists, an apply writes NOTHING and throws listing every conflict path with both sides' byte sizes. The train's store must not silently diverge from the live store; resolving a conflict is a conscious act (inspect, or accept the worktree's divergence and exclude the file consciously) — never a byproduct. **Apply-train amendment (`--absent-only`)**: the dogfood apply against the foreign-occupied shared checkout refused wholesale — all 22 conflicts were the foreign branch's uncommitted tracked-governance edits the target tree legitimately does not take, yet the refusal also withheld the conflict-free payload (gitignored service store + untracked governance yamls) that a fresh worktree actually lacks — exactly what the 2026-11-29 trains hand-selected. `--absent-only` is the sanctioned form of that selection: copy only target-absent files, never overwrite, conflicts listed loudly on stderr; the DEFAULT strict all-or-nothing is unchanged and remains the right mode for a quiescent source.
- **Locking**: an apply takes `withTicketPairLock(<source>/tickets, "mirror-store", ...)` — the canonical service→governance order from semaphore-v2 §3-B — and re-plans INSIDE the lock (a plan computed outside is stale by definition). A dry-run (`apply: false`) is lock-free and best-effort, consistent with the read-only convention of `doctor`/3.87. The TARGET store is not locked (it is the invoking train's own fresh tree; documented in the helper header).
- **Byte identity by construction**: `readFileSync` → write to `<target>.tmp-…` → `renameSync`, the `restoreTicketFile` pattern; content is never re-dumped or re-validated (schema-validate warn-only would be wrong here anyway — mirror is a transport, not a repair).
- **Refusals**: source `<root>/tickets` missing → typed error; resolved source tickets dir identical to the resolved target tickets dir, or either containing the other → typed error (self/overlap guard); symlinks and non-regular files are skipped with a plan note, never followed.

CLI — `scripts/ticket.ts` v1.20.0:

- `bun scripts/ticket.ts mirror-store --from <workspaceRoot> [--dry-run]`. `--from` is REQUIRED (explicitness beats a guessed main-checkout: the task's own discovery of "the main checkout" is `git worktree list` knowledge the operator already has; the command should not re-derive it). `--dry-run` prints the classified plan (`[copy] / [skip] / [conflict]` lines + summary) and writes nothing.
- Apply output: one summary line `mirror-store: N copied, M skipped (identical), K conflicts` plus the per-file plan; conflicts exit 1 with the conflict list and the guidance to inspect or resolve consciously.
- Usage string updated (`…|archive|restore-file|mirror-store|repair-history…`). Nothing is staged — no `git add` anywhere in the path.

### 3.2 Option (a) rejected: root-anchored store resolution

Rejected for the factual reason in §0: workspace-root discovery (however implemented — `import.meta.dir` walk, bounded parent walk) resolves to the worktree containing the invoking script/cwd, whose `tickets/` is the empty one; aliasing to the shared checkout's store instead would put two trees' writers on one store under one lock scope. It also would not have helped the 3.88 guidance coupling at all, and it silently changes gate meaning (3.87 would validate citations against a store the sync cannot land into — the sync's own store residency would still be cwd-relative).

### 3.3 Auto-mirror ruled OFF (guidance-only)

Full rationale in §0. The gate fix strings carry the prescription: 3.87's fatal fix (ticket-drift.ts `reportDriftFindings`) gains "running in a fresh git worktree? the live store lives in the main checkout — `bun scripts/ticket.ts mirror-store --from <main-checkout-root>` (byte-identical, source pair-locked; dry-run first if unsure), then re-run /sync"; 3.88's Arm A fix (dev-sync.ts) gains the store-presence sentence naming the same subcommand. Guidance-only keeps the 3.x band read-only/lock-free and the remediation visible.

## 4. Change table (file-level)

| File | Change |
|------|--------|
| `scripts/helpers/ticket-store.ts` | v1.19.0 → v1.20.0: `MirrorEntry`/`MirrorPlan` types, `planTicketStoreMirror`, `mirrorTicketStore` (§3.1 contract) |
| `scripts/ticket.ts` | v1.19.0 → v1.20.0: `mirror-store` case (`--from` required, `--dry-run` boolean), usage string, `dry-run` added to BOOLEAN_FLAGS |
| `scripts/dev-sync.ts` | v1.58.0 → v1.59.0: 3.88 Arm A fix string + store-presence pointer; 3.87 header note (worktree degradation + guidance-only ruling); header changelog entry |
| `scripts/helpers/ticket-drift.ts` | v1.1.0 → v1.2.0: fatal fix string gains the worktree/mirror-store pointer; header note |
| `templates/common/scripts/dev-sync.ts` | byte-identical mirror of the above (L0+L1 contract) |
| `templates/common/scripts/helpers/ticket-drift.ts` | byte-identical mirror of the above (L0+L1 contract) |
| `docs/VERSION_MANIFEST.md` | `dev-sync.ts` 1.59.0, `ticket.ts` 1.20.0 rows |
| `tests/unit/ticket-store-mirror.test.ts` | NEW — §5 |

(`ticket-store.ts` is L0-only — no mirror; `restoreTicketFile` v1.19.0 semantics untouched.)

## 5. Tests (tests/unit/, L0)

`tests/unit/ticket-store-mirror.test.ts`, following `ticket-restore-file.test.ts`'s fixture style (`mkdtempSync`, `TICKET_LOCK_MODE` pin, `resetTicketLockModeForTest`):

1. Byte-identity: source with service live, governance live, both archives, plus a `.ticket-lock.flock` and a `*.tmp-*` residue → apply → every mirrored file's bytes equal the source's; lock/tmp artifacts absent from the target.
2. Conflict refusal: pre-create one differing target file → apply throws listing that path; target file unchanged; NO other file was copied (all-or-nothing).
3. Skip-identical: pre-create a byte-identical target file → classified `skip-identical`, bytes unchanged, others copied.
4. Dry-run: plan lists the same files apply would copy; target tree has no new files afterward.
5. Lock discipline: a concurrent holder of the source pair lock blocks an apply (pattern from `ticket-restore-file.test.ts`).
6. Guidance text: `scripts/dev-sync.ts` contains `ticket.ts mirror-store` in the 3.88 fix string; `scripts/helpers/ticket-drift.ts` contains it in the fatal fix; `scripts/ticket.ts` usage lists `mirror-store` (source-read pattern, per `dev-sync-hunk-staging.test.ts`).
7. CLI end-to-end: subprocess `bun scripts/ticket.ts mirror-store --from <fixtureA>` with `TICKET_WORKSPACE_ROOT=<fixtureB>` mirrors into fixtureB; `--dry-run` exits 0 writing nothing.

## 6. Back-compat and guardrail alignment

- `restoreTicketFile` and all store writers unchanged; `mirror-store` never writes through them (raw byte transport), so the v1.18.0 bump guard remains the last-mile backstop for out-of-band target-tree writers.
- Idempotent: re-running a completed mirror is a no-op (all skip-identical).
- No schema, no yaml parsing of mirrored content — corrupt historical bytes transport verbatim, which is what gate repair wants.
- 3.87/3.88 detection/exit semantics untouched; only guidance strings and comments change (the v1.56.1 precedent).

## 7. Rollout (L0-only) and rollback

Ship in one PR with the tests; dogfood on this train's own worktree landing. Dogfood outcome (2026-11-30, this train): `mirror-store --dry-run --from <shared-checkout>` planned 39 copies / 1072 skip-identical / 22 conflicts and the strict apply **refused** — every conflict was the foreign branch's uncommitted landing-batch edit to a tracked governance yaml (e.g. `T-20261129-017.yaml (3957 -> 765 bytes)`); wholesale mirroring would have grafted another branch's in-flight store state into this PR, which is exactly the divergence the all-or-nothing guard exists to stop (§3.1). Meanwhile this worktree's 3.87 FATALs on 15 service-store citations (the gitignored halves it genuinely lacks), so the train completed its dogfood with the amended `--absent-only` apply: conflict-free payload copied under the source pair lock, the 22 foreign tracked edits reported `[conflict-skipped]` and left untouched, nothing staged — then /sync. Two scope amendments came out of the dogfood: the yaml-only entry filter (§3.1) and `--absent-only`. Rollback = revert the commit; the helper is additive and no gate depends on it.

## 8. Out of scope

Archiving policy, store retention, MCP server surfaces, variant propagation, Windows flock divergence (mirror is mode-independent), and any automation of the mirror inside dev-sync (ruled OFF, §0/§3.3).
