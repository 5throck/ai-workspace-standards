# Skill-Surface Pre-Convergence in /sync

- **Spec ID:** `2026-12-14-skill-surface-preconvergence-design`
- **Status:** Implemented
- **Date:** 2026-12-14
- **Scope:** `scripts/dev-sync.ts` (L0+L1, v1.67.0 — steps 3.89c, 4.6, 4.62b) · `scripts/sync-skill-registries.ts` (L0, v1.1.0) · `scripts/helpers/skills-registry.ts` (L0+L1, v1.3.0) · `scripts/sync-skills.ts` (L0+L1, v1.12.0) · `scripts/sync-skills-to-l2.ts` (L0, v2.1.0) · `tests/unit/dev-sync-pipeline-order.test.ts` (v1.1.0) · `tests/unit/skill-registry-sync.test.ts` (v1.1.0) · `tests/unit/sync-skills.test.ts` (v1.4.0)
- **Tickets:** `T-20261214-001` (sync-skills `--dry-run` false safety promise), `T-20261214-002` (convergence gaps)
- **Related:** `docs/designs/2026-09-25-registry-policy-completeness-design.md` (W5: registry convergence as step 4.63) · `docs/designs/2026-11-28-origin-l2-drift-design.md` (§3.3/§3.4: L2-STALE heal, fork declarations) · `docs/designs/2026-11-22-dev-sync-skill-graph-preconvergence-design.md` (the 3.89 precedent this design follows) · validate-templates checks `CV-02`, `VA-07`, `VA-08`, `C-CM-03`, `C-CM-03b`

## Summary

A skill version bump touches four registries that no single step converged, and every one of
them is read by a gate that runs **before** the step that would have fixed it. `/sync` stopped
four times on same-class pre-convergence failures (CV-02 same-version content change, SKILLS.md
registry drift, an undeclared L2 shadow, a stale common-contract version) plus one variant
mirror failure (VA-07), and each stop was reachable only by a hand edit between runs.

This design moves the convergence ahead of the gates: a single **step 3.89c** heals the L1→L2
skill shadows and converges every skill registry (including a new generator for
`docs/templates/common-contract.json`) before the blocking 3.9 gate, step **4.6** refreshes the
variant template platform mirrors in the same pass as the root ones, and step **4.62b** re-runs
the shadow heal after the cascade re-publish so a bump converges in **one** run. Step 4.63 keeps
its final-pass role and its fatal-in-L0 posture.

The pipeline already uses exactly this shape three times — 3.85/4.7 (VERSION_MANIFEST),
3.89/4.65 (skill graph), 4.5/4.62 (L0→L1 propagation). 3.89c/4.62b is the fourth instance, not a
new mechanism.

## Problem

Four distinct defects, each verified in the code on 2026-12-14:

1. **Registry convergence after the gate that reads it.** `skills/SKILLS.md` version /
   `last_reviewed` convergence is step 4.63; the blocking 3.9 spec-check
   (`audit.ts --spec-check --lifecycle-only`) reads the registry first. Any version bump whose
   frontmatter and registry row disagreed therefore failed the gate, and the step that fixes it
   was unreachable in that run.
2. **No L1→L2 reconciler in the pipeline.** `dev-sync.ts` contained **zero** references to
   `sync-skills-to-l2.ts`. Undeclared variant shadows (a variant copy of a common skill) drifted
   silently: no step reported them and no step healed them, so `validate-templates` CV-02
   (`same-version-content-change`) could fail in CI on a surface `/sync` never wrote.
