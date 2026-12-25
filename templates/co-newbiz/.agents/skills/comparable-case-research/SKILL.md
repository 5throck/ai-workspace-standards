---
lang: ko
lang_reason: proper-noun
name: comparable-case-research
scope: co-newbiz
lifecycle:
  phase: production
status: active
version: "1.0.1"
last_reviewed: 2026-12-24
description: >
  Researches location- and asset-keyed comparable cases and precedent transactions to establish base rates for a new-business or investment opportunity. Records units, dates, structuring constraints and outcomes; presents conflicting sources as ranges rather than silently choosing one; extracts why comparables failed or underperformed as candidate risks.
  Use when: "comparable case research", "comparative cases", "precedent research", "base rate research", "comparable transactions", "유사사례 조사", "선례 조사", "비교 사례".
owner: market-intelligence-agent
prerequisites: none
metadata:
  type: domain
  triggers:
    - comparable case research
    - comparative cases
    - precedent research
    - base rate research
    - comparable transactions
    - 유사사례 조사
    - 선례 조사
    - 비교 사례
  procedure_keys:
    - greenfield-screening
    - brownfield-screening
    - greenfield-fs
    - brownfield-fs
  related_skills:
    - competitive-intelligence
    - company-intelligence
    - research-analysis
    - financial-statement-analysis
relates_to:
  - skill: research-analysis
    type: composes_with
  - skill: competitive-intelligence
    type: composes_with
  - skill: company-intelligence
    type: composes_with
  - skill: financial-statement-analysis
    type: composes_with
  - skill: stage-gate-governance
    type: composes_with
---

# comparable-case-research

## Context

Owned by `market-intelligence-agent`. Use this skill when a review needs a base rate or precedent for a specific site, asset class, market or transaction shape — before a growth, margin, cost, occupancy, utilization or delay assumption is treated as plausible.

## When to Use

- A new market-entry, site, asset-investment or acquisition case needs a base rate rather than an unsupported prior.
- A bid/tender or recurring program has prior rounds to compare (volume offered/awarded, winning prices vs cap, cancellations, rule changes).
- A model assumption (growth, margin, capex per unit, occupancy, adoption speed, delay) needs a source-backed benchmark range.
- The user or an upstream skill asks whether a comparable has worked in this exact market, asset type or business model.

## Execution Steps

1. **Lock the comparison frame** from the opportunity definition: exact site/province/city (check recent administrative renames or boundary changes), asset type and variants, market geography, time window, currency/unit basis and the decision being compared. A comparable outside this frame is context, not a base rate.
2. **Search on three axes**:
   - (a) same asset type and same site/province or zone;
   - (b) same asset type in a comparable market;
   - (c) same or similar investor/operator entering this market in an adjacent sector.
   For recurring programs, cover each prior round; for one-offs, cover named comparable transactions or projects.
3. **Capture each comparable in a structured row**: name/year/location, asset and variant, capacity/scale, currency and unit, headline economics (price, yield, capex per unit, occupancy, utilization, margin), observed date, source URL/document ID, confidence, structuring constraints met (minimum scale, contract length, partner type, lease structure) and realized outcome. Normalize units only after confirming the source's original unit (area vs volume, monthly vs annual, gross vs net, currency, real vs nominal).
4. **Report conflicts as ranges**: when sources disagree materially (for example occupancy differing by 20+ points), show each value with its source and explain the likely cause (stock definition, quarter, methodology, geography) instead of silently choosing one. Treat national averages as context, never as a substitute for site- or asset-specific evidence.
5. **Extract the base rate**: summarize the distribution (median and range, plus sample count) for the assumption relevant to the case — growth, margin, capex per unit, utilization/occupancy, ramp-up or delay. State sample limitations and do not present a single comparable as the base rate.
6. **Mine failure/underperformance causes**: record why comparable projects or transactions failed, stalled or underperformed. Treat each cause as a candidate risk for `assumption-audit` and `scenario-planning`; hand the material ones forward as risk-category inputs.
7. **Isolation and handoff**: write findings in this case's own terms; never cite another engagement's findings or vocabulary as evidence. Deliver the comparable table, base-rate summary, conflicting-source notes and candidate-risk list to the owning stage/agent. No gate verdict, scenario adoption or investment decision is recorded here.

## Output Format

- Comparable-case table (one row per comparable; source, observed date, unit basis, economics/outcome, constraints).
- Base-rate summary for the assumption that matters (median/range/sample count, limitations).
- Conflicting-source range notes with the likely cause.
- Candidate-risk list for `assumption-audit` / `scenario-planning` with the source for each cause.
- Short note on what could not be verified and what remains context rather than a like-for-like comparable.

## Boundaries

- Output is decision support and evidence; only a person records a gate decision or investment verdict.
- Never fabricate a comparable, benchmark, yield or occupancy figure; a missing comparable is reported as missing.
- Do not borrow findings from another engagement as evidence for this case (isolation rule).
- Do not duplicate `competitive-intelligence`'s competitive-structure analysis or `financial-statement-analysis`'s accounting analysis; this skill supplies location/asset-keyed precedent and base-rate evidence.

## Related Skills

- `research-analysis` — composes with this skill
- `competitive-intelligence` — competitive-structure analysis; not duplicated here
- `company-intelligence` — composes with this skill
- `financial-statement-analysis` — accounting analysis; not duplicated here
- `stage-gate-governance` — composes with this skill
