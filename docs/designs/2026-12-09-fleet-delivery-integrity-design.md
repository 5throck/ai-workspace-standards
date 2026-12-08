# Fleet Delivery Integrity: Context-Doc Seed Loss, Common-Dir Delivery, Phantom Fleet Member

- **Spec ID:** `2026-12-09-fleet-delivery-integrity`
- **Status:** Implemented
- **Date:** 2026-12-09
- **Scope:** `scripts/upgrade-project.ts` v1.138.0,
  `scripts/lib/managed-block-merge.ts` v1.9.0,
  `scripts/lib/fleet.ts` v1.4.0, `scripts/fleet-list.ts` v1.2.0,
  `scripts/lib/upgrade-policy.ts` v1.65.0, `scripts/SCRIPTS.md`,
  delivered mirrors under `templates/common/scripts/lib/`, tests
- **Related:** `docs/designs/2026-11-28-origin-l2-drift-design.md` (the seeder
  this completes), `docs/designs/2026-11-07-fleet-membership-ssot-design.md` and
  `docs/designs/2026-12-07-fleet-worktree-exclusion-design.md` (the membership
  SSOT this extends), `docs/designs/2026-09-10-context-purification-design.md`
  (commonization), ADR-0074 (Design Gate), ADR-0105 (protected paths —
  `scripts/upgrade-project.ts` is HOLD-for-human-merge)

## 1. Problem

Three independent defects in the upgrade engine produce a project that
**reports** a delivery it did not receive, and a fleet that is **one larger than
it is**.

### D1 — context-doc seed loss (write channel)

`docs/<variant>.context.md` base sections (the `## Computational Integrity`
class) are seeded by `seedBaseSections()` and then discarded in the same run:

```ts
const seed = seedBaseSections(projContent, tplContent); // PRE-merge bytes
if (seed.seeded.length > 0) {
  finalContent = seed.content;   // overwrites the merged (restamped) content
  finalMerged = true;
```

The seeder was already fed stale input (`projContent` rather than the post-merge
`finalContent`), and its output was then assigned over `finalContent` — so the
seeded file is built from the **pre-merge** document and every managed block the
merge had just restamped is reverted in the same write. The delivered file is a
mixture: new base sections from a stale base.

### D2 — commonization deletes the section it was just given

`CONTEXT_COMMONIZATION` classifies each `docs/<variant>.context.md` section
against `docs/context.md` and removes sections at token overlap ≥ 0.65
(`W2_REMOVE_THRESHOLD`). The seeded `## Computational Integrity` overlaps the
common copy at **0.67**, so the pass removed the section the DOCS_MERGE pass had
seeded moments earlier — with no decision row. Two write channels, one file, no
ownership rule.

### D3 — heading regexes are not fenced-code aware

`HEADING_LINE_RE` (`/^#{2,3}[ \t]+\S/`) and `SECTION_END_HEADING_RE`
(`/^#{1,6}[ \t]+\S/`) match a `#` line inside a ``` / ~~~ fence. A context doc
whose ```` ```bash ```` block carries `# Check connectivity` had that **comment**
read as a section boundary: the anchor section ended mid-fence and the seed was
inserted **inside** the code block. The live instance in this tree is
`Projects/co-abap/docs/co-abap.context.md` (several `# 1. …` shell comments
inside fences); the class was reported against co-security.

### Defect 2 — common top-level dirs never delivered

`variantAssetDirs` enumerates only `templates/<variant>` top-level directories.
`templates/common`'s own top-level asset directories — `schemas/`, `decisions/`,
`governance/`, `process/` — sit outside `KNOWN_TOP_DIRS` in
`scripts/lib/upgrade-policy.ts`, so **neither** pass delivers them: TEMPLATE TREE
SYNC walks `docs/`, `agents/`, `skills/`, `scripts/` and root files; VARIANT ASSET
DIRS never looked at `templates/common`. 12/16 projects never received
`schemas/**` or the `decisions/_template/`, `governance/_template/`,
`process/_template/` seeds.

### Defect 3 — phantom fleet member

