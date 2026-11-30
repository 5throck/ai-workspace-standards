# Design: validate-decisions v1.5.0 — root-only knowledge_refs degrade to warn+skip in variants

- **Spec ID**: `2026-11-30-validate-decisions-variant-graceful`
- **Date**: 2026-11-30
- **Author**: Automation Engineer (Design Gate Row 0 execution, dispatched on U-20261130-002)
- **Status**: implemented (validate-decisions v1.5.0 landed via PR #2281; registry flip 2026-11-30) (owner approval in-train 2026-11-30, per dispatched task instruction)
- **Tickets**: U-20261130-002 (upstream from co-work, L2, flagged needs-human-review)
- **Related**: `docs/designs/2026-11-28-sync-worktree-robustness-design.md` (R1 canonical workspace-root resolver, R2 the v1.4.0 knowledge-gitignored predecessor class), ADR-0061 (decision-record chain), ADR-0074 (Universal Design Gate)

## 0. Conclusion

Every ticket claim was reproduced independently against the real checkout before this design was written; the ticket text was treated as an untrusted lead. `scripts/validate-decisions.ts` v1.4.0 fail-closes on variant DEC records whose `knowledge_refs` cite workspace-root-owned files through `../../docs/adr/...` pointers. The refs are **root-owned knowledge the template engine never delivers**, and the pointer's `../` run is a layout artifact (the same insight as the 2026-11-28 R1 fix). The fix mirrors the proven v1.4.0 remedy shape: one narrow, positive-evidence skip class — `knowledge-root-only` (warn, never fatal) — evaluated **only** for `../`-prefixed refs that resolve against the **canonically discovered** workspace root (reusing `discoverTemplatesRootFrom` from `scripts/lib/extends-resolution.ts` v1.0.0, not a new walk). Everything else stays fail-closed. The two skip classes stay orthogonal: root-only = the file exists at the discovered workspace root (filesystem evidence, outside the repo); gitignored = git pattern classification inside the repo (v1.4.0, untouched). No DEC content is rewritten; ref format is preserved byte-for-byte.

## 1. Problem (verified evidence)

### 1.1 The 6-error fail-closed wall (verified)

Reproduced in a fresh detached worktree of `Projects/co-work` at origin/main (`5b1507b`, template 0.32.2, upgraded 2026-11-28T22:25Z): `bun scripts/validate-decisions.ts` exits 1 with exactly 6 errors, all `knowledge_refs path "..." does not exist (git check-ignore unavailable — fail-closed)`:

| DEC record | root-only refs cited |
|---|---|
| `DEC-20261107-01.md` | `../../docs/adr/0061-decision-record-standard.md`, `../../docs/adr/0074-universal-design-gate.md` |
| `DEC-20261111-01.md` | same two |
| `DEC-20261111-02.md` | same two |

Mechanics: the variant has **no** `docs/adr/` directory (verified: `ls docs/adr` → No such file or directory). The refs miss `existsSync(join(ROOT, ref))` in the sync-pipeline context, carry no glob metacharacters, and reach the v1.4.0 `refIsGitignored` leg — where `git check-ignore --no-index` **exits 128** (path outside the repository) → `null` → the v1.4.0 fail-closed arm fires. dev-sync step 3.96b (`dev-sync.ts:1860-1864`) turns exit 1 into a pipeline FATAL; the variant's pre-commit hook restricts all commits to the dev-sync pipeline (SYNC_ACTIVE token), so the variant has **no sanctioned commit channel at all** — which also blocks the skill-graph regeneration commit and the 5 held Dependabot PRs (#63–#67).

Depth analysis (why the miss happens where it happens): the sync skill's worktree convention places worktrees at `Projects/<repo>-worktrees/<slug>` — **three** levels under the workspace root. From there, `ROOT/../..` (the v1.3.0 Check V convention) is `Projects/`, not the workspace root — so even though `ai_workspace/docs/adr/0061-decision-record-standard.md` exists, no current mechanism resolves the ref. (At the shared checkout `Projects/co-work` the naive `join(ROOT, ref)` math happens to land inside the real workspace and passes — the failure is pipeline-context-only, which is exactly the context the pre-commit hook forces.)

### 1.2 Consequence wall (verified)

`bun scripts/audit.ts` on clean origin/main exits 1: `[FAIL] Skill-graph drift detected: docs/skill-graph.json is stale` with remedy `run bun scripts/generate-skill-graph.ts, then commit` — the regeneration commit is impossible because every commit dies at 3.96b.

### 1.3 Sibling contrast (verified)

`Projects/co-newbiz` (also validator v1.4.0, 0.32.2 machinery) passes: `✅ All decision records valid` (warnings only). Why: its DEC `knowledge_refs` cite **variant-local** paths (`docs/adr/0036-...`, `docs/adr/0098-...`, designs, procedures) and the variant owns its full `docs/adr/` registry — every ref resolves inside the repo. co-work's records were authored citing the **workspace root's** ADRs (ADR-0061, ADR-0074 — root-only governance documents). The engine delivering v1.4.0 without a root-pointer class is the template-side defect; co-work's DEC content is legitimate and is **not** to be edited.

## 2. Decision

### 2.1 New skip class `knowledge-root-only` (warn, never fatal)

For a `knowledge_refs` entry that misses `existsSync` and both archive fallbacks, carries **no glob metacharacters**, and **starts with `../`** (the workspace-anchored pointer class):

1. Discover the workspace root with `discoverTemplatesRootFrom(ROOT)` (the canonical resolver, `scripts/lib/extends-resolution.ts` — bounded 8-ancestor walk for the nearest dir holding `templates/common/agents`; already delivered to every 0.32.2+ variant including co-work, verified present at `scripts/lib/extends-resolution.ts` v1.0.0).
2. Canonical anchor: strip **all** leading `../` segments (same regex as R1) and anchor the remainder at `dirname(templatesRoot)`.
3. `existsSync(candidate)` → **WARNING** `knowledge-root-only` (message names the resolved root path so an operator can see what was skipped), ref collected in `skippedRootOnly[]` (surfaced under `--json`, symmetric with `skippedGitignored[]`), `continue`.
4. No root discovered, or the candidate absent at the root → fall through to the **unchanged** v1.4.0 legs (gitignore classification → warn; classification impossible → fatal with the fail-closed note; not ignored → fatal). Fail-closed is preserved whenever positive evidence is missing — the same contract philosophy as v1.4.0.

The `../` pointer-class restriction keeps scope narrow (the only refs whose meaning is "workspace-root knowledge") and keeps repo-relative misses governed by today's rules — a variant citing `docs/adr/...` without the pointer when it owns no such directory stays a visible error, because that is a genuine in-repo gap.

### 2.2 Does the check need the workspace root? Yes — and which one

Discrimination is **required** for the class to exist: root discoverable **and** ref present there → skip (the knowledge is root-owned and intact; the variant is not its mirror's duty). Root absent (standalone clone / CI checkout, no `templates/common/agents` ancestor) → classification impossible → **fail-closed** (unchanged fatal with the v1.4.0 note). Root present but ref absent at the root → falls through (a broken ref at the root too is a genuinely broken ref). The v1.3.0 `ROOT/../..` two-up convention is **not** used: it provably cannot see the workspace root from the pipeline's depth-3 worktree layout (§1.1), which is the exact context being unblocked. The canonical resolver was owner-approved for precisely this layout family on 2026-11-28.

### 2.3 Orthogonality with `knowledge-gitignored` (v1.4.0)

| | knowledge-root-only (new) | knowledge-gitignored (v1.4.0, untouched) |
|---|---|---|
| Evidence | filesystem existence at the discovered workspace root (outside the repo) | `git check-ignore --no-index` pattern classification (inside the repo) |
| Ref class | `../`-prefixed, non-glob | non-glob (any form) |
| Order | evaluated **first** | only when root-only found nothing |
| JSON wire | `skippedRootOnly[]` | `skippedGitignored[]` |

A `../` ref that resolves at the root never reaches `check-ignore` (which would exit 128 anyway) — precedence proves the classes cannot collide. A ref that is not `../`-prefixed never enters the new class. Glob refs keep the old fatal-on-miss contract entirely (both classes exempt them).

### 2.4 Non-goals

- No edits to co-work's DEC records (refs preserved verbatim — the citations are correct; the validator learns the pointer's intent).
- No delivery of root `docs/adr/` content into variants (that is a template-contract change with versioning consequences; not needed to unblock).
- No change to v1.3.0 Check V (DEC-id prose fallback), archive fallbacks, or the exit semantics (warnings never fail; errors force exit 1).
- No relaxation for refs that miss at the root too.

## 3. Validation matrix (tests/unit/validate-decisions-root-only.test.ts)

Fixture harness mirrors the gitignore suite (real script spawned with `--json`; synthetic workspaces in `os.tmpdir()` so the real workspace's `templates/` cannot interfere; each fixture its own git repo for pattern isolation; KG-suite helpers `gitCleanEnv` + fixture-git assertions reused):

- **RO1 co-work real shape**: synthetic workspace (marker is `templates/common/agents`) with `docs/adr/0061-...` + `0074-...` at the root; git repo fixture at the real 3-level nesting (`ws/org/proj-wt/wt-slug`, mirroring `Projects/co-work-worktrees/<slug>` — the naive `join(ROOT, "../..")` math lands at `ws/org` where no ADRs exist, so only canonical discovery resolves the refs); DEC citing the two root-only refs verbatim plus a variant-local design ref → exit 0, exactly two `knowledge-root-only` warnings, both in `skippedRootOnly`, zero errors, `skippedGitignored` empty.
- **RO2 shared-checkout shape**: same but repo at depth 1 (`ws/proj`) → same outcome (both layouts covered).
- **RO3 discrimination, root present / ref absent at root**: root exists, cited `../../docs/adr/0074-missing.md` not there → fatal `knowledge-missing` (falls through to the gitignore leg, which cannot classify an outside-repo `../` path — exit 128 — so the fatal carries the fail-closed note; a root context alone never excuses a ref).
- **RO4 discrimination, root absent**: plain-tmpdir git repo (no discoverable root), `../` ref → fatal **with** the `git check-ignore unavailable — fail-closed` note (today's contract preserved in rootless checkouts).
- **RO5 precedence/orthogonality**: root-resolvable `../` ref (which check-ignore cannot classify, exit 128) → only `knowledge-root-only` fires; assert no `fail-closed` text anywhere in output and `skippedGitignored` empty.
- **RO6 self-root no-change**: fixture repo whose own root holds the marker (`templates/common/agents` inside the fixture, mirroring the workspace-root repo) with a missing `../` ref → still fatal (candidate == ROOT ⇒ same existsSync miss ⇒ falls through; the root repo gains no relaxation).

## 4. Delivery

1. **L0 + L1 twins**: `scripts/validate-decisions.ts` and `templates/common/scripts/validate-decisions.ts` bumped to v1.5.0 (byte-identical change; SCRIPTS.md rows both; VERSION_MANIFEST row; CHANGELOG entry; skill-graph regenerated per the audit's own remedy).
2. **Root PR** through dev-sync in this worktree; merge after real CI 4/4.
3. **co-work**: upgrade dry-run (expect the DEC conflicts to turn PASSABLE), real run → delivery PR → wall procedure → merge → ff main.
4. **co-work skill-graph**: regenerate and land per the audit remedy (see §1.2), then re-run the audit contained-run to confirm green.
5. **Dependabot PRs #63–#67**: wall procedure per PR after the audit leg passes.
6. **Resolution**: `ticket.ts resolve U-20261130-002 --outcome fixed --template-version unreleased` with the root PR URL (v1.5.0 ships unreleased until the next template release cut).
