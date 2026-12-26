# Local Edit Template Port

- **Spec ID**: `2026-12-26-local-edit-template-port-design`
- **Status**: approved (2026-12-26); variant template edits (PR B) implemented; the common pre-push port (PR A) is carried by PR 2765; project upgrades (§6) not applied
- **Date**: 2026-12-26
- **Owner**: architect (adjudication), automation-engineer (execution)
- **Scope**: the 13 project files in `T-20261225-001`, `-002` and `-003`, plus two unticketed blockers found by dry run.
- **Base**: `origin/main` at `ce538ce41`, template `0.36.0`, `upgrade-project.ts` v1.150.0.
- **Related**: `2026-10-27-sync-overwrite-policy-design` §6 (adjudicated port), `2026-12-05-project-preserving-upgrade-dispositions-design` (keeps), `2026-12-05-co-safety-runtime-backport-design` (skill layout), `2026-12-09-co-security-template-adjudicated-port-design`, ADR-0075.

> **Delivery note (2026-12-26).** This change carries only the co-design and co-safety template edits. The pre-push port in §4.1 is proposed in PR 2765 (as version 1.11.0, not the 1.10.1 planned in §5) and is not repeated here. Until it is on `main`, do not grant `adopt-template` for `scripts/hooks/pre-push.ts`.

## 1. Summary

Most of these files hold no project improvement that the template lacks. Three edits are worth porting:

1. `--isolate` in the pre-push changed-path test run, to `templates/common`.
2. The flat skill layout in the co-safety onboarding guide, to `templates/co-safety`.
3. Removal of one dead token in co-design `tokens.json`, to `templates/co-design`.

One file stays project-owned: co-security `decisions/gates.yaml`. In every other file the template copy is newer or equivalent, so the project adopts it.

A template merge alone unblocks no project. Each project also needs an upgrade run with the grants in §6.

## 2. Findings that change the tickets

**F1. The keeps in ticket 001 are stale because of the version number only.** The ticket says that template content changed. It did not. For all six keep records, the project hash and the template hash still equal the accepted hashes. The review hash matches at `0.35.1` and fails at `0.36.0`. The engine compares `templateVersion` (`upgrade-project.ts`, keep validity check). The test "a template-version-only bump stales an accepted keep" pins this behaviour. Every template release therefore blocks every project that has a keep.

**F2. Two blockers have no ticket.** The dry run also reports these conflicts:

| Project | File | Evidence |
|---|---|---|
| co-architect | `.claude/agents/pm.md` | Generated mirror ("do not edit"). The project copy is an old projection that contains workspace-root-only sections. |
| co-newbiz | `scripts/helpers/audit-hook-sweep.ts` | Byte-identical to the previous template version, v1.0.0. The template is at v1.1.0. |

**F3. No conflict hides behind the stale keeps.** The stale check stops the run before planning. With the keeps granted again, the five projects exit 0.

**F4. A keep must be revoked after a port that makes both sides equal.** A keep is valid only while the two sides differ. The engine deletes a keep only when it delivers the file under an `ADOPT` row. An in-sync file gets no delivery, so its keep stays and blocks the next run.

## 3. Per-file decision

PORT = move to the template. PARTIAL = move some hunks. KEEP = stays project-owned. ADOPT = nothing to port; the project takes the template copy.

