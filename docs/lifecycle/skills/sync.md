# Sync Skill — Lifecycle Record

## Metadata
- **Skill**: sync
- **Status**: active
- **Version**: 1.13.2
- **Owner**: automation-engineer
- **Created**: 2026-07-08
- **Last Updated**: 2026-12-14

## Description
Full project sync pipeline covering lifecycle update, audit, L0→L1 publish, commit, push, and PR creation.

## Changelog

- 2026-12-12: v1.13.1 — step 3.8 memory archival retired from the pipeline; archival is now the weekly maintenance action `bun scripts/archive-memory.ts` (`--dry-run` reports eligibility; design docs/designs/2026-12-12-memory-archive-weekly-maintenance-design.md). No other step or gate changes.

- 2026-12-11: v1.13.0 — require the gate evidence head SHA in `gh pr merge --match-head-commit` for an explicitly authorized billing-wall merge; stop and re-evaluate if the head changes.

- 2026-12-06: v1.12.0 — auto-merge green and billing arms now call `scripts/merge-gate.ts` (ADR-0105 Decision 3 re-authorized 2026-12-06; DEC-20261206-01; design docs/designs/2026-12-06-billing-fallback-merge-gate-design.md): an empty rollup no longer qualifies as green, and billing-wall merges require gate evidence + battery exit codes and carry `test-integrity: unverified`. Docs-only body change.
- 2026-12-03: v1.11.1 — document the Git `--no-track` worktree convention and Orca interface limitation (T-20261203-009).
- 2026-11-18: v1.10.0 — new "Conditional Steps (opt-in detection)" section: unconditional gate check (variant.json `syncDetection` OR one-off `--detect-backport` argument; absent = skip, zero new behavior), detector invocation (`scripts/detect-backport.ts --json`), §5.4 single-channel filing via `upstream_request_create` (template-defects layer-routed; reusable-assets `[sync-detect:reusable-asset]` + unsure; over-cap/duplicate/already-filed report-only), the §5.8 warning-only unresolved-template-defect line (never a gate) plus the standalone-upgrade gap-case ruling, and the §5.6 auto-merge close-out predicate (author guard, protected-path guard, checks-green arm OR ADR-0105 billing-block arm; real failures never merge). Design docs/designs/2026-11-17-sync-auto-detection-design.md §5.2/§5.4/§5.6/§5.8 (detection batch PR-D; T-20261118-001). Body change (two conditional sections); gate-off /sync behavior byte-identical (AC-1).
- 2026-11-17: v1.9.2 — step 0 documents the dev-sync 1.50.0 ignore-aware sweep classification (tracked-but-ignored force-staged with `git add -f`, untracked-but-ignored WARN-listed and skipped) and the Session Evidence Duty documents the dev-sync 1.50.0 branch-keyed session-block marker/replace (`<!-- dev-sync:session branch=<branch> -->`, one block per branch per day, `## Skills Used` carried forward verbatim; legacy markerless blocks keep the plain append). Design docs/designs/2026-11-17-root-machinery-batch-design.md §2 (U-20261116-012). Docs-only body change.
- 2026-11-12: v1.9.1 — owner retargeted pm -> automation-engineer (common agent; D9 of design 2026-11-12-sync-ownership-and-common-automation-engineer, CA-3+AE-3). Metadata-only.
- 2026-11-07: v1.9.0 — new "Worktree Landing Variant" section: 9-step isolated-worktree landing procedure under concurrency evidence (T-20261106-010; spec `2026-11-07-session-worktree-convention-design`), including the two live-validated mechanics (CWD guard anchors to `import.meta.dir` so in-worktree dev-sync passes by construction; per-worktree private git dir for the PR body file). Docs-only body change.
- 2026-10-08: v1.8.0 — pipeline table gains step 4.85 Version-Bump Test Gate (dev-sync v1.24.0): a staged `SKILL.md` frontmatter `version:` or script `@version` header change forces `bun run test:unit` before the audit gate, FATAL on failure; skipped when `package.json` has no `test:unit` script (user directive 2026-10-08).
- 2026-09-17: v1.7.0 — instruction-policy wiring: step 3.9 now cites the PM routing path (ADR-0078); step 0 sentence split into single-instruction sentences per ADR-0079 (design doc docs/designs/2026-09-17-instruction-policy-wiring-design.md)
- 2026-09-12: v1.5.0 — Universal Design Gate (ADR-0074) phase B: pipeline step 3.9 Spec Registry Check (`audit.ts --spec-check --lifecycle-only`) documented as FATAL at L0 — blocks on a code diff with no spec activity; escape hatch `--spec-exempt=E1-E5`; missing `docs/specs/registry.json` is a loud WARN (gate INACTIVE) (commit 7170c3d8)
- 2026-09-12: v1.4.0 — scoped staging: step 0 documents task-staged-file discipline, `SYNC_SCOPED_STAGING=1` / `--scoped-staging` preview, and dev-sync v1.11.0 WARN-phase residual reporting for `git add -A` sweeps (commit 20b534a9)
- 2026-09-06: v1.3.0 — session-evidence skill review loop (SkillHone-inspired): step 3.96c row added to pipeline table; `## Skills Used` session evidence recording duty documented (design doc docs/designs/2026-09-06-skill-session-review-design.md)
- 2026-08-16: v1.2.0 — version drift fix: aligned lifecycle doc to v1.2.0 per SKILL.md
- 2026-07-10: v1.1.0 — pipeline documentation expanded to full 16-step table; sync-skills.ts Step 4.8 integration; sync-skills.ts called in dev-sync.ts pipeline; CHANGELOG description corrected ("blocks if empty"); .agents/commands/sync.md created for platform parity; owner updated to lifecycle-manager
- 2026-07-10: SKILL.md documentation expanded; sync-skills.ts integration added to dev-sync.ts pipeline
- 2026-07-08: Skill extracted from inline /sync command to standalone SKILL.md

