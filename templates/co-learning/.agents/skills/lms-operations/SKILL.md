---
name: lms-operations
status: active
scope: co-learning
description: >
  Cohort operations workflow on the platform: cohort creation and closure,
  enrollment management, progress monitoring against the program plan, exam
  window coordination, learner support, and notifications. Use when: a cohort
  must be prepared, opened, monitored, or closed; enrollment needs managing;
  or learners need operational support during a program.
owner: program-operations
version: "1.0.0"
last_reviewed: "2026-10-07"
prerequisites: An approved education plan (education-planning skill); platform admin API access. The full LMS delivery surface (progress tracking, completion, notifications) is roadmap; cohort/exam-window operations are available today via the existing platform
relates_to:
  - skill: education-planning
    type: follows
  - skill: exam-bank-operations
    type: composes_with
metadata:
  type: process
  triggers:
    - cohort operations
    - enrollment management
    - progress monitoring
    - learner support
    - cohort closure
---

# LMS Operations

Cohort-lifecycle workflow on the platform. Owned by the `program-operations`
agent and dispatched via PM. All actions go through the admin API; code and
the `data/` directory are out of scope (stream-boundary rules).

## Context

Cohorts execute an approved plan. Every operational action must land in the
platform audit trail, destructive operations require explicit owner approval
via PM, and running cohorts are coordinated with exam windows — the cohort
calendar and the exam calendar are one calendar.

## When to Use

- Preparing, opening, monitoring, or closing a cohort.
- Enrollment management (adds, deferrals, withdrawals).
- Progress monitoring and learner support during a program.
- Exam window preparation and closure coordination (with exam-bank-steward).

## Execution Steps

### 1. Cohort preparation

1. Create the cohort per the approved plan (dates, capacity, content
   version pin, exam windows).
2. Verify prerequisites: content published (cms-operations), exam ready
   (exam-bank-operations), support model staffed.
3. Record the operational baseline (audit-trail reference).

### 2. Enrollment

1. Open enrollment per the plan window; process adds/deferrals/withdrawals.
2. PII handling strictly via platform flows — no export of participant
   identity data; reporting uses the anonymized path.

### 3. Monitor & support

1. Track progress vs. plan; surface deviation risks to PM early with
   options.
2. Learner support per the support model; issues beyond operational scope
   (platform defects) go to PM as product-stream requests.
3. Reminders/notifications through the platform mail flow only.

### 4. Exam coordination

1. Align open/close windows and activation with exam-bank-steward.
2. During sittings: invigilation policy applies (exam-bank-operations §6).

### 5. Cohort closure

1. Verify completion processing (P3 completion flow; until then the
   five-level verdict flow).
2. Produce the closure record: enrollment stats, completion stats, issues
   log, content version used — feeding reporting-analyst.
3. Owner approval required before any post-closure data changes.

## Output Format

Ops status reports and the cohort closure record, each referencing
audit-trail entries.

## Related Skills

- [education-planning](../education-planning/SKILL.md) — the approved plan the cohort runs against
- [exam-bank-operations](../exam-bank-operations/SKILL.md) — exam-window coordination
- [cms-operations](../cms-operations/SKILL.md) — published content the cohort consumes
