# Fleet Backport & Commonization Skill Design

- **Spec ID**: `2026-12-16-fleet-backport-commonization-skill-design`
- **Status**: implemented
- **Date**: 2026-12-16
- **Owner**: PM (workspace operator skill)
- **Related**: `docs/designs/2026-12-16-fleet-assets-backport-design.md`,
  `skills/project-resync/SKILL.md`, `skills/context-commonization-review/SKILL.md`,
  `skills/upgrade-project/SKILL.md`, ADR-0031, ADR-0050 Part 3, ADR-0074, ADR-0105.

## Problem

Fleet backporting and commonization were spread across several report-only tools
(`resync-audit.ts`, `backport-diff.ts`, `evidence-backport-scan.ts`,
`detect-backport.ts`) and two separate operator skills (`project-resync` for the full
cycle, `context-commonization-review` for context duplication). There was no single
procedure covering all asset classes (docs, agents, skills, scripts, and supporting
assets), layer-correct promotion, commonization rules, registry/mirror/lifecycle
lockstep, validation, and canary-safe propagation. Recent waves also exposed concrete
hazards (template-only script registry collisions under `--prune-removed`, stale rendered
Gemini command mirrors, LOCAL-PATCH marker conflicts, stale `projectKeeps`, protected-path
holds, and billing-wall merge handling) that were not written into a reusable operator
procedure.

## Decision

Add a workspace-only operator skill, `fleet-backport-commonization`
(`skills/fleet-backport-commonization/SKILL.md`), with `scope: workspace` and
`l2_propagate: false`. It composes the existing skills and scripts instead of duplicating
them, and encodes the end-to-end workflow:

1. Fleet membership via `fleet-list.ts` and explicit exclusions.
2. Candidate inventory from uncommitted audits, committed-window diffs, and
   `upgrade-project` dry-run pending/preserved/prune output.
3. Verdict adjudication (promote common, promote variant, commonize docs, keep project,
   rejected/deprecated, deferred) with content-over-version comparison.
4. Context/commonization pass with `audit.ts` INFO candidates and
   `context-commonization-review` rules; no blanket promotions of variant rosters.
5. Per-asset playbooks for docs, agents, skills, scripts, and supporting assets with
   target-layer and lockstep-artifact checklists.
6. Validation/regeneration gates, root `/sync` landing, canary-first project propagation,
   and decision/follow-up reporting.
7. A mandatory "Additional Questions" check for lagging common assets, project-ahead
   inventory, context candidates, generated-surface drift, upgrade hazards, and tooling
   gaps.

## Gap Analysis — Additional Matters Identified

1. **Lagging common skill (applied in this change).** Common
   `skills/design-foundation/SKILL.md` v1.1.1 lacked the §4b governed-suite guidance and
   canonical skill sections already present in the co-design project/template copy
   (v1.3.0), while `templates/common/docs/design-foundation.md` already carried §4b.
   Using the new skill's skills playbook, the generic content was backported to
   `skills/design-foundation/SKILL.md` as v1.2.0 (`scope: common`, owner preserved), with
   root lifecycle record and registries/mirrors updated in lockstep. The co-design
   variant's own copy remains variant-owned.
2. **Project-ahead inventory still pending adjudication (reported, not promoted).**
   - co-abap `scripts/dispatch-parallel.ts` / `dispatch.ts` — rejected by
     `T-20261207-019` / `U-20261209-002`; stay project-owned.
   - co-design `skills/token-usage-lint` (1.1.1) and
     `skills/ui-ux-design-intelligence` (1.0.2) — project copies are identity-scoped
     older forks of the generalized common skills; do not backport over common.
   - co-price `skills/i18n-audit` — the variant template already carries v2.1.0; only
     the project's quoted version string differs; no content backport needed.
   - co-hr `docs/iso-30414-metrics-mapping.md` — only the date footer differs; no
     substantive content to backport.
   - co-consult `python/requirements.txt` — pandas bound newer in the project
     (`>=3.1.2,<4.0`) than the template (`>=2.0,<3.0`); dependency-pin follow-up, not
     a skill/doc/agent/script backport in this change.
   - co-design `playground/package.json` + `bun.lock` — engagement/playground dependency
     state; stays project-local.