| # | Project file | Decision | Template target | Reason |
|---|---|---|---|---|
| 1 | co-design `tokens.json` | PORT | `templates/co-design/tokens.json` | §4.3 |
| 2 | co-design `playground/bun.lock` | ADOPT | none | `package.json` is identical on both sides. Only metadata differs: the template lock has extra `libc` and `hasInstallScript` fields. No package version or integrity hash differs. |
| 3 | co-develop `.env.sample` | ADOPT | none | Region-neutral project. The country-aware merge removes the KR block. No key is lost or gained; one generated comment line goes. Same ruling as co-deck, co-work, co-design and co-game (2026-12-08). |
| 4 | co-learning `.env.sample` | ADOPT | none | Byte-identical to row 3. |
| 5 | co-safety `docs/_shared/domain-onboarding-guide.md` | PARTIAL | `templates/co-safety/docs/_shared/` (en and ko) | §4.2 |
| 6 | co-security `decisions/gates.yaml` | KEEP | none | §4.4 |
| 7 | co-architect `agents/zwcad-drafter.md` | ADOPT | none | The project copy is the older text. It differs only by links to project design docs, which the template removed on purpose (`fde4a6d01`). |
| 8 | co-architect `agents/architect.md` | ADOPT | none | Same as row 7: two references to project design docs. |
| 9 | co-architect `.claude/agents/zwcad-drafter.md` | ADOPT | none | Mirror of row 7. Grant both in one run. |
| 10 | co-work `scripts/deck/check_openability.py` | ADOPT | none | Comments only. The template removed links to project design docs. The code is identical. |
| 11 | co-work `scripts/humanize/humanize-adapter.ts` | ADOPT | none | Comments only, as row 10. The `lint` subcommand is already in the template. |
| 12 | co-newbiz `.github/workflows/ci.yml` | ADOPT (marker) + KEEP (jobs) | none | §4.5 |
| 13 | co-newbiz `scripts/hooks/pre-push.ts` | PORT | `templates/common/scripts/hooks/pre-push.ts` | §4.1 |
| 14 | co-architect `.claude/agents/pm.md` (F2) | ADOPT | none | Stale generated file. |
| 15 | co-newbiz `scripts/helpers/audit-hook-sweep.ts` (F2) | ADOPT | none | Old template copy. |

Rows 7, 8, 10 and 11 cost the project some pointers to its own design docs. The docs stay in the project.

## 4. Port detail

### 4.1 `pre-push.ts` — PORT to common

Port one token: `bun test ${changedTestFiles}` becomes `bun test --isolate ${changedTestFiles}`. Do not port the marker. Add a short comment with the reason.

- **Defect**: all changed test files share one process. State leaked by one file can fail another, so a correct push is blocked.
- **Proof**: with two files where the first leaks a global, plain `bun test` fails and `--isolate` passes (Bun 1.5.0).
- **Compatibility**: all 17 projects and the template pin Bun 1.5.0.
- **Why common**: the export manifest of co-newbiz excludes `scripts/hooks/pre-push.ts` and `.github/workflows/ci.yml`, because `templates/common` owns them. The defect is generic. No change to the export manifest, its provenance file or `templates/co-newbiz` is needed.
- **Two copies**: the root `scripts/hooks/pre-push.ts` and the common copy are byte-identical. Edit the root copy and let `/sync` publish it.

### 4.2 Co-safety onboarding guide — PARTIAL

The template guide says that the default skill layout is nested. The template itself ships 60 flat skills and no nested directory, and ADR-0075 makes flat the fleet standard. The guide is wrong; the project text is right.

| Project hunk | Decision |
|---|---|
| Folder tree shows `skills/<skill-name>/SKILL.md` only | PORT |
| "Domain artifacts use ... except for flat skills" (§3), Step 2 wording, removal of `mkdir -p skills/domains/...`, Step 7, §6 and §7 wording | PORT |
| "Flat-layout rollout (ADR-0009)" note | DROP. It is out of date: the project now has the same `new-domain.ts` v1.1.3 as the template. |
| References to the project's ADR-0009 | DROP. A new project does not have this ADR. |

Replace the "default skill layout" paragraph with this text:

> The skill layout is flat: every skill lives at `skills/<skill-name>/SKILL.md`. Pass `--skill-layout flat` on every invocation of the script; its default is `nested`. The flag does not change other domain artifacts.

The automation command in Step 2 ends with `--skill-layout flat`. Apply the same hunks to `domain-onboarding-guide_ko.md`, which still shows the nested tree. The script default does not change here (§9, Q3).

### 4.3 Co-design `tokens.json` — PORT

Delete `component.input.padding`. The input already has `padding-x` and `padding-y`, and `playground/src/style.css` uses only those two. No other file reads the old key. The project split the key on 2026-11-29; the template added the new keys and left the old one. After the port, both files are byte-identical.

### 4.4 Co-security `decisions/gates.yaml` — KEEP

