// @version 1.67.6
// v1.67.6 (2026-12-22, spec docs/designs/2026-12-22-runner-automation-reliability-design.md):
//          detached-HEAD robustness for isolated per-run worktrees. A sync started on
//          a detached HEAD now plans the pr/<timestamp>-<slug> branch name at step 2
//          (so the memory session marker names the final PR branch, not a detached
//          pseudo-branch) and step 5 creates/switches to that branch before staging,
//          commit and push. Previously a detached worktree committed on a nameless
//          HEAD and `git push` failed with "destination is not a full refname", and
//          the marker could not pass merge-gate's append-only carve-out.
// v1.67.5 (2026-12-21, T-20261214-004): step 3.89b mode fallback/messages follow the
//          ticket.ts v1.33.0 default-enforce flip — TICKET_RECONCILE_MODE unset/empty
//          is now enforce (was report); explicit report still accepted for rollback.
//          No step logic changed.
// v1.67.3 (2026-12-19, T-20261219-001 — upstream co-consult learning): reject a
//          non-English --body-file BEFORE the pipeline mutates memory or commits/pushes.
//          Previously the PR-body language check ran only at step 7, after commit and
//          push, leaving a pushed branch with no PR and forcing a re-run that duplicated
//          the memory session block. The early guard exits 1 before any git mutation;
//          step 7 keeps its late check as defense in depth.
// v1.67.2 (2026-12-18, U-20261218-002 — upstream co-work): a first /sync from
//          main/master creates its pr/<timestamp>-<slug> branch at step 5, AFTER
//          step 2 writes the memory session block. The block marker therefore
//          carried branch=main while the PR head ref was pr/..., so merge-gate's
//          append-only carve-out refused the pipeline's own block with
//          marker_mismatch/foreign_session_marker. The planned PR branch name is
//          now resolved before step 2 and shared with step 5, so the marker
//          matches the PR head branch.
// v1.67.1 (2026-12-14, U-20261214-002): the memory session marker never carries
//          `branch=HEAD`. On a detached checkout `rev-parse --abbrev-ref HEAD`
//          prints the literal string "HEAD", which used to become the marker key
//          — a junk block in the merged day log, and one shared pseudo-branch
//          for every detached run's replace-vs-append decision. An unresolved or
//          "HEAD" name now resolves to `detached-<short-sha>`; when the short
//          sha cannot be read either, no marker is emitted and the legacy append
//          path runs.
// v1.67.0 (2026-12-14, T-20261214-002 — spec
//          docs/designs/2026-12-14-skill-surface-preconvergence-design.md). Four
//          same-class pre-convergence gaps, each verified in this file before the
//          change: a skill version bump needed four hand-edited registries and
//          stopped /sync on gates no step could reach.
//          (1) NEW STEP 3.89c — skill-surface pre-convergence, between 3.89b and
//          3.9: the registry convergence that sat at 4.63 (AFTER the blocking 3.9
//          gate) now also runs before it, so the SKILLS.md version/reviewed drift
//          the 3.9 skill audit blocks on is healed before the gate reads it.
//          (2) 3.89c also runs the L1→L2 shadow heal (`sync-skills-to-l2.ts
//          --apply`, unscoped = every co-* variant) — dev-sync previously never
//          invoked that reconciler, so undeclared variant shadows drifted with no
//          signal and no healer. Gated on this run's change set touching
//          skills/** or templates/*/skills/** (a full apply is only worth its cost
//          when a skill surface moved), explicit and documented; non-fatal WARN on
//          failure; skipped when the script is absent (L0-only file).
//          (3) STEP 4.6 passes `--all-variants` at a workspace root, so the variant
//          template platform mirrors are refreshed in the same pass and no longer
//          lag the root dirs (validate-templates VA-07 collectMirrorVersionMismatches
//          read a surface /sync never wrote). A delivered project has no templates/
//          tree and keeps the single-root invocation. The write count is reported.
//          (4) 4.63's registry script gained the docs/templates/common-contract.json
//          version generator (surface 5), so C-CM-03/03b no longer need a hand
//          edit; it runs in 3.89c too.
//          NEW STEP 4.62b — the same shadow heal re-runs after 4.62's cascade
//          re-publish and before 4.63: a pre-3.9 heal can only see common as it
//          stood before 4.5/4.62 rewrote it, so without the second pass a bump
//          converged only on the NEXT run (the manual-between-runs dance this
//          ticket removes). Both passes are idempotent; a converged second run is
//          a documented no-op.
// v1.66.4 (2026-12-14, spec docs/designs/2026-12-14-skill-review-single-writer-design.md):
//          step 3.96c passes skill-session-review.ts an argv array; the script is
//          report-only unless SKILL_REVIEW_AGGREGATE=1 adds --aggregate (and
//          forwards SKILL_SESSION_REVIEW_DATE as --date), so the runner's
//          close-out sync is the single writer for the previous day's
//          memory/skill-review/<date>.md. The step stays non-fatal and its WARN
//          now carries the script's guard line.
// v1.66.3 (2026-12-12, design docs/designs/2026-12-12-memory-archive-weekly-maintenance-design.md):
//          step 3.8 (memory archival) retired from /sync — archival is now the
//          weekly maintenance action `bun scripts/archive-memory.ts` (report:
//          `--dry-run`), so PR diffs no longer carry memory deletions. No other
//          step or gate changes.
// v1.66.2 (2026-12-12, U-20261212-001): detect merge state via Git worktree paths and fail closed when conflict inspection fails.
// v1.66.1 (2026-12-09, U-20261209-001 follow-up on the same PR): the
//          landed-history guard keys on the MERGE BASE with origin/main, not on
//          HEAD — a block on the base branch is the history a PR diff shows as
//          pre-existing (spared), while a block committed only on the current
//          branch is this PR's own artifact and is still replaced, so a
//          re-synced PR never carries two own-branch blocks or a removal.
// v1.66.0 (2026-12-09, U-20261209-001 — upstream co-security, design
//          docs/designs/2026-12-09-memory-fused-block-fixpoint-design.md): step 2
//          and the `--fix-structure` repair now agree on ONE canonical block
//          boundary — marker (if any) + `## Session Summary` + body. Three
//          additive writer fixes close the fix/re-fuse loop reported from
//          co-security (fused at line N -> --fix-structure inserts `---` ->
//          next dev-sync fuses the same line again):
//            (1) the append path derives its separator from the bytes on disk
//                instead of `existsSync`: an existing EMPTY day log no longer
//                gets a leading `---` and a log already ending on a dangling
//                separator no longer gets a second one (both were Arm B
//                `malformed-result` findings the repair cannot clear);
//            (2) the replace path emits its own separator when the segment it
//                rewrites has NO boundary before it (the orphan-marker shape the
//                pre-1.1.0 repair left behind), so a replacement can never fuse
//                with the block above it — the re-fusion leg of the loop;
//            (3) a same-branch segment whose block is already on the merge base
//                (origin/main) is LANDED history and is spared verbatim (the run
//                appends its own block instead), so the O-4 same-day dedupe can
//                no longer delete the record of an earlier landed sync (live:
//                co-security 88c2b30 dropped the ARTEX-audit block, which step
//                3.88 Arm A then reported as owed). A block committed only on
//                THIS branch is still replaced, so a re-synced PR stays purely
//                additive. A collapsed tail segment also no longer
//                leaves a dangling separator behind.
//          Every existing gate is preserved and untouched: fused-heading
//          detection, Arm A/Arm B, the owed-set sparing, the owner-acknowledge
//          baseline and the locked-restore pointer. Pinned by
//          tests/unit/dev-sync-memory-fused-fixpoint.test.ts.
// v1.65.1 (2026-12-08, U-20261208-001 follow-up): the landed-block guard builds
//          its git object spec with POSIX separators — a Windows `path.join`
//          separator made `git show HEAD:memory\\2026-...md` miss, so a landed
//          markerless block read as unlanded and was adopted (Windows CI B-T7b).
// v1.65.0 (2026-12-08, U-20261208-001 — upstream co-security #240/#247/#248/#249):
//          the rich-block skip path now EMITS THE MARKER. Step 2's legacy
//          exact-subject skip matched a hand-written ("rich") session block that
//          carried the same derived subject but no
//          `<!-- dev-sync:session branch=... -->` marker, suppressed this run's
//          marked append, and the PR landed the pipeline's own block without the
//          marker. merge-gate refused its own artifact ('marker_mismatch'), so
//          every sync on an affected project had to bypass the gate. The path now
//          adopts the block — the marker line is inserted above its
//          '## Session Summary' heading, exactly as the append path emits it —
//          and skips the duplicate append. A block that already exists on the
//          merge base (origin/main, falling back to HEAD) is LANDED history and
//          is left byte-identical (claiming it would rewrite landed bytes, the
//          shape the gate holds); that run keeps the append. Pinned by B-T7 in
//          tests/unit/dev-sync-rerun-hygiene.test.ts.
// v1.64.1 (2026-12-07, T-20261207-017 — same spec, follow-up found while
//          landing): the step-2 replace path gains the FUSED-ADJACENCY GUARD.
//          A segment is scanned from this branch's marker to the next '\n---\n'
//          or EOF, so a day log where another branch's marker follows this
//          branch's block with NO separator between them reads as ONE segment —
//          and the replace deleted the foreign block. Observed live on PR #2470:
//          merging main into the branch concatenated the two EOF appends, and
//          the next '/sync --conclude-merge' run replaced our segment with the
//          fresh block, dropping pr/20261207-t014-ticket-close's landed block
//          (step 3.88 then reported two dropped-block findings — the gate
//          working as designed). Such a segment is not provably this branch's:
//          it is now left verbatim with a WARN naming the fused shape and the
//          'verify-memory.ts --fix-structure' repair, the run falls through to
//          the append path, and the summary line gains a 'left N fused' field
//          (the all-fused case reports the count before the append line). The
//          healthy-path replace, the owed-set sparing and the marker-keyed
//          boundary are untouched. Pinned by BA-T6 in
//          tests/unit/dev-sync-branch-aware-memory-arms.test.ts.
// v1.64.0 (2026-12-07, T-20261207-017 — spec
//          docs/designs/2026-12-07-devsync-branch-aware-memory-arms-design.md):
//          both memory arms that EDIT an existing session block now address it by
//          its branch marker instead of by its text. Measured on PR #2463: step
//          6.9's summary-header rewrite matched the FIRST '## Session Summary'
//          line equal to the step-1 message and rewrote
//          pr/20261207-exec-closure-merge-gate's LANDED block (11 -> 12 files)
//          instead of the current branch's; step 2's legacy same-subject skip then
//          matched that same foreign text and suppressed the current branch's own
//          block, so the run settled with the wrong block updated and its own
//          missing (the operator restored the foreign block by hand). That is the
//          exact diff shape merge-gate.ts v1.3.0 keeps HELD for a human merge
//          (21 foreign-marker removals over 200 merges, 0 self-marker removals).
//          Fix: in-file helper findSessionSummaryHits() resolves every hit's owner
//          branch from the marker line immediately preceding the heading (strict
//          adjacency; null = markerless/legacy). (a) step 6.9 rewrites ONLY a hit
//          whose branch equals this run's ref; a foreign/markerless match is left
//          byte-identical with a WARN naming its owner; an unresolved ref
//          rewrites nothing. The MEMORY.md index refresh and restage are
//          unchanged (not block edits). (b) step 2's legacy exact-subject skip
//          applies only to a hit proven to be this branch's — another branch's
//          same-subject block no longer suppresses our append; the ambiguous case
//          appends with a DIM line. Markerless same-subject blocks therefore no
//          longer suppress (a duplicate block is recoverable and structurally
//          valid; a suppressed block is a lost run record) — the only behaviour
//          change on the markerless path. No new skip env exists; the replace path
//          and the owed-block sparing are untouched. Pinned by
//          tests/unit/dev-sync-branch-aware-memory-arms.test.ts BA-T1..T5 and the
//          updated B-T7 in tests/unit/dev-sync-rerun-hygiene.test.ts.
// v1.63.0 (2026-12-07, T-20261207-001 — spec docs/designs/2026-12-07-citation-resolution-design.md,
//          step-3.87 comment below): step 3.87 resolves a cited id against commit history
//          (helpers/ticket-drift.ts v1.3.0) after a live-store/archive miss, closing the
//          3.87/3.88 citation deadlock. Comment/step-documentation change only in this file;
//          exit semantics unchanged (dev-sync exits 1 only on the "fatal" verdict).
//          v1.62.0 (2026-12-06, spec docs/designs/2026-12-06-ticket-identity-reconcile-design.md
//          §3.7): new step 3.89b — ticket identity reconcile, inserted after 3.89
//          (skill-graph pre-convergence) and before 3.9 (spec-check). Runs
//          `ticket.ts reconcile --check`: read-only and lock-free, per the 3.x
//          band's stated contract (gates never write the store), so it may report a
//          snapshot a concurrent create has already changed — the next sync re-runs
//          it. Guarded on scripts/ticket.ts existing (ticket machinery is L0-only;
//          a delivered project copy skips cleanly). The gate's own exit code follows
//          TICKET_RECONCILE_MODE — enforce (default since v1.67.5; unset/empty)
//          exits 1 on a blocking class; explicit report always exits 0; any other
//          value fails loudly. The
//          step fails on a nonzero child exit, so a mode typo is loud rather than a
//          silent skip. v1.61.2 (2026-12-05, project-preserving upgrade dispositions): auto-E5
//          reads the v1/v2/v3 delivery manifest contract and refuses unsupported
//          newer manifest schemas rather than attributing unknown state.
// v1.61.1 (2026-12-04, IC-01 fix on the v1.61.0 delivery): the step-3.865
//          ticket-store wiring drops the static `import type { TryMirrorResult }`
//          — ticket-store.ts is L0-only and even a type-only static import
//          trips validate-templates IC-01's static-import scan (the collector
//          regex cannot know type imports erase at runtime). The result type
//          is now a local structural mirror beside the step; the runtime
//          dependency stays the guarded dynamic import with the computed
//          specifier. No behavior change; the structural pin in
//          tests/unit/repo-integrity.test.ts now asserts NO static import
//          survives.
// v1.61.0 (2026-12-04, T-20261202-018 + T-20261202-024 — designs
//          docs/designs/2026-12-04-memory-union-fused-block-design.md and
//          docs/designs/2026-12-04-dev-sync-config-delta-classification-design.md,
//          both approved per DEC-20261204-01). Four changes:
//          (1) gate 4.88 Arm 1 CLASSIFIES the local-scope config delta via
//          repo-integrity v1.2.0 `classifyRepoConfigDelta` (own-branch captured
//          into the start snapshot by snapshotRepoConfig v1.2.0):
//          benign-concurrent (every row is `branch.<foreign>.merge|remote` —
//          git's own switch/checkout bookkeeping written by concurrent
//          worktrees/agents) prints a LOUD WARN block listing every row
//          verbatim and does NOT fail; every other delta keeps the EXACT
//          v1.59.1 FATAL path, wording and exit — the wt: per-worktree scope
//          stays ANY-delta-FATAL and there is still no environment skip path.
//          (2) NEW step 3.865 — fresh-worktree ticket-store bootstrap, BEFORE
//          3.87 and explicitly OUTSIDE the read-only/lock-free 3.x band (the
//          2026-11-29 AUTO-MIRROR RULING rejected IMPLICIT in-band mirroring;
//          this step is explicit, bounded and reports as its own step): when
//          memory/ exists AND `git worktree list --porcelain` says this cwd is
//          a linked worktree with an existing main checkout AND the 3.87
//          detector (driftCheck, same definition) finds cited ids resolving
//          NOWHERE under cwd, remediate ONLY via
//          ticket-store v1.22.0 `tryMirrorTicketStoreAbsentOnly(mainRoot, cwd)`
//          — absent-only apply (never overwrites) under the source pair lock
//          with a 1500ms try-lock; lock occupation skips with guidance (never
//          wedges); a non-lock mirror failure fails THIS step (distinct from
//          3.87's verdict; 3.87 detection/exit semantics unchanged). Workspace
//          config toggle: docs/governance/dev-sync.json
//          `{"bootstrap_ticket_store": false}` disables; absent file/key
//          defaults ON; silent on the main checkout.
//          (3) step 3.88 Arm A remedy (memory-union design §3.3): a finding
//          group whose merge commit carries a fused block (the
//          fused-heading finding) now gets the fused-blob remedy — the named
//          debt is almost certainly the fused blob's second half; insert the
//          missing `---` before the second `## Session Summary` heading or run
//          `bun scripts/verify-memory.ts --fix-structure`; do NOT append a
//          duplicate (satisfies nothing while the blob remains). The
//          genuinely-absent-block guidance (verbatim restore / restore-file /
//          mirror-store) is unchanged and still prints for dropped-block
//          findings.
//          (4) step 3.88 Arm B (memory-union design §3.4): the FATAL print
//          names `--fix-structure` as the mechanical repair and
//          `--acknowledge-structure` as the owner escape hatch; a file whose
//          ONLY findings are fused-heading AND whose fused signatures are all
//          covered by memory/.structure-baseline.json (helper
//          memory-structure-fix v1.0.0 `unacknowledgedFusedSignatures`)
//          downgrades to a LOUD WARN — any content change re-arms the FATAL,
//          and an unreadable/malformed baseline fails toward FATAL. No
//          environment skip path exists for any of it.
// v1.60.0 (2026-12-03, T-20261203-009): refuse a second dev-sync in any
// linked worktree by holding a per-repository lock before the config snapshot.
// Abandoned locks fail closed; other git writers must also coordinate.
// v1.59.1 (2026-12-03, T-20261202-024 partial): report config changes
//          without asserting a writer the snapshots cannot identify. The gate
//          still blocks every delta, including sibling-branch keys.
// v1.59.0 (2026-11-29, T-20261129-028 — spec
//          docs/designs/2026-11-29-ticket-store-root-resolution-design.md):
//          fresh-worktree store story for the 3.x gates. Step 3.87 resolves
//          its stores cwd-relative (memory/, tickets/, tickets/governance are
//          path.join'd, not root-discovered), and a fresh detached git
//          worktree shares .git but NOT the store's untracked/ignored halves
//          (service tickets + archive gitignored; post-branch-point governance
//          yamls untracked) — so every fresh-worktree landing train FATALed
//          3.87 until the store was hand-cp'd (7+ trains on 2026-11-29; one
//          agent misread the degradation as lost tickets and proposed
//          rewriting memory citations — rejected). Two wording-surface
//          changes, no detection/exit semantics touched: (1) step 3.88's Arm
//          A blocking fix string gains the store-presence pointer —
//          `bun scripts/ticket.ts mirror-store --from <main-checkout-root>`
//          (ticket.ts v1.20.0, the sanctioned source-pair-locked
//          byte-identical mirror; restore-file's store-resolution companion) —
//          so the verbatim-restore recipe no longer dead-ends into 3.87 in a
//          storeless worktree; (2) the step 3.87 header documents the
//          degradation and the AUTO-MIRROR RULING: guidance-only, the gates
//          stay read-only/lock-free (an implicit mirror would mutate state and
//          take pair locks inside this band and wedge on a foreign-occupied
//          source store). Option (a) — root-anchored store resolution — was
//          rejected in the spec: root discovery inside a worktree resolves to
//          that worktree's own empty tickets/.
// v1.58.0 (2026-11-29, T-20261129-024 — spec
//          docs/designs/2026-11-29-memory-union-merge-enumeration-design.md):
//          steps 2 and 3.88 bump their merge-sweep valve 20 -> 500. With
//          memory-union-verify v1.9.0, `maxCommits` is the sweep's LOUD hard
//          safety valve over the date-window enumeration (the helper no
//          longer truncates the git log by count): 20 silently evicted
//          interior redo merges — 694bc44d22cc sat at position 49 of 129
//          memory-touching merges in the 7-day window on 2026-11-29 main —
//          so their union debt was never scanned (3.88) nor spared (step 2).
//          Two-line parameter change; step semantics, tiers and repair
//          guidance unchanged. (Renumbered 1.57.0 -> 1.58.0 at the #2262
//          merge: main's T-20261129-025 entry landed in the 1.57.0 slot
//          first.)
// v1.57.0 (2026-11-29, T-20261129-025 — spec
//          docs/designs/2026-11-29-session-block-preexisting-exclusion-design.md):
//          step 2's session-block ## Changes list excludes paths already dirty
//          at run start that the session did NOT stage as task work
//          (s0Paths \ agentStagedAtStart) — untracked leftovers of earlier
//          sessions and unstaged residue no longer read as this session's
//          changes; staged task work and post-S0 changes are listed unchanged.
//          Fail-open on snapshot/index read failure (empty exclusion ⇒ the
//          pre-1.57.0 behavior). Wording of the block format unchanged.
// v1.56.1 (2026-11-29, T-20261129-021 — spec
//          docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md §3-C):
//          the step 3.88 blocking-arm repair guidance gains the locked-restore
//          pointer — "prefer the locked path: the workspace-root ticket CLI's
//          restore-file subcommand (ticket.ts restore-file <sourcePath>
//          [storeDir]; workspace root only)" — for the ticket-file repair
//          class of the verbatim-restore instruction. Wording-only: the gate's
//          detection, tiers, and exit semantics are unchanged.
// v1.56.0 (2026-11-29, U-20261129-005 — spec
//          docs/designs/2026-11-29-graph-delta-log-l0-promotion-design.md):
//          NEW STEP 4.64 — Graph Delta Log, inserted between 4.63 (skill
//          registry sync) and the 4.65 Skill Graph Gate. Runs the delivered
//          generator scripts/graph-delta-log.ts (v1.1.0, unchanged) in the
//          only window where its committed-vs-derived docs/skill-graph.json
//          diff can be non-empty — before 4.65's generate overwrites the
//          file — persisting docs/graph-deltas/<YYYY>/<date>-<commit>-<scope>.json
//          when the diff is non-empty (ADR-0084 Decision 7). Advisory by
//          contract: the generator exits 0 on every failure mode and a
//          non-zero exit here is a WARN, never a sync failure. Scope is
//          variant.json's name falling back to 'common' (the generator's
//          documented root default — absent at the workspace root, the
//          variant name inside a project checkout), so one delivered wiring
//          serves both layers. Idempotent per run: same-HEAD re-runs
//          overwrite the same record; an empty diff writes nothing. This
//          promotes the invocation co-safety proved at L3 (T-20261030-007,
//          PR #226, step 4.64, evicted 2026-11-19 by core-script
//          standardization adjudication T-20261119-003) to L0, where
//          delivery makes it inherited by every variant instead of
//          variant-owned. Provenance design:
//          Projects/co-safety/docs/designs/2026-10-31-graph-delta-log-wiring-design.md.
// v1.55.0 (2026-11-28, U-20261128-005 — spec
//          docs/designs/2026-11-28-sync-worktree-robustness-design.md §5):
//          NEW STEP 3.94 — worktree environment prep (self-provisioning),
//          inserted between 3.9 and 3.95 so a fresh worktree provisions its
//          own environment before the first test gate instead of failing
//          noisily on an operator secret. The step delegates to the generic,
//          variant-agnostic lib/worktree-prep.ts runEnvironmentPrep(): no-op
//          unless <cwd>/variant.json exists (a root sync can never install
//          inside Projects/*); nested `bun install` runs once per depth-2
//          package dir whose node_modules is absent (external/ and Projects/
//          excluded, dot-dirs skipped); the Python env is provisioned only
//          when .venv/bin/python3 is absent AND the variant's
//          script_manifest.provision.python hook is declared (run as
//          `bun <path> --soft` — stamp-idempotent, failure degrades to a
//          warning). Nothing is mirrored (no .env, no .venv copy —
//          provisioning replaces mirroring; §5.4 ruling). Non-fatal: prep
//          warnings print for triage; real breakage surfaces at the test
//          gate. Warm layouts see the step as a zero-cost no-op.
// v1.54.0 (2026-11-27, T-20261127-001a — spec
//          docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md §3.3):
//          step 3.87 learns the AMBIGUOUS vs NOT-FOUND distinction. The
//          presentation/decision logic moved into helpers/ticket-drift.ts
//          reportDriftFindings() (v1.1.0): a cited id resolving in MULTIPLE
//          stores/archives (the typed AmbiguousTicketError from
//          helpers/ticket-store.ts v1.16.0) is a provenance problem, NOT a
//          loss — reported as a non-fatal AMBIGUOUS warning naming both paths,
//          sync proceeds; a cited id resolving NOWHERE stays FATAL exit-1 with
//          the unchanged diagnostic. Output for the pass/fatal shapes is
//          byte-equivalent to v1.53.0. Ticket-store context: on 2026-11-26 the
//          gate FATALed 7 cited ids whose true condition was cross-store
//          ambiguity (T-20261126-001 double-resident governance+service), with
//          the misleading "resolve in NO store or archive" wording.
// v1.53.0 (2026-11-22, T-20261122-004 / U-20261122-010 — design
//          docs/designs/2026-11-22-dev-sync-skill-graph-preconvergence-design.md):
//          (1) NEW STEP 3.89 — skill-graph pre-convergence, inserted between
//          3.88 and 3.9 (3.87/3.88 were taken): audit.ts auto-activates the
//          skill-graph drift gate on EVERY invocation — including 3.9's
//          `--spec-check --lifecycle-only` call — but the pipeline regenerated
//          docs/skill-graph.json only at step 4.65, AFTER the blocking 3.9
//          gate, so any sync touching skills/agents hit a false-positive
//          blocking failure and needed a manual regenerate + re-run dance.
//          Pre-regenerate here (guarded bare `bun scripts/generate-skill-graph.ts`,
//          the same guard expression as 4.65 so the two steps can never
//          disagree about applicability; failure = WARN naming the step, 3.85's
//          exact failure philosophy — the audit is the gate, pre-convergence is
//          a courtesy), then stage the refreshed projection with array-form
//          `git add docs/skill-graph.json` (3.86 idiom). Bare invocation only —
//          the per-scope loop stays 4.65's job; 4.65 remains the final
//          convergence pass (same inputs, second run is a no-op).
//          (2) STEP 3.9 HINT — the first audit invocation captures its output
//          (.quiet()) and echoes it verbatim (visible output unchanged), and
//          the static "no relevant spec activity" boilerplate is replaced by
//          the audit's actual FAIL lines: stderr split / ANSI-stripped /
//          `[FAIL] `-matched via lib/audit-fail-hint.ts v1.0.0 (audit.ts's
//          output contract consumed as-is — audit.ts itself is NOT modified),
//          display name = text before the first " — "/": " separator, full
//          message indented under each name, cap 10 with an `… +N more` tail;
//          the two Fix lines stay; auto-E5, the early-publish heal, exit codes,
//          and the no-registry INACTIVE branch are untouched.
// v1.52.1 (2026-11-21): step 6.55 Windows argv-limit fix — the gate's single
//          `git ls-files -z -- ${required}` spawn passed ALL required paths in
//          one argv (810 paths / 52KB at the current registry size), past the
//          ~32KB Windows command-line limit ("bun: File name too long"), so
//          every registry-landing commit failed on Windows. The spawn is now
//          chunked at 64 paths (~8KB) and unioned into the same idxSet —
//          semantics unchanged, Unix unaffected (repro + fix verified locally).
// v1.52.0 (2026-11-18, T-20261118-003, spec
//          docs/designs/2026-11-18-memory-gate-step2-deadlock-design.md §3.2):
//          step 2's branch-keyed session-block replace gains the OWED-SET
//          SPARING — closing the T-20261118-003 FATAL loop where the union gate's
//          restore guidance and this replace path fought over the same
//          `branch=main` marker namespace on direct-to-main landings (merge
//          41d725f9 / 71e87cc9 fused the _bgpool session block; every restore was
//          re-collapsed by the next run's step 2 before step 3.88 could credit
//          it; the #2069 PR-branch workaround only dodged the marker match).
//          Mechanism: in the hasMarkerForBranch path only, compute the gate's
//          current debt inventory via helpers/memory-union-verify.ts v1.5.0
//          owedBlocks() (same bounded sweep and droppedBlocks match rules step
//          3.88 tiers on; tier-agnostic — deliberately NO activationIso, which
//          is declared after step 2 in this top-level-await script and would
//          TDZ), classify every same-branch segment with parseBlocks (exact
//          trimmed text, or heading+firstLine — droppedBlocks.matchesHead's
//          rules), SPARE owed segments verbatim (one DIM line each), give the
//          fresh template to the FIRST NON-owed segment, collapse further
//          non-owed strays (the O-4 one-block-per-branch-per-day dedupe is
//          untouched for its actual target), key the `## Skills Used`
//          carry-forward on the replaced (non-owed) segment, and fall through
//          to the append path when every same-branch segment is owed (nothing
//          destroyed). Normal path (exactly one non-owed same-branch segment) is
//          bit-identical. Step 3.88's printed repair guidance is sharpened to
//          name the merge-touched file, prescribe the block shape (separate
//          '---'-delimited blocks, verbatim) and say re-run /sync — the
//          previously prescribed "re-commit" had no staged commit to amend at
//          FATAL time, and the old wording named no file (restorations into the
//          wrong log satisfy nothing — repairedAtHead reads the merge-touched
//          path). Arm B guidance unchanged (structural repairs carry no parent
//          debt). Doubled bounded git-plumbing cost in step 2 accepted (design
//          R1); non-verbatim restorations escape sparing = no worse than today
//          (design R2).
// v1.51.0 (2026-11-18, T-20261117-015, spec
//          docs/designs/2026-11-18-dev-sync-hunk-staging-design.md §2-§3): two strictly
//          additive mechanisms for hunk-level adjudicated landings — the 2026-11-17
//          evidence chain (three manual hunk-edit stagings in one day, one landing
//          incident, memory/2026-11-17.md landed via PR #2073). (1) HONOR-STAGED
//          OPT-IN (design §2) — `--honor-staged <path>` (repeatable) and
//          `SYNC_HONOR_STAGED` (comma-separated) designate paths whose PRE-STAGED
//          index blob is authoritative for the commit: the step-6.5 promotion sweep
//          excludes honored paths from every `git add` batch (the same
//          "the index already holds the desired state" contract as the staged-deletion
//          skip), so a hunk-adjudicated partial docs/specs/registry.json survives the
//          run instead of being silently clobbered by the path-level re-add. The
//          worktree-landing pattern (apply hunks with `git apply --cached`, then
//          sync) becomes first-class — no worktree reconstruction, no
//          shelved-unshelved dance around untracked parallel files. Fail-closed
//          (no silent fallback, the pre-commit-hook precedent): an honored path with
//          NO staged delta is a ghost opt-in → FATAL (the pre-staged adjudication was
//          lost; silently proceeding would replay the clobber in reverse); an honor
//          set under --warn-staging is FATAL (the `git add -A` soak cannot honor
//          anything by construction); worktree-vs-index divergence on an honored
//          path is a visible WARN (that divergence is the normal adjudication shape —
//          the worktree keeps the sibling batch for a later sync). (2) STEP 6.55
//          SPEC-REGISTRY DANGLING-REFERENCE GATE (design §3) — when
//          docs/specs/registry.json is landing in THIS commit, every entry's
//          one-file-per-spec entry JSON (docs/specs/entries/<id>.json) and its design
//          `file` target must exist in the resulting commit (a blob in the index, or
//          a blob in HEAD not removed by this landing); any dangling reference is
//          FATAL before git commit, and a malformed staged registry fails closed.
//          The 2026-11-17 incident's actual bite: the forbidden entry rode the commit
//          as a dangling reference past every pre-commit gate — only push-time review
//          caught it. Pure detection lives in scripts/lib/spec-landing.ts v1.0.0
//          (one derivation, two callers: this gate + the unit suite).
// v1.50.0 (2026-11-17, U-20261116-012, spec
//          docs/designs/2026-11-17-root-machinery-batch-design.md §2, DEC-20261117-03):
//          two re-run-hygiene defects. (1) IGNORE-AWARE PROMOTION STAGING — a plain `git
//          add` refuses an explicitly named ignored path even when tracked (verified on
//          git 2.56.1, the .zcode/config.json class; .gitignore negations cannot fix it —
//          a negation cannot re-include a file under an excluded parent), so the step-6.5
//          promotion sweep's batched add exited 1 and the catch killed the whole sync.
//          The sweep now classifies with two batched queries (git ls-files -z, git
//          check-ignore --no-index in line mode: default check-ignore silently
//          excludes TRACKED paths from its report — exactly the class to find —
//          and -z is only meaningful with --stdin; exits 0/1/128 all handled)
//          and partitions: tracked∩ignored →
//          `git add -f`, one DIM line per path (tracked-status intent wins); untracked∩
//          ignored → WARN + skip (never force-add scratch); everything else → the plain
//          batch add, unchanged. The absent-path branch applies the same rule (tracked∩
//          ignored worktree deletion staged with -f; an absent ignored-untracked path
//          keeps the ghost-path failure). (2) BRANCH-KEYED SESSION-BLOCK REPLACE — step
//          2's memory session block gains a leading `<!-- dev-sync:session branch=
//          <branch> -->` marker and a same-branch same-day re-run REPLACES the
//          marker-plus-block segment (through the next `\n---\n` boundary or EOF; stray
//          duplicates of the same-branch marker collapse) instead of appending a
//          near-duplicate: the v1.32.0 idempotency check keyed on the exact commit
//          subject, which misses whenever the derived subject differs between attempts
//          (the normal case — step 6.9 re-derives from the final staged set). Different
//          branch → separate block, untouched; no marker (legacy blocks, other tools) →
//          the exact-subject skip + plain append, unchanged. A replaced block carries its
//          old `## Skills Used` section forward verbatim so session evidence filled
//          between runs survives. Block-start well-formedness accepts the leading marker
//          comment (memory-union-verify v1.3.0, design §2.2 item 4).
// v1.49.0 (2026-11-16, T-20261114-007 + T-20261114-006, spec
//          docs/designs/2026-11-16-ticket-batch-dev-sync-upgrade-drift-design.md §1-§2, DEC-20261116-01):
//          (1) empty-index guard at S0 — scoped staging with NOTHING staged at start but tracked
//          working-tree edits exits 1 BEFORE any pipeline write (a PR can no longer ship without the
//          intended edits); new `--stage <path|glob>` (repeatable, `git add` before step 1) and
//          `--allow-generated-only` override; the guard reads the start-of-run index, not the step-6.5
//          taskStaged (pipeline steps `git add` on their own). Tracked residual is reported under its
//          own header at step 6.5 and repeated after the PR URL. (2) multi-line commit body preserved:
//          the message is split into subject + body (helpers/commit-message.ts splitCommitMessage);
//          the subject feeds memory/slug/PR title as before, the body is committed via a second `-m`
//          and language-gated. A trailer token joined onto the subject (O-1) exits 1 with a copy-safe
//          hint. No repo-wide trailer convention is introduced.
// v1.47.0 (2026-11-12, U-20261112-005 PR-3, design docs/designs/2026-11-12-skill-lifecycle-record-delivery-design.md
//          section 9 T4): new step 4.505 runs `generate-skill-lifecycle-records.ts --write` right after the 4.5 publish
//          (L0 only), so a skill added or changed under templates/ gets its generated lifecycle record in the same
//          sync; a generator failure (unmapped owner, leaking record) is fatal in L0 context. Decision is the pure
//          `recordHookVerdict` exported by the generator. Cost: one in-tree pass, no network.
// v1.46.2 (2026-11-12, U-20261112-007): the missing-spec hint cited "AGENTS.md §5.1.1" for the E1-E5
//          exemption categories; they now live in docs/governance/agents/execution-plan-templates.md §5.1.1.
//          Message string only, no behavior change.
// v1.46.1 (2026-11-10, design docs/designs/2026-11-09-delivered-scripts-strict-profile-design.md
//          §4.3, U-20261108-001 / DEC-20261109-01): strict-profile compliance sweep —
//          formatting reflow (double quotes, 2-space, lineWidth 120) and the enumerated
//          `while ((match = re.exec(...)) !== null)` loop rewrites (noAssignInExpressions /
//          noImplicitAnyLet). Behavior unchanged — this bump is the version-only bump for
//          the format-class sweep; no step numbers added or reordered.
// v1.46.0 (2026-11-09, spec docs/designs/2026-11-09-repo-integrity-mode1-detector-design.md,
//          T-20261109-002): step 4.88 becomes the SPAWNED-CHILD INTEGRITY GATE with a
//          second arm. Arm 1 (existing config snapshot/compare) now also covers the
//          per-worktree config scope — `snapshotRepoConfig` captures
//          `git config --worktree --list` when `extensions.worktreeConfig` is enabled,
//          and its delta rows print with a `wt: ` prefix so the operator can see which
//          scope moved. Arm 2 (new, corruption MODE 1): the rogue-commit scan —
//          resolveRogueScanBase() picks the window base (upstream → origin/main →
//          fail-closed refusal) and scanRogueCommits() filters one `git log base..HEAD`
//          spawn for commits authored/committed by a known fixture identity
//          (Test <test@example.com> class — 10 rogue commits rode the PR branch in the
//          2026-11-09 incident). Any hit is FATAL listing SHA + identity + subject with
//          the manual-repair guidance; there is NO environment skip path, and an
//          unresolvable base or a failed git read also aborts (a gate that cannot
//          establish a comparison base must not silently pass). Both arms run inside the
//          same post-test block, before the 4.9 audit gate — a run that corrupted the
//          repository must never reach staging/commit.
// v1.45.0 (2026-11-09, spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md
//          §11): repository-config integrity guard (the second corruption mode of the
//          2026-11-09 incident). (a) START-OF-RUN INVARIANT immediately after the CWD
//          guard — assertWorkTreeHealthy() turns git's cryptic "fatal: this operation
//          must be run in a work tree" into one line naming the repair
//          (`git config --local core.bare false`) when the checkout was left with
//          core.bare = true. (b) CONFIG INTEGRITY GATE after the last test-executing
//          step (4.85) and before the audit gate — the local git config is snapshotted
//          at run start and re-read here; any delta is FATAL because a spawned test
//          mutated the REPOSITORY config (worktrees share the main .git/config, so the
//          damage is repo-wide and survives the run). No key is excluded: verified
//          2026-11-09 that no sanctioned tool writes THIS repository's local config
//          during a sync run (every `git config` write in scripts/ targets an explicit
//          project directory). Both primitives are the pure
//          scripts/lib/repo-integrity.ts v1.0.0.
// v1.44.2 (2026-11-09, P0 correctness fix): the two test spawns now run under
//          `.env(gitCleanEnvForShell())`, not the deleted `gitEnvUnset()`. Bun Shell's
//          `.env(obj)` REPLACES the child environment wholesale, so an
//          `{ GIT_DIR: undefined }` map left the child with no PATH: step 4.85's
//          `bun run test:unit` failed in 26 of 268 files with `Executable not found in
//          $PATH: "git"`. The payload must be a full process.env copy minus the
//          redirection keys (scripts/lib/git-env.ts v1.2.0 carries the verified proof).
// v1.44.1 (2026-11-09, rogue-commit incident): the two test spawns (step 3.95 QA
//          pre-check `bun run test`, step 4.85 version-bump gate `bun run test:unit`)
//          ran under `.env(gitEnvUnset())` — RETRACTED in v1.44.2 (that payload is the
//          child's ENTIRE env; it masked GIT_DIR but destroyed PATH). A hook context
//          exports GIT_DIR; the
//          upgrade-project fixtures inherited it and committed 10 rogue
//          `Test <test@example.com>` commits into this worktree (~393 files, three L1
//          core scripts deleted). scripts/lib/git-env.ts owns the key list.
// v1.44.0 (2026-11-08, spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md
//          §5.1): new step 6.4 — fixture-root hygiene residue gate, BLOCKING, placed
//          immediately before the 6.5 scoped-staging S1 snapshot (the design proposed
//          "Step 5.9"; final number 6.4 assigned at edit time per the design §10
//          note-1 delegation, so the step sits between the section-6 sensitive-file
//          guard and the 6.5 staging snapshot). An untracked WHOLE top-level
//          directory (`?? Projects/`, `?? tests/`, …) at the repo root can only be
//          test-fixture residue — the relative-mkdtemp-root class behind the
//          2026-11-04 `rm -rf Projects` incident (T-20261104-003/-004); PR #1855
//          made the fixtures absolute and this gate makes it enforced. Untracked
//          FILES inside tracked directories are ordinary work and remain with 6.5's
//          residual classification. Classifier is the pure
//          scripts/lib/workspace-hygiene.ts v1.0.0, shared with the standalone
//          scripts/check-workspace-hygiene.ts (one derivation, two callers).
// v1.43.0 (2026-11-08, U-20261107-003): scoped-staging content comparison —
//          a dirty-at-S0 file whose CONTENT changed by S1 (the regenerated
//          docs/VERSION_MANIFEST.md leftover; the S0\S1 path-only diff
//          misclassified it as residual, leaving stale bytes committed and
//          failing main's VERSION_MANIFEST-drift gate on every push) is
//          pipeline output. S0 snapshot gains a per-path content map
//          (utf-8 read, absent-on-throw); step 6.5 re-reads at S1 and
//          re-classifies the overlap by byte difference. Byte-identical
//          overlap files stay residual; deletions keep the existing path.
// v1.42.0 (2026-11-06, DEC-20261106-03): hoisted compound Bun-shell interpolations
//          (git show HEAD:<rel>, gh api pulls endpoint/jq) into named consts — no behaviour change.
// v1.41.0 (2026-11-05, T-20261105-002): step 3.88 gains the repaired-at-head
//          tier — memory-union-verify v1.1.0 re-tiers a post-activation drop
//          finding group as 'repaired-at-head' (INFO) when the current
//          working-tree file accounts for every parent-owed block
//          (repairedAtHead, with the un-headed-block absorption tolerance).
//          The gate stays FATAL for unrepaired post-activation drops;
//          repaired groups print an INFO line so the repair stays visible in
//          the run log. Completes design §5.3's "a repaired file passes"
//          premise (the 2026-11-05-merge-integrity-design v1 implementation
//          compared the merge commit's own blob, making forward repairs
//          impossible — live-blocked since merge c8aba5d61).
// v1.40.0 (2026-11-05, T-20261104-001 — spec
//          docs/designs/2026-11-05-merge-integrity-design.md §5.1): new step
//          3.88 — memory session-block union-verify, BLOCKING. On 2026-11-04
//          two PR conflict resolutions (#1842/#1845) silently corrupted
//          memory/YYYY-MM-DD.md session blocks (dropped blocks + fused
//          heading/separator, no conflict markers); no machine gate compared
//          merge results against parents. Arm A sweeps bounded recent merge
//          commits (7 days AND 20 merges) touching flat memory logs and
//          requires every parent block to survive into the merged result
//          (order/dedup-tolerant, heading+firstLine fallback for cosmetic
//          reflows) plus structural well-formedness; Arm B enforces the same
//          structure on every flat memory log at HEAD (block count ===
//          separator count + 1, '## '-headed blocks, no block with >= 2
//          '## Session Summary' headings). Detection core is the pure
//          helpers/memory-union-verify.ts v1.0.0 (unit-pinned by
//          tests/unit/memory-union-verify.test.ts), byte-identical L1 mirror
//          (self-contained: node:fs + git subprocess only — no guarded
//          dynamic import needed, unlike ticket-drift.ts). Two-tier rollout
//          (user-approved adaptation, 2026-11-05): the design's "expected
//          pass on first run" premise was false — the 7-day window contains
//          REAL landed union violations that immutable history cannot repair
//          (merge 3db832974 / PR #1850 dropped ~20 session blocks) and five
//          pre-existing malformed logs at HEAD (2026-10-29/-30/-31, 11-02,
//          11-03). So: post-activation merges (GATE_3_88_ACTIVATED_AT, the
//          gate landing instant) and all worktree-structure findings are
//          FATAL with repair guidance; pre-activation merge findings are
//          WARN and age out with the window; the five malformed logs were
//          structurally repaired (separator restore / stub heading) in this
//          landing commit. Absent memory/ = documented no-op.
// v1.39.0 (2026-11-05, T-20261104-004 item 3 — spec
//          docs/designs/2026-11-04-project-loss-hardening-design.md §5.3b
//          decision (i)): new step 3.87 — ticket-store memory-drift check,
//          BLOCKING. Every ticket id cited in memory/*.md
//          (\b[TU]-\d{8}-\d{3,4}\b) must resolve via resolveTicketLocation
//          (live stores + both archives); the pure check lives in
//          helpers/ticket-drift.ts v1.0.0. Read-only, lock-free, placed with
//          the other cheap gates in the 3.x band: every sync already runs
//          after sessions write memory, and dev-sync is the workspace's
//          strongest recurring gate — this is the check that would have caught
//          the vanished original T-20261104-004 filing at the first
//          post-citation sync (its id was cited at memory/2026-11-04.md:175).
//          `ticket.ts doctor` carries the same check as the report-only
//          diagnostic arm (design §5.3b decision (ii)). Absent memory/ =
//          documented no-op (fresh scaffolds); session-start hook was rejected
//          at the Design Gate (§4-B).
// v1.38.0 (2026-11-04, U-20261104-003): new step 4.87 — agent frontmatter
//          last_updated bump. A sync pass that mechanically rewrites an agent
//          file's frontmatter (tier normalization, model-registry delivery,
//          stub merges) leaves the file's `last_updated:` stale, so
//          agent-lifecycle-audit emits an identical staleness warning for
//          every touched file on every later run (co-newbiz: 34 warnings off
//          the single 2026-10-28 sync commit 0b1a406c). After the pipeline's
//          writes and before the audit gate, the pass inspects every
//          sync-modified agent .md (agents/, templates/**/agents/) whose
//          HEAD→worktree diff is confined to the frontmatter block and
//          re-stamps the top-level last_updated to the run date via
//          bumpFrontmatterLastUpdated (helpers/upgrade-versions.ts — no key
//          injection, idempotent). Negative contracts hold by construction:
//          body edits are never touched, unchanged files never enter the
//          modified set (no-op syncs stay no-ops). Decision core is the pure
//          helpers/agent-mechanical-date-bump.ts v1.0.0 (unit-pinned by
//          tests/unit/agent-mechanical-date-bump.test.ts). Non-blocking:
//          individual failures WARN; the lifecycle gates still see any stale
//          date that escapes.
// v1.37.0 (2026-10-31, U-20261029-004 — spec
//          docs/designs/2026-10-31-variant-generators-design.md §4-§5): new
//          step 3.86 — declared generator pre-convergence. A variant project
//          may declare derived-projection generators in a project-authored
//          `scripts/<variant>/generators.json` manifest; before the audit gate
//          (the step-3.85 regeneration family precedent) dev-sync now runs
//          every declared generator array-form via Bun.spawnSync (argv[0] must
//          be `bun`, cwd pinned to the project root, no env fabrication —
//          design §7), verifies every declared output exists on exit 0, and
//          stages the outputs as pipeline-generated files. Manifest parsing,
//          caps (≤ 16 generators, ≤ 8 outputs), path containment (absolute
//          paths, `..` traversal, symlink escape) and duplicate-name rejection
//          live in scripts/lib/generator-manifest.ts v1.0.0 (pure parse +
//          fs-bound loader + runner, unit-pinned by
//          tests/unit/generator-manifest.test.ts). Absent or empty manifest =
//          documented zero-behavior-change no-op. Generator failure = loud
//          `[generator:<name>]` FAIL with the last 20 lines of combined output
//          secret-scrubbed (key|token|secret|password|credential value
//          assignments elided), no partial staging, later generators never run.
//          The generator's --check form REMAINS the audit's drift gate
//          (audit-variant.ts): this step regenerates; it does not weaken any
//          gate. A generator that lies (writes nothing) still fails its own
//          drift gate at the audit.
// v1.36.0 (2026-10-31, T-20261031-003 — spec
//          docs/designs/2026-10-31-changelog-normalize-design.md §4): step 3b
//          gains the fail-then-heal loop — when the CHANGELOG structural-duplicate
//          detector reports findings, dev-sync runs
//          `bun scripts/changelog-normalize.ts CHANGELOG.md` (write mode,
//          standalone script per design D1), re-stages the file, and re-runs the
//          detector, asserting zero findings before the gate verdict. Files with
//          zero findings are never touched (no write, no diff). Findings that
//          survive normalization are a hard FAIL surfaced with the raw findings.
//          Migration path for legacy project CHANGELOG structures: the 2026-10-31
//          wave run had 6 of 11 projects blocked on the v1.35.0 fail-only gate
//          (malformed dated `## [Unreleased] YYYY-MM-DD` variants plus duplicate
//          category blocks; co-deck/co-newbiz multi-heading shapes) and the wave
//          halted. The normalizer is structure-only and idempotent, so the write
//          happens at most once per legacy structure; entry lines and
//          `lang:` / `lang_reason:` frontmatter stay byte-identical.
// v1.35.0 (2026-10-29, U-20261028-013 — spec
//          docs/designs/2026-10-29-delivery-bookkeeping-engine-design.md §3.A4):
//          new step 3b — CHANGELOG structural-duplicate gate. Blocking, matching
//          step 3's precedent: duplicate `### <Category>` headings within one
//          release section, or more than one `[Unreleased]` section (`^## [Unreleased]`
//          prefix match — the live case is Projects/co-work carrying both
//          `## [Unreleased]` and `## [Unreleased] 2026-09-01`), FAIL with a fix
//          message naming the merge action. Scan covers ALL `## [...]` sections;
//          detection lives in scripts/helpers/changelog-duplicates.ts v1.0.0
//          (pure, unit-pinned). Intended one-time remediation for previously
//          tolerated dirty CHANGELOGs; the gate is content-local and trivially
//          satisfied once merged.
// v1.34.0 (2026-10-28, spec docs/designs/2026-10-28-platform-agent-mirror-design.md,
//          DEC-20261028-06): new step 4.61 — agent-mirror parity check running
//          `bun scripts/sync-agent-mirrors.ts --check` immediately after the step 4.6
//          skill sync. Blocking from day one (Q3 default): at the workspace root the
//          step is a green no-op (mirrors are project-scoped; root dispatch reads
//          agents/ directly), in delivered projects a drift blocks /sync until one
//          deliberate write-mode run repairs it — /sync never silently repairs.
// v1.33.0 (2026-10-28, T-20261028-012 — spec
//          docs/designs/2026-10-28-dev-sync-staged-count-design.md): new step 6.9 —
//          the commit-time message is re-derived from the FINAL staged set, read
//          after step 6.5 staging completes and before git commit. The early step-1
//          composition stays (the language gate, main-drift pre-flight, memory
//          summary, and branch slug depend on it), but caller classes that present
//          an empty index at step 1 and stage via step 6.5 (upgrade delivery,
//          multi-commit closeout) got "(0 files)" subjects and PR titles that
//          under-represented the surface (root PR #1669: 12 files; co-design
//          PR #65: 17 files). The re-derivation consumes the retained caller
//          message (originalMsg), so descriptive subjects stay verbatim and weak
//          ones derive from the set the commit actually contains; when the message
//          changes, the memory session-summary header is rewritten, the MEMORY.md
//          index is refreshed, and the corrected memory bytes are re-staged.
// v1.32.0 (2026-10-27, T-20261027-004 — spec
//          docs/designs/2026-10-27-sync-overwrite-policy-design.md D3.1):
//          step 3.9 auto-E5 attribution refuses a delivery manifest carrying
//          unresolved ERROR-severity decisions. A delivery whose decision log
//          still lists CONFLICT dispositions (project-evolved + template-changed
//          files the run preserved instead of overwriting) is NOT a clean sync:
//          attributing it would let "delivered but wrong" land behind a green
//          gate. The refusal lists the ERROR entries and names the resolution
//          paths (--disposition adopt-template, the §6 adjudicated port,
//          manual merge + re-run); the v1.25.0 early L0→L1 publish heal is
//          untouched (it targets publish-pending drift, a different failure
//          mode). v1-shaped manifests (no decisions key) are unaffected.
// v1.31.0 (2026-10-26, U-20261026-011 / T-20261026-003): the non-main branch guard
//          now refuses MERGED as well as CLOSED PRs. Landing a new sync onto a
//          branch whose PR is already merged orphans the commits off main.
//          MERGED refuses with the re-branch-from-main guidance.
// v1.30.0 (2026-10-26, T-20261026-009, finding #33): no-op early exit — a re-run
//          with nothing staged and no working-tree changes now exits 0 with a
//          clear "nothing to sync" message BEFORE the pipeline runs. It used to
//          compose "chore: workspace sync (0 files)", append a junk session
//          summary to the memory log, and only die at the commit step. The
//          --conclude-merge escape hatch is exempt (it concludes a conflicted
//          merge; its semantics must not change).
// v1.29.0 (2026-10-24, T-20261024-001): hard-fail when a --body-file token reaches
//          the message position (swapped argument order) — the co-design PR #47
//          failure shipped a mangled PR with the delivered files unstaged.
// v1.28.0 (2026-10-13, T-20261013-006 batch): REST fallback for the existing-PR
//          check — cloud sessions get 403/GraphQL on `gh pr view`, which read as
//          "no PR" and risked duplicate PR creation; resolve via `gh api repos/<slug>/pulls?head=`.
//          Promoted from Projects/co-abap's LOCAL-PATCH (lost in the 0.18.0 wave).
// v1.27.0 (2026-10-12, T-20261012-011): (1) a branch whose PR is CLOSED
//          unmerged refuses the sync before staging/commit — committing a new
//          sync onto a dead branch under-represents the review surface
//          (PR #1509's 45-file branch re-landed via the 1-file PR #1510).
//          (2) the PR title re-derives from the full main...HEAD diff when
//          the caller message is weak, so the title represents the whole
//          surface; commit-message 1.1.0 keeps the file count in every
//          fallback subject.
// v1.26.0 (2026-10-11, U-20261008-001, spec
//          docs/designs/2026-10-11-backlog-batch-2-design.md): step 1 descriptive
//          commit messages — weak caller messages (no message, bare "chore: update",
//          bare "chore: upgrade template to X") are replaced at composition time by a
//          conventional-commit summary derived from the task-staged change set
//          (primary path-group picks type(scope); docs/designs changes cite the spec
//          id while the 72-char budget allows; no classifiable paths fall back to
//          "chore: workspace sync (<n> files)"). Descriptive caller messages are kept
//          verbatim. The derived message feeds the language gate, PR slug, commit,
//          and PR title — one message everywhere. Composition lives in
//          scripts/helpers/commit-message.ts (pure, unit-tested).
// v1.25.0 (2026-10-08, T-20261008-005): step 3.9 heal-by-early-publish — the lifecycle
//          members of `audit.ts --spec-check --lifecycle-only` fail on publish-pending
//          L0→L1 drift, so a change set that adds or bumps an L1-delivered script or
//          skill blocked at 3.9 even though step 4.5 (running later) would heal it
//          (reproduced in PR #1476). On failure (after the auto-E5 path), one early
//          scoped `propagate-to-templates.ts --apply` runs and the gate retries: a pass
//          means the failure was publish-pending drift; a persistent failure still
//          blocks (gate strength unchanged). Step 4.5's publish stays — idempotent
//          no-op after the heal.
// v1.24.0 (2026-10-08, user directive 2026-10-08): step 4.85 version-bump test gate — when the
// task-staged change set bumps a version (a SKILL.md frontmatter `version:` line or a script
// `@version` header line changed), `bun run test:unit` runs BEFORE the audit gate and a failure
// is FATAL. Skipped cleanly when package.json declares no `test:unit` script (L1+ projects).
// Detection lives in scripts/helpers/version-bump.ts (unit-tested). No escape env: dev-sync has
// no generic skip pattern, so none was added.
// v1.23.0 (T-20261001-015): step 6.5 scoped-staging default flip — exclusion is now the
// default (soak exit per docs/designs/2026-09-12-dev-sync-scoped-staging-design.md);
// opt out with SYNC_SCOPED_STAGING=0 or --warn-staging (=1 / --scoped-staging stay no-ops).
// v1.22.0 (2026-09-30, T-20260929-015): step 4.51 governance-l1 publish passes --apply
// plus the --docs marker injection (the flagless form was a dry run that always exited 0,
// so L0 instruction-file edits never reached templates/common during /sync), and a dry-run
// verification afterwards fails the step when L1 stays out of sync. Regression coverage in
// tests/unit/dev-sync-pipeline-order.test.ts.
// v1.21.1 (2026-09-29): step 3.9 auto-E5 parses `git status --porcelain -uall` by column
//          (slice(3)) — the old `^\S+\s+` strip left `M path` for unstaged-only lines and
//          directory entries for untracked dirs, so upgrade diffs never matched the manifest.
// v1.21.0: unborn-main branch detection + fresh-repo remote bootstrap
//           (T-20260926-031, spec
//           docs/designs/2026-09-26-dev-sync-unborn-main-bootstrap-design.md).
//           (1) Step 5 resolves the checked-out branch via
//           `git symbolic-ref --short -q HEAD` first — `git rev-parse
//           --abbrev-ref HEAD` fails on an unborn branch (fresh scaffold,
//           zero commits), leaving an empty branch name that skipped pr/*
//           creation and committed straight onto main, which pre-push then
//           blocked. (2) New step 6.7: after the PR-branch push, when
//           `git ls-remote --heads origin main` shows no main, seed
//           origin/main via the GitHub Contents API (server-side, the
//           web-UI "initialize with README" equivalent — not a git push,
//           so the PR-only-main control holds), merge the seed into the
//           PR branch with --allow-unrelated-histories -X ours, re-push.
//           No-op whenever origin/main exists.
// v1.20.0: Step 3.85 VERSION_MANIFEST pre-convergence — audit.ts auto-activates
//           the manifest reconciliation gate on every invocation including
//           Step 3.9's --spec-check call, which failed blocking before 4.7
//           could regenerate whenever a sync bumped script versions
//           (T-20260926-021). Step 4.7 stays as the final convergence pass.
// v1.19.0: Step 4.63 runs `sync-skill-registries.ts` (apply mode) after the
//           4.62 cascade re-publish — every /sync re-converges all skill
//           registry tables (root workspace rows, root Variant-Exclusive
//           catalog, common scaffold seed, curated variant registries) with
//           the SKILL.md frontmatter they document, so a frontmatter bump
//           plus /sync can no longer leave registry drift behind (spec:
//           docs/designs/2026-09-25-registry-policy-completeness-design.md
//           W5/R5.5). Idempotent; non-zero exit (crash) is fatal in L0.
// v1.18.0: Step 2.6 runs `generate-scripts-mirror.ts` in write mode (Step 2.5
//           existsSync + hard-exit idiom) on every sync — the L1 SCRIPTS.md
//           registry span is a generated projection, so drift cannot land in a
//           /sync commit (T-20260924-001, spec:
//           docs/designs/2026-09-25-propagation-engine-batch-design.md R20).
// v1.17.1: Step 4.55 also parses the marker-rewrite engine's new
//           `Would append: N` summary counter (propagate-to-templates 2.18.0,
//           T-20260924-006 — opt-in append-on-missing) and WARNs on the sum of
//           would-overwrite + would-append, so a pending append can no longer
//           hide behind the overwrite-only drift gate (spec:
//           docs/designs/2026-09-25-propagation-engine-batch-design.md R12).
// v1.17.0: two changes in one bump. (1) feat(propagation): Step 4.55
//           marker-rewrite drift-check domain list gains 'constitution-context-pr'
//           — the §3.3 COMMON-CONSTITUTION-PR zone (CONSTITUTION.md →
//           templates/common/docs/context.md) is now drift-checked at sync time
//           alongside the pilot domains. One-line list extension; the map-derived
//           refactor stays future work. (2) fix(scoped-staging): step 6.5 no longer
//           fatals on staged deletions under SYNC_SCOPED_STAGING=1 — a path the
//           cached diff records as removed (`D`, or the SOURCE of a staged
//           `R<score>` rename) exists in neither worktree nor index, so a plain
//           pathspec `git add` exits 128 AND poisons the whole batch (one bad
//           pathspec stages nothing). The add step now parses the cached
//           name-status (parseCachedNameStatus, lib/git-status.ts 1.1.0), SKIPS
//           index-removed paths (index already holds the desired state), batch-adds
//           present paths in one call, attempts each remaining absent path
//           per-path with .nothrow() (resolves while the index still holds it,
//           e.g. staged-add-whose-worktree-file-vanished), and fails closed —
//           loud ❌ + exit 1 — when a committable path matches neither worktree
//           nor index (true ghost). The WARN-soak branch (bare `git add -A`) is
//           unchanged. Both changes: spec
//           docs/designs/2026-09-24-constitution-s33-context-injection-design.md
//           (Amendment 2, §13).
// v1.15.0 (ADR-0081 / T-20260918-002): main-integration hardening — two
//           additions, CONSTITUTION §3.3 unchanged as the primary rule.
//           (1) Pre-flight main-drift detection: after the language gate, a
//           best-effort `git fetch origin main` + merge-base check warns loudly
//           — naming the diverged §3.3 shared pipeline files — when origin/main
//           has advanced past HEAD's merge-base; `--require-current-main`
//           escalates the warning to an abort. Offline/no-remote contexts skip
//           silently. Closes the "stale branch discovered at PR-merge-time"
//           class (PR #954: five shared files conflicted after #951-#953
//           landed mid-flight).
//           (2) `--conclude-merge`: the sanctioned exit for an in-progress
//           conflicted merge. The MERGE_HEAD fail-closed gate is satisfied
//           only with the flag AND a fully resolved tree (zero
//           --diff-filter=U entries); the standard gate battery then runs and
//           `git commit -m` produces the two-parent merge commit (git attaches
//           MERGE_HEAD as the second parent). Without the flag the gate is
//           byte-identical to v1.14.1. Shared-file taxonomy + conflict parsing
//           live in the new import-safe scripts/helpers/merge-state.ts 1.0.0.
// v1.14.0: fix(pipeline): two fail-open gates become fail-closed (T-20260912-009 /
//           T-20260912-007). (1) Step 3.7 discarded verify-scripts --check-drift's exit
//           code behind .quiet().nothrow() — L0/L1 script drift neither failed the
//           pipeline nor printed; the result is now checked, the drift table stays
//           visible (.quiet() dropped), and non-zero exits abort before step 4 (step 3.9
//           idiom). (2) Step 5 branch creation ran the show-ref probe and both checkout
//           forms under .nothrow() without checking .exitCode, so a refused checkout
//           (e.g. "local changes would be overwritten") fell through to
//           staging + commit + push ON MAIN; probe and checkout results are now
//           exit-code-checked and abort BEFORE any staging (same contract as the step 6
//           sensitive-file guard).
// v1.12.0: feat(design-gate): step 3.9 registry-absent skip becomes a loud WARN — a missing
//           docs/specs/registry.json means the Universal Design Gate (ADR-0074) spec-check is
//           INACTIVE, which must be visible instead of a buried one-line log. Pairs with the
//           registry seed now shipping via templates/common (add-if-missing, ADR-0073
//           Amendment 2) and spec-register.ts mirrored L0+L1.
// v1.11.0: feat(pipeline): scoped staging, WARN phase — step 6 no longer blindly trusts
//           git add -A to carry only task files. The pipeline snapshots the working tree
//           before any step mutates it (S0) and again at commit time (S1); S1\S0 is the
//           pipeline's own output (memory log, MEMORY.md index, propagation output,
//           VERSION_MANIFEST, skill platform copies), and everything else must have been
//           explicitly `git add`-ed by the invoking agent. During the ADR-0055 WARN soak
//           the commit still runs git add -A but names every swept file that was neither
//           task-staged nor pipeline-generated; SYNC_SCOPED_STAGING=1 (or --scoped-staging)
//           previews the promoted behavior — stage only committable paths, leave residual
//           dirt uncommitted. Fixes the sweep class where unrelated working-tree changes
//           landed under a sync message that did not describe them (e.g. 75f98784 pulled
//           the co-price plan relocation into a memory-log commit).
//           Parser: scripts/lib/git-status.ts (unit-tested in tests/unit/git-status.test.ts).
//           Design doc: docs/designs/2026-09-12-dev-sync-scoped-staging-design.md
// v1.9.0: feat(skill-review): step 3.96c session-evidence skill review (SkillHone-inspired) —
//           runs skill-session-review.ts (non-fatal) after 3.96a/3.96b to accumulate
//           Observed Symptom + Evidence records into memory/skill-review/, plus a
//           non-fatal full skill-dependency-analysis --report pass; step 2 session
//           template gains an optional `## Skills Used` evidence section comment.
//           Design doc: docs/designs/2026-09-06-skill-session-review-design.md
// v1.7.8: feat(skill-graph): step 4.65 scope loop (ADR-0060 Amendment 2) — after the L0
//           unified graph gate, generate+verify every template scope (templates/common +
//           templates/co-*) so each variant template ships its own docs/skill-graph.json;
//           workspace-root-gated on templates/common so scaffolded projects never enter
//           the loop (their own local graph comes from the existing guarded calls).
//           Corrected the stale "generator is L0-only" comment.
// v1.7.7: fix(pipeline): step 3.95 QA pre-check ran bare `bun test` instead of `bun run test`
//           (the package.json script) — bare `bun test` recursively scans the whole CWD tree,
//           pulling in every nested Projects/*/ repo's test suite (Playwright visual regression,
//           MCP integration tests, etc.), turning a non-fatal check into a multi-minute noisy
//           detour. `bun run test` correctly delegates to the scoped `test-runner.ts integration`.
// v1.7.6: fix(pipeline): add step 4.62 cascade re-publish — heals template platform skill
//           copies after sync-skills step 4.6 updates root platform dirs (mirrors 4.5 gating)
// v1.7.3: feat(pipeline): add step 4.65 skill graph gate (ADR-0060) — generates and
//           verifies skill relationship graph before VERSION_MANIFEST generation
// v1.7.2: fix(pipeline): forward --spec-exempt via SYNC_SPEC_EXEMPT env instead of shell
//           interpolation — the interpolated " --spec-exempt=X" (leading space) reached
//           audit as a single argv word and defeated its startsWith parse, making the
//           ADR-0055 escape hatch inert on every /sync run (ported from co-abap 1.7.2)
// v1.7.1: fix(types): coerce Bun Shell stderr to string before .trim() (2 sites) and
//           widen the five withRetry isSuccess lambdas to the (result: unknown) contract
//           — typing-only, no behavior change (ported from co-abap docs/upstream-fix-list.md)
// v1.5.4: fix(pr-check): "PR already exists for branch" step now checks PR state —
//           previously `gh pr view <branch>` matched ANY PR regardless of state, so
//           reusing a branch name whose earlier PR was already MERGED/CLOSED caused
//           new commits to be pushed with zero PR coverage (silently reported as
//           "no new PR needed").
import { $ } from "bun";
import * as fs from "node:fs";
import * as path from "node:path";
import * as crypto from "node:crypto";
import { withRetry, DEFAULT_CONFIG } from "./retry-handler.ts";
import { hasNonEnglish } from "./lib/language-guard.ts";
import { parseCachedNameStatus, parseStatusPorcelain, parseTrackedWorktreeChanges } from "./lib/git-status.ts";
import {
  SPEC_REGISTRY_PATH,
  danglingSpecRefs,
  parseRegistryEntries,
  requiredPathsForEntry,
} from "./lib/spec-landing.ts";