`deriveFleet()` admitted every `Projects/co-*` directory that was not a
`.git`-as-FILE linked worktree. A directory with **no `.git` at all** fell
through `isLinkedWorktree()` (which is false for a missing entry) and was pushed
as a member. `Projects/co-security-worktrees` — an empty, non-git directory —
made `fleet-list.ts` return **17** members over a 16-project fleet and
`fleet-script-parity` report **209** phantom `deliveryGaps`. A fleet upgrade
driven by that list would target a directory that is not a repository.

## 2. Requirements

1. A seeded base section must be present in the delivered file, and the merge
   that preceded it must survive.
2. A section the **variant template authors** is never auto-removed by
   commonization, at any overlap score. Commonization prunes PROJECT-authored
   duplication; it never prunes template-owned shape.
3. Heading detection is fenced-code aware. A `#`/`##` line inside a ``` / ~~~
   block is a code comment, never a section boundary.
4. Dry-run prints the same REMOVE/KEEP verdicts the apply run performs.
5. A `BASE_SECTION_SEEDED` claim that the file does not satisfy is an ERROR and
   fails the run.
6. `templates/common` top-level asset dirs outside `KNOWN_TOP_DIRS` are
   delivered by VARIANT ASSET DIRS; a variant dir of the same name still wins;
   every copy still passes per-file `resolveClaim` pass-identity filtering.
7. A fleet member is an independent git checkout (`.git` DIRECTORY). `.git` as
   a FILE is a reported worktree skip; NO `.git` is a reported husk skip.
8. No verdict, plan counter, or existing log wording changes beyond the stated
   additions.

## 3. The invariant

> **A delivery claim is true or the run fails; commonization prunes
> project-authored duplication, never template-owned shape; a fleet member is an
> independent git checkout, and every rejected directory is reported.**

Each clause maps to one defect:

| Clause | Fix | Enforcement |
|---|---|---|
| claim is true or the run fails | F1 + F5 | post-pass honesty check → CONFLICT (ERROR) + exit 1 |
| never prune template-owned shape | F3 | `isTemplateAuthoredSection()` guard in commonization |
| fence-aware shape | F2 | `fencedLineFlags()` in every heading scan |
| common dirs delivered | Defect 2 | `deliverableCommonAssetDirs()` enumeration |
| member is a checkout; rejections reported | Defect 3 | `isGitCheckoutDir()` + `skippedFleetDirs()` |

## 4. Chosen fixes

### F1 — seed the post-merge content (D1)

```ts
const seed = seedBaseSections(finalContent, tplContent); // POST-merge bytes
if (seed.seeded.length > 0) {
  finalContent = seed.content;
  finalMerged = finalMerged || seed.seeded.length > 0;
```

The seeder is additive-only by construction, so feeding it the merged document
cannot lose merge output: it inserts sections and returns everything else
byte-unchanged.

### F2 — fence awareness (D3)

`fencedLineFlags(lines)` computes fence state per line (a ``` / ~~~ delimiter
toggles state **after** itself, so the delimiter is outside the fence).
`parseBaseSections()`, `sectionEndInProject()`, and the project heading index all
consult it. A `#` line inside a fence never starts or ends a section.

### F3 — template-owned sections are never pruned (D2)

`templateBaseSectionKeys(templateContent)` returns the template's base-region
H2/H3 headings (outside every managed-zone span, fence-aware) as normalized
identity keys; `isTemplateAuthoredSection(heading, keys)` is the single ownership
predicate. `CONTEXT_COMMONIZATION` checks it before the `remove` branch and logs:

```
KEEP (template-authored section): computational integrity (overlap 0.67 — the variant
  template's base region authors this section; commonization prunes project-authored
  duplication, never template-owned shape)
```

The `W2_REMOVE_THRESHOLD` (0.65) is **unchanged**. Raising it would only move the
collision; ownership decides, not similarity. A project-only section at 0.67 is
still removed exactly as before.

### F4 — dry-run parity