3. **Context commonization residual candidates.** `audit.ts` still reports 7 INFO
   candidates (tech stack, agents, skills, domain rules, subagent pattern, per-role
   deliverable artifacts, dormant LLM config). Triage: these are mostly per-variant
   rosters, domain rules, tech-stack placeholders/tables, or deliberately factored role
   tables; no further blanket promotion to common `docs/context.md` is warranted now.
   The skill records the leave-alone verdict rather than silently ignoring audit INFO.
4. **Tooling gaps (follow-up, not blocking this skill).**
   - `backport-diff.ts` covers committed-window diffs and maps only five surfaces
     (non-context docs land in "other") and defaults to `--base HEAD~1`; a full-fleet
     inventory still requires explicit base selection and manual docs inspection.
   - No single validator checks backport parity across docs/agents/skills/scripts
     outside ticket-resolution parity; `backport-diff.ts` remains report-only by design.
   - These gaps are documented in the skill's Additional Questions check so future runs
     record a follow-up instead of silently claiming complete coverage.
5. **Upgrade-wave operating safeguards encoded in the skill.** Canary-first upgrade
   ordering, preflight WIP stash, dry-run `PRUNE`/`KEEP`/`MARKER_LOSS` review, variant
   sub-registry registration for generic-basename variant scripts, `render-commands.ts
   --check` after command changes, stale `projectKeeps` cleanup, protected-path human
   merge holds, and billing-wall `merge-gate.ts` use.

## Applied Backport Using the Skill

Following the skill's skills playbook:

- Source: `Projects/co-design/skills/design-foundation/SKILL.md` (v1.3.0 generic body;
  same change present in `templates/co-design/skills/design-foundation/SKILL.md`).
- Target: `skills/design-foundation/SKILL.md` (L0 common skill) v1.2.0
  (`scope: common`, owner `design-system-lead`, `last_reviewed: 2026-12-16`).
- Lockstep updates: lifecycle record `docs/lifecycle/skills/design-foundation.md`,
  `skills/SKILLS.md`, published `templates/common/skills/` + mirrors,
  `docs/templates/common-contract.json` version, regenerated skill graph and
  `docs/VERSION_MANIFEST.md`.
- Not promoted: co-design's variant-scoped wrappers or project-only playground files.

## Verification

- `bun scripts/validate-skills.ts` — exit 0.
- `bun scripts/validate-templates.ts` — exit 0.
- `bun scripts/audit.ts` — exit 0.
- `bun scripts/lifecycle-sync-audit.ts` — exit 0.
- `bun scripts/verify-scripts.ts --verify` — exit 0 (no script surface added).
- `bun scripts/sync-skill-registries.ts --check` — exit 0.
- `bun scripts/verify-skill-graph.ts` — exit 0.
- `bun test ./tests/unit/validate-templates-reconcile.test.ts` — 27 pass (includes the live common-contract platform-skill exclusion list).
- `bun scripts/validate-md-language.ts` — exit 0.
- Skill lifecycle/platform mirror checks via `verify-platform-lifecycle.ts` and
  `validate-templates.ts`.

## References

- `skills/project-resync/SKILL.md` — full fleet resync cycle.
- `skills/context-commonization-review/SKILL.md` — ADR-0050 Part 3 procedure.
- `skills/upgrade-project/SKILL.md` — project upgrade/disposition semantics.
- `docs/designs/2026-12-16-fleet-assets-backport-design.md` — prior asset backport record.
- `docs/designs/2026-10-24-design-foundation-suite-shape-design.md` (co-design project
  source record) — design rationale for the design-foundation §4b content backported here.