## Dependencies
- `scripts/dev-sync.ts` — main pipeline implementation
- `scripts/sync-skills.ts` — platform skill distribution
- `scripts/audit.ts` — audit gate
- `scripts/propagate-to-templates.ts` — L0→L1 publish
- `scripts/lifecycle-sync-audit.ts` — lifecycle drift detection

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-12-14 | production | production | v1.13.1 → v1.13.2 (spec 2026-12-14-skill-review-single-writer-design): step 3.96c documents the report-only default and the `SKILL_REVIEW_AGGREGATE=1` / `SKILL_SESSION_REVIEW_DATE` opt-in for the default-branch single-writer aggregate. Patch bump required by CV-02 (template copies changed at the same version). | automation-engineer |
| 2026-12-03 | production | production | v1.11.0 → v1.11.1: document Git `--no-track` and the Orca interface limitation (T-20261203-009). | automation-engineer |
| 2026-11-28 | production | production | v1.10.0 → v1.11.0 (U-20261128-005, spec docs/designs/2026-11-28-sync-worktree-robustness-design.md §5.2): Worktree Landing Variant step 3 rewritten — dev-sync step 3.94 self-provisions nested package installs and the variant-declared Python env (script_manifest.provision.python) on first run; manual one-liners kept for pre-provisioning; nothing mirrored (no .env, no .venv copy). Authored in the L0 SSOT + L1 template twin; platform mirrors re-synced by propagation | automation-engineer |
| 2026-07-08 | - | production | Skill extracted from inline /sync command to standalone SKILL.md | pm |
| 2026-07-19 | production | production | Reassigned owner to pm and updated pipeline sync steps | pm |
| 2026-09-12 | production | production | v1.4.x → v1.5.0 design-gate work: Universal Design Gate (ADR-0074) phase B — spec-check step 3.9 documented in the pipeline table; scoped-staging discipline documented in step 0; lifecycle record refreshed to match SKILL.md v1.5.0 (T-20260912-010) | pm |
| 2026-09-17 | production | production | v1.5.0 → v1.7.0 instruction-policy wiring: ADR-0078 routing reference in step 3.9; step 0 STE sentence split (docs/designs/2026-09-17-instruction-policy-wiring-design.md) | pm |

## Acceptance Criteria

### Production Phase

- [x] Skill SKILL.md exists at `skills/sync/SKILL.md`
- [x] Frontmatter valid: name, description, status, scope, version, owner populated
- [x] Full pipeline sync tests pass via `dev-sync.ts`
- [x] Idempotent PR update verified

## Notes
- SKILL.md is distributed to `.claude/skills/sync/` and `.gemini/skills/` via sync-skills.ts Phase 1
- Pipeline is idempotent: re-running /sync on the same branch updates the existing PR
- sync-skills.ts is now called as Step 4.8 in the pipeline (non-fatal)