3. **Variant platform mirrors never refreshed.** Step 4.6 ran bare `sync-skills.ts` (workspace
   root only, by that script's documented default). The root `.claude/.gemini/.agents/.codex/
   .hermes` trees advanced while every `templates/co-*` mirror kept its previous content, so
   `VA-07 collectMirrorVersionMismatches` compared two versions of the same skill that no step
   reconciled.
4. **`common-contract.json` had no generator.** `C-CM-03` (contract `common_skills` version vs
   the `templates/common` frontmatter) and `C-CM-03b` (contract `common_platform_skills` version
   vs every declared platform-tree copy, plus cross-section equality for double-registered
   skills) were hand-maintained. Nothing wrote the file, so every bump needed a manual edit — the
   fourth of the four hand edits the ticket names.

A fifth defect sits in the same class and is fixed in the same landing: `sync-skills.ts`
accepted `--dry-run` **silently and then applied in full** (`T-20261214-001`). An operator who
believed they were previewing a 100-file mirror rewrite had no signal. A safety promise that is
not implemented is worse than no flag, because it removes the operator's reason to check.

## Design

### D1 — Step 3.89c: skill-surface pre-convergence (before the 3.9 gate)

Placed between 3.89b (ticket reconcile) and 3.9, in the established "regeneration step family"
(3.85 VERSION_MANIFEST, 3.86 generators, 3.89 skill graph). Two passes, in order:

| Pass | Command | Failure posture |
|------|---------|-----------------|
| (a) L1→L2 shadow heal | `bun scripts/sync-skills-to-l2.ts --apply` | WARN (non-fatal) |
| (b) registry + contract convergence | `bun scripts/sync-skill-registries.ts` (apply) | WARN (non-fatal); 4.63 keeps fatal-in-L0 |

Both are `existsSync`-guarded: `sync-skills-to-l2.ts` and `sync-skill-registries.ts` are L0-only
files, so a delivered project copy of dev-sync skips the passes cleanly rather than failing on a
missing script.

**Why non-fatal.** The 3.85/3.89 contract: a pre-convergence failure is a WARN, and the residual
drift is still caught by the blocking gate it precedes. Making the pre-pass fatal would convert
a self-healing pipeline into a second way to fail, and 4.63 already owns the fatal posture for
registries once the tree is final.

### D2 — The shadow heal is gated on the change set (explicit, documented)

A full unscoped `--apply` walks every `templates/common` skill against every `co-*` variant. That
is the right thing to do when a skill surface moved and pointless I/O otherwise, so
`convergeL2SkillShadows()` probes this run's change set with
`git status --porcelain=v1 -z -uall` and runs only when a path matches
`^(?:skills/|templates/[^/]+/skills/)`. Two deliberate choices:

- **`-z` framing**, not column slicing — a path containing a space must not be misread, and a
  rename's second NUL field is harmlessly re-tested.
- **Fail open**: an unreadable change set runs the heal anyway. The heal is idempotent and
  non-fatal, and skipping it on a probe failure would re-create the silent-drift class this
  design exists to remove. The skip decision is always logged, so "why did nothing heal?" is
  answerable from the run output.

### D3 — Step 4.62b: the same heal re-runs after the cascade re-publish

A pre-3.9 heal can only see `templates/common` **as it stood before** 4.5/4.62 rewrote it from
this run's root `skills/`. With only the pre-3.9 pass, a bumped skill heals on the **next** run —
which is the "converge by hand between runs" defect, just moved. 4.62b runs between 4.62 (the
cascade re-publish, after which `templates/common` is final) and 4.63, so:

```
3.89c  heal (pre-gate)        → gate 3.9 sees a converged tree
4.5    propagate root→common
4.6    sync-skills --all-variants  → variant platform mirrors
4.62   cascade re-publish          → common platform copies
4.62b  heal (post-cascade)    → variant shadows converge to the NEW common
4.63   registries (final)
```

Both calls share one helper, so the safety model cannot drift between them. A converged second
pass is a no-op (the script classifies `in-sync` and writes nothing).

### D4 — Step 4.6 passes `--all-variants` at a workspace root only

`syntax: bun scripts/sync-skills.ts --all-variants` targets the root **plus** every
`templates/co-*` **plus** `templates/common`. Gated on `isWorkspaceRoot && fs.existsSync("templates")`:

- workspace root → `--all-variants` (VA-07 healed in-run),
- delivered project (no `templates/` tree) → the unchanged bare invocation.

The first such run can add many mirrored files (observed class: 100 under
`templates/co-security/.{agents,claude,codex,gemini,hermes}/skills/security-audit/`). That is the
debt being paid, it is reviewable in the PR diff, and the step now prints the write count so the
size is visible in the log rather than a surprise in the diff (`T-20261214-001`'s own evidence is
exactly this tree appearing as "untracked files nobody expected").

### D5 — `common-contract.json` generator (surface 5 of the registry script)

`sync-skill-registries.ts` gains surface 5; the pure core lives in
`scripts/helpers/skills-registry.ts` so the CLI (`apply`/`--dry-run`) and the shared `--check`
core (`collectWorkspaceRegistryFindings`, consumed by validate-templates VA-08) read one
derivation:

| Entry | Version source | Unresolvable ⇒ |
|-------|----------------|----------------|
| `common_skills.<name>` | the entry's declared `source` SKILL.md (default `skills/<name>/SKILL.md`); the `templates/common` copy is read too and a disagreement is named | finding, untouched |
| `common_platform_skills.<name>` | **every** declared `*_source` copy under `templates/common/` must exist, parse, and agree; a double-registered skill must also agree with `common_skills` | finding, untouched |

Two rules are deliberate:

- **`source` is authoritative for `common_skills`, not the `templates/common` copy.** The root
  `skills/` tree is the SSOT; the `templates/common` copy is its propagation target. Reading the
  target would let an unsanctioned hand edit to L1 silently rewrite the contract, and would lag
  by one pipeline step (3.89c runs before 4.5 propagates).
- **Never guess.** Divergent platform copies, a missing copy, or a cross-section disagreement is
  reported (`contract-divergent`) and the entry is left byte-identical. A human resolves two real
  copies that disagree; an automated pick-a-winner would launder the divergence into a green
  gate.

Byte fidelity: the file round-trips through `JSON.parse`/`JSON.stringify(…, null, 2)`
byte-identically (verified on the live file), so a converged plan returns the original bytes and
only version cells move. The plan is computed as `before`/`after` strings and written by the CLI,
so `--dry-run` and `--check` share the exact code path.

Not in scope: the contract's own top-level `version` and `common_agents` (`C-CM-03a`). The ticket
names **skill** versions; an agent-version generator is a symmetric follow-up with its own
evidence, and widening this landing would mix an unimplemented surface into a convergence fix.

### D6 — `sync-skills.ts`: strict argv + a real `--dry-run` (`T-20261214-001`)

- `parseArgs()` replaces the index-based `resolveTargetRoots()` scan. Every token must be
  `--dir`, `--all-variants`, `--dry-run`, `--help`/`-h`; anything else throws `UsageError` and the
  CLI exits **2** with the usage block. `--dir` and `--all-variants` are mutually exclusive
  (previously `--dir` silently won). A missing `--dir` value stays a hard error.
- `--dry-run` threads a `dryRun` flag through `syncSkills()`. Every write point — the five
  platform `mkdir`s, Phase 1 copies, the Phase 1c retired-mirror `rm`, the managed-mirror
  manifest, the Phase 1b command mirror, the Phase 2 back-sync — reports instead of acting, and
  the run returns the planned list. The manifest write is only planned when the serialized
  content actually differs (a converged dry run reports nothing).
- **No lock in dry-run.** `acquireLock()` itself writes `.sync-skills.lock`; a preview that
  mutates nothing has nothing to serialize, so taking a lock would contradict the flag's promise.
- Exit codes are documented in the usage block: `0` ok · `1` sync error · `2` usage error. Default
  output for a real run is unchanged (`act()` emits the same `-> Synced …` lines).

## Alternatives considered

1. **Move 4.63 ahead of 3.9 (rename, single pass).** Rejected: 4.63 must run *after* 4.62, because
   the registries describe `templates/common` as it exists post-propagation. A single pre-gate pass
   would converge against stale L1 bytes. The two-pass shape is the only one that is correct at
   both points.
2. **Make the shadow heal fatal.** Rejected: it would fail on rows the script *refuses by design*
   (declared forks, same-version content changes needing a human ruling). A refusal is a
   legitimate outcome; turning it into a hard stop re-creates the manual dance.
3. **Unscoped `--apply` in `sync-skills-to-l2.ts` left as a usage error + a per-variant loop in
   dev-sync.** Rejected: N spawns, duplicated enumeration, and dev-sync would carry variant
   knowledge the script already has. Allowing a mode flag alone to enumerate is the smaller,
   testable change — and it matches what `--check-drift` already did. Its refusal/exit matrix is
   deliberately left untouched: `tests/unit/sync-skills-l2-drift.test.ts` pins "apply against a
   declared fork is REFUSED" (exit 1, no write), so dev-sync classifies the refusal text instead
   of the script weakening a landed safety pin.
4. **Read `templates/common` for `common_skills` versions (the gate's comparison target).**
   Rejected for the SSOT-lag and silent-edit reasons in D5.
5. **A second `sync-skills.ts --all-variants` invocation instead of replacing 4.6's.** Rejected:
   two processes racing the same lock for the same work; the root run is a subset of
   `--all-variants`.

## Risks and mitigations

| Risk | Mitigation |
|------|-----------|
| 4.6 `--all-variants` produces a large first diff (co-security 100-file class) | Expected and reported: the step prints the mirror write count; the diff is reviewable and converges to no-op afterwards |
| A shipped-behaviour change in `sync-skills-to-l2.ts` apply semantics | Narrowed: only declared-fork rows stop failing; every refusal path still refuses and every write rule is unchanged (byte-copy/heal split untouched) |
| Registry pre-pass writes during the 3.x band | Precedent: 3.85/3.86/3.89 already write (regeneration family); the 3.x "read-only" contract binds the ticket-store gates (3.89b), not convergence |
| Change-set probe mis-detects (e.g. a skills edit made before the probe) | The probe runs at 3.89c after step 2's memory write and reads the live worktree with `-uall`; probe failure fails open |
| A `--dry-run` caller expects an old silent apply | That behaviour was the defect; the exit-2 usage error is the visible replacement |
| Contract generator picks a winner | It never does — divergent entries are reported and left untouched |

## Verification

- `tests/unit/sync-skills.test.ts` v1.4.0 — argv strictness (unknown token, misspelled
  `--dry-run`, mutual exclusion, CLI exit 2 via a real spawn) and the dry-run write gate (fresh
  root gains no platform dir; a stale mirror keeps its bytes; a retired mirror and the manifest
  are not written; a real run after a dry run still applies).
- `tests/unit/skill-registry-sync.test.ts` v1.1.0 — contract drift findings for both sections,
  convergent plan + idempotency + byte fidelity, divergent platform copies left untouched,
  cross-section divergence left untouched, and the shared `--check` core carrying the contract
  surface.
- `tests/unit/dev-sync-pipeline-order.test.ts` v1.1.0 — 3.89c sits after 3.89b and before the
  first 3.9 audit; registries run in both 3.89c and 4.63; the shadow heal is wired twice
  (3.89c, 4.62b) through one helper with the change-set gate and non-fatal wording; 4.62b sits
  after 4.62 and before 4.63; 4.6 passes `--all-variants` with the project fallback intact.
- Live tree on landing: `sync-skill-registries.ts --check` → 0 findings; unscoped
  `sync-skills-to-l2.ts --apply` → 0 healed / 12 refused (all 12 rows are declared-fork
  steady state), exit 1 by the script's unchanged contract, which dev-sync reports as an
  informational converged line rather than a WARN.
