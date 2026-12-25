---
name: deal-execution-playbook
scope: co-newbiz
owner: brownfield-agent
lifecycle:
  phase: production
status: active
version: "1.2.2"
last_reviewed: 2026-12-24
prerequisites: none
description: >
  Implements the route-strategy (S4) and deal-shape-evaluation (S7) activities: turning the selected route and deal shape into an execution sequence of counterparties, approvals and dependencies. Does not structure a JV (jv-structuring) or source partners (partner-sourcing-strategy).
  Use when: "deal execution", "closing steps", "execution playbook", "deal shape evaluation".
metadata:
  triggers:
    - deal execution
    - closing steps
    - execution playbook
    - deal shape evaluation
  procedure_keys:
    - brownfield-target-screening
---

# deal-execution-playbook

## Context

Owned by `brownfield-agent`. Referenced from: the route-strategy (S4) and deal-shape-evaluation (S7) activities in `process/flow.spec.yaml`; `deal-shape-chain`; `brownfield-target-screening` (step 3.5).

The owning procedure is authoritative for what happens and when; this skill carries only how to do the work and never restates procedure steps.

## When to Use

- This skill implements the route-strategy (S4) and deal-shape-evaluation (S7) activities: turning the selected route and deal shape into an execution sequence of counterparties, approvals and dependencies.
- Trigger phrases: "deal execution", "closing steps", "execution playbook", "deal shape evaluation".
- Does not structure a JV (jv-structuring) or source partners (partner-sourcing-strategy).

## Execution Steps

1. Open the references named in Context. The owning procedure is authoritative for what happens and when; its steps are not restated here.
2. Produce the result described in Output Format.
3. Apply Boundaries: hand the result over as a proposal and state what could not be verified.

## Output Format

deal execution outline listing steps, owners and dependencies, as a proposal for route decision materials.

## Boundaries

- Output is a proposal; only a person records a decision, gate verdict or waiver.
- State explicitly what could not be verified; silence is never read as approval.

## Related Skills

- `jv-structuring` — structures a JV; this skill does not
- `partner-sourcing-strategy` — sources partners; this skill does not
