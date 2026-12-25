---
name: legal-risk-register
scope: co-newbiz
owner: risk-officer
lifecycle:
  phase: production
status: active
version: "1.1.2"
last_reviewed: 2026-12-24
prerequisites: none
description: >
  Implements the risk-review activity (S11) for entity and group investment review: consolidates open legal findings from DD into a register with severity and mitigation status for the IC package. Does not perform legal due diligence (legal-due-diligence) or statute research (k-law).
  Use when: "legal risk register", "legal issues", "risk register", "IC legal risk summary".
metadata:
  triggers:
    - legal risk register
    - legal issues
    - risk register
    - IC legal risk summary
---

# legal-risk-register

## Context

Owned by `risk-officer`. Referenced from: risk-review activity in `process/flow.spec.yaml` (S11); `entity-ic-review` and `group-investment-review`.

The owning procedure is authoritative for what happens and when; this skill carries only how to do the work and never restates procedure steps.

## When to Use

- This skill implements the risk-review activity (S11) for entity and group investment review: consolidates open legal findings from DD into a register with severity and mitigation status for the IC package.
- Trigger phrases: "legal risk register", "legal issues", "risk register", "IC legal risk summary".
- Does not perform legal due diligence (legal-due-diligence) or statute research (k-law).

## Execution Steps

1. Open the references named in Context. The owning procedure is authoritative for what happens and when; its steps are not restated here.
2. Produce the result described in Output Format.
3. Apply Boundaries: hand the result over as a proposal and state what could not be verified.

## Output Format

legal risk register entries linked to `dd_finding` rows, each with severity, owner and mitigation status.

## Boundaries

- Output is a proposal; only a person records a decision, gate verdict or waiver.
- State explicitly what could not be verified; silence is never read as approval.

## Related Skills

- `legal-due-diligence` — performs legal due diligence; this skill does not
- `k-law` — statute research; this skill does not
