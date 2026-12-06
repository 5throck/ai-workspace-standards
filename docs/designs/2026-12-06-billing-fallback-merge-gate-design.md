# Billing-Wall Fallback Merge Gate

- **Spec ID:** `2026-12-06-billing-fallback-merge-gate-design`
- **Status:** Implemented
- **Date:** 2026-12-06
- **Amended:** 2026-12-06 — Amendment 2026-12-06b: needs-dependent skipped job shape (`merge-gate.ts` v1.0.2), plus the gh 2.106.1 PR-object fetch fix
- **Scope:** L0 merge gate + sync skill + batch-runner prompt; delivered to L1 (`templates/common`) and fleet projects; live fleet upgrade separately gated
- **Related:** `docs/adr/0105-unified-batch-runner.md` (Decision 3 re-authorization); `docs/decisions/DEC-20261206-01.md`; `docs/designs/2026-11-12-unified-batch-runner-design.md`; `docs/designs/2026-11-07-external-deps-standard-design.md`; `T-20261110-008`, `DEC-20261110-03`

## Summary

GitHub Actions billing failures currently stop merges instead of falling back to a local CI substitute. The pieces exist but do not connect:

- ADR-0105 Decision 3 (billing-wall exception) is **SUSPENDED** pending explicit owner re-authorization.
- `scripts/battery.ts` — the recorded-exit-code CI substitute — is **L0-only** and reaches neither `templates/common` nor fleet projects.
- The merge predicate lives only in prose (sync skill + runner prompt). No script classifies a PR as green, red, or never-started-by-billing, so nothing can automate the fallback.

This design closes the gap with a **verdict-only** gate, `scripts/merge-gate.ts`. It never merges; it returns a verdict plus evidence. The caller (sync skill, batch runner) remains the only merge actor.

## Requirements

1. **Verdict-only.** `merge-gate.ts` MUST NOT invoke `gh pr merge`. It exits `0` when a merge is permitted and `1` when refused. The caller performs the merge.
2. **Evidence class.** A billing-wall verdict requires a `startup_failure` workflow run for the PR head SHA whose jobs all carry `runner_id 0` and zero steps, plus a check-run annotation matching the account-level billing message. "No checks appeared" is never evidence.
3. **Started-and-failed is real red.** Any check run that started and concluded `failure`, `timed_out`, `cancelled`, `action_required`, or `stale` refuses the merge, even when billing evidence exists.
4. **Battery exit codes are the verdict.** On wall evidence the gate runs `scripts/battery.ts` and refuses on any non-zero exit. Output text is evidence, never the verdict (2026-11-19 false-green precedent).
5. **Account scope is caller-confirmed.** The account-level diagnosis is tracked once per run (`T-20261110-008`), not re-diagnosed per PR. The caller must pass `--account-scope-confirmed`; without it the gate refuses.
6. **Author allowlist and fork refusal.** The PR author and every commit author must be in the allowlist (default: repository owner + `dependabot[bot]`, extendable with `--allow-author`). A fork PR is never eligible.
7. **Cap.** `--wall-count` and `--cap` (default 16) refuse beyond the per-night limit.
8. **Secrets scan on the merge pathspec.** With `--secrets-scan`, the gate runs `.github/gitleaks-full.toml` over `origin/main..<sha>` and refuses if the config is missing or the scan fails.
9. **External-deps verify.** When the PR touches `external-deps.json` or `external/`, the gate runs `bun scripts/external-deps.ts verify` and refuses on failure.
10. **Delivered.** `battery.ts` moves from layer `L0` to `L0+L1`; `merge-gate.ts` ships at `L0+L1`. Both reach `templates/common` and scaffolded/upgraded fleet projects.
11. **Protected paths unchanged.** The batch runner's protected-path list still holds for human merge. This gate adds no override.

## Verdict Matrix

| Verdict | Preconditions | Merge allowed | `test-integrity` |
|---|---|:---:|---|
| `GREEN` | >=1 completed check, zero failures | yes | `verified` |
| `BILLING_WALL` | evidence class + battery 0 + author/fork + cap + optional scans | yes | `unverified` |
| `RED` | any started-and-failed check | no | — |
| `PENDING` | any check still running | no | — |
| `EMPTY` | no checks and no billing evidence | no | — |
| `REFUSED` | draft, conflict, fork, author, cap, account scope, battery/secrets/external-deps failure | no | — |
| `UNKNOWN` | gh/API failure | no | — |

## CLI

```bash
bun scripts/merge-gate.ts --repo <owner/repo> --pr <n> [--project <dir>] \
  [--json] [--record <path>] [--no-battery] [--secrets-scan] \
  [--cap 16] [--wall-count 0] [--allow-author <login>]... \
  [--account-scope-confirmed]
```

Fixture flags keep it testable offline: `--pr-json`, `--check-runs-json`, `--workflow-runs-json`, `--jobs-json`, `--annotations-json`.

Exit codes: `0` merge allowed · `1` refused · `2` usage · `3` fixture/parse failure.

## Acceptance Criteria

- AC-1: `merge-gate.ts` has no `gh pr merge` invocation.
- AC-2: `startup_failure` alone classifies as `EMPTY` (wall candidate), not `RED`; a started failure classifies as `RED`.
- AC-3: `BILLING_WALL` requires an annotation, a never-started run, `--account-scope-confirmed`, and battery exit 0.
- AC-4: a failing battery yields `REFUSED` with `battery_failed:<exit>`.
- AC-5: fork and non-allowlisted-author PRs are refused.
- AC-6: the cap refuses at `--wall-count >= --cap`.
- AC-7: `battery.ts` layer is `L0+L1` and files exist in `templates/common/scripts/`.
- AC-8: the sync skill's billing arm calls the gate; the runner prompt references it.

