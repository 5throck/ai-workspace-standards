---
catalog-parity: skip  # variant-maintained fork — excluded from the root Variant-Exclusive catalog
name: company-intelligence
capability: newbiz-company-intelligence
scope: co-newbiz
owner: market-intelligence-agent
lifecycle:
  phase: production
status: active
version: "1.1.3"
last_reviewed: 2026-12-24
prerequisites: none
description: >
  Implements step 2 of `company-profile-analysis` and step 2 of `brownfield-target-identification`: external research on a company or a candidate target population (analyst reports, industry trends, public sources) producing the research pack and the target longlist. Does not cover financial statement analysis (historical-financial-analysis).
  Use when: "company research", "company profile", "corporate intelligence", "target longlist".
metadata:
  procedure_keys:
    - brownfield-target-identification
    - company-profile-analysis
  triggers:
    - company research
    - company profile
    - corporate intelligence
    - target longlist
---

# company-intelligence

## Context

Owned by `market-intelligence-agent`. Referenced from: `company-profile-analysis` step 2; `brownfield-target-identification` step 2.

The owning procedure is authoritative for what happens and when; this skill carries only how to do the work and never restates procedure steps.

## When to Use

- This skill implements step 2 of `company-profile-analysis` and step 2 of `brownfield-target-identification`: external research on a company or a candidate target population (analyst reports, industry trends, public sources) producing the research pack and the target longlist.
- Trigger phrases: "company research", "company profile", "corporate intelligence", "target longlist".
- Does not cover financial statement analysis (historical-financial-analysis).

## Execution Steps

1. Open the references named in Context. The owning procedure is authoritative for what happens and when; its steps are not restated here.
2. Produce the result described in Output Format.
3. Apply Boundaries: hand the result over as a proposal and state what could not be verified.

## Output Format

`company_profile_research_pack` and `target_longlist`, each with sources and evidence nature per item.

## Boundaries

- Output is a proposal; only a person records a decision, gate verdict or waiver.
- State explicitly what could not be verified; silence is never read as approval.

## Related Skills

- `historical-financial-analysis` — covers financial statement analysis
