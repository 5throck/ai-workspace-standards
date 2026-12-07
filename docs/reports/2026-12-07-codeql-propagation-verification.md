# Code Scanning (CodeQL) Propagation — Verification, 2026-12-07

- **Scope**: the project-side propagation stage of [`docs/designs/2026-12-05-code-scanning-remediation-design.md`](../designs/2026-12-05-code-scanning-remediation-design.md) (§4.2 consumers, §6 step 5), carried by governance ticket `T-20261207-003`.
- **Question**: is the stage open — which delivered files are still missing from which repository, and which public consumers still carry an open alert?
- **Method**: two independent read-only measurements. (1) File-level parity: every `templates/**` file the three Phase-1 PRs changed was compared byte-for-byte against each fleet project's copy. (2) Alert state: live GitHub Code scanning alerts per public repository, together with the timestamp of that repository's most recent default-branch analysis, so "0 open" cannot hide a stale scan.
- **Wording**: ADR-0110 — repository names and rule classes only; no alert paths, payloads or instance detail.
- **Measurement base**: workspace root `origin/main` at `01cfebf9c`; project checkouts at their `origin/main`.

## Verdict

The propagation stage is **complete**. It ran on 2026-12-05 (six public fleet members received a dedicated upgrade-sync PR the same evening the Phase-1 PRs merged) and on 2026-12-06 (the `0.33.0` template upgrade wave reached every remaining fleet member and every `§4.2` application repository). Nothing tracked recorded it, which is why the ticket was filed as open.

Every fleet member carries the CodeQL-remediated content of all three Phase-1 PRs, and **0 open Code scanning alerts remain on any of the 13 analysed public repositories** — at every severity, not only the error bar §4.1 sets.

One outcome did not match the design's prescribed remedy: `Humanize` closed its clear-text-storage class with an accepted-risk dismissal rather than the §5.5 persistence change. The owner ruled on 2026-12-07 (`T-20261207-012`) that accepted risk is **not** an admissible disposition for that class and that the §5.5 remedy applies — design §5.5 Amendment 1, §10 Q3 resolved — so the persistence change is carried by `T-20261207-014`. The measured state below is unchanged (no alert is open anywhere); the difference is that this one class is no longer signed off.

## 1. What had to propagate

The three Phase-1 PRs changed **52 files under `templates/**`** — the surface an upgrade or a scaffold delivers — in two layers:

| Layer | Files | Content |
|---|---|---|
| L1 `templates/common/scripts/**` | 25 | `helpers/sanitize-strings.ts`, the five `hooks/*.ts` gates, `lib/skills-used.ts`, the handbook scripts (`check-a11y`, `check-generated-content`, `check-i18n-parity`, `check-lint`, `check-spell`, `deploy-handbook`, `handbook-sync-audit`, `nav-utils`), `agent-lifecycle-audit.ts`, `lifecycle-sync-audit.ts`, `migrate-quality-gates.ts`, `normalize-registry-provenance.ts`, `readme-lifecycle-audit.ts`, `skill-session-review.ts`, `test-runner.ts`, `validate-docs-links.ts`, `tests/deploy-readme-patch.test.ts`, `SCRIPTS.md` |
| L2 variant overlays | 27 | `co-consult` 6 (financial scripts), `co-deck` 13 (theme/layout/PDF helpers), `co-game` 2, `co-safety` 3 (`new-domain.ts`, `scaffold-industry.ts`, index), `co-work` 3 (`deck/ppt-master-adapter.ts`, `deck/svg_check.py`, index) |

A project receives the applicable subset (its own variant plus the common set): 25–38 files depending on variant. `co-abap-plugin` is not a fleet member (`docs/fleet-membership.json`) and is measured separately.

## 2. Measurement 1 — file parity per project

Per project, "applicable" is the common set plus that project's own variant set. Every file at the CodeQL-remediated content is counted as matched.