Apply mode runs commonization **after** DOCS_MERGE wrote the seeded content, so
commonization reads the post-seed bytes. Dry-run writes nothing, so it now
classifies `seedBaseSections(onDiskContent, variantContextTemplate).content` —
the same logical input the apply run sees. `[DRY RUN]` therefore prints the same
REMOVE/KEEP lines the apply run performs.

### F5 — `BASE_SECTION_SEEDED` honesty check

Every seed pushes `{rel, heading}` into `seededExpectations`. After every
content-mutating pass (commonization included) and before the delivery manifest
is written, each claimed heading is re-read from the final on-disk file. A
missing heading records `CONFLICT` (ERROR) with the detail
"`BASE_SECTION_SEEDED honesty check FAILED`" and the run exits non-zero through
the existing ERROR-severity gate. "Claimed but absent" can no longer ship. The
check is apply-mode only (a dry run writes nothing).

### Defect 2 — common-dir enumeration

`deliverableCommonAssetDirs(commonDirNames, variantDirNames, exclude)` in
`scripts/lib/upgrade-policy.ts` returns the `templates/common` top-level dirs
that (a) are not a variant dir of the same name, (b) are not `KNOWN_TOP_DIRS`,
and (c) are not in the pass's `VARIANT_ASSET_DIR_SKIP`. The engine syncs each
with the existing `syncAssetDir()` walk from `templates/common/<dir>`, and logs
one `COMMON DIR <dir>/` line plus a `COMMON_DIR_DELIVERY` (INFO) decision row per
directory. `.trail` joins `VARIANT_ASSET_DIR_SKIP` (tool-owned self-managed
surface whose three wiring files are ADD_IF_MISSING on TEMPLATE TREE SYNC —
enumerating it would announce a directory this pass never delivers).

The per-file `resolveClaim` pass-identity filter is untouched, so `procedures/**`
(owned by the PROCEDURES pass) can never slip through even if the enumeration
were wrong.

**Known limitation (deliberate):** when a variant template already ships a
directory of the same name (co-abap and co-game ship `decisions/`,
`governance/`, `process/`), the variant directory wins and the common copy's
sub-tree is **not** merged into it. A variant that shadows a common dir name does
not inherit common-only subtrees inside it. That is the prescribed
"variant dirs win on name collision" rule; per-project follow-up (adding
`_template/` to those variant dirs) is a content change, not an engine change.

### Defect 3 — `.git` DIRECTORY is the admission predicate

`isGitCheckoutDir(dir)` stats `<dir>/.git` and requires a directory. `deriveFleet()`
now:

1. `.git` FILE → skip, `kind: "linked-worktree"` (v1.3.0 behavior, reported);
2. `.git` absent → skip, `kind: "no-git"` (new, reported);
3. `.git` DIRECTORY → member.

`skippedFleetDirs()` returns every skip; `skippedLinkedWorktrees()` keeps its
v1.3.0 contract (worktree skips only) for existing consumers. `fleet-list.ts`
prints every skip on **stderr** (`stdout` stays the pure path list) and `--json`
`skipped[]` rows carry `{id, path, kind, reason}`.
`isFleetProjectPath()` returns the same structural verdict, so a non-existent or
`.git`-less path is never a fleet member path.

## 5. Behaviour matrix

