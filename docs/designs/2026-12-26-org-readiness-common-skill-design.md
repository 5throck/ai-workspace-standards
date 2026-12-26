# One Common Org Readiness Skill

- **Spec ID**: `2026-12-26-org-readiness-common-skill-design`
- **Status**: approved
- **Date**: 2026-12-26
- **Owner**: architect (design), automation-engineer (execution)
- **Ticket**: `T-20261224-001`
- **Base**: `origin/main` at `92fff7661` (PR 2753 is included)
- **Risk**: high. The change touches more than three template files, so it needs explicit user approval.

## 1. Summary

The variants co-consult, co-hr and co-newbiz each ship their own `org-readiness-assessment` skill. The method is the same in all three. Only the context around it differs: when to run it, who uses the cost estimate, and which skills it works with.

This design replaces the three copies with **one** skill in `templates/common/skills/`. The skill has one shared method and three short profiles: consulting, HR and new business. The three variant copies are removed.

The ticket asked for a common core plus an extension in each variant. The user changed this on 2026-12-26: one skill holds all the content, and no variant keeps a part. The ticket text must be updated.

**Main consequence:** a common skill reaches all 17 variants and every project at its next upgrade, not only these three. See decision Q1.

## 2. What the three copies contain

Paths: `templates/<variant>/skills/org-readiness-assessment/SKILL.md`. Versions: co-consult 1.0.1, co-hr 1.0.1, co-newbiz 1.1.1.

### 2.1 Shared by all three

- The six steps, the 1-5 scores, the gap formula, the four cost categories and the three readiness bands.
- The four output tables and their columns.
- The five triggers.

### 2.2 Specific to one variant

| Content | co-consult | co-hr | co-newbiz | Place in the common skill |
|---|---|---|---|---|
| When it runs | Phase 1, with competitive and technical analyses | Phase 1, with compliance and workforce diagnosis | Due diligence, integration planning, ramp-up planning, Kill Criteria | Profile, "When" |
| Who uses the cost range | `financial-modeling` | Engagement budget | `valuation-agent`, as `assumption(kind='derived')` | Profile, "Cost consumer" |
| Related skills | 3 | 4 | 7 in the text, 4 in the metadata | Profile, "Works with" |
| Name of the cost table | Change Management Cost Estimate | Same | Integration Cost Estimate | Shared name, plus a rule in profile C |
| `outputs` metadata | Yes | No | No | Kept. It is true for all three |
| `procedure_keys` metadata | No | No | 4 keys | Kept (§4.2) |

### 2.3 Contradictions and how each is resolved

| # | Contradiction | Resolution |
|---|---|---|
| 1 | The cost range is a "mandatory output" (co-consult, co-newbiz) or only "supports budgeting" (co-hr) | Mandatory in every profile. Only the consumer differs |
| 2 | Culture question: "supports experimentation and adaptation" or "supports the proposed change" | One question that covers both. Two questions would change the average score |
| 3 | Past "change failures" or past "integration failures" | "Past change or integration failures" |
| 4 | "Executive sponsor" or "sponsor" | "Executive sponsor", the stricter of the two |
| 5 | Owner: `change-management-partner` or `hr-integration-agent` | `pm`. The validator accepts only an owner that exists in the common roster. Each variant still assigns its own agents through `required_skills` |
| 6 | Three `capability` ids for one skill name | Removed. The generator then uses the skill name |
| 7 | co-consult and co-hr text says Phase 1, but their `variant.json` says phases 1 and 2 | The profile says: start in phase 1, reuse in phase 2 |
| 8 | co-hr: this skill "follows" `labor-compliance-audit`, and that skill "follows" this one | Keep the edge in `labor-compliance-audit`. Both cannot be true |
| 9 | co-newbiz: the skill both "follows" and "composes with" `stage-gate-governance` | Keep "follows". The gate comes first |

### 2.4 Removed on purpose

| Text | Reason |
|---|---|
| "Reused from `Projects/co-consult/...`" (co-newbiz) | Origin note with a path that no project has. This document records the origin |
| "(design §4-6)" (co-newbiz) | Points to a design document that the template does not ship |
| "Guides the Change Management Partner" (co-consult, co-hr) | Names an agent that most variants do not have |
| "(co-hr has none)" | Reworded without the variant name |
| `catalog-parity: skip` and its "variant-maintained fork" comment | The skill is no longer a fork |

