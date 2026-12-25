# Variant HERMES.md Single Source

- **Status**: implemented (option A, approved by the user on 2026-12-25)
- **Date**: 2026-12-25
- **Scope**: `templates/co-*/HERMES.md`, the HERMES propagation domains, one template check, ADR-0093.
- **Risk**: high. The change touches more than three template files, so it needs explicit user approval.

## Context

Common edits to `templates/common/HERMES.md` do not reach the variant copies. PR 2744 restored
the missing lines by hand. The cause is still present. Evidence is from main at `cf88cf194`,
which includes PR 2744.

**How delivery works today**

- `/sync` step 4.51 runs `propagate-to-templates.ts --apply --governance-l1 --docs`. The first
  part writes the root file to `templates/common`. The second part (`publishDocs`) injects
  zones into the variants, for each `marker-inject` domain in `scripts/propagation-map.json`.
- For HERMES.md, only the `hermes-bootstrap` domain exists. It carries the
  `COMMON-HERMES-BOOTSTRAP` zone (4 lines). No domain carries the `COMMON-HERMES` zone, which
  holds all policy sections. The "Hermes Platform Mechanics" section is in no zone.
- `new-project.ts` copies `templates/common` first, then lets the variant file overwrite it.
- `upgrade-project.ts` uses the variant file when it exists, else the common file
  (`resolveTemplate`). For the same zone, the variant's text wins. A stale variant copy
  therefore removes newer common text from projects.

**Why no check failed**

| Check | Gap |
|-------|-----|
| `validate-templates` PM-02 | Does not compare the content of listed variants, and has no `COMMON-HERMES` domain to read |
| `variant-common-shadow` | Only warns, and `variant-shadow-allowlist.json` exempts `HERMES.md` for every variant |
| `propagate-to-templates --check-drift` | Skips all `marker-inject` domains |

**What the 17 copies contain**

| Variants | Difference from common |
|----------|------------------------|
| 15 variants | None (byte-identical) |
| co-architect | One extra blank line |
| co-abap | Sections 7 (SAP safety) and 8 (parallel dispatch), inside the `COMMON-HERMES` zone |

