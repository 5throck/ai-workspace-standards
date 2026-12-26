# AI Governance: Delegation of Legal Rows to the Adopting Project

- **Status**: accepted (DEC-20261226-04)
- **Date**: 2026-12-26
- **Follows**: `docs/designs/2026-12-19-ai-governance-and-audit-design.md`; ADR-0099 Amendment 2
- **Risk**: high. The change touches more than three template files.
- **User decision (2026-12-26)**: a template may delegate `legal_domains` rows to the adopting individual
  or company. The rule is common to all templates. Reason: the adopter decides how a template is used.

- **Second user ruling (2026-12-26)**: the promotion check verifies that the relevant laws and regulations
  are properly reflected so that the adopting individual or organization can review them (section 2a).

## Summary

A template will be able to mark any of the seven legal rows `delegated_to_project`. One control,
`access_control_hitl`, stays with the template, because it describes what the shipped template does.
New projects will receive each delegated obligation as an `open` row with its text. Today they receive
a blank file. The 16 other templates need no change.

## Context

Evidence is from main at `92fff7661` and from the 17 projects in `Projects/co-*` (read only).

| # | Fact | Source |
|---|------|--------|
| 1 | Only `it_audit_controls` rows can be delegated, and only at template scope | schema `x-ai-governance.delegableGroups`; `checkGroup` in `scripts/lib/ai-governance.ts` |
| 2 | Within that group, all four rows can be delegated, including `access_control_hitl` | same |
| 3 | The 16 other templates have no `open` row. Each delegates the same three rows and keeps `access_control_hitl` as `reviewed` | survey of `templates/co-*/docs/ai-governance/assessment.json` |
| 4 | All 48 delegated rows already have an `owner` and a `reviewed_at`. The validator does not require them | survey |
| 5 | On main, all 11 co-newbiz rows are `open`. The hosted weekly audit runs in enforce mode, so it fails on these rows | `ai-governance-audit.ts`; `weekly-health-check.yml` |
| 6 | A project never receives the template's assessment. It receives a common seed: tier `low`, no triggers, 11 `open` rows, no text | `assessment.template.json`; `new-project.ts` §5.2b; AI GOVERNANCE SEED in `upgrade-project.ts` |
| 7 | An upgrade never changes an existing project assessment | AI GOVERNANCE SEED (add if missing) |
| 8 | 16 of the 17 projects have a complete assessment with no delegated row. One project has no assessment file | survey |
| 9 | No script delivered to a project checks the project's assessment. Only the workspace's fleet audit does | search of `templates/common/scripts` |
| 10 | R13 reports "11/11 rows resolved". It counts a delegated row the same as a reviewed row | `evaluateR13` |

Fact 6 is the main gap. A template can delegate an obligation today, but the adopter never sees it.

## Governance risk

Delegation does not assess anything. If all seven legal rows are delegated, R13 can pass although nobody
has done a legal review. The obligation moves to an adopter who may not act on it, and outside this
workspace no gate checks that they did (fact 9). A delegation record also does not decide who is liable
in law. This design makes the transfer visible. It does not remove the risk.

## Decision

### 1. What a template may delegate

**Rule: a template delegates use. It does not delegate its own behaviour.**

Ask one question for each row: can the adopter change the answer without changing the shipped files?

- **Yes**: the row is about use, and the template may delegate it. Examples: the legal basis for
  personal data, worker consultation, sector permits, log retention.
- **No**: the row is about the template, and the template must assess it. Examples: default agent
  permissions and human-approval controls.

| Row | Delegable today | Proposed |
|-----|-----------------|----------|
| All seven `legal_domains` rows | No | **Yes** |
| `data_governance`, `audit_logging_traceability`, `model_reliability_validation` | Yes | Yes |
| `access_control_hitl` | Yes | **No** |

Some legal rows contain both parts. For example, `ai_basic_act` covers human oversight and also
high-impact use. The template delegates the row, and `access_control_hitl` holds the oversight control.

**Delegation closes no known defect.** If a review finds a defect in the shipped template, the defect
stays open in a ticket or a private record. The rationale must not present the defect as the adopter's task.

### 2. What a delegated row must contain

| Field | Rule |
|-------|------|
| `delegated_to` | `"project"` (unchanged) |
| `rationale` | Required (unchanged). It names what the adopter must do. It must make sense to an adopter, because the seed copies it |
| `owner`, `reviewed_at` | **New: required.** A named person makes a dated decision to delegate. The existing freshness limits apply |