Nothing else is dropped.

## 3. The merged skill

Version **2.0.0**. It must be higher than 1.1.1. With a lower version, the co-newbiz project would count as "ahead" and keep its old copy.

````markdown
---
name: org-readiness-assessment
scope: common
description: >
  Diagnoses an organization's capacity to absorb and sustain change, including
  a consulting transformation, an HR redesign, a Brown Field integration or a
  Green Field ramp-up. Produces readiness scores, a capability gap analysis,
  and change-management or integration cost estimates that feed engagement
  budgeting or the financial model.
  Use when: "organizational readiness", "change readiness", "change capacity",
  "readiness assessment", "transformation readiness".
version: 2.0.0
last_reviewed: 2026-12-26
status: active
owner: pm
prerequisites: none
outputs: [readiness-scores, capability-gap-analysis, change-mgmt-cost-estimates]
metadata:
  type: domain
  triggers:
    - organizational readiness
    - change readiness
    - change capacity
    - readiness assessment
    - transformation readiness
  procedure_keys:
    - brownfield-dd
    - business-unit-establishment-execution
    - entity-establishment-execution
    - greenfield-dd
---

## Context

One method serves three situations. Do the Execution Steps in full, then apply the one profile below that matches the work. The agent that runs this skill is the one whose `required_skills` lists it. If no profile matches, use the steps alone.

The total cost range from step 5 is a mandatory output in every profile. Only its consumer differs.

## When to Use

- At the start of an engagement or project that involves organizational transformation
- Before budgeting or financial modeling that must account for change or integration costs
- When leadership asks for a realistic assessment of the organization's change capacity
- When resistance probability must be quantified for schedule planning

Each profile adds its own cases.

## Execution Steps

1. **Define Change Scope**: Clarify the nature and scale of the proposed change, integration or ramp-up

2. **Leadership Alignment Assessment**:
   - Are senior leaders aligned on the need for change? (Score 1-5)
   - Is there a visible, committed executive sponsor? (Score 1-5)
   - Are middle managers equipped to lead the change? (Score 1-5)

3. **Cultural Readiness Assessment**:
   - Does the organizational culture support the proposed change, including experimentation and adaptation? (Score 1-5)
   - Are there past change or integration failures that may create skepticism? (Yes/No + context)
   - What are the dominant cultural values and how do they align with the proposed change?

4. **Capability Gap Analysis**:
   - What skills/competencies are required by the change?
   - What is the current capability level? (Gap = Required - Current)
   - What training or hiring is needed?

5. **Change Management Cost Estimation**:
   - Training and upskilling cost range
   - Change agent, program management or integration management resource cost
   - Communication campaign budget
   - Schedule delay buffer (weeks × team cost, given resistance probability)
   - **Total change-management or integration cost range** (mandatory output)

6. **Overall Readiness Score**: Weighted average across dimensions.
   - Low: < 3.0
   - Medium: 3.0–3.9
   - High: ≥ 4.0

## Profiles

### Profile A: Consulting engagement

- **When**: Start in Phase 1, alongside the competitive and technical analyses. Reuse the result in Phase 2.
- **Cost consumer**: `financial-modeling`. The total cost range is a mandatory input to it.
- **Works with**: `stakeholder-alignment`, `change-impact-assessment`.

### Profile B: HR engagement

- **When**: Start in Phase 1, alongside the compliance and workforce-statistics diagnosis. Reuse the result in Phase 2.
- **Cost consumer**: the engagement budget. HR engagements have no separate financial-modeling skill.
- **Works with**: `labor-compliance-audit`, `stakeholder-alignment`, `talent-acquisition-strategy`, `performance-system-design`.

### Profile C: New-business review (Brown Field or Green Field)

- **When** (Phases 4 and 5):
  - Brown Field due diligence and integration (PMI) planning, before or alongside `pmi-planning`. Run it with `compensation-harmonization-analysis` and `management-incentive-review`.
  - Green Field feasibility and ramp-up planning, where the capacity to absorb new hires matters. Run it with `talent-pipeline-planning`.
  - When a Kill Criteria candidate needs a quantified resistance or delay estimate.
