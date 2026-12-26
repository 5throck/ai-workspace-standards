---
status: Accepted
date: 2026-10-05
author: pm
owner: PM
---

# ADR-0099: Template Migration Admission Policy

**Deciders**: pm (user-directed remediation, 2026-10-05 scoped review T-20261005-021)
**Amends**: ADR-0051 (co-abap Stable Promotion — correction, see Context)
**Amended**: 2026-10-07 (T-20261006-005 — Decision 1 ratification extended to co-deck, whose 74-day beta window predates the 3-month criterion)
**Amended**: 2026-11-30 (owner ruling) — co-export, co-hr, co-news and co-safety admitted as stable with the beta-duration and engagement criteria explicitly waived, not claimed; see docs/designs/2026-11-30-variant-graduations-design.md.
**Amended**: 2026-12-07 (Amendment 1, T-20261005-022) — `stable` gains an operational-readiness definition and a machine gate; admission and readiness are separated. See "Amendment 1" below and `docs/designs/2026-12-07-stable-operational-readiness-design.md`.
**Amended**: 2026-12-19 (Amendment 2) — readiness gains criterion R13 `ai-governance-audit`; beta→stable transitions on/after the implementation amendment date require a resolved AI governance & IT-audit assessment with amendment-date soak for pre-date stable templates. See "Amendment 2" below and `docs/designs/2026-12-19-ai-governance-and-audit-design.md`.

## Context

The 2026-10-05 scoped review of `co-consult`, `co-abap` and `co-develop` found all three stable variants were promoted with unfilled PROMOTION_CHECKLISTs (9/10 criteria "Pending", empty Review History) and no citable admission basis:

