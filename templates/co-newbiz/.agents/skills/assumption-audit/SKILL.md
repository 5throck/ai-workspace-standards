---
lang: ko
lang_reason: proper-noun
name: assumption-audit
scope: co-newbiz
owner: risk-officer
lifecycle:
  phase: draft
status: experimental
version: "1.3.1"
last_reviewed: 2026-12-24
prerequisites: none
description: >
  Implements the synergy-red-team activity (S3): audits the assumption register behind a synergy score for optimism bias and reference-class (base-rate) deviation. Does not draft the assumptions and does not set the score.
  Use when: "assumption audit", "assumption review", "assumption register check", "optimism bias check", "risk materiality", "위험 물질성 검증", "가정 점검".
metadata:
  triggers:
    - assumption audit
    - assumption review
    - assumption register check
    - optimism bias check
    - risk materiality verification
    - 위험 물질성 검증
    - 가정 점검
  procedure_keys:
    - greenfield-screening
    - brownfield-screening
---

# assumption-audit

## Context

Owned by `risk-officer`. Referenced from: synergy-red-team activity in `process/flow.spec.yaml` (S3); the synergy-analysis it audits is led by `market-intelligence-agent` (synergy identification) with `financial-analyst` quantifying each line against the assumption register (owner decision D6' 2026-10-28, amending ADR-0187 D6).

The owning procedure is authoritative for what happens and when; this skill carries only how to do the work and never restates procedure steps.

## When to Use

- This skill implements the synergy-red-team activity (S3): audits the assumption register behind a synergy score for optimism bias and reference-class (base-rate) deviation.
- Trigger phrases: "assumption audit", "assumption review", "assumption register check", "optimism bias check", "risk materiality", "위험 물질성 검증", "가정 점검".
- Does not draft the assumptions and does not set the score.

## Execution Steps

1. Open the references named in Context. The owning procedure is authoritative for what happens and when; its steps are not restated here.
2. Apply the rules in "Risk materiality verification" below.
3. Produce the result described in Output Format.
4. Apply Boundaries: hand the result over as a proposal and state what could not be verified.

## Output Format

assumption audit finding listing each challenged assumption, the base rate compared, and the verdict class (verified / could not verify / needs judgement).

## Risk materiality verification

A risk category judged "not material" or "not applicable" needs the same evidence trail as a material finding. Record the search or source checked, its date, what was found (or that a real search returned nothing), and why the category does not move the case. A null result after a real search is a valid "not material"; no search is not. Check the categories the user's framing does not mention — they are the ones that go unsearched by default. Write each verdict in this case's own terms: never carry another engagement's findings, examples or vocabulary over as evidence (isolation rule), and treat national averages as context, not a substitute for location/asset-specific evidence. The 1–3 most material categories become the scenario drivers handed to `scenario-planning`.

## Boundaries

- Output is a proposal; only a person records a decision, gate verdict or waiver.
- State explicitly what could not be verified; silence is never read as approval.
- Status stays `experimental` until the skill-existence bar (distinct trigger, owner, non-trivial artifact) is demonstrated.

## Related Skills

- `scenario-planning` — receives the 1–3 most material risk categories as scenario drivers
