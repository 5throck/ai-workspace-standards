---
name: value-chain-driver-identification
scope: co-newbiz
owner: quant-methodologist
lifecycle:
  phase: production
status: active
version: "1.1.2"
last_reviewed: 2026-12-24
prerequisites: none
description: >
  Implements step 6.95 of `greenfield-fs` and the matching step of `brownfield-fs`: per-stage driver sensitivities from correlation and lead-lag analysis of value-chain series, replacing manual sensitivity entries. Does not estimate pass-through (value-chain-linkage-analysis).
  Use when: "value chain drivers", "driver analysis", "driver identification", "stage sensitivity".
metadata:
  procedure_keys:
    - greenfield-fs
    - brownfield-fs
  triggers:
    - value chain drivers
    - driver analysis
    - driver identification
    - stage sensitivity
---

# value-chain-driver-identification

## Context

Owned by `quant-methodologist`. Referenced from: `greenfield-fs` step 6.95; `brownfield-fs`.

The owning procedure is authoritative for what happens and when; this skill carries only how to do the work and never restates procedure steps.

## When to Use

- This skill implements step 6.95 of `greenfield-fs` and the matching step of `brownfield-fs`: per-stage driver sensitivities from correlation and lead-lag analysis of value-chain series, replacing manual sensitivity entries.
- Trigger phrases: "value chain drivers", "driver analysis", "driver identification", "stage sensitivity".
- Does not estimate pass-through (value-chain-linkage-analysis).

## Execution Steps

1. Open the references named in Context. The owning procedure is authoritative for what happens and when; its steps are not restated here.
2. Produce the result described in Output Format.
3. Apply Boundaries: hand the result over as a proposal and state what could not be verified.

## Output Format

`chain_node_sensitivity_set` with fit quality and confidence grade per driver; a weak fit is reported as such, never rounded up.

## Boundaries

- Output is a proposal; only a person records a decision, gate verdict or waiver.
- State explicitly what could not be verified; silence is never read as approval.

## Related Skills

- `value-chain-linkage-analysis` — estimates pass-through; this skill does not
