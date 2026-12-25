---
name: forward-industry-research
scope: co-newbiz
owner: market-intelligence-agent
lifecycle:
  phase: production
status: active
version: "1.2.1"
last_reviewed: 2026-12-24
prerequisites: none
description: >
  Implements step 3.5 of `greenfield-screening` and `brownfield-screening`: the forward and upstream industry research narrative (ADR-0066) covering where the industry is heading, drawn from industry profiles and external sources. Does not size the market (systematic-market-sizing).
  Use when: "industry research", "industry outlook", "sector research", "forward industry view".
metadata:
  procedure_keys:
    - greenfield-screening
    - brownfield-screening
  triggers:
    - industry research
    - industry outlook
    - sector research
    - forward industry view
---

# forward-industry-research

## Context

Owned by `market-intelligence-agent`. Referenced from: `greenfield-screening` and `brownfield-screening` (forward-industry-research step); ADR-0066.

The owning procedure is authoritative for what happens and when; this skill carries only how to do the work and never restates procedure steps.

## When to Use

- This skill implements step 3.5 of `greenfield-screening` and `brownfield-screening`: the forward and upstream industry research narrative (ADR-0066) covering where the industry is heading, drawn from industry profiles and external sources.
- Trigger phrases: "industry research", "industry outlook", "sector research", "forward industry view".
- Does not size the market (systematic-market-sizing).

## Execution Steps

1. Open the references named in Context. The owning procedure is authoritative for what happens and when; its steps are not restated here.
2. Apply the rules in "Evidence discipline (ADR-0235)" below.
3. Produce the result described in Output Format.
4. Apply Boundaries: hand the result over as a proposal and state what could not be verified.

## Output Format

`forward_industry_research` narrative with cited sources and unverified claims marked.

## Evidence discipline (ADR-0235)

- Use the S1 default evidence-acquisition outputs (publisher-series run, source ledger, supporting sources, comparability record) as primary external evidence where available; do not replace them with unsourced recollection.
- Every quantitative or directional claim carries a source URL/locator and as-of date; distinguish published/verified evidence from modeled or inferred statements; keep conflicts visible and mark unverified claims `[[needs_verification]]` for UI marker rendering.
- Treat another publisher's forecast as a comparison only after geography/scope/unit/period comparability is recorded; never average sources or present a forecast as a fact.
- If evidence is unavailable, state the gap and search limits explicitly; never fabricate a number or claim absence from a missing page.

## Boundaries

- Output is a proposal; only a person records a decision, gate verdict or waiver.
- State explicitly what could not be verified; silence is never read as approval.

## Related Skills

- `systematic-market-sizing` — sizes the market; this skill does not