import { gitCleanEnvForShell } from "./lib/git-env.ts";
import { acquireSyncLock } from "./lib/dev-sync-lock.ts";
import { runEnvironmentPrep } from "./lib/worktree-prep.ts";
import { assessMergeConclusion, getMergeHeadState, sharedPipelineFilesChanged } from "./helpers/merge-state.ts";
import { isDeliveredDiff, manifestHasUnresolvedErrors, parseDeliveryManifest } from "./lib/upgrade-policy.ts";
import { detectVersionBumps, hasTestUnitScript } from "./helpers/version-bump.ts";
import { changelogGateFindings } from "./helpers/changelog-duplicates.ts";
import { runDeclaredGenerators } from "./lib/generator-manifest.ts";
import {
  composeCommitMessage,
  deriveCommitMessage,
  findTrailerInSubject,
  isWeakCommitMessage,
  splitCommitMessage,
} from "./helpers/commit-message.ts";
import { localDateISO } from "./lib/local-date.ts";
import { isAgentMdPath, bumpMechanicalLastUpdated } from "./helpers/agent-mechanical-date-bump.ts";
import { driftCheck, reportDriftFindings } from "./helpers/ticket-drift.ts";
import { owedBlocks, parseBlocks, unionScan, wellFormedScan } from "./helpers/memory-union-verify.ts";
import { unacknowledgedFusedSignatures } from "./helpers/memory-structure-fix.ts";
// Local structural mirror of ticket-store.ts's TryMirrorResult (v1.61.1):
// ticket-store.ts is L0-only, and even a TYPE-ONLY static import trips the
// IC-01 static-import scan (the collector's regex cannot know type imports
// erase at runtime). The runtime dependency stays the guarded dynamic import
// below; this local union only types its result.
type TryMirrorResult =
  { ok: true; plan: { copyCount: number; skipCount: number } } | { ok: false; lockOccupied: boolean; reason: string };
