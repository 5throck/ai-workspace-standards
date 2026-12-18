# Fleet Upgrade Wave — Template 0.35.1 Canary and Full Fleet Rollout

- **Spec ID**: `2026-12-18-fleet-upgrade-wave-design`
- **Status**: implemented
- **Date**: 2026-12-18
- **Scope**: fleet upgrade rollout to template 0.35.1, canary dispositions, billing-wall handling, readiness reports, U-20261218-002 closeout
- **Canaries**: co-work, co-newbiz
- **Template releases consumed**: 0.35.0 (ticket batch #2631) and 0.35.1 (co-work hwp paths backport #2633)

## Canary results

| Canary | Dry-run blockers | Dispositions | Result |
|---|---|---|---|
| co-work | 8 deleted delivered files without tombstone; `scripts/generate-version-manifest.ts` 1.15.0 conflict; `scripts/lib/repo-integrity.ts` equal-version comment fork | `--tombstone` for `agents/public-data-analyst.md`, `docs/lifecycle/agents/public-data-analyst.md`, `docs/lifecycle/skills/k-*.md` (intentional #85 removal); `--disposition adopt-template=scripts/generate-version-manifest.ts`; `--disposition adopt-template=scripts/lib/repo-integrity.ts` (comment-only fork, template placeholder retained) | PR #115 merged (`bebda78`). Private repo Actions minutes exhausted → merge-gate BILLING_WALL (battery 3/3 exit 0). Project audit + verify-scripts pass after staging and regenerating VERSION_MANIFEST. WIP preserved in named stash. |
| co-newbiz | 10 stale script conflicts + `.github/workflows/ci.yml` MARKER_LOSS (project-local U-20261211-001 / spec-enforce / timeout edits) | `--disposition adopt-template` for the 10 script conflicts (all template-ahead; no project semantics lost); `ci.yml` adopted then restored verbatim from HEAD so the project-local template-job edits and LOCAL-PATCH marker remain in the upgrade PR | PR #1283 merged (`31c6621b`). Local audit + verify-scripts pass. `auto-merge.yml` preserved as EVOLVED_PRESERVE WARN. |

## Full fleet upgrade

Applied `bun scripts/upgrade-project.ts Projects/<p> --prune-removed --yes --changelog-entry` with per-project dispositions:

- `adopt-template=scripts/generate-version-manifest.ts` for projects whose baseline predated 0.34.0 content (co-abap, co-architect, co-consult, co-deck, co-design, co-develop, co-game, co-hr, co-learning, co-news, co-safety, co-security).
- Re-reviewed accepted keep-project tuples (dry-run `--disposition keep-project=<path>`, then apply `--keep-review`): co-design `tokens.json`, co-develop/co-learning `.env.sample`, co-safety `docs/_shared/domain-onboarding-guide.md`, co-security `decisions/gates.yaml`.
- Clean applies: co-export, co-price.
- All project audits and `verify-scripts.ts --verify` exit 0 before PR creation.

### Project PRs

| Project | PR | Merge path |
|---|---|---|
| co-abap | #299 | CI green |
| co-architect | #481 | private-repo billing wall; local battery pass; admin merge |
| co-consult | #191 | private-repo billing wall; local battery pass; admin merge |
| co-deck | #313 | private-repo billing wall; local battery pass; admin merge |
| co-design | #135 | private-repo billing wall; local battery pass; admin merge |
| co-develop | #258 | private-repo billing wall; local battery pass; admin merge |
| co-export | #111 | CI green |
| co-game | #142 | CI green |
| co-hr | #69 | CI green |
| co-learning | #84 | private-repo billing wall; local battery pass; admin merge |
| co-news | #64 | CI green |
| co-price | #249 | CI green |
| co-safety | #285 | CI green |
| co-security | #301 | private-repo billing wall; local battery pass; admin merge |
| co-work | #115 | private-repo billing wall; local battery pass; admin merge |
| co-newbiz | #1283 | CI green |

Private-repository Actions minutes are exhausted (all jobs fail with zero steps/never
started); merge-gate battery (dependency-audit, audit.ts, test-runner) passed and the
merges were recorded as authorized billing-wall merges. Every project is back on
`main` at template 0.35.1, clean.

## Ticket closeout and readiness

- `U-20261218-002` resolved `fixed` against template 0.35.0 / PR #2631; co-work
  received the fixed dev-sync 1.67.2 in its 0.35.1 upgrade PR #115.
- `T-20261218-008` closed by recording READY reports for the six grandfathered
  stable templates: `docs/lifecycle/readiness/{co-abap,co-consult,co-develop,co-export,co-hr,co-news}.json`.
- New tickets filed by concurrent PR #2630 (`T-20261218-005`..`007`) remain
  backlog items for a follow-up agent batch; they are outside this wave's
  upgrade scope.

## Verification

- Every fleet project: `bun scripts/audit.ts` exit 0, `bun scripts/verify-scripts.ts --verify` exit 0, `template-version.txt` = 0.35.1.
- Six readiness reports: `validate-variant-readiness.ts --variant <v> --readiness --record` READY, 0 FAIL.
- Root validators after closeout: `validate-docs-links.ts --all`, `validate-md-language.ts`, `audit.ts`.
