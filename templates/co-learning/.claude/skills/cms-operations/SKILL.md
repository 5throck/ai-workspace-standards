---
name: cms-operations
status: active
scope: co-learning
description: >
  Course content management workflow: authoring against an approved curriculum,
  version + review state discipline (draft→review→published), course→module→lesson
  structure, and bilingual content policy. Use when: course or lesson content
  must be written, revised, reviewed, published, or localized.
owner: content-steward
version: "1.0.0"
last_reviewed: "2026-10-07"
prerequisites: An approved education plan (education-planning skill). Until the CMS API surface lands, content is versioned markdown under docs/content/ with the same state discipline enforced manually
relates_to:
  - skill: education-planning
    type: follows
  - skill: i18n-formatting
    type: composes_with
  - skill: i18n-audit
    type: composes_with
metadata:
  type: process
  triggers:
    - course content
    - lesson authoring
    - content review workflow
    - content publish
    - content localization
---

# CMS Operations

Authoring and lifecycle workflow for learning content. Owned by the
`content-steward` agent and dispatched via PM.

## Context

Content quality is gated the same way code and exam items are: every change
enters as a draft, carries a change reason, gets a named human reviewer, and
publishes only after approval. Published content that a cohort is taking is
versioned — live cohorts are never fed silently mutated material.

## When to Use

- Authoring new course/module/lesson content from an approved curriculum.
- Revising or localizing existing content.
- Moving content through review states, or retiring it.

## Execution Steps

### 1. Draft

1. Author against the approved curriculum; deviations from the plan go back
   through PM, not into silent scope changes.
2. Record frontmatter: course/module/lesson ids, version, state=draft,
   change reason, author, date.
3. Bilingual content follows the language policy — dispatch i18n-specialist
   for translation zones; formatting via i18n-formatting.

### 2. Review

1. Request a named human reviewer via PM.
2. Address findings in the same draft version (or a revision) with the
   review trail intact.
3. Reviewer approval recorded with name and date.

### 3. Publish

1. State → published with version bump; P2+: via the CMS API; pre-P2: merge
   the versioned markdown through /sync.
2. A cohort in flight always pins the version it consumes; publishing a new
   version does not mutate a running cohort's material.
3. Localization parity check (i18n-audit) before publishing a locale.

### 4. Revise / retire

1. Revisions enter as a new draft version linked to the published one.
2. Retired content is marked retired with reason and successor — never
   deleted (audit trail).

## Output Format

Content artifacts in the CMS structure with complete state/version/review
metadata; a change note per revision.

## Related Skills

- [education-planning](../education-planning/SKILL.md) — the approved curriculum the content is authored against
- [lms-operations](../lms-operations/SKILL.md) — cohort operations that consume published content
- `i18n-formatting` (common) — locale formatting for translated content
- `i18n-audit` (common) — localization parity check before publishing a locale
