---
name: group-level-review
scope: co-newbiz
owner: group-review-agent
lifecycle:
  phase: production
status: active
version: "1.1.2"
last_reviewed: 2026-12-24
prerequisites: none
description: >
  Implements the group-review activity (S11) of `group-investment-review`: ranks concurrent proposals for Group IC and screens portfolio overlap at group level, distinct from entity-level review. Does not cover portfolio-fit scoring (portfolio-fit-assessment) or affiliate transaction screens (intra-group-transaction-compliance).
  Use when: "group review", "group IC", "proposal ranking", "capital allocation priority".
metadata:
  triggers:
    - group review
    - group IC
    - proposal ranking
    - capital allocation priority
---

# group-level-review

## Context

Owned by `group-review-agent`. Referenced from: group-review activity in `process/flow.spec.yaml` (S11); `group-investment-review`.

The owning procedure is authoritative for what happens and when; this skill carries only how to do the work and never restates procedure steps.

## When to Use

- This skill implements the group-review activity (S11) of `group-investment-review`: ranks concurrent proposals for Group IC and screens portfolio overlap at group level, distinct from entity-level review.
- Trigger phrases: "group review", "group IC", "proposal ranking", "capital allocation priority".
- Does not cover portfolio-fit scoring (portfolio-fit-assessment) or affiliate transaction screens (intra-group-transaction-compliance).

## Execution Steps

1. Open the references named in Context. The owning procedure is authoritative for what happens and when; its steps are not restated here.
2. Produce the result described in Output Format.
3. Apply Boundaries: hand the result over as a proposal and state what could not be verified.

## Output Format

group review pack: ranked proposal list with the stated basis and overlap flags, as a proposal to Group IC.

## Boundaries

- Output is a proposal; only a person records a decision, gate verdict or waiver.
- State explicitly what could not be verified; silence is never read as approval.

## Related Skills

- `portfolio-fit-assessment` — covers portfolio-fit scoring
- `intra-group-transaction-compliance` — covers affiliate transaction screens