The new requirement applies to every delegated row. Fact 4 shows that it breaks no template.

Unchanged rules:

- Workspace and project scope cannot use `delegated_to_project`. A project is the last holder.
- A high-risk trigger still requires `legal_review` at template scope. Delegated rows do not remove it.
- `open` still blocks R13.

### 2a. What R13 verifies (added after the second ruling)

R13 checks that the law reaches the adopter. A free rationale does not show that. A delegated **legal** row
must therefore carry `obligations`, with at least one entry for each declared jurisdiction:
`jurisdiction`, `instrument` (name of the law, 4-200 characters), `adopter_check` (20-400 characters),
`verification` (`verified` or `unverified`) and `source` (required when verified). A missing list, a missing
jurisdiction or placeholder text fails (`missing-obligations`, `placeholder-obligation`). IT-audit rows do
not need the field. The seed copies it. An unverified name passes, but R13 counts it. The check does not
prove that the list is right or complete, and the list is not legal advice.

For the 16 other templates R13 reports no change in result: they delegate no legal row, so the report shows
0 legal references, and their `reviewed` and `not_applicable` legal rows are not checked for named laws.

### 3. Schema and validator

Both schema copies change together and stay byte-identical. `schema_version` stays 1, because every
existing assessment stays valid.

```json
"delegableGroups": ["legal_domains", "it_audit_controls"],
"nonDelegableRows": ["access_control_hitl"]
```

`scripts/lib/ai-governance.ts` changes (and its common mirror):

- `schemaFromObject` reads `nonDelegableRows`. The default is an empty list. The default for a missing
  `delegableGroups` stays `["it_audit_controls"]`.
- `checkGroup` refuses a delegated row that is in `nonDelegableRows`. The code is
  `delegated-not-allowed`, and the message says that the row describes the template's own behaviour.
- `checkGroup` checks `owner`, `reviewed_at` and freshness on delegated rows.
- The summary gains `delegatedRows`. `resolvedRows` keeps its meaning, so consumers do not break.

### 4. Audit and R13

The pass and fail logic changes only through the validator. The reports must stop hiding delegation:

- **R13** text becomes, for example: `11/11 rows resolved (5 reviewed, 0 not applicable, 6 delegated to
  the project: labor_law, privacy, ...)`.
- **`ai-governance-audit.ts`** adds a "Delegated to the adopting project" table to its report, and a
  matching JSON field. It adds no finding, so counts and exit codes do not change.
- **Project scope** stays strict. The fleet audit still fails on an `open` project row in enforce mode.

### 5. Carry-over to the adopting project

`renderAssessmentSeed` gains one optional input: the variant's template assessment. Both
`new-project.ts` and `upgrade-project.ts` pass it. `adopt-project.ts` runs the upgrade, so it is covered.

| Seed field | Value |
|------------|-------|
| Delegated row | `status: "open"`, empty owner, `rationale: "Delegated by template <name>: <template rationale>"` |
| Any other row | `status: "open"` and no text, as today. The project must still assess it |
| `risk_triggers` | The template's triggers. The project runs the same features. The adopter adds its own |
| `risk_tier` | Derived from those triggers |
| `legal_review.required` | `true` if the derived tier is high, otherwise `false` |

- The seed does not copy evidence, owner or dates. Those would look like a review by the adopter.
- If the variant assessment is missing or cannot be parsed, the script prints a warning and writes
  today's blank seed.
- The template assessment stays `TEMPLATE_ONLY`. The scripts read it from the template source.
- `new-project.ts` prints the number of delegated obligations and the file path.

**Existing projects.** The upgrade does not change an existing assessment (fact 7). It prints a notice for
each delegated row that is `open` or missing in the project. The notice changes no file and no exit code.
The 16 complete projects get no notice. The project without a file gets the new seed.

**What the adopter must then assess.** All 11 rows, with evidence or a written `not_applicable` reason.
The adopter must also confirm the jurisdictions, and add triggers for its own use. A high trigger raises
the tier and requires human legal review.

The README disclaimer (`2026-12-26-project-disclaimer-delivery-design.md`, proposed separately) states
the general responsibility. This file lists the specific obligations. Neither depends on the other.

### 6. ADR

