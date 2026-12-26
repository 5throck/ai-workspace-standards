---
name: org-readiness-assessment
scope: common
description: >
  Diagnoses an organization's capacity to absorb and sustain change, including
  a consulting transformation, an HR redesign, a Brown Field integration or a
  Green Field ramp-up. Produces readiness scores, a capability gap analysis,
  and change-management or integration cost estimates that feed engagement
  budgeting or the financial model.
  Use when: "organizational readiness", "change readiness", "change capacity",
  "readiness assessment", "transformation readiness".
version: 2.0.0
last_reviewed: 2026-12-26
status: active
owner: pm
prerequisites: none
outputs: [readiness-scores, capability-gap-analysis, change-mgmt-cost-estimates]
metadata:
  type: domain
  triggers:
    - organizational readiness
    - change readiness
    - change capacity
    - readiness assessment
    - transformation readiness
  procedure_keys:
    - brownfield-dd
    - business-unit-establishment-execution
    - entity-establishment-execution
    - greenfield-dd
---

## Context

One method serves three situations. Do the Execution Steps in full, then apply the one profile below that matches the work. The agent that runs this skill is the one whose `required_skills` lists it. If no profile matches, use the steps alone.

The total cost range from step 5 is a mandatory output in every profile. Only its consumer differs.

## When to Use

- At the start of an engagement or project that involves organizational transformation
- Before budgeting or financial modeling that must account for change or integration costs
- When leadership asks for a realistic assessment of the organization's change capacity
- When resistance probability must be quantified for schedule planning

Each profile adds its own cases.

## Execution Steps

1. **Define Change Scope**: Clarify the nature and scale of the proposed change, integration or ramp-up

2. **Leadership Alignment Assessment**:
   - Are senior leaders aligned on the need for change? (Score 1-5)
   - Is there a visible, committed executive sponsor? (Score 1-5)
   - Are middle managers equipped to lead the change? (Score 1-5)

3. **Cultural Readiness Assessment**:
   - Does the organizational culture support the proposed change, including experimentation and adaptation? (Score 1-5)
   - Are there past change or integration failures that may create skepticism? (Yes/No + context)
   - What are the dominant cultural values and how do they align with the proposed change?

4. **Capability Gap Analysis**:
   - What skills/competencies are required by the change?
   - What is the current capability level? (Gap = Required - Current)
   - What training or hiring is needed?

5. **Change Management Cost Estimation**:
   - Training and upskilling cost range
   - Change agent, program management or integration management resource cost
   - Communication campaign budget
   - Schedule delay buffer (weeks × team cost, given resistance probability)
   - **Total change-management or integration cost range** (mandatory output)

6. **Overall Readiness Score**: Weighted average across dimensions.
   - Low: < 3.0
   - Medium: 3.0–3.9
   - High: ≥ 4.0

## Profiles

### Profile A: Consulting engagement

- **When**: Start in Phase 1, alongside the competitive and technical analyses. Reuse the result in Phase 2.
- **Cost consumer**: `financial-modeling`. The total cost range is a mandatory input to it.
- **Works with**: `stakeholder-alignment`, `change-impact-assessment`.

### Profile B: HR engagement

- **When**: Start in Phase 1, alongside the compliance and workforce-statistics diagnosis. Reuse the result in Phase 2.
- **Cost consumer**: the engagement budget. HR engagements have no separate financial-modeling skill.
- **Works with**: `labor-compliance-audit`, `stakeholder-alignment`, `talent-acquisition-strategy`, `performance-system-design`.

### Profile C: New-business review (Brown Field or Green Field)

- **When** (Phases 4 and 5):
  - Brown Field due diligence and integration (PMI) planning, before or alongside `pmi-planning`. Run it with `compensation-harmonization-analysis` and `management-incentive-review`.
  - Green Field feasibility and ramp-up planning, where the capacity to absorb new hires matters. Run it with `talent-pipeline-planning`.
  - When a Kill Criteria candidate needs a quantified resistance or delay estimate.
- **Cost consumer**: the financial model owned by `valuation-agent`. Record the cost range as `assumption(kind='derived')`. It is a mandatory input.
- **Output name**: title the cost table "Integration Cost Estimate".
- **Works with**:
  - `compliance-monitoring` and `stage-gate-governance`, which come first
  - `technical-due-diligence`
  - `compensation-harmonization-analysis`: the cost estimate must be consistent with its upward-bias compensation finding
  - `debt-and-contingent-liability-simulation`: turns readiness risk into a quantified contingent-liability line

## Output Format

- **Readiness Scorecard**: Dimension, Score (1-5), Key Evidence, Risk Flag
- **Capability Gap Table**: Competency, Required Level, Current Level, Gap, Recommended Action
- **Change Management Cost Estimate**: Category, Low Estimate, High Estimate, Assumptions
- **Overall Readiness Summary**: Score, Interpretation, Top 3 Risks, Recommended Change Approach

## Related Skills

The skills named in a profile exist only in projects of that kind. Ignore a name that the project does not have.