So 16 copies have no purpose of their own. No variant ships `CLAUDE.md` or `GEMINI.md`. Commit
`2d860f051` (#259) removed those copies for the same reason. ADR-0093 later added the HERMES.md
copies.

co-abap needs its own file. Hermes loads one context file and cuts it at 20,000 characters. The
same SAP rules in co-abap's `AGENTS.md` start near character 42,000.

## Decision

Remove the duplicates, and protect the one copy that has real content.

1. **Delete 16 copies.** Every variant except co-abap uses `templates/common/HERMES.md`. Scaffold
   and upgrade already support an absent variant file.
2. **Move the co-abap sections out of the common zone.** Put sections 7 and 8 directly after
   `<!-- COMMON-HERMES:END -->`, unchanged, between `<!-- VARIANT-INJECT: co_abap_sap_safety -->`
   and `<!-- END VARIANT-INJECT -->`. The upgrade engine already merges these blocks by key. The
   key must not contain a hyphen, because the engine's pattern rejects it.
3. **Propagate both zones to co-abap.** Add a `hermes-common` domain for the `COMMON-HERMES`
   marker. Both HERMES domains list only `co-abap`. `/sync` then updates co-abap with no new step.
4. **Add a check that fails on drift** (next section).
5. **Make zone replacement literal.** `replaceCommonSection` passes the zone text to
   `String.replace` as a replacement string. A `$&` in common text would insert the whole old zone.
   Use a replacer function in both calls. No current zone contains such text.

### The check: `instruction-file-parity` (ERROR)

Add it to `scripts/validate-templates.ts`. For each `CLAUDE.md`, `GEMINI.md` and `HERMES.md` in a
`templates/co-*` directory:

1. Remove the `VARIANT-INJECT` blocks. Ignore line-ending style and repeated blank lines.
2. If the rest differs from the common file: fail with "drift". The hint names
   `propagate-to-templates.ts --docs --apply`. For text outside a zone, it says to copy the common text.
3. If the rest is equal but the file has no `VARIANT-INJECT` block: fail with "redundant copy,
   delete it".

The check compares the whole file, so it also covers text that is in no zone. It also stops a new
variant from adding a duplicate. `CODEX.md` is not included yet (see "Related gaps").

### Alternatives

| Option | Result |
|--------|--------|
| B. Keep 17 copies; add `hermes-common` for all; use the check without rule 3 | Works, and keeps ADR-0093 as written. It keeps 16 duplicates, and text outside the zones still needs 17 manual edits. **Use this if the user wants a file in every variant.** |
| C. Add only the `hermes-common` domain | Rejected: deletes the SAP rules from co-abap on the first `/sync`. |
| D. Delete all 17 copies | Rejected: Hermes would not load the SAP rules in co-abap by default. |
| E. New engine mode that builds a variant file from common plus an addition | Rejected: new code for one file. |
| F. Add `HERMES.md` to `SCAFFOLD_COMMON_OWNED_FILES` (WS-07) | Rejected: that list has no exceptions, and the scaffold would skip co-abap's file. |

## Files

| File | Change |
|------|--------|
| `templates/<16 variants>/HERMES.md` | Delete |
| `templates/co-abap/HERMES.md` | Move sections 7 and 8 into the `VARIANT-INJECT` block |
| `scripts/propagation-map.json` | `hermes-bootstrap`: list only co-abap, drop `exclude_variants`, fix the note. Add `hermes-common`. Bump the version |
| `scripts/propagate-to-templates.ts` | Literal replacement (two calls); version |
| `scripts/validate-templates.ts` | New check; version |
| `scripts/validate-surface-registry.ts` | Add `HERMES.md` to `SCAFFOLD_COMPOSED`; correct its comment; version. Without this, 16 variants fail |
| `docs/templates/variant-shadow-allowlist.json` | `HERMES.md`: `"*"` becomes `["co-abap"]` |
| `templates/co-develop/`, `templates/co-learning/` `README.md`, `README_ko.md` | List HERMES.md as delivered from common |
| `docs/adr/0093-hermes-md-instruction-file.md` | Amendment 3: variants carry a copy only for variant content |
| `tests/unit/validate-surface-registry.test.ts` | Update three tests; use `AGENTS.md` as the missing static file |
| Tests for the check, the co-abap merge and the literal replacement | New cases |
| `templates/common/scripts/` copies, `SCRIPTS.md`, lifecycle records, `VERSION_MANIFEST.md`, spec registry, `CHANGELOG.md` | Generated or registered at `/sync` |

`dev-sync.ts`, `upgrade-project.ts`, `new-project.ts` and `variant-export.ts` do not change.

**One PR is required.** The map, the deletions and `SCAFFOLD_COMPOSED` depend on each other. A split
PR fails PM-02 or the surface check. This is an exception to the rule that root and template changes
stay separate (`CLAUDE.md` §9), as in ADR-0093 Amendment 2.

## Migration

1. Write the tests first. Run the check on the current tree and see it fail for 17 files.
2. Edit the co-abap file and the map. Delete the 16 copies. Edit the two validators.
3. Run `propagate-to-templates.ts --docs --dry-run`. It must report no pending HERMES.md update.
4. Run `validate-templates.ts` and `bun run test:unit`, then `/sync`.
5. Existing projects need no manual step. Upgrade co-abap first and review the diff.

**Effect on existing projects**

- All except co-abap: the upgrade result is identical to the result with today's templates.
- co-abap: the SAP sections move to the end of the file at the next upgrade, after the trail
  block. No SAP line is lost. The file is about 13,400 characters, below the 20,000 limit.
- New scaffolds: one HTML comment loses the word `CONSTITUTION.md`, because the scaffold cleans
  common files. `CLAUDE.md` and `CODEX.md` already behave this way.

**Variant export (co-newbiz).** `HERMES.md` is `templateOwned` in the export manifest. The exporter
keeps such a file only when it exists, so a new export does not restore it. Keep the manifest entry:
without it, the source project's `HERMES.md` is an uncovered file and the export stops.

## Risks

| Risk | Control |
|------|---------|
| SAP safety text is lost | Test: merge the old co-abap file; every SAP line is present once and a second merge changes nothing |
| A project edited text inside the co-abap SAP sections | The template text wins, as today. Review the co-abap upgrade diff |
| Common text outside the zones changes | The check fails until co-abap is edited by hand (one file, not 17) |
| A tool expects a variant HERMES.md | The full unit suite found only `validate-surface-registry` |

## Related gaps (not in this change)

1. **co-architect `CODEX.md` is behind common, but do not simply delete it.** It says that the PM
   dispatch gate is not hook-wired. That is true: co-architect's own `.codex/hooks.json` has no such
   hook. The common text would claim a protection that co-architect does not have. Align
   `.codex/hooks.json` first, then delete the copy and add `CODEX.md` to the check.
2. **Variant `AGENTS.md` lacks "Orca Tier Dispatch" (17 of 17).** The section is outside the
   `COMMON-AGENTS` zone, so no domain carries it. `AGENTS.md` has real variant content and cannot be
   deleted. Move the section into that zone in the root file. All 17 `COMMON-AGENTS` zones are
   identical to common today, but no check fails if one drifts.
3. **Existing projects do not receive text outside the `COMMON-HERMES` zone.** The upgrade engine does
   not know the `COMMON-HERMES-BOOTSTRAP` marker. In a simulation, 13 of 16 fleet projects still
   lacked the bootstrap text or other common lines after an upgrade.

## Verification

**Done, on a scratch clone with throwaway projects**

- The check fails for all 17 copies on main before PR 2744, and passes with this design.
- A common edit inside the zone fails the check. `--docs --apply` updates co-abap, the check passes,
  and the SAP block is unchanged. An edit outside the zones still fails, as intended.
- Scaffolds of co-deck, co-abap and co-architect succeed. Upgrade dry runs of projects made from
  today's templates succeed.
- In-memory merges of the real fleet `HERMES.md` files gave the effects listed above.
- `validate-templates` and the unit suite (8,282 tests) reported only the three surface-registry
  tests and the missing version bump, both listed under "Files".

**Not verified**

- An applied (not dry-run) upgrade, `/sync` end to end, CI and Windows.
- A co-newbiz re-export, and the pipeline that turns a project into a variant. Both were checked by
  reading code or not at all; the new check reports a duplicate if one appears.
- Hermes loading the changed co-abap file.
- Whether co-abap's `scripts/dispatch-parallel.ts --platform hermes` text is correct. Its `AGENTS.md`
  names `scripts/co-abap/dispatch-parallel.ts`. This design moves the text without editing it.

**Acceptance criteria**

- [ ] `templates/co-abap/HERMES.md` is the only variant HERMES.md.
- [ ] Changing one line in the common file makes `validate-templates` fail until co-abap matches.
- [ ] Every co-abap SAP line is present once after a scaffold and after an upgrade.
- [ ] `validate-templates`, `validate-surface-registry` and `bun run test:unit` pass.

## Platform Impact

| Platform | Impact |
|----------|--------|
| Claude Code | None: `CLAUDE.md` does not change. The new check also guards it |
| Antigravity | None: `GEMINI.md` does not change, because no variant carries a copy. The new check also guards it |
| Hermes | Same content for all variants. In co-abap, the SAP sections move below the common zone |
| templates/common | `HERMES.md` does not change. The script copies and the map copy are republished |

## Accessibility

Not applicable: no user interface.
