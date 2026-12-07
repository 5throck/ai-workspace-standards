# R4 Readiness Conflict Dispositions (2026-12-08)

- **Spec ID:** `2026-12-08-r4-readiness-conflict-dispositions-design`
- **Status:** Implemented
- **Date:** 2026-12-08
- **Owner:** architect (rulings) + automation-engineer (execution)
- **Scope:** L0 upgrade engine consumption for five fleet projects (`co-safety`, `co-design`, `co-game`, `co-deck`, `co-work`) plus one beta project gate repair (`co-learning`). No product behaviour change; no template content change beyond the `toolchain.json` pin recorded in §7.
- **Related:** `docs/designs/2026-12-05-project-preserving-upgrade-dispositions-design.md` (keep-project mechanism), `docs/designs/2026-12-04-fleet-conflict-dispositions-design.md` (prior per-path adjudications), `docs/designs/2026-12-07-stable-operational-readiness-design.md` (R4 definition), ADR-0009 / workspace ADR-0075 (co-safety flat layout), `docs/designs/2026-12-05-trail-mcp-fleet-delivery-design.md` (Trail-native `.mcp.json`), ADR-0105 Decision 3 (billing-block merge arm).

## 1. Summary

After the 2026-12-08 remediation, seven `status: stable` variants were NOT-READY on exactly one criterion: **R4 upgrade readiness** (`bun scripts/upgrade-project.ts <project> --dry-run --yes` exited non-zero with unresolved rows). Five were reachable; two (`co-develop`, `co-security`) are deferred by design because their working trees are owned by another session.

This design records the ruling for every conflicted path in the five reachable projects, executes it with the engine's documented mechanisms, and records the readiness reports. It also fixes the one defect that blocked the merge gate for the beta project `co-learning`, and a template defect discovered by the same wave (§7).

Rulings are deliberately conservative: a template value is adopted only when it is strictly newer and loses no project-authored content; otherwise the project side is kept as a hash-pinned accepted divergence.

## 2. Verified facts (evidence per conflict)

| Project | Path | Conflict class | Evidence | Ruling |
|---|---|---|---|---|
| co-design | `tokens.json` | stale accepted keep | Project carries the 2026-11-29 interactive-state layer (button/card/input/field hover-bg/active-bg/disabled/placeholder tokens, `shadow-elevated`, larger radius/padding ladder, input `padding-x`/`padding-y`); template last changed 2026-10-27 (`cdbfec7c0` port) and does not carry it. The project was already the source of the `input` padding split the template adopted (project changelog 2026-12-06). | **keep-project** |
| co-game | `projects/{pacman,portal,bubble-bobble,donkey-kong}/{package.json,bun.lock}` | stale accepted keeps ×4 + newly surfaced `package.json` conflicts ×4 | Template v0.33.1 is a Dependabot `vite` 8.4.0 → 8.4.1 patch (`1c952ab87`). Each `package.json` differs only in the `vite` line; each `bun.lock` differs only in the vite version, the `libc` selectors on rolldown/lightningcss bindings (project has them, template does not), and four extra template lightningcss entries. The project deliberately regenerated all four locks on 2026-12-06 and recorded "project locks kept; template port follows". | **keep-project ×8** |
| co-deck | `.mcp.json` | delivery tombstone (`TOMBSTONE (SKIP)`) | Tombstone recorded at template v0.30.0 for the retired graft-era seed. Current common file is the Trail-native Claude Code MCP surface (`trail mcp`); every other fleet project carries it; co-deck's Claude Code client had no Trail MCP. | **clear tombstone + deliver** |
| co-deck | `.env.sample` | both evolved | Region-neutral project, zero project-only env keys; only difference is the KR country block (stripped by the country-aware merge) and a machine-generated marker line. | **adopt-template** |
| co-safety | `docs/_shared/domain-onboarding-guide.md` | both evolved | Project guide documents the ADR-0009 flat skill layout (the permanent project decision, workspace ADR-0075 fleet standard; "one-way door" per ADR-0009) and has a bilingual `_ko` pair with the same rollout note. Template guide's default is nested. The kept guide already instructs `--skill-layout flat` once `new-domain.ts` v1.1.3 (delivered in this wave) lands. | **keep-project** |
| co-work | `scripts/lib/repo-integrity.ts` | equal-version drift, no provenance | Project anonymised the 2026-11-09 identity-census comment (`<user>@gmail.com`); template carries the operator address. Project bytes must survive. `keep-project` is not available (template content unchanged since baseline → `templateChanged=false`), so the sanctioned shape is a versioned project fork. | **version bump 1.2.1 → PROJECT_AHEAD** |
| co-work | `scripts/humanize/tests/humanize-adapter-config.test.ts` | both evolved | Template 1.0.1 is a Windows separator-normalisation fix; the project already had the same normalisation (quote style differs). Adoption loses three comment/quote lines, no behaviour. | **adopt-template** |
| co-work | `.env.sample` | both evolved | Region-neutral, no project-only keys. | **adopt-template** |
| co-design, co-game | `.env.sample` | both evolved | Same shape as co-work. | **adopt-template** |

