# Variant and Upgrade Tool Defects

- **Status**: approved
- **Date**: 2026-12-23
- **Scope**: Fifteen verified review findings in the upgrade, variant conversion and
  scaffold tooling (root `scripts/`, `skills/`, `tests/`, `docs/`).

## Context

A review of the variant ("variant conversion") and `upgrade-project` tooling found
defects that lose data, report success falsely, or make the pipeline unable to succeed.

## Decisions

1. **Rollback.** Apply mode refuses a dirty tree. The run records the pre-upgrade HEAD
   and the paths it delivered in `<git-dir>/upgrade-rollback.json` (never part of the
   work tree). `--rollback` restores exactly those paths, and refuses when HEAD moved or a
   delivered path was edited afterwards. Gitignored files are outside the record. The record also keeps the on-disk hash of every
   tracked file, so restore reproduces the original line endings under `core.autocrlf`.
2. **Template snapshot.** The l3-to-variant pipeline keeps the previous template until
   the final gate passes; a failure restores it and removes a half-made new target.
3. **Source hygiene.** Conversion copies git-tracked files only, minus a deny list
   (`.env.sample` is allowed). `new-project` applies the same deny list to templates.
4. **Pipeline success.** Generated MCP settings, skill `file` fields and
   `PROMOTION_CHECKLIST.md` are produced; an end-to-end test runs without skip flags.
5. **Coverage.** Every tracked source path the pipeline does not copy is listed, and the
   run fails unless explicitly allowed. Variant scripts and skill assets are copied.
6. **Source immutability.** Phase 1.5 works on a temporary copy of the source project.
7. **Prune safety.** `--prune-removed` ignores L0-only registry rows and requires a
   delivery baseline before retiring a script.
8. **LOCAL-PATCH markers.** Only real markers count, not instruction text about them.
9. **Readiness R4** judges by decision severity, so honoured deletions do not count.
10. **Stale readiness reports** carry a template content hash; a mismatch is a WARNING.
11. **Converter identity.** `name`, `status`, `version` and `lifecycle` are rewritten.
12. **Comment fix** for `--hub-classify-report-only`.
13. **Skill docs** use the real CLI syntax and no `cp -r` advice.
14. **Claim consultation.** Script passes consult `resolveClaim`; no behavior change.
15. **Model registry sync** tolerates a missing co-game design spec.

## Verification

Each item has a regression test. `bun run test:unit` and
`bun scripts/validate-templates.ts` are run before handover.