import { classifyWorkspaceHygieneResidue, formatHygieneResidueReport } from "./lib/workspace-hygiene.ts";
import { formatSpecCheckHint, parseAuditFailLines } from "./lib/audit-fail-hint.ts";
import {
  assertWorkTreeHealthy,
  classifyRepoConfigDelta,
  diffRepoConfig,
  formatRepoConfigDeltaRows,
  isEmptyRepoConfigDelta,
  parseWorktreeList,
  resolveRogueScanBase,
  rogueScanRefusalLines,
  scanRogueCommits,
  snapshotRepoConfig,
  type RepoConfigSnapshot,
  type WorktreeCheckoutInfo,
} from "./lib/repo-integrity.ts";

const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const CYAN = "\x1b[36m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

// Workspace root guard — dev-sync must run from the workspace root it belongs to.
// Using import.meta.dir (script location) prevents CWD mismatches when two clones exist.
const expectedRoot = path.resolve(import.meta.dir, "..");
const actualCwd = process.cwd();
if (path.resolve(actualCwd) !== expectedRoot) {
  console.error(`${RED}❌ dev-sync: CWD mismatch.${RESET}`);
  console.error(`   Expected: ${expectedRoot}`);
  console.error(`   Current:  ${actualCwd}`);
  console.error(`   Run from the workspace root: cd ${expectedRoot}`);
  if (import.meta.main) {
    process.exit(1);
  }
}

// Serialize dev-sync across linked worktrees before taking the config baseline.
// The owner remains this process; never infer that a lock is stale from age.
if (import.meta.main) {
  try {
    const lock = acquireSyncLock(expectedRoot);
    process.once("exit", () => lock.release());
  } catch (error) {
    console.error(`${RED}❌ dev-sync: cannot acquire repository lock: ${String(error)}${RESET}`);
    process.exit(1);
  }
}

// ── Start-of-run repository-config invariant (spec 2026-11-08-gw-tenant-loop-and-
//    hardening-design §11) ───────────────────────────────────────────────────────
// The 2026-11-09 incident left this checkout with `core.bare = true` in .git/config
// (a spawned test's `git config` write landed on the REAL repository through an
// inherited GIT_DIR). Every work-tree operation then dies with git's cryptic
// "fatal: this operation must be run in a work tree" — often several steps later and
// inside an unrelated subprocess. Probing first turns that into one line with the exact
// repair command. Fail-closed: an unusable work tree cannot sync anything.
const workTreeHealth = assertWorkTreeHealthy(expectedRoot);
if (!workTreeHealth.ok) {
  console.error(`${RED}❌ dev-sync: FATAL — ${workTreeHealth.reason}${RESET}`);
  if (import.meta.main) {
    process.exit(1);
  }
}

// Config integrity baseline: the local git config as it stands BEFORE any step runs.
// Step "4.88" (below) re-reads it after the last test-executing step and fails the run
// if a spawned child mutated the repository config. Config reads are cheap (two
// `git config` probes) and never write.
let configSnapshotAtStart: RepoConfigSnapshot | null = null;
try {
  configSnapshotAtStart = snapshotRepoConfig(expectedRoot);
} catch (err) {
  console.error(`${RED}❌ dev-sync: FATAL — repository config could not be read at run start: ${String(err)}${RESET}`);
  if (import.meta.main) {
    process.exit(1);
  }
}

// ── Argument parsing ──────────────────────────────────────────────────────────
// --body-file <path> (or --body-file=<path>) is consumed here and removed from
// the commit-message args. The agent invoking /sync writes the PR body itself to
// that file (see skills/sync/SKILL.md); when absent, the PR-creation fallback
// chain below still applies.
const rawArgs = process.argv.slice(2);
let bodyFilePath = "";
let specExempt = "";
// Scoped staging (design: docs/designs/2026-09-12-dev-sync-scoped-staging-design.md;
// T-20261001-015 soak exit). DEFAULT is the promoted exclude-behavior — files that
// are neither task-staged nor pipeline-generated are left OUT of the commit. Opt OUT
// (restore the ADR-0055 WARN soak that sweeps them in) with SYNC_SCOPED_STAGING=0
// or --warn-staging; SYNC_SCOPED_STAGING=1 / --scoped-staging remain accepted no-ops.
let scopedStaging = process.env.SYNC_SCOPED_STAGING !== "0";
// Main-integration hardening (ADR-0081 / T-20260918-002):
//   --require-current-main — escalate the pre-flight main-drift warning to an
//   abort (default: warn only).
//   --conclude-merge — sanctioned path to conclude an in-progress conflicted
//   merge: the MERGE_HEAD fail-closed gate is satisfied after verifying the
//   tree has zero unresolved conflicts, and the standard gate battery +
//   `git commit -m` then produce the two-parent merge commit (git creates the
//   second parent from MERGE_HEAD automatically). Without this flag the gate
//   stays fail-closed exactly as before.
let requireCurrentMain = false;
let concludeMerge = false;
let allowGeneratedOnly = false;
const stagePathspecs: string[] = [];
// T-20261117-015 (v1.51.0): --honor-staged argv values; unioned with SYNC_HONOR_STAGED
// below into the honor set (design §2 — the pre-staged index blob is authoritative for
// designated paths; step 6.5 never path-level re-adds them).
const honorStagedArgs: string[] = [];
const msgArgs: string[] = [];
for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i];
  if (arg === "--body-file") {
    bodyFilePath = rawArgs[++i] ?? "";
  } else if (arg.startsWith("--body-file=")) {
    bodyFilePath = arg.slice("--body-file=".length);
  } else if (arg.startsWith("--spec-exempt=")) {
    specExempt = arg.slice("--spec-exempt=".length);
  } else if (arg === "--scoped-staging") {
    scopedStaging = true;
  } else if (arg === "--warn-staging") {
    // T-20261001-015: explicit opt-out back to the ADR-0055 WARN soak.
    scopedStaging = false;
  } else if (arg === "--require-current-main") {
    requireCurrentMain = true;
  } else if (arg === "--conclude-merge") {
    concludeMerge = true;
  } else if (arg === "--allow-generated-only") {
    allowGeneratedOnly = true;
  } else if (arg === "--stage") {
    stagePathspecs.push(rawArgs[++i] ?? "");
  } else if (arg.startsWith("--stage=")) {
    stagePathspecs.push(arg.slice("--stage=".length));
  } else if (arg === "--honor-staged") {
    // T-20261117-015 (v1.51.0): hunk-adjudicated staging opt-in — see the honor-set
    // derivation below and design §2. Repeatable; also settable via SYNC_HONOR_STAGED.
    honorStagedArgs.push(rawArgs[++i] ?? "");
  } else if (arg.startsWith("--honor-staged=")) {
    honorStagedArgs.push(arg.slice("--honor-staged=".length));
  } else {
    msgArgs.push(arg);
  }
}

// T-20261117-015 (v1.51.0, design docs/designs/2026-11-18-dev-sync-hunk-staging-design.md
// §2): the honor set — paths whose PRE-STAGED index blob is authoritative for this
// commit. Flag form is repeatable (`--honor-staged <path>`); env form is a
// comma-separated list (`SYNC_HONOR_STAGED=a,b`). Validation (ghost opt-in, soak
// contradiction) happens at step 6.5 where the cached diff is available; the set
// itself is consumed by the promotion sweep's exclusion below.
const honorSet = new Set<string>();
for (const raw of [process.env.SYNC_HONOR_STAGED ?? "", ...honorStagedArgs]) {
  for (const p of raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean))
    honorSet.add(p);
}
if (honorSet.size > 0) {
  console.log(
    `${CYAN}ℹ️  honor-staged: ${honorSet.size} path(s) with pre-staged index authority (step 6.5 preserves the staged blob; T-20261117-015)${RESET}`,
  );
  for (const p of [...honorSet].sort()) console.log(`${DIM}   ${p}${RESET}`);
}
// T-20261114-006: split into subject + preserved body. `msg` stays the one-line subject
// (safe for git -m / gh --title; feeds memory header, slug, step 6.9, PR title); the body
// is committed as a second -m paragraph.
const { subject: msgSubject, body: msgBody } = splitCommitMessage(msgArgs.join(" ") || "chore: update");
let msg = msgSubject;

// O-1 (design 2026-11-16): a Co-Authored-By / Signed-off-by token joined onto the subject
// (trailer passed as a separate argument) would ship a mangled subject — hard-fail with
// the copy-safe form. This is NOT a trailer convention, only a malformed-subject guard.
{
  const trailerKey = findTrailerInSubject(msg);
  if (trailerKey && import.meta.main) {
    console.error(`\x1b[31m✗ dev-sync: a ${trailerKey} trailer was joined onto the commit subject.\x1b[0m`);
    console.error(`  Pass the message as ONE argument with an embedded blank line before the trailer:`);
    console.error(`    bun scripts/dev-sync.ts $'feat: your subject\\n\\n${trailerKey}: Name <email>'`);
    process.exit(1);
  }
}

// T-20261024-001: a flag leaked into the message position (swapped argument
// order, e.g. `dev-sync "--body-file <path>" <message>`) silently becomes the
// commit message AND skips body-file handling — the co-design PR #47 failure.
// Hard-fail with the copy-safe invocation instead of shipping a mangled PR.
if (/^--/.test(msg) || msgArgs.some((a) => a.startsWith("--body-file"))) {
  console.error(`\x1b[31m✗ dev-sync: the message position contains a flag: "${msg.slice(0, 60)}"\x1b[0m`);
  console.error(`  A --body-file token reached the message slot — the argument order is swapped.`);
  console.error(`  Copy-safe invocation:`);
  console.error(`    bun scripts/dev-sync.ts --body-file <path> "chore: your message"`);
  process.exit(1);
}

// ── No-op early exit (T-20261026-009, finding #33) ───────────────────────────
// A re-run with a fully clean tree (nothing staged, no working-tree changes, no
// untracked files) has nothing to sync: it used to walk the entire pipeline —
// composing "chore: workspace sync (0 files)", appending a junk session summary
// to the memory log — and only died at the commit step. Exit 0 with a clear
// no-op message before any heavy step. --conclude-merge is exempt: it concludes
// an in-progress conflicted merge and must keep its own semantics.
if (import.meta.main && !concludeMerge) {
  const noopRes = await $`git status --porcelain=v1 -z -uall`.quiet().nothrow();
  if (noopRes.exitCode === 0 && noopRes.stdout.toString().length === 0) {
    console.log(
      `${CYAN}ℹ️  dev-sync: nothing to sync — no staged changes and no working-tree changes. Pipeline not run.${RESET}`,
    );
    process.exit(0);
  }
}

// T-20261114-007: `--stage <path|glob>` — stage the intended edits before anything reads the
// index, so they count as operator-staged in step 1, S0 and step 6.5. A pathspec that matches
// nothing is a hard error (same shape as the ghost-path rule at step 6.5).
if (import.meta.main && stagePathspecs.length > 0) {
  for (const spec of stagePathspecs) {
    const addRes = spec ? await $`git add -- ${spec}`.quiet().nothrow() : { exitCode: 1 };
    if (addRes.exitCode !== 0) {
      console.error(
        `\x1b[31m✗ dev-sync: --stage "${spec}" matched nothing (or git add failed) — nothing staged.\x1b[0m`,
      );
      process.exit(1);
    }
  }
}

// Step 1 (U-20261008-001): weak messages — the no-arg fallback "chore: update" and
// the bare "chore: upgrade template to X" shape — are replaced by a descriptive
// conventional-commit summary derived from the task-staged change set. Snapshot the
// staged set here: within this process nothing stages between this point and the
// step 6.5 snapshot, so this IS the task-staged set *for the early composition* —
// the language gate, the memory-log summary, and the branch slug. It is NOT
// guaranteed to equal the commit contents: delivery/closeout caller classes present
// an empty index here and stage via step 6.5, so step 6.9 re-derives the
// commit-time message from the final staged set (T-20261028-012, spec
// docs/designs/2026-10-28-dev-sync-staged-count-design.md). Composition is pure
// (helpers/commit-message.ts) and its output is English by construction, so the
// language gate below still applies unchanged to caller-supplied text.
const originalMsg = msg; // T-20261028-012: caller message retained for the step-6.9 re-derivation.
// T-20261114-007: the start-of-run index (null = unreadable). The empty-index guard at S0 keys
// on THIS, not on step 6.5's taskStaged, which includes pipeline-made `git add` (CHANGELOG, agent bump).
let agentStagedAtStart: string[] | null = null;
if (import.meta.main) {
  try {
    const earlyStagedRes = await $`git diff --cached --name-only -z`.quiet().nothrow();
    if (earlyStagedRes.exitCode === 0) {
      const stagedPaths = earlyStagedRes.stdout.toString().split("\0").filter(Boolean);
      agentStagedAtStart = stagedPaths;
      msg = composeCommitMessage(msg, stagedPaths);
    }
  } catch (e) {
    console.error(`[dev-sync] commit-message derivation skipped: ${e}`);
  }
}

// Language gate — commit messages / PR titles must be English (CONSTITUTION.md §3).
// Runs before any git mutation so a non-English message never reaches a commit or PR
// (previously this was only checked late, inside gen-pr-body.ts, and its failure was
// silently swallowed by the PR-creation fallback below). Shared detector also catches
// Japanese/Chinese, not just Korean — see scripts/lib/language-guard.ts.
if (hasNonEnglish(msg) || hasNonEnglish(msgBody)) {
  console.log(
    `${RED}❌ Commit message / PR title must be written in English (${fs.existsSync("CONSTITUTION.md") ? "CONSTITUTION.md §3" : "docs/context.md §3"}).${RESET}`,
  );
  console.log(`${YELLOW}   Translate the message and re-run: /sync "<english message>"${RESET}`);
  if (import.meta.main) {
    process.exit(1);
  }
}

// PR body language gate (T-20261219-001) — validate an agent-written --body-file
// BEFORE step 2 writes the memory session block and before commit/push. The late
// guard at step 7 stays as defense in depth; failing only there leaves a pushed
// branch without a PR and re-running duplicates the session block.
if (bodyFilePath && fs.existsSync(bodyFilePath)) {
  const earlyBody = fs.readFileSync(bodyFilePath, "utf-8").trim();
  if (earlyBody && hasNonEnglish(earlyBody)) {
    console.log(
      `${RED}❌ Agent-written PR body must be written in English (${fs.existsSync("CONSTITUTION.md") ? "CONSTITUTION.md §3" : "docs/context.md §3"}).${RESET}`,
    );
    console.log(`${YELLOW}   Translate the body and re-run: /sync "<english message>"${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
}

// ── Pre-flight main-drift detection (ADR-0081 / T-20260918-002) ──────────────
// CONSTITUTION §3.3: dev-sync touches shared pipeline files on every commit, so
// a branch opened against a stale main conflicts by default. Detect the drift
// BEFORE an hour of pipeline work: fetch origin/main and, when it has advanced
// past HEAD's merge-base, warn loudly — naming which of the shared pipeline
// files changed on the main side. --require-current-main escalates to an abort.
// Offline / no-remote contexts skip the check silently (best-effort fetch).
// Shared-file taxonomy + filtering live in scripts/helpers/merge-state.ts
// (import-safe, unit-tested); this block is the git I/O + reporting only.
if (import.meta.main) {
  const fetchRes = await $`git fetch origin main`.quiet().nothrow();
  if (fetchRes.exitCode !== 0) {
    console.log(`${CYAN}ℹ️  main-drift check skipped (could not fetch origin/main)${RESET}`);
  } else {
    const baseRes = await $`git merge-base HEAD origin/main`.quiet().nothrow();
    if (baseRes.exitCode === 0) {
      const mergeBase = baseRes.stdout.toString().trim();
      const countRes = await $`git rev-list --count ${mergeBase}..origin/main`.quiet().nothrow();
      const ahead = parseInt(countRes.stdout.toString().trim() || "0", 10);
      if (ahead > 0) {
        const changedRes = await $`git diff --name-only ${mergeBase} origin/main`.quiet().nothrow();
        const changedOnMain = changedRes.stdout
          .toString()
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean);
        const shared = sharedPipelineFilesChanged(changedOnMain);
        const sharedNote =
          shared.length > 0
            ? `Shared pipeline files changed on main: ${shared.join(", ")}`
            : "No shared pipeline files changed on main (conflict risk lower)";
        console.log(
          `${YELLOW}⚠️  main-drift: origin/main is ${ahead} commit(s) ahead of this branch's merge-base.${RESET}`,
        );
        console.log(`${YELLOW}   ${sharedNote}${RESET}`);
        console.log(
          `${YELLOW}   Merging main into this branch NOW (while conflicts are small) is cheaper than at PR merge time. See CONSTITUTION §3.3 and ADR-0081.${RESET}`,
        );
        if (requireCurrentMain) {
          console.log(
            `${RED}❌ --require-current-main: integrate origin/main (git merge origin/main) and re-run /sync.${RESET}`,
          );
          if (import.meta.main) {
            process.exit(1);
          }
        }
      }
    }
  }
}

// ── Pre-flight working-tree snapshot (S0) ─────────────────────────────────────
// Captures the agent-made working-tree state BEFORE any pipeline step mutates
// files (memory session entry, propagation, manifests, ...). Step 6 re-snapshots
// (S1); S1∖S0 is then the pipeline's own output — the only generated files that
// may join the commit without explicit task staging.
// Design: docs/designs/2026-09-12-dev-sync-scoped-staging-design.md
let s0Paths = new Set<string>();
let snapshotFailed = false;
try {
  const s0Res = await $`git status --porcelain=v1 -z -uall`.quiet().nothrow();
  if (s0Res.exitCode !== 0) throw new Error(s0Res.stderr.toString());
  s0Paths = parseStatusPorcelain(s0Res.stdout.toString());
} catch {
  // WARN mode fails open (empty S0 ⇒ every S1 change classifies as pipeline
  // output — today's behavior). Scoped mode must not misclassify agent files
  // as generated, so it aborts at step 6 via snapshotFailed.
  snapshotFailed = true;
}

// ── Empty-index guard (T-20261114-007, design 2026-11-16 §1.2) ───────────────
// Scoped staging with NOTHING staged at start but tracked edits in the tree is the
// "forgot git add" failure (PRs #2009/#2010/#2025): the run would otherwise ship a plausible
// "workspace sync" PR WITHOUT the intended edits. Fires here — before any pipeline write —
// so a re-run starts from the same tree. Exempt: sweep mode, --conclude-merge,
// --allow-generated-only; untracked-only trees pass (WARN at step 6.5).
if (
  import.meta.main &&
  scopedStaging &&
  !concludeMerge &&
  !allowGeneratedOnly &&
  !snapshotFailed &&
  agentStagedAtStart !== null &&
  agentStagedAtStart.length === 0
) {
  const s0Raw = await $`git status --porcelain=v1 -z -uall`.quiet().nothrow();
  const trackedDirty = s0Raw.exitCode === 0 ? parseTrackedWorktreeChanges(s0Raw.stdout.toString()) : [];
  if (trackedDirty.length > 0) {
    console.error(
      `${RED}❌ dev-sync: nothing is staged, but ${trackedDirty.length} tracked file(s) have working-tree changes — scoped staging would ship a PR WITHOUT them:${RESET}`,
    );
    trackedDirty.slice(0, 20).forEach((f) => console.error(`   ${f}`));
    if (trackedDirty.length > 20) console.error(`   ... and ${trackedDirty.length - 20} more`);
    console.error(`${YELLOW}   Nothing was written. Re-run after one of:${RESET}`);
    console.error(`${YELLOW}     git add <paths>                       (stage the intended edits)${RESET}`);
    console.error(`${YELLOW}     dev-sync --stage <path|glob> ...      (stage them via dev-sync)${RESET}`);
    console.error(`${YELLOW}     dev-sync --allow-generated-only ...   (intended generated-only run)${RESET}`);
    process.exit(1);
  }
}

// U-20261107-003 (v1.43.0): per-path content capture for the dirty set —
// step 6.5's classifier needs the S0 bytes to detect that a dirty-at-S0
// file was MUTATED by the pipeline this run (a path-only diff reads such a
// file as residual even when step 3.85/4.7 regenerated it). utf-8 reads are
// deterministic per content, so the S0/S1 comparison stays exact; absent
// files (staged deletions) record undefined.
const s0Content = new Map<string, string>();
for (const p of s0Paths) {
  try {
    s0Content.set(p, fs.readFileSync(p, "utf-8"));
  } catch {
    /* absent at S0 */
  }
}

