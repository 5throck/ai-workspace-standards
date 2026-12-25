---
name: target-costing-analysis
scope: co-newbiz
owner: quant-methodologist
lifecycle:
  phase: production
status: active
version: "1.1.2"
last_reviewed: 2026-12-24
prerequisites: none
description: >
  Implements step 6.96 of `greenfield-fs` and the matching step of `brownfield-fs`: allowable-cost derivation from a market-price candidate and the resulting cost gap for the business case. Does not extract web-search price evidence beyond the candidates handed in.
  Use when: "target costing", "allowable cost", "cost gap", "target cost".
metadata:
  procedure_keys:
    - greenfield-fs
    - brownfield-fs
  triggers:
    - target costing
    - allowable cost
    - cost gap
    - target cost
---

# target-costing-analysis

## Context

Owned by `quant-methodologist`. Referenced from: `greenfield-fs` step 6.96; `brownfield-fs`.

The owning procedure is authoritative for what happens and when; this skill carries only how to do the work and never restates procedure steps.

## When to Use

- This skill implements step 6.96 of `greenfield-fs` and the matching step of `brownfield-fs`: allowable-cost derivation from a market-price candidate and the resulting cost gap for the business case.
- Trigger phrases: "target costing", "allowable cost", "cost gap", "target cost".
- Does not extract web-search price evidence beyond the candidates handed in.

## Execution Steps

1. Open the references named in Context. The owning procedure is authoritative for what happens and when; its steps are not restated here.
2. Produce the result described in Output Format.
3. Apply Boundaries: hand the result over as a proposal and state what could not be verified.

## Output Format

`target_cost_gap` with price evidence (currency, unit, source) and the cost gap, as a proposal to the business case.

## Boundaries

- Output is a proposal; only a person records a decision, gate verdict or waiver.
- State explicitly what could not be verified; silence is never read as approval.

## Related Skills

- `value-chain-stage-financials` — per-node KPI rollup, which leaves target costs to this skill
