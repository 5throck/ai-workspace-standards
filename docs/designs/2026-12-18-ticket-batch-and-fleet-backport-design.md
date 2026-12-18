# Ticket Batch, Fleet Backport Verdict, and Template Release 0.35.0

- **Spec ID**: `2026-12-18-ticket-batch-and-fleet-backport-design`
- **Status**: implemented
- **Date**: 2026-12-18
- **Scope**: L0 tooling/docs governance fixes, L1 common delivery scripts, L2 co-work/co-develop manifests, fleet backport verdict, template release 0.35.0
- **Source tickets**: `T-20261218-001`, `T-20261218-002`, `T-20261218-003`, `T-20261218-004`, `U-20261218-002`
- **Related**: ADR-0105 (protected paths / merge gate), ADR-0074 (Design Gate), ADR-0031 (fork model), `docs/designs/2026-12-08-generic-fanout-adjudication-design.md`

## Problem

The 2026-12-18 daily review opened four governance tickets and one flagged upstream
request from co-work. The protected-path SSOT omitted its own merge predicate and
CI guard; the version manifest generator reported structurally zero parity counts
and a stale mid-file script version; templates co-work/co-develop had incomplete
script manifests and co-work omitted its `project-review` override from
`skills[]`; the lifecycle documentation had a broken ADR-0103 link and stale
completeness counts; and a first `/sync` from `main` wrote a memory session block
marked `branch=main` while the PR head ref was `pr/<timestamp>-<slug>`, causing
merge-gate to refuse the pipeline's own append-only block.

## Decisions

### T-20261218-001 — protected-path self-protection

- Add `scripts/merge-gate.ts` and `scripts/check-protected-paths.ts` to
  `docs/protected-paths.json` `protectedPaths[]`.
- Add a unit test in `tests/unit/check-protected-paths.test.ts` asserting both
  paths resolve to exact protected globs.

### T-20261218-002 — version manifest generator

- `scripts/generate-version-manifest.ts` 1.15.0 → 1.16.0 (L0 and L1 mirror):
  - Gemini command parity probes `.gemini/commands/<name>.toml` instead of `.md`.
  - Skill parity counts read raw four-mirror presence (`mirrors`) for workspace
    skills, reporting `46 / 47` instead of `0 / 47`.
  - Script versions delegate to the shared header-first
    `extractScriptVersionFromContent`, so `detect-backport.ts` reports `1.0.1`.
- Regenerated `docs/VERSION_MANIFEST.md`; added unit coverage for parity counts
  and header-first version extraction.

### T-20261218-003 — co-work / co-develop manifests and hook portability

- `templates/co-work/variant.json`: declare the on-disk `project-review` override
  in `skills[]`; extend `script_manifest.local` to all 14 registered scripts
  (deck, humanize, hwp, office) and add an external spawn-target entry for the
  humanize clone's `serve.ts` (cwd is `external/humanize`). Update the co-work
  promotion checklist and lifecycle record to 7 variant skills.
- `templates/co-develop/variant.json`: add `script_manifest.local` for
  `scripts/audit-variant.ts` and `scripts/validate-ci-bun-pins.ts`.
- `templates/co-develop/scripts/audit-variant.ts` 1.0.0 → 1.0.1: anchor cwd to
  the project/template root so the audit.ts section-28 sweep from the workspace
  root scans the variant tree.
- `scripts/lifecycle-sync-audit.ts` 1.27.1 → 1.27.2 (L0 and L1 mirror): Check V
  resolves nested manifest paths by their scripts/-stripped relative path before
  basename.

### T-20261218-004 — documentation links and counts

- Fix the CONSTITUTION.md ADR-0103 link to
  `docs/adr/0103-hub-delegation-channel-n2-exception.md`.
- Update `docs/lifecycle/README.md` and `docs/index.md` to the current 31 script
  records and reconcile the lifecycle tree with agents, scripts, skills, and
  templates on disk.

### U-20261218-002 — first-sync memory marker (upstream co-work, flagged and reviewed)

- Root cause: dev-sync resolved the session branch at step 2, before step 5
  creates the `pr/<timestamp>-<slug>` branch from main/master; the memory block
  was marked `branch=main` and merge-gate refused it with `marker_mismatch` /
  `foreign_session_marker`.
- `scripts/dev-sync.ts` 1.67.1 → 1.67.2 (L0 and L1 mirror): compute the planned
  PR branch name before step 2 and reuse the same name at step 5. Add
  `tests/unit/dev-sync-session-branch-marker.test.ts`. Existing union-gate debt
  tests use a non-main branch for their marker namespace.
- Merge-gate's append-only carve-out stays fail-closed; no gate weakening.

### Fleet backport verdict (2026-12-18)

Read-only inventory over the 16 fleet members (`backport-parity.ts` +
`evidence-backport-scan.ts` + `audit.ts` context candidates):

| Candidate | Verdict | Reason |
|---|---|---|
| co-consult `gtm-strategy`, `site-selection`, feasibility 2.3.0, strategy-analyst 1.4.0 | Already promoted in PR #2628 | `backport-parity` project-ahead = 0 after that landing |
| co-abap `dispatch.ts` 1.3.0 / `dispatch-parallel.ts` 2.4.1 | Keep in project (rejected) | U-20261209-002 / T-20261207-019 adjudication design 2026-12-08: one adopter, SAP-bound, duplicate launch channel |
| co-safety evidence models (F3 PROMOTABLE) | Already in template | `templates/co-safety/evidence-models` is byte-identical to the project (193 files) |
| co-newbiz product code / co-work docs deliverables | Keep in project | Engagement/project identity and foreign WIP; not template-grade |
| `LOCAL-PATCH` forks (`pm.md`, `i18n-specialist.md`, meeting-facilitation, etc.) | Keep in project | Declared forks/local patches; update through their own upstream channel |
| Context commonization candidates (agents/skills sections, etc.) | Leave aligned separately | Heuristic overlap below the promotion bar; no shared rule change this batch |

No additional template promotion was required after the earlier co-consult landing.

### Template release

- Cut `templates/CHANGELOG.md` `[Unreleased]` to `[0.35.0] - 2026-12-18` and bump
  `templates/VERSION` 0.34.0 → 0.35.0 via `release-template.ts --no-tag`; the
  release tag is created on the merged release commit.

## Verification

- Unit tests: `check-protected-paths`, `generate-version-manifest`,
  `dev-sync-*`, `merge-gate`, `lifecycle-sync-audit`, `variant-skills-registry`
- `validate-skills.ts`, `validate-templates.ts`, `audit.ts`,
  `lifecycle-sync-audit.ts`, `check-upgrade-coverage.ts --strict`,
  `validate-docs-links.ts --all`, `validate-md-language.ts`
- `validate-variant-claims.ts --template co-work` and `--template co-develop`
- `generate-version-manifest.ts --check`
