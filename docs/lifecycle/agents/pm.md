# PM (Project Manager) Agent Lifecycle

## Created

2026-05-29

## Phase History

| Date | From | To | Reason | Approver |
|------|------|-----|---------|----------|
| 2026-11-28 | production | production | agents/pm.md frontmatter last_updated refreshed to 2026-11-28 after reviewing the post-stamp content commits (known landings: cbdc6e7eb 2026-11-10 /meeting boilerplate sweep + 60290a7c0 roster backfill for the 2026-10-28 cohort; 036d1320b U-20261122-005 dispatch rows + 0352be563 v4 hardening for pm.md); Check 11 remediation | automation-engineer |
| 2026-05-29 | - | production | Initial workspace root PM established | lifecycle-manager |
| 2026-05-30 | production | production | Updated Meeting Facilitation section to reflect dual execution modes | antigravity |
| 2026-06-23 | production | production | ADR-0047: Migrated co-work/co-design pm.md to frontmatter-only extends (redundant body cleanup) | lifecycle-manager |
| 2026-06-23 | production | production | ADR-0048: Migrated co-deck pm.md domain orchestration to AGENTS.md §4.2, converted pm.md to frontmatter-only. All 6 variants now follow identical 7-line minimal frontmatter pattern. | lifecycle-manager |
| 2026-09-18 | production | production | v1.2.0: Added Agent Hiring & Firing authority (PM-decided timing, deprecate-default exit, ADR-0061 decision records) and Skill Request Approval (agent-initiated, PM-approved) | pm |
| 2026-09-29 | production | production | v1.2.1: PM tier defined as a capability floor for session-hosted agents (tier_semantics, session_hosted); spec 2026-09-29-pm-tier-capability-floor-design | pm |
| 2026-10-04 | production | production | Instruction Duty reworded to the LLM Interaction Standard (ADR-0098); spec 2026-10-04-llm-interaction-standard-design | pm |
| 2026-10-26 | production | production | agents/pm.md frontmatter last_updated backfilled to the 2026-10-23 tier-sweep commit 72d75af8, which predated the record (project review 2026-10-26 finding #9, T-20261026-004) | lifecycle-manager |
| 2026-10-28 | production | production | Engine-day roster content changes (2026-10-28 commits); frontmatter last_updated backfilled per Check 11/F (agent-lifecycle-audit) | pm |
| 2026-12-22 | production | production | agents/pm.md v1.3.1: QA/review-cycle iteration limit canonicalized to 2 (matches workflows/phase definitions; design 2026-12-22-scaffold-variant-context-invariants-design) | pm |
| 2026-11-12 | production | production | agents/pm.md v1.3.0: PM dispatches the /sync row to automation-engineer and verifies the landing; read-only Bash adds git show, gh pr view, gh pr checks (design 2026-11-12-sync-ownership-and-common-automation-engineer-design D3/D4) | pm |

## Acceptance Criteria

### Production Phase

- [x] Agent role clearly defined: Orchestrates Phases 0, 2, 5, 6 only
- [x] Tier assignment: Medium-tier
- [x] Single entry point: All agent dispatch goes through PM
- [x] 3-tier strategy enforcement documented
- [x] Agent roster specified (architect, automation-engineer, etc.)
- [x] Meeting facilitation role defined
- [x] Platform detection logic documented
- [x] Successfully validated in workspace root operations
- [x] ADR-0047: All variant pm.md files are frontmatter-only extends (no redundant body)
- [x] ADR-0048: AGENTS.md is SSOT for all variant workflow orchestration; pm.md is agent identity file only

## Dependencies

- architect (for design validation)
- automation-engineer (for implementation)
- auditor (for QA validation)
- docs-writer (for documentation)
- security-expert (for security review)
- scaffolding-expert (for project setup)
- lifecycle-manager (for governance records and L0→L1 publishing)

## Domain

**Workspace Root PM** - Cross-platform template maintenance and workspace standards

**Phases Owned**: 0 (Team Assembly), 2 (Design), 5 (Lifecycle Finalization)

**Key Responsibilities**:
- Maintaining cross-platform template scripts
- Defining workspace standards
- Safely scaffolding new projects
- Orchestrating multi-agent workflows
- Enforcing quality gates
- Deciding agent hiring/firing (agent-lifecycle-manager)
- Approving agent skill requests (skill-lifecycle-manager)

## Dispatch Protocol

**Can Lead Phases**: [0, 2, 5]
**Can Support In**: []
**Auto-Dispatch To**: architect, automation-engineer, auditor, docs-writer, security-expert, scaffolding-expert
**Tier**: medium
**Communication Style**: sync (PM gates require user confirmation)

## Metadata

- **Current Phase**: production
- **Owner**: pm
- **Last Updated**: 2026-12-22
- **Last Reviewer**: pm

