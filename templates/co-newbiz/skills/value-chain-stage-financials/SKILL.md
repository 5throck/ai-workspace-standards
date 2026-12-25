---
name: value-chain-stage-financials
scope: co-newbiz
owner: financial-analyst
lifecycle:
  phase: production
status: active
version: "1.1.2"
last_reviewed: 2026-12-24
prerequisites: none
description: >
  Implements step 6.9 of `greenfield-fs` and the matching step of `brownfield-fs`: the per-value-chain-node five-year KPI rollup (ADR-0066). Does not derive drivers (value-chain-driver-identification) or target costs (target-costing-analysis).
  Use when: "stage financials", "value chain economics", "segment financials", "chain stage rollup".
metadata:
  procedure_keys:
    - greenfield-fs
    - brownfield-fs
  triggers:
    - stage financials
    - value chain economics
    - segment financials
    - chain stage rollup
---

# value-chain-stage-financials

## Context

Owned by `financial-analyst`. Referenced from: `greenfield-fs` step 6.9; `brownfield-fs`; ADR-0066.

The owning procedure is authoritative for what happens and when; this skill carries only how to do the work and never restates procedure steps.

## When to Use

- This skill implements step 6.9 of `greenfield-fs` and the matching step of `brownfield-fs`: the per-value-chain-node five-year KPI rollup (ADR-0066).
- Trigger phrases: "stage financials", "value chain economics", "segment financials", "chain stage rollup".
- Does not derive drivers (value-chain-driver-identification) or target costs (target-costing-analysis).

## Execution Steps

1. Open the references named in Context. The owning procedure is authoritative for what happens and when; its steps are not restated here.
2. Produce the result described in Output Format.
3. Apply Boundaries: hand the result over as a proposal and state what could not be verified.

## Output Format

`chain_stage_financial_rollup` with per-node KPIs and the data confidence of each input.

## Boundaries

- Output is a proposal; only a person records a decision, gate verdict or waiver.
- State explicitly what could not be verified; silence is never read as approval.

## Related Skills

- `value-chain-driver-identification` — derives the drivers; this skill does not
- `target-costing-analysis` — derives target costs; this skill does not
