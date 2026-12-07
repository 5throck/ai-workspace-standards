# Fleet Membership: Linked-Worktree Exclusion and Loud Reporting

- **Spec ID:** `2026-12-07-fleet-worktree-exclusion-design`
- **Status:** Implemented
- **Date:** 2026-12-07
- **Scope:** `scripts/lib/fleet.ts` v1.3.0 (+ delivered copy
  `templates/common/scripts/lib/fleet.ts`), `scripts/fleet-list.ts` v1.1.0,
  `scripts/upgrade-project.ts` v1.136.0 (two P5 exit/framing defects only),
  `scripts/SCRIPTS.md`, tests
- **Related:** `T-20261207-020`; `docs/designs/2026-11-07-fleet-membership-ssot-design.md`
  (the membership SSOT this amends); `DEC-20261107-01`; `T-20261119-007`
  (worktree-husk class)

## 1. Problem

`bun scripts/fleet-list.ts` returned **17** members on 2026-12-07 against a
16-project fleet. The extra entry was
`Projects/co-security-wt-20261207-svg-rail`.

That path is a **live git worktree of `Projects/co-security`**:

```
$ cat Projects/co-security-wt-20261207-svg-rail/.git
gitdir: /Users/techcross/git/ai_workspace/Projects/co-security/.git/worktrees/co-security-wt-20261207-svg-rail
```

`stat` on that `.git` is a **regular file**, not a directory — the structural
signature of a linked checkout. It sat on another session's active feature
branch with 2 dirty entries and carried its own `template-version.txt`
(`variant=co-security version=0.33.0`), which is why the `Projects/co-*` naming
rule treated it as a real member.

The consequence is not a miscount. `fleet-list.ts` is the input for
`project-resync` / the fleet upgrade pass: a membership of 17 makes the engine
**plan a co-security delivery into another session's active working tree** — a
write into an unrelated branch, over uncommitted work.

The existing registry (`docs/fleet-membership.json`) could not express this:
every one of its rows is an operator-authored id, and a row keyed on
`co-security-wt-20261207-svg-rail` would bless one husk's name while the next
`git worktree add` re-opens the class. The two historical husk rows
(`co-deck-worktrees`, `co-newbiz-worktrees`, T-20261119-007) are the same bug
already paid for once by hand.

## 2. Requirements

1. A directory under `Projects/` whose `.git` is a **file** is never a fleet
   member. Detection is **structural** — the type of `.git` — never a name
   pattern.
2. Every current behaviour is preserved: the `docs/fleet-membership.json`
   exclusions still apply, the `Projects/co-*` naming rule still applies, a
   member whose `.git` is a directory is unaffected, and a directory with no
   `.git` at all keeps its v1.2.0 verdict.
3. The exclusion is **loud**: the list output names each skipped path and why.
   The original defect was a silent admission; a silent exclusion would be the
   same failure inverted.
4. One derivation. `fleet-list.ts` consumes `lib/fleet.ts`; it must not
   re-implement the rule.
5. No verdict, plan counter, or dry-run wording changes in the engine.

## 3. Detection Rule

```ts
isLinkedWorktree(dir) := statSync(<dir>/.git).isFile()
```

- `.git` is a **file** → linked worktree or submodule checkout → **not a
  member**. The file's `gitdir:` line is read for the operator reason; an
  unparseable pointer still counts (structure decides, not content).
- `.git` is a **directory** → ordinary checkout → member (unchanged).
- `.git` **absent/unreadable** → the rule is silent → v1.2.0 behaviour
  (unchanged); a `Projects/co-*` directory that is not a git checkout at all is
  still admitted, exactly as before.

`isLinkedWorktree()` lives in `scripts/lib/fleet.ts` and is exported, so the
predicate is testable directly and the rule has exactly one definition. It is
delivered L0+L1 byte-identical with the rest of that module (the file's
standing delivery ruling).

## 4. Reporting

The member set and the skip set come from **one** `readdir` pass
(`deriveFleet()`), so a path can be a member or a reported skip, never
silently neither.

`fleet-list.ts` prints one line per skip on **stderr**:

```
fleet-list.ts: SKIP Projects/co-security-wt-20261207-svg-rail — linked git worktree: .git is a file
  (gitdir: /Users/techcross/git/ai_workspace/Projects/co-security/.git/worktrees/co-security-wt-20261207-svg-rail),
  so this is a checkout of another repository, not an independent project
```

