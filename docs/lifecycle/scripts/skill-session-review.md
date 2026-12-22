# skill-session-review.ts Script Lifecycle

## Metadata

- **Script**: skill-session-review
- **Status**: active
- **Version**: 1.5.2
- **Owner**: automation-engineer
- **Last Updated**: 2026-12-22
- **Note**: per-script records are optional (SCRIPTS.md is the script lifecycle SSOT per docs/constitution/06.5-script-lifecycle.md); this record is maintained best-effort — created 2026-10-31 with the current entry; full version detail lives in the SCRIPTS.md registry row.

## Created

2026-10-31

## Description

Session-evidence skill review loop: parses the `## Skills Used` structured evidence in memory/YYYY-MM-DD.md plus git skill-file changes, derives Observed Symptom + Evidence records and runs structural checks (SKILL.md version vs VERSION_MANIFEST, governance record, description-vs-triggers consistency, dependency re-analysis) on skills modified this session. Report-only by default: the only file write is a once-daily aggregate to memory/skill-review/YYYY-MM-DD.md, made solely by a default-branch `main`/`master` run with `--aggregate` — one block per date (previous local day by default), collapsing any same-date blocks, preserving human triage, idempotent; a feature-branch run never writes. L0+L1 delivered (ADR-0067). SSOT: `scripts/SCRIPTS.md` registry row.

## Phase History

| Date | From | To | Change | Actor |
|------|------|----|--------|-------|
| 2026-12-22 | production | production | v1.5.2 (spec docs/designs/2026-12-22-runner-automation-reliability-design.md): aggregate guard admits a detached HEAD equal to the fetched origin default commit (runner worktree), keeping non-default branches and detached commits beyond origin closed. Pinned by tests/unit/skill-session-review-aggregate.test.ts. | automation-engineer |
| 2026-12-14 | production | production | v1.4.1 → v1.5.0 (spec 2026-12-14-skill-review-single-writer-design): report-only default; --aggregate single-writer (default branch only, one block per date, previous local day default, triage preserved, idempotent). Reason: cross-branch PR merge conflicts on the shared date file; union merge is client-side only. | automation-engineer |
| 2026-12-07 | production | production | v1.4.0 → v1.4.1 (T-20261207-015): marker placement aligned with the merge-gate carve-out that landed under T-20261207-010 (merge-gate v1.3.0 evaluateSkillReviewAppend requires the added block's first content line to be the H1) — the identity marker moves below the H1 + attribution header, the segment regex re-anchors at the H1 and cannot cross a `---` boundary, and cross-check tests drive the generated block through evaluateSkillReviewAppend (a marker-before-H1 variant is refused). | automation-engineer |
| 2026-12-07 | production | production | v1.3.1 → v1.4.0 (T-20261207-015, spec docs/designs/2026-12-07-skill-review-block-idempotency-design.md): the memory write is now idempotent per (date, branch) — each generated block opens with `<!-- skill-session-review:block date=<date> branch=<branch> -->` and a re-run replaces its own marker-keyed segment in place instead of appending a duplicate (14 copies observed in one day, which made every /sync mutate the protected `memory/skill-review/**` path and hold its PR); duplicates of its own segment collapse, another branch's or a legacy markerless block is never touched, and filled human triage is carried forward across a replace; `--branch` / `SKILL_SESSION_REVIEW_BRANCH` override the git-derived branch. The H1 + auto-generated attribution header is unchanged for the T-20261207-010 carve-out. tests/unit/skill-session-review-idempotency.test.ts. | automation-engineer |
| 2026-12-05 | production | production | v1.3.0 → v1.3.1 (CodeQL js/incomplete-sanitization): the `observed_symptom.description` YAML string now escapes backslashes before quotes (`escapeQuotedString`, helpers/sanitize-strings.ts) — previously a description ending in a backslash could swallow the closing quote. | automation-engineer |
| 2026-10-31 | production | production | v1.2.0 → v1.3.0 (spec docs/designs/2026-10-31-template-security-hardening-design.md R2.1, U-20261031-001): input hardening — strict skill-name allowlist SKILL_NAME_RE (^[A-Za-z0-9][A-Za-z0-9._-]*$); a touched name failing it is WARN-skipped before any downstream use (the name previously interpolated into a bun -e JS payload where a `'` broke out of the string literal, and into manifestVersion's new RegExp raw); the metadata.triggers bun -e payload is now the constant TRIGGERS_READ_PAYLOAD with the SKILL.md path passed as a positional argv element; manifestVersion regex-escapes the name as defense in depth; main flow wrapped in import.meta.main so the helpers are importable for tests. Behavior-preserving for conforming names (all 47 existing workspace skills conform). tests/unit/skill-session-review-sanitize.test.ts. | automation-engineer |