- The generic part of `DG-AUTH-01` is already in the template (2026-12-09 port).
- The template inputs are newer: they use registered output types. The project uses file paths.
- The remaining hunks describe this project's own network decision and its decision records. They are project-specific and must not go into a public template.

This becomes the only active keep in the fleet. It needs a new review after each template release (F1).

### 4.5 Co-newbiz `ci.yml` — nothing left to port

The marked change (25-minute limit for unit tests) is in the template since `101416394`. The project marker can go. The merge keeps the `PROJECT-JOBS` region, so the project's `test` job stays. It is project-owned and is not ported. In the dry run, delivery removes only the two marker comment lines.

## 5. Versions and propagation

| File | Version | Also update | Reaches |
|---|---|---|---|
| `scripts/hooks/pre-push.ts` (root, then common) | 1.10.0 → 1.10.1 | both `SCRIPTS.md` rows, `docs/lifecycle/scripts/pre-push.md`, `docs/VERSION_MANIFEST.md` | all 17 projects, by version |
| `templates/co-design/tokens.json` | no version field used | none | co-design, by content |
| `templates/co-safety/docs/_shared/domain-onboarding-guide{,_ko}.md` | no version field | none | co-safety, by content |

- Add entries to `CHANGELOG.md` and `templates/CHANGELOG.md` `[Unreleased]`.
- **Do not bump `templates/VERSION` for these ports.** No file here needs a release to be delivered. A bump makes every accepted keep stale again (F1). If a release is due, cut it first and run §6 after it.

### Implementation order

1. Wait for PR 2753. It edits `scripts/SCRIPTS.md`, `templates/common/scripts/SCRIPTS.md`, `docs/VERSION_MANIFEST.md` and the three tickets. It does not touch any port target. Branch from `main` after it merges.
2. PR A: `pre-push.ts` in the root plus the published common copy. Add a unit test with two files where the first leaks a global.
3. PR B: the co-design and co-safety template edits. This keeps root and variant edits apart (CLAUDE.md §9).
4. Project upgrades (§6), one PR per project.

## 6. Project steps

Run from the workspace root after PR A and PR B merge. For each command, run it first with `--dry-run --prune-removed --yes`. The project tree must be clean.

```bash
U="bun scripts/upgrade-project.ts"; P=Projects

# Ticket 001
$U $P/co-design --revoke-keep=tokens.json --yes        # then commit the manifest change
$U $P/co-design --prune-removed --yes --disposition adopt-template=playground/bun.lock
$U $P/co-develop  --prune-removed --yes --disposition adopt-template=.env.sample
$U $P/co-learning --prune-removed --yes --disposition adopt-template=.env.sample
$U $P/co-safety   --prune-removed --yes \
  --disposition adopt-template=docs/_shared/domain-onboarding-guide.md \
  --disposition adopt-template=docs/_shared/domain-onboarding-guide_ko.md
$U $P/co-security --dry-run --prune-removed --disposition keep-project=decisions/gates.yaml
#   copy review_hash from the output, then:
$U $P/co-security --prune-removed --yes --disposition keep-project=decisions/gates.yaml \
  --keep-review decisions/gates.yaml=<review_hash>

# Ticket 002 (does not depend on PR A or PR B)
$U $P/co-architect --prune-removed --yes \
  --disposition adopt-template=agents/zwcad-drafter.md \
  --disposition adopt-template=agents/architect.md \
  --disposition adopt-template=.claude/agents/zwcad-drafter.md \
  --disposition adopt-template=.claude/agents/pm.md
$U $P/co-work --prune-removed --yes \
  --disposition adopt-template=scripts/deck/check_openability.py \
  --disposition adopt-template=scripts/humanize/humanize-adapter.ts

# Ticket 003 (needs PR A)
$U $P/co-newbiz --prune-removed --yes \
  --disposition adopt-template=.github/workflows/ci.yml \
  --disposition adopt-template=scripts/hooks/pre-push.ts \
  --disposition adopt-template=scripts/helpers/audit-hook-sweep.ts
```

Do not grant `pre-push.ts` before PR A is on `main`. The grant would remove the project fix and give nothing back.

### How to verify

