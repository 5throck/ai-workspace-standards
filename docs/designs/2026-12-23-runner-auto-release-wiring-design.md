# Wiring the template auto-release into the unified runner (v15)

- **Spec id**: `2026-12-23-runner-auto-release-wiring-design`
- **Date**: 2026-12-23
- **Status**: implemented
- **Related**: `docs/designs/2026-09-27-auto-template-release-design.md` (R16, unimplemented), ADR-0105, `prompts.manifest.json`, `docs/governance/automation-prompts/orca-runner-v15.snapshot.txt`.

## Root cause

The 2026-09-27 automatic template release design specified the runner integration
(R16: insert the auto-release step between Phase I completion and Phase II start,
land the bump PR, publish the tag). The scripts (`scripts/auto-release-template.ts`,
`scripts/lib/template-release-classify.ts`, `scripts/release-template.ts`,
`scripts/tag-template.ts`) were delivered and tested, but the runner-prompt edit was
never implemented: `git log -S auto-release-template` shows only the introducing commit
`83acf7329`, and no Orca runner snapshot (v9–v14) or the historical v6 reference names
the step. `templates/VERSION` therefore stayed at 0.35.1 after 2026-12-18 while 182
delivered template paths changed (A 34 / M 148), surfacing only as an audit WARN
("Template release stale"). The script also told callers to run
`ticket.ts create auto-template-release`, an undeclared service id that fails.

## Decision

1. **Orca runner prompt v15** (`docs/governance/automation-prompts/orca-runner-v15.snapshot.txt`):
   - Adds a `TEMPLATE AUTO-RELEASE` amendment and a pipeline bullet between STEP H and
     STEP I. On a clean tree and clear stop gate it runs
     `bun scripts/auto-release-template.ts --release`; exit 3 skips, exit 2/1 files one
     high manual ticket and continues STEP I (never blocking upgrades); exit 0 stages
     only `templates/VERSION templates/CHANGELOG.md`, lands the bump via `dev-sync`,
     merges under the merge predicate when CLEAN, then publishes the tag with
     `bun scripts/tag-template.ts --fail-on-push-error`. Skipped in degraded mode.
   - The same-night STEP I upgrade records then carry the fresh template version and
     the tag captures the night's merged template changes.
   - `prompts.manifest.json` updates the 599d872c entry to the v15 snapshot hash;
     `orca-runner-v14.snapshot.txt` stays as the prior ratified generation. The live
     Orca automation prompt is updated to the exact v15 bytes with
     `--workspace-mode new-per-run` and verified with
     `bun scripts/verify-prompt-integrity.ts --exec-closure`.
2. **Execution-surface allowlist**: add `scripts/auto-release-template.ts` and
   `scripts/tag-template.ts` to `docs/runner-exec-allowlist.json` (exec-closure).
3. **`scripts/auto-release-template.ts` v1.1.0**: replace the invalid
   `ticket.ts create auto-template-release` guidance with the valid
   `ticket.ts create --manual "<title>" --priority high` form; SCRIPTS.md row updated.
4. **Regression pin**: `tests/unit/orca-prompt-integrity.test.ts` asserts the manifest
   hash matches the v15 snapshot, that auto-release runs between STEP H and STEP I,
   and that both scripts are in the execution allowlist.

## Verification

- `bun test tests/unit/orca-prompt-integrity.test.ts` — pass.
- `bun scripts/audit.ts` — all checks passed.
- Post-merge: live Orca prompt updated; `bun scripts/verify-prompt-integrity.ts --exec-closure`
  reports `1/1 match` and exec-closure ok including the two new scripts.
- Manual live-path proof already exercised on 2026-12-23: `auto-release-template.ts --release`
  classified the window MINOR and prepared 0.36.0.