No new ADR. ADR-0099 Amendment 2 defines R13 and says which rows a template may delegate. This change
needs **ADR-0099 Amendment 3**, with the rule in section 1, the risk statement and the seed carry-over.
A decision record (`DEC-YYYYMMDD-NN`) records the user's ruling, as DEC-20261219-01 did for phase 2.

## Effect on the 16 other templates

No forced change. All 16 pass under the new rules without an edit (facts 3 and 4). They may keep their
legal rows as `reviewed`. An owner may delegate a row at its next review. Do not convert rows in bulk,
because that would replace a completed review with a transfer.

New projects from these templates get better seeds at once: three delegated texts, the
`agent_tool_side_effects` trigger, and tier `medium` in place of `low`.

## co-newbiz redraft

This replaces the uncommitted draft in the `conewbiz-assessment` worktree. Delegated rationales must
contain no "UNSIGNED" text, because the seed copies them. `owner` is `pm`, `reviewed_at` is the date
of approval, and evidence includes a `ref` to the decision record.

| Row | New status | Rationale or remaining work |
|-----|------------|-----------------------------|
| `labor_law` | delegated (user) | HR due diligence, compensation and people-transfer features are decision support. The adopting project must complete labor-law review for its jurisdiction, including worker consultation and any monitoring or evaluation use. |
| `privacy` | delegated (user) | The template ships access, minimization and retention tools. The adopting project must set the processing basis, notices, retention periods, cross-border transfer basis and, where required, an impact assessment. |
| `industry_specific` | delegated (user) | Industry and region profiles are reference inputs and grant no approval. The adopting project must identify and clear the sector approvals and safety rules of each case. |
| `audit_logging_traceability` | delegated (user) | The template ships an append-only audit log and a verifier. The adopting project must configure its keys, keep an external digest, set retention and review the logs. |
| `data_governance` | delegated (already in the draft) | Keep the draft text without "UNSIGNED proposal". |
| `model_reliability_validation` | delegated (already in the draft) | Keep the draft text without "UNSIGNED proposal". |
| `ai_basic_act` | **user decision 2** | Recommended: delegate. The adopter decides whether its use is high-impact. The human-approval control stays in `access_control_hitl`. |
| `network_financial` | **user decision 2** | Recommended: delegate. The adopter selects the provider and the data that may leave. |
| `fair_trade_labeling` | **user decision 2** | Recommended: delegate. The adopter decides what it publishes. |
| `ip_unfair_competition` | open | Recommended: finish the review. The licence of shipped code, dependencies and seed data is a fact about the template. |
| `access_control_hitl` | open | Not delegable. Verification pending; see private record. |

Other edits in the same change:

- `notes`: remove the sentence that says legal rows cannot be delegated. Say which rows are delegated.
- Keep the four declared triggers and tier `medium`. Keep the note about `credit_or_financial_decision`:
  an adopter that uses outputs that way must declare it, which makes its tier high.
- **Public repository**: the current draft describes unfinished control checks in detail. Replace that
  text with "verification pending; see private record" before any commit.
- `PROMOTION_CHECKLIST.md` row 11: update the row counts. The status stays Pending.

R13 and the weekly audit still fail for co-newbiz until the last two rows are resolved. The number of
failing rows falls from 11 to 2, or to 5 if the user does not delegate the decision 2 rows. This is the
intended result. Delegation must not promote co-newbiz by itself.

## Files to change

| File | Action | PR |
|------|--------|----|
| `docs/standards/ai-governance-and-audit-standard.md` | §3 delegable column or note; §5 delegation rules and seed; §6 report text; version 1.2.0 | 1 |
| `templates/common/docs/standards/ai-governance-and-audit-standard.md` | Same body. The audit requires the L0 text as an exact prefix | 1 |
| `docs/standards/ai-governance/assessment.schema.json` and the common copy | Section 3 | 1 |
| `scripts/lib/ai-governance.ts` and the common mirror | Sections 2, 3 and 5 | 1 |
| `scripts/ai-governance-audit.ts` | Delegation table | 1 |
| `scripts/validate-variant-readiness.ts` and the common mirror | R13 text | 1 |
| `docs/adr/0099-template-migration-admission-policy.md`; new decision record | Amendment 3; ruling | 1 |
| `docs/constitution/08-coding-guidelines.md` §8.21; `docs/governance/variant-lifecycle.md`; `docs/templates/PROMOTION_CHECKLIST-template.md`; `promote-variant` skill and all mirrors | Restate the rule in the same words | 1 |
| `templates/common/docs/context.md` | One sentence: the project seed lists delegated obligations | 1 |
| `tests/unit/ai-governance.test.ts`, `ai-governance-audit.test.ts` | One existing assertion expects a delegated legal row to fail. Reverse it, and add the cases below | 1 |
| `scripts/new-project.ts`, `scripts/upgrade-project.ts`, `tests/unit/upgrade-ai-governance-seed.test.ts` | Pass the variant assessment; notice | 2 |
| `templates/co-newbiz/docs/ai-governance/assessment.json`, `PROMOTION_CHECKLIST.md` | Redraft | 3 |