| Input | before | after |
|---|---|---|
| context doc missing a template base section | seeded from pre-merge bytes, merge lost | seeded from post-merge bytes, merge kept, claim verified |
| template-authored section at overlap 0.67 | REMOVE (silent) | `KEEP (template-authored section)` |
| project-only section at overlap ≥ 0.65 | REMOVE | REMOVE (unchanged) |
| `# comment` inside a ``` fence | treated as a heading | code comment (ignored) |
| dry-run commonization verdict | pre-seed bytes | post-seed bytes (parity) |
| `templates/common/schemas/` | never delivered | delivered (NEW) by VARIANT ASSET DIRS |
| variant dir shadows a common dir name | variant dir delivered | variant dir delivered (common subtree not merged) |
| `Projects/<co-*>` with `.git` DIRECTORY | member | member |
| `Projects/<co-*>` with `.git` FILE | skipped + reported | skipped + reported (unchanged) |
| `Projects/<co-*>` with NO `.git` | **member** | **skipped + reported** (`no-git`) |

## 6. Non-goals

- No change to `W2_REMOVE_THRESHOLD`, `W2_REVIEW_FLOOR`, or the classifier in
  `scripts/helpers/context-sections.ts` (already fence-aware).
- No new managed-zone marker syntax.
- No merge of common subtrees into a variant directory of the same name.
- No `.trail`/tool-owned surface delivery (self-managed by design).
- No change to registry-excluded ids or the `co-*` naming rule.

## 7. Verification

Unit (`bun run test:unit`, 6658 tests, green):

- `tests/unit/base-section-seed.test.ts` — fence case (seed lands after the
  closing fence, never inside); template-side fence case; **composition** case
  (`seedBaseSections(mergeManagedBlocks(x,tpl).content, tpl)` keeps both restamped
  blocks **and** the seeded heading, while `seedBaseSections(x, tpl)` discards
  the merge); commonization guard (a template-authored heading at 0.67 is
  KEEP; a project-only heading is not protected); `templateBaseSectionKeys()`
  excludes zone-owned headings and is fence-aware.
- `tests/unit/fleet-membership.test.ts` — no-`.git` directory is not a member and
  is reported with `kind: "no-git"`; `.git` DIRECTORY is a member; `.git` FILE is
  a worktree skip; `isFleetProjectPath()` agrees on all three shapes.
- `tests/unit/fleet-list.test.ts` — no-git skip line on stderr; `--json` `kind`.
- `tests/unit/upgrade-policy.test.ts` — `deliverableCommonAssetDirs()` (KNOWN_TOP
  exclusion, variant-wins, `procedures` never enumerated, every returned dir
  resolves to the VARIANT ASSET DIRS channel); `COMMON_DIR_DELIVERY` = INFO.
- Existing fixtures updated for the new structural membership rule
  (`fleet-visibility-check`, `validate-variant-readiness`, `tenant-loop-list`):
  a member fixture now carries a `.git` DIRECTORY.

Dry-run / scratch evidence (apply runs only on copies outside the repo):

- `co-work --dry-run`: `BASE_SECTION_SEEDED` **and**
  `KEEP (template-authored section)` printed, zero
  `REMOVE … computational integrity`.
- `co-game --dry-run`: same.
- `co-abap --dry-run`: `COMMON DIR schemas/` + six `NEW schemas/*.json`
  (Defect 2); no double delivery of `agents/`, `skills/`, `scripts/`, `docs/`,
  platform dirs.
- Scratch apply on a copy of co-work outside the repo:
  `grep -c '^## Computational Integrity$' == 1`, VARIANT-INJECT zone length
  unchanged (19), honesty check `✅ … all 1 claimed section(s) present`, and a
  committed re-run is byte-identical (idempotent).
- Scratch apply on a copy carrying an injected ```` ```bash ```` fence with
  `# Check connectivity`: the seed lands **after** the closing fence (CI line
  150 > fence close line 148), never inside.
- `bun scripts/fleet-list.ts --root <workspace>` → **16** members and one
  `SKIP Projects/co-security-worktrees — … not a git checkout …` line on stderr
  (17 before).

## 8. Deviations and notes

- The fenced case in this tree lives in
  `Projects/co-abap/docs/co-abap.context.md` (shell comments inside fences), not
  in co-security's context doc (which has no fence and already carries
  `## Computational Integrity`); the defect class and the fix are identical. The
  scratch fence fixture proves the placement behaviour end to end.
- The reported managed-block lengths `[31, 11]` do not correspond to any
  co-work/co-game context doc in this tree (each carries one VARIANT-INJECT zone,
  19 or 43 lines). The property those numbers stood for — both managed blocks
  survive the seed — is pinned by the composition unit test with a synthetic
  two-block document.
- `scripts/upgrade-project.ts` is a **protected path** (ADR-0105). This change
  lands as a PR that stays open for human merge; the merge gate refuses it with
  `protected_path:scripts/upgrade-project.ts` by design.