// Pre-flight Link Validation Gate — ensures markdown documentation links resolve.
try {
  const { exitCode } = await $`bun scripts/validate-docs-links.ts`.nothrow();
  if (exitCode !== 0) {
    console.error(`${RED}❌ Documentation link validation failed.${RESET}`);
    console.error(`${YELLOW}   Fix broken markdown links before syncing.${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
} catch (err) {
  console.error(`[dev-sync] Link validation check warning: ${err}`);
}

// ── Session-block branch-marker helpers (T-20261207-017, spec
// docs/designs/2026-12-07-devsync-branch-aware-memory-arms-design.md D1) ──────
// The two memory arms that EDIT an existing block — step 2's legacy
// same-subject skip and step 6.9's summary-header rewrite — used to address a
// block by its text alone. Two branches can land the same derived subject
// ("chore: workspace sync (N files)") on one day, and text-only addressing then
// resolves to the FIRST block in file order: measured on PR #2463, step 6.9
// rewrote pr/20261207-exec-closure-merge-gate's landed block (11 -> 12 files)
// and step 2's skip then suppressed the current branch's own block. A block's
// identity is its marker line, so both arms resolve the owner branch first and
// act only on a block whose marker equals this run's ref. A markerless (legacy)
// block, or an unresolved ref, is INDETERMINATE — both arms skip the edit.
const SESSION_MARKER_RE = /^<!-- dev-sync:session branch=(.+?) -->$/;

interface SessionSummaryHit {
  /** 0-based index of the block's '## Session Summary' line in content.split("\n"). */
  lineIndex: number;
  /** Owner branch from the marker line immediately before the heading, or null (unmarked). */
  branch: string | null;
}

/**
 * Every block whose summary line is exactly `subject`, with its owner branch.
 * Strict marker adjacency: only the line immediately preceding the heading is
 * consulted (the shape the step-2 writer emits), so a marker elsewhere in the
 * file cannot claim a block. A multi-line subject matches nothing — no hits
 * means no edit, the fail-closed direction.
 */
function findSessionSummaryHits(content: string, subject: string): SessionSummaryHit[] {
  const target = subject.trim();
  const lines = content.split("\n");
  const hits: SessionSummaryHit[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if ((lines[i] ?? "").replace(/\r$/, "").trim() !== "## Session Summary") continue;
    if ((lines[i + 1] ?? "").replace(/\r$/, "").trim() !== target) continue;
    const prev = (lines[i - 1] ?? "").replace(/\r$/, "").trim();
    const marker = SESSION_MARKER_RE.exec(prev);
    hits.push({ lineIndex: i, branch: marker ? (marker[1] ?? null) : null });
  }
  return hits;
}

/** Owner list for a skip log line — names every branch that could have owned the match. */
function describeSessionHitOwners(hits: SessionSummaryHit[]): string {
  return hits.map((h) => (h.branch === null ? "<no branch marker>" : `branch '${h.branch}'`)).join(", ");
}

/** One block's text from its `## Session Summary` heading to the next `---`
 *  separator (exclusive) or EOF — the identity used to decide whether a
 *  markerless block already exists on the merge base. */
function sessionBlockSlice(content: string, headingLineIndex: number): string {
  const lines = content.split("\n");
  const out: string[] = [];
  for (let i = headingLineIndex; i < lines.length; i++) {
    if (i > headingLineIndex && (lines[i] ?? "").replace(/\r$/, "").trim() === "---") break;
    out.push(lines[i] ?? "");
  }
  return out.join("\n").trim();
}

// Use local calendar date, not toISOString() (which is UTC) — on hosts west of
// UTC, a run in the evening local time would otherwise land on the *next* UTC
// day, and a run just after local midnight could still resolve to the
// *previous* UTC day, misfiling (or duplicating) the memlog entry.
const dateObj = new Date();
const date = [
  dateObj.getFullYear(),
  String(dateObj.getMonth() + 1).padStart(2, "0"),
  String(dateObj.getDate()).padStart(2, "0"),
].join("-"); // yyyy-MM-dd (local)

if (!fs.existsSync("memory")) fs.mkdirSync("memory");

let gitStatus = "";
try {
  const { stdout } = await $`git status --short`.quiet().nothrow();
  gitStatus = stdout.toString().trim();
} catch (err) {
  console.error(`[dev-sync] Error: ${err}`);
}

let fileLines = "- N/A";
if (gitStatus) {
  // T-20261129-025 (spec docs/designs/2026-11-29-session-block-preexisting-exclusion-design.md):
  // the session block records THIS session's footprint, not the whole tree's dirt.
  // Exclude paths already dirty at run start (S0) that the agent did NOT stage as
  // task work — untracked leftovers of earlier sessions and unstaged residue
  // predate the session. Staged task work (agentStagedAtStart) and anything that
  // became dirty after S0 stay listed. Fail-open: unreadable S0 (snapshotFailed)
  // or unreadable index (agentStagedAtStart === null) ⇒ empty exclusion ⇒ the
  // pre-1.57.0 list-everything behavior. A fully-excluded run degrades to the
  // "- N/A" default below — correct for a no-tree-change run.
  const preExisting = new Set<string>();
  if (!snapshotFailed && agentStagedAtStart !== null) {
    for (const p of s0Paths) preExisting.add(p);
    for (const p of agentStagedAtStart) preExisting.delete(p);
  }
  const kept = gitStatus
    .split("\n")
    .filter(Boolean)
    .map((line) => line.replace(/^.{2}\s+/, "").trim())
    .filter((f) => !preExisting.has(f));
  if (kept.length > 0) {
    fileLines = kept.map((f) => `- \`${f}\` — modified`).join("\n");
  }
}

let separator = "";
const memoryFile = path.join("memory", `${date}.md`);
if (fs.existsSync(memoryFile)) {
  // U-20261209-001 (design docs/designs/2026-12-09-memory-fused-block-fixpoint-design.md):
  // the append below must emit EXACTLY ONE `---` boundary before this run's
  // block. The former `existsSync` test alone was wrong in two reachable
  // states: an existing but EMPTY day log got a LEADING separator (blocks ===
  // separators + 1 is violated — Arm B `malformed-result`), and a log already
  // ending on a dangling separator got a second one (empty segment, same
  // finding). Neither is repaired by `--fix-structure` (no fused heading), so
  // both wedged /sync. Derive the separator from the bytes on disk instead.
  const existingAtAppend = fs.readFileSync(memoryFile, "utf-8");
  if (existingAtAppend.trim() !== "") {
    // An existing trailing separator already delimits the new block; anything
    // else needs one appended before it.
    separator = endsWithBlockSeparator(existingAtAppend) ? "\n" : "\n---\n\n";
  }
}

/** True when the last non-blank line of `content` is a `---` block separator
 * (the boundary an append must not duplicate). */
function endsWithBlockSeparator(content: string): boolean {
  const lines = content.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = (lines[i] ?? "").replace(/\r$/, "");
    if (line.trim() === "") continue;
    return line.trim() === "---";
  }
  return false;
}

/**
 * The day log's content on the merge base (`origin/main`) or, when no base
 * resolves, at HEAD. Empty when neither carries the file. Used by step 2's
 * rich-block adoption (U-20261208-001): a markerless block that already exists
 * on the base is LANDED history and must stay byte-identical; only a block that
 * exists solely in this working tree/branch is this session's own draft.
 */
async function landedMemoryContent(file: string): Promise<string> {
  const refs: string[] = [];
  try {
    const base = await $`git merge-base HEAD origin/main`.quiet().nothrow();
    const baseRef = base.exitCode === 0 ? base.stdout.toString().trim() : "";
    if (baseRef) refs.push(baseRef);
  } catch {
    // Offline / no remote: fall back to HEAD below.
  }
  refs.push("HEAD");
  // git pathspecs are always POSIX — a Windows `path.join` separator would make
  // `git show HEAD:memory\2026-...md` miss and read as "not landed" (B-T7b).
  const gitPath = file.replace(/\\/g, "/");
  for (const ref of refs) {
    try {
      const spec = `${ref}:${gitPath}`;
      const shown = await $`git show ${spec}`.quiet().nothrow();
      if (shown.exitCode === 0) return shown.stdout.toString();
    } catch {
      // Unreadable ref: try the next one.
    }
  }
  return "";
}

/**
 * The day log on the MERGE BASE with `origin/main` — the history any PR diff
 * shows as pre-existing. Used by step 2's replace path (U-20261209-001): a
 * same-branch block that is already on the base branch must never be rewritten
 * in place, because the rewrite permanently deletes the record of an earlier
 * landed sync AND the merge-base diff would carry that deletion (merge-gate
 * holds a same-branch block replacement for exactly this reason). Live:
 * co-security commit 88c2b30 replaced the landed `branch=main` block for
 * `docs(reports): commit the ARTEX sidecar configuration audit`, which step
 * 3.88 Arm A then reported as a dropped block.
 *
 * Deliberately NOT resolved through HEAD: a block committed only on THIS branch
 * (the same PR re-synced after a gate fix, or a `--conclude-merge` run) is this
 * PR's own artifact, and replacing it keeps the diff purely additive — the O-4
 * one-block-per-branch-per-day dedupe still applies to it. Empty when no merge
 * base resolves (offline / no remote): the replace proceeds exactly as before.
 */
async function mergeBaseMemoryContent(file: string): Promise<string> {
  try {
    const base = await $`git merge-base HEAD origin/main`.quiet().nothrow();
    const baseRef = base.exitCode === 0 ? base.stdout.toString().trim() : "";
    if (!baseRef) return "";
    const gitPath = file.replace(/\\/g, "/");
    const shown = await $`git show ${baseRef}:${gitPath}`.quiet().nothrow();
    return shown.exitCode === 0 ? shown.stdout.toString() : "";
  } catch {
    return "";
  }
}

/** True when a `---` block boundary already precedes `offset` in `content`
 * (the last non-blank line before it is a separator, or the match starts the
 * file). An orphaned marker — a marker left directly above a separator by the
 * pre-1.1.0 `--fix-structure` boundary — has NO boundary before it, so the
 * replacement block must open with its own separator or it fuses with the
 * preceding block (U-20261209-001 re-fusion). */
function hasBlockBoundaryBefore(content: string, offset: number): boolean {
  const before = content.slice(0, offset).split("\n");
  for (let i = before.length - 1; i >= 0; i--) {
    const line = (before[i] ?? "").replace(/\r$/, "").trim();
    if (line === "") continue;
    return line === "---";
  }
  return true; // the match starts the file — nothing to separate from
}

// Session-evidence skeleton (skill review loop) — shared by the append and the B2
// replace paths (docs/designs/2026-09-06-skill-session-review-design.md).
const SKILLS_USED_SKELETON = `
## Skills Used
<!-- Optional session evidence for the skill review loop
     (docs/designs/2026-09-06-skill-session-review-design.md). Edit this entry
     into memory/YYYY-MM-DD.md while the session is still open — one block per
     skill actually loaded this session:
- skill: <skill-name>
  usage: primary | supporting
  outcome: completed | partial | failed | abandoned
  observations:
    - "<what worked / what required manual workarounds>"
Remove this comment when filled. Unfilled sections are skipped by
skill-session-review.ts (WARN only on malformed entries).
-->
`;

// Planned PR branch name — shared by step 2's session-block marker and step 5's
// branch creation. On main/master the branch does not exist yet at step 2; the
// marker must still name the FINAL PR head branch (U-20261218-002).
function computePrBranchName(subject: string, now: Date = new Date()): string {
  let slug = subject
    .replace(/[^a-z0-9]/gi, "-")
    .replace(/-+/g, "-")
    .toLowerCase()
    .replace(/-$/, "");
  slug = slug.substring(0, Math.min(40, slug.length));
  const pad = (n: number) => n.toString().padStart(2, "0");
  const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `pr/${timestamp}-${slug}`;
}
let plannedPrBranch: string | null = null;

// B2 (dev-sync 1.50.0, design docs/designs/2026-11-17-root-machinery-batch-design.md §2.2,
// owner default O-4): session-block identity = ONE block per branch per day, carried by an
// explicit marker comment. The branch is resolved here (same symbolic-ref → rev-parse
// fallback as step 5) because the marker keys the replace-vs-append decision at step 2,
// before step 5 resolves its own copy. An empty branch (git failure / unborn HEAD edge)
// falls back to the legacy append path (no marker).
let detachedHead = false;
let sessionBranch = "";
try {
  const symbolicRes = await $`git symbolic-ref --short -q HEAD`.quiet().nothrow();
  if (symbolicRes.exitCode === 0) {
    sessionBranch = symbolicRes.stdout.toString().trim();
  } else {
    detachedHead = true;
    const abbrev = await $`git rev-parse --abbrev-ref HEAD`.quiet().nothrow();
    sessionBranch = abbrev.exitCode === 0 ? abbrev.stdout.toString().trim() : "";
  }
} catch (err) {
  console.error(`[dev-sync] Error: ${err}`);
}
// U-20261214-002: `rev-parse --abbrev-ref HEAD` prints the literal "HEAD" on a
// detached checkout. A marker keyed `branch=HEAD` writes a junk block into the
// day log and makes every detached run share one pseudo-branch key for the
// replace-vs-append decision. Use a real ref-like stable key instead —
// `detached-<short-sha>` — and fall back to no marker (legacy append path)
// when even the short sha cannot be resolved. The planned PR-branch block
// below replaces this pseudo-key when a branch will be created (v1.67.6).
if (sessionBranch === "HEAD" || sessionBranch === "") {
  detachedHead = true;
  try {
    const shortSha = await $`git rev-parse --short HEAD`.quiet().nothrow();
    const sha = shortSha.exitCode === 0 ? shortSha.stdout.toString().trim() : "";
    sessionBranch = sha !== "" ? `detached-${sha}` : "";
  } catch (err) {
    console.error(`[dev-sync] Error: ${err}`);
    sessionBranch = "";
  }
}
// When the sync starts on main/master, step 5 will create a pr/* branch. Name
// the session marker for that planned branch so the merge-gate append-only
// carve-out matches the PR head ref (U-20261218-002).
if (sessionBranch === "main" || sessionBranch === "master") {
  plannedPrBranch = computePrBranchName(msg);
  sessionBranch = plannedPrBranch;
}
// v1.67.6: a detached HEAD also gets a planned PR branch at step 5; name the
// session marker for that branch (not detached-<sha>) so the committed block
// matches the pushed PR head ref.
if (detachedHead) {
  plannedPrBranch = computePrBranchName(msg);
  sessionBranch = plannedPrBranch;
}
const sessionMarkerLine = sessionBranch ? `<!-- dev-sync:session branch=${sessionBranch} -->` : "";

// Idempotency / replace decision (B2): a marker for THIS branch makes the block
// replaceable per branch per day — a same-branch re-run REPLACES the marker-plus-block
// segment instead of appending a near-duplicate (the v1.32.0 check keyed on the exact
// commit subject, which misses whenever the derived subject differs between attempts —
// the normal case, since step 6.9 re-derives from the final staged set). A different
// branch's block is untouched. No marker (legacy blocks, other tools) → the legacy
// exact-subject skip, now marker-scoped (T-20261207-017): only a hit proven to be this
// branch's may suppress the append; anything else appends with a DIM line.
let alreadyLogged = false;
let adoptedRichBlock = false;
let existingMemory = "";
let hasMarkerForBranch = false;
if (fs.existsSync(memoryFile)) {
  existingMemory = fs.readFileSync(memoryFile, "utf-8");
  if (sessionMarkerLine && existingMemory.includes(sessionMarkerLine)) {
    hasMarkerForBranch = true;
  } else {
    // Legacy exact-subject skip (prevents duplicates when /sync is re-run on the
    // same day with an identical derived subject). T-20261207-017 D3: the skip
    // applies ONLY to a block whose marker proves it is this branch's — another
    // branch's same-subject block must never stand in for our own (the PR #2463
    // shape: the skip suppressed this branch's block while step 6.9 rewrote the
    // foreign one). Unreachable in practice today (a same-branch marker implies
    // hasMarkerForBranch above); kept as the intent guard.
    const hits = findSessionSummaryHits(existingMemory, msg);
    alreadyLogged = sessionBranch !== "" && hits.some((h) => h.branch === sessionBranch);
    if (!alreadyLogged && hits.length > 0) {
      const unmarked = hits.filter((h) => h.branch === null);
      // U-20261208-001 (upstream co-security #240/#247/#248): the legacy
      // exact-subject skip matched a hand-written ("rich") markerless block,
      // suppressed this run's marked append, and the PR landed a session block
      // without `<!-- dev-sync:session branch=... -->`. merge-gate then refused
      // the pipeline's own artifact (marker_mismatch), forcing every sync on the
      // project to bypass the gate. Adopt the block instead of skipping it: the
      // marker is emitted above its heading exactly as on the append path, so
      // the pipeline always satisfies its own contract. A block that already
      // exists on the merge base is LANDED history — it is left byte-identical
      // (claiming it would rewrite landed content, the shape the gate holds) and
      // this run appends its own marked block.
      let adopted: SessionSummaryHit | undefined;
      if (sessionBranch !== "" && unmarked.length > 0) {
        const landed = await landedMemoryContent(memoryFile);
        const candidates = unmarked.filter((h) => !landed.includes(sessionBlockSlice(existingMemory, h.lineIndex)));
        adopted = candidates[0];
        if (adopted !== undefined) {
          const lines = existingMemory.split("\n");
          lines.splice(adopted.lineIndex, 0, sessionMarkerLine);
          fs.writeFileSync(memoryFile, lines.join("\n"), "utf8");
          existingMemory = fs.readFileSync(memoryFile, "utf-8");
          alreadyLogged = true;
          adoptedRichBlock = true;
          console.log(
            `${CYAN}ℹ️  session summary: adopted this session's markerless block for branch '${sessionBranch}' — marker line inserted above its '## Session Summary' heading (U-20261208-001: the pipeline's own block carries its marker on every path)${RESET}`,
          );
          if (candidates.length > 1) {
            console.log(
              `${YELLOW}⚠️  session summary: ${candidates.length - 1} further markerless same-subject block(s) left untouched — review the day log${RESET}`,
            );
          }
        }
      }
      if (adopted === undefined) {
        console.log(
          `${DIM}   session summary: legacy same-subject skip NOT applied — the block carrying this subject belongs to ${describeSessionHitOwners(hits)} (this run is on branch '${sessionBranch || "<unresolved>"}'); appending this branch's own block instead${RESET}`,
        );
      }
    }
  }
}

let sessionBlockReplaced = false;
if (hasMarkerForBranch) {
  // T-20261118-003 owed-set sparing (dev-sync 1.52.0 — design
  // docs/designs/2026-11-18-memory-gate-step2-deadlock-design.md §3.2): a
  // restored gate-owed block carries the SAME branch marker as this session's
  // stale draft, so the replace below used to re-collapse it before step 3.88
  // could credit the repair — the restore-then-re-collapse FATAL loop on
  // branch=main sessions. The replace path therefore consults the gate's
  // current debt inventory (owedBlocks — the same bounded sweep and
  // parent-labeled droppedBlocks rules step 3.88 tiers on; computed ONLY here,
  // the append path never destroys content) and spares owed segments
  // verbatim; only NON-owed segments are replaced or collapsed. Tier-agnostic
  // by design (fail-safe failure direction: content preserved), which also
  // keeps this step free of GATE_3_88_ACTIVATED_AT — declared after step 2 in
  // this top-level-await script and would TDZ if referenced earlier.
  // T-20261129-024: maxCommits is the sweep's LOUD hard safety valve (not a
  // window cap — see memory-union-verify v1.9.0); sized above any plausible
  // 7-day flood so it never fires in practice. 20 silently evicted interior
  // redo merges from the sweep (694bc44d at position 49 of 129 on 2026-11-29).
  const owed = owedBlocks({ sinceDays: 7, maxCommits: 500 });
  const segmentSource = `<!-- dev-sync:session branch=${sessionBranch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} -->[\\s\\S]*?(?=\\n---\\n|$)`;
  // A same-branch segment parses to exactly one block (no internal '\n---\n';
  // the leading marker comment is not a '## ' line). A segment is owed iff it
  // satisfies droppedBlocks.matchesHead's rules against any owed block:
  // exact trimmed text, or heading+firstLine for headed blocks.
  const isOwedSegment = (segment: string): boolean => {
    const parsed = parseBlocks(segment);
    if (parsed.length !== 1) return false;
    const seg = parsed[0]!;
    return owed.some(
      (o) =>
        o.block.text === seg.text ||
        (o.block.heading !== "" && o.block.heading === seg.heading && o.block.firstLine === seg.firstLine),
    );
  };
  const segments = existingMemory.match(new RegExp(segmentSource, "g")) ?? [];
  // T-20261207-017 D4 — FUSED-ADJACENCY GUARD. The segment ends at the next
  // '\n---\n' or EOF, so a day log where another branch's marker follows this
  // branch's block with NO separator between them (the shape a merge that
  // concatenates two EOF appends produces — observed live on PR #2470, where
  // the replace below swallowed pr/20261207-t014-ticket-close's block) yields a
  // segment carrying TWO markers. Such a segment is not provably this branch's:
  // it is left verbatim (never replaced, never collapsed) and reported, and the
  // run falls through to the append path. The structural defect itself is the
  // gate's to report and `verify-memory.ts --fix-structure`'s to repair.
  const isFusedSegment = (segment: string): boolean =>
    (segment.match(/<!-- dev-sync:session branch=/g) ?? []).length > 1;
  const fusedWarning = (count: number): string =>
    `${YELLOW}   session summary: WARN — ${count} block segment(s) for branch '${sessionBranch}' fuse another branch's marker (no '---' separator between them); left verbatim rather than replace a segment that is not provably this branch's. Run: bun scripts/verify-memory.ts --fix-structure${RESET}`;
  // U-20261209-001 — LANDED-HISTORY GUARD. A same-branch segment whose block is
  // already on the MERGE BASE (origin/main) is history every PR diff shows as
  // pre-existing: rewriting it in place deletes the record of an earlier landed
  // sync AND turns the diff into a removal, which merge-gate holds for a human.
  // Live: co-security 88c2b30 replaced the landed `branch=main` block for
  // `docs(reports): commit the ARTEX sidecar configuration audit`; step 3.88
  // Arm A flagged the loss and the operator had to restore it out of band.
  // Spared verbatim; when every same-branch segment is landed the run appends
  // its own block instead. A block committed only on THIS branch is this PR's
  // own artifact and is still replaced (the diff stays additive).
  const baseAtMergeBase = await mergeBaseMemoryContent(memoryFile);
  const isLandedSegment = (segment: string): boolean => {
    const parsed = parseBlocks(segment);
    if (parsed.length !== 1) return false;
    const seg = parsed[0]!;
    return seg.text !== "" && baseAtMergeBase.includes(seg.text);
  };
  const replaceTarget = segments.find((s) => !isOwedSegment(s) && !isFusedSegment(s) && !isLandedSegment(s));

  if (replaceTarget !== undefined) {
    // Session-evidence section (`## Skills Used`, skill review loop): the section
    // belongs to the branch/day session, not to a single run — when replacing this
    // branch's block, carry the old block's section forward VERBATIM (filled or
    // skeleton) so session evidence filled between runs survives the replace.
    // Keyed on the segment actually being replaced (the first NON-owed segment) —
    // a spared owed segment's section must not leak into the fresh block. Only
    // when the replaced block has none does the skeleton gate below decide (other
    // tools' sections elsewhere in the file are left alone).
    const oldSkillsMatch = replaceTarget.match(/\n## Skills Used[\s\S]*$/);
    const skillsUsedSection = oldSkillsMatch
      ? oldSkillsMatch[0]
      : /^## Skills Used\s*$/m.test(existingMemory)
        ? ""
        : SKILLS_USED_SKELETON;
    const blockTemplate = `${sessionMarkerLine}
## Session Summary
${msg}

## Changes
${fileLines}

## Decisions
- None

## Open Issues
- None
${skillsUsedSection}`;
    // Replace every marker-plus-block segment for this branch: OWED and LANDED
    // segments return verbatim (spared — the gate still owes the first, the
    // second is committed history), the FIRST replaceable (draft) segment gets
    // the fresh block, any further such strays collapse — one fresh block per
    // branch per day for the drafts the O-4 dedupe actually targets. The
    // segment runs from the marker through the next `\n---\n` separator
    // boundary or EOF; a normally-placed separator stays in the file, so the
    // replacement carries no leading separator. U-20261209-001: when the
    // segment has NO boundary before it (an orphan marker left by the pre-1.1.0
    // `--fix-structure` split), the fresh block opens with its own separator —
    // a replacement must never fuse with the block above it.
    const markerBlockRe = new RegExp(segmentSource, "g");
    let replaced = 0;
    let collapsed = 0;
    let spared = 0;
    let sparedLanded = 0;
    let fusedLeft = 0;
    let freshGiven = false;
    let rewritten = existingMemory.replace(markerBlockRe, (match, offset: number) => {
      if (isOwedSegment(match)) {
        spared++;
        console.log(
          `${DIM}   session summary: spared union-gate-owed block for branch '${sessionBranch}' (step 3.88 debt — left verbatim)${RESET}`,
        );
        return match;
      }
      if (isLandedSegment(match)) {
        sparedLanded++;
        console.log(
          `${DIM}   session summary: spared LANDED block for branch '${sessionBranch}' (already on origin/main — the run appends its own block instead of rewriting landed history)${RESET}`,
        );
        return match;
      }
      if (isFusedSegment(match)) {
        fusedLeft++;
        console.log(fusedWarning(1));
        return match;
      }
      if (!freshGiven) {
        freshGiven = true;
        replaced++;
        return `${hasBlockBoundaryBefore(existingMemory, offset) ? "" : "\n---\n\n"}${blockTemplate}`;
      }
      collapsed++;
      return "";
    });
    if (collapsed > 0) {
      // A collapsed TAIL segment takes the block but leaves the `---` that
      // preceded it; a file ending on a bare separator violates Arm B's
      // blocks === separators + 1 invariant (malformed-result) and
      // `--fix-structure` cannot clear it. Drop the now-orphaned boundary.
      rewritten = rewritten.replace(/\n---\n[ \t]*\n*$/, "\n");
    }
    fs.writeFileSync(memoryFile, rewritten, "utf8");
    console.log(
      `${DIM}   session summary: replaced the dev-sync block for branch '${sessionBranch}' (replaced ${replaced} / collapsed ${collapsed} stray(s) / spared ${spared} union-owed / spared ${sparedLanded} landed / left ${fusedLeft} fused)${RESET}`,
    );
    sessionBlockReplaced = true;
  } else {
    // Every same-branch segment is gate-owed, fused or landed: no replacement
    // target — fall through to the append path below (fresh block appended; the
    // append path's `## Skills Used` rule applies). Nothing is destroyed.
    const fusedCount = segments.filter((s) => isFusedSegment(s)).length;
    if (fusedCount > 0) console.log(fusedWarning(fusedCount));
    console.log(
      `${DIM}   session summary: every same-branch block for '${sessionBranch}' is union-gate-owed, landed or fused — appending a fresh block (nothing replaced)${RESET}`,
    );
  }
}
if (sessionBlockReplaced) {
  // The replace path above wrote the rewritten day log — nothing further.
} else if (adoptedRichBlock) {
  // The rich-block adoption above already wrote the marker — nothing further.
} else if (alreadyLogged) {
  console.log(`${YELLOW}⚙ Session summary already logged for today — skipping append (idempotent).${RESET}`);
} else {
  // Session-evidence section (skill review loop): only append the skeleton
  // when the log doesn't already carry a `## Skills Used` section — the
  // agent is expected to fill it while the session is still open, BEFORE
  // /sync runs (skills/sync/SKILL.md).
  const skillsUsedSection = /^## Skills Used\s*$/m.test(
    fs.existsSync(memoryFile) ? fs.readFileSync(memoryFile, "utf-8") : "",
  )
    ? ""
    : SKILLS_USED_SKELETON;
  const template = `${separator}${sessionMarkerLine ? `${sessionMarkerLine}\n` : ""}## Session Summary
${msg}

## Changes
${fileLines}

## Decisions
- None

## Open Issues
- None
${skillsUsedSection}`;

  fs.appendFileSync(memoryFile, template, "utf8");
}

// 2. Update MEMORY.md index
try {
  await $`bun run scripts/sync-md.ts ${date} "${msg}"`;
} catch (e) {
  console.log(`${RED}❌ sync-md.ts failed: ${e}${RESET}`);
  if (import.meta.main) {
    process.exit(1);
  }
}

// 2.5 Generate scripts/README.md
const genReadmeTs = path.join("scripts", "generate-scripts-readme.ts");
if (fs.existsSync(genReadmeTs)) {
  try {
    await $`bun ${genReadmeTs}`;
  } catch (e) {
    console.log(`${RED}❌ generate-scripts-readme.ts failed: ${e}${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
}

// 2.6 Generate templates/common/scripts/SCRIPTS.md registry span (T-20260924-001)
const genMirrorTs = path.join("scripts", "generate-scripts-mirror.ts");
if (fs.existsSync(genMirrorTs)) {
  try {
    await $`bun ${genMirrorTs}`;
  } catch (e) {
    console.log(`${RED}❌ generate-scripts-mirror.ts failed: ${e}${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
}

// 3. Block if [Unreleased] section has no bullet items
if (fs.existsSync("CHANGELOG.md")) {
  const clCheck = fs.readFileSync("CHANGELOG.md", "utf-8");
  const match = /## \[Unreleased\]([\s\S]*?)(?=\n## |$)/.exec(clCheck);
  if (match) {
    const unreleasedSection = match[1];
    if (!/^\s*-\s+/m.test(unreleasedSection)) {
      console.log("");
      console.log(`${RED}❌ CHANGELOG.md [Unreleased] section has no entries.${RESET}`);
      console.log(`${YELLOW}   Run: /changelog 'type: description' to add an entry before syncing.${RESET}`);
      console.log("");
      if (import.meta.main) {
        process.exit(1);
      }
    }
  }
}

// 3b. CHANGELOG structural-duplicate gate (v1.35.0, U-20261028-013 — spec
//     docs/designs/2026-10-29-delivery-bookkeeping-engine-design.md §3.A4).
//     Blocking, matching step 3's precedent: duplicate `### <Category>` headings
//     within one release section, or more than one `[Unreleased]` section, are
//     structural defects that fragment the release history. Detection is pure
//     (helpers/changelog-duplicates.ts) and covers ALL `## [...]` sections.
//     v1.36.0 (T-20261031-003 — spec
//     docs/designs/2026-10-31-changelog-normalize-design.md §4): fail-then-heal —
//     findings first trigger the standalone normalizer (write mode), then the
//     file is re-staged and the detector re-run; zero findings after → the gate
//     proceeds. Findings remaining after normalization are a hard FAIL with the
//     raw findings. Zero findings never touch the file (no write, no diff).
if (fs.existsSync("CHANGELOG.md")) {
  const clDup = fs.readFileSync("CHANGELOG.md", "utf-8");
  const dupFindings = changelogGateFindings(clDup);
  if (dupFindings.length > 0) {
    console.log("");
    for (const f of dupFindings) {
      console.log(`${YELLOW}⚠️  CHANGELOG.md: ${f.message}${RESET}`);
    }
    const normalizer = path.join("scripts", "changelog-normalize.ts");
    if (fs.existsSync(normalizer)) {
      console.log(`${YELLOW}   Normalizing legacy structure (scripts/changelog-normalize.ts, write mode)...${RESET}`);
      let changelogHealed = false;
      try {
        await $`bun ${normalizer} CHANGELOG.md`;
        await $`git add CHANGELOG.md`;
        const clHealed = fs.readFileSync("CHANGELOG.md", "utf-8");
        const reFindings = changelogGateFindings(clHealed);
        if (reFindings.length === 0) {
          changelogHealed = true;
          console.log(
            `${GREEN}✅ CHANGELOG.md normalized (${dupFindings.length} finding(s) repaired) and re-staged — structural-duplicate gate now clean.${RESET}`,
          );
        }
      } catch {
        // normalization failed or exited nonzero — fall through to the FAIL below
      }
      if (!changelogHealed) {
        console.log("");
        console.log(`${RED}❌ CHANGELOG.md structural defects could not be normalized — gate FAIL.${RESET}`);
        console.log(`${YELLOW}   Repair the structure by hand (see findings above), or inspect the repair first:`);
        console.log(`${YELLOW}   bun scripts/changelog-normalize.ts --dry-run CHANGELOG.md${RESET}`);
        console.log("");
        if (import.meta.main) {
          process.exit(1);
        }
      }
    } else {
      // Normalizer not present (copy divergence) — v1.35.0 fail-only behavior.
      console.log(`${YELLOW}   Merge the duplicated structure above, then re-run /sync.${RESET}`);
      console.log("");
      if (import.meta.main) {
        process.exit(1);
      }
    }
  }
}

// 3.6 Warn about deprecated scripts
if (fs.existsSync(path.join("scripts", "SCRIPTS.md"))) {
  const content = fs.readFileSync(path.join("scripts", "SCRIPTS.md"), "utf-8");
  const lines = content.split("\n");
  let hasDeprecated = false;
  for (const line of lines) {
    if (/^\|.*\|.*deprecated/.test(line)) {
      if (!hasDeprecated) {
        console.log(`${YELLOW}⚠️  Deprecated scripts detected in SCRIPTS.md:${RESET}`);
        hasDeprecated = true;
      }
      const parts = line.split("|");
      if (parts.length >= 3) {
        console.log(`   - ${parts[1].trim()}`);
      }
    }
  }
  if (hasDeprecated) {
    console.log("   Consider removing or updating these scripts.");
    console.log("");
  }
}

// 3.7 L0/L1 script drift check (BLOCKING — T-20260912-009): the verify-scripts exit
// code used to be discarded behind .quiet().nothrow(), so template drift neither
// failed the pipeline nor printed. Output is intentionally visible (no .quiet()) so
// the drift table shows; same idiom as step 3.9 below.
const hasBun = (await $`bun --version`.quiet().nothrow()).exitCode === 0;
if (hasBun) {
  const verifyScripts = path.join("scripts", "verify-scripts.ts");
  if (fs.existsSync(verifyScripts)) {
    const driftRes = await $`bun ${verifyScripts} --check-drift`.nothrow();
    if (driftRes.exitCode !== 0) {
      console.error(`${RED}✗ Step 3.7: L0/L1 script drift detected (exit ${driftRes.exitCode})${RESET}`);
      console.error("  Fix: bun scripts/propagate-to-templates.ts --apply refreshes stale mirrors");
      console.error("  (then --check-drift to confirm only tolerated gemini-settings drift remains).");
      if (import.meta.main) process.exit(1);
    } else {
      console.log(`${GREEN}✓ L0/L1 script drift check passed${RESET}`);
    }
  }
}

// 3.85 VERSION_MANIFEST pre-convergence (T-20260926-021)
// audit.ts auto-activates the VERSION_MANIFEST reconciliation gate on EVERY
// invocation — including Step 3.9's `--spec-check --lifecycle-only` call — and
// that gate failed BLOCKING before Step 4.7 could regenerate the manifest
// whenever this sync bumped script versions (recurring manual
// regenerate-before-sync dance). Pre-regenerate here so 3.9's audit compares
// against a fresh manifest. Step 4.7 stays as the final convergence pass —
// both runs scan the same root-level inputs, so the second is a no-op.
const preGenManifestTs = path.join("scripts", "generate-version-manifest.ts");
if (fs.existsSync(preGenManifestTs)) {
  const preGenRes = await $`bun ${preGenManifestTs}`.quiet().nothrow();
  if (preGenRes.exitCode !== 0) {
    console.warn(
      `⚠️  Step 3.85: VERSION_MANIFEST pre-regeneration failed (exit ${preGenRes.exitCode}) — Step 3.9 will re-check`,
    );
  } else {
    console.log("📋 Step 3.85: VERSION_MANIFEST pre-converged for the 3.9 audit");
  }
}

// 3.86 Declared generator pre-convergence (v1.37.0, U-20261029-004 — spec
//     docs/designs/2026-10-31-variant-generators-design.md §4-§5). Joins the
//     regeneration step family: after final source edits, before the audit
//     gate. Runs every project-authored `scripts/<variant>/generators.json`
//     manifest (array-form spawn, argv[0]=bun, cwd pinned, no env fabrication;
//     outputs verified then staged as pipeline-generated files; failure = loud
//     `[generator:<name>]` FAIL with secret-scrubbed output, no partial
//     staging). Absent/empty manifest = documented no-op (zero behavior
//     change). The generator's --check form REMAINS the audit's drift gate —
//     this step regenerates; it does not weaken any gate.
const generatorRun = runDeclaredGenerators({ projectRoot: process.cwd() });
if (generatorRun.ran > 0) {
  console.log(
    `🛠️  Step 3.86: ${generatorRun.ran} declared generator(s) processed, ${generatorRun.staged.length} output(s) staged`,
  );
}
if (!generatorRun.ok) {
  console.error(
    `${RED}✗ Step 3.86: declared generator(s) FAILED — /sync aborted (see the [generator:<name>] rows above)${RESET}`,
  );
  console.error(
    "  Fix: run the failing generator by hand to inspect the full (unredacted) failure, then re-run /sync.",
  );
  if (import.meta.main) process.exit(1);
}

// 3.865 Fresh-worktree ticket-store bootstrap (PRE-FLIGHT — v1.61.0,
//     T-20261202-024, spec
//     docs/designs/2026-12-04-dev-sync-config-delta-classification-design.md
//     §3.2). Placed textually BEFORE 3.87 but explicitly OUTSIDE the
//     read-only/lock-free 3.x gate band: the 2026-11-29 AUTO-MIRROR RULING
//     (spec docs/designs/2026-11-29-ticket-store-root-resolution-design.md
//     §3.3) rejected IMPLICIT in-band mirroring — an implicit mirror would
//     mutate state and take pair locks inside a read-only band. This step is
//     that ruling's explicit, bounded counterpart: it reports as its own
//     step, and 3.87's detection and exit semantics below are untouched (the
//     gate keeps its single definition of the silent-loss signal).
//
//     Trigger (ALL three, evaluated cheap-first): memory/ exists →
//     `git worktree list --porcelain` classifies this cwd as a LINKED
//     worktree with an existing main checkout (repo-integrity v1.2.0
//     parseWorktreeList — the pure parser is unit-pinned; the spawn lives
//     here) → driftCheck (the SAME detector 3.87 uses, cwd-relative paths)
//     reports cited ids resolving NOWHERE under cwd (the fresh-worktree
//     silent-loss signal; a genuinely lost ticket also matches here, but the
//     absent-only mirror cannot mask it — 3.87 still FATALs it if the main
//     checkout lacks the ticket too). Remediation is ONLY
//     tryMirrorTicketStoreAbsentOnly(mainRoot, cwd) (helpers/ticket-store.ts
//     v1.22.0): apply + absent-only (copies only what the target lacks,
//     never overwrites) through the canonical source pair lock with a 1500ms
//     try-lock — lock occupation SKIPS with today's guidance (never wedges,
//     never waits); any non-lock failure fails THIS step, distinct from
//     3.87's verdict.
//
//     Toggle: docs/governance/dev-sync.json `{"bootstrap_ticket_store":
//     false}` disables the step (the documented owner escape for manual
//     mirroring); absent file or key defaults ON; an unreadable file warns
//     and stays ON (fail toward the default, never silently disabled). The
//     helper module is loaded through the same guarded dynamic import
//     ticket-drift uses (computed specifier: ticket-store.ts is L0-only and
//     absent from delivered L1 trees — where the concern cannot arise anyway,
//     because the store resolver is absent there too and driftCheck reports
//     nothing to seed).
//
//     Transcript contract: silent on the main checkout and whenever the
//     worktree probe cannot classify this cwd (the common path adds zero
//     lines and at most one cheap git read); exactly one line per run in a
//     linked worktree — disabled / no-seeding-needed / seeded / lock-skip /
//     failed, each naming the step.
if (fs.existsSync(path.join("memory"))) {
  let wtInfo: WorktreeCheckoutInfo | null = null;
  try {
    const wtRes = await $`git worktree list --porcelain`.quiet().nothrow();
    if (wtRes.exitCode === 0) {
      wtInfo = parseWorktreeList(wtRes.stdout.toString(), fs.realpathSync(process.cwd()));
    }
  } catch {
    wtInfo = null; // no classifiable worktree list → the main-checkout no-op
  }
  if (wtInfo !== null && wtInfo.kind !== "main" && wtInfo.kind !== "outside") {
    const togglePath = path.join(expectedRoot, "docs", "governance", "dev-sync.json");
    let bootstrapEnabled = true;
    if (fs.existsSync(togglePath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(togglePath, "utf-8")) as Record<string, unknown>;
        if (raw.bootstrap_ticket_store === false) bootstrapEnabled = false;
      } catch (err) {
        console.warn(
          `${YELLOW}⚠️  Step 3.865: unreadable workspace config docs/governance/dev-sync.json (${String(err)}) — bootstrap_ticket_store stays ON (default)${RESET}`,
        );
      }
    }
    if (!bootstrapEnabled) {
      console.log(
        `${CYAN}ℹ️  Step 3.865: fresh-worktree ticket-store bootstrap disabled by workspace config (bootstrap_ticket_store: false) — step 3.87 remains the authority${RESET}`,
      );
    } else if (wtInfo.kind === "linked" && wtInfo.mainRoot !== null && fs.existsSync(wtInfo.mainRoot)) {
      const preDrift = await driftCheck({
        memoryDir: path.join("memory"),
        serviceDir: path.join("tickets"),
        governanceDir: path.join("tickets", "governance"),
      });
      if (preDrift.unresolved.length === 0) {
        console.log(
          `${GREEN}✓ Step 3.865: linked worktree — every cited ticket id resolves under this checkout; no seeding needed${RESET}`,
        );
      } else {
        type TryMirrorFn = (sourceRoot: string, targetRoot: string, opts?: { timeoutMs?: number }) => TryMirrorResult;
        let mirror: TryMirrorFn | null = null;
        try {
          const storeSpecifier = "./helpers/ticket-store.ts";
          const mod = (await import(storeSpecifier)) as { tryMirrorTicketStoreAbsentOnly?: TryMirrorFn };
          mirror = mod.tryMirrorTicketStoreAbsentOnly ?? null;
        } catch {
          mirror = null; // L1 tree without the L0-only store module — guidance below
        }
        if (mirror === null) {
          console.warn(
            `${YELLOW}⚠️  Step 3.865: ticket-store helper unavailable in this tree — cannot bootstrap; cited ids stay unresolved for step 3.87. Remedy: bun scripts/ticket.ts mirror-store --from ${wtInfo.mainRoot}${RESET}`,
          );
        } else {
          const mirrored = mirror(wtInfo.mainRoot, expectedRoot);
          if (mirrored.ok) {
            console.log(
              `${GREEN}✅ Step 3.865: fresh-worktree ticket-store bootstrap — seeded absent-only from ${wtInfo.mainRoot} (${mirrored.plan.copyCount} file(s) copied, ${mirrored.plan.skipCount} already present; never overwrites)${RESET}`,
            );
          } else if (mirrored.lockOccupied) {
            console.warn(
              `${YELLOW}⚠️  Step 3.865: the source store's pair lock is held elsewhere — seeding SKIPPED (never wedges). When the other holder finishes, run: bun scripts/ticket.ts mirror-store --from ${wtInfo.mainRoot}${RESET}`,
            );
          } else {
            console.error(
              `${RED}❌ Step 3.865: FATAL — the fresh-worktree ticket-store bootstrap mirror failed: ${mirrored.reason}${RESET}`,
            );
            console.error(
              `${YELLOW}   This is the bootstrap step's own failure — distinct from step 3.87's verdict below.${RESET}`,
            );
            console.error(
              `${YELLOW}   Manual path: bun scripts/ticket.ts mirror-store --from ${wtInfo.mainRoot}${RESET}`,
            );
            if (import.meta.main) process.exit(1);
          }
        }
      }
    }
    // kind "bare-main" (linked worktree whose main entry is bare, or cwd IS a
    // bare main entry): the design's "existing main checkout" precondition
    // fails — no bootstrap source exists, so the step stays silent here and
    // 3.87's own guidance (below) remains the authority.
  }
}

// 3.87 Ticket-store memory-drift check (BLOCKING — v1.39.0, T-20261104-004
//     item 3, spec docs/designs/2026-11-04-project-loss-hardening-design.md
//     §5.3b decision (i)). Every ticket id CITED in memory/*.md
//     (\b[TU]-\d{8}-\d{3,4}\b) must resolve via resolveTicketLocation (live
//     stores + both archives). The original T-20261104-004 filing silently
//     vanished while its id stayed cited in the same day's memory log — a
//     within-session-detectable defect nobody could detect. This step is the
//     PRIMARY, machine-enforced trigger (design §4-B option C): read-only,
//     lock-free, cheap, placed with the other cheap gates in the 3.x band;
//     every sync already runs after sessions write memory. `ticket.ts doctor`
//     reports the same findings as the diagnostic arm (decision (ii)). The
//     check is deliberately bounded to the citation pattern — free-text
//     references that do not match the id shape are out of scope. Absent
//     memory/ (fresh scaffold) is a documented no-op; absent stores make every
//     cited id unresolved, which is exactly the silent-loss signal.
//     v1.59.0 (T-20261129-028, spec
//     docs/designs/2026-11-29-ticket-store-root-resolution-design.md): the
//     silent-loss signal has a benign twin — a FRESH DETACHED WORKTREE. The
//     store dirs here are cwd-relative (path.join, not root-discovered), and
//     a worktree shares .git but NOT the store's untracked/ignored halves, so
//     every fresh-worktree landing train FATALed here until the store was
//     hand-copied (7+ trains on 2026-11-29; one agent misread it as lost
//     tickets and proposed rewriting memory citations — rejected). The
//     sanctioned remedy is `bun scripts/ticket.ts mirror-store --from
//     <main-checkout-root>` (ticket.ts v1.20.0: byte-identical, source
//     pair-locked, all-or-nothing on conflicts, nothing staged; companion to
//     restore-file). AUTO-MIRROR RULING: guidance-only — this band stays
//     read-only/lock-free; dev-sync never mirrors implicitly (an implicit
//     mirror would mutate state under pair locks here and wedge on a
//     foreign-occupied source store; spec §3.3). Root-anchored store
//     resolution was rejected: root discovery inside a worktree resolves to
//     that worktree's own empty tickets/.
//     v1.63.0 (2026-12-07, T-20261207-001 — spec
//     docs/designs/2026-12-07-citation-resolution-design.md): the resolution
//     set gains COMMIT HISTORY (helpers/ticket-drift.ts v1.3.0). A cited id
//     that misses both live stores and both archives is no longer immediately
//     fatal: if a commit reachable from HEAD added tickets/**/<id>.yaml, the
//     id is reported as a `historical` finding (adding commit + path) and the
//     sync proceeds. This closes the 3.87/3.88 deadlock — a renamed ticket
//     (T-20261206-004/-005 -> -006/-007) left a 3.88-required block's first
//     line citing an id that resolved nowhere, so leaving it FATALed 3.87 and
//     editing it re-armed 3.88's heading+firstLine matcher. Exit semantics are
//     UNCHANGED: dev-sync exits 1 only on "fatal" (an id that never existed in
//     any HEAD-reachable commit); "historical" is non-fatal and LOUD (one line
//     per id naming the commit and path). The history walk is lazy (only after
//     a live miss), memoized per process, pathspec-bounded and commit-capped,
//     and writes nothing — the read-only/lock-free band contract holds.
if (fs.existsSync(path.join("memory"))) {
  const drift = await driftCheck({
    memoryDir: path.join("memory"),
    serviceDir: path.join("tickets"),
    governanceDir: path.join("tickets", "governance"),
  });
  // v1.54.0 (T-20261127-001a, spec
  // docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md §3.3): the
  // presentation/decision logic moved into helpers/ticket-drift.ts
  // reportDriftFindings() so the FATAL semantics have ONE definition shared with
  // ticket.ts doctor and the replay tests. Verdicts: "fatal" (a cited id resolves
  // NOWHERE — silent-loss candidate) exits 1 exactly as before; "ambiguous" (an id
  // resolves in MULTIPLE stores — the AMBIGUOUS provenance shape that FATALed every
  // sync here on 2026-11-26 with the misleading not-found diagnostic) is NON-FATAL:
  // the warning names both paths and the sync proceeds; "pass" is the all-clear.
  const driftVerdict = reportDriftFindings(drift);
  if (driftVerdict === "fatal" && import.meta.main) process.exit(1);
}

// 3.88 Memory session-block union-verify (BLOCKING for post-activation merges
//     and worktree structure — v1.40.0, T-20261104-001, spec
//     docs/designs/2026-11-05-merge-integrity-design.md §5.1; two-tier
//     rollout adaptation user-approved 2026-11-05). Two arms via
//     helpers/memory-union-verify.ts v1.0.0:
//     Arm A — merge-commit union-verify: bounded sweep (7 days AND 20 merges)
//     of merge commits touching flat memory logs; every block owed by either
//     parent must appear in the merged result (order/dedup-tolerant,
//     heading+firstLine fallback absorbs cosmetic reflows) and the merged
//     result must be structurally well-formed. Findings on merge commits
//     committed AFTER GATE_3_88_ACTIVATED_AT are FATAL with repair guidance;
//     findings on pre-activation history are WARN — immutable history cannot
//     be repaired, and the design's "expected pass on first run" premise was
//     false (the window contains real landed drops, e.g. merge 3db832974 /
//     PR #1850); those age out with the 7-day window.
//     Arm B — worktree structural integrity: every flat memory/*.md at HEAD
//     must satisfy blockCount === separatorCount + 1, begin every block with
//     a '## ' heading, and carry no block with >= 2 '## Session Summary'
//     headings (the fused-separator signature). FATAL; the five
//     pre-existing malformed logs (2026-10-29/-30/-31, 11-02, 11-03) were
//     structurally repaired in the landing commit itself.
//     Drops via non-merge commits are not detectable (no parents to compare;
//     design §5.3 documented limit). Read-only, lock-free, in the cheap-gates
//     band; absent memory/ is a documented no-op (fresh scaffolds).
const GATE_3_88_ACTIVATED_AT = "2026-11-05T07:00:00+09:00"; // gate landing instant (PR #1856 commit 2)
if (fs.existsSync(path.join("memory"))) {
  // T-20261129-024: valve sizing — see the owedBlocks call in step 2.
  const merges = unionScan({ sinceDays: 7, maxCommits: 500, activationIso: GATE_3_88_ACTIVATED_AT });
  const blocking = merges.filter((r) => r.tier === "blocking");
  const historical = merges.filter((r) => r.tier === "historical");
  const repaired = merges.filter((r) => r.tier === "repaired-at-head");
  if (blocking.length > 0) {
    console.error(
      `${RED}✗ Step 3.88: memory union-verify — ${blocking.length} post-activation merge finding group(s)${RESET}`,
    );
    for (const r of blocking) {
      console.error(`   ${r.file} @ merge ${r.commit.slice(0, 12)}:`);
      for (const f of r.findings) console.error(`     [${f.kind}] ${f.detail}`);
      // v1.61.0 (T-20261202-018, memory-union design §3.3): the fused-heading
      // finding in a merge group means the merge commit's own content carries
      // a fused block (verifyUnion embeds the strict well-formedness check on
      // the merged blob) — a named debt block is then almost certainly that
      // blob's liberated second half, which the strict matcher cannot see.
      // Remedy: split the blob (one separator), NEVER append a duplicate.
      const fusedAtMerge = r.findings.some((f) => f.kind === "fused-heading");
      if (fusedAtMerge) {
        console.error(
          `   Fix (fused block): the merge commit's ${r.file} carries a fused block — two '## Session Summary' headings inside one '---'-delimited segment — and the named debt is almost certainly its second half (the liberated parse sees it; the strict parse cannot). Insert the missing '---' separator immediately before the SECOND '## Session Summary' heading (verify placement via git show ${r.commit}:${r.file}), or run bun scripts/verify-memory.ts --fix-structure to split every fused block mechanically (inserts only separator lines, prints the byte diff). Do NOT append a duplicate of the named block — an appended copy satisfies nothing while the fused blob remains, and this gate re-FATALs on the same defect. Then re-run /sync (a separator-split head reports repaired-at-head).`,
        );
      }
      const hasDropped = r.findings.some((f) => f.kind === "dropped-block");
      if (hasDropped) {
        console.error(
          `   Fix: compare git show ${r.commit}:${r.file} against git show ${r.commit}^1:${r.file} and git show ${r.commit}^2:${r.file}; restore the named block(s) INTO ${r.file} in the working tree as separate '---'-delimited block(s), verbatim, then re-run /sync — the repair is committed forward (the session-block replace spares union-owed blocks). For a named block that cites ticket-file repair, prefer the locked path — the workspace-root ticket CLI's restore-file subcommand (ticket.ts restore-file <sourcePath> [storeDir]; byte-identical restore under the ticket pair lock; spec 2026-11-29-ticket-lock-semaphore-v2 §3-C; workspace root only). Running in a fresh git worktree? The live ticket store's gitignored/untracked halves exist only in the checkout they were created in — first bring the store into THIS tree with bun scripts/ticket.ts mirror-store --from <main-checkout-root> (byte-identical, source pair-locked; spec 2026-11-29-ticket-store-root-resolution-design), so the restored blocks' citations resolve at step 3.87.`,
        );
      }
    }
    if (import.meta.main) process.exit(1);
  }
  if (historical.length > 0) {
    console.log(
      `${YELLOW}⚠️  Step 3.88: ${historical.length} pre-activation merge finding group(s) (WARN — immutable history, ages out with the 7-day window):${RESET}`,
    );
    for (const r of historical) {
      for (const f of r.findings) console.log(`   [${f.kind}] ${r.file} @ merge ${r.commit.slice(0, 12)}: ${f.detail}`);
    }
  }
  if (repaired.length > 0) {
    console.log(
      `${GREEN}ℹ️  Step 3.88: ${repaired.length} repaired-at-head merge finding group(s) (INFO — the merge-time drop is restored in the current working tree; ages out with the window):${RESET}`,
    );
    for (const r of repaired) {
      for (const f of r.findings) console.log(`   [${f.kind}] ${r.file} @ merge ${r.commit.slice(0, 12)}: ${f.detail}`);
    }
  }
  const wf = wellFormedScan({ memoryDir: path.join("memory") });
  // v1.61.0 (T-20261202-018, memory-union design §3.4.2): split Arm B's
  // findings by the owner-acknowledge baseline. A file whose ONLY findings
  // are fused-heading AND whose fused signatures are ALL covered by
  // memory/.structure-baseline.json downgrades FATAL to a LOUD WARN — the
  // escape hatch for pre-existing fused history the owner declines to
  // repair. Any content change to an acknowledged fused block changes its
  // hash and re-arms the FATAL (unacknowledgedFusedSignatures fails toward
  // FATAL: an unreadable file or baseline keeps the file in the fatal set).
  const wfFatal: typeof wf = [];
  const wfBaselined: typeof wf = [];
  for (const r of wf) {
    const nonFused = r.findings.filter((f) => f.kind !== "fused-heading");
    let unacked: string[] | null = null;
    try {
      const rel = r.file.replace(/^memory\//, "");
      const content = fs.readFileSync(path.join("memory", rel), "utf-8");
      unacked = unacknowledgedFusedSignatures(path.join("memory"), r.file, content);
    } catch {
      unacked = null; // unreadable worktree file → the fatal remainder
    }
    if (nonFused.length === 0 && unacked !== null && unacked.length === 0) wfBaselined.push(r);
    else wfFatal.push(r);
  }
  if (wfBaselined.length > 0) {
    console.log(
      `${YELLOW}⚠️  Step 3.88: memory structural integrity — ${wfBaselined.length} file(s) with fused-heading finding(s) covered by the owner-acknowledge baseline (WARN — downgraded from FATAL by memory/.structure-baseline.json; any content change to an acknowledged fused block re-arms the FATAL; bun scripts/verify-memory.ts --fix-structure clears the entry for free):${RESET}`,
    );
    for (const r of wfBaselined) {
      console.log(`   ${r.file}:`);
      for (const f of r.findings) console.log(`     [${f.kind}] ${f.detail}`);
    }
  }
  if (wfFatal.length > 0) {
    console.error(
      `${RED}✗ Step 3.88: memory structural integrity — ${wfFatal.length} malformed memory log(s) at HEAD${RESET}`,
    );
    for (const r of wfFatal) {
      console.error(`   ${r.file}:`);
      for (const f of r.findings) console.error(`     [${f.kind}] ${f.detail}`);
    }
    console.error(
      `  Fix: run bun scripts/verify-memory.ts --fix-structure — the mechanical repair splits every fused block at its embedded '## Session Summary' boundaries (inserts ONLY '---' separator lines, prints the byte diff, exits nonzero when it repaired anything). For a fused block the owner declines to repair, record the explicit owner-acknowledge baseline instead: bun scripts/verify-memory.ts --acknowledge-structure <file> — the matching finding then prints as the baselined WARN above instead of failing, and any content change re-arms this FATAL. Non-fused structural defects (a missing '## ' block heading / separator-count invariant) still need a manual verbatim repair. Then re-run /sync.`,
    );
    if (import.meta.main) process.exit(1);
  }
  console.log(
    `${GREEN}✓ Step 3.88: memory union-verify passed (Arm A: ${merges.length} finding group(s), ${blocking.length} blocking / ${historical.length} historical / ${repaired.length} repaired-at-head; Arm B: worktree clean${wfBaselined.length > 0 ? ` — ${wfBaselined.length} file(s) baselined-WARN` : ""})${RESET}`,
  );
}

// 3.89 Skill-graph pre-convergence (T-20261122-004 / U-20261122-010, design
// docs/designs/2026-11-22-dev-sync-skill-graph-preconvergence-design.md)
// audit.ts auto-activates the skill-graph drift gate on EVERY invocation —
// including Step 3.9's `--spec-check --lifecycle-only` call — and that gate
// failed BLOCKING before Step 4.65 could regenerate docs/skill-graph.json
// whenever this sync edited skills/agents. Pre-regenerate here so 3.9's audit
// compares against a fresh projection. Step 4.65 stays as the final convergence
// pass — same inputs, so the second run is a no-op.
const preGenGraphTs = path.join("scripts", "generate-skill-graph.ts");
if (fs.existsSync(preGenGraphTs)) {
  const preGraphRes = await $`bun ${preGenGraphTs}`.quiet().nothrow();
  if (preGraphRes.exitCode !== 0) {
    console.warn(
      `⚠️  Step 3.89: skill-graph pre-regeneration failed (exit ${preGraphRes.exitCode}) — Step 3.9 will re-check`,
    );
  } else {
    // Stage the refreshed projection (3.86 idiom: array-form git add, cwd pinned).
    const addRes = await $`git add docs/skill-graph.json`.quiet().nothrow();
    if (addRes.exitCode !== 0) {
      console.warn(
        `⚠️  Step 3.89: staging docs/skill-graph.json failed (exit ${addRes.exitCode}) — Step 3.9 will re-check`,
      );
    } else {
      console.log("📋 Step 3.89: skill-graph pre-converged for the 3.9 audit");
    }
  }
}

// 3.89b Ticket identity reconcile (2026-12-06, spec
//      docs/designs/2026-12-06-ticket-identity-reconcile-design.md §3.7)
//      Read-only and lock-free (`--check`): the 3.x band's contract is that gates
//      never write the store, so this may report a snapshot a concurrent create has
//      already changed — the next sync re-runs it. Guarded on scripts/ticket.ts
//      existing: the ticket machinery is L0-only (AGENTS.md §3.7.5) and dev-sync is
//      delivered to L1/L2, so a project copy skips cleanly. The child's exit code
//      follows TICKET_RECONCILE_MODE (enforce default since v1.67.5; explicit
//      report always exits 0; enforce exits 1 on a blocking class; anything else
//      fails loudly), and a nonzero exit fails this step so a mode typo is loud
//      rather than a silent skip.
if (fs.existsSync(path.join("scripts", "ticket.ts"))) {
  const reconcileMode = (process.env.TICKET_RECONCILE_MODE ?? "").trim() || "enforce";
  const reconcileRes = await $`bun scripts/ticket.ts reconcile --check`.quiet().nothrow();
  process.stdout.write(reconcileRes.stdout);
  process.stderr.write(reconcileRes.stderr);
  if (reconcileRes.exitCode !== 0) {
    console.error(
      `✗ Step 3.89b: ticket identity reconcile failed (TICKET_RECONCILE_MODE=${reconcileMode}) — a blocking ` +
        `finding (duplicate / id-collision / unparseable / unmerged) needs resolution, or the mode value is not ` +
        `report|enforce. Run 'bun scripts/ticket.ts reconcile' for the plan, apply it with --apply, then re-run /sync.`,
    );
    if (import.meta.main) process.exit(1);
  } else {
    console.log(`✓ Step 3.89b: ticket identity reconcile clean (mode=${reconcileMode})`);
  }
}

// 3.89c Skill-surface pre-convergence (T-20261214-002, spec
//      docs/designs/2026-12-14-skill-surface-preconvergence-design.md)
//
//      The gates that read skill surfaces run BEFORE the steps that converged
//      them: 3.9 (audit --spec-check --lifecycle-only) reads the SKILLS.md
//      registry, and CI's validate-templates reads the L1→L2 shadows (CV-02)
//      and the common-contract versions (C-CM-03/03b). Registry convergence was
//      step 4.63 and L1→L2 healing had no step at all, so every skill version
//      bump stopped /sync on a same-class failure that no step could reach and
//      the operator converged the state by hand between runs.
//
//      Two convergence passes run here, in order, both non-fatal (the 3.85/3.89
//      contract: a convergence failure is a WARN and the residual drift is still
//      caught downstream — 4.63 keeps the fatal-in-L0 posture for registries):
//        (a) L1→L2 shadow heal  `sync-skills-to-l2.ts --apply` (unscoped = every
//            co-* variant). Gated on this run's touched-path set containing
//            skills/** or templates/*/skills/** — a full apply is only worth its
//            cost when a skill surface moved. Non-fatal; skipped when the script
//            is absent (delivered projects — the file is L0-only).
//        (b) registry + common-contract convergence
//            `sync-skill-registries.ts` (apply). This is the pass that heals the
//            SKILLS.md version/reviewed drift 3.9 reads and the
//            docs/templates/common-contract.json versions C-CM-03/03b read.
//      Step 4.63 stays the FINAL pass (it re-runs after 4.62's cascade
//      re-publish, i.e. after templates/common carries this run's skills), and
//      4.62b re-runs the shadow heal for the same reason — a pre-3.9 heal can
//      only see the common copy as it stood BEFORE 4.5/4.62 rewrote it.

/** True when this run's change set (staged + unstaged + untracked) touches skills/. */
async function skillSurfaceTouched(): Promise<boolean> {
  const SKILL_SURFACE_RE = /^(?:skills\/|templates\/[^/]+\/skills\/)/;
  const probe = await $`git status --porcelain=v1 -z -uall`.quiet().nothrow();
  // Fail open: the heal is idempotent and non-fatal, so an unreadable change set
  // must not silently skip convergence (that would re-create the manual dance).
  if (probe.exitCode !== 0) return true;
  for (const entry of probe.stdout.toString().split("\0")) {
    if (entry.length < 4) continue;
    if (SKILL_SURFACE_RE.test(entry.slice(3))) return true;
  }
  return false;
}

/**
 * Heals L1→L2 skill shadows (common → variant copies) with the shared safety
 * model of sync-skills-to-l2.ts: L2-STALE rows are healed, declared forks are
 * skipped, an undeclared L2-AHEAD and a same-version content change are refused.
 * Non-fatal: any failure is a WARN naming the step, never a sync failure.
 */
async function convergeL2SkillShadows(stepLabel: string): Promise<void> {
  if (!fs.existsSync("templates") || !fs.existsSync(path.join("scripts", "sync-skills-to-l2.ts"))) return;
  if (!(await skillSurfaceTouched())) {
    console.log(`📋 Step ${stepLabel}: no skill surface in this change set — L1→L2 shadow heal skipped`);
    return;
  }
  const res = await $`bun scripts/sync-skills-to-l2.ts --apply`.nothrow();
  // The script's stdout carries the per-row report + the summary; its refusals go to
  // stderr. A declared fork is the retained-fork steady state (the allowlist is the
  // declaration), so it must not WARN on every skills-touching sync; an undeclared
  // L2-AHEAD or a same-version content change IS a human decision and does warn.
  const out = res.stdout.toString();
  const summary = out.match(/Healed\/synced (\d+) file\(s\), refused (\d+)/);
  const declaredForkRefusals = (res.stderr.toString().match(/REFUSED .*: declared fork/g) ?? []).length;
  const refusedTotal = summary ? Number(summary[2]) : declaredForkRefusals;
  const needsHuman = refusedTotal > declaredForkRefusals;
  if (needsHuman) {
    console.warn(
      `${YELLOW}⚠️  Step ${stepLabel}: ${refusedTotal - declaredForkRefusals} L1→L2 row(s) need a human ruling (undeclared L2-AHEAD or a same-version content change) — nothing was written for them; see 'bun scripts/sync-skills-to-l2.ts --check-drift'${RESET}`,
    );
  }
  if (res.exitCode !== 0 && !needsHuman && declaredForkRefusals === 0) {
    console.warn(`${YELLOW}⚠️  Step ${stepLabel}: L1→L2 shadow heal exited ${res.exitCode} — continuing sync${RESET}`);
    return;
  }
  if (summary && summary[1] === "0") {
    console.log(
      `✓ Step ${stepLabel}: L1→L2 shadows already converged (0 healed${declaredForkRefusals > 0 ? `, ${declaredForkRefusals} declared fork row(s) refused as expected` : ""})`,
    );
  } else if (summary) {
    console.log(
      `✓ Step ${stepLabel}: healed ${summary[1]} L1→L2 shadow file(s)${declaredForkRefusals > 0 ? ` (${declaredForkRefusals} declared fork row(s) refused as expected)` : ""}`,
    );
  } else {
    console.log(`✓ Step ${stepLabel}: L1→L2 shadow heal completed`);
  }
}

await convergeL2SkillShadows("3.89c");

if (fs.existsSync(path.join("scripts", "sync-skill-registries.ts"))) {
  const preRegistryRes = await $`bun scripts/sync-skill-registries.ts`.quiet().nothrow();
  if (preRegistryRes.exitCode !== 0) {
    console.warn(
      `${YELLOW}⚠️  Step 3.89c: skill registry pre-convergence failed (exit ${preRegistryRes.exitCode}) — Step 3.9 will re-check and Step 4.63 will retry${RESET}`,
    );
  } else {
    const regOut = preRegistryRes.stdout.toString();
    const changed = regOut.match(/(\d+) changed/);
    console.log(
      `✓ Step 3.89c: skill registries + common-contract versions pre-converged (${
        changed ? `${changed[1]} surface(s) rewritten` : "already converged"
      })`,
    );
  }
}

// 3.9 Spec registry check (BLOCKING since ADR-0055 Stage 2 — the relevance check
// Fails when a code diff has no spec activity; stale/missing-spec stay WARN).
// Output is captured (.quiet()) and echoed verbatim so it stays visible; the
// captured stderr is parsed for the failing-sub-check hint (v1.53.0, D2).
const specRegPath = path.join("docs", "specs", "registry.json");
if (fs.existsSync(specRegPath)) {
  // Pass the exemption via SYNC_SPEC_EXEMPT (documented env fallback in audit.ts):
  // interpolating ` --spec-exempt=X` into the Bun $ shell keeps the leading space in
  // a single argv word, which defeats audit's startsWith('--spec-exempt=') parse.
  const specEnv = specExempt ? { SYNC_SPEC_EXEMPT: specExempt } : {};
  const specRes = await $`bun scripts/audit.ts --spec-check --lifecycle-only`
    .env({ ...process.env, ...specEnv })
    .quiet()
    .nothrow();
  // Visibility preserved (design D2 step 1): the captured streams scroll by
  // exactly as the streaming invocation's did.
  process.stdout.write(specRes.stdout);
  process.stderr.write(specRes.stderr);
  if (specRes.exitCode !== 0) {
    // v1.16.0: auto-E5 — a diff fully explained by the recorded upgrade delivery
    // (.claude/last-upgrade-delivery.json) IS a sync execution; retry with E5.
    // Any hand-edited file outside the delivered set keeps the block.
    let handled = false;
    const manifestPath = path.join(".claude", "last-upgrade-delivery.json");
    if (fs.existsSync(manifestPath)) {
      try {
        const manifest = parseDeliveryManifest(fs.readFileSync(manifestPath, "utf-8"));
        const st = await $`git status --porcelain -uall`.quiet().nothrow();
        const changedFiles = String(st.stdout ?? "")
          .split("\n")
          .map((l) =>
            l
              .slice(3)
              .replace(/^.* -> /, "")
              .trim()
              .replace(/^"|"$/g, ""),
          )
          .filter(Boolean);
        if (isDeliveredDiff(changedFiles, manifest.files ?? [])) {
          // D3.1 (T-20261027-004, sync-overwrite-policy): a delivery whose
          // decision log still carries ERROR-severity CONFLICT dispositions
          // cannot be attributed as a clean sync — refuse auto-E5 until the
          // conflicts are resolved (deliver via --disposition adopt-template,
          // adjudicated port, or manual merge + re-baseline).
          const unresolvedErrors = manifestHasUnresolvedErrors(manifest)
            ? (
                manifest as { decisions: Array<{ path?: string; detail?: string; severity?: string }> }
              ).decisions.filter((d) => d.severity === "ERROR")
            : [];
          if (unresolvedErrors.length > 0) {
            console.log(
              `${YELLOW}ℹ️  Step 3.9: upgrade delivery carries ${unresolvedErrors.length} unresolved ERROR disposition(s) — auto-E5 REFUSED (D3.1, sync-overwrite-policy).${RESET}`,
            );
            for (const d of unresolvedErrors.slice(0, 20)) {
              console.log(`${YELLOW}    ${d.path ?? "?"} — ${d.detail ?? "CONFLICT disposition unresolved"}${RESET}`);
            }
            console.log(
              `${YELLOW}    Resolve in the project first (--disposition adopt-template, the §6 adjudicated port, or manual merge + re-run), then re-sync.${RESET}`,
            );
          } else {
            console.log(
              `${YELLOW}ℹ️  Step 3.9: diff fully explained by upgrade delivery — auto-applying E5 (sync-only).${RESET}`,
            );
            const retryRes = await $`bun scripts/audit.ts --spec-check --lifecycle-only`
              .env({ ...process.env, SYNC_SPEC_EXEMPT: "E5" })
              .nothrow();
            if (retryRes.exitCode === 0) {
              console.log(`${GREEN}✓ Spec registry check passed (upgrade-delivered diff)${RESET}`);
              handled = true;
            }
          }
        }
      } catch (err) {
        console.log(
          `${YELLOW}⚠️  Step 3.9: auto-E5 inspection failed (${String(err)}) — treating as unattributed diff.${RESET}`,
        );
      }
    }
    if (!handled && fs.existsSync("templates/common") && fs.existsSync("scripts/propagation-map.json")) {
      // v1.25.0 (T-20261008-005): rule out publish-pending L0→L1 drift before
      // blocking — one early scoped publish, then retry the gate. Workspace-root
      // guard mirrors step 4.5's isWorkspaceRoot (declared later, so probed inline).
      console.log(
        `${YELLOW}ℹ️  Step 3.9: attempting early L0→L1 publish to rule out publish-pending drift (T-20261008-005)...${RESET}`,
      );
      const earlyPub = await $`bun scripts/propagate-to-templates.ts --apply`.nothrow();
      if (earlyPub.exitCode === 0) {
        const healRes = await $`bun scripts/audit.ts --spec-check --lifecycle-only`
          .env({ ...process.env, ...specEnv })
          .nothrow();
        if (healRes.exitCode === 0) {
          console.log(
            `${GREEN}✓ Spec registry check passed after early L0→L1 publish — the failure was publish-pending L1 drift${RESET}`,
          );
          handled = true;
        } else {
          console.log(`${YELLOW}⚠️  Step 3.9: early publish did not heal the failure — genuine gate failure.${RESET}`);
        }
      } else {
        console.log(
          `${YELLOW}⚠️  Step 3.9: early L0→L1 publish failed (exit ${earlyPub.exitCode}) — cannot rule out publish-pending drift.${RESET}`,
        );
      }
    }
    if (!handled) {
      // v1.53.0 hint: quote the audit's actual FAIL lines (name + full message)
      // instead of guessing at causes; fall back to the generic framing when
      // the failure carried no parseable FAIL rows (nonzero exit from another
      // cause). The two Fix lines stay — they remain correct guidance for the
      // relevance sub-check; each FAIL message carries its own targeted remedy.
      const failMessages = parseAuditFailLines(String(specRes.stderr ?? ""));
      if (failMessages.length > 0) {
        console.error(`${RED}✗ Step 3.9: spec-check FAILED (exit ${specRes.exitCode}) — failing sub-check(s):${RESET}`);
        for (const line of formatSpecCheckHint(failMessages)) console.error(line);
      } else {
        console.error(`${RED}✗ Step 3.9: spec-check FAILED (exit ${specRes.exitCode})${RESET}`);
        console.error("  The diff touches code (scripts/templates/agents) with no relevant spec activity.");
      }
      console.error("  Fix: update docs/specs/ (or docs/designs/) alongside the change, or legitimize the");
      console.error(
        "  sync with --spec-exempt=E1..E5 (docs/governance/agents/execution-plan-templates.md §5.1.1 categories; e.g. --spec-exempt=E3 for a typo hotfix).",
      );
      if (import.meta.main) process.exit(1);
    }
  } else {
    console.log(`${GREEN}✓ Spec registry check passed${RESET}`);
  }
} else {
  // ADR-0074 Universal Design Gate: a missing registry means the gate is INACTIVE —
  // make that loud instead of a silent skip (previously buried in one plain log line).
  console.log(
    `${YELLOW}⚠️  Step 3.9: no docs/specs/registry.json — the Universal Design Gate spec-check is INACTIVE in this repository.${RESET}`,
  );
  console.log(
    `${YELLOW}   Activate it: create docs/designs/<spec-id>-design.md, then bun scripts/spec-register.ts --file <design-doc> --source manual${RESET}`,
  );
}

// 3.94 Environment prep (U-20261128-005; non-fatal — spec
//      docs/designs/2026-11-28-sync-worktree-robustness-design.md §5). Runs
//      BEFORE the first test gate so a fresh worktree self-provisions instead
//      of failing noisily on an operator secret (nested bun install, .venv).
//      Project-scoped by construction: the runner no-ops unless
//      <cwd>/variant.json exists, so a workspace-root sync can never
//      bun install inside Projects/*. Warm layouts are zero-cost
//      (absent-node_modules enumeration + .venv-present skip). Nothing is
//      mirrored — no .env, no .venv copy; the Python env is provisioned through
//      the variant-declared script_manifest.provision.python hook
//      (`--soft`: a failure degrades to a warning, never blocks a docs-only
//      sync). The step itself is non-fatal: a failed install surfaces at the
//      test gate with the prep warning printed here for triage.
if (fs.existsSync("variant.json")) {
  console.log("📋 Step 3.94: Worktree environment prep (self-provisioning)...");
  const prep = await runEnvironmentPrep(process.cwd());
  if (prep.nestedInstalled.length > 0) {
    console.log(`   nested installs: ${prep.nestedInstalled.map((d) => path.relative(process.cwd(), d)).join(", ")}`);
  }
  if (prep.python === "ran") console.log(`   python env provisioned via ${prep.pythonCommand} --soft`);
  if (prep.python === "present") console.log("   python env already provisioned (.venv present) — skipped");
  for (const w of prep.warnings) console.warn(`${YELLOW}   ⚠️  ${w}${RESET}`);
} else {
  console.log("📋 Step 3.94: Worktree environment prep — skipped (workspace-root context, no variant.json)");
}

// 3.95 QA Pre-checks (non-fatal — unique checks from qa-gate.ts)
console.log("📋 Step 3.95: QA pre-checks...");
// Check 1: Project tests
if (fs.existsSync("package.json")) {
  try {
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf-8"));
    if (pkg.scripts?.test) {
      // Bare `bun test` (no path) recursively scans the entire CWD tree for *.test.ts,
      // which includes every nested Projects/*/ repo (separate git repos scaffolded
      // from templates/ — see README.md § Repository Structure). That pulled in
      // unrelated suites (Playwright visual-regression, MCP integration, etc.) from
      // other projects, making this non-fatal check take many minutes and print noise
      // irrelevant to this repo. `bun run test` invokes the actual package.json script
      // (`bun scripts/test-runner.ts integration`), which is already correctly scoped
      // to this repo's own tests/ directory.
      // gitCleanEnvForShell(): this step may run inside a hook context (GIT_DIR
      // exported) and the upgrade-project engine fixtures commit with plain `git`
      // — that is the 2026-11-09 rogue-commit incident (10 rogue commits, 3 L1
      // scripts deleted). Shell the test runner with a sanitized FULL env: Bun
      // Shell's `.env()` replaces the child env, so a partial unset map would
      // strip PATH (the v1.44.1 regression that broke 26 unit files at step 4.85).
      const testResult = await $`bun run test`.env(gitCleanEnvForShell()).nothrow();
      if (testResult.exitCode !== 0) {
        console.warn(`⚠️  Project tests failed (non-blocking, exit ${testResult.exitCode})`);
        if (testResult.stderr) console.warn(String(testResult.stderr).trim());
      }
    }
  } catch {
    /* ignore parse errors */
  }
}
// Check 2: README_ko pair
if (fs.existsSync("README.md") && !fs.existsSync("README_ko.md")) {
  console.warn("⚠️  README_ko.md missing (non-blocking)");
}

// 3.95b Typecheck gate (T-20260910-012; blocking, root context only). Runs
// `scripts/typecheck.ts`: `tsc --noEmit` over scripts/ vs the recorded baseline
// (0 since the 2026-09-11 Phase 2 triage) — fails on ANY type error. The
// baseline file is a root-context asset; scaffolded projects (no baseline)
// skip cleanly inside typecheck.ts itself. Inline workspace-root marker check (the
// shared isL0Context const is declared further below).
if (fs.existsSync("CONSTITUTION.md") && fs.existsSync("scripts/typecheck.ts")) {
  console.log("📋 Step 3.95b: Typecheck gate (tsc --noEmit over scripts/)...");
  const typecheckResult = await $`bun scripts/typecheck.ts`.nothrow();
  if (typecheckResult.exitCode !== 0) {
    console.error(
      `${RED}❌ Typecheck gate failed — fix the type errors (never raise the baseline to absorb new debt).${RESET}`,
    );
    process.exit(1);
  }
}

// 3.96 Skill & decision-chain validators (fail-closed gates, ADR-0055/0061; reledgev
//      pipeline-coverage review 2026-08-29). Both are L0-scoped — scaffolded projects
//      skip via existsSync guards. Previously standalone-only (manual invocation),
//      which let relation/decision drift land unnoticed between syncs.
if (fs.existsSync("scripts/validate-skills.ts")) {
  console.log("📋 Step 3.96a: Skill lifecycle & relation validation...");
  const skillsRes = await $`bun scripts/validate-skills.ts`.nothrow();
  if (skillsRes.exitCode !== 0) {
    console.error(`${RED}❌ Step 3.96a: validate-skills.ts FAILED (exit ${skillsRes.exitCode})${RESET}`);
    console.error(
      `${YELLOW}   Fix: review relation metadata errors (form homogeneity, type vocabulary, target existence) in skills/ and templates/*/skills/, then re-run /sync.${RESET}`,
    );
    if (import.meta.main) process.exit(1);
  } else {
    console.log(`${GREEN}✓ Skill lifecycle & relation validation passed${RESET}`);
  }
}
if (fs.existsSync("docs/decisions") && fs.existsSync("scripts/validate-decisions.ts")) {
  console.log("📋 Step 3.96b: Decision record chain validation...");
  const decRes = await $`bun scripts/validate-decisions.ts`.nothrow();
  if (decRes.exitCode !== 0) {
    console.error(`${RED}❌ Step 3.96b: validate-decisions.ts FAILED (exit ${decRes.exitCode})${RESET}`);
    console.error(
      `${YELLOW}   Fix: repair DEC frontmatter/chain links (evidence_refs ⊆ ledger, knowledge_refs existence) per ADR-0061, then re-run /sync.${RESET}`,
    );
    if (import.meta.main) process.exit(1);
  } else {
    console.log(`${GREEN}✓ Decision record chain validation passed${RESET}`);
  }
}

// 3.96c Session-evidence skill review (non-fatal — SkillHone-inspired loop;
//      design doc: docs/designs/2026-09-06-skill-session-review-design.md).
//      Accumulates Observed Symptom + Evidence records from the day's
//      `## Skills Used` section into memory/skill-review/ (v1.66.4: only under
//      SKILL_REVIEW_AGGREGATE=1 on the default branch) and runs structural
//      checks on session-modified skills. Diagnosis/candidate stay empty for
//      human triage — evaluation is automatic, revision is human-approved.
//      Also emits the full skill-dependency-analysis health report as a
//      non-fatal warning pass (previously manual/quarterly only).
if (fs.existsSync("scripts/skill-session-review.ts")) {
  console.log("📋 Step 3.96c: Session-evidence skill review...");
  // v1.66.4 (spec docs/designs/2026-12-14-skill-review-single-writer-design.md):
  // report-only by default; the script writes ONLY under --aggregate, and only
  // on the default branch. The runner's close-out sync sets
  // SKILL_REVIEW_AGGREGATE=1 so this step is the single writer for the previous
  // day's memory/skill-review/<date>.md. argv array form — never a shell string.
  const reviewArgs = ["scripts/skill-session-review.ts"];
  if (process.env.SKILL_REVIEW_AGGREGATE === "1") {
    reviewArgs.push("--aggregate");
    const reviewDate = process.env.SKILL_SESSION_REVIEW_DATE;
    if (reviewDate) reviewArgs.push("--date", reviewDate);
  }
  const reviewRes = await $`bun ${reviewArgs}`.nothrow();
  if (reviewRes.exitCode !== 0) {
    // Non-fatal: a refused aggregate degrades to "no aggregate written tonight".
    // Carry the script's actionable line (guard reason / date refusal) so the
    // miss is visible in the run log.
    const reviewDetail = reviewRes.stderr
      .toString()
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .pop();
    console.warn(
      `⚠️  Step 3.96c: skill-session-review.ts exited ${reviewRes.exitCode} (non-blocking)${reviewDetail ? ` — ${reviewDetail}` : ""}`,
    );
  }
  // Full health report pass — the analyzer is L0-only, so this sub-step only
  // runs where the script exists (workspace root / L0 dev machines).
  if (fs.existsSync("scripts/skill-dependency-analysis.ts")) {
    const depReport = await $`bun scripts/skill-dependency-analysis.ts --report`.nothrow();
    if (depReport.exitCode !== 0) {
      console.warn(
        `⚠️  Step 3.96c: skill-dependency-analysis reported issues (non-blocking, exit ${depReport.exitCode})`,
      );
    }
  }
}

// 3.97 ADR governance linkage gate (blocking — Stage 2 of ADR-0059).
//     The validator is L0-only (no docs/adr corpus exists in generated projects),
//     so this step is guarded by existsSync — scaffolded projects skip it.
if (fs.existsSync("scripts/verify-adr-governance.ts")) {
  console.log("📋 Step 3.97: ADR governance linkage check...");
  const govRes = await $`bun scripts/verify-adr-governance.ts --strict`.nothrow();
  if (govRes.exitCode !== 0) {
    console.error(`${RED}❌ ADR governance linkage check failed.${RESET}`);
    console.error(
      `${YELLOW}   One or more post-cutoff Accepted ADRs lack governance-doc references, or marker-drift findings exist.${RESET}`,
    );
    console.error(
      `${YELLOW}   For linkage: Add ADR-00NN pointers to CONSTITUTION.md, docs/constitution/, or docs/governance/ per docs/adr/0059 and re-run /sync.${RESET}`,
    );
    console.error(
      `${YELLOW}   For marker-drift: Review the duplicated section, update it if stale, then re-seed with: bun scripts/verify-adr-governance.ts --update-marker-hashes${RESET}`,
    );
    if (import.meta.main) {
      process.exit(1);
    }
  } else {
    console.log(`${GREEN}✓ ADR governance linkage check passed${RESET}`);
  }
} else {
  console.log("📋 Step 3.97: skipped — ADR governance validator is L0-only (not present in scaffolded projects)");
}

// 4.5 L0→L1 publish — must run BEFORE audit gate so that CONSTITUTION scrub
//     is applied to templates/common/ files before the L0-leakage check.
const isWorkspaceRoot = fs.existsSync("templates/common") && fs.existsSync("scripts/propagation-map.json");
// L0 context: the workspace-root marker exists — publish failures are fatal here.
const isL0Context = fs.existsSync("CONSTITUTION.md");
if (isWorkspaceRoot) {
  console.log("\n📦 Publishing L0→L1 (scripts, skills, commands)...");
  try {
    const publishRes = await $`bun scripts/propagate-to-templates.ts --apply`.nothrow();
    if (publishRes.exitCode !== 0) {
      if (isL0Context) {
        console.log(`${RED}❌ L0→L1 publish failed — fatal in L0 context (CONSTITUTION.md present)${RESET}`);
        if (import.meta.main) {
          process.exit(1);
        }
      } else {
        console.log(`${YELLOW}⚠️  L0→L1 publish failed — continuing sync${RESET}`);
      }
    }
  } catch (e) {
    if (isL0Context) {
      console.log(`${RED}❌ L0→L1 publish failed — fatal in L0 context (CONSTITUTION.md present)${RESET}`);
      if (import.meta.main) {
        process.exit(1);
      }
    } else {
      console.log(`${YELLOW}⚠️  L0→L1 publish failed — continuing sync${RESET}`);
    }
  }
}

// ── Step 4.505: skill lifecycle record generation (U-20261112-005 PR-3) ──
//     After the publish, regenerate the generated records so a template change that adds a skill
//     (or edits an L0 record behind a projection) never reaches a commit record-less or stale.
{
  const gen = "scripts/generate-skill-lifecycle-records.ts";
  const generatorPresent = fs.existsSync(gen);
  let exitCode: number | null = null;
  if (isWorkspaceRoot && generatorPresent) {
    console.log("\n📋 Step 4.505: skill lifecycle records (generate --write)...");
    const genRes = await $`bun ${gen} --write`.nothrow().quiet();
    exitCode = genRes.exitCode;
    const out = (genRes.stdout.toString() + genRes.stderr.toString()).trim().split("\n");
    console.log(`${DIM}   ${out.slice(-2).join("\n   ")}${RESET}`);
  }
  const { recordHookVerdict } = generatorPresent
    ? await import("./generate-skill-lifecycle-records.ts")
    : { recordHookVerdict: () => "skip" as const };
  const verdict = recordHookVerdict({ isWorkspaceRoot, generatorPresent, exitCode, isL0Context });
  if (verdict === "fatal") {
    console.log(
      `${RED}❌ Step 4.505: lifecycle record generation failed — fatal in L0 context. Fix the finding above (unmapped owner? leaking record?) and re-run /sync.${RESET}`,
    );
    if (import.meta.main) {
      process.exit(1);
    }
  } else if (verdict === "warn") {
    console.log(`${YELLOW}⚠️  Step 4.505: lifecycle record generation failed — continuing sync${RESET}`);
  }
}

// ── Step 4.51: Governance L0→L1 file deployment (CLAUDE/GEMINI/AGENTS/CODEX.md) ──
//     ADR-0077 D11: the instruction twins ride governance-l1 so model/registry
//     edits at L0 reach templates/common in the same sync instead of waiting for a
//     manual `--governance-l1` run. Fatal in L0 context, same contract as 4.5.
//     v1.22.0 (T-20260929-015): the invocation now passes --apply (the flagless form
//     is a dry run that only printed the pending governance deployments and always
//     exited 0, so L0 edits to CLAUDE/GEMINI/AGENTS/CODEX/HERMES.md never reached
//     templates/common during /sync) plus the --docs marker injection, and a dry-run
//     verification afterwards fails the step if L1 is still out of sync.
if (isWorkspaceRoot && isL0Context) {
  console.log("\n📘 Publishing governance instruction files L0→L1 (CLAUDE/GEMINI/AGENTS/CODEX.md)...");
  try {
    const govRes = await $`bun scripts/propagate-to-templates.ts --apply --governance-l1 --docs`.nothrow();
    if (govRes.exitCode !== 0) {
      console.log(`${RED}❌ governance-l1 publish failed — fatal in L0 context${RESET}`);
      if (import.meta.main) {
        process.exit(1);
      }
    }
  } catch (e) {
    console.log(`${RED}❌ governance-l1 publish errored — fatal in L0 context: ${e}${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
  // Fail the step when L1 STAYS out of sync after the apply (belt-and-suspenders:
  // the dry run exits 1 on any pending diff).
  const govVerify = await $`bun scripts/propagate-to-templates.ts --governance-l1 --docs`.nothrow();
  if (govVerify.exitCode !== 0) {
    console.log(`${RED}❌ governance-l1 still out of sync after apply — fatal in L0 context${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
}

// ── Step 4.52: Dependency version sync (root → templates/common) ──
//     Aligns shared dependency versions from root package.json to
//     templates/common/package.json and regenerates bun.lock.
//     Runs after 4.5 (propagate never touches package.json) and before
//     audit 4.9 so the dependency-mirror audit check passes on the
//     self-healed state. Files written here are swept into the same
//     commit by git add -A.
if (isWorkspaceRoot) {
  console.log("\n📦 Syncing dependency versions (root → templates/common)...");
  try {
    const depSyncRes = await $`bun scripts/sync-template-deps.ts --apply`.nothrow();
    if (depSyncRes.exitCode !== 0) {
      console.error(`${RED}❌ Dependency sync failed.${RESET}`);
      if (depSyncRes.stderr) {
        console.error(String(depSyncRes.stderr).trim());
      }
      if (import.meta.main) {
        process.exit(1);
      }
    } else {
      console.log(`${GREEN}✓ Dependency sync completed${RESET}`);
    }
  } catch (e) {
    console.error(`${RED}❌ Dependency sync failed: ${e}${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
}

// ── Step 4.55: COMMON-CONTEXT marker-rewrite drift check (WARN stage, L0-only) ──
// Per ADR-0062 + the ADR-0055 WARN-first playbook: the pilot propagation domains
// (constitution-context, variant-context) plus constitution-context-pr (the §3.3
// COMMON-CONSTITUTION-PR zone; spec
// 2026-09-24-constitution-s33-context-injection-design) are checked for zone
// drift at sync time. Hardcoded list, not map-derived — a naive derivation would
// also pull in --docs-mode domains (e.g. governance-agents), changing check scope.
// Dry-run only — drift is reported as a WARN (non-fatal); the operator runs
// `bun scripts/propagate-to-templates.ts --marker-rewrite --domain <name> --apply`
// manually to refresh zones. Promotion to a hard gate waits for pilot soak.
// Wired 2026-08-25 after the 4-variant pilot held 0 would-overwrite across ~10 PRs
// (design doc: docs/designs/2026-08-24-marker-propagation-engine-design.md).
if (isWorkspaceRoot && isL0Context) {
  console.log("\n🔍 COMMON-CONTEXT marker-rewrite drift check (WARN stage)...");
  for (const domain of ["constitution-context", "constitution-context-pr", "variant-context"]) {
    try {
      const res = await $`bun scripts/propagate-to-templates.ts --marker-rewrite --domain ${domain}`.nothrow();
      const out = res.stdout.toString();
      const m = out.match(/Would overwrite: (\d+)/);
      const wouldOverwrite = m ? parseInt(m[1], 10) : null;
      // v1.17.1: the append-on-missing engine adds a second drift counter —
      // a pending append is drift the same way a pending overwrite is.
      const a = out.match(/Would append: (\d+)/);
      const wouldAppend = a ? parseInt(a[1], 10) : null;
      if (res.exitCode !== 0) {
        console.log(
          `${YELLOW}⚠️  marker-rewrite check failed for domain '${domain}' (exit ${res.exitCode}) — investigate manually${RESET}`,
        );
      } else if (wouldOverwrite === null || wouldAppend === null) {
        console.log(
          `${YELLOW}⚠️  marker-rewrite output for domain '${domain}' had no drift counter — investigate manually${RESET}`,
        );
      } else if (wouldOverwrite + wouldAppend > 0) {
        console.log(
          `${YELLOW}⚠️  COMMON-CONTEXT drift in domain '${domain}': ${wouldOverwrite} zone(s) would be overwritten, ${wouldAppend} zone(s) would be appended${RESET}`,
        );
        console.log(
          `${YELLOW}   Refresh manually: bun scripts/propagate-to-templates.ts --marker-rewrite --domain ${domain} --apply${RESET}`,
        );
      } else {
        console.log(`${GREEN}✓ COMMON-CONTEXT domain '${domain}' in sync (0 would-overwrite, 0 would-append)${RESET}`);
      }
    } catch {
      console.log(
        `${YELLOW}⚠️  marker-rewrite check could not run for domain '${domain}' — investigate manually${RESET}`,
      );
    }
  }
}

// 4.6 Skill sync to platform directories — must run BEFORE audit gate so
//     that templates/common/ platform skills are current.
//     T-20261214-002: at a workspace root the VARIANT template mirrors are
//     refreshed in the same pass (`--all-variants` = root + every templates/co-*
//     + templates/common). Without it the root platform dirs advanced while the
//     variant mirrors kept their previous content, so a skill version bump
//     tripped validate-templates VA-07 (variant-mirror version sync) on a
//     surface /sync never wrote. The first such run can add many mirrored files
//     (the co-security 100-file class) — that is the debt being paid, and the
//     count is reported below. A delivered project has no templates/ tree and
//     keeps the single-root invocation unchanged.
console.log("📋 Step 4.6: Syncing skills to platform directories...");
const syncSkillsAllVariants = isWorkspaceRoot && fs.existsSync(path.join("templates"));
const syncSkillsResult = syncSkillsAllVariants
  ? await $`bun scripts/sync-skills.ts --all-variants`.nothrow()
  : await $`bun scripts/sync-skills.ts`.nothrow();
if (syncSkillsResult.exitCode !== 0) {
  const syncSkillsErr = syncSkillsResult.stderr ? String(syncSkillsResult.stderr).trim() : "";
  // A non-zero exit here can leave platform skill trees partially synced —
  // committing that state would propagate the inconsistency. Mirrors the
  // step 4.5 publish gate: fatal in L0 context, warn + continue elsewhere.
  if (isL0Context) {
    console.error(`${RED}❌ Skill sync failed (exit ${syncSkillsResult.exitCode}) — fatal in L0 context.${RESET}`);
    if (syncSkillsErr) console.error(syncSkillsErr);
    if (import.meta.main) {
      process.exit(1);
    }
  } else {
    console.warn(`${YELLOW}⚠️  Skill sync failed (exit ${syncSkillsResult.exitCode}) — continuing sync${RESET}`);
    if (syncSkillsErr) console.warn(syncSkillsErr);
  }
} else {
  const syncedCount = (syncSkillsResult.stdout.toString().match(/-> Synced /g) ?? []).length;
  console.log(
    `${GREEN}✓ Step 4.6: platform mirrors converged — ${syncedCount} mirror write(s)${
      syncSkillsAllVariants ? " across the root and every variant template" : ""
    }${RESET}`,
  );
}

// 4.61 Agent-mirror parity gate — blocking from day one (design
//     docs/designs/2026-10-28-platform-agent-mirror-design.md §4.3, DEC-20261028-06):
//     the generator's own --check (same projection code) verifies every
//     registry-marked agents-capable mirror matches its agents/*.md SSOT. At the
//     workspace root this is a green no-op (root dispatch reads agents/ directly —
//     no mirrors by design, §12); in delivered projects it blocks /sync until the
//     one deliberate write-mode run has produced the mirror tree (§5 wave notes).
console.log("📋 Step 4.61: Agent-mirror parity check (--check)...");
const syncMirrorsResult = await $`bun scripts/sync-agent-mirrors.ts --check`.nothrow();
if (syncMirrorsResult.exitCode !== 0) {
  const syncMirrorsErr = syncMirrorsResult.stderr ? String(syncMirrorsResult.stderr).trim() : "";
  // Blocking gate (Q3 default): a drift here means a mirror was regenerated or
  // hand-edited behind the pipeline's back — /sync must fail loudly, and repair
  // is a deliberate write-mode run, never an auto-fix.
  console.error(
    `${RED}❌ Agent-mirror parity check failed (exit ${syncMirrorsResult.exitCode}) — blocking gate.${RESET}`,
  );
  if (syncMirrorsErr) console.error(syncMirrorsErr);
  console.error(`${YELLOW}   Repair (deliberate, reviewable write): bun scripts/sync-agent-mirrors.ts${RESET}`);
  if (import.meta.main) {
    process.exit(1);
  }
} else {
  console.log(`${GREEN}✓ Step 4.61: agent-mirror parity check passed${RESET}`);
}

// 4.62 Cascade re-publish — unconditional second L0→L1 pass after skill sync.
//     Step 4.5 runs propagate-to-templates.ts --apply BEFORE step 4.6 sync-skills.ts
//     updates root platform dirs (.claude/.gemini/.agents/skills). This causes a lag:
//     4.5 compares stale platform copies to templates, then 4.6 updates platforms,
//     leaving template platform copies stale until the NEXT sync. Fix: re-run
//     propagate-to-templates.ts --apply unconditionally after 4.6 (new step 4.62).
//     Transforms are directional and idempotent, so the converged pass copies nothing.
//     Design doc: docs/designs/2026-08-25-pipeline-cascade-repass-design.md
if (isWorkspaceRoot) {
  console.log("📦 Step 4.62: Cascade re-publish (L0→L1 after skill sync)...");
  try {
    const repassRes = await $`bun scripts/propagate-to-templates.ts --apply`.nothrow();
    if (repassRes.exitCode !== 0) {
      if (isL0Context) {
        console.log(`${RED}❌ Cascade re-publish failed — fatal in L0 context${RESET}`);
        if (import.meta.main) {
          process.exit(1);
        }
      } else {
        console.log(`${YELLOW}⚠️  Cascade re-publish failed — continuing sync${RESET}`);
      }
    } else {
      const stdout = repassRes.stdout.toString();
      if (stdout.includes("Nothing to apply")) {
        console.log(`${GREEN}✓ Step 4.62: template mirrors already converged (nothing to apply)${RESET}`);
      } else {
        const match = stdout.match(/Done\. (\d+) file\(s\) copied\./);
        if (match) {
          const n = match[1];
          console.log(`${GREEN}✓ Step 4.62: cascade re-publish complete — ${n} file(s) copied${RESET}`);
        } else {
          console.log(`${GREEN}✓ Step 4.62: cascade re-publish complete${RESET}`);
        }
      }
    }
  } catch (e) {
    if (isL0Context) {
      console.log(`${RED}❌ Cascade re-publish failed — fatal in L0 context${RESET}`);
      if (import.meta.main) {
        process.exit(1);
      }
    } else {
      console.log(`${YELLOW}⚠️  Cascade re-publish failed — continuing sync${RESET}`);
    }
  }
}

// 4.62b L1→L2 shadow re-heal — the final pass for the item 3.89c heal.
//     Step 4.5/4.62 just rewrote templates/common from this run's root skills/,
//     so a variant copy that was in-sync with the PREVIOUS common bytes is now
//     L2-STALE. Healing before 4.63 makes "a bump converges in one /sync run"
//     true: without this pass the variant shadow only heals on the NEXT run,
//     which is exactly the manual-between-runs dance T-20261214-002 removed.
//     Same safety model and same non-fatal posture as 3.89c.
await convergeL2SkillShadows("4.62b");

// 4.63 Skill registry sync — converge every skill registry table with the
//     SKILL.md frontmatter it documents: root workspace rows, the root
//     Variant-Exclusive catalog, the common scaffold seed, and the curated
//     variant registries. Runs after 4.62 so cascaded template copies are in
//     place. Apply mode is idempotent (exit 0 on drift — fixing it IS the
//     job); a non-zero exit means the script crashed, which is fatal in L0 —
//     committing un-converged registries would ship the drift forward.
//     Design: docs/designs/2026-09-25-registry-policy-completeness-design.md W5.
if (isWorkspaceRoot && fs.existsSync("scripts/sync-skill-registries.ts")) {
  console.log("📋 Step 4.63: Syncing skill registries to SKILL.md frontmatter...");
  const registrySyncRes = await $`bun scripts/sync-skill-registries.ts`.nothrow();
  if (registrySyncRes.exitCode !== 0) {
    const regSyncErr = registrySyncRes.stderr ? String(registrySyncRes.stderr).trim() : "";
    if (isL0Context) {
      console.error(
        `${RED}❌ Skill registry sync failed (exit ${registrySyncRes.exitCode}) — fatal in L0 context.${RESET}`,
      );
      if (regSyncErr) console.error(regSyncErr);
      if (import.meta.main) {
        process.exit(1);
      }
    } else {
      console.warn(
        `${YELLOW}⚠️  Skill registry sync failed (exit ${registrySyncRes.exitCode}) — continuing sync${RESET}`,
      );
      if (regSyncErr) console.warn(regSyncErr);
    }
  }
}

// 4.64 Graph Delta Log — capture the structural diff between the committed
//     docs/skill-graph.json and a freshly built graph BEFORE the 4.65 gate
//     regenerates the file (the only window in the pipeline where that diff
//     can be non-empty). Persists
//     docs/graph-deltas/<YYYY>/<YYYY-MM-DD>-<commit>-<scope>.json when the
//     diff is non-empty (ADR-0084 Decision 7, design §5.5); the record is
//     staged by step 6.5 as pipeline output and lands in this run's commit.
//     MUST be advisory: the generator exits 0 on every failure mode, and a
//     non-zero exit here is a WARN, never a sync failure — the channel is
//     evidence, not a build gate. Scope is variant.json's name, falling back
//     to 'common' (the generator's documented root default — absent at the
//     workspace root, the variant name inside a project checkout), so one
//     delivered wiring serves both layers. Idempotent per run: same-HEAD
//     re-runs overwrite the same record file; an empty diff writes nothing.
//     Promoted to L0 per U-20261129-005. Provenance: co-safety
//     docs/designs/2026-10-31-graph-delta-log-wiring-design.md (T-20261030-007,
//     PR #226; project-local step evicted 2026-11-19 by T-20261119-003).
//     Design: docs/designs/2026-11-29-graph-delta-log-l0-promotion-design.md
if (fs.existsSync("scripts/graph-delta-log.ts")) {
  console.log("📋 Step 4.64: Graph delta log...");
  let deltaScope = "common";
  try {
    const variantCfg = JSON.parse(fs.readFileSync("variant.json", "utf-8"));
    if (variantCfg && typeof variantCfg.name === "string" && variantCfg.name) deltaScope = variantCfg.name;
  } catch {
    /* keep 'common' when variant.json is absent or unreadable */
  }
  const deltaRes = await $`bun scripts/graph-delta-log.ts --scope ${deltaScope}`.nothrow();
  if (deltaRes.exitCode !== 0) {
    console.warn(
      `${YELLOW}⚠️  Step 4.64: graph-delta-log exited ${deltaRes.exitCode} — continuing sync (non-blocking)${RESET}`,
    );
  } else {
    console.log(`${GREEN}✓ Step 4.64: graph delta check complete (record written only on non-empty diff)${RESET}`);
  }
} else {
  console.log("📋 Step 4.64: skipped — graph-delta-log not present in this context");
}

// 4.65 Skill Graph Gate — generates and verifies skill relationship graph (ADR-0060
//     + Amendment 2). At the workspace root this covers the L0 unified graph plus a
//     generate+verify loop over every template scope (templates/common and
//     templates/co-* ship their own docs/skill-graph.json). Scaffolded projects have
//     no templates/ directory, so the scope loop skips; the project's own local
//     graph is emitted by the same guarded calls below (run-context auto-detection
//     tags project assets L3). Must run BEFORE VERSION_MANIFEST generation so graph
//     files are committed.
if (fs.existsSync("scripts/generate-skill-graph.ts")) {
  console.log("📋 Step 4.65: Skill relationship graph gate...");
  const graphGenRes = await $`bun scripts/generate-skill-graph.ts`.nothrow();
  if (graphGenRes.exitCode !== 0) {
    console.error(`${RED}❌ Skill graph generation failed.${RESET}`);
    console.error(`${YELLOW}   Run manually: bun scripts/generate-skill-graph.ts${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }

  const graphVerifyRes = await $`bun scripts/verify-skill-graph.ts`.nothrow();
  if (graphVerifyRes.exitCode !== 0) {
    console.error(`${RED}❌ Skill graph verification failed.${RESET}`);
    console.error(`${YELLOW}   The committed skill graph does not match the current workspace state.${RESET}`);
    console.error(
      `${YELLOW}   Fix: Review changes to skills/, agents/, or variant.json, then re-run: bun scripts/generate-skill-graph.ts${RESET}`,
    );
    if (import.meta.main) {
      process.exit(1);
    }
  }

  // Template scopes (workspace root only — projects have no templates/ directory).
  if (fs.existsSync("templates/common")) {
    const scopes = ["common"];
    for (const entry of fs.readdirSync("templates", { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith("co-")) scopes.push(entry.name);
    }
    for (const scope of scopes) {
      const scopeGenRes = await $`bun scripts/generate-skill-graph.ts --scope ${scope}`.nothrow();
      if (scopeGenRes.exitCode !== 0) {
        console.error(`${RED}❌ Skill graph generation failed for scope: ${scope}.${RESET}`);
        if (import.meta.main) {
          process.exit(1);
        }
      }
      const scopeVerifyRes = await $`bun scripts/verify-skill-graph.ts --scope ${scope}`.nothrow();
      if (scopeVerifyRes.exitCode !== 0) {
        console.error(`${RED}❌ Skill graph verification failed for scope: ${scope}.${RESET}`);
        console.error(`${YELLOW}   Fix: bun scripts/generate-skill-graph.ts --scope ${scope}${RESET}`);
        if (import.meta.main) {
          process.exit(1);
        }
      }
    }
    console.log(`${GREEN}✓ Skill graph scope artifacts verified (${scopes.length} scopes)${RESET}`);
  }

  console.log(`${GREEN}✓ Skill graph verification passed${RESET}`);
} else {
  console.log("📋 Step 4.65: skipped — skill graph generator not present in this context");
}

// 4.7 Generate VERSION_MANIFEST.md
const genManifestTs = path.join("scripts", "generate-version-manifest.ts");
if (fs.existsSync(genManifestTs)) {
  const genRes = await $`bun ${genManifestTs}`.quiet().nothrow();
  if (genRes.exitCode !== 0) {
    console.log(`${RED}❌ VERSION_MANIFEST.md generation failed${RESET}`);
    console.log(`${RED}   ${genRes.stderr.toString().trim()}${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
  console.log(`${GREEN}✓ VERSION_MANIFEST.md generated${RESET}`);
} else {
  console.log("📋 Step 4.7: skipped — VERSION_MANIFEST generator not present in this context");
}

// 4.85 Version-bump test gate (user directive 2026-10-08) — a staged version bump (SKILL.md
//      frontmatter `version:` or a script `@version` header) must not ship without the unit
//      suite passing. Runs after publish/skill-sync/graph steps (generated artifacts are
//      current) and BEFORE the audit gate. FATAL on failure. Skipped when package.json has no
//      `test:unit` script (L1+ projects). Detection: scripts/helpers/version-bump.ts.
{
  let stagedFiles: string[] = [];
  try {
    const stagedRes = await $`git diff --cached --name-only -z`.quiet().nothrow();
    if (stagedRes.exitCode === 0) stagedFiles = stagedRes.stdout.toString().split("\0").filter(Boolean);
  } catch {
    stagedFiles = [];
  }
  const diffCache = new Map<string, string>();
  const bumps: ReturnType<typeof detectVersionBumps> = [];
  for (const f of stagedFiles) {
    // Only SKILL.md / scripts are versioned; fetch their diff lazily (git diff per candidate file).
    const probe = detectVersionBumps([f], () => {
      if (!diffCache.has(f)) {
        const r = Bun.spawnSync(["git", "diff", "--cached", "-U0", "--", f]);
        diffCache.set(f, r.exitCode === 0 ? r.stdout.toString() : "");
      }
      return diffCache.get(f)!;
    });
    bumps.push(...probe);
  }
  if (bumps.length === 0) {
    console.log("🧪 Step 4.85: no staged version bump — unit-test gate not required");
  } else {
    const pkgText = fs.existsSync("package.json") ? fs.readFileSync("package.json", "utf-8") : null;
    if (!hasTestUnitScript(pkgText)) {
      console.log(
        `${YELLOW}🧪 Step 4.85: ${bumps.length} staged version bump(s) but package.json has no test:unit script — skipped${RESET}`,
      );
    } else {
      console.log(
        `🧪 Step 4.85: ${bumps.length} staged version bump(s) — running bun run test:unit before the audit gate`,
      );
      for (const b of bumps.slice(0, 10)) console.log(`${DIM}   ${b.kind}: ${b.file}${RESET}`);
      // gitCleanEnvForShell(): same reason as step 3.95 — test:unit spawns the
      // upgrade-project engine fixtures, which must never inherit GIT_DIR
      // (2026-11-09 rogue-commit incident). Full sanitized env, not an unset
      // map: Bun Shell's `.env()` REPLACES the child environment.
      const testRes = await $`bun run test:unit`.env(gitCleanEnvForShell()).quiet().nothrow();
      if (testRes.exitCode !== 0) {
        const out = (testRes.stdout.toString() + "\n" + testRes.stderr.toString()).trim().split("\n");
        console.error(out.slice(-60).join("\n"));
        console.error(
          `${RED}❌ Step 4.85: bun run test:unit FAILED with a staged version bump — fix the failing tests (or unstage the version change) and re-run /sync.${RESET}`,
        );
        if (import.meta.main) {
          process.exit(1);
        }
      } else {
        console.log(`${GREEN}✓ Step 4.85: bun run test:unit passed${RESET}`);
      }
    }
  }
}

// 4.87 Agent frontmatter last_updated bump (U-20261104-003) — when a sync
//     pipeline pass mechanically rewrites an agent file's YAML frontmatter
//     (tier normalization, model-registry delivery, stub merges) the body is
//     byte-identical but the frontmatter `last_updated:` date stays stale, so
//     agent-lifecycle-audit emits identical "last_updated older than the
//     last git commit" warning for every touched file on every later run
//     (co-newbiz: 34 warnings from the single 2026-10-28 tier-collapse sync
//     commit 0b1a406c). This pass walks the sync-run's modified agent files,
//     and for each one whose HEAD→worktree diff is confined to the
//     frontmatter block, re-stamps the top-level `last_updated:` to the run
//     date via the shared bumpFrontmatterLastUpdated primitive. Body edits
//     are never touched (the author dates those); unchanged files never enter
//     the modified set (no-op syncs stay no-ops); files without a top-level
//     `last_updated:` key are never injected. Decision core is pure
//     (helpers/agent-mechanical-date-bump.ts v1.0.0, unit-pinned by
//     tests/unit/agent-mechanical-date-bump.test.ts). Hygiene pass:
//     non-blocking — failures WARN and the lifecycle gates still see the
//     stale dates, so nothing silently weakens.
try {
  const agentBumpStatus = await $`git status --porcelain=v1 -z -uall`.quiet().nothrow();
  if (agentBumpStatus.exitCode === 0) {
    const changedPaths = parseStatusPorcelain(agentBumpStatus.stdout.toString());
    const bumpDate = localDateISO();
    let bumpedCount = 0;
    for (const rel of changedPaths) {
      if (!isAgentMdPath(rel)) continue;
      let headText: string | null = null;
      const headRef = "HEAD:" + rel;
      const headRes = await $`git show ${headRef}`.quiet().nothrow();
      if (headRes.exitCode === 0) headText = headRes.stdout.toString();
      // exitCode !== 0 → untracked/new file: not a mechanical rewrite of
      // an existing agent, skip (a new file's date is authored content).
      const worktreePath = path.resolve(rel);
      if (!fs.existsSync(worktreePath)) continue;
      const currentText = fs.readFileSync(worktreePath, "utf8");
      const result = bumpMechanicalLastUpdated(headText, currentText, bumpDate);
      if (!result.bumped) continue;
      fs.writeFileSync(worktreePath, result.text, "utf8");
      await $`git add -- ${rel}`.nothrow();
      bumpedCount++;
    }
    if (bumpedCount > 0) {
      console.log(
        `${GREEN}✅ Step 4.87: bumped frontmatter last_updated to ${bumpDate} on ${bumpedCount} mechanically rewritten agent file(s) (U-20261104-003)${RESET}`,
      );
    }
  }
} catch (err) {
  console.warn(
    `${YELLOW}⚠️  Step 4.87: agent frontmatter last_updated bump failed (non-blocking): ${String(err)}${RESET}`,
  );
}

// 4.88 Spawned-child integrity gate — TWO arms (blocking, placed after the last
//      test-executing step and before the 4.9 audit gate: a run that corrupted the
//      repository must never reach staging/commit). The steps above spawn real child
//      processes (3.95 `bun run test`, 4.85 `bun run test:unit`); a child that inherits
//      a git hook's GIT_DIR can corrupt THIS repository in two independent ways:
//      Arm 1 — repository CONFIG writes (spec docs/designs/2026-11-08-gw-tenant-loop-and-
//      hardening-design.md §11, the SECOND incident corruption mode): worktrees share the
//      main .git/config, which is how the checkout ended up with `core.bare = true` and
//      `.git/worktrees/` wiped. The run-start snapshot is compared against a post
//      snapshot; any delta — in the local OR the per-worktree scope (`wt: `-prefixed
//      rows, v1.46.0) — is FATAL. No key is excluded — verified 2026-11-09 that no
//      sanctioned tool writes this repository's local config during a run
//      (scripts/lib/repo-integrity.ts records why).
//      Arm 2 — rogue COMMITS (spec docs/designs/2026-11-09-repo-integrity-mode1-detector-
//      design.md §3.3, the FIRST incident corruption mode, v1.46.0): the redirected
//      upgrade-project fixtures committed 10 `Test <test@example.com>` commits onto the
//      PR branch. One `git log <base>..HEAD` spawn is filtered for known fixture
//      identity emails (author AND committer, case-insensitive); any hit is FATAL
//      listing SHA + identity + subject with manual-repair guidance (no auto-repair).
//      The base resolves upstream → origin/main; if NEITHER resolves, or the git read
//      fails, the run aborts — a gate that cannot establish a comparison base must not
//      silently pass. There is NO environment skip path for either arm.
if (configSnapshotAtStart) {
  let configSnapshotAfter: RepoConfigSnapshot | null = null;
  try {
    configSnapshotAfter = snapshotRepoConfig(expectedRoot);
  } catch (err) {
    console.error(
      `${RED}❌ Step 4.88: repository config could not be re-read after the test steps — treating as FATAL: ${String(err)}${RESET}`,
    );
    if (import.meta.main) {
      process.exit(1);
    }
  }
  if (configSnapshotAfter) {
    // ── Arm 1: repository-config snapshot/compare (local + worktree scopes) ──
    const configDelta = diffRepoConfig(configSnapshotAtStart.entries, configSnapshotAfter.entries);
    const worktreeDelta = diffRepoConfig(configSnapshotAtStart.worktreeEntries, configSnapshotAfter.worktreeEntries);
    const bareChanged = configSnapshotAtStart.coreBare !== configSnapshotAfter.coreBare;
    // v1.61.0 (T-20261202-024, design docs/designs/2026-12-04-dev-sync-config-delta-classification-design.md
    // §3.1): classify the LOCAL scope delta. benign-concurrent = every
    // added/removed/changed row is exactly `branch.<subsection>.merge|remote`
    // with a subsection that is NOT this run's own branch (captured into the
    // start snapshot by snapshotRepoConfig v1.2.0 via `git branch
    // --show-current`) — git's own switch/checkout bookkeeping for other
    // branches, written into the shared local config by concurrent
    // worktrees/agents. That tier downgrades the FATAL to a LOUD WARN block
    // listing every row verbatim (the PR #2345 objection is answered by
    // visibility: rows are shown, never hidden) and does NOT fail. Everything
    // else classifies fatal fail-closed and keeps the EXACT FATAL path,
    // wording and exit below, verbatim. The wt: per-worktree scope and an
    // effective core.bare flip stay ANY-delta-FATAL unconditionally
    // (worktree-scoped rows are never benign — that scope is how the
    // historical corruption surfaced). An unknown own branch (detached HEAD /
    // legacy snapshot) refuses to bless ANY branch.* row. There is still NO
    // environment skip path for either tier.
    const localClassification = classifyRepoConfigDelta(configDelta, configSnapshotAtStart.ownBranch);
    const benignConcurrent =
      localClassification === "benign-concurrent" && isEmptyRepoConfigDelta(worktreeDelta) && !bareChanged;
    if (!isEmptyRepoConfigDelta(configDelta) || !isEmptyRepoConfigDelta(worktreeDelta) || bareChanged) {
      if (benignConcurrent) {
        // ── Arm 1 benign-concurrent tier: LOUD WARN, run proceeds (v1.61.0) ──
        const benignRowCount = configDelta.added.length + configDelta.removed.length + configDelta.changed.length;
        console.error(
          `${YELLOW}⚠️  Step 4.88: [CONFIG-DELTA][BENIGN-CONCURRENT] — ${benignRowCount} local git config row(s) changed during the test steps; classified benign — proceeding (WARN, not FATAL).${RESET}`,
        );
        console.error(
          `${YELLOW}   Every row below is branch.<other-branch>.merge or branch.<other-branch>.remote — git's own${RESET}`,
        );
        console.error(
          `${YELLOW}   upstream-tracking bookkeeping for a branch OTHER than this run's (${configSnapshotAtStart.ownBranch ?? "(unknown)"}),${RESET}`,
        );
        console.error(
          `${YELLOW}   recorded when a concurrent worktree or agent switched branches (worktrees share the main${RESET}`,
        );
        console.error(
          `${YELLOW}   .git/config). Rows are listed verbatim for audit — nothing is hidden: any row outside${RESET}`,
        );
        console.error(
          `${YELLOW}   the two trusted keys in a foreign section, any mutation of THIS run's branch section, and${RESET}`,
        );
        console.error(
          `${YELLOW}   any core/user/remote/url/credential/gpg/alias/extensions/include row still classifies${RESET}`,
        );
        console.error(`${YELLOW}   fatal and blocks the sync (no environment skip path exists).${RESET}`);
        for (const line of configDelta.added) console.error(`${YELLOW}   + ${line}${RESET}`);
        for (const line of configDelta.removed) console.error(`${YELLOW}   - ${line}${RESET}`);
        for (const line of configDelta.changed) console.error(`${YELLOW}   ~ ${line}${RESET}`);
        console.error(`${YELLOW}   Audit the full local config anytime with: git config --local --list${RESET}`);
      } else {
        console.error(`${RED}❌ Step 4.88: FATAL — the REPOSITORY git config changed during the test steps.${RESET}`);
        console.error(
          `${YELLOW}   The snapshots cannot identify the writer; a spawned child or another worktree may be responsible.${RESET}`,
        );
        console.error(
          `${YELLOW}   Investigate the delta below before retrying; the change is repo-wide because${RESET}`,
        );
        console.error(
          `${YELLOW}   worktrees share the main .git/config (2026-11-09 repository-config corruption incident).${RESET}`,
        );
        for (const line of configDelta.added) console.error(`${RED}   + ${line}${RESET}`);
        for (const line of configDelta.removed) console.error(`${RED}   - ${line}${RESET}`);
        for (const line of configDelta.changed) console.error(`${RED}   ~ ${line}${RESET}`);
        // Per-worktree scope rows (v1.46.0): the `wt: ` prefix names the scope that moved.
        for (const line of formatRepoConfigDeltaRows(worktreeDelta, "wt: ")) {
          console.error(`${RED}   ${line}${RESET}`);
        }
        if (bareChanged) {
          console.error(
            `${RED}   ~ core.bare (effective): ${configSnapshotAtStart.coreBare ?? "(unset)"} → ${configSnapshotAfter.coreBare ?? "(unset)"}${RESET}`,
          );
        }
        if (configSnapshotAfter.coreBare === "true") {
          console.error(`${YELLOW}   Repair: git config --local core.bare false${RESET}`);
        }
        console.error(
          `${YELLOW}   If a spawned test caused the change, use scripts/lib/git-env.ts (gitCleanEnvForShell for Bun Shell,${RESET}`,
        );
        console.error(`${YELLOW}   gitCleanEnv for spawnSync), then re-run /sync. Spec: design §11.${RESET}`);
        if (import.meta.main) {
          process.exit(1);
        }
      }
    } else {
      console.log(`${GREEN}✓ Step 4.88: repository config unchanged across the test steps${RESET}`);
    }

    // ── Arm 2 (v1.46.0): rogue-commit scan over base..HEAD (corruption mode 1) ──
    const baseResolution = resolveRogueScanBase(expectedRoot);
    if (!baseResolution.ok) {
      console.error(`${RED}❌ Step 4.88: FATAL — ${baseResolution.reason}${RESET}`);
      if (import.meta.main) {
        process.exit(1);
      }
    } else {
      const rogueScan = scanRogueCommits(baseResolution.base, expectedRoot);
      if (!rogueScan.ok) {
        console.error(
          `${RED}❌ Step 4.88: FATAL — the rogue-commit scan could not read git history: ${rogueScan.reason}${RESET}`,
        );
        console.error(
          `${YELLOW}   A gate that cannot read the history it must guard aborts instead of passing. Spec:${RESET}`,
        );
        console.error(`${YELLOW}   docs/designs/2026-11-09-repo-integrity-mode1-detector-design.md §3.1-§3.3.${RESET}`);
        if (import.meta.main) {
          process.exit(1);
        }
      } else if (rogueScan.commits.length > 0) {
        console.error(`${RED}❌ Step 4.88: FATAL — a spawned test committed into THIS repository.${RESET}`);
        for (const line of rogueScanRefusalLines(rogueScan.commits, `${baseResolution.base}..HEAD`)) {
          console.error(`${YELLOW}   ${line}${RESET}`);
        }
        if (import.meta.main) {
          process.exit(1);
        }
      } else {
        console.log(`${GREEN}✓ Step 4.88: no rogue fixture-identity commits in ${baseResolution.base}..HEAD${RESET}`);
      }
    }
  }
}

// 4.9 Audit gate — call audit.ts directly (platform-independent, no shell intermediary)
//     Runs AFTER publish + skill sync so templates/common/ is up-to-date with scrub.
//     The config integrity gate (4.88, above) is the last gate before this one: a run
//     that mutated the repository config must not reach staging/commit.
const auditRes = await $`bun scripts/audit.ts`.nothrow();

if (auditRes.exitCode !== 0) {
  if (import.meta.main) {
    process.exit(1);
  }
}

// 5. Branch -> commit -> push -> PR
let currentBranch = "";
try {
  // T-20260926-031: `git rev-parse --abbrev-ref HEAD` fails on an unborn
  // branch (fresh scaffold, zero commits) — the empty result skipped pr/*
  // creation and committed straight onto main. `git symbolic-ref` resolves
  // the checked-out branch even before the first commit; the rev-parse
  // fallback keeps detached-HEAD semantics unchanged.
  const symbolic = await $`git symbolic-ref --short -q HEAD`.quiet().nothrow();
  if (symbolic.exitCode === 0) {
    currentBranch = symbolic.stdout.toString().trim();
  } else {
    const { stdout } = await $`git rev-parse --abbrev-ref HEAD`.quiet().nothrow();
    currentBranch = stdout.toString().trim();
  }
} catch (err) {
  console.error(`[dev-sync] Error: ${err}`);
}

let branch = currentBranch;
const detachedCheckout = currentBranch === "" || currentBranch === "HEAD";
if (currentBranch === "main" || currentBranch === "master" || detachedCheckout) {
  // Reuse the branch name resolved before step 2 so the session marker and the
  // PR head ref are the same branch (U-20261218-002 / v1.67.6 detached HEAD).
  branch = plannedPrBranch ?? computePrBranchName(msg);
  // Fail-closed branch gate (T-20260912-007): every command here runs under
  // .nothrow(), so failures surface ONLY via .exitCode — the old try/catch was
  // dead code, and a refused checkout (e.g. "local changes would be overwritten")
  // fell through silently to staging + commit + push ON MAIN. Any non-zero exit
  // now aborts BEFORE git add runs — same contract as the step 6 sensitive-file
  // guard below.
  const branchProbe = await $`git show-ref --verify refs/heads/${branch}`.quiet().nothrow();
  const checkoutRes =
    branchProbe.exitCode === 0
      ? await $`git checkout ${branch}`.nothrow()
      : await $`git checkout -b ${branch}`.nothrow();
  if (checkoutRes.exitCode !== 0) {
    console.error(
      `${RED}❌ Failed to ${branchProbe.exitCode === 0 ? "switch to" : "create"} branch '${branch}' (exit ${checkoutRes.exitCode}) — aborting before staging/commit.${RESET}`,
    );
    const detail = checkoutRes.stderr.toString().trim() || checkoutRes.stdout.toString().trim();
    if (detail) console.error(`   ${detail.split("\n")[0]}`);
    console.error(
      `${YELLOW}   Resolve the git error (e.g. commit or stash conflicting local changes), then re-run /sync.${RESET}`,
    );
    if (import.meta.main) {
      process.exit(1);
    }
  }
} else {
  // T-20261012-011: a branch whose PR was CLOSED unmerged is dead —
  // committing a new sync onto it under-represents the review surface
  // (PR #1509 closed with 45 files; the content re-landed via a 1-file PR
  // #1510). Refuse before staging/commit.
  const closedPrRes = await $`gh pr view ${branch} --json state --jq .state`.quiet().nothrow();
  const prState = closedPrRes.exitCode === 0 ? closedPrRes.stdout.toString().trim() : "";
  if (prState === "CLOSED") {
    console.error(
      `${RED}❌ Branch '${branch}' has a CLOSED (unmerged) PR — refusing to commit a new sync onto a dead branch.${RESET}`,
    );
    console.error(
      `${YELLOW}   Re-branch from main (git checkout main && git checkout -b pr/<new-slug>) and re-run /sync.${RESET}`,
    );
    if (import.meta.main) {
      process.exit(1);
    }
  }
  // U-20261026-011 / T-20261026-003: MERGED joins CLOSED — a follow-up sync
  // landed on an already-merged branch is orphaned off main.
  if (prState === "MERGED") {
    console.error(
      `${RED}❌ Branch '${branch}' has an already-MERGED PR — refusing to land a follow-up sync here; the commits would be orphaned off main.${RESET}`,
    );
    console.error(
      `${YELLOW}   Re-branch from main (git checkout main && git checkout -b pr/<new-slug>) and re-run /sync.${RESET}`,
    );
    if (import.meta.main) {
      process.exit(1);
    }
  }
  console.log(`${CYAN}ℹ️  Already on branch '${branch}' - committing here without creating a new branch.${RESET}`);
}

// 5.5 Merge-in-progress gate — a pending `.git/MERGE_HEAD` means a prior
// merge/pull stopped on conflicts. Committing here would snapshot whatever is
// currently staged (possibly unresolved resolutions) as a merge commit.
// ADR-0081 / T-20260918-002: --conclude-merge is the sanctioned exit. After the
// operator resolves every conflict, this verifies the tree is fully resolved
// and lets the standard gate battery + `git commit -m` produce the two-parent
// merge commit (git attaches MERGE_HEAD as the second parent automatically).
// Without the flag the gate stays fail-closed exactly as before.
const mergeHead = getMergeHeadState(process.cwd());
const mergeProbe =
  mergeHead.state === "active" && concludeMerge
    ? await $`git diff --name-only --diff-filter=U`.env(gitCleanEnvForShell()).quiet().nothrow()
    : undefined;
const mergeDecision = assessMergeConclusion(
  mergeHead,
  concludeMerge,
  mergeProbe ? { exitCode: mergeProbe.exitCode, output: mergeProbe.stdout.toString() } : undefined,
);
if (!mergeDecision.allowed) {
  console.error(`${RED}❌ Cannot conclude merge: ${mergeDecision.reason}.${RESET}`);
  for (const file of mergeDecision.paths ?? []) console.error(`   ${file}`);
  console.error(`${YELLOW}   Resolve conflicts and retry /sync --conclude-merge, or abort the merge.${RESET}`);
  if (import.meta.main) process.exit(1);
}
if (mergeDecision.allowed && mergeDecision.active) {
  console.log(`${GREEN}✓ --conclude-merge: tree fully resolved — the merge commit follows the gate battery${RESET}`);
}

// 6. Guard against sensitive files — checks both new (untracked) and modified
// (already-tracked) files, since an already-tracked secret-like file that gets
// edited would otherwise slip past a check that only looked at untracked paths.
try {
  const untrackedRes = await $`git ls-files --others --exclude-standard`.quiet().nothrow();
  const modifiedRes = await $`git diff --name-only HEAD`.quiet().nothrow();
  const untracked = untrackedRes.stdout.toString().trim().split("\n").filter(Boolean);
  const modified = modifiedRes.stdout.toString().trim().split("\n").filter(Boolean);
  const candidates = [...new Set([...untracked, ...modified])];
  const sensitivePattern =
    /\.(pem|key|p12|pfx|jks|keystore)$|^\.env(?!\.(example|sample)$)(\.[^sa]|$)|credentials\.json|service.?account\.json|secrets\.ya?ml/;
  const sensitive = candidates.filter((f) => sensitivePattern.test(f));

  if (sensitive.length > 0) {
    console.log(`${RED}❌ Potentially sensitive files detected (new or modified) - refusing git add -A:${RESET}`);
    sensitive.forEach((s) => console.log(`   ${s}`));
    console.log(`${YELLOW}   Stage files explicitly with 'git add <file>' or add them to .gitignore.${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
} catch (err) {
  // Fail-closed: an error while collecting guard data must abort BEFORE
  // `git add -A` runs — same contract as the other gates in this pipeline.
  console.error(`${RED}❌ Sensitive-file guard errored — refusing git add -A: ${err}${RESET}`);
  if (import.meta.main) {
    process.exit(1);
  }
}

// 6.4 Fixture-root hygiene residue gate — BLOCKING (spec
//     docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md §5.1;
//     the design's proposed "Step 5.9" numbered 6.4 at edit time per §10 note 1,
//     immediately before the 6.5 staging snapshot). An untracked WHOLE top-level
//     directory (`?? Projects/`, `?? tests/`, …) at the repo root can only be
//     test-fixture residue — a suite whose mkdtemp root was relative escaped its
//     fixture into the checkout (the 2026-11-04 `rm -rf Projects` incident class,
//     memory/2026-11-04.md:159). Untracked FILES inside tracked directories are
//     ordinary task work and stay with 6.5's residual classification. The pure
//     classifier is shared with scripts/check-workspace-hygiene.ts
//     (scripts/lib/workspace-hygiene.ts — one derivation, two callers).
try {
  const hygieneRes = await $`git status --porcelain`.quiet().nothrow();
  if (hygieneRes.exitCode !== 0) {
    console.error(
      `${RED}❌ Step 6.4: git status failed (exit ${hygieneRes.exitCode}) — hygiene gate fail-closed.${RESET}`,
    );
    const hygieneDetail = hygieneRes.stderr.toString().trim();
    if (hygieneDetail) console.error(`   ${hygieneDetail.split("\n")[0]}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
  const residue = classifyWorkspaceHygieneResidue(hygieneRes.stdout.toString());
  if (residue.length > 0) {
    console.error(
      `${RED}❌ Step 6.4: workspace-hygiene residue gate FAILED — ${residue.length} untracked whole-directory entries:${RESET}`,
    );
    for (const r of residue) console.error(`   ?? ${r}`);
    for (const line of formatHygieneResidueReport(residue)) console.error(`${YELLOW}   ${line}${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
  console.log(`${GREEN}✓ Step 6.4: workspace-hygiene residue gate passed${RESET}`);
} catch (err) {
  // Fail-closed: an error while reading the tree aborts BEFORE staging —
  // same contract as the sensitive-file guard above.
  console.error(`${RED}❌ Step 6.4: hygiene gate errored — refusing to proceed: ${err}${RESET}`);
  if (import.meta.main) {
    process.exit(1);
  }
}

// 6.5 Scoped staging — decide what may join this commit. taskStaged is what the
// invoking agent explicitly staged; pipelineOutputs (S1∖S0) is what this run's
// pipeline steps wrote; residual is neither — the exact set that used to be
// silently swept in by git add -A (e.g. 75f98784).
// Design: docs/designs/2026-09-12-dev-sync-scoped-staging-design.md
let s1Paths = new Set<string>();
try {
  const s1Res = await $`git status --porcelain=v1 -z -uall`.quiet().nothrow();
  if (s1Res.exitCode !== 0) throw new Error(s1Res.stderr.toString());
  s1Paths = parseStatusPorcelain(s1Res.stdout.toString());
} catch {
  snapshotFailed = true;
}

let taskStaged = new Set<string>();
try {
  const stagedRes = await $`git diff --cached --name-only -z`.quiet().nothrow();
  if (stagedRes.exitCode !== 0) throw new Error(stagedRes.stderr.toString());
  taskStaged = new Set(stagedRes.stdout.toString().split("\0").filter(Boolean));
} catch (err) {
  console.error(`[dev-sync] Error: ${err}`);
  snapshotFailed = true;
}

// T-20261117-015 (v1.51.0, design §2): honor-set validation — fail-closed, no silent
// fallback (the pre-commit-hook precedent). (a) SOAK CONTRADICTION: under the
// `git add -A` WARN soak no path can be honored by construction — the sweep below
// re-stages the whole worktree; abort rather than pretend. (b) GHOST OPT-IN: an
// honored path with NO staged delta means the pre-staged adjudication was lost
// (re-run, wrong worktree, wrong order) — silently proceeding would replay the
// clobber in reverse. (c) WORKTREE DIVERGENCE on an honored path is a visible WARN,
// not an error: the worktree carrying the sibling batch's content is the normal
// adjudication shape (it stays out of the commit for a later sync).
if (honorSet.size > 0) {
  if (!scopedStaging) {
    console.log(
      `${RED}❌ honor-staged cannot be honored under --warn-staging (the git add -A soak re-stages every path from the worktree).${RESET}`,
    );
    console.log(`${YELLOW}   Drop --warn-staging / SYNC_SCOPED_STAGING=0, or remove the honor list.${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
  const ghostHonor = [...honorSet].filter((p) => !taskStaged.has(p)).sort();
  if (ghostHonor.length > 0) {
    console.log(
      `${RED}❌ honor-staged ghost opt-in — ${ghostHonor.length} path(s) have NOTHING staged in the index, so there is no adjudicated blob to honor:${RESET}`,
    );
    for (const p of ghostHonor) console.log(`   ${p}`);
    console.log(
      `${YELLOW}   The pre-staged hunk state was lost (re-run in the wrong tree? staging overwritten?).${RESET}`,
    );
    console.log(
      `${YELLOW}   Repair: re-apply the adjudicated hunks (git apply --cached <patch>), then re-run dev-sync.${RESET}`,
    );
    if (import.meta.main) {
      process.exit(1);
    }
  }
  for (const p of [...honorSet].sort()) {
    try {
      const blobRes = await $`git show :${p}`.quiet().nothrow();
      if (blobRes.exitCode !== 0) continue; // ghost rule above already fired
      const stagedBytes = blobRes.stdout.toString();
      let worktreeBytes: string | undefined;
      try {
        worktreeBytes = fs.readFileSync(p, "utf-8");
      } catch {
        /* absent in worktree — staged blob still lands verbatim; no divergence to warn */
      }
      if (worktreeBytes !== undefined && worktreeBytes !== stagedBytes) {
        console.log(
          `${YELLOW}⚠️  honor-staged: worktree diverges from the staged blob for '${p}' — the STAGED blob lands; the worktree content stays out of this commit (adjudication shape)${RESET}`,
        );
      }
    } catch (err) {
      console.error(`[dev-sync] Error: ${err}`);
    }
  }
}

// U-20261107-003 (v1.43.0): content comparison for the S0∩S1 overlap — a
// dirty-at-S0 file whose bytes changed by S1 was mutated by THIS run's
// pipeline (the regenerated docs/VERSION_MANIFEST.md leftover case) and is
// pipeline output, not residual. A byte-identical overlap file is a leftover
// the agent made before the run — kept out, per the scoped design.
const s1Content = new Map<string, string>();
for (const p of s1Paths) {
  try {
    s1Content.set(p, fs.readFileSync(p, "utf-8"));
  } catch {
    /* deleted at S1 */
  }
}
const pipelineOutputs = new Set([
  ...[...s1Paths].filter((p) => !s0Paths.has(p)),
  ...[...s1Paths].filter((p) => s0Paths.has(p) && s0Content.get(p) !== s1Content.get(p)),
]);
const committable = new Set([...taskStaged, ...pipelineOutputs]);
const residual = [...s1Paths].filter((p) => !committable.has(p)).sort();
let trackedResidual: string[] = [];

if (residual.length > 0) {
  const disposition = scopedStaging
    ? "left OUT of this commit by scoped staging"
    : "swept INTO this commit by git add -A (WARN-soak opt-out)";
  console.log(
    `${YELLOW}⚠️  Scoped-staging check: ${residual.length} working-tree file(s) were neither staged for this task nor generated by the pipeline — ${disposition}:${RESET}`,
  );
  // T-20261114-007: tracked edits (M/D/R) are the high-risk residual — a forgotten `git add`
  // of real work — so list them under their own header; untracked scratch stays a plain WARN.
  try {
    const trackedRes = await $`git status --porcelain=v1 -z -uall`.quiet().nothrow();
    if (trackedRes.exitCode === 0) {
      const trackedSet = new Set(parseTrackedWorktreeChanges(trackedRes.stdout.toString()));
      trackedResidual = residual.filter((f) => trackedSet.has(f));
    }
  } catch {
    /* visibility only — never block on it */
  }
  const untrackedResidual = residual.filter((f) => !trackedResidual.includes(f));
  if (trackedResidual.length > 0) {
    console.log(`${RED}   TRACKED edits left out of this commit (verify this is intended):${RESET}`);
    trackedResidual.forEach((f) => console.log(`   ${f}`));
  }
  untrackedResidual.forEach((f) => console.log(`   ${f}`));
  console.log(
    `${YELLOW}   Stage task files explicitly with 'git add <file>' before /sync, or gitignore scratch paths.${RESET}`,
  );
  if (!scopedStaging) {
    console.log(
      `${YELLOW}   Exclusion is the default (T-20261001-015) — drop SYNC_SCOPED_STAGING=0 / --warn-staging to leave these out.${RESET}`,
    );
  }
}

if (scopedStaging) {
  // Promotion preview: stage only declared + generated paths. A failed
  // snapshot must abort here — an empty S0 would classify every agent file
  // as pipeline output and silently commit it (fail-closed, same contract
  // as the sensitive-file guard above).
  if (snapshotFailed) {
    console.log(`${RED}❌ Scoped staging could not snapshot the working tree — refusing to stage.${RESET}`);
    console.log(`${YELLOW}   Re-run with --warn-staging to fall back to the WARN-soak behavior.${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
  try {
    if (committable.size > 0) {
      // Staged-deletion handling (spec Amendment 2 §13,
      // docs/designs/2026-09-24-constitution-s33-context-injection-design.md):
      // a path the cached diff records as removed (`D`, or the SOURCE of a
      // staged `R<score>` rename) exists in neither worktree nor index — a
      // plain pathspec `git add` exits 128, and one poisoned pathspec makes
      // the whole batch stage nothing. Those paths are skipped (the index
      // already holds the desired state); present paths stage in one batch;
      // every remaining absent path is attempted per-path — plain add still
      // resolves while the index holds the path (staged-add-whose-worktree-
      // file-vanished). A per-path failure is a true ghost: fail closed
      // rather than silently under-deliver the commit.
      const nsRes = await $`git diff --cached --name-status -z`.quiet().nothrow();
      if (nsRes.exitCode !== 0) throw new Error(nsRes.stderr.toString());
      const indexRemoved = parseCachedNameStatus(nsRes.stdout.toString());
      const skip = [...committable].filter((p) => indexRemoved.has(p)).sort();
      if (skip.length > 0) {
        console.log(
          `${DIM}   scoped staging: skipping ${skip.length} path(s) already removed in the index (staged deletion / rename source) — index state preserved${RESET}`,
        );
      }
      // T-20261117-015 (v1.51.0, design §2): honored paths are excluded from EVERY
      // add batch below — the pre-staged index blob is authoritative for them (the
      // same contract as the indexRemoved skip: the index already holds the desired
      // state). This is the mechanism that keeps a hunk-adjudicated partial
      // registry.json alive through the pipeline instead of being clobbered by the
      // path-level re-add (the 2026-11-17 silent-clobber incident).
      const honored = [...committable].filter((p) => honorSet.has(p)).sort();
      if (honored.length > 0) {
        console.log(
          `${DIM}   scoped staging: honoring the pre-staged index blob for ${honored.length} adjudicated path(s) — no path-level re-add${RESET}`,
        );
        for (const p of honored) console.log(`${DIM}   ${p}${RESET}`);
      }
      const toStage = [...committable]
        .filter((p) => !indexRemoved.has(p))
        .filter((p) => !honorSet.has(p))
        .sort();
      const present = toStage.filter((p) => fs.existsSync(p));
      const absent = toStage.filter((p) => !fs.existsSync(p));
      // B1 (dev-sync 1.50.0, design docs/designs/2026-11-17-root-machinery-batch-design.md
      // §2.2, U-20261116-012 defect 1): a plain `git add` REFUSES an explicitly named
      // ignored path even when the path is tracked (verified on git 2.56.1 — the
      // .zcode/config.json class; `git add -u` stages tracked-but-ignored edits, and the
      // S0∩S1 content-overlap classifier can route one into pipelineOutputs, so such
      // paths DO reach this sweep) — the batch add exited 1 and the catch below killed
      // the whole sync. `.gitignore` negations cannot fix it: a negation cannot
      // re-include a file whose parent directory is excluded (documented gitignore rule,
      // probed). Classify once with two batched queries, then partition:
      //   tracked ∩ ignored → `git add -f`, one DIM log line per path (tracked-status
      //     intent wins; -f is the only accepted pathspec form; every such path is in
      //     the index, so even the absent ones are index-resolvable);
      //   untracked ∩ ignored → WARN + skip, never force-added (scratch stays out; the
      //     WARN makes an unexpected pipeline output in an ignored dir observable);
      //   everything else → the plain batch add, unchanged.
      const trackedSet = new Set<string>();
      const ignoredSet = new Set<string>();
      if (toStage.length > 0) {
        const lsRes = await $`git ls-files -z -- ${toStage}`.quiet().nothrow();
        if (lsRes.exitCode === 0) {
          for (const p of lsRes.stdout.toString().split("\0").filter(Boolean)) trackedSet.add(p);
        }
        // check-ignore exits 0 when at least one path is ignored (stdout names them),
        // 1 when none is, 128 on error — treat non-zero as "no classification" and
        // keep the legacy plain add (fail-closed: an actually-ignored path then hits
        // the add refusal below instead of being silently skipped). Two flags the
        // design's sketch missed (both verified on git 2.56.1): `--no-index` is
        // REQUIRED because default check-ignore silently excludes TRACKED paths
        // from its report — precisely the tracked∩ignored class this partition
        // must find — and `-z` cannot be used in the argv form at all (`-z` is
        // only meaningful with `--stdin`, exit 128 otherwise), so the output is
        // parsed line-wise.
        const ciRes = await $`git check-ignore --no-index -- ${toStage}`.nothrow();
        if (ciRes.exitCode === 0) {
          for (const p of ciRes.stdout.toString().split("\n").filter(Boolean)) ignoredSet.add(p);
        } else if (ciRes.exitCode === 128) {
          console.log(`${YELLOW}   scoped staging: git check-ignore failed — falling back to the plain add${RESET}`);
        }
      }
      const forceStage = toStage.filter((p) => trackedSet.has(p) && ignoredSet.has(p));
      const neverForce = toStage.filter((p) => !trackedSet.has(p) && ignoredSet.has(p));
      if (forceStage.length > 0) {
        for (const p of forceStage) {
          console.log(`${DIM}   scoped staging: tracked-but-ignored: staged with -f (${p})${RESET}`);
        }
        const forceAddRes = await $`git add -f -- ${forceStage}`.nothrow();
        if (forceAddRes.exitCode !== 0) throw new Error(forceAddRes.stderr.toString());
      }
      for (const p of neverForce) {
        // Only PRESENT untracked-ignored paths are skipped here; an ABSENT one has no
        // worktree file to protect — the ghost-path loop below fails closed on it.
        if (fs.existsSync(p)) {
          console.log(
            `${YELLOW}⚠️  ignored path not staged: ${p} — gitignored and untracked; never force-added${RESET}`,
          );
        }
      }
      const normalPresent = present.filter((p) => !forceStage.includes(p) && !neverForce.includes(p));
      if (normalPresent.length > 0) {
        const addRes = await $`git add -- ${normalPresent}`.nothrow();
        if (addRes.exitCode !== 0) throw new Error(addRes.stderr.toString());
      }
      for (const p of absent) {
        // Absent tracked∩ignored paths were already handled by the -f batch above
        // (the worktree deletion is staged; re-attempting the pathspec fatals 128
        // because the staged deletion removed the index entry — verified on git
        // 2.56.1).
        if (forceStage.includes(p)) continue;
        const addRes = await $`git add -- ${p}`.nothrow();
        if (addRes.exitCode !== 0) {
          console.log(
            `${RED}❌ git add failed for '${p}' — path matches neither the worktree nor the index (ghost path; possibly deleted mid-run after the scoped-staging snapshot).${RESET}`,
          );
          console.error(addRes.stderr.toString());
          if (import.meta.main) {
            process.exit(1);
          }
        }
      }
    }
  } catch (e) {
    console.log(`${RED}❌ git add failed: ${e}${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
} else {
  // WARN soak (ADR-0055): keep git add -A so sync behavior is unchanged;
  // the residual listing above is the audit trail of what promotion will
  // start excluding.
  try {
    const addRes = await $`git add -A`.nothrow();
    if (addRes.exitCode !== 0) throw new Error(addRes.stderr.toString());
  } catch (e) {
    console.log(`${RED}❌ git add failed: ${e}${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
}

// ── Step 6.55 — spec-registry dangling-reference gate (T-20261117-015, spec
// docs/designs/2026-11-18-dev-sync-hunk-staging-design.md §3) ──────────────────
// The 2026-11-17 audit-fix landing shipped a registry hunk whose
// sync-auto-detection entry had NO entry JSON in the commit — every pre-commit
// gate passed and only push-time review caught it (memory/2026-11-17.md, PR
// #2073). Cheap commit-time gate: when the registry is landing in THIS commit,
// every entry's one-file-per-spec entry JSON (docs/specs/entries/<id>.json) and
// its design `file` target must exist in the resulting commit. Existence =
// a blob in the index, or a blob in HEAD not removed by this landing (staged
// deletion / rename source). Nothing stages between step 6.5 and the commit
// (the step-6.9 invariant), so the index read here IS the commit.
// Pure detection: scripts/lib/spec-landing.ts (one derivation, two callers).
try {
  const regDiffRes = await $`git diff --cached --name-only -z -- ${SPEC_REGISTRY_PATH}`.quiet().nothrow();
  if (regDiffRes.exitCode !== 0) throw new Error(regDiffRes.stderr.toString());
  const registryLanding = regDiffRes.stdout.toString().split("\0").filter(Boolean).length > 0;
  if (!registryLanding) {
    console.log(
      `${DIM}✓ Step 6.55: spec registry not landing in this commit — dangling-reference gate skipped${RESET}`,
    );
  } else {
    const stagedRegRes = await $`git show :${SPEC_REGISTRY_PATH}`.quiet().nothrow();
    if (stagedRegRes.exitCode !== 0) {
      throw new Error(`cannot read the staged registry blob: ${stagedRegRes.stderr.toString().trim()}`);
    }
    const entries = parseRegistryEntries(stagedRegRes.stdout.toString());
    // Three batched spawns, then a sync predicate over sets (design §5 test plan
    // keeps the predicate pure; this step only materializes it).
    const required = [...new Set(entries.flatMap((entry) => requiredPathsForEntry(entry)))];
    const idxSet = new Set<string>();
    // v1.37.1 (T-20261121 Windows argv fix): `git ls-files -z -- ${required}`
    // passed all 810 required paths in ONE spawn — 52KB of argv, past the
    // ~32KB Windows command-line limit ("bun: File name too long"). Chunk the
    // spawn at 64 paths (~8KB) so the gate works on Windows at any registry
    // size; results are unioned into the same idxSet (pure read, same
    // semantics). Unix was never affected.
    const LS_FILES_CHUNK = 64;
    for (let i = 0; i < required.length; i += LS_FILES_CHUNK) {
      const chunk = required.slice(i, i + LS_FILES_CHUNK);
      const lsRes = await $`git ls-files -z -- ${chunk}`.quiet().nothrow();
      if (lsRes.exitCode !== 0) throw new Error(lsRes.stderr.toString());
      for (const p of lsRes.stdout.toString().split("\0").filter(Boolean)) idxSet.add(p);
    }
    const headTreeRes = await $`git ls-tree -r --name-only -z HEAD`.quiet().nothrow();
    if (headTreeRes.exitCode !== 0) throw new Error(headTreeRes.stderr.toString());
    const headSet = new Set(headTreeRes.stdout.toString().split("\0").filter(Boolean));
    const rmRes = await $`git diff --cached --name-status -z`.quiet().nothrow();
    if (rmRes.exitCode !== 0) throw new Error(rmRes.stderr.toString());
    const removedInIndex = parseCachedNameStatus(rmRes.stdout.toString());
    const existsInCommit = (p: string): boolean => idxSet.has(p) || (headSet.has(p) && !removedInIndex.has(p));
    const dangling = danglingSpecRefs(entries, existsInCommit);
    if (dangling.length > 0) {
      console.log(
        `${RED}❌ Step 6.55: spec-registry dangling-reference gate FAILED — ${dangling.length} required path(s) will NOT exist in this commit:${RESET}`,
      );
      for (const d of dangling) console.log(`   ${d}`);
      console.log(
        `${YELLOW}   Repair: stage the entry JSON (git add docs/specs/entries/<id>.json) or strip the entry${RESET}`,
      );
      console.log(
        `${YELLOW}   from the staged registry hunk (git apply --cached / --honor-staged), then re-run dev-sync.${RESET}`,
      );
      if (import.meta.main) {
        process.exit(1);
      }
    }
    console.log(
      `${GREEN}✓ Step 6.55: spec registry landing — ${entries.length} entr(ies), no dangling references${RESET}`,
    );
  }
} catch (e) {
  console.log(`${RED}❌ Step 6.55 (spec-registry dangling-reference gate) failed: ${e}${RESET}`);
  if (import.meta.main) {
    process.exit(1);
  }
}

// ── Step 6.9 — final message composition (T-20261028-012, spec
// docs/designs/2026-10-28-dev-sync-staged-count-design.md) ────────────────────
// The step-1 composition is authoritative for the language gate, the memory
// summary, and the branch slug — but not for the commit: caller classes that
// stage via step 6.5 present an empty index at step 1. Immediately after
// staging completes the index holds exactly what the commit below will
// contain, so the message is re-derived from it here.
// Invariant: nothing stages after this point (mirrors the step-1 snapshot
// comment this step corrects).
try {
  const finalStagedRes = await $`git diff --cached --name-only -z`.quiet().nothrow();
  if (finalStagedRes.exitCode !== 0) throw new Error(finalStagedRes.stderr.toString());
  const finalStagedPaths = finalStagedRes.stdout.toString().split("\0").filter(Boolean);
  const finalMsg = composeCommitMessage(originalMsg, finalStagedPaths);
  if (finalMsg !== msg) {
    // Fail-closed language re-check — same gate wording as step 1 (derived
    // messages are English by construction; caller-supplied ones already
    // passed, so this only fires on a corrupted re-derivation).
    if (hasNonEnglish(finalMsg)) {
      console.log(`${RED}❌ Commit message / PR title must be written in English (CONSTITUTION.md §3).${RESET}`);
      console.log(`${YELLOW}   Translate the message and re-run: /sync "<english message>"${RESET}`);
      if (import.meta.main) {
        process.exit(1);
      }
    }
    // (a) Rewrite THIS branch's session-summary header (T-20261207-017 D2, spec
    // docs/designs/2026-12-07-devsync-branch-aware-memory-arms-design.md): a
    // block's identity is its marker, not its text. A text-only match can land
    // on another branch's LANDED block (PR #2463: 11 -> 12 files rewritten in
    // pr/20261207-exec-closure-merge-gate's block), so the rewrite is confined to
    // a hit whose marker equals this run's branch ref. A foreign or markerless
    // match is left byte-identical and logged; an unresolved ref rewrites
    // nothing (fail closed).
    if (fs.existsSync(memoryFile)) {
      const memoryBefore = fs.readFileSync(memoryFile, "utf-8");
      const hits = findSessionSummaryHits(memoryBefore, msg);
      const own = sessionBranch === "" ? undefined : hits.find((h) => h.branch === sessionBranch);
      if (own !== undefined) {
        // Line-index write — the block's heading/sections are untouched, and a
        // CRLF checkout keeps its line ending.
        const lines = memoryBefore.split("\n");
        const current = lines[own.lineIndex + 1] ?? "";
        lines[own.lineIndex + 1] = current.endsWith("\r") ? `${finalMsg}\r` : finalMsg;
        fs.writeFileSync(memoryFile, lines.join("\n"), "utf8");
        console.log(
          `${CYAN}ℹ️  step 6.9: commit message re-derived from the final staged set — memory session-summary header updated for branch '${sessionBranch}' ("${msg}" → "${finalMsg}")${RESET}`,
        );
      } else if (hits.length > 0) {
        console.log(
          `${YELLOW}⚠️  step 6.9: memory session-summary header NOT updated — the block carrying this subject belongs to ${describeSessionHitOwners(hits)} and this run is on ${sessionBranch === "" ? "an unresolved branch ref" : `branch '${sessionBranch}'`}; the foreign block is left byte-identical${RESET}`,
        );
      }
    }
    // (b) Refresh the MEMORY.md index with the final message.
    await $`bun run scripts/sync-md.ts ${date} "${finalMsg}"`;
    // (c) Re-stage the corrected memory bytes (step 6.5 staged them as
    // pipeline outputs; the index must carry the corrected content).
    const restageRes = await $`git add -- ${memoryFile} memory/MEMORY.md`.nothrow();
    if (restageRes.exitCode !== 0) throw new Error(restageRes.stderr.toString());
    // (d) The commit and the PR title below proceed with the final message.
    msg = finalMsg;
  }
} catch (e) {
  console.log(`${RED}❌ step 6.9 (final message composition) failed: ${e}${RESET}`);
  if (import.meta.main) {
    process.exit(1);
  }
}

const syncContext = crypto.randomUUID();
process.env.SYNC_ACTIVE = "1";
process.env.DEV_SYNC_CONTEXT = syncContext;
// Write to git repo root — hooks run from there, not from CWD
const repoRootResult = await $`git rev-parse --show-toplevel`.quiet().nothrow();
const repoRoot = repoRootResult?.stdout?.toString().trim() || "";

// Sweep stale sync-context files left behind by a killed/crashed run. Each run's
// filename is unique (embeds its own UUID), so — unlike the old fixed-name scheme,
// where the next run's write silently overwrote a stale leftover — an interrupted
// run's file is never reclaimed on its own and would otherwise accumulate forever.
const STALE_MS = 60 * 60 * 1000; // 1 hour — generous margin over any real sync run
try {
  const sweepDir = repoRoot || ".";
  for (const entry of fs.readdirSync(sweepDir)) {
    if (!/^\.sync_context\..+\.tmp$/.test(entry)) continue;
    const entryPath = path.join(sweepDir, entry);
    try {
      if (Date.now() - fs.statSync(entryPath).mtimeMs > STALE_MS) {
        fs.unlinkSync(entryPath);
      }
    } catch {
      /* another process may have already removed it — ignore */
    }
  }
} catch (err) {
  console.error(`[dev-sync] Error: ${err}`);
}

// Filename is unique per run (embeds the context UUID) — a shared fixed name
// would race when two /sync runs overlap in the same repo (e.g. concurrent
// Agent Teams teammates), letting one run's commit validate against another's token.
const tmpFileName = `.sync_context.${syncContext}.tmp`;
process.env.DEV_SYNC_CONTEXT_FILE = tmpFileName;
const tmpPath = repoRoot ? path.join(repoRoot, tmpFileName) : tmpFileName;
fs.writeFileSync(tmpPath, syncContext);

const cleanupTmp = () => {
  try {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  } catch (err) {
    console.error(`[dev-sync] Error: ${err}`);
  }
};
process.on("exit", cleanupTmp);

try {
  const commitRes = await (msgBody ? $`git commit -m ${msg} -m ${msgBody}` : $`git commit -m ${msg}`).nothrow();
  cleanupTmp();
  if (commitRes.exitCode !== 0) throw new Error(commitRes.stderr.toString());
} catch (e) {
  cleanupTmp();
  console.log(`${RED}❌ git commit failed: ${e}${RESET}`);
  if (import.meta.main) {
    process.exit(1);
  }
}

const pushRetry = await withRetry(
  () => $`git push -u origin ${branch}`.nothrow(),
  {
    ...DEFAULT_CONFIG,
    maxRetries: 3,
    initialDelay: 1000,
    isSuccess: (r: unknown) => typeof r === "object" && r !== null && (r as { exitCode: number }).exitCode === 0,
  },
  "git push",
);
const pushProc = pushRetry.result as { exitCode: number; stderr: { toString(): string } } | undefined;
if (!pushRetry.success) {
  const errMsg = pushProc?.stderr.toString().trim() || pushRetry.lastError?.message || "unknown error";
  console.log(`${RED}❌ git push failed: ${errMsg}${RESET}`);
  if (import.meta.main) {
    process.exit(1);
  }
}

// 6.7 Fresh-repo remote bootstrap (T-20260926-031, spec
// docs/designs/2026-09-26-dev-sync-unborn-main-bootstrap-design.md).
// The first /sync in a brand-new project pushes a pr/* branch to an EMPTY
// remote: no origin/main exists, so `gh pr create` has no base branch and the
// flow dead-ends — while the pre-push hook (by design) blocks every direct
// push to main, so main is unreachable. Seed origin/main with a minimal
// README through the GitHub Contents API — a server-side commit, the same
// one the web UI's "initialize with a README" creates; it is NOT a git push,
// so the PR-only-main control holds, and all real content still lands through
// the reviewed PR. Then merge the seed into the PR branch (unrelated
// histories; `-X ours` keeps the PR branch's README in the add/add) and
// re-push. No-op whenever origin/main already exists — every normal repo
// skips this block entirely.
const lsRemoteMain = await $`git ls-remote --heads origin main`.quiet().nothrow();
const remoteMainExists = lsRemoteMain.exitCode === 0 && lsRemoteMain.stdout.toString().trim().length > 0;
if (!remoteMainExists) {
  console.log(
    `${CYAN}ℹ️  origin/main does not exist yet — running fresh-repo bootstrap (seed main, merge into '${branch}', re-push)${RESET}`,
  );
  const remoteUrlRes = await $`git remote get-url origin`.quiet().nothrow();
  const remoteUrl = remoteUrlRes.stdout.toString().trim();
  const slugMatch = remoteUrl.match(/github\.com[:/](.+\/.+?)(?:\.git)?$/i);
  if (!slugMatch) {
    console.error(
      `${RED}❌ Fresh-repo bootstrap failed: origin '${remoteUrl}' is not a GitHub slug, cannot seed origin/main.${RESET}`,
    );
    console.error(
      `${YELLOW}   Seed main manually (or point origin at GitHub), then re-run /sync to open the PR.${RESET}`,
    );
    if (import.meta.main) {
      process.exit(1);
    }
  }
  const repoSlug = slugMatch![1];
  const ghAuth = await $`gh auth status`.quiet().nothrow();
  if (ghAuth.exitCode !== 0) {
    console.error(
      `${RED}❌ Fresh-repo bootstrap failed: gh is not authenticated, cannot seed origin/main on ${repoSlug}.${RESET}`,
    );
    console.error(`${YELLOW}   Run 'gh auth login', or seed main manually, then re-run /sync.${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
  const repoName = repoSlug.split("/")[1] || repoSlug;
  const seedB64 = Buffer.from(
    `# ${repoName}\n\nBootstrap seed commit created before the first /sync PR merged. See the PR history for the initial import.\n`,
  ).toString("base64");
  const seedRes =
    await $`gh api repos/${repoSlug}/contents/README.md -X PUT -f message=${"chore: repo bootstrap seed (pre-first-sync)"} -f content=${seedB64} --jq .commit.sha`
      .quiet()
      .nothrow();
  if (seedRes.exitCode !== 0) {
    console.error(`${RED}❌ Fresh-repo bootstrap failed: could not seed origin/main on ${repoSlug}.${RESET}`);
    console.error(`${YELLOW}   ${seedRes.stderr.toString().trim().split("\n")[0] || "gh api error"}${RESET}`);
    console.error(`${YELLOW}   Seed main manually, then re-run /sync to open the PR.${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
  const fetchSeed = await $`git fetch origin main`.quiet().nothrow();
  const mergeSeed =
    fetchSeed.exitCode === 0
      ? await $`git merge origin/main --allow-unrelated-histories -X ours --no-edit`.nothrow()
      : { exitCode: 1, stderr: fetchSeed.stderr };
  if (mergeSeed.exitCode !== 0) {
    console.error(
      `${RED}❌ Fresh-repo bootstrap failed: merging the seed into '${branch}' did not resolve cleanly.${RESET}`,
    );
    console.error(`${YELLOW}   ${(mergeSeed.stderr?.toString() ?? "").trim().split("\n")[0]}${RESET}`);
    console.error(
      `${YELLOW}   Resolve the conflict on '${branch}', push, then re-run /sync (step 7 will open the PR).${RESET}`,
    );
    if (import.meta.main) {
      process.exit(1);
    }
  }
  const rePush = await $`git push origin ${branch}`.nothrow();
  if (rePush.exitCode !== 0) {
    console.error(`${RED}❌ Fresh-repo bootstrap failed: re-push of '${branch}' was rejected.${RESET}`);
    console.error(`${YELLOW}   ${rePush.stderr.toString().trim().split("\n")[0]}${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
  console.log(
    `${GREEN}✓ Fresh-repo bootstrap complete: origin/main seeded, '${branch}' carries the seed merge — continuing to PR creation${RESET}`,
  );
}

// 7. Generate PR body and open PR — but skip creation if an OPEN PR already exists
// for this branch (e.g. re-running /sync to push a follow-up commit onto an open PR).
// The push above already updated it; calling `gh pr create` again would just fail
// with "a pull request ... already exists", masking the fact that the commit/push
// actually succeeded.
// `gh pr view <branch>` resolves to ANY PR for that branch regardless of state —
// on a reused branch name whose earlier PR was already MERGED/CLOSED, that lookup
// still "succeeds" and this step would wrongly report "no new PR needed" while the
// new commits sit with zero PR coverage. Must check state explicitly.
const existingPrRes =
  await $`gh pr view ${branch} --json url,state --jq "if .state == \"OPEN\" then .url else \"\" end"`.quiet().nothrow();
let existingPrUrl = existingPrRes.exitCode === 0 ? existingPrRes.stdout.toString().trim() : "";
// REST fallback (promoted from Projects/co-abap's LOCAL-PATCH, lost in the 0.18.0
// wave and re-landed here): cloud sessions return 403/GraphQL errors on
// `gh pr view/create`, which would make this step read "no PR" and try to create
// a duplicate. Detect the blocked shape and resolve the open PR via the REST API.
const isGraphqlBlocked = (r: { exitCode: number; stderr: { toString(): string } } | null): boolean =>
  !!r && r.exitCode !== 0 && /403|GraphQL/i.test(r.stderr.toString());
if (!existingPrUrl && isGraphqlBlocked(existingPrRes)) {
  const originUrl = await $`git remote get-url origin`.quiet().nothrow();
  const slugMatch = originUrl.stdout
    .toString()
    .trim()
    .match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/);
  if (slugMatch) {
    const prsEndpoint = `repos/${slugMatch[1]}/pulls?head=${slugMatch[1].split("/")[0]}:${branch}&state=open`;
    const prsJqExpr = '.[0].html_url // ""';
    const rest = await $`gh api ${prsEndpoint} --jq ${prsJqExpr}`.quiet().nothrow();
    if (rest.exitCode === 0) {
      const restUrl = rest.stdout.toString().trim();
      if (restUrl) {
        console.log(`${YELLOW}⚠️  gh pr view blocked (403/GraphQL) — resolved via REST fallback${RESET}`);
        existingPrUrl = restUrl;
      }
    }
  }
}

if (existingPrUrl) {
  console.log(`${GREEN}✓ PR already exists for '${branch}' — commit pushed, no new PR needed:${RESET}`);
  console.log(`  ${existingPrUrl}`);
} else {
  // PR body selection:
  //   1. --body-file provided by the agent (skills/sync/SKILL.md) → validate
  //      English, submit via `gh pr create --body-file` (no shell escaping).
  //   2. gen-pr-body.ts template fallback (commit message + file list).
  //   3. .github/pull_request_template.md.
  //   4. gh pr create --fill.
  let prBody = "";
  let bodySourceFile = "";
  if (bodyFilePath) {
    if (!fs.existsSync(bodyFilePath)) {
      console.log(`${YELLOW}⚠️  --body-file not found (${bodyFilePath}) — falling back to template/--fill${RESET}`);
    } else {
      const agentBody = fs.readFileSync(bodyFilePath, "utf-8").trim();
      if (!agentBody) {
        console.log(`${YELLOW}⚠️  --body-file is empty — falling back to template/--fill${RESET}`);
      } else {
        // Same English gate as the commit message above.
        if (hasNonEnglish(agentBody)) {
          console.log(
            `${RED}❌ Agent-written PR body must be written in English (${fs.existsSync("CONSTITUTION.md") ? "CONSTITUTION.md §3" : "docs/context.md §3"}).${RESET}`,
          );
          console.log(`${YELLOW}   Regenerate the body in English and re-run /sync.${RESET}`);
          if (import.meta.main) {
            process.exit(1);
          }
        }
        prBody = agentBody;
        bodySourceFile = bodyFilePath;
      }
    }
  }

  if (!prBody) {
    // Note: msg already passed the language gate above, so a non-zero exit here
    // means gen-pr-body.ts hit a non-language failure — safe to fall back to the
    // template/--fill paths below, but surface the reason instead of silently
    // swallowing it.
    try {
      const genRes = await $`bun run scripts/gen-pr-body.ts "${msg}"`.quiet().nothrow();
      if (genRes.exitCode !== 0) {
        console.log(`${YELLOW}⚠️  gen-pr-body.ts failed — falling back to template/--fill:${RESET}`);
        console.log(genRes.stderr.toString().trim());
      }
      prBody = genRes.stdout.toString().trim();
    } catch (err) {
      console.error(`[dev-sync] Error: ${err}`);
    }
  }

  // T-20261012-011: the PR title represents the FULL branch-vs-main
  // surface — when the branch carries prior commits, the staged set
  // under-represents it (PR #1509's 45-file branch re-landed via a
  // 1-file PR #1510). If the caller message is weak, re-derive it from
  // the full main...HEAD diff before creating the PR.
  let prTitle = msg;
  try {
    const fullDiffRes = await $`git diff --name-only origin/main...HEAD -z`.quiet().nothrow();
    if (fullDiffRes.exitCode === 0 && isWeakCommitMessage(prTitle)) {
      const diffPaths = fullDiffRes.stdout.toString().split("\0").filter(Boolean);
      if (diffPaths.length > 0) {
        prTitle = deriveCommitMessage(diffPaths);
        if (prTitle !== msg) {
          console.log(`${CYAN}ℹ️  PR title derived from the full branch-vs-main diff: ${prTitle}${RESET}`);
        }
      }
    }
  } catch (err) {
    console.log(`${YELLOW}⚠️  full-diff title derivation skipped (${String(err).split("\n")[0]})${RESET}`);
  }

  let prCreateRetry: Awaited<ReturnType<typeof withRetry>>;
  if (bodySourceFile) {
    prCreateRetry = await withRetry(
      () => $`gh pr create --title ${prTitle} --body-file ${bodySourceFile}`.nothrow(),
      {
        ...DEFAULT_CONFIG,
        maxRetries: 3,
        initialDelay: 1000,
        isSuccess: (r: unknown) => typeof r === "object" && r !== null && (r as { exitCode: number }).exitCode === 0,
      },
      "gh pr create",
    );
  } else if (prBody) {
    prCreateRetry = await withRetry(
      () => $`gh pr create --title ${msg} --body ${prBody}`.nothrow(),
      {
        ...DEFAULT_CONFIG,
        maxRetries: 3,
        initialDelay: 1000,
        isSuccess: (r: unknown) => typeof r === "object" && r !== null && (r as { exitCode: number }).exitCode === 0,
      },
      "gh pr create",
    );
  } else if (fs.existsSync(path.join(".github", "pull_request_template.md"))) {
    const prTpl = fs.readFileSync(path.join(".github", "pull_request_template.md"), "utf-8");
    prCreateRetry = await withRetry(
      () => $`gh pr create --title ${msg} --body ${prTpl}`.nothrow(),
      {
        ...DEFAULT_CONFIG,
        maxRetries: 3,
        initialDelay: 1000,
        isSuccess: (r: unknown) => typeof r === "object" && r !== null && (r as { exitCode: number }).exitCode === 0,
      },
      "gh pr create",
    );
  } else {
    prCreateRetry = await withRetry(
      () => $`gh pr create --fill`.nothrow(),
      {
        ...DEFAULT_CONFIG,
        maxRetries: 3,
        initialDelay: 1000,
        isSuccess: (r: unknown) => typeof r === "object" && r !== null && (r as { exitCode: number }).exitCode === 0,
      },
      "gh pr create",
    );
  }

  if (!prCreateRetry.success) {
    const errMsg = prCreateRetry.lastError?.message || "unknown error";
    console.log(`${RED}❌ gh pr create failed: ${errMsg}${RESET}`);
    if (import.meta.main) {
      process.exit(1);
    }
  }
}

// T-20261114-007: repeat tracked residual in one line AFTER the PR step so it cannot scroll away.
if (import.meta.main && trackedResidual.length > 0) {
  console.log(
    `${YELLOW}⚠️  ${trackedResidual.length} tracked file(s) were left OUT of this PR: ${trackedResidual.slice(0, 10).join(", ")}${trackedResidual.length > 10 ? ", ..." : ""}${RESET}`,
  );
}