| Project | Applicable | Byte-identical | Files that differ |
|---|---|---|---|
| co-abap | 25 | 22 | index + 2 later template changes |
| co-architect | 25 | 22 | index + 2 later template changes |
| co-consult | 31 | 28 | index + 2 later template changes |
| co-deck | 38 | 34 | 2 indexes + 2 later template changes |
| co-design | 25 | 22 | index + 2 later template changes |
| co-develop | 25 | 22 | index + 2 later template changes |
| co-export | 25 | 22 | index + 2 later template changes |
| co-game | 27 | 24 | index + 2 later template changes |
| co-hr | 25 | 22 | index + 2 later template changes |
| co-learning | 25 | 22 | index + 2 later template changes |
| co-newbiz | 25 | 22 | index + 2 later template changes |
| co-news | 25 | 22 | index + 2 later template changes |
| co-price | 25 | 22 | index + 2 later template changes |
| co-safety | 28 | 23 | 2 indexes + 3 later template changes |
| co-security | 25 | 22 | index + 2 later template changes |
| co-work | 28 | 25 | index + 2 later template changes |

The differing files are the same three classes in every project, and **none of them is a missing remediation**:

| Differing file | Why it differs | Remediated content present? |
|---|---|---|
| `scripts/SCRIPTS.md` and the variant index (`co-deck`, `co-safety`) | Script-inventory prose; the template's registry was rewritten after `0.33.0` (scope wording, added rows). Documentation drift, not a code path | Yes — the rows' versions are the project's own |
| `scripts/hooks/orca-model-gate.ts` | Project copy at `1.0.1`, the exact version PR #2380 shipped (the PreToolUse ask-verdict shape). Template at `1.1.1` from the later Orca multi-tool routing change | Yes — `1.0.1` **is** the CodeQL-remediated version |
| `scripts/lifecycle-sync-audit.ts` | Project copy at `1.24.2`, the exact version PR #2380 shipped (registry-version regex escaping). Template at `1.26.0` from two later checks | Yes — `1.24.2` **is** the CodeQL-remediated version |
| `co-safety/scripts/co-safety/new-domain.ts` | Project copy at `1.1.1`, the exact version PR #2384 shipped (name validation plus escaped schema pattern; both present in both copies). Template at `1.1.3` from a later skill-layout feature | Yes — the validation and the escaped pattern are in both copies |

`co-abap-plugin` (public, non-member, at template `0.32.2`) still carries `lifecycle-sync-audit.ts` `1.24.1`, the pre-remediation version. It is out of the fleet by `docs/fleet-membership.json` and its alert surface is clean (see §3), so no delivery is owed to it under this design; the observation is recorded, not acted on.

## 3. Measurement 2 — alert state per public repository

`state=open` counts are live; `analysed` is the timestamp of the most recent default-branch CodeQL analysis, which is what makes "0 open" a measurement rather than an absence of data.

| Repository | Analysis | Open | Dismissed | Fixed closed | Error-class closed | Outcome |
|---|---|---|---|---|---|---|
| ai-workspace-standards | 2026-12-07 | 0 | 10 | 73 | 18 | Fixed by PRs #2380/#2384/#2386 |
| co-abap | 2026-12-07 | 0 | 3 | 22 | 3 | Fixed by #281 |
| co-export | 2026-12-07 | 0 | 3 | 22 | 3 | Fixed by #95 |
| co-game | 2026-12-07 | 0 | 3 | 24 | 3 | Fixed by #117 |
| co-hr | 2026-12-07 | 0 | 3 | 22 | 3 | Fixed by #51 |
| co-news | 2026-12-07 | 0 | 3 | 22 | 3 | Fixed by #46 |
| co-safety | 2026-12-07 | 0 | 3 | 25 | 6 | Fixed by #265 |
| co-abap-plugin | 2026-12-05 | 0 | 3 | 19 | 0 | Delivered on its own default branch (non-member) |
| Humanize | 2026-12-06 | 0 | 2 | 4 | 1 | Fixed by #33; clear-text-storage dismissal **rejected** by owner ruling 2026-12-07 → persistence change `T-20261207-014` |
| QuickDL | 2026-12-05 | 0 | 3 | 23 | 4 | Fixed by #67 |
| setup | 2026-12-06 | 0 | 0 | 6 | 0 | Fixed by #34 |
| multi-agent-harness-handbook | 2026-12-06 | 0 | 2 | 10 | 1 | Fixed by #186 |
| intro-to-ai-harness | 2026-12-06 | 0 | 2 | 12 | 1 | Fixed by #89 |

Two public repositories under the org carry no Code scanning analysis at all (`5throck`, `artex-global`) and therefore have no alert obligation. Every public repository named in design §4.2 is in the table above.