- Each dry run exits 0, with `ERROR 0` in the "Decision log" line and no `DELIVERY CONFLICTS` block.
- After apply, a second dry run without `--disposition` also exits 0. This proves that no keep is left behind.
- `projectKeeps` in `.claude/last-upgrade-delivery.json` is empty in every project except co-security.
- If you test on a clone, name the folder like the project. The engine reads the project name from the folder, and a different name creates false conflicts in `agents/`.
- A keep review hash contains the project path. Take it from the real checkout, not from a clone.

### Results so far

Dry runs on scratch clones, with the ports simulated in a throwaway worktree. No file in `Projects/` changed.

| Project | Without grants | With the §6 grants |
|---|---|---|
| co-design | exit 1 (keeps stale by F1) | exit 0 |
| co-develop | exit 1 (keep stale by F1) | exit 0 |
| co-learning | exit 1 (keep stale by F1) | exit 0 |
| co-safety | exit 1 (keep stale by F1) | exit 0 |
| co-security | exit 1 (keep stale by F1) | exit 0 |
| co-architect | exit 1, 4 conflicts | exit 0 |
| co-work | exit 1, 2 conflicts | exit 0 |
| co-newbiz | exit 1, 3 conflicts | exit 0 (exit 1 without the `pre-push.ts` port) |

A clone has a different path, and that alone makes a keep stale. The evidence for F1 is therefore the review hash recomputed with the real project paths, not the clone runs. With the simulated ports, `validate-templates.ts` exits 0 and the four related test files pass (33 tests). Apply mode has not been run.

## 7. Ticket closure

| Ticket | Template work | Can close when |
|---|---|---|
| `T-20261225-001` | PR B, for co-design and co-safety | All five projects are upgraded. Correct the cause in the ticket: the version changed, not the content. |
| `T-20261225-002` | None | co-architect and co-work are upgraded. This can start now. Add `.claude/agents/pm.md` to the ticket. |
| `T-20261225-003` | PR A | co-newbiz is upgraded. Add `audit-hook-sweep.ts` to the ticket. |

No ticket closes when the template PRs merge.

## 8. Platform impact

| Platform | Impact | Files affected |
|---|---|---|
| Claude Code | None. The co-architect mirrors come from the existing template. | N/A |
| Antigravity (GEMINI.md) | None. The changes are a git hook, a token file and a guide, which no Gemini file refers to. | N/A |
| templates/common | Propagation required | `scripts/hooks/pre-push.ts`, `scripts/SCRIPTS.md` |

`--isolate` is a Bun flag and works the same on Windows, macOS and Linux. No rendered UI changes, because no style reads the removed token.

## 9. Owner decisions

- **Q1. Approve the port set.** PR A and PR B touch five template files. The architect rule asks for explicit approval above three.
- **Q2. Approve the project upgrades in §6.** They replace project copies in seven projects and need one PR per project.
- **Q3. Make `flat` the default of `new-domain.ts`?** This would make the flag unnecessary, but it reverses the 2026-12-05 decision to keep `nested`. Recommendation: decide separately; the guide is correct either way.
- **Q4. Should a version-only release still make a keep stale?** Requirement 5 of the 2026-12-05 design ties a keep to the two content hashes. The code and its test also require the same version. Recommendation: keep it for now, because only one keep remains. Revisit if the number grows.

## 10. Trade-offs

| Option | Pro | Con | Decision |
|---|---|---|---|
| Re-review all six keeps, port nothing | No template change | The same block returns at each release | Rejected |
| Port or adopt, keep only co-security | Five of six keeps end | Needs one PR per project | **Chosen** |
| Relax the version check in the engine | Unblocks ticket 001 at once | Changes a tested safety rule; dead divergence stays | Q4 |
| Put the hook fix in `templates/co-newbiz` | Smaller reach | Shadows a common file; other projects keep the defect | Rejected |

## 11. Out of scope

The dry runs also list project-side changes that do not block an upgrade, for example `design-foundation`, `token-usage-lint` and `ui-ux-design-intelligence` in co-design and `i18n-layout` in co-work. They were not compared here. They need their own review if "local modifications" should mean more than the three tickets.
