---
sync_version: 1
content_hash: 7277d95fb04d35580cf28f42a6ebb3b8cbf4e3d4147d326c54850785e8426b2b
---

# co-learning

> **Language**: **English** · [한국어](README_ko.md)
> **Status**: ⚠️ Beta — v0.1.0
> Learning and assessment workflow — question-bank authoring with answer-length bias checks, remediation ledger review, and exam operations (cohorts, windows, activation, statistics monitoring)

## Overview

Learning and assessment workflow — question-bank authoring with answer-length bias checks, remediation ledger review, and exam operations (cohorts, windows, activation, statistics monitoring). See `AGENTS.md` for the agent ecosystem and governance; `docs/context.md` (architecture and standards) is inherited from `templates/common` at project creation.

## Quick Start

This is a beta variant of the workspace template. It inherits from `templates/common` and includes variant-specific customizations.

### Shipped instruction files:

- `AGENTS.md` — agent ecosystem, PM Gateway workflow, and dispatch rules (all platforms).

(`CLAUDE.md` / `GEMINI.md` / `HERMES.md` are delivered from `templates/common` at project creation.)

**Supported platforms** (instruction surfaces, per the `platform_surfaces` registry): Claude Code (`CLAUDE.md`); Gemini and Gemini CLI (the legacy Google path); Antigravity (`GEMINI.md`); Codex (`CODEX.md`, `.codex/`); Hermes (`HERMES.md`, `.hermes/`).

**Hosts and providers**: **Orca** is a supported host harness — it launches any of these tools, reads their instruction files, and owns no instruction file, skill mirror, command mirror or hook file of its own (ADR-0114); tier-pinned launches go through `bun scripts/orca-dispatch.ts` and the `orca_routes` registry. **OpenCode** is also a host, not a surface: it has no `OPENCODE.md` or `.opencode/` instruction directory, reads the `AGENTS.md` SSOT, is configured by `opencode.json`, and Orca reaches it as the `opencode-deepseek` / `opencode-zai` routes. **DeepSeek** (the `dsh` / `dsh-account` routes) and **Z.AI** (the `opencode-zai` route and the `zcode` harness) are hosted model providers, not platforms of their own; the `zcode` and `hermes` routes are unpinnable and need `--allow-unpinned`. Workspace guide: `docs/guides/orca-platform-integration.md`.

## Team Mission

**Mission:** Learning and assessment workflow — question-bank authoring with answer-length bias checks, remediation ledger review, and exam operations (cohorts, windows, activation, statistics monitoring)

## Meet the AI Team

Your partners consist of specialized agents, each with a distinct role. The **Project Manager (PM)** is your single point of entry—they orchestrate the rest of the team.

| Agent | Role | Tier | Model |
|-------|------|------|-------|
| **PM** | Project Manager — workflow orchestration, dispatch, quality gates | Medium | inherit |
| **exam-bank-steward** | Exam content and operations steward - question bank curation, bias review, exam operations | medium | inherit |
| **i18n-specialist** | Localization review, locale config, and translation-sync for locale mirrors (common extends-stub; engaged on demand — not part of the sequential pipeline) | medium | inherit |
| **education-planner** | Education program planning — needs analysis, curriculum/program design, assessment mapping, and KPI definition before content or cohort work | high | inherit |
| **content-steward** | Education content stewardship — authors/revises content against the approved plan and drives the CMS draft→review→published workflow | medium | inherit |
| **program-operations** | LMS program operations — cohort creation/closure, enrollment, progress monitoring, exam-window coordination, learner support | medium | inherit |
| **reporting-analyst** | Program performance analysis — KPI boards, cohort comparisons, item analysis, and monthly ops-review packs | medium | inherit |


## Skills

- **exam-bank-operations**: Question bank quality and exam operations workflow — authoring with answer-length bias checks, remediation ledger review, exam window preparation and statistics monitoring.
- **education-planning**: Education program planning — needs analysis, curriculum/program design, assessment mapping, and KPI definition.
- **cms-operations**: Course content management — authoring against an approved curriculum, draft→review→published state discipline, and bilingual content policy.
- **lms-operations**: Cohort operations — cohort creation/closure, enrollment, progress monitoring, exam-window coordination, learner support, and notifications.

> The platform mirrors additionally ship three common-provided skills — `finishing-a-development-branch`, `platform-command-lifecycle-manager`, and `platform-skill-lifecycle-manager` — inherited from `templates/common` and registered in the workspace `VERSION_MANIFEST.md`.

## Automation and Scripts