## 3. Rule applied to lockfiles

A lockfile is **generated project state**, not template content, and no template-level build consumes it. It is only correct in the company of its own `package.json`, so a `package.json`/`bun.lock` pair is adjudicated as one unit. The template lock is adopted only when the template satisfies both conditions: (a) it is strictly newer with no project intent to the contrary, and (b) adopting it loses no authored content. For co-game neither holds: the project records a deliberate regeneration, the project lock carries richer platform metadata, and the only content delta is the Dependabot patch. Both halves are therefore kept.

## 4. Execution

Mechanisms used, all documented in `2026-12-05-project-preserving-upgrade-dispositions-design.md` and `2026-12-05-trail-mcp-fleet-delivery-design.md`:

- `--disposition adopt-template=<glob>` for the `.env.sample` and humanize-test rows.
- `--disposition keep-project=<exact-path> --keep-review <exact-path>=<review_hash>` for `co-design tokens.json`, `co-safety domain-onboarding-guide.md`, and the eight co-game dependency paths (hash-pinned at the current tuple: project SHA-256 + effective-template SHA-256 + source + version + prior baseline).
- `bun scripts/retract-delivery-tombstone.ts Projects/co-deck .mcp.json --apply` (exact-path retraction, no upgrade or stash) for the co-deck tombstone; the subsequent upgrade delivered `.mcp.json` as NEW.
- `co-work/scripts/lib/repo-integrity.ts` `@version` 1.2.0 → 1.2.1 committed **before** the upgrade so the engine classifies it `PROJECT_AHEAD` (preserved) rather than an unproven equal-version fork (exit 1).

Post-timeout checks, per project, after the project PR merged and the checkout returned to `main`:

- `upgrade-project --dry-run --yes` → exit 0 with zero unresolved rows (accepted divergences remain visible as `ACCEPTED DIVERGENCE`, which is not an unresolved row).
- `validate-variant-readiness.ts --variant <v> --readiness --require-ready --record` → READY, report written.
- `validate-templates.ts` → RDG-01 green.

`--deep` was not used: the representative projects' suites include the full fleet integration set and the deck/harness deliverables, which do not run within the gate's time budget on this host; `--readiness` is the same R1–R11 + service-bearing scope without the test-leg extension.

## 5. co-learning gate repair (beta, report-only)

PR #72 delivered `lib/spec-record-gates.ts` but its battery reported four integration failures ("server did not start"). Investigation (read-only first): the server is zero-npm-dependency; the failure is test isolation. The local gitignored `deliverables/harness-assessment/.env` carries the container deployment layout (`HA_DATA_DIR=/app/data`, `HA_KEY_DIR=/app/keys`); Bun auto-loads that `.env` in the spawned child's CWD, the fixtures overrode only `HA_DATA_DIR`, so `loadMasterKey()` tried `/app/keys/db.key` (absent on a host checkout) and exited. With `HA_KEY_DIR` pinned to the throwaway data dir the server starts under both Bun and Node.