- **Cost consumer**: the financial model owned by `valuation-agent`. Record the cost range as `assumption(kind='derived')`. It is a mandatory input.
- **Output name**: title the cost table "Integration Cost Estimate".
- **Works with**:
  - `compliance-monitoring` and `stage-gate-governance`, which come first
  - `technical-due-diligence`
  - `compensation-harmonization-analysis`: the cost estimate must be consistent with its upward-bias compensation finding
  - `debt-and-contingent-liability-simulation`: turns readiness risk into a quantified contingent-liability line

## Output Format

- **Readiness Scorecard**: Dimension, Score (1-5), Key Evidence, Risk Flag
- **Capability Gap Table**: Competency, Required Level, Current Level, Gap, Recommended Action
- **Change Management Cost Estimate**: Category, Low Estimate, High Estimate, Assumptions
- **Overall Readiness Summary**: Score, Interpretation, Top 3 Risks, Recommended Change Approach

## Related Skills

The skills named in a profile exist only in projects of that kind. Ignore a name that the project does not have.
````

## 4. Home and reach

### 4.1 Where it lives and who receives it

The home is `templates/common/skills/org-readiness-assessment/`, declared in `docs/templates/common-contract.json`. There is no copy in the root `skills/` folder. `decision-record` and `evidence-ledger` use the same arrangement.

It then reaches **all 17 variants, every new project and every upgraded project**. There is no opt-out: contract skills bypass the skill allowlist of a project. In a test, a co-game project received the skill as `NEW`.

| Option | Result | Cost | Verdict |
|---|---|---|---|
| **A. Common for all** | One file. 14 more variants also get the skill | One extra skill and its mirrors in projects that may never use it | **Recommended.** It matches "make it common" |
| B. Common, limited to three variants | One file, delivered only to a named list | New rule in the scaffold, the upgrade and the validators. `variant_scoped_skills` cannot do this: it allows one owner only and forbids the skill in common | Only if the user wants exactly three |
| C. co-consult owns it, the others refer to it | One file, but co-hr and co-newbiz projects do not contain it | Their procedures name a skill that is absent | Rejected |

A side benefit of A: the common `team-builder` skill already names this skill. Today that reference works in only three variants.

### 4.2 Metadata that only one variant uses

**`procedure_keys` stay in the common file.** A co-newbiz test requires every skill that a procedure calls to list that procedure. Without the four keys, the test fails for all four procedures. No other project reads the field.

The scaffold can also add keys to a common skill (`skillProcedureKeys`). That way is not used here, because an upgrade restores the common copy and removes the added keys. This gap is already open for two other skills.

**`relates_to` leaves the skill.** The project graph check rejects a relation to a skill that the project does not have. The relations go here:

| Variant | Already covered by the other skill | Add to `docs/skill-graph.overrides.json` |
|---|---|---|
| co-consult | `stakeholder-alignment`, `change-impact-assessment` | enables `financial-modeling` |
| co-hr | `stakeholder-alignment`, `labor-compliance-audit` | composes with `talent-acquisition-strategy`, `performance-system-design` |
| co-newbiz | `compensation-harmonization-analysis` | follows `compliance-monitoring`, `stage-gate-governance`; composes with `technical-due-diligence` |

Each override needs `from`, `to`, `type`, `reason` and `since`. The graph loses its phase edges for this skill and some mention edges in co-newbiz. The skill text keeps that information.

## 5. Files to change