## Test Plan

- Unit: `tests/unit/merge-gate.test.ts` pins classification, wall detection, every verdict, and the CLI fixture paths.
- Static: `bun scripts/audit.ts`, `bun run typecheck`, `bun scripts/verify-scripts.ts --verify`, `bun scripts/validate-templates.ts` (layer propagation).
- Manual: run the gate against a green PR and confirm `GREEN`/exit 0; against a red PR and confirm `REFUSED`.

## Risks and Limits

- The 3-OS matrix cannot be reproduced locally. `BILLING_WALL` merges are marked `test-integrity: unverified`; the first real green CI run after the wall clears voids the exception for the rest of the run (ADR-0105 condition 9).
- Account-wide scope is asserted by the caller, not probed per PR. A wrong assertion is a process failure, not a gate bug.
- `gh` API shapes can drift; fixture tests pin the parser contract separately from live calls.
- The gate is additive: it never weakens the existing protected-path or never-merge-red rules.

## Amendment 2026-12-06b — the needs-dependent skipped job (`merge-gate.ts` v1.0.2)

**Trigger.** v1.0.1 (PR #2412) could not return `BILLING_WALL` for any fleet project. Requirement 2 as implemented required *every* job of the never-started run to carry `runner_id === 0`, but the fleet `templates/common/.github/workflows/ci.yml` declares `Unit Tests (os)` with `needs:` its Linux/macOS/Windows legs, so GitHub reports that job as **SKIPPED** with `runner_id: null` and zero steps. One `null` made `jobs.every(...)` false and the run stopped counting as never-started.

**Live evidence (all identical).** co-deck PR #289 (head `b934440`), co-design #115, co-develop #240, co-deck #287, co-design #113, co-develop #238 — conclusion `failure`, 5 jobs:

| Job | `runner_id` | `steps` | conclusion |
|---|---|:---:|---|
| Dependency Audit | 0 | `[]` | failure |
| Documentation Audit | 0 | `[]` | failure |
| Secret Scan | 0 | `[]` | failure |
| Unit Tests | 0 | `[]` | failure |
| Unit Tests (os) | **null** | `[]` | skipped |

4 annotations, all `recent account payments have failed…`. Importing the gate's own functions against that data yielded `wall = null`; dropping only the skipped job yielded the wall. The predicate was the whole defect.

**Amendment (requirement 2, fail-closed argument preserved).**

- v1.0.1: `const neverStarted = jobs.every((j) => (j.runner_id ?? -1) === 0 && (j.steps?.length ?? 0) === 0);`
- v1.0.2: `const neverStarted = jobs.every((j) => (j.runner_id ?? 0) === 0 && (j.steps?.length ?? 0) === 0);`

Only the nullish fallback for `runner_id` changes (`-1` → `0`); the steps clause is byte-identical.

`runner_id` is `0` for a job queued but never assigned a runner and `null` for one GitHub skipped; both mean "never started". `null`/`undefined` is therefore read as **0**, not as a sentinel that breaks `every()`. **Fail-closed is unchanged and rests on the steps clause, not on the runner id:** a job that actually ran always carries at least one step, so a zero-step job with a null runner id is by definition an unassigned runner. A started-and-failed job — steps present — still voids the wall and still yields `checks_red`. Requirement 3 is untouched; requirement 2's "all jobs never started" is read per-job rather than per-run-sentinel.

**No other verdict rule changes.** The exempted check-run names now include the skipped `Unit Tests (os)`, which is harmless: `skipped` already classifies as `OK_CONCLUSIONS`, so the name is never in `startedFailures`.

**Second live defect found in the same run (PR-object fetch, not verdict logic).** The live path exited `3` with `Unknown JSON field: "baseRepository"` on gh 2.106.1; `gh pr view --json` has no such field, and the `headRepository` it does return carries no `owner` block — so the fork refusal (`baseRepository.owner.login !== headRepository.owner.login`) could never fire from the gh path, a silent fail-open. The fetch now asks `gh pr view` only for supported fields (`PR_VIEW_FIELDS`) and fills `baseRepository`/`headRepository` from `gh api repos/<repo>/pulls/<n>` (`applyRepositoryRefs()`, which also repairs an owner-less ref). Fixture mode (`--pr-json`) stays hermetic and never calls `gh`. `evaluate()` is not modified.

**Acceptance criteria added.**

- AC-9: `detectWall` returns evidence for a `failure` run mixing jobs at `runner_id 0` with a skipped job at `runner_id null`, both zero-step, plus a billing annotation.
- AC-10: a job in the same run carrying steps produces `null` (no wall) — fail-closed.
- AC-11: the live 5-check rollup with that wall reaches `BILLING_WALL`, not `checks_red`.
- AC-12: `PR_VIEW_FIELDS` excludes `baseRepository`/`headRepository`; a fork PR is refused once REST refs are merged in.
- AC-13: `scripts/merge-gate.ts` and `templates/common/scripts/merge-gate.ts` are byte-identical at v1.0.2.

**Tests.** `tests/unit/merge-gate.test.ts` — 9 new cases (live mixed shape, undefined runner id, steps void the wall, live 5-check `BILLING_WALL`, started-not-started refusal, field-list contract, ref merge, fork refusal, deleted head repo); 33 total, all green.

**Live verification.** `bun scripts/merge-gate.ts --repo 5throck/co-deck --pr 289 … --account-scope-confirmed --wall-count 0 --cap 16 --json` → `BILLING_WALL`, exit 0, with the compensation battery recorded.