Fix (project PR #73): add `HA_KEY_DIR: DATA_DIR` to every spawned-server fixture (15 files) and `deliverables/harness-assessment/scripts/run-pilot.mjs`; the existing `key-separation-test.mjs` already pinned it. Verified locally 30 pass / 0 fail on the gate battery. #72 was then merged.

Separate infrastructure finding, not a code defect: the repository is **private**, so its GitHub Actions jobs are all billing-blocked (`startup_failure`, ~4 s, zero steps). The merge used the owner's explicit authorisation; `test-integrity: unverified` is recorded on that PR.

## 6. Readiness outcome

Before: 7 stable NOT-READY (co-deck, co-design, co-develop, co-game, co-safety, co-security, co-work).
After: 2 stable NOT-READY (co-develop, co-security — deferred by design, dirty trees owned by another session).

`--all`: stable PASS 115 → 120, FAIL 7 → 2. `co-learning` (beta, report-only) improved 3 FAIL → 2 FAIL (its R5 delivery gap closed).

## 7. Template defect fixed by this wave

`templates/common/.github/workflows/ci.yml` (delivered since 0.33.0) ships a guarded `actions/setup-python@` block that reads `toolchain.json.python` and falls back to 3.12. The strict Python surface check (`toolchain-check.ts`) requires the `python` key whenever the action is present, so every project that received the new `ci.yml` failed its Documentation Audit (`1 setup-python use but toolchain.json has no "python" key`).

Resolution: pin `"python": "3.12"` in `templates/common/toolchain.json` (with the generated `python 3.12` line in `templates/common/.tool-versions`), matching the workflow's documented fallback and the existing `templates/co-architect/toolchain.json` precedent (`python 3.14`). Each of the five project PRs also adds the pin to its own `toolchain.json` so the check is green before the template delivery reaches it.

## 8. Platform impact

| Surface | Impact |
|---|---|
| Claude Code | co-deck gains project-scoped Trail MCP (`.mcp.json`) after 18 months of tombstoned deletion; no other client surface changes. |
| Antigravity / Gemini | None — no settings or skill change beyond the routine template sync. |
| `templates/common` | `toolchain.json` + `.tool-versions` gain the `python` pin (§7); no agent, skill, or script content change. |
| Projects | Five upgrade PRs (one per project) plus one co-learning test-isolation PR; all merged. |

## 9. Acceptance

- [x] Every R4 conflict has a recorded ruling with evidence and was executed via a documented mechanism.
- [x] No ruling adopts a template value that discards project-authored content; the only adopt rows are a country-pruned `.env.sample`, a Windows-separator test fix the project already had, and generated lockfile-noise the project chose to keep.
- [x] Each project's post-merge dry-run exits 0 with zero unresolved rows.
- [x] Readiness reports recorded for the five variants; RDG-01 green in `validate-templates.ts`.
- [x] co-learning's gate battery is deterministic and #72 merged.
- [x] co-develop and co-security remain deferred by design (dirty trees, other session).

## 10. Risks and follow-ups

- **Interactive-state token backport (co-design):** the template still lacks the project's 2026-11-29 layer. The keep is hash-pinned, so the next template token change re-raises a conflict intentionally; the design lane should port the layer.
- **Dependency refresh (co-game):** the four demo pairs stay on `vite 8.4.0`; the project's next dependency refresh should pick up 8.4.1 and re-baseline.
- **Anonymised census (co-work):** the project fork is permanent; do not port it template-side (the census text is fleet-wide factual content).
- **Project merge-gate config gap (observation):** `scripts/merge-gate.ts` v1.1.0 reads `docs/protected-paths.json`, which is not delivered to projects (`templates/common/docs/` has no copy), so every project merge gate fail-closes with `protected_paths_config_missing`. Recorded here; not fixed in this wave.