- **co-consult** entered `initial → stable` the day it was created (2026-06-03) with no ADR at all; its lifecycle record was created retroactively with no migration mention.
- **co-abap** migrated same-day (2026-08-15). ADR-0051 asserts "the promotion checklist criteria have been met" — the checklist shows the opposite — and cites a "variant lifecycle defined in CONSTITUTION.md" that does not exist (CONSTITUTION.md's Phase A/B/C model governs authoring, not status promotion).
- **co-develop** went `- → review → production` in 4 days (2026-06-09 → 2026-06-13); the record contains no beta phase and no promotion ADR.

The checklist criteria these promotions could not satisfy (minimum beta duration "3 months", "1 successful end-to-end engagement", "zero unresolved bugs") are generator boilerplate (`scripts/project-to-variant.ts`) that predates the engagement-tracking machinery (`beta-lifecycle` shipped 2026-07-11) and appears in seven variant checklists. The stricter beta-first admission convention arrived later (co-safety, 2026-08-26). No documented policy defines when a variant migrated from a proven project may enter directly at stable — the de-facto bar is `skills/project-to-variant`'s "tested in 2+ engagements and is stable", but no engagement attestation was ever recorded for these variants.

Leaving the records as-is is worse than either alternative: "stable v1.0.0" is the workspace's strongest contract claim (ADR-0026 Template Version Policy keys on it), and for these variants it currently rests on paperwork that asserts the opposite of its own content.

## Decision

1. **Migration fast-track admission is legitimate** and is the governing basis for the generation-1 migrated variants (co-consult, co-abap, co-develop; the same-day co-work/co-design promotions predate this ADR and may be ratified under it in a follow-up — extended 2026-10-07, T-20261006-005, to co-deck, whose 74-day beta window (2026-06-17 → 2026-08-30) fell below the 3-month criterion and is ratified in the same follow-up). A migrated variant may enter at stable when its source project was conversion-eligible per `skills/project-to-variant` (tested in 2+ engagements).

   **Extension scope (2026-10-07)**: the co-deck extension covers a second, distinct admission basis — a **beta-window shortfall waiver** (pre-ADR promotion, waiver + PM approval) — not migration fast-track: co-deck was created as a variant (docs/lifecycle/templates/co-deck.md, 2026-06-17), never migrated from a project, so §1's conversion-eligibility test does not apply to it. For such non-migrated ratifications the checklist marker may read **"N/A per ADR-0099 — ratified admission"**; the "migration fast-track" string remains reserved for true migrated cases.
2. **Attestation replaces criterion simulation.** For each ratified variant, the PROMOTION_CHECKLIST must: (a) state `Current Status: stable`, with the beta-window criteria that require engagement-tracking machinery — engagement (6), beta duration (8), user feedback (10) — marked **"N/A per ADR-0099 — migration fast-track"** rather than "Pending"; criteria that can be verified directly (e.g. bug count) are checked with evidence; (b) have the remaining criteria verified against review evidence; (c) carry a Review History row recording the ratification (date, basis = this ADR, reviewer). Checklists must not claim beta gates were "met" when they were waived.
3. **Correction to ADR-0051**: its statements that "the promotion checklist criteria have been met" and that the lifecycle is "defined in CONSTITUTION.md" are incorrect and are superseded by this ADR — co-abap's admission basis is migration fast-track under this policy, not a constitution-defined beta gate. ADR-0051 otherwise stands.
4. **Vocabulary mapping (SSOT)**: `variant.json status: "stable"` ≡ lifecycle-record phase `production` ≡ checklist `stable`. `beta` ≡ `review` (pre-production). Documented in `docs/lifecycle/README.md`.
5. **New (non-migrated) variants follow the beta-first path** (co-safety convention, ADR-0086 for per-asset promotion). This ADR does not weaken that path.
6. **Machine enforcement** is tracked as validator-hardening (T-20261005-022): `status: stable` with any unwaived "Pending" promotion criterion, or a same-day/short-window promotion without an ADR-0099 attestation row, is a finding.

## Consequences

- The three variants' stable status becomes procedurally honest: waived criteria are explicitly waived, not silently unfilled. Template Version Policy (ADR-0026) applies to them unchanged.
- Reconciliation work lands in the same remediation wave (T-20261005-021): checklist rewrites in co-consult/co-abap/co-develop and the vocabulary paragraph in `docs/lifecycle/README.md`.
- Future migrated variants inherit a documented admission path instead of repeating the silent bypass; post-promotion material changes should still bump `variant.json` version (co-develop's 120 unversioned commits are the counter-example).

## Amendment 1 (2026-12-07) — Stable operational readiness

**Deciders**: pm (T-20261005-022); design `docs/designs/2026-12-07-stable-operational-readiness-design.md`.

### Context

Decision 6 deferred machine enforcement to T-20261005-022 and defined the finding only in admission
terms (unwaived "Pending" criteria, missing attestation). That left the *other* question undefined:
can the template be used to run a project today? A variant could be honestly admitted and still be
unusable — unresolvable manifests, unfinished delivered docs, missing country profiles, an upgrade
that refuses, or (since ADR-0092) a shipped web app with no runbook, backup policy or restore test.

### Decision

1. **`status: "stable"` means operational readiness.** A stable template is one that can be
   instantiated and operated today. It is not only a statement about how the variant was admitted.
2. **The readiness checklist is the enforcement.** `scripts/validate-variant-readiness.ts`
   (v2.0.0) evaluates the criteria — R1–R11 (targetability, template validity, variant claims,
   upgrade readiness, delivery completeness, skill/agent registration, instantiation + test
   baseline, docs completeness, external deps, country profiles, admission attestation) — plus a
   conditional service-bearing section S1–S8 when the template ships a runnable app. `--record`
   writes `docs/lifecycle/readiness/<variant>.json`; `--all` covers every template and reports
   `beta` variants without gating them.
3. **The transition is gated.** `validate-templates.ts` `RDG-01` fails a `status: stable` variant
   whose report has a FAIL, whose report predates the stable transition, or whose transition on/after
   2026-12-07 has no report. `skills/promote-variant` Step 7.5 mandates
   `bun scripts/validate-variant-readiness.ts --variant <v> --deep --require-ready --record` before
   the status flip. `docs/lifecycle/README.md` states the vocabulary consequence.
4. **Admission ≠ readiness.** Decision 1–5 (migration fast-track, beta-window waivers) determine
   whether a variant *may* become stable. This amendment determines whether it *is* ready. A ratified
   migration or waiver still has to pass the readiness report; R11 only checks that the admission
   attestation is recorded and that waived criteria are not claimed as met. Neither substitutes for
   the other.
5. **The twelve existing stable variants** (co-abap, co-consult, co-deck, co-design, co-develop,
   co-export, co-game, co-hr, co-news, co-safety, co-security, co-work) were promoted before this
   amendment, so they are grandfathered: a missing report is a WARN, not a FAIL. A follow-up audit
   records their reports and adjudicates the FAILs the new criteria surface — that audit is a
   separate task and may require remediation work in the affected templates.
6. **The workspace's own service** (`services/*`, ADR-0092) is evaluated by the same script
   (`--workspace-service`, W1–W8) and reported by the root audit chain. It is report-only at the
   root until the service reaches 0 FAIL; the promotion condition is stated in the design. This
   section is a workspace-integrity report, not a template criterion.
7. **Decision 6 is superseded in mechanism** (its intent stands): machine enforcement is no longer
   a pending ticket; it is RDG-01 plus the readiness report.
8. **A template-less declared variant is not a defect of the template gate.** Where
   `Projects/<name>/template-version.txt` declares a variant for which `templates/<variant>` does not
   exist (today: co-newbiz, T-20261207-022), the readiness evaluator reports a distinct
   `not-a-template` SKIP verdict naming the ticket, and the workspace-integrity finding is reported
   separately. It never reads as `variant-json-missing` and never gates.

### Consequences

- A green `validate-templates` on a stable variant now means the readiness evidence was recorded and
  passed, not only that the file layout is consistent.
- A beta → stable flip without a report (on/after 2026-12-07) fails the audit chain; a stale or
  failing report fails it too.
- A stable service-bearing template must carry its security, CI/CD, backup/restore, user-manual,
  runbook, observability, web-quality and licensing evidence, or an explicit declaration where a
  check cannot be inferred.
- The follow-up audit is the first consumer; it will report which of the twelve stable variants are
  NOT-READY today. This amendment does not retroactively unset their status.

## Amendment 2 (2026-12-19) — AI governance & IT audit readiness (R13)

**Deciders**: owner request 2026-12-19; design `docs/designs/2026-12-19-ai-governance-and-audit-design.md`.

### Decision

1. **R13 `ai-governance-audit` joins the readiness gate.** `scripts/validate-variant-readiness.ts` evaluates
   `templates/<variant>/docs/ai-governance/assessment.json` against the schema SSOT and requires all seven
   legal/regulatory domains and four IT-audit controls to be resolved (`reviewed` with evidence or
   `not_applicable` with rationale; template-scope runtime/data obligations may be `delegated_to_project`);
   no `open` rows; high-risk triggers require human/counsel `legal_review` with an opaque reference; and
   `PROMOTION_CHECKLIST.md` carries the AI Governance & IT Audit readiness row.
2. **Posture and soak.** Stable transitions on/after the implementation amendment date FAIL when R13 fails.
   Stable templates promoted before that date report R13 as WARN soak (not `counts.fail`), matching R12.
   `--require-ready` applies R13 to beta promotion intent immediately. Post-promotion staleness is a
   periodic-audit finding, never a retroactive R13 FAIL on an already-recorded readiness report.
3. **Periodic inspection.** `scripts/ai-governance-audit.ts` audits workspace, templates, and fleet
   (fleet through `scripts/lib/fleet.ts`; explicit SKIP when `Projects/` is absent in hosted CI). Hosted
   weekly health check covers workspace/templates; local weekly runner/procedure covers fleet. Phase 1 is
   baseline report mode; Phase 2 (`--mode enforce`) requires an explicit owner decision record.
4. **Human legal boundary.** Assessments record review evidence; they are not legal advice. High-risk
   designs require human/counsel review recorded by opaque reference; confidential legal material is
   never committed.

### Consequences

- A beta→stable promotion cannot claim readiness without a complete AI governance and IT-audit assessment.
- Existing stable templates remain valid; their gaps surface as R13 WARN soak and periodic baseline WARNs
  until backfilled by owner/PM decision.
- The workspace, templates, and fleet share one standard (`docs/standards/ai-governance-and-audit-standard.md`)
  and one schema SSOT (`assessment.schema.json`), avoiding 16 divergent copies.

## Amendment 3 (2026-12-26) — delegation of legal rows, and what the promotion check verifies

**Deciders**: user rulings 2026-12-26 (DEC-20261226-02); design
`docs/designs/2026-12-26-ai-governance-legal-delegation-design.md`.

### Decision

1. **What R13 verifies.** The promotion check verifies that the relevant laws and regulations are reflected in the template so that the adopting individual or organization can review them. It does not certify compliance and is not legal advice.
2. **A template delegates use. It does not delegate its own behaviour.** All seven `legal_domains` rows and
   `data_governance`, `audit_logging_traceability` and `model_reliability_validation` may be
   `delegated_to_project` at template scope. `access_control_hitl` may not (schema `nonDelegableRows`). This
   replaces the "runtime/data obligations" limit in Amendment 2, item 1.
3. **A delegated row is a dated decision.** It requires `owner`, `reviewed_at` (freshness limits apply) and a
   rationale. A delegated legal row also requires structured `obligations`: for every declared jurisdiction
   the law or regulation, what the adopter must check, and whether the name was verified. Missing or
   placeholder content fails. Workspace and project scope may not delegate. High-risk triggers still require
   `legal_review`; `open` still blocks R13.
4. **Carry-over.** The project seed lists each delegated obligation as an `open` row with the template's text
   and named laws, with the template's triggers and derived tier. Existing project assessments are not changed.
5. **Reporting.** R13 and the periodic audit name delegated rows and count them apart from reviewed rows.

### Risk

Delegation assesses nothing. R13 can pass although no legal review was done; it checks that laws are named,
not that the list is right or complete; the adopter may not act, and no project-side gate checks that it did.
The record does not decide legal liability. Delegation closes no known defect of a shipped template.

