# Project Review Daily — 2026-12-26 (unified-2026-12-26, 03:04 KST session start)

## Session Summary

Production unified 03:00 KST runner (owner-authorized 2026-12-15; prompt v15 incl. template auto-release) in clean isolated worktree `/Users/techcross/git/ai_workspace/.worktrees/unified-2026-12-26` (detached at fetched `origin/main` `2b6b213ea800a9dbbba8d23141ec402acdfbd461`) with shared state directory `/Users/techcross/git/ai_workspace/.pipeline-state`. Session-start clock captured `2026-12-25T18:04:08.199Z` (2026-12-26 03:04:08 KST). Prompt integrity `1/1 match` (live Orca automation `599d872c-0205-44c3-b43c-a85bfb71853a`; retired entry skipped; Orca workspaceMode `new_per_run`; host Mac-mini-7.local). Lock `unified-automation` held by long-lived hold pid 98457 in shared `hold.pid`. Stop-gate exit 0 at every boundary. Foreign WIP preserved untouched: Orca worktree trail/graft edits (`.github/copilot-instructions.md`, `.mcp.json`, `.trail/hook.cjs`, `AGENTS.md`, `GEMINI.md`), workspace root dirty `memory/2026-12-26.md` (another session's dev-sync WIP).

**Missed night reported loudly**: the previous scheduled night **2026-12-24 (Thursday) has no run manifest**. Direct verify of the prior night 2026-12-25 passed (10/10 full components, 16 reviews, 16 gate checks, 8 skips, 3 repairs); `verify --date 2026-12-25 --profile full --nights 1` exited 6 ("1 scheduled night(s) before 2026-12-25 have no run manifest: 2026-12-24"). Did not abort this run.

Fleet visibility CLEAN (16 members, 8 public / 8 private, 0 drift, 0 sev1, 0 shortfalls). Fleet membership via `fleet-list.ts --json --root /Users/techcross/git/ai_workspace` → 16 members (excluded co-abap-plugin, co-deck-worktrees, co-newbiz-worktrees, co-utility). Carryover worklist at STEP 0: **315 open items** (260 learning-extraction + 55 carried-wave; 81 overdue). All 16 fleet checkouts clean on branch `main`.

## STEP A — Governance Ticket Batch

`bun scripts/ticket.ts list --ready --kind manual` → 5 tickets, all non-mechanical/decision-class (>30 min, not doc/registry mechanical):
- `T-20261225-001` STEP I 0.36.0 stale accepted keep-project reviews block 5 projects (review disposition)
- `T-20261225-002` STEP I 0.36.0 delivery conflicts block co-architect/co-work (adjudication)
- `T-20261225-003` STEP I 0.36.0 MARKER_LOSS blocks co-newbiz (template carry/retire markers)
- `T-20261225-004` upgrade-project SCRIPTS.md row-version refresh engine defect (code fix + tests)
- `T-20261224-001` split org-readiness-assessment skill across variants (blocked on co-newbiz template)

Disposition: 0 claimed, 0 PRs, 0 commits; `T-20261225-001..004` moved backlog → waiting via `ticket.ts move` for triage/human decision. `ticket.ts doctor` exit 0.

## STEP B — Root Open-PR Merge

`gh pr list --repo 5throck/ai-workspace-standards --state open` → 2 open PRs, both REFUSED by `merge-gate.ts --secrets-scan` → HOLD for human:
- **#2750** `feat(co-workspace): ordinary users may use shared agents but not create them` (head `ad29d10c41`) — REFUSED: `memory_session_append:memory/2026-12-26.md`, `checks_pending` (9 checks pending).
- **#2732** `chore(templates): auto-release v0.37.0` (head `1f34e9be03`) — REFUSED: `mergeable_CONFLICTING`, failing checks `test (windows-latest, 26.x)` + `test (macos-latest, 26.x)`, `protected_path:memory/**` (memory/MEMORY.md).

0 merges, 0 merge intents.

## Root Battery (STEP C)

`bun scripts/review-baseline.ts` → **9/10 green, 1 warn, 0 fail**:
- ✅ audit.ts (workspace standards) — exit 0
- ✅ validate-templates.ts (template/variant integrity + L1 parity) — exit 0
- ✅ verify-scripts.ts --verify (SCRIPTS.md registry sync) — exit 0
- ✅ agent-lifecycle-audit (agent health) — exit 0
- ✅ skill-lifecycle-audit (skill health) — exit 0
- ✅ propagate-to-templates --check-drift (L1↔L2 drift) — exit 1 documented tolerated class (tolerated 15, unexpected 0)
- ✅ validate-variant-claims.ts — exit 0
- ✅ check-handbook-archmap-drift.ts — exit 0
- ✅ nightly E2E conclusion surfacing — nightly green as of 2026-12-25T07:55:46Z
- ⚠️ design-gate-coverage (24h window) — 14 uncovered rows, report-only, adjudicated below; 0 tickets

No Critical finding; audit ERRORs = 0 → no degraded mode.

### Design-Gate coverage 24h adjudication (E-class report-only)

| Row | Subject | Adjudication |
|---|---|---|
| 2150ab8b | fix(templates): deliver CODEX.md gate, Orca rules and HERMES bootstrap (Biome follow-up) | covered by `2026-12-26-instruction-delivery-gaps-design` + `2026-12-25-variant-hermes-single-source-design` — E-class report-only |
| daa5b880 | fix(templates): deliver CODEX.md gate, Orca rules and HERMES bootstrap | covered by `2026-12-26-instruction-delivery-gaps-design` — E-class report-only |
| cc953e8e | fix(templates): keep variant HERMES.md only for variant content | covered by `2026-12-25-variant-hermes-single-source-design` — E-class report-only |
| 36f4c1de | fix(templates): restore common content missing from variant HERMES.md files | covered by `2026-12-25-variant-hermes-single-source-design` — E-class report-only |
| 073d60dd | fix(co-consult): declare research-analysis relation of financial-statement-analysis | mechanical metadata fix with tests (E3 class) — E-class report-only |
| 436ba37f | fix(co-consult): compute driver-tree weights from relative changes on both sides | mechanical bugfix with unit tests (E3) — E-class report-only |
| d1666d2d | fix(co-consult): add signed investing cash flow to FCF and label driver-tree changes | mechanical bugfix with unit tests (E3) — E-class report-only |
| f4378485 | fix(upgrade): keep the project name in worktrees and update existing script registry rows | covered by `2026-12-25-upgrade-project-name-and-script-registry-design` — E-class report-only |
| 30e15241 | fix(upgrade): render scaffold placeholders in delivered template text | covered by `2026-12-25-upgrade-delivery-placeholder-render-design` — E-class report-only |
| 60b02338 | fix(skill-graph): verify ledger lock exclusivity after publication | covered by `2026-12-25-ledger-lock-mutual-exclusion-design` — E-class report-only |
| 344a2513 | fix(skill-graph): retry the ledger lock when a Windows rename loses the race | covered by `2026-12-25-ledger-lock-windows-race-design` — E-class report-only |
| 2a3eba15 | feat: add co-newbiz beta variant template (#2740) | covered by registered co-newbiz variant-template design (T-20261207-022 lineage) — E-class report-only |
| 242f24b4 | fix(co-workspace): pass the toolchain check and close the code scanning findings | covered by `2026-12-24-co-workspace-librechat-adoption-design` — E-class report-only |
| f67ba223 | feat(co-workspace): add the LibreChat stage 1 base and replay the newest turns | covered by `2026-12-24-co-workspace-librechat-stage1-plan` — E-class report-only |

## Root Window Review

Window since last reviewed origin/main `f92bc8b5` (2026-12-25 report) → `2b6b213ea`: **64 commits (35 non-merge), 4779 files changed** (1,018,828 insertions, 16,946 deletions; 4,618 new files, dominated by the new `templates/co-newbiz` tree 4,446 files). Structural triggers present: new variant `templates/co-newbiz/variant.json` added (#2740), 84 agent markdown files changed, upgrade-engine changes → FULL review mandated; 4 slots (A Architecture+Scaffolding / B Standards+Lifecycle / C Automation / D Docs+Security) dispatched read-only.

### Slot reviews (read-only, 4 parallel reviewer agents)

| Slot | Scope | Result |
|---|---|---|
| A — Architecture + Scaffolding | variant-delivery/export, project-to-variant, new-project, l3 pipeline, upgrade-policy/upgrade-project, validate-templates, new templates/co-newbiz tree | 0 script-logic regressions; 3 confirmed findings (1 Medium, 2 Low) |
| B — Standards + Lifecycle | VERSION_MANIFEST, SCRIPTS registry parity, templates/common + variants, agent/skill lifecycle records, co-newbiz onboarding | 3 confirmed findings (2 Medium, 1 Low) |
| C — Automation | upgrade-project name resolution / registry row refresh / placeholder render, ledger-lock exclusion + Windows retry, managed-block-merge, window tests | **0 confirmed defects** (56 + 57 tests pass) |
| D — Docs + Security | instruction-file delivery, docs/designs/reports, gitleaks configs, contained-run, merge-gate secrets path, co-workspace LibreChat stack | 2 confirmed Low findings; no real secret exposure |

Targeted tests run by slots: upgrade-project-{name-and-registry,wrong-title,registry-rows,placeholder-render} + validate-templates-instruction-parity + variant-export + managed-block-merge + validate-templates-reconcile + skill-graph-weekly-ledger ≈ 350+ tests pass / 0 fail. `gitleaks git --config .github/gitleaks-full.toml --log-opts f92bc8b5..2b6b213ea` → 2 findings (dummy test identifiers; see T-20261226-005).

### Confirmed findings (filed as tickets; Class column)

| ID | Class | Severity | Finding | Ticket |
|---|---|---|---|---|
| F1 | template-readiness | Medium | `templates/co-newbiz` missing `docs/lifecycle/templates/co-newbiz.md` (R11 FAIL) and `templates/co-newbiz/docs/lifecycle/agents/pm.md` (R6 FAIL; 40 agent records present, pm absent) | T-20261226-001 |
| F2 | template-contract | Medium | `templates/co-newbiz/variant.json` `script_manifest.local` declares only `audit-variant.ts`; 114 top-level `scripts/co-newbiz/*` undeclared → 114 `script-manifest-reverse` WARNs in `validate-templates` | T-20261226-002 |
| F3 | docs-links | Low | `templates/co-newbiz/docs/co-newbiz.context.md` links 8 missing delivered files (`docs/adr/0217,0219,0220,0221,0236,0237,0238`, `docs/planning/co-newbiz-implementation-history.md`) | T-20261226-003 |
| F4 | validator-schema | Low | `validate-templates.ts` C-SK-02 `allowedWithExtends` lacks `role`/`domain` permitted for co-newbiz `pm.md` by `audit.ts` 2.85.0 → WARN schema lag | T-20261226-004 |
| F5 | security-scan | Low | `tests/unit/co-workspace-docker-broker-tool-profile.test.ts:19-20` synthetic 16-hex constants trip `generic-api-key` in `.github/gitleaks-full.toml` (2 findings over the window; dummy values, no credential exposure; allowlist or rename) | T-20261226-005 |
| F6 | docs-consistency | Low | `docs/designs/2026-12-23-co-newbiz-variant-template-design.md:12` says gitleaks-full.toml does not except values while the same window adds nine co-newbiz allowlists (line 366 says it excepts value shapes) | T-20261226-006 |

Ticket cap: 6 of 10 daily cap used; all tickets created locally via `ticket.ts` (origin evidence pending final PR). No Critical/High finding → no degraded mode. READ-ONLY over `templates/` — fixes via tickets (no template edits this run).

**Root review time**: collected 03:18 KST (before 08:00 KST budget).

## Per-Variant Validators

`bun scripts/validate-variant-claims.ts --template <v>` + `bun scripts/validate-variant-readiness.ts --variant <v>` for all 17 `templates/co-*` variants → **17/17 claims exit 0, 17/17 readiness exit 0** (co-abap, co-architect, co-consult, co-deck, co-design, co-develop, co-export, co-game, co-hr, co-learning, co-newbiz, co-news, co-price, co-safety, co-security, co-utility, co-work). Evidence: `step-c/variant-validators.txt`.

## Orphan Sweep / Skill Graph

`bun scripts/skill-graph-fleet-report.ts --json --snapshot-dir memory/skill-graph-metrics` (read-only `Projects` symlink, removed before push): exit 0; snapshot `memory/skill-graph-metrics/snapshot-2026-12-26.json` written (diffed vs `snapshot-2026-12-25.json`); history + structure pages regenerated; root backfill fresh at graph tip `073d60dd6fde`.
- Convergence: 28 converged, 13 convergenceWithDivergence, 0 hashUnknown, 4 convergedIntent — identical to 2026-12-25.
- Project graph diff: only co-consult changed (agentGraph hash for pm, edges 601→602) from its window upgrade/fix PRs; no new cross-project converged capability.
- Root orphans: `isolatedSkills: []`, `isolatedAgents: [skill-graph-analyst]` (pre-existing, unchanged since 2026-12-25; 0 NEW ids) → 0 orphan tickets.
- Delivery drift (`missingFromProjects`) unchanged from 2026-12-25; no NEW missing skill class → 0 tickets.

## STEP D — Fleet Open-PR Sweep

16 fleet repos queried via `gh pr list --state open`: 1 open fleet PR total — **co-abap #313** `chore(deps): bump actions/checkout from 4.2.2 to 7.0.1` (head `33d3dbc3b0`, dependabot, mergeState CLEAN). `merge-gate.ts --repo 5throck/co-abap --pr 313 --project /Users/techcross/git/ai_workspace/Projects/co-abap --secrets-scan` → **REFUSED** `protected_path:.github/workflows/**` (`.github/workflows/ci.yml`) → HOLD for human. 0 fleet merges, 0 intents.

## STEP E — Fleet Project Reviews (contained, baseline-only)

Every fleet project ran `bun scripts/contained-run.ts --project /Users/techcross/git/ai_workspace/Projects/<p> --timeout 120 -- bun scripts/audit.ts` → **16/16 exit 0**; `run-manifest.ts review` recorded baseline-only pass with exact basis HEAD. Eight clean checkouts whose origin/main had advanced by merged PRs after the 2026-12-25 run (co-abap, co-deck, co-export, co-game, co-hr, co-newbiz, co-news, co-price) were fast-forwarded to origin/main and re-reviewed; final bases: co-abap `50c093cbba`, co-architect `ebc6832887`, co-consult `4a60c176ae`, co-deck `91dd4dbb1c`, co-design `cd972fd4e9`, co-develop `d0fcb96ab4`, co-export `0724d43296`, co-game `c0b6d8da78`, co-hr `7cfb8a3575`, co-learning `f979d29944`, co-newbiz `172a0f617a`, co-news `ad6ebbea74`, co-price `d24ca529b4`, co-safety `d690f6dfe3`, co-security `2f1144c601`, co-work `3ba93329a7`. No findings; 0 STEP E tickets. Evidence: `evidence/2026-12-26/step-e/summary.txt` + per-project logs.

## STEP F — Fleet Findings Resolution

No STEP E findings to resolve → 0 fix PRs, 0 merges.

## STEP G/H — Backporting (report-only)

Per `docs/reports/2026-12-26-project-resync-daily.md`: resync-audit 16/16 clean (dirty 0, rows 0); backport-diff report-only on 8 refreshed trees (co-abap 28/4/10/14; co-consult 60/17/21/22; co-deck 50/5/16/29; co-export 25/4/10/11; co-game 24/4/9/11; co-hr 25/4/10/11; co-newbiz 273/7/11/255; co-news 25/4/10/11; co-price 27/4/12/11 — changed/PORT_CANDIDATE/ADJUDICATE/NO_ACTION; other 7 no window commits); evidence scan 1 PROMOTABLE co-safety schema-typed F3 report-only (not promoted), 3 NOT_YET, 12 NEEDS_TRIAGE; 2d upstream 0 open U tickets (6 done); 2e window 17 first-parent landings since 2026-12-25T00:00+09, 3/3 FIFO oldest carryover C-20261223-04..06 reviewed explicit negatives resolved via `carryover --action done`, 17 landings persisted as overflow C-20261226-01..17 (due 2026-12-27); 2f skipped. No promotion → STEP H no PR, 0 merges.

## TEMPLATE AUTO-RELEASE (between STEP H and STEP I)

Separate clean worktree at origin/main `2b6b213ea`: `bun scripts/auto-release-template.ts --release` → **exit 0**:
- Classification: **MINOR**, current `0.36.0` → next **`0.37.0`** (date 2026-12-26)
- Scoped rows: 4920 delivered path endpoints — A 4456 / M 217 / D 247 / R 0; per-dir largest co-newbiz 4446
- Wrote only `templates/VERSION` + `templates/CHANGELOG.md`; staged explicitly and landed via `dev-sync --scoped-staging` → **release PR #2751** `chore(templates): auto-release v0.37.0` (head `1ad276e400437bca821f3b9a1a2ef8f6dd7982dd`)
- `merge-gate.ts --secrets-scan --pr 2751` → **REFUSED** `memory_session_append:memory/2026-12-26.md`, `checks_pending` → OPEN; tag `template-v0.37.0` **NOT published** (publish after merge). Recorded pending, continued STEP I.

## STEP I — Upgrade Waves (canary-first)

- **Scope closure**: `run-manifest.ts scope-check` 16/16 pass (templates/<variant> present for all 16, including co-newbiz).
- **Gate call**: `run-manifest.ts gate-step-i` with 16 project/basis pairs (after fast-forwarding the 8 advanced clean checkouts and re-recording their review passes) → **exit 0, 16/16 admitted** on fresh review passes.
- **Dry-run** (`upgrade-project.ts <abs project> --dry-run --prune-removed --yes`, run via the workspace-root script so workspaceRoot = `/Users/techcross/git/ai_workspace` and membership resolves): **8 clean exit 0** (co-abap, co-consult, co-deck, co-export, co-game, co-hr, co-news, co-price); **8 failed exit 1 → SKIPPED** with per-project skip rows + tickets:
  - co-design: `PROJECT_KEEP_STALE` tokens.json + playground/bun.lock → T-20261225-001
  - co-develop: `PROJECT_KEEP_STALE` .env.sample → T-20261225-001
  - co-learning: `PROJECT_KEEP_STALE` .env.sample → T-20261225-001
  - co-safety: `PROJECT_KEEP_STALE` docs/_shared/domain-onboarding-guide.md → T-20261225-001
  - co-security: `PROJECT_KEEP_STALE` decisions/gates.yaml → T-20261225-001
  - co-architect: 4 CONFLICT rows (agents/zwcad-drafter.md 1.0.1→1.0.2, agents/architect.md 1.0.0→1.0.1, .claude/agents/zwcad-drafter.md, .claude/agents/pm.md) → T-20261225-002
  - co-work: 2 CONFLICT rows (scripts/deck/check_openability.py 1.2.0→1.2.1, scripts/humanize/humanize-adapter.ts 1.3.0→1.3.1) → T-20261225-002
  - co-newbiz: 2 MARKER_LOSS (.github/workflows/ci.yml U-20261223-001, scripts/hooks/pre-push.ts pending) → T-20261225-003; plus NEW CONFLICT scripts/helpers/audit-hook-sweep.ts 1.0.0→1.1.0 → T-20261226-007
  - No `--disposition` passed; project copies preserved. Deferred waves keep their open carried-wave rows (C-20261222-86 co-newbiz, C-20261223-83 co-design, C-20261225-50..55).
- **Real runs** (canary co-abap first, then 7 clean projects): `upgrade-project.ts <abs project> --prune-removed --yes` exit 0 all 8; explicit `git add -- <paths>`; candidate `verify-delivered-versions.ts` **exit 0 all 8**; project dev-sync PR created for all 8:

| Project | Pre HEAD | PR | Merge-gate verdict | State |
|---|---|---|---|---|
| co-abap (canary) | 50c093cbba | #314 | REFUSED protected_path (.github/gitleaks*.toml, AGENTS.md, memory/MEMORY.md, scripts/audit.ts, hooks/gateguard-fact-force.ts); checks pending | OPEN/HOLD |
| co-consult | 4a60c176ae | #204 | REFUSED protected_path; checks empty | OPEN/HOLD |
| co-deck | 91dd4dbb1c | #326 | REFUSED protected_path; checks empty | OPEN/HOLD |
| co-export | 0724d43296 | #124 | REFUSED mergeable_UNKNOWN; checks empty | OPEN/HOLD |
| co-game | c0b6d8da78 | #158 | REFUSED protected_path; checks empty | OPEN/HOLD |
| co-hr | 7cfb8a3575 | #81 | REFUSED protected_path; checks pending | OPEN/HOLD |
| co-news | ad6ebbea74 | #75 | REFUSED protected_path; checks pending | OPEN/HOLD |
| co-price | d24ca529b4 | #268 | REFUSED mergeable_UNKNOWN; checks empty | OPEN/HOLD |

- **In-run sanctioned repairs** (`run-manifest.ts repair`): co-hr `.claude/agents/pm.md` and co-news `.claude/agents/pm.md` mirror parity repaired via project `scripts/sync-agent-mirrors.ts` after delivered `agents/pm.md`; dev-sync needed `--spec-exempt=E5` (sync-only) for both.
- **Merge / delivery**: **0 merges, 0 merge intents** — all 8 PRs OPEN/HOLD for human merge; post-merge default-branch `verify-delivered-versions` **PENDING — not claimed delivered**. All 16 project checkouts restored to `main` clean after PR creation.

## Tickets created in this run (local run worktree; final PR pending — NOT yet on origin/main)

| Ticket | Priority | Class | Subject |
|---|---|---|---|
| T-20261226-001 | normal | template-readiness | co-newbiz: missing template and PM agent lifecycle records (readiness R11/R6) |
| T-20261226-002 | normal | template-contract | co-newbiz: 114 top-level scripts/co-newbiz/* undeclared in variant.json script_manifest.local |
| T-20261226-003 | low | docs-links | co-newbiz: context doc contains 8 broken delivered relative links |
| T-20261226-004 | low | validator-schema | validate-templates: C-SK-02 allowedWithExtends lags co-newbiz pm.md role/domain frontmatter |
| T-20261226-005 | normal | security-scan | gitleaks full config flags 2 test-fixture tokens in co-workspace-docker-broker-tool-profile.test.ts |
| T-20261226-006 | low | docs-consistency | docs: 2026-12-23 co-newbiz design contradicts gitleaks-full.toml allowlist note |
| T-20261226-007 | normal | delivery-conflict | STEP I co-newbiz: additional CONFLICT row scripts/helpers/audit-hook-sweep.ts 1.0.0->1.1.0 blocks upgrade |

Ticket cap: 7 of 10 daily cap used. Also `T-20261225-001..004` triaged backlog → waiting in STEP A.

## STEP J — Final Sweep & Close-out

- Open-PR final sweep: no CLEAN PR produced by this run (root #2751 release release PR REFUSED; 8 fleet upgrade PRs REFUSED; pre-existing root #2750/#2732 and co-abap #313 remain REFUSED) → 0 merges, 0 merge intents.
- Ledger verify: `run-manifest.ts verify --require-merged` → exit 0 (0 merges / 0 reconciled intents; 8 STEP I skips; 2 repairs; 16 project reviews; gate checks; full component coverage).
- Stop-gate re-checked exit 0; run log `.pipeline-state/logs/unified-2026-12-26.log` carries the full run body; repo-config postrun snapshot compared to prerun (benign-only delta or P0 halt recorded in the run log).
- Final scoped dev-sync PR lands reports + memory + tickets + ticket moves with `SKILL_REVIEW_AGGREGATE=1` (single-writer skill-review aggregation); merge-gate evaluated; if REFUSED it stays OPEN/HOLD for human.

## Morning handoff / open issues

- Root PRs OPEN/HOLD: #2750 (memory_session_append + checks pending), #2732 (release v0.37.0 — CONFLICTING, red tests, protected memory/**), #2751 (today's release v0.37.0 — memory_session_append + checks pending; tag `template-v0.37.0` NOT published).
- Fleet PRs OPEN/HOLD: co-abap #313 (dependabot, protected .github/workflows/**); today's upgrade PRs co-abap #314, co-consult #204, co-deck #326, co-export #124, co-game #158, co-hr #81, co-news #75, co-price #268 (protected paths / checks empty / UNKNOWN); post-merge verify-delivered pending.
- STEP I skipped: co-design, co-develop, co-learning, co-safety, co-security (stale keeps T-20261225-001); co-architect, co-work (conflicts T-20261225-002); co-newbiz (MARKER_LOSS T-20261225-003 + CONFLICT T-20261226-007). Carried waves remain open.
- 7 tickets T-20261226-001..007 created locally in this run's final PR — not on origin/main until that PR merges.
- Missed night 2026-12-24 has no run manifest (verify exit 6 scheduled-night check; previous night 2026-12-25 verify exit 0).

## Secrets / Gates

`merge-gate.ts --secrets-scan` ran on root #2750/#2732/#2751, fleet co-abap #313, and all 8 upgrade PRs; every verdict was REFUSED before any merge. All read-only project execution ran through `contained-run.ts`; authorized delivery mutation ran the workspace-root `upgrade-project.ts` and each project's `dev-sync.ts` against clean checkouts; no secret material was printed or committed.
