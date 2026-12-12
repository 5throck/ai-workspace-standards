# Fleet auto-merge — CI-gated native auto-merge across the workspace and fleet

- **Spec ID**: `2026-12-12-fleet-auto-merge-design`
- **Date**: 2026-12-12
- **Status**: implemented
- **Author**: automation-engineer (owner directive, 2026-12-12)
- **Related**: `scripts/setup-github-branch-protection.ts` (v1.1.1, `--approvals`), `.github/workflows/auto-merge.yml`, `templates/common/.github/workflows/auto-merge.yml`, `docs/governance/branch-strategy.md`, ADR-0105 (auto-merge predicate and protected paths)

## 1. Problem

Only the workspace root had auto-merge enabled with required checks. Of the 16 fleet repositories, 13 had neither `allow_auto_merge` nor any branch protection on `main`; `co-newbiz` allowed auto-merge but had an empty required-check set (auto-merge would merge immediately), and `co-safety` was the only fleet repo with a complete posture. PRs therefore waited for a human merge even when CI was green, and an unprotected `main` accepted direct pushes.

## 2. Decision

1. **Enable the capability everywhere.** Every workspace/fleet repository gets `allow_auto_merge=true` and `delete_branch_on_merge=true`.
2. **Make CI the gate.** Branch protection on `main` requires that repository's real CI check names (discovered from the latest `main` check runs). `strict` stays `false` so a green PR is not blocked only because `main` advanced.
3. **Zero required approvals.** Each repository has exactly one collaborator. GitHub forbids self-approval, so `required_approving_review_count: 1` would make every agent-authored PR unmergeable. The script supports `--approvals N`, but the applied posture is `0`; the review requirement can be raised once a second approving identity exists.
4. **Arm auto-merge automatically.** A workflow (`.github/workflows/auto-merge.yml`, delivered via `templates/common`) arms GitHub native auto-merge on same-repository, non-draft PRs. It skips fork PRs and PRs touching governance-control paths (`.githooks/**`, `scripts/hooks/**`, `.claude/settings.json`, `.gemini/settings.json`, `docs/context.md`, `scripts/SCRIPTS.md`, `.github/workflows/**`, `docs/protected-paths.json`), which stay human merges per ADR-0105.

## 3. Implementation

| File / surface | Change |
|---|---|
| `scripts/setup-github-branch-protection.ts` | v1.1.1 — `--approvals N` (0-6, default 0) sets `required_approving_review_count`; validation and dry-run output included. Existing repo-settings PATCH and protection PUT unchanged. |
| `.github/workflows/auto-merge.yml` | New — `pull_request` (opened/reopened/synchronize/ready_for_review); protected-path guard via `pulls.listFiles`; `gh pr merge --auto --merge`. |
| `templates/common/.github/workflows/auto-merge.yml` | Same file, delivered to projects on upgrade. |
| `docs/governance/branch-strategy.md` | Auto-merge posture documented. |
| 17 repositories | `allow_auto_merge=true`, `delete_branch_on_merge=true`, branch protection with per-repo CI check names and 0 approvals. Root and `co-safety` keep their existing check sets; `co-newbiz` gains its checks. |

## 4. Verification

- `bun scripts/setup-github-branch-protection.ts --repo <owner/name> --dry-run --check "<job>"` prints the intended settings.
- After apply: `gh api repos/<owner>/<name>` reports `allow_auto_merge=true`; `gh api repos/<owner>/<name>/branches/main/protection` lists the expected contexts.
- A test PR with green checks merges without a human action; a PR touching a protected path stays open.

## 5. Non-goals and risks

- No change to the local 03:00 runner's merge authority (ADR-0105); it remains a backstop.
- No auto-merge for fork PRs or governance-control paths.
- Repositories whose CI is red on `main` will not auto-merge PRs until the checks pass; the GitHub Actions billing wall can also leave checks unstarted, in which case the local merge-gate billing fallback remains the only path.