| File | Action |
|---|---|
| `templates/common/skills/org-readiness-assessment/SKILL.md` | Create (§3) |
| `templates/common/.{claude,gemini,agents,codex,hermes}/skills/org-readiness-assessment/` | Create, generated mirrors |
| `templates/common/skills/SKILLS.md` | Add one row |
| `templates/common/docs/lifecycle/skills/org-readiness-assessment.md` | Create with `generate-skill-lifecycle-records.ts --write` |
| `templates/{co-consult,co-hr,co-newbiz}/skills/org-readiness-assessment/`, its five mirrors and its lifecycle record | Delete (7 files per variant) |
| `templates/{co-consult,co-hr,co-newbiz}/skills/SKILLS.md` | Remove one row each |
| `templates/{co-consult,co-hr,co-newbiz}/variant.json` | Remove the entry from `skills` and from `skill_manifest.variant_specific` |
| `templates/{co-consult,co-hr,co-newbiz}/docs/skill-graph.overrides.json` | Add the edges in §4.2 |
| `docs/templates/common-contract.json` | Add to `common_skills` **and** `common_platform_skills`. Without the second entry the validator fails |
| `docs/workspace-schema.json`, `templates/common/docs/workspace-schema.json` | Remove the three `hub_topology` rows in both files in the same commit. The registry excludes common skills by rule |
| `templates/co-architect/docs/workspace-schema.json` | Remove its two old rows |
| `docs/templates/variant-shadow-allowlist.json` | Add co-hr and co-newbiz to the `skill-graph.overrides.json` entry |
| `docs/templates/exports/co-newbiz.export.json`, `co-newbiz.provenance.json` | §6 |
| `tests/unit/variant-skills-registry.test.ts` | Counts: co-consult 21 → 20, co-hr 12 → 11 |
| `tests/unit/validate-templates-reconcile.test.ts` | Platform entry count 24 → 25, also in the test name |
| `docs/skill-graph.{json,md}`, the four scope graphs, both dashboard HTML files, `docs/VERSION_MANIFEST.md` | Regenerate |
| `CHANGELOG.md`, `templates/CHANGELOG.md` | Add entries |
| `tickets/governance/T-20261224-001.yaml` | Replace "common core and variant extensions" with this scope |

**No change needed:** the agents that list the skill in `required_skills`, the procedures, checklists, context documents, user guides and READMEs. They use the skill name or the path `skills/org-readiness-assessment/SKILL.md`, and both stay valid in a project.

Edit the two large JSON schema files by hand or with a targeted edit. Rewriting the whole file changes thousands of lines.

## 6. co-newbiz: stop the export from restoring the copy

`templates/co-newbiz` is generated from the source repository. The manifest includes `skills/**` and `docs/lifecycle/skills/**`, so the next export would bring the copy back. The source project must keep the skill, because its procedures call it. The fix is therefore in the manifest.

**In this repository**

1. In `co-newbiz.export.json`, add two paths to the existing `exclude` group "Owned by templates/common":
   - `skills/org-readiness-assessment/**`
   - `docs/lifecycle/skills/org-readiness-assessment.md`
2. Delete the five mirror copies by hand, and edit `variant.json`, `skills/SKILLS.md` and `skill-graph.overrides.json` by hand. An export keeps the template's version of these files, so it neither removes nor restores them.
3. Run the export again from the **same source commit** that the provenance file records. A manifest change alone makes the provenance hash invalid. The expected difference is the two excluded files and the provenance file.

**In the source repository**

- Nothing is needed before the export.
- The next upgrade replaces the skill, its mirrors and its lifecycle record with the common version.
- In the same upgrade pull request, remove the `variant_specific` entry from `variant.json`, add the three override edges, correct the old origin note in `skills/SKILLS.md`, and run the project's graph generators.

## 7. Upgrade behaviour for existing projects

The path does not change, so the common version **replaces** the old copy. No second copy and no orphan remains. The prune step is not involved.

I tested this with a prototype and applied the upgrade to scratch clones of the real projects. No real project changed.

| Project | Skill | Six copies identical to common | Lifecycle record | Graph check |
|---|---|---|---|---|
| co-consult | 1.0.1 → 2.0.0 | Yes | Updated | Pass |
| co-hr | 1.0.1 → 2.0.0 | Yes | Updated, owner `pm` | Pass |
| co-newbiz | 1.1.1 → 2.0.0 | Yes | Updated, owner `pm` | Pass |
| co-game (did not have it) | New, 2.0.0 | Yes | Added | Pass |

The three project copies are byte-identical to their templates today, so no local edit is lost. If a project edits its copy before the upgrade, the engine can report a conflict and keep the project copy.

**What stays behind.** An upgrade does not edit these, and none of them fails a check:

- The old entry in `variant.json` (co-hr and co-newbiz). It wrongly calls the skill variant-specific.
- Two old `hub_topology` rows in each project's `docs/workspace-schema.json`.
- The relation edges, until someone adds the overrides to the project.

Remove the `variant.json` entries in the upgrade pull requests. The rest can stay.

**co-newbiz cannot upgrade yet, for reasons outside this design:**

- Three known conflicts: `ci.yml`, `pre-push.ts` and `audit-hook-sweep.ts` (`T-20261225-003`, `T-20261226-007`).
- Two new ones since PR 2753: `docs/lifecycle/agents/pm.md` has no delivery baseline, which stops the run, and `PROMOTION_CHECKLIST.md` reports a conflict.

