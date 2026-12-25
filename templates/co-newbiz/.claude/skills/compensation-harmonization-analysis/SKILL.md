---
name: compensation-harmonization-analysis
scope: co-newbiz
description: >
  Benchmarks employee compensation at job-family/grade level (`comp_benchmark`,
  k>=5 aggregate only — never individual rows) and models post-integration
  harmonization with an explicit upward bias in BOTH comparison directions
  (ADR-0027): whichever side is higher sets the floor for that job family/
  grade, because Korean labor law generally prevents lowering compensation
  post-integration regardless of direction. Never modeled as a savings line.

  Use when: "compensation harmonization", "comp benchmark", "upward bias",
  "post-merger pay equalization".
version: 1.1.0
last_reviewed: 2026-12-13
status: active
owner: hr-integration-agent
prerequisites: none
metadata:
  procedure_keys:
    - pmi-integration-execution
  type: domain
  triggers:
    - compensation harmonization
    - comp benchmark
    - upward bias
    - post-merger pay equalization
relates_to:
  - skill: stage-gate-governance
    type: follows
  - skill: pmi-planning
    type: composes_with
  - skill: management-incentive-review
    type: composes_with
  - skill: org-readiness-assessment
    type: composes_with

---

## Context

ADR-0027's verification rule is exact: both a target-higher input case and
an acquirer-higher input case must each raise the modeled labor cost — if
only one direction rises, the unfavorable-change-restriction logic is not
actually implemented, it's just an average with extra steps. This is not a
conservative-modeling preference; it reflects a real Korean labor-law
constraint (Korean Labor Standards Act §94, unfavorable-change-to-employment-rules
restrictions) that makes a naive average legally wrong, not merely imprecise.
`checklists/brownfield-feasibility-checklist.yaml`'s bf-05 states the same
rule: "never modeled as a savings line."

## When to Use

- Brown Field DD — always, per the mandatory checklist item ma-06
- Any post-acquisition integration where target and acquirer compensation
  levels differ across overlapping job families/grades

## Execution Steps

1. **Benchmark compensation at job-family/grade level** on both sides,
   aggregate only (`comp_benchmark`, k≥5 headcount **per side** per
   `neb-policy` boundary 6 — each side's population is its own reported
   aggregate, so a row carries `acquirer_headcount` and `target_headcount`,
   each `0` (side not modeled) or `≥ 5`; a small-cell side re-identifies
   individuals even without a name column). All median figures are annual
   salary (`연봉`, KRW/yr) — never monthly: `comp_benchmark.annual_cost_delta`
   is an annual figure only when its median inputs are annual, and a
   monthly-sourced median understates the harmonization cost 12×.
2. **Compare job-family-by-job-family, grade-by-grade** — not a single
   company-wide average, which would hide harmonization cost in
   over-represented families
3. **Apply the upward-bias rule in both directions**: where target > acquirer
   for a family/grade, target sets the floor; where acquirer > target, acquirer
   sets the floor — run both comparison directions and confirm the cost rises
   in each with both populations modeled, and with any legacy row re-entered
   first, per ADR-0027's verification requirement (ADR-0213)
4. **Compute the harmonization cost per side and summed** — `(floor − side
   median) × side headcount` for each of the acquirer and target populations,
   summed into one day-one-plus-ongoing labor-cost increase that feeds
   `org-readiness-assessment`'s integration-cost estimate directly rather than
   as a separate, disconnected line. Exactly one side's term is non-zero,
   because the floor is the higher median and nobody's pay goes down
   (`근로기준법` §94). A row that models only the acquiree population
   (`acquirer_headcount` 0) is the documented special case, not the default.
5. **Never present this as savings** — a scenario where harmonization
   nets to a cost decrease indicates a modeling error, not a favorable finding

## Output Format

- Job-family/grade compensation comparison table (both directions), with the
  per-side uplift columns (acquirer-side uplift, target-side uplift) and the
  summed annual harmonization cost, confirmation that both directions raised
  cost with both populations modeled

## Related Skills

- `org-readiness-assessment` — the integration-cost model this feeds
- `management-incentive-review` — the executive-level counterpart (different governance)
