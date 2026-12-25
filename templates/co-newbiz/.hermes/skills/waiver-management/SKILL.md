---
name: waiver-management
scope: co-newbiz
owner: compliance-officer
lifecycle:
  phase: draft
status: experimental
version: "1.1.3"
last_reviewed: 2026-12-24
prerequisites: none
description: >
  Implements the dd-waiver-review activity (S9) under the ADR-0036 mandatory-expiry waiver lifecycle: preparing a waiver request for a failed mandatory DD item, recording the waiver with its expiry, and tracking it to expiry or closure. Does not cover the six M&A mandatory validators, which have no waiver path (bf-01).
  Use when: "waiver", "waiver request", "exemption approval", "waiver expiry".
metadata:
  triggers:
    - waiver
    - waiver request
    - exemption approval
    - waiver expiry
  procedure_keys:
    - greenfield-dd
---

# waiver-management

## Context

Owned by `compliance-officer`. Referenced from: dd-waiver-review activity in `process/flow.spec.yaml` (S9); ADR-0036.

The owning procedure is authoritative for what happens and when; this skill carries only how to do the work and never restates procedure steps.

## When to Use

- This skill implements the dd-waiver-review activity (S9) under the ADR-0036 mandatory-expiry waiver lifecycle: preparing a waiver request for a failed mandatory DD item, recording the waiver with its expiry, and tracking it to expiry or closure.
- Trigger phrases: "waiver", "waiver request", "exemption approval", "waiver expiry".
- Does not cover the six M&A mandatory validators, which have no waiver path (bf-01).

## Execution Steps

1. Open the references named in Context. The owning procedure is authoritative for what happens and when; its steps are not restated here.
2. Apply the rules in "Gate-Integrity Rules (ADR-0186, neb-policy 2.11)" below.
3. Produce the result described in Output Format.
4. Apply Boundaries: hand the result over as a proposal and state what could not be verified.

## Output Format

waiver proposal with scope, rationale, expiry date and compensating control; the approval itself is recorded by a human.

## Gate-Integrity Rules (ADR-0186, neb-policy 2.11)

- A waiver request names an existing checklist item, is waiver-eligible, and states an expiry of at most 90 days from approval.
- The requester and the approver are different people; the approver holds `entity-ic-reviewer` (or `group-ic-reviewer` for group-level items). The approval time and identity come from the authenticated session, never from the request text.
- Mandatory items marked `na` need a reason and a second person's confirmation; prepare the reason and the evidence pointer, never the confirmation.

## Boundaries

- Output is a proposal; only a person records a decision, gate verdict or waiver.
- State explicitly what could not be verified; silence is never read as approval.
- Status stays `experimental` until the skill-existence bar (distinct trigger, owner, non-trivial artifact) is demonstrated.

## Related Skills

This skill names no companion skill.
