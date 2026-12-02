# Design: Template graft-remnant cleanup

- **Spec ID**: `2026-12-02-template-graft-remnant-cleanup-design`
- **Date**: 2026-12-02
- **Author**: Template Architect (owner request 2026-12-02)
- **Status**: proposed. Implementation waits on the §11 owner rulings.
- **Ticket**: none yet. Register one when the design is approved.
- **Related**: learning `.trail/learnings/2026-11-10-graft-mcp-leftovers-are-removed-everywhere-sunghyuk.md` (remove graft MCP leftovers everywhere, including templates, in a PR separate from root and projects; tool-owned legacy mirrors are deliberately left alone); designs `2026-10-31-graft-trail-migration-design.md` (vendor rename; R2.6 says graft-era surfaces stay as legacy "until the fleet converges"), `2026-11-08-graft-mcp-corrective-pass-design.md` (R2 `graft-mcp-surfaces` template guard), `2026-09-20-graft-scaffold-resilience-design.md` (R4, the origin of `templates/common/.ignore`), `2026-10-02-self-managed-tool-surfaces-design.md`
- **UI exemption**: Template `.gitignore` comment and seed-file changes only. No UI surface. Exempt per ADR-0065 and ADR-0070.
- **Scope guard**: templates/ only (CLAUDE.md §9 Workspace and Template Boundary Policy). The implementation PR changes nothing under the workspace root. Root-side findings are listed in §5.4 as separate follow-ups.

## 0. Conclusion

**Very little should change in templates/.** The hypothesis holds:

1. **No active graft registration remains in templates/.** Nothing needs
   REMOVE. The `graft-mcp-surfaces` gate
   (templates/common/scripts/validate-templates.ts:900-949, wired at :9610)
   already pins every template MCP surface, and its unit test passes today.
   The exhaustive registration grep in §2 finds only detector code, a history
   row, and the vendor hook's package-name fallback.
2. **33 of the 50 files with hits are L0→L1 mirrors.**
   `propagate-to-templates` publishes them from the workspace root. An edit
   made only in the template copy fails the L0/L1 parity gate or is reverted
   by the next `/sync` publish. Any wording change there has to land at L0
   first, so it cannot be part of a template-only PR.
3. **Most hits are load-bearing.** They are migration, detection, or
   validator code that keeps upgraded pre-migration projects converging.
   Several are pinned by unit tests.
4. **Recommended change set**: one stale comment line in each of the three
   template `.gitignore` files. Today that line tells readers to run
   `graft build`, a CLI that no longer exists. Optionally, if the owner
   rules for it (§11 Q1), also delete the dead graft-era seed
   `templates/common/.ignore`. That is 3 or 4 files in total.

If the owner decides that a stale `.gitignore` comment is too small to be
worth a PR, **no change** is also a correct outcome. Nothing in templates/ is
broken, and nothing re-delivers graft.

## 1. Problem

