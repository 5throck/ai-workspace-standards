# SKILLS.md — Skill Lifecycle Registry

Curated registry for the co-learning variant-exclusive skills (T-20260924-009 pattern). One row per variant-exclusive skill directory; values come from each skill's SKILL.md frontmatter.

> **SSOT note**: This registry is the single source of truth for co-learning variant-exclusive skill lifecycle records (`version`, `status`, ownership). Per-skill history notes in `docs/lifecycle/skills/<name>.md` are supporting records and must stay consistent with this registry.

## Registry

| skill | version | status | owner | last_reviewed | removal-date | notes |
|-------|---------|--------|-------|---------------|--------------|-------|
| `cms-operations` | 1.0.0 | active | content-steward | 2026-10-07 | — | co-learning only — course content management: authoring against an approved curriculum, draft→review→published state discipline, course→module→lesson structure, bilingual content policy |
| `education-planning` | 1.0.0 | active | education-planner | 2026-10-07 | — | co-learning only — education program planning: needs analysis, curriculum/program design, assessment mapping, KPI definition |
| `exam-bank-operations` | 1.2.0 | active | exam-bank-steward | 2026-10-07 | — | 1.2.0 adds invigilation policy + misconduct handling (DEC-20261007-01); scope unchanged — co-learning only question-bank authoring with bias checks, remediation ledger, exam operations |
| `lms-operations` | 1.0.0 | active | program-operations | 2026-10-07 | — | co-learning only — cohort operations on the platform: cohort creation/closure, enrollment management, progress monitoring, exam window coordination, learner support, notifications |

## Usage

Skills are invoked by the PM orchestrator or team members using the trigger phrases defined in each `SKILL.md` file.

---

*Maintained by: co-learning variant team*