Merge in order. PR 1 mixes root and common files because the parity checks fail if they are split.
PR 3 needs PR 1. Do not merge PR 3 before PR 2, or new co-newbiz projects get blank delegated rows.
Script versions, `SCRIPTS.md` and lifecycle records follow the normal rules.

## Trade-offs considered

| Option | For | Against | Decision |
|--------|-----|---------|----------|
| A. All 11 rows delegable | Simplest. One line in the schema | A template could delegate every row and pass R13 with nothing assessed | Rejected |
| B. Legal rows delegable, `access_control_hitl` locked | Follows the user's reason. No template needs an edit | Tighter than today for one control | **Chosen** |
| C. Split each legal row into a template part and a use part | Most precise | New schema version, and a rewrite of every assessment | Rejected |
| D. Lock `ip_unfair_competition` too | Shipped licences are a template fact | Conflicts with the user's ruling on legal rows. A review recommendation is enough | Rejected; see decision 2 |
| E. Deliver a separate `delegated-obligations.md` to each project | Easier to read; reaches existing projects | A new delivered file and policy. The `open` rows already hold the text | Rejected |
| F. Add an assessment check to each project's own audit | Closes fact 9 | Changes the gates of every project. The user did not ask for it | Not included |

## Platform Impact

| Platform | Impact | Files |
|----------|--------|-------|
| Claude Code | `promote-variant` skill text only | `.claude/skills/promote-variant/SKILL.md` |
| Antigravity / Gemini | Same skill text. No change to `GEMINI.md`, because it does not state the delegation rule | `.gemini/` and `.agents/` skill mirrors |
| Codex, Hermes | Same skill text | `.codex/` and `.hermes/` skill mirrors |
| templates/common | Schema, standard, library and validator mirrors, context sentence, skill mirrors | See the file table |

Windows and Unix behave the same. All logic is Bun TypeScript with relative paths.

**Accessibility**: no user interface changes. Script output uses text labels, not color alone.

## Acceptance criteria

- [ ] A template assessment with all seven legal rows delegated passes, if each row has an owner, date and rationale.
- [ ] A delegated row without an owner or a valid date fails. A stale one is reported as stale.
- [ ] A delegated `access_control_hitl` row fails at template scope.
- [ ] A delegated row at workspace or project scope fails.
- [ ] A template with a high trigger fails without `legal_review`, even if all legal rows are delegated.
- [ ] The enforce audit of the 16 other templates and the workspace has no finding, with no edit to their files.
- [ ] R13 and the audit report name the delegated rows and count them separately.
- [ ] A new project's delegated rows are `open` and carry the template's text. Its tier matches its triggers.
- [ ] A missing or invalid variant assessment gives a warning and the blank seed.
- [ ] An upgrade leaves an existing assessment byte-identical.
- [ ] Both schema copies are byte-identical, and the standard parity check passes.
- [ ] Recorded readiness reports are still accepted after the validator version changes, or are recorded again.
- [ ] The co-newbiz assessment contains no "UNSIGNED" text in delegated rows and no detail of open control gaps.

## Decisions for the user

1. **Lock `access_control_hitl`?** Recommended: yes. Every template must assess its own permissions and
   human-approval controls. If no, a template can pass R13 with all 11 rows delegated.
2. **co-newbiz: delegate three more rows?** Recommended: delegate `ai_basic_act`, `network_financial` and
   `fair_trade_labeling`, and finish the review of `ip_unfair_competition`. The user has not yet ruled on
   these four rows.
3. **Carry triggers and tier into new projects?** Recommended: yes. New projects then start at the
   template's tier, which is `medium` for all 17 templates. If no, they start at `low` although they run
   the same features.
