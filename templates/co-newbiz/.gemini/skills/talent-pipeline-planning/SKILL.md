---
lang: ko
lang_reason: proper-noun
name: talent-pipeline-planning
scope: co-newbiz
description: >
  Assesses local labor-market capacity for a Green Field site — headcount
  availability by skill category, wage benchmarks, and ramp-up timeline —
  the Green Field counterpart to `org-readiness-assessment`'s Brown Field
  integration-capacity work.

  Use when: "talent pipeline", "labor market assessment", "hiring ramp-up
  plan", "workforce availability".
version: 1.1.3
last_reviewed: 2026-12-17
status: active
owner: hr-integration-agent
prerequisites: none
metadata:
  type: domain
  triggers:
    - talent pipeline
    - labor market assessment
    - hiring ramp-up plan
    - workforce availability
    - 인력 계획
    - 인력 파이프라인
    - 노동시장
    - 급여 벤치마크
    - 채용 계획

  procedure_keys:
    - greenfield-dd
    - greenfield-execution-baseline
relates_to:
  - skill: community-partnership-planning
    type: follows
  - skill: greenfield-feasibility
    type: composes_with
  - skill: regional-incentive-sourcing
    type: composes_with
  - skill: site-infrastructure-assessment
    type: composes_with

---

## Context

Where `org-readiness-assessment` measures an *existing* organization's
capacity to absorb change (Brown Field integration or Green Field
ramp-up of an already-hired team), this skill measures the *external*
labor market's capacity to supply the new site's headcount in the first
place — a distinct question that has to be answered before a Green Field
site is genuinely feasible, not after ground has broken.

## When to Use

- A Green Field site is a serious candidate and needs a labor-supply check
  alongside `site-infrastructure-assessment`
- Region-lead labor review is required by a Brown Field DD checklist item

## Execution Steps

1. **Define the required headcount by skill category** (production,
   technical, management) and ramp-up schedule from the operating plan
2. **Assess local labor-market supply**: available workforce by skill
   category in the candidate region, cross-referenced against
   `region-profiles/*.yaml` labor-market fields where available
3. **Benchmark wages**: local wage levels by skill category, compared to
   the project's assumed labor cost — a plan built on an unrealistic wage
   assumption understates operating cost from day one
4. **Assess competing local demand**: other employers drawing from the same
   labor pool (existing industrial parks, competing new entrants) —
   headcount availability on paper can still mean a slow, expensive ramp-up
   in practice if competition for the same skill category is intense
5. **Produce a ramp-up timeline with confidence bands**, not a single
   optimistic date — feeds the financial model's opex timing

### Role-level salary and outsourced security operations

Build one row per role and year. Record FTE, start month, gross cash pay,
employer contributions and benefits, source URL or document ID, observation
date, geography, seniority, compensation basis and confidence. Normalize
monthly and annual figures to the same unit. Pair public or industry wage
statistics with comparable postings or an approved internal band when
available. Mark unsupported salaries as planning assumptions. Reconcile
prorated FTE times fully loaded annual cost to the staffing schedule and
record any rounding applied by the application.

For outsourced SOC coverage, map monitoring, triage, escalation, incident
ownership and engineering to the role or vendor responsible. Record coverage
hours, event volumes, response targets and the retained team's on-call and
escalation capacity. Show vendor recurring fees, onboarding and volume
overages separately from internal payroll. Compare required hours and peak
demand with retained FTE capacity and contracted vendor coverage by year.
Record unallocated duties or any work counted in both the staffing plan and
vendor scope before passing costs to S5 or S8.

Run the read-only staffing audit before handing the plan to S5/S8:

```bash
bun scripts/co-newbiz/s5-staffing-check.ts --project <id>
# or --opportunity <id>
```

The audit reports error findings for planned headcount whose salary or on-cost
rate is missing (cost silently excluded) and warning findings for a missing
salary source, headcount dips, duplicate role labels and manual labor lines
that overlap the staffing plan. Treat errors as cost omissions to fix; treat
warnings as review items with a cited source or rationale. Never invent a
salary, a headcount or a source to clear a finding.

## Output Format

- Labor-supply assessment: headcount availability by skill category, wage
  benchmark, competing-demand note, ramp-up timeline with confidence bands

## Related Skills

- `org-readiness-assessment` — the internal-capacity counterpart
- `site-infrastructure-assessment` — the parallel site-screening work
- `community-partnership-planning` — local workforce-development partnerships
