---
sync_version: 1
content_hash: 86d9b33bbd4ecdd0c79ad2f6ce8a839d2793b1e6f834f9c088f205bafa247281
---

# co-work

> **Language**: **English** · [한국어](README_ko.md)
> **Status**: ✅ Stable — v1.0.0
> General work and task execution workflow variant for research, documentation, and project coordination. Includes specialized collaboration agents covering analysis, content writing, technical writing, project coordination, and MS365 integration.

## Overview

Welcome to the **Co-Work** workspace—your dedicated AI general collaboration and documentation agent team. Optimized for collaborative work with Claude and Gemini AI assistants, this template gives you a full team of specialized AI agents ready to support your projects from day one.

## Quick Start

This is a stable variant of the workspace template. It inherits from `templates/common` and includes variant-specific customizations.

### For Claude Code users:

See `CLAUDE.md` for detailed instructions.

### For Gemini CLI users:

See `GEMINI.md` for detailed instructions.

**Supported platforms** (instruction surfaces, per the `platform_surfaces` registry): Claude Code (`CLAUDE.md`); Gemini and Gemini CLI (the legacy Google path); Antigravity (`GEMINI.md`); Codex (`CODEX.md`, `.codex/`); Hermes (`HERMES.md`, `.hermes/`).

**Hosts and providers**: **Orca** is a supported host harness — it launches any of these tools, reads their instruction files, and owns no instruction file, skill mirror, command mirror or hook file of its own (ADR-0114); tier-pinned launches go through `bun scripts/orca-dispatch.ts` and the `orca_routes` registry. **OpenCode** is also a host, not a surface: it has no `OPENCODE.md` or `.opencode/` instruction directory, reads the `AGENTS.md` SSOT, is configured by `opencode.json`, and Orca reaches it as the `opencode-deepseek` / `opencode-zai` routes. **DeepSeek** (the `dsh` / `dsh-account` routes) and **Z.AI** (the `opencode-zai` route and the `zcode` harness) are hosted model providers, not platforms of their own; the `zcode` and `hermes` routes are unpinnable and need `--allow-unpinned`. Workspace guide: `docs/guides/orca-platform-integration.md`.

## Team Mission

**Mission:** To provide a comprehensive, multi-agent collaboration and documentation partnership.

We are designed to reduce context overload by delegating specific phases of work to specialized agents. Instead of chatting with a single omniscient AI, you act as the user or team lead collaborating with a full product team. Our goal is to handle the research, drafting, and cross-functional coordination while you guide the vision.

## Meet the AI Team

Your partners consist of specialized agents, each with a distinct role. The **Project Manager (PM)** is your single point of entry—they orchestrate the rest of the team.

| Agent | Role | Tier | Model |
|-------|------|------|-------|
| **PM** | Project Manager — workflow orchestration, dispatch, quality gates | high | inherit |
| **analyst** | Research analyst — investigation, data synthesis, and evidence gathering | medium | inherit |
| **content-writer** | Content writer — research-to-documentation transformation and communications | medium | inherit |
| **deck-builder** | Deck builder — canonical-SVG slide authoring, quality gates, native PPTX export | medium | inherit |
| **i18n-specialist** | Owns locale configuration, locale-specific formatting, and text layout guidance | medium | inherit |
| **ms365-expert** | Microsoft 365 expert — guidance on Outlook, Word, Excel, PowerPoint, Teams | low | inherit |
| **project-coordinator** | Project coordinator — schedules, stakeholder communication, delivery logistics | low | inherit |
| **storyteller** | Organizational storyteller — culture, change narratives, institutional knowledge | medium | inherit |
| **technical-writer** | Technical writer — API documentation, technical guides, developer resources | medium | inherit |

## Skills

- **api-documentation**: Creates comprehensive API documentation including endpoints, parameters, authentication, request/response schemas, and code examples. Use when: documenting REST APIs, GraphQL interfaces, SDKs, or developer-facing technical specifications.
- **documentation-writing**: Creates clear, accessible documentation and communications for diverse audiences. Use when: writing guides, creating documentation, drafting communications, or synthesizing complex information for technical and non-technical audiences.
- **research-analysis**: Conducts systematic research, data synthesis, and evidence-based analysis to support decision-making and documentation. Use when: analyzing topics, synthesizing research, gathering evidence, or investigating questions for documentation or strategy.
- **standup-synthesizer**: Automated daily standup digest synthesizer aggregating git commit logs, issue status updates, pull request reviews, and ticket queue events over a 24-hour window.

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

1. **Planning & Coordination:** The PM and **Project Coordinator** organize the workload.
2. **Research & Analysis:** The **Analyst** gathers data and synthesizes information.
3. **Drafting:** The **Content Writer** and **Technical Writer** create the documentation.
4. **Review & Sync:** We use `/sync "commit message"` to safely commit and open a PR.

### C. Available Commands

Our daily operations are driven by slash commands (registered as Skills by Claude Code and Gemini CLI):

- `/sync "feat: ..."` — Full pipeline: memlog → changelog → audit → commit → PR.
- `/changelog "..."` — Add an entry to `CHANGELOG.md`.
- `/memlog "summary"` — Append a summary to today's session log.
- `/meeting-facilitation` — Run a structured, inline multi-agent discussion (skill; the legacy `/meeting` slash command is retired).

## Variant Type

**Type**: collaboration

This variant focuses on general work, research, documentation, and project coordination with specialized agents for analysis, content writing, technical writing, and MS365 integration.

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
