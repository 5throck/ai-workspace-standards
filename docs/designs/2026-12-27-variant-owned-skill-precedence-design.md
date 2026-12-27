# Upgrade: a Variant-Owned Skill Wins over the Common Copy

- **Spec ID:** `2026-12-27-variant-owned-skill-precedence-design`
- **Status:** implemented
- **Date:** 2026-12-27
- **Scope:** `scripts/upgrade-project.ts` (common skills pass) and its tests.

## Context

Scaffolding overlays `templates/<variant>/skills/` on `templates/common/skills/`, so for a
name both ship, the project gets the variant copy. The upgrade ran two passes over the same
project path: the common skills pass, then the variant skills pass.

With equal versions and different bytes, the common pass saw a project file that matched
its delivery baseline and advanced it to the common copy (`SYNC_TEMPLATE_ADVANCE`). The
variant pass then saw a file that no longer matched the prior baseline and preserved it
(`DRIFT_PRESERVE`). The variant skill was lost. The next upgrade recorded the common bytes
as delivered and swapped the variant copy back, so the file changed on every upgrade.

## Decision

The common skills pass skips every skill that has
`templates/<variant>/skills/<name>/SKILL.md`. The variant skills pass is the only one that
delivers it. A copy an earlier upgrade overwrote matches its baseline, so the variant pass
restores it on the next upgrade.

A file that only the common copy of such a skill ships would no longer be delivered by
upgrade. No current common and variant pair has such a file.

## Exposure

A skill is exposed only when both copies have the same version and different bytes:
co-work `project-review`, and co-safety `project-review`, `script-lifecycle-manager`,
`skill-lifecycle-manager`, `sync`, `team-builder` and `translate`. The other same-named
pairs are identical or have a newer variant version.

## Alternatives rejected

- Bump the variant skill versions: it hides the case until the common version catches up.
- Compare against a per-source baseline: it records more state for a file that only one
  source should ever write.

## Verification

`tests/unit/upgrade-variant-owned-skill.test.ts` covers a first delivery, an untouched
variant copy and a copy an earlier upgrade overwrote.