stderr, not stdout: stdout stays the pure one-path-per-line contract every
runner consumer reads. `--json` gains a `skipped` array
(`[{id, path, reason}]`); `count`, `projects`, and `excluded` are unchanged. A
skipped worktree is **not** an error — exit stays 0. The malformed-registry
fail-closed exit 1 is untouched.

The write-side guard `isFleetProjectPath()` applies the same rule, so
`upgrade-project.ts` refuses a worktree path for the same structural reason the
list omits it. Its existing refusal wording is unchanged (the message names the
registry; the *decision* is now correct for workspaces too). With
`--allow-non-member` the operator keeps the documented one-off override and its
WARN row.

## 5. Behaviour Matrix

| `Projects/<co-*>` state | before | after |
|---|---|---|
| `.git` directory | member | member |
| `.git` file (linked worktree / submodule) | member | **skipped + reported** |
| no `.git` | member | member |
| registry-excluded id | excluded, silent | excluded, silent (unchanged) |
| non-`co-*` name | not derived | not derived (unchanged) |

Registry exclusions are evaluated first: an id with a row stays owned by that
row and is not re-reported as a worktree skip.

## 6. Non-goals

- No new field in `docs/fleet-membership.json`. The rule is structural; the
  registry stays the operator-authored exception list.
- No environment-variable or CLI escape from the rule. A linked worktree is
  never a variant project, so there is nothing to sanction.
- No change to `filterTransientCheckouts()` (lib/git-aware-scan.ts) — a
  transient PR checkout and a linked worktree are different classes.
- No change to upgrade verdicts, decision rows, counters, or dry-run output.

## 7. Tests

`tests/unit/fleet-membership.test.ts` (new describe, 5 tests):

- (a) a linked-worktree husk under `Projects/` is excluded **and** reported
  (`skippedLinkedWorktrees()`: id, path, and a reason carrying the `gitdir`
  target); `isFleetProjectPath()` agrees;
- (b) a normal member is still admitted — `.git` directory and `.git`-less;
- (c) registry exclusions still apply alongside the structural rule;
- (d) mixed fixture: member count equals the expected fleet size (3 members,
  2 skips, 1 excluded, 1 non-`co-` name, 1 plain file);
- a `.git` file with an unparseable pointer is still structurally a worktree.

`tests/unit/fleet-list.test.ts` (new, 2 tests): the `SKIP` line on stderr with
the path and reason while stdout stays member-only; mixed-fixture `--json`
count equals the expected fleet size and carries the skips.

## 8. Rider: two P5 engine defects (same PR)

Both are exit/framing defects in `scripts/upgrade-project.ts`; neither touches
verdicts, counters, or dry-run wording.

1. **`PROJECT_KEEP_STALE` abort was bare.** The path printed one verdict line
   per stale keep and exited 1 with no framing and no "project files were not
   modified" assurance. It now prints an `ERROR:` summary naming the count and
   the re-review command (`--keep-review <path>=<hash>`), then the same
   pre-stash refusal plus no-write assurance every other refusal path prints.
   In apply mode with a v3 manifest the assurance names the single write that
   does happen — the decision rows appended to `.claude/last-upgrade-delivery.json`
   — instead of claiming nothing changed.
2. **Missing `template-version.txt` declined prompt exited 0.** A bare
   `Aborted.` with status 0 is a success-shaped failure: a scripted caller could
   not distinguish a refusal from a completed upgrade. It is now
   `ERROR: ... no upgrade baseline, refusing the upgrade.` plus the no-write
   assurance, exit 1. `--yes` (the documented scripted consent token) is
   unaffected, so no automation loses a path. This retires the exit-0 precedent
   recorded in `docs/designs/2026-09-16-upgrade-target-realpath-guard-design.md`
   §4.2; that document stays as the historical record of the old behaviour.
   `tests/unit/project-target-guards.test.ts` was the only dependent on the 0
   exit and is updated to the refusal contract.

## 9. Evidence

- `bun scripts/fleet-list.ts --root <workspace>` → 16 members, one `SKIP` line
  naming `Projects/co-security-wt-20261207-svg-rail` and its `gitdir` target
  (17 before).
- `bun test tests/unit/fleet-membership.test.ts tests/unit/fleet-list.test.ts
  tests/unit/project-target-guards.test.ts
  tests/unit/upgrade-project-keep-disposition.test.ts` → green.
- Gates: `bun scripts/audit.ts`, `bun scripts/typecheck.ts`,
  `bun scripts/verify-scripts.ts --verify`.
