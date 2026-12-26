# Disclaimer Delivery to Templates and Existing Projects

- **Status**: implemented (user approval 2026-12-26; delivery to existing projects not yet run)
- **Date**: 2026-12-26
- **Risk**: high. The change touches more than three template files.
- **User decision (2026-12-26)**: one common text per language for all variants and projects. No
  per-variant wording. The warranty line refers to "the LICENSE file" and names no licence.

## Context

Every template README must carry a responsibility and disclaimer notice. Projects that already exist
must receive it through `scripts/upgrade-project.ts`.

Evidence is from main at `92fff7661` and from the 17 projects in `Projects/co-*` (read only).

| # | Fact | Source |
|---|------|--------|
| 1 | An upgrade never writes `README.md` or `README_ko.md`. Their policy is `PRESERVE` | `upgrade-policy.ts` `PRESERVE_FILES`; the PRESERVE pass in `upgrade-project.ts` |
| 2 | `LICENSE` and `SECURITY.md` are copied only when missing. An existing copy is never updated | `GOVERNANCE FILES` pass |
| 3 | All 17 projects have both README files. Their last lines differ, and one Korean README ends with a local-patch comment | survey |
| 4 | One project has its own disclaimer section, in both languages. The other 16 have none | survey |
| 5 | The projects carry four different `LICENSE` files. Three differ from the common copy | survey |
| 6 | `README.md` stores a hash of its body, and `README_ko.md` stores the same hash. The commit hook blocks a mismatch. One project does not use the hash | `verify-readme-sync.ts`; survey |
| 7 | The commit hook sets `Last Updated:` to today in staged Markdown files, and checks the README hash afterwards | `hooks/pre-commit.ts` steps 1 and 5 |
| 8 | A template README fails check WS-08 if it has a non-standard H2 heading | `validate-templates.ts` |
| 9 | When block counts differ, `mergeManagedBlocks` replaces everything from the first block to the last | `managed-block-merge.ts` |

## Options

| Option | For | Against | Decision |
|--------|-----|---------|----------|
| A. Marked block inside both README files | The notice is where the user asked for it. No new file in projects. Later wording changes reach projects | The upgrade gains one narrow write to a project-owned file | **Chosen** |
| B. Delivered `DISCLAIMER.md` and `DISCLAIMER_ko.md`, plus a README link | The full text stays outside the README | The link needs the same README write as option A, and adds two files per project | Rejected |
| C. Delivered `DISCLAIMER.md` without a link | No README write | Readers of the README do not see the notice | Rejected |
| D. Add README files to the existing merge pass | Little new code | Fact 9: a duplicated marker could delete project text. The pass has no opt-out | Rejected |

## Decision

### 1. Single source

The source is the marked block in `templates/common/README.md` (English) and
`templates/common/README_ko.md` (Korean). No new source file is needed. Both paths already satisfy the
language policy and the upgrade policy.

```markdown
<!-- COMMON-DISCLAIMER:START sha256=<first 12 hex digits of the block text hash> -->
### Responsibility and Disclaimer

The workspace template used here is a tool. Its outputs support decisions. They are not professional advice.

The individual or company that adopts the template is responsible for:

- how the template and its outputs are used
- how data is collected, stored, processed and shared
- compliance with applicable laws and regulations
- the permits and licenses that its activities need
- every decision made with or without its outputs

Warranty and liability terms are in the LICENSE file.
<!-- COMMON-DISCLAIMER:END -->
```

- "The workspace template used here" is correct in a template README and in a project README.
- The heading is H3 because of fact 8.
- "LICENSE" is plain text, not a link. Two variant templates have no `LICENSE` file of their own.
- The hash covers the text between the markers, with line endings normalized. It shows whether someone
  changed the block after delivery.

### 2. One function for all writers

A new L0 script, `scripts/sync-disclaimer.ts`, exports one pure function. The function receives a README
text and the source block, and returns the new text and a result.

| README state | Result | Write |
|--------------|--------|-------|
| No markers, no notice of its own | `inserted` | Append the block at the end of the file |
| One valid block, text matches its marker hash, source is newer | `updated` | Replace that block in place |
| One valid block, equal to the source | `current` | None |
| One valid block, text does not match its marker hash | `held-edited` | None |
| No markers, but a heading of its own for a disclaimer | `held-own-notice` | None |
| Missing, duplicated, nested or reversed marker | `held-malformed` | None; warn |

Rules:

- **Project text is safe.** The function writes only at the end of the file or between one valid marker
  pair. All other bytes stay the same, except the date and hash fields in section 3.
- **No anchor is needed.** The block goes to the end of the file, because README endings differ (fact 3).
  A project may move the block. Later updates keep its position.
- **Opt-out.** A project can edit or empty the text between the markers. The upgrade then leaves the block
  alone. If a project deletes the markers too, the next upgrade adds the block again.
- **Own notice.** The function looks at headings only, outside code fences. It matches "disclaimer",
  "limitation of liability" and the Korean equivalents. It does not match the general word
  "responsibility", which also appears in headings about roles.
- **Languages.** `README.md` receives the English block and `README_ko.md` the Korean block. The function
  creates no README file, and ignores other languages until a source exists.
- **The pair stays together.** If either file is held, the function writes neither.
- **Line endings.** The block uses the line endings of the target file.

### 3. Upgrade path

