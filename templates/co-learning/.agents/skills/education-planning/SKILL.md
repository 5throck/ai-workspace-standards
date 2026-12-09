---
name: education-planning
status: active
scope: co-learning
description: >
  Education program planning workflow: needs analysis, curriculum and program
  design, assessment mapping, and KPI definition. Use when: a new education
  program is requested, a curriculum or program plan must be authored or
  revised, or program KPIs and success criteria must be defined.
owner: education-planner
version: "1.0.0"
last_reviewed: "2026-10-07"
prerequisites: An approved program request from the owner; for assessment mapping, the exam-bank-operations skill; platform analytics (P4) for KPI baselines — until then KPI targets are set from plan values only
relates_to:
  - skill: exam-bank-operations
    type: composes_with
  - skill: cms-operations
    type: enables
  - skill: documentation-writing
    type: composes_with
metadata:
  type: process
  triggers:
    - education planning
    - curriculum design
    - program plan
    - training needs analysis
    - KPI definition
---

# Education Planning

Turns a training request into a reviewable, measurable program plan. Owned by
the `education-planner` agent and dispatched via PM.

## Context

A program plan is the contract for everything downstream: content-steward
authors against it, program-operations runs cohorts against it, and
reporting-analyst measures it. Plans are guesswork until they carry explicit
objectives, an assessment mapping, and KPIs with named measurement sources —
so this workflow ends at a **human-review gate**, never at automatic
execution.

## When to Use

- A new education program or company engagement is requested.
- A curriculum, schedule, or cohort structure must be designed or revised.
- Program KPIs and success criteria must be defined or re-baselined.

## Execution Steps

### 1. Needs analysis

1. Audience: roles, prerequisite knowledge, scale, language (dispatch
   i18n-specialist for locale requirements).
2. Business goal and constraints: dates, budget, delivery format, prior
   programs' results (ask reporting-analyst for baselines).
3. Output: needs-analysis summary with explicit assumptions.

### 2. Curriculum design

1. Learning objectives per module, mapped to course→module→lesson structure
   (the CMS content model, P2+).
2. Assessment mapping: which objectives are verified by exam sections,
   practical work, or attendance — coordinate with exam-bank-steward for
   blueprint coverage.
3. Delivery format decisions (sessions, self-paced, labs) with rationale.

### 3. Program plan

1. Cohort plan: count, size, schedule, enrollment windows.
2. Support model: response expectations, escalation paths.
3. Risks and open questions, separated from decisions.

### 4. KPI definition

1. For each KPI (enrollment rate, completion rate, pass rate, satisfaction):
   definition, measurement source, baseline, target.
2. Until the P4 KPI board exists, record the manual measurement procedure.

### 5. Human-review gate

1. Submit the plan for owner (domain expert) review via PM.
2. Record the reviewer and date on the plan; no execution before approval.
3. Approved plan becomes the contract handed to content-steward and
   program-operations.

## Output Format

Education plan document: Summary / Objectives / Curriculum outline /
Assessment mapping / Schedule & cohorts / Support model / KPI table / Risks /
Approval record.

## Related Skills

- [exam-bank-operations](../exam-bank-operations/SKILL.md) — assessment mapping into the question bank
- [cms-operations](../cms-operations/SKILL.md) — content authoring enabled by the plan
- [lms-operations](../lms-operations/SKILL.md) — cohort operations that execute the plan
- `documentation-writing` (common) — plan document authoring