Registered TypeScript scripts run with Bun (`bun scripts/<name>.ts`); the authoritative registry is [`scripts/SCRIPTS.md`](scripts/SCRIPTS.md). Highlights:

- `scripts/audit.ts` — the governance audit gate run by CI
- `scripts/dev-sync.ts` — the `/sync` pipeline (lifecycle, audit, publish, commit, PR)
- `scripts/test-runner.ts` — declared test suites (drives the CI unit-tests job)
- `scripts/verify-readme-sync.ts` — README.md ↔ README_ko.md translation-hash parity gate
- _(Variant-specific script highlights — replace this line.)_

## Testing and CI

CI (`.github/workflows/ci.yml`) runs on PRs and pushes to `main`, plus manual `workflow_dispatch`:

| Job | What it runs |
|-----|--------------|
| Documentation Audit | `bun scripts/audit.ts` |
| Dependency Audit | vulnerability audit + external-dependency manifest gate |
| Secret Scan | gitleaks |
| Unit Tests | `bun scripts/test-runner.ts all` |

Locally: `bun run test:unit`, `bun run test` (integration), `bun run test:e2e` (scenarios).

## Documentation Map

| Path | Contents |
|------|----------|
| `docs/context.md` | SSOT architecture, standards, and workflow |
| `docs/user-guide.md` (+ `_ko`) | Task-oriented walkthrough |
| `docs/skill-graph.md` / `.json`, `docs/VERSION_MANIFEST.md` | Inter-skill relations; declared skills/scripts SSOT |
| `docs/decisions/`, `docs/designs/`, `docs/governance/`, `docs/lifecycle/`, `docs/specs/`, `docs/standards/` | Governance and design artifacts |

_(Variant-specific documentation paths — extend this table.)_

## What's New

- _(Add dated highlights here after each release — e.g. `**vX.Y.Z** (YYYY-MM-DD) — summary`.)_

## How to Collaborate

Working with us is structured to maximize quality and prevent collisions. Here is our standard workflow:

### A. The PM Gateway

Always start your requests by talking to the **PM**. Do not invoke specialist agents directly. The PM will analyze your request and bring in the right experts.

### B. Standard Workflow Phases

The canonical 7-phase model (see `docs/phase-definitions.md`); co-learning's specialist work concentrates in Phases 4-5:

0. **Team Assembly & Environment Baseline:** The PM assembles the team and confirms scope; the PM handles project setup directly (Phase Determination, `AGENTS.md §3.5`).
1. **Analysis & Planning:** The PM classifies each deliverable; question-bank and exam deliverables route to `exam-bank-steward`.
2. **Design Review & Approval:** The plan is presented for explicit user approval before specialist dispatch.
3. **Pre-Production Preparation:** Phases without an assigned specialist pass through; locale deliverable needs are noted for `i18n-specialist` (engaged on demand, Phase 5).
4. **Authoring & QA Gate:** `exam-bank-steward` authors and reviews question-bank items with answer-length bias checks; every rewrite is human-reviewed via the remediation ledger.
5. **Exam Operations & Lifecycle Finalization:** `exam-bank-steward` prepares cohorts, exam windows, and activation and monitors statistics; the PM runs the pre-PR advisory check, logs decisions, and updates governance records.
6. **Quality Assurance & Finalization:** The PM runs the audit, dispatches `/sync` to `automation-engineer`, and verifies the PR landing.

### C. Available Commands

Our daily operations are driven by slash commands (registered as Skills by Claude Code and Gemini CLI):

- `/sync "feat: ..."` — Full pipeline: memlog → changelog → audit → commit → PR.
- `/changelog "..."` — Add an entry to `CHANGELOG.md`.
- `/memlog "summary"` — Append a summary to today's session log.
- `/security-check [--pr]` — Security advisory scan (daily) or pre-PR advisory check.

## Variant Type

**Type**: learning

This variant focuses on learning and assessment workflows: question-bank quality, exam operations, and statistics monitoring.

> **⚠️ Beta variant** — not for production use.

<!-- COMMON-DISCLAIMER:START sha256=e6f3ca246d9f -->
### Responsibility and Disclaimer

The workspace template used here is a tool. Its outputs support decisions. They are not professional advice.

The individual or company that adopts the template is responsible for:

- how the template and its outputs are used
- how data is collected, stored, processed and shared
- compliance with applicable laws and regulations
- the permits and licenses that its activities need
- every decision made with or without its outputs

Warranty and liability terms are in the LICENSE file.
<!-- COMMON-DISCLAIMER:END -->

---

*Last Updated: 2026-12-26*
