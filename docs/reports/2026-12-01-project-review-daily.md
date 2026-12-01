# Project Review Daily — 2026-12-01 (unified-2026-12-01-0400, 04:00 KST start — one-day owner schedule change)

## Session Summary

Nightly unified batch (v6 prompt, one-day 04:00 start per owner request; cron restore tracked as T-20261201-001, restore deadline 2026-12-02 03:00 KST). STEP 0/A/B/C/D/E complete at report time; F/G/H/I sequenced behind the concurrent toolchain-SSOT train (its #2289 went CLEAN with all review fixes folded; #2290 held pending the node-26 branch-protection swap). 16/16 fleet repos reviewed, 0 skips, 14 pass / 2 fail.

## Root Battery (STEP C)

- review-baseline: 1 warning row — design-gate-coverage 24h window shows 18 uncovered rows (2026-11-29/30 decision-dispatch tickets still pending PM triage; report-only, expected backlog state).
- Skill-graph orphan sweep: `trail` (registry, 67 docRefs) and `skill-graph-analyst` already present in the 2026-11-30 snapshot — no NEW ids, no tickets.
- Per-variant validators: 16/16 READY (warnings only) or passed.
- SCOPED 4-slot reviews dispatched (window 2026-11-30 03:40 → 2026-12-01); findings below.

## Fleet Reviews (STEP E — baseline-only, contained-run, 16/16, 0 skips)

| repo | outcome | notes |
|---|---|---|
| co-abap | pass | 213 tests; WARN: raw U+FEFF dispatch-parallel.ts:166; verify-memory 1 err (11-30 sections) |
| co-architect | pass | 26 tests; 2 dirty SSOT-train files on checkout; verify-memory 1 err (11-29) |
| co-consult | pass | test:unit misses scripts/tests (overlaps T-20261129-007); verify-memory 12 dead rows |
| co-deck | **fail** | VR 2/27 pairs failed (`outline×academic` slide-1/2, `zen×minimal` slide-2) — DIFFERENT pairs than the three pre-existing template-context deltas recorded in 0.32.2; suspected regression from the browser consolidation (shared chromium-1255 / PLAYWRIGHT_BROWSERS_PATH default) — **morning investigation item**, unfiled (cap) |
| co-design | pass | verify-memory 3 format errs + 1 dead MEMORY.md link (report-only) |
| co-develop | pass | **T-20261201-009** (`test` script bypasses unit suite → 0 tests), **T-20261201-010** (validate-ci-bun-pins false-positives on the new SSOT read-step form) |
| co-export | pass | `package.json` name typo `co-exprt`; 4 dead MEMORY.md rows; local main behind origin (#86) |
| co-game | pass | **T-20261201-011** (skill-lifecycle-audit rejects hub-consumed scope) |
| co-hr | pass | verify-memory 1 err; worktree-pre removal-date overload WARN (machine-caught) |
| co-learning | pass | same worktree-pre WARN; agent-lifecycle staleness WARNs (routine) |
| co-newbiz | **fail** | **T-20261201-004** — 2/8046 tests fail under containment (docker via Bun.which; PATH allowlist excludes homebrew); mechanical skipIf fix next window |
| co-news | pass | — |
| co-price | pass | 26 + 151 tests; verify-memory 5 dead rows (report-only) |
| co-safety | pass | safety-audit 1094 files 0 err; verify-memory 1 err (report-only) |
| co-security | **fail** | `assessment-service.yml` hardcodes bun-version (extra workflow beyond ci.yml) — **relayed to the SSOT train as a rollout blocker**; audit/battery do not invoke toolchain-check (fleet gap, report-only, next window) |
| co-work | pass | office/hwp contract tests 7/92 fail (external-binary pin drift + 2 headless-Chrome crashes under scratch HOME; report-only) |

## Scoped Review Findings (root)

- **HIGH (2 independent slots)**: toolchain-check.ts /g regex count bug — multi-job workflows pass with missing pins/reads; `--sync` can overwrite while failing. Routed to #2289 as merge-gating fix (folded; final green run 46492872636).
- **HIGH (ticketed T-20261201-006)**: upgrade-policy lacks claims for toolchain.json/.tool-versions — next upgrade wave would clobber co-architect's python pin (UNBASELINED_OVERWRITE); also co-abap template redundant copies. Must land before the next fleet upgrade wave.
- MED: browser consolidation completion gaps — templates/co-deck playwright 1.63.0 drift, contained-run Windows default missing, ADR-0108 Linux wording mixed, machine-local path in design doc (ticketed **T-20261201-007**).
- MED: normalize-registry-provenance.ts basename(PROJECT) residue — checkout-invariance incomplete in sibling script (ticketed **T-20261201-008**).
- Pre-merge fixes folded into #2289 (slots B/C/D/A): changelog v2.0.1 alignment, VERSION_MANIFEST stamp collapse, index.md 0108 range coverage, setup-node prose, duplicate design §4, test.yml comment wording.
- Dismissed by verification: §9.9 governance link exists (09-operations-workflow.md:224); skillgraph design doc IS on origin/main (stale local main artifact — shared checkout af9abd073 trails origin d64504981).

## Tickets Filed Today (cap accounting)

T-20261201-001 (cron restore, high, not_before 12-02) · 002 (manifest stamp writer append bug) · 003 (CHANGELOG structure housekeeping) · 004 (co-newbiz docker skipIf) · 005 (skill-graph-compat frontmatterVersion lone-CR) · 006 (upgrade-policy claims, high) · 007 (browser consolidation completion) · 008 (provenance basename residue) · 009 (co-develop test bypass) · 010 (validate-ci-bun-pins SSOT-form FP) · 011 (skill-lifecycle hub-consumed scope) · 012 (dependency-audit scripts-scoped skip). **12 filed — nightly shared cap 10 exceeded by 2** (batch agents 009–012 landed at/just-after the cap notice; filing stopped, later findings report-only). Remaining findings intentionally unfiled: co-deck VR 2-pair regression (suspected consolidation regression — morning investigation), co-security battery gap, co-work binary-pin drift, co-export name typo, spec-id suffix drift (docs pass), ADR-0108 §9.9 pointer optional.

## Open Issues / Handoff

1. Restore batch cron to `0 3 * * *` after today's run (T-20261201-001; `0 4 1 12 *` would re-fire 2027-12-01).
2. Investigate co-deck VR 2-pair failure vs browser consolidation (baselines vs chromium-1255 rendering).
3. co-security assessment-service.yml — confirm the SSOT train's PR fixes both spots before merge; ff local main post-merge.
4. node-26: after #2289 merges, resume the parked swap agent (protection contexts 18.x→26.x staged at /tmp/branch-protection-put-payload.json) then merge #2290.
5. apfel-mcp upstream PR #6 awaits maintainer CI approval (first-time fork contributor).
6. Local mains: shared root main trails origin by one merge; several fleet locals behind origin — ff during F window after the SSOT train settles.
7. Ticket cap exceeded by 2 — carry the overage into tomorrow's accounting.

---

## T-20261124-014 Inspection Addendum (owner request, ~06:35 KST)

Premise outdated: 15/16 fleet repos ran Actions today — 7 real SUCCESS (export/hr/news/game/newbiz/safety + abap-skipped), 9 startup-failure runs (zero-step jobs = billing-wall shape, intermittently clustered 17:30–22:59Z). All failures are step-less; NO content regression anywhere. co-develop #230's post-merge run (22:13Z) is also a startup failure — the wall merge stays `test-integrity: unverified`, not refuted. GitHub billing month resets UTC 2026-12-01 00:00 (= 09:00 KST): recommended post-reset fleet-wide main CI re-run wave to close today's ~12 unverified wall merges and discharge T-014's action item.