`upgrade-project.ts` gains one pass, `DISCLAIMER`, after `GOVERNANCE FILES`. The pass does this:

1. Call the function for the README pair.
2. If `README.md` changes, set its `Last Updated:` date to the local day. The commit hook would do the
   same (fact 7), and the hash must include that date.
3. Refresh the hash fields only if they were valid before the write. Do not add a missing field. Do not
   repair a hash that was already stale, because that would hide an old translation.
4. Record a decision row: `NEW`, `UPDATE` or `SKIP` with the reason. Use severity WARN for
   `held-malformed`.
5. Call `noteDelivered` for each changed file, so that `/sync` can attribute the change to the upgrade.

`--dry-run` prints the same rows and writes nothing. A second run finds `current` and writes nothing.

The `PRESERVE` policy for README files stays. Its comment and the PRESERVE log text name this one
exception. Projects never receive a whole README.

**Known limit**: if the upgrade is committed on a later day, the commit hook changes the date again and
the hash check fails. This limit exists today for every README edit. The fix is
`bun scripts/verify-readme-sync.ts --update-hashes`, then the same hash in `README_ko.md`.

### 4. Licences that differ

The text names no licence and makes no claim about warranty. It stays correct for a project with a
commercial appendix, its own copyright line or another licence. The pass never reads or writes `LICENSE`.

### 5. New projects and templates

- **Templates.** `bun scripts/sync-disclaimer.ts --templates` writes the source block into the 34 variant
  README files. It also writes `templates/common/docs/README.template.md` and its Korean twin. It
  refreshes the hash fields.
- **Drift check.** `validate-templates.ts` fails if a template README lacks the block, differs from the
  source, or has the notice heading outside the block.
- **New projects.** `new-project.ts` copies the variant README, which already has the block. It then calls
  the same function just before its README hash step (section 5a). Normally the result is `current`.
- **Adopted projects.** `adopt-project.ts` does not change. The next upgrade delivers the block.
- **New variants.** `generate-l3-readme.ts` renders the README templates, so the block is included.

### 6. What the current README edits become

The docs-writer edits are uncommitted in the `co-newbiz-docs` worktree. They have no markers and use
per-variant wording. If they merge as they are, new projects would hold an unmarked notice. The upgrade
would treat it as the project's own notice and never update it.

1. Put the markers and the common text into `templates/common/README.md` and `README_ko.md`.
2. In the 34 variant files and the two README templates, replace the whole unmarked section with the same
   block. Keep its position. Remove all per-variant wording.
3. Remove the sentence about the AI governance assessment. It is a process step, not a disclaimer.
4. Refresh the README hashes.

These README edits and the script can merge separately, but the markers must be in the first merge.

## Files to change

| File | Action | Description |
|------|--------|-------------|
| `templates/common/README.md`, `README_ko.md` | modify | Source block |
| `templates/co-*/README.md`, `README_ko.md` (34) | modify | Copy of the block |
| `templates/common/docs/README.template.md`, `README_ko.template.md` | modify | Copy of the block |
| `scripts/sync-disclaimer.ts` | create | Pure function and `--templates` command |
| `scripts/upgrade-project.ts` | modify | `DISCLAIMER` pass |
| `scripts/new-project.ts` | modify | One call before section 5a |
| `scripts/validate-templates.ts` | modify | Drift check |
| `scripts/lib/upgrade-policy.ts` and its common copy | modify | Comment only: the README exception |
| `docs/guides/project-upgrade-guide.md` | modify | What the upgrade adds, and how to opt out |
| `tests/unit/` | create | Tests for the acceptance criteria |

Script registry rows, version bumps and changelog entries follow the usual rules.

## Platform Impact

| Platform | Impact | Files affected |
|----------|--------|----------------|
| Claude Code | None. README files are not instruction files, and no hook changes | N/A |
| Antigravity (GEMINI.md) | None. For the same reason, `GEMINI.md` and `.gemini/` do not change | N/A |
| templates/common | Propagation required | README pair, README templates, `upgrade-policy.ts` copy |

Windows and Unix behave the same: the script is TypeScript and keeps the line endings of each file.

## Acceptance criteria

- [ ] For each state in section 2, a unit test checks the result and the exact output.
- [ ] After an insert or update, all project text outside the block, date and hash fields is unchanged.
- [ ] A second upgrade run changes no README file.
- [ ] An edited or empty block, and a project's own notice, survive an upgrade unchanged.
- [ ] A file with two start markers, or a start without an end, is not written, and the log warns.
- [ ] A valid hash pair stays valid. A stale or missing hash stays as it was.
- [ ] After an upgrade, a same-day commit passes the README check in the commit hook.
- [ ] CRLF files keep CRLF.
- [ ] `--rollback` restores both README files.
- [ ] A new project of each variant has exactly one notice per README.
- [ ] `validate-templates.ts` fails when one variant copy changes by one word.
- [ ] A dry run on the 17 projects reports 16 inserts and one `held-own-notice`.

## Rollout

1. Merge the marked README text.
2. Merge the script, the upgrade pass and the checks.
3. Dry-run one project, then upgrade it and review the diff.
4. Deliver to the other projects in the normal upgrade cycle, one pull request per project.

## Open questions

Both were answered by the user's approval of this design (2026-12-26):

1. **Own notice.** A project with its own notice keeps only that notice.
2. **Approval to write README files.** An upgrade may add the one marked block.