Until these are resolved, the co-newbiz project keeps its working 1.1.1 copy.

## 8. Other open work

| Work | Overlap | Action |
|---|---|---|
| PR 2753 | Merged. It changed the co-newbiz `variant.json`, export manifest and provenance | Already in the base |
| Branch `docs/co-newbiz-template-docs` (not committed) | Both changelogs and `docs/specs/registry.json`. It also edits the co-newbiz READMEs, which this design does not change | Merge it first |
| Branch `design/local-edit-template-port` (proposed) | No shared source file. Both edit the changelogs and `VERSION_MANIFEST.md`, and both need a co-newbiz upgrade | Merge one at a time. Do one co-newbiz upgrade for both. Its co-newbiz steps need the two new blockers in §7 |
| Branch `docs/co-newbiz-ai-assessment` (not committed) | None. It edits the co-newbiz AI assessment file | None |
| PR 2754 (co-workspace) | `CHANGELOG.md`, `docs/specs/registry.json` and the generated root skill graph | Regenerate the graph after whichever merges second |
| Auto-release PRs 2732 and 2751 | `templates/VERSION` and the changelogs | Do not bump the template version here. The skill version alone triggers delivery |

## 9. Order of work

1. The user approves this design.
2. One pull request makes all the changes in §5 and §6. The contract, the common files and the variant files must change together, or the validator fails. This is an exception to the rule that separates root and template changes.
3. Upgrade co-consult and co-hr, one pull request each.
4. Upgrade co-newbiz with the port work, after its blockers are resolved.
5. Other projects receive the skill at their next normal upgrade.

To undo the change, revert the pull request. A project that already upgraded keeps 2.0.0, because the engine never lowers a version.

## 10. Verification

**Done with the prototype** (scratch worktree, now removed):

- `validate-templates.ts`: 0 errors, the same as the base. `audit.ts`, `validate-variant-claims.ts` and `validate-skills.ts` pass.
- Root graph and all four scope graphs pass, also with the overrides.
- 31 related unit test files: 28 pass. The other three fail only on the two fixed counts and the dashboard files in §5.
- The co-newbiz skill graph test passes with the four `procedure_keys` and fails without them.
- Project audits pass for co-consult and co-hr after the upgrade. The co-newbiz audit fails in a clone before and after the upgrade, at the design-lint gate.

**Not done:** a new scaffold, the co-newbiz export, the full unit suite, CI, Windows, and a live session on each platform.

**Acceptance criteria**

- [ ] `git ls-files templates/co-* | grep org-readiness-assessment` returns nothing.
- [ ] The common skill and its five mirrors are identical.
- [ ] `validate-templates.ts`, `audit.ts` and `bun run test:unit` pass.
- [ ] A new co-consult, co-hr and co-newbiz project each contain the skill once, plus mirrors. The co-newbiz skill graph test passes.
- [ ] A second co-newbiz export does not create `skills/org-readiness-assessment/`.
- [ ] After each project upgrade, the skill is at 2.0.0 and the project audit gives the same result as before.
- [ ] Every row in §2.2 is present in the final skill.

## 11. Platform Impact

| Platform | Impact | Files affected |
|---|---|---|
| Claude Code | New common mirror; three variant mirrors removed | `.claude/skills/` |
| Antigravity (GEMINI.md) | Same. `GEMINI.md` does not change, because it does not name the skill | `.gemini/skills/`, `.agents/skills/` |
| Codex, Hermes | Same | `.codex/skills/`, `.hermes/skills/` |
| templates/common | New skill, record, registry row and schema edit | §5 |

The change contains no code, so Windows, macOS and Linux behave the same. There is no user interface.

## 12. Decisions for the user

- **Q1. Reach.** Should all 17 variants receive the skill (option A), or only the three (option B)? Recommendation: A. Option B needs new delivery code first.
- **Q2. Approval.** Do you approve one high-risk pull request that changes root and template files together, including a new co-newbiz export?
- **Q3. Projects.** Do you approve upgrade pull requests for co-consult and co-hr after the merge? co-newbiz waits for its blockers.

## 13. Out of scope

- co-consult and co-hr also share `stakeholder-alignment` and `consulting-report-writing`. They could be merged in the same way.
- The upgrade still removes procedure keys that the scaffold added to `k-law` and `meeting-facilitation`.
