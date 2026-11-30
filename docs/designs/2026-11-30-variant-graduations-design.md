# Design: Variant Graduations — co-export, co-hr, co-news, co-safety to stable (duration criterion waived per ADR-0099)

- **Spec id**: `2026-11-30-variant-graduations`
- **Date**: 2026-11-30
- **Status**: implemented (owner ruling 2026-11-30 is the Design Gate approval, recorded in-train draft → approved → implemented; evidence: validate-templates 0 errors / 12 stable variants, verify-readme-sync all-green 16/16, unit suite 5690 passed, audit battery PASS; landing PR merges only by human per the ADR-0105 protected-path floor — CONSTITUTION.md + memory/** are unavoidable in the changeset)
- **Author**: automation-engineer dispatch (PM Row 0, Design Gate, ADR-0074)
- **Source**: Owner ruling 2026-11-30 — graduate the four variants to stable via the ratified ADR-0099 path (PM-approved promotion + root lifecycle record with unmet beta-window criteria explicitly WAIVED, NOT claimed). Evidence base: the read-only analyst table `/tmp/variant-graduation-table.md` (investigation 2026-11-30; all dates verified in-repo).
- **Related**: ADR-0099 (admission policy, ratified 2026-10-07; waiver mechanism), ADR-0051 (superseded admission basis), ADR-0074 (Design Gate), `scripts/helpers/registries/promotion-policy.ts` (machine floor), graduation precedents `8d2bb81d2` (co-game 2026-08-12) and `b3ef458e7` (co-deck 2026-08-30), lifecycle records `docs/lifecycle/templates/co-{game,deck,abap,consult}.md`.

## 1. Problem

Four beta variants satisfy the evidence bar for graduation, but the machine floor in `promotion-policy.ts` (2–3 recorded engagements, 2–3 beta months, `lifecycle.betaEngagements` non-empty) is unmet by ALL eight beta variants: `betaEngagements` is `[]` everywhere and no tool maintains beta lifecycle metadata. The workspace's ratified practice (ADR-0099) is that promotion is governed by a PM-approved promotion decision recorded in the root lifecycle record, with unmet beta-window criteria **explicitly waived, not claimed as met**. The owner has issued that ruling for co-export, co-hr, co-news, co-safety on 2026-11-30. Without the recorded decision the correct action would be EXTEND-BETA for all four; with it, the mechanical changeset follows the co-game/co-deck precedents.

Evidence per the analyst table (2026-11-30): co-export 3.7 months in beta, 9/9 beta tickets done, root CI green + E2E passed; co-hr 3.3 months, 17/17 tickets done, CI green + E2E passed; co-news 3.7 months, 12/12 tickets done, CI green + E2E passed; co-safety 3.2 months in template era (5.9 incl. L3), 22/22 tickets done, dedicated `safety-audit.yml` CI green, E2E passed. All four carry `lifecycle.phaseAComplete: true` where declared (co-export/co-hr/co-news Phase A true; co-safety Phase A completed 2026-08-06 per its lifecycle note).

## 2. Goals and Non-goals

Goals:
- G1. Flip the four variants to `status: "stable"` with lifecycle fields mirroring the co-game graduation convention byte-consistently (`lifecycle.statusSince`, `lifecycle.lastTransition` chain, `lifecycle.stablePromotedOn: "2026-11-30"`, `betaLifecycleSummary` → `stablePromotionSummary{promotedOn, previousStatus, promotionReason}`).
- G2. Replace every user-facing beta block in the four variants' README.md/README_ko.md with the co-game stable pattern (status line, Quick Start sentence, bottom promotion block) and refresh the en↔ko content hashes.
- G3. Update every fleet roster that carries per-variant status chips: root README.md/README_ko.md/README_es.md (tree + fleet table), templates/README.md/README_ko.md (tree + table), CONSTITUTION.md §variant-status sentence, docs/templates/VERSION_REGISTRY.json.
- G4. Record the ADR-0099 waiver in the root lifecycle records (`docs/lifecycle/templates/<v>.md` — Phase History row + acceptance-criteria update + metadata) with the engagement and duration criteria explicitly marked WAIVED, not claimed.
- G5. Pass the full gate battery: validate-templates 0 errors (stable-only checks now active for all four), verify-readme-sync 16/16, unit suite green; land as ONE PR through dev-sync with the spec registered in-train.

Non-goals:
- N1. No version bumps — versions stay 0.1.0 (co-deck precedent `b3ef458e7`: graduation without a semver bump is ratified practice; co-game's 1.0.0 bump was a release event, not a graduation requirement).
- N2 (SUPERSEDED by D4 — the original no-rewrite non-goal was falsified in-train: real CI runs `validate-variant-claims.ts` per variant, whose [c] status-coherence and [k] no-pending-rows checks FAIL a stable variant whose checklist still claims beta. The four checklists now carry the co-deck-shape ratification record with the ADR-0099 waiver markers; this design covers the rewrite.)
- N3. No `betaEngagements` entries added. Seven of eight stable variants carry none; co-deck retains `[]` inherited from its beta era — the four graduates already carry `lifecycle.betaEngagements: []` and the field stays as-is (empty), satisfying "don't add what stable variants don't carry".
- N4. No changes to co-deck/co-game (their READMEs are already consistent per the graduation agent's re-read), no promotion-policy.ts edits (pure data registry; generator-side only), no fleet-membership.json changes (ADR-0107 naming rule already codified in its `_comment`).
- N5. No scaffolded-project (Projects/co-*) side effects — template-side graduation only.

## 3. Machine-gate analysis (promotion policy)

`promotion-policy.ts` is consumed only by generators/reporters: `generate-variant.ts` (renders the README "0/N engagements · 0/N months" blocks at generation time), `beta-lifecycle.ts` (readiness reports), `variant-governance-rules.ts` (criteria lookup), `variant-plugin.ts`. No validation gate reads it at edit/lint/CI time; `validate-templates.ts` does not cross-check `variant.json status` against the policy. Therefore the machine floor does not and cannot block a manual owner ruling — it is satisfied by ADR-0099's mechanism instead: the PM-approved lifecycle record states the floor values per variant type (consulting/collaboration: 2 engagements · 2 months; safety: 3 engagements · 2 months) and marks them WAIVED. Flipping to stable DOES activate validate-templates' stable-only loop (checkAgents, checkAgentsRoster, checkDocumentCommonSections, checkCommands, checkContextSync, checkReadmePresence, checkVariantPackageContract, checkSkillPlatformParity, checkSkillMirrorVersionSync, checkCommonContractVariantSkills) — latent errors will be fixed in this PR, not deferred (co-deck precedent).

## 4. Changeset

Per variant v ∈ {co-export, co-hr, co-news, co-safety}:

1. `templates/<v>/variant.json` — `status` → `stable`; `lifecycle.statusSince` → `2026-11-30`; `lifecycle.lastTransition` → `initial → beta on <created-era date> → stable on 2026-11-30` (co-game chain format); `lifecycle.stablePromotedOn` → `2026-11-30`; `betaLifecycleSummary` block replaced in place by `stablePromotionSummary` (`promotedOn: 2026-11-30`, `previousStatus: beta`, `promotionReason`: per-variant, citing the owner ruling, ADR-0099 waiver, ticket completion and CI/E2E evidence).
2. `templates/<v>/README.md` — status line `⚠️ Beta — v0.1.0` → `✅ Stable — v0.1.0`; Quick Start "This is a beta variant…" → "This is a stable variant…"; bottom block (`⚠️ Beta variant — not for production use` + Client Engagements/Beta Duration/Additional Checks bullets + governance-rules pointer) → `✅ Stable variant — ready for production use.` + `Promoted from beta on 2026-11-30. See variant.json for lifecycle history.` (co-game pattern).
3. `templates/<v>/README_ko.md` — mirror of 2 in Korean (`✅ 스테이블 변형 — 프로덕션 사용 가능.` / `2026-11-30에 beta에서 승격되었습니다. 라이프사이클 기록은 variant.json를 참조하세요.`).
4. `docs/lifecycle/templates/<v>.md` — Phase History row `2026-11-30 | beta | production | beta → stable promotion (ADR-0099: owner ruling 2026-11-30; engagement + beta-duration criteria explicitly WAIVED, not claimed …) | pm`; the open "Stable promotion criteria met" checkbox closed with the waiver reference; `### Production Phase` criteria section added (co-deck shape); Metadata → Current Phase production, Version 0.1.0, Last Updated 2026-11-30, Last Reviewer pm.

Fleet-wide:

5. Root `README.md` / `README_ko.md` / `README_es.md` — directory-tree chips and fleet-table rows `🔶 Beta` → `✅ Stable` for the four (co-game precedent touched README_es too).
6. `templates/README.md` / `templates/README_ko.md` — tree `(beta)` markers removed for the four; status-column rows `🔶 Beta` → `✅ Stable`; Last Updated footer bumped.
7. `CONSTITUTION.md` variant-status sentence — the four move from the Beta list to the Stable list (alphabetical; "fourteen archetypes" count unchanged: 12 stable + 2 beta).
8. `docs/templates/VERSION_REGISTRY.json` — the four entries `status` → `stable`; `last_updated` → `2026-11-30`.
9. `templates/CHANGELOG.md` [Unreleased] — ONE graduation entry under `### Changed` covering all four (batch governance change; house style). A matching summary line lands at the top of the root `CHANGELOG.md` in-flight section (co-deck graduation precedent `b3ef458e7` recorded the transition in root CHANGELOG; beyond the brief's minimum enumeration — recorded as an addition, not a deviation).
10. Design Gate: this document registered via `spec-register.ts` draft → approved (owner ruling is the approval) → implemented (post-validation) before /sync.

Validation battery: `bun scripts/validate-templates.ts all` (0 errors), `bun scripts/verify-readme-sync.ts` (16/16 + user-guide pairs; `--update-hashes` run after README edits), `bun scripts/test-runner.ts all` (unit + scripts suites green), dev-sync pipeline with `--spec-check` satisfied by this spec.

## 5. Risks

- R1: stable-only validator checks may surface latent errors in the four templates (co-deck precedent surfaced two). Mitigation: fix in this PR; the PR does not merge until the full battery is green and real CI is 4/4.
- R2: en/ko README parity drift. Mitigation: hash refresh + verify-readme-sync 16/16 gate.
- R3 (resolved by D4): the PROMOTION_CHECKLIST.md files were rewritten in the co-deck ratified shape per CI's validate-variant-claims [c]/[k] gates; the beta-era Pending/Blocked rows are replaced by Done / `N/A per ADR-0099 — ratified admission` markers.

## 6. Decision log

- D1: version stays 0.1.0 (co-deck precedent) — deviation from co-game's 1.0.0 bump, declared in N1.
- D2: single root lifecycle record per variant (four updates to existing records), not a new `docs/lifecycle/variants/` tree — the task's "per the existing stable variants' records" resolves to `docs/lifecycle/templates/<v>.md`, the existing SSOT location.
- D3: root CHANGELOG entry added beyond the brief's minimum list, following co-deck graduation precedent.
- D4: PROMOTION_CHECKLIST.md rewritten per variant (co-deck ratified shape) — required by the CI-side `validate-variant-claims.ts` battery ([c] stable ⇒ status line must claim stable; [k] stable ⇒ no Pending/Blocked criteria rows; [a] count claims parsed against manifests). Waived rows use the `N/A per ADR-0099 — ratified admission` marker from the ADR-0099 §Extension scope (non-migrated ratifications); Review History carries the 2026-11-30 PM approval row.