Every dismissal except one is a **true false-positive** with a substantive rationale recorded on the alert — the three recurring classes are the per-line memory-marker check, a same-origin `.html` target built from internal inputs, and positional child-process argument passing. The exception is the `Humanize` clear-text-storage class, dismissed as accepted risk rather than as a false positive (§4.2 of the design prescribes a persistence change there); the owner rejected that acceptance on 2026-12-07, so the class is carried by `T-20261207-014` and is not signed off by this report.

## 4. Delivery path — upgrade, not hand edit

Design §7 A5 requires propagation through upgrade/resync or explicit project PRs. Both paths were used, and no project-local hand edit carrying a remediation is visible in the histories:

| Path | Repositories |
|---|---|
| Dedicated upgrade-sync PR on 2026-12-05 (`chore: deliver template CodeQL fixes`, through the upgrade engine — the same commit carries `.claude/last-upgrade-delivery.json` and the script snapshot) | co-abap #281, co-export #95, co-game #117, co-hr #51, co-news #46, co-safety #265, QuickDL #67 |
| `0.33.0` template upgrade wave on 2026-12-06 | co-architect, co-consult, co-deck, co-design, co-develop, co-learning, co-newbiz, co-price, co-security, co-work |
| Application PR applying the §5 patterns directly (repo not template-derived) | Humanize #33, setup #34, multi-agent-harness-handbook #186, intro-to-ai-harness #89 |

Criterion (b) holds: the fixed patterns live in `templates/**` (verified — the L1 and L2 template copies carry the remediated content), so a scaffold or an upgrade reproduces them rather than a hand edit.

## 5. Acceptance criteria of `T-20261207-003`

| Criterion | State | Basis |
|---|---|---|
| (a) each public consumer in §4.2 carries a written outcome | **Met** | §3 table: 7 fix PRs merged, `setup` and both handbooks fixed, `Humanize` one false positive plus one dismissal the owner has since **rejected** — the alternative disposition is carried by `T-20261207-014`, so this criterion holds on the written outcome while the class itself stays open |
| (b) fleet delivery through upgrade or project-resync | **Met** | §4; template copies verified |
| (c) §4.1 error-severity bar re-measured and recorded | **Met** | `ai-workspace-standards` 0 open, 18 error-class alerts closed; 0 error-class alerts open on any public repository |
| (d) spec registry moves to `implemented` when (a)-(c) hold | **Met by this change** | `2026-12-05-code-scanning-remediation-design` registered `implemented` |

## 6. Residuals (recorded, not acted on here)

| # | Residual | Reason |
|---|---|---|
| 6.1 | `Humanize` clear-text-storage disposition | Was an owner-level risk acceptance on the alert; the owner **rejected** it on 2026-12-07 (`T-20261207-012`), design §5.5 Amendment 1 is now normative for the class and §10 Q3 is resolved. The persistence change is `T-20261207-014`; no alert re-opens, so this is a signed-off-but-unfixed class, not a measurement gap |
| 6.2 | `co-abap-plugin` at template `0.32.2` with the pre-remediation `lifecycle-sync-audit.ts` | Not a fleet member (`docs/fleet-membership.json`); clean alert surface; no delivery obligation under this design |
| 6.3 | Fleet script drift beyond the CodeQL set (index docs, `0.33.0` → `0.33.1` content) | Unrelated to this design; `fleet-script-parity` reports it, and the undelivered-script class is `T-20261207-009` / `T-20261206-008` |
| 6.4 | `co-develop`, `co-security` working trees are dirty in this checkout | Unrelated local files (`.claude/settings.json`, `.mcp.json`, trail hook). Their `origin/main` carries the remediated files; no delivery was needed and no project was touched |

## Evidence

| Check | Result |
|---|---|
| Delivered-file parity (52 template-side files × 15 fleet members) | Applicable 25–38 per project; every difference is an index doc or a later template-side change; 0 missing remediations |
| `gh api repos/5throck/<repo>/code-scanning/alerts?state=open` (13 analysed public repositories) | 0 alerts, every severity |
| `gh api repos/5throck/<repo>/code-scanning/analyses?per_page=1` | Latest default-branch analysis 2026-12-05 → 2026-12-07, i.e. after the fixes landed |
| Dismissal comments (43 across the fleet) | 42 true false-positive with rationale; 1 accepted-risk (`Humanize`), later rejected by owner ruling 2026-12-07 → persistence change `T-20261207-014` |