The vendor renamed graft to trail (0.28; `@trailhq/trail-code`). The root
and `Projects/` have been migrated. The template MCP surfaces were flipped
(PR #1927) and pinned (`graft-mcp-surfaces`, validate-templates v1.76.0).
Even so, a raw count still finds about 280 case-insensitive `graft` hits in
50 files under templates/ (excluding templates/CHANGELOG.md). The owner asked
for the remaining template references to be cleaned up.

The task is to separate two kinds of hit:

- remnants that mislead readers or would deliver graft again, and
- deliberate references: code that converges old projects, tool-owned
  legacy entries, and accurate history.

## 2. Evidence (file:line)

Verified on 2026-12-02 against HEAD `25075046d`. A prior draft used
`04044ce15`. `git diff --stat 04044ce15 HEAD -- templates scripts docs/templates`
is empty, so every line number below holds at both commits.

| Claim | Evidence |
|---|---|
| Hit inventory | `git grep -ic graft -- templates ':!templates/CHANGELOG.md'` lists 50 files (full per-file table in §5.1) |
| No active registrations | `git grep -l -E '"graft"\s*:\|\[mcp_servers\.graft\]\|@nanonets/graft\|mcp__graft__\|<!-- graft:start -->' -- templates ':!templates/CHANGELOG.md'` returns only `common/.trail/hook.cjs` (the vendor `PKGS` fallback), `common/scripts/SCRIPTS.md` (history row text), `common/scripts/lib/trail-block-parity.ts` and `common/scripts/validate-templates.ts` (detector patterns). `git grep -il graft` over every `templates/*/.claude/settings.json`, `.gemini/settings.json`, `.mcp.json`, `.agents/mcp.json` and `opencode.json` returns nothing. In `.codex/config.toml` the only hits are 2 comment lines |
| Registration guard exists and passes | `checkGraftMcpSurfaces` at validate-templates.ts:903-949, wired at :9610. `bun test tests/unit/graft-mcp-surfaces.test.ts tests/unit/validate-trail-block-parity.test.ts` gives 66 pass, 0 fail (run 2026-12-02) |
| Most hit files are L0 mirrors | `cmp` of each template file against its root counterpart: 32 are byte-identical and 6 differ. 30 of the 32 identical files belong to propagation-map domains (`scripts` `*.ts`, `scripts-lib`, `scripts-helpers`, `propagation-map`, `claude-/gemini-/agents-/codex-/hermes-skills`, `codex-config`). Three of the differing files are transformed `scripts` targets (`validate-templates.ts`, `audit.ts`, `lifecycle-sync-audit.ts`). That makes 33 mirrors. The other 2 byte-identical files, `.ignore` and `.trail/hook.cjs`, have twins at root but are **not** propagation targets (no propagation-map domain covers them) |
| Mirror edits are gated or reverted | scripts/validate-templates.ts `checkL0L1ScriptParity`. The `/sync` publish step runs `propagate-to-templates.ts --apply` |
| Template-native files with hits | `.gitignore` ×3 (common, co-price, co-abap); `.ignore`; `scripts/SCRIPTS.md` (the scripts domain carries only `*.ts`); `skills/handbook/references/MAINTENANCE_PLAYBOOK.md` plus 5 platform copies (no root counterpart); `CODEX.md` in common and co-architect (hits at common:90 and co-architect:76 sit outside the COMMON-CODEX zones common:100-189 and co-architect:86-175); co-architect `.claude/last-upgrade-delivery.json`; co-architect `PROMOTION_CHECKLIST.md`; co-deck `docs/co-deck.context.md` |
| The `.gitignore` graft lines sit inside the managed zone | Zone markers are at templates/common/.gitignore:1 and :98, co-price :1 and :98, co-abap :5 and :102. `resolveClaim(".gitignore")` returns `MERGE_MANAGED` / MERGE. PM-04 `managed-block-parity` (validate-templates.ts, v1.34.0 note at :617-629, check body at about :7258) requires common and variant managed blocks to stay byte-identical |
| The `/graft/` ignore is still functional | scripts/new-project.ts:81-91 and :527-529: trail 0.28.1 `trail build` materializes `<repo>/graft` (the vendor `--dir` default) until the project's own `trail init` migrates it to `.trail/cache`. `templates/common/scripts/helpers/scaffold-markers.ts:518` `POST_DELIVERY_ARTIFACTS.prefixes` includes `"graft/"`, pinned by tests/unit/scaffold-delivery-parity.test.ts:220 |
| Legacy mirror ignores are tool-owned by ruling | The learning's "Watch out" section; `docs/self-managed-surfaces.json` `trail.reason` ("carries BOTH path generations … never delete while any project is pre-migration"); lib/self-managed-tools.ts:65-84 (`DEFAULT_SELF_MANAGED_PATHS` graft-era block); tests/unit/self-managed-tools-default.test.ts:29-39 and :83 |
| The `.gitignore` comment teaches a dead CLI | templates/common/.gitignore:84, co-price/.gitignore:84 and co-abap/.gitignore:88 read ``# graft's local graph cache — regenerable, not committed (run `graft build`).`` The same text also sits at root `.gitignore:216` (follow-up F7) |
| `.ignore` is a graft-era seed | templates/common/.ignore:1-5 (`!graft/`, `graft/.cache/`, `graft/.graph/`, plus a comment about re-admitting graft's cards to ripgrep). It came from the 2026-09-20 scaffold-resilience design R4. The registry `$comment` in docs/self-managed-surfaces.json says tool-owned surfaces are gitignored, skipped by validators, and "templates do not ship them" |
| Nothing pins `.ignore` | Searching for `.ignore` (excluding `.gitignore`) in scripts/*.ts, scripts/lib, scripts/helpers, scripts/test-new-project.ts, new-project.ts, create-l3-scaffold.ts, upgrade-project.ts, tests/ and docs/self-managed-surfaces.json finds no reference |
| Upgrade claims | `resolveClaim(".ignore")` returns `SYNC` / TEMPLATE TREE SYNC (add if missing, then hash update; there is no deletion arm). `.trail/hook.cjs` and `.codex/config.toml` both return `ADD_IF_MISSING`. docs/templates/common-contract.json has no `graft` or `.ignore` entry |
| Variant settings carry no graft hook entries | scripts/sync-variant-settings.ts:106-112 `MANAGED_SUBSTRINGS` = `pm-role-bootstrap`, `pm-dispatch-gate`, `agent-model-gate`, `delete-guard`, `trail/hook.cjs` (no graft). No template settings or hooks file references `graft-hooks` or `graft-statusline` |
| The hook-target validator skips retired graft seeds | `checkHookCommandTargets` at validate-templates.ts:998-1018 skips `TRAIL_RETIRED_SEEDS` (upgrade-policy.ts:615-620) |
| Functional drift at root (F1) | scripts/adopt-project.ts:1153-1162 runs `graft build` with a `bunx @nanonets/graft build` fallback and never runs `trail build` (also :661, :705, :1293). adopt-project.ts is L0-only (there is no templates/common/scripts copy) |
| Not re-verified in this session | Vendor-internal claims from the prior draft (trail 0.29 `trail retract` stripping `.ignore` graft entries; 0.29 `trail build` defaulting to `.trail/cache/`) could not be re-checked because the `trail` binary is not on PATH here. No recommendation depends on them. §5.3 E1 uses wording that relies only on the in-repo new-project.ts note |

## 3. Goals and non-goals

**Goals**

- G1: Classify every template file with a graft hit, with the reason and the
  gate or test that depends on it (§5.1).
- G2: Remove or reword only what misleads or would deliver graft again, and
  stay inside templates/.
- G3: Keep every migration, detection, and validator path working, so that
  pre-migration projects still converge at their upgrade visits.

**Non-goals**

- N1: Touching any L0→L1 mirror in templates/ (§0 point 2). Wording fixes
  there are root follow-ups (§5.4).
- N2: Removing graft-era legacy ignore entries or self-managed default paths
  before a declared fleet-convergence point (see the learning and the
  2026-10-31 design R2.6).
- N3: Rewriting history. This covers version-history rows, changelog-style
  footers, design and ADR filename citations (for example
  `2026-10-31-graft-trail-migration-design.md` and ADR
  `0076-graft-fleet-integration.md`), and incident logs.
- N4: Running `trail init`, or hand-editing any `Projects/*` checkout.

## 4. Alternatives considered

### A1: sweep every `graft` token out of templates/

Rejected, for three reasons:

- 33 of the target files are mirrors. Template-side edits fail parity or get
  reverted.
- About 12 files hold functional code or test-pinned constants. For example,
  `POST_DELIVERY_ARTIFACTS.prefixes` `"graft/"` is pinned by
  scaffold-delivery-parity.test.ts:220, and `DEFAULT_SELF_MANAGED_PATHS` is
  pinned by self-managed-tools-default.test.ts.
- A sweep would remove the code that converges pre-migration projects, not
  just the leftovers.

### A2: one combined L0 + L1 wording PR

Rejected. CLAUDE.md §9 forbids mixing root and template changes in one task
or PR. The L0 wording items in §5.4 make a natural separate root PR, and the
normal publish then carries the mirror updates into templates/.

### A3: minimal template-native pass (chosen)

Edit only template-native prose that misleads, plus the one dead graft-era
seed if the owner rules for it. Everything else stays, with its reason
documented.

### A4: no change

An acceptable fallback (§0). A3 costs a 3-4 file PR. Its only effect is a
comment fix delivered into each project's `.gitignore` managed zone at the
next upgrade, plus the optional seed removal.

## 5. Chosen design

### 5.1 Classification (every file with hits)

Buckets:

- **KEEP-functional**: live migration, detection, or validator code, or
  comments that document live code.
- **KEEP-tool-owned**: surfaces owned by the vendor, or graft-era legacy
  surfaces kept under the learning.
- **KEEP-historical**: an extra bucket for references that are neither
  functional nor misleading: accurate history, design or ADR filename
  citations, and prose that describes live behavior.
- **EDIT-wording**: prose whose only effect is to mislead.
- **REMOVE**: an active registration.

Origin codes: **M** = L0→L1 mirror (not editable in this PR), **N** =
template-native, **N/root-twin** = template-native but byte-identical to a
root file that is not propagated, **V** = vendor-owned.

| # | File (under templates/) | Hit lines | Origin | Class | Reason / dependent gate or test |
|---|---|---|---|---|---|
| 1 | common/scripts/validate-templates.ts | 160,170,208-217,539,699,832,900-948,1004,5488,5905,7707-7790,9610 | M (transformed) | KEEP-functional | `checkGraftMcpSurfaces` (the registration guard itself) and graft-era block detection (`countGraftBlocks`, :7767-7790). Tests: graft-mcp-surfaces, validate-trail-block-parity. Stale comments at :1004-1008 and :5904-5905 go to root follow-ups F2/F3 |
| 2 | common/scripts/lib/self-managed-tools.ts | 16-41,60-84,122-134 | M | KEEP-functional | `DEFAULT_SELF_MANAGED_PATHS` graft-era legacy block (:75-84) and the `graft`/`trail` registry-name match (:126). Tests: self-managed-tools-default, skill-lifecycle-audit-self-managed-{registry,skip}, upgrade-project-self-managed-registry |
| 3 | common/scripts/lib/trail-block-parity.ts | 2,57-97 | M | KEEP-functional | `GRAFT_BLOCK_START/END`, `extractGraftBlock`, `countGraftBlocks`, `swapGraftForTrail`: the graft-to-trail swap that upgrade-project applies on the delivered side. Test: validate-trail-block-parity |
| 4 | common/scripts/lib/upgrade-policy.ts | 118,122,159,209-212,394-395,416,490-495,584,602-617,920 | M | KEEP-functional | `TRAIL_RETIRED_SEEDS` / `isTrailRetiredSeed` (:615-620) drive SEED_SKIP and the hook-target validator skip. Tests: graft-trail-migration, upgrade-trail-skeleton |
| 5 | common/scripts/lib/hook-dedupe.ts | 6,48,54-55,258,280 | M | KEEP-functional | Normalizes and dedupes `graft-hooks.cjs` hook entries. Tests: hook-dedupe, graft-trail-migration |
| 6 | common/scripts/lifecycle-sync-audit.ts | 67,69,81,1135,1146-1154 | M (transformed) | KEEP-functional | Annotates graft-era helper hook findings for the trail migration. Tests: lifecycle-sync-checks, lifecycle-sync-check-j |
| 7 | common/scripts/helpers/scaffold-markers.ts | 36,102,509,518 | M | KEEP-functional | `POST_DELIVERY_ARTIFACTS.prefixes` `"graft/"` (:518). Test: scaffold-delivery-parity.test.ts:220 |
| 8 | common/scripts/verify-platform-lifecycle.ts | 26,28,50-51,147 | M | KEEP-functional | Documents and implements the self-managed version exemption (Check E/F) |
| 9 | common/scripts/skill-lifecycle-audit.ts | 34,787,982,1051 | M | KEEP-functional | Self-managed skill skip. Test: skill-lifecycle-audit-self-managed-skip |
| 10 | common/scripts/generate-version-manifest.ts | 83-84,446,488,516 | M | KEEP-functional | Tracked-file filter for tool-managed dirs. Test: generate-version-manifest-tracked-filter |
| 11 | common/scripts/audit.ts | 218,220,1295 | M (transformed) | KEEP-functional | The :1295 failure message is still true, because graft paths are still version-exempt. Optional "trail (ex-graft)" wording goes to F5 |
| 12 | common/scripts/detect-backport.ts | 36 | M | KEEP-functional | E3 `RETIRED_TOKEN` worked example (AC-3). Test: detect-backport |
| 13 | common/.trail/hook.cjs | 8,11,12,49,210 | V (N/root-twin) | KEEP-tool-owned | Vendor loader. `PKGS`/`BINS` keep `@nanonets/graft` / `graft` as install fallbacks. Claimed `ADD_IF_MISSING`. Tracked but tool-owned per the self-managed registry. Do not hand-edit |
| 14 | common/scripts/test-runner.ts | 64 | M | KEEP-historical | Quotes a measured 2026-11-27 CI pipeline run |
| 15 | common/scripts/propagation-map.json | 197 | M | KEEP-historical | `codex-config` description "ex-graft" plus a design citation. Byte-parity with L0 |
| 16 | common/scripts/lib/platform-skeleton-merge.ts | 104 | M | KEEP-historical | Lists unregistered skeleton prose ("graft block") |
| 17 | common/scripts/lib/managed-block-merge.ts | 131 | M | KEEP-historical | 2026-09-16 incident log |
| 18 | common/scripts/sync-skill-status.ts | 13 | M | EDIT-wording, **L0-routed** | "platform-only skills (e.g. graft)" has been stale since the ADR-0076 amendment moved graft into the skills/ SSOT (see validate-templates.ts:5488-5489). Goes to F4. Cannot be done here |
| 19 | common/scripts/SCRIPTS.md | 76,86,90,100,172,175,178,194,206,254,259,706 | N | KEEP-historical | Version-history cells of the L1 script registry. :175 names the graft-era primitives that are still live |
| 20-24 | common/{.claude,.agents,.codex,.gemini,.hermes}/skills/create-variant/SKILL.md | 72,125,251 | M | KEEP-historical | The "graft-era" wording describes the migration and the pre-migration fallback accurately. The :251 checklist expects `/graft/` and `.trail/cache/` in `.gitignore`, which matches keeping `/graft/`. Platform mirror parity: all five copies must stay byte-equal to the L0 source |
| 25-29 | common/{5 platforms}/skills/adopt-project/SKILL.md | 52 | M | KEEP-historical | Says "trail build (graft-era binaries: `graft build`)". The L0 script does not match this (F1). Fix the script, not this mirror |
| 30-34 | common/{5 platforms}/skills/upgrade-project/SKILL.md | 73 | M | KEEP-historical | Accurately documents the retired graft-era seeds and SEED_SKIP (the live behavior of row 4) |
| 35 | common/.codex/config.toml | 1,6 | M | KEEP-historical | :1 cites the real ADR filename `0076-graft-fleet-integration.md`. :6 is a rename note. `graft-mcp-surfaces` scans this file, and its patterns do not match comments |
| 36-41 | common/skills/handbook/references/MAINTENANCE_PLAYBOOK.md + 5 platform copies | 7 | N | KEEP-historical | "graft-first scaffolding" names what the 2026-09-20 session actually did. The six copies are a platform-mirror set, so any edit would have to change all six together |
| 42 | common/CODEX.md | 90 | N | KEEP-historical | "vendor rename graft → Trail, 0.28" is an accurate explanation (outside the COMMON-CODEX zone) |
| 43 | co-architect/CODEX.md | 76 | N | KEEP-historical | The same sentence in the variant copy |
| 44 | co-architect/.claude/last-upgrade-delivery.json | 1778 | N | KEEP-historical | A recorded upgrade receipt. See side finding S1 |
| 45 | co-architect/PROMOTION_CHECKLIST.md | 27 | N | KEEP-historical | Promotion log row |
| 46 | co-deck/docs/co-deck.context.md | 722 | N | KEEP-historical | Version footer |
| 47 | common/.gitignore | 79,84,85,87-97 | N | **EDIT-wording (:84 only)** | :79 is the trail-era comment and stays. :85 `/graft/` is KEEP-functional (new-project.ts, scaffold-markers). :87-97 are KEEP-tool-owned (graft helper override and legacy mirror ignores, per the learning and R2.6). Only the :84 comment tells readers to run a dead CLI |
| 48 | co-price/.gitignore | 79,84,85,87-97 | N | **EDIT-wording (:84 only)** | PM-04 parity twin of row 47 |
| 49 | co-abap/.gitignore | 83,88,89,91-101 | N | **EDIT-wording (:88 only)** | PM-04 parity twin of row 47 (zone offset +4) |
| 50 | common/.ignore | 1,3,4,5 | N/root-twin (vendor-generated content) | **REMOVE-candidate (owner ruling Q1)**. Not a registration | A dead graft-era seed (2026-09-20 R4) that every new scaffold receives. It only re-admits a `graft/` tree to ripgrep. Trail-era projects keep their cache in `.trail/cache/`, and the self-managed registry says templates do not ship tool surfaces. Alternative: KEEP-tool-owned until the Q2 convergence trigger |

### 5.2 Counts

| Bucket | Files | Of which mirrors (M) |
|---|---:|---:|
| KEEP-functional | 12 | 12 |
| KEEP-tool-owned | 1 | 0 (vendor) |
| KEEP-historical | 32 | 20 |
| EDIT-wording, this PR | 3 | 0 |
| EDIT-wording, L0-routed | 1 | 1 |
| REMOVE (active registration) | **0** | — |
| REMOVE-candidate (dead seed, owner ruling) | 1 | 0 |
| **Total** | **50** | **33** |

The `.gitignore` files mix three classes line by line: functional `/graft/`,
tool-owned legacy ignores, and one stale comment. They are counted once,
under the bucket of their only changed line.

### 5.3 Exact changes (implementation PR, templates/ only)

**E1: `.gitignore` comment (3 files, 1 line each, edited together for PM-04)**

| File | Line | Current | Proposed |
|---|---|---|---|
| templates/common/.gitignore | 84 | ``# graft's local graph cache — regenerable, not committed (run `graft build`).`` | `# graft-era graph dir — graft binaries and trail builds before the project's own trail init write <repo>/graft (trail-era cache: .trail/cache/); regenerable, not committed.` |
| templates/co-price/.gitignore | 84 | same | same |
| templates/co-abap/.gitignore | 88 | same | same |

Nothing else changes: `/graft/` (common and co-price :85, co-abap :89) stays,
and so do common and co-price :87-97 and co-abap :91-101. The new comment
keeps the token "graft", so any vendor tooling that strips graft-labelled
comment lines still recognizes it.

**R1: delete `templates/common/.ignore` (only if §11 Q1 = remove)**

Delete the whole 5-line file. No other template file references it. The
scaffold delivery-tree derivations read the common tree dynamically, so they
need no update. The root `.ignore` twin is not a propagation source, so it
is unaffected and becomes follow-up F6.

**Template changelog**: add one `templates/CHANGELOG.md` `[Unreleased]`
entry naming E1 (and R1 if applied). There are no script version bumps and
no SCRIPTS.md or VERSION_MANIFEST row changes.

### 5.4 Root follow-ups (a separate root PR, NOT part of this design's PR)

Each of these lands at L0 and reaches templates/ through the normal publish
where a mirror exists.

| ID | Location | Finding | Severity |
|---|---|---|---|
| F1 | scripts/adopt-project.ts:661, :705, :1153-1162, :1293 | adopt-project still runs `graft build`, then `bunx @nanonets/graft build`, and never `trail build`. This drifts from new-project.ts §7.7 (`trail build` since 2026-11-01) and from the adopt-project SKILL.md:52 statement that it "runs … trail build". On a trail-only machine the index step always reports "graft build unavailable" | **functional bug** (L0-only script) |
| F2 | scripts/validate-templates.ts:1004-1008 | The comment says "every variant template still carries them pending that normalize", but no template settings file references graft helpers any more | stale comment |
| F3 | scripts/validate-templates.ts:5904-5905 | "the claude-only graft tool skill" in the contract-exclusions comment. common-contract.json has no graft exclusion | stale comment |
| F4 | scripts/sync-skill-status.ts:13 | "platform-only skills (e.g. graft)", but graft moved into the skills/ SSOT | stale example |
| F5 | scripts/audit.ts:1295 | The failure message names only graft. "trail (ex-graft)" would be clearer | optional wording |
| F6 | root `.ignore` | The same dead graft-era content as row 50 | mirrors the Q1 decision at root |
| F7 | root `.gitignore:216` | The same ``(run `graft build`)`` comment as E1 | stale comment |

### 5.5 Side findings (template-side, unrelated to graft, out of scope)

- **S1**: `templates/co-architect/.claude/last-upgrade-delivery.json` is an
  upgrade receipt committed into a variant template, and it is delivered into
  co-architect projects by the default tree sync. Whether a receipt belongs in
  a template at all deserves its own ticket.

## 6. Scope table (L0–L3)

| Level | Changes | Notes |
|---|---|---|
| L0 (workspace root) | **None in this PR** | F1-F7 go to a separate root PR (boundary policy). The `/sync` pipeline outputs (root CHANGELOG.md, memory log, VERSION_MANIFEST) are generated by the pipeline, not hand-edited. Stage with `SYNC_SCOPED_STAGING=1` |
| L1 (templates/common) | E1 on `.gitignore:84`; R1 deletes `.ignore` if approved | 1-2 files |
| L2 (variant templates) | E1 on co-price `.gitignore:84` and co-abap `.gitignore:88` | PM-04 parity forces the three edits to land together |
| L3 (Projects/*) | Converge at natural upgrade visits. The MERGE pass replaces the `.gitignore` managed zone, so projects see a comment-only diff. R1 does not delete existing project `.ignore` copies (the tree sync has no deletion arm); they stay harmless | Never hand-edited |

**Platform impact**

| Platform | Impact | Files |
|---|---|---|
| Claude Code / Antigravity / Gemini CLI / Codex / Hermes / ZCode / OpenCode / Agents | None. No instruction file, settings file, MCP surface, skill, or command changes. `.gitignore` and `.ignore` are platform-neutral VCS and ripgrep files | N/A |
| templates/common, co-price, co-abap | Change required | `.gitignore` (×3), `.ignore` (common, if R1) |

## 7. Test and gate plan, acceptance checks

Run from a fresh worktree on the implementation branch, after
`bun install --frozen-lockfile`.

```bash
# AC1: the misleading comment is gone and the functional entry remains (3 files each)
git grep -n -F 'run `graft build`' -- templates ':!templates/CHANGELOG.md'   # expect: no output
git grep -c -x -F '/graft/' -- templates/common/.gitignore templates/co-price/.gitignore templates/co-abap/.gitignore   # expect: 1 each

# AC2: (only if Q1 = remove) the dead seed is gone
test ! -e templates/common/.ignore && echo OK

# AC3: template-only diff, apart from /sync pipeline files
git diff --name-only origin/main...HEAD | grep -v '^templates/'   # expect: only /sync pipeline outputs

# AC4: validators; PM-04 managed-block-parity, graft-mcp-surfaces, trail-block-parity,
#      hook-command targets and L0/L1 parity must all pass
bun scripts/validate-templates.ts
bun scripts/check-upgrade-coverage.ts --strict

# AC5: targeted unit tests, then the full suite (required before /sync)
bun test tests/unit/managed-block-parity.test.ts tests/unit/scaffold-delivery-parity.test.ts \
  tests/unit/graft-mcp-surfaces.test.ts tests/unit/graft-trail-migration.test.ts \
  tests/unit/self-managed-tools-default.test.ts tests/unit/validate-trail-block-parity.test.ts
bun run test:unit

# AC6: audit gate
bun scripts/audit.ts

# AC7: no new registration surfaced anywhere (regression guard; expect the same 4 detector/vendor/history files)
git grep -l -E '"graft"\s*:|\[mcp_servers\.graft\]|@nanonets/graft|mcp__graft__|<!-- graft:start -->' -- templates ':!templates/CHANGELOG.md'
```

If R1 is applied, also run the optional scaffold smoke
`bun scripts/test-new-project.ts`. Expect a scaffold with no `.ignore` and no
new derivation failures.

## 8. Rollout order

1. The owner rules on Q1-Q4 (§11).
2. One template-only PR containing E1 (plus R1 if approved) and the
   templates/CHANGELOG.md entry, opened through `/sync`.
3. L3 projects converge at natural upgrade visits. There is no scripted
   fleet pass.
4. Separately, at the owner's discretion, a root PR for F1-F7. F1
   (adopt-project still runs graft) is the only functional defect found and
   should be ticketed whatever is decided here.

## 9. Risks

| Risk | Mitigation |
|---|---|
| **Scaffold output**: R1 removes `.ignore` from every new scaffold | Nothing reads or asserts it (§2), and scaffold derivations are dynamic. Under a trail-era project the cache is `.trail/cache/` and `.ignore` is inert. Under a pre-`trail init` build, `graft/` stays gitignored (E1 keeps `/graft/`) and is no longer searchable with ripgrep. Agents query the graph through `trail ask` / MCP anyway. E1 does not change scaffold output beyond comment text |
| **Upgrade delivery claims** (docs/templates/common-contract.json, `check-upgrade-coverage --strict`) | E1 changes no claim: `.gitignore` stays MERGE_MANAGED, and projects receive a comment-only managed-zone diff. R1 removes one `SYNC` file from the effective tree, which means one row less and no new failure mode. common-contract.json has no `.ignore` or graft entry, so it needs no update |
| **Platform mirror parity for the five skill copies** (create-variant, adopt-project, upgrade-project) and the six handbook copies | This PR does not touch them. Any later edit must start at the L0 source (for the skills) or change all six L1 handbook copies together. Template-side edits to the skill mirrors would be reverted by the next publish |
| **sync-variant-settings `MANAGED_SUBSTRINGS`** | No interaction. No settings file changes, the substring list has no graft entry, and variant settings carry no graft entries to sync or drop |
| **validate-templates hook-target checks** (`checkHookCommandTargets`, :998-1018) | No interaction. No hook targets change, and the `TRAIL_RETIRED_SEEDS` skip stays (upgrade-policy.ts is untouched). Only its stale comment is noted, as F2 |
| PM-04 parity breaks if only common is edited | E1 edits all three managed zones in one commit, and AC4 catches any drift |
| Upgrade churn if a project's own `trail init` or retract strips graft lines from `.gitignore` and the MERGE pass restores them | Existing behavior that E1 does not change. The entries already exist today; E1 changes only comment text |
| A later contributor cites this design to remove legacy entries early | §3 N2 and §11 Q2 record that removal waits for a declared convergence trigger |
| The prior draft's unverified vendor claims shape a decision | No recommendation depends on them (§2, last row). E1 wording uses only facts recorded in the repo |

## 10. Rollback

Revert the implementation PR with a single `git revert`. There is no data or
state migration. Projects that already took the comment update get the old
comment back at their next upgrade, because MERGE replaces the managed zone.
Restoring `.ignore` turns its add-if-missing delivery back on for projects
that lack it.

## 11. Open questions (owner ruling needed before implementation)

1. **Q1: `templates/common/.ignore`.** Remove the dead graft-era seed, or
   keep it as tool-owned legacy alongside the `/graft/` ignore until Q2's
   trigger? Removal is recommended: it matches the self-managed registry
   rule that templates do not ship tool surfaces.
2. **Q2: a convergence trigger for graft-era legacy entries.** The
   `/graft/` ignore, the five `skills/graft/` mirror ignores, the graft
   helper ignores, `DEFAULT_SELF_MANAGED_PATHS`, `TRAIL_RETIRED_SEEDS` and
   the graft-block swap all stay "until the fleet converges" (2026-10-31
   R2.6). Should the owner define the trigger now, so that a later root PR
   and template PR can remove them deliberately? An example trigger: the
   fleet census shows zero pre-migration projects, and every project has run
   its own `trail init`.
3. **Q3: is this worth a PR at all?** E1 alone is a one-line comment fix in
   three files. Approve E1 (with or without R1) as a small template PR, or
   close the request as "no change needed" and keep only the root
   follow-ups?
4. **Q4: root follow-ups.** Ticket F1 (adopt-project still runs
   `graft build`) as a functional bug, and bundle F2-F7 into the same root
   PR?
