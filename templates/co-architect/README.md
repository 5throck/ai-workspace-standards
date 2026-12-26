---
sync_version: 1
content_hash: 8f31f5ab013c1b217d702f151c827cebf33f53d3689ee4e1542127bd2a46a24c
---

# co-architect

> **Language**: **English** · [한국어](README_ko.md)
> **Status**: ⚠️ Beta — v0.1.0
> Architecture firm collaboration variant integrating design (UI/UX, service design, prototyping), research (analysis, content), project coordination (scheduling, acquisition), and engineering (SketchUp, ZWCAD) into a unified 5-team workspace with 6 named workflows.

## Overview

Architecture firm collaboration variant integrating design (UI/UX, service design, prototyping), research (analysis, content), project coordination (scheduling, acquisition), and engineering (SketchUp, ZWCAD) into a unified 5-team workspace with 6 named workflows.. See docs/context.md for full architecture and standards.

## Quick Start

This is a beta variant of the workspace template. It inherits from `templates/common` and includes variant-specific customizations.

> **Design Gate (ADR-0074)**: code changes must ship with a spec — create `docs/designs/<spec-id>-design.md`, register it (`bun scripts/spec-register.ts --file <design-doc> --source manual`), then `/sync`. The sync-time spec-check blocks undocumented code changes; trivial changes can use `--spec-exempt=E1..E5`.

### For Claude Code users:

See `CLAUDE.md` for detailed instructions.

### For Gemini CLI users:

See `GEMINI.md` for detailed instructions.

**Supported platforms** (instruction surfaces, per the `platform_surfaces` registry): Claude Code (`CLAUDE.md`); Gemini and Gemini CLI (the legacy Google path); Antigravity (`GEMINI.md`); Codex (`CODEX.md`, `.codex/`); Hermes (`HERMES.md`, `.hermes/`).

**Hosts and providers**: **Orca** is a supported host harness — it launches any of these tools, reads their instruction files, and owns no instruction file, skill mirror, command mirror or hook file of its own (ADR-0114); tier-pinned launches go through `bun scripts/orca-dispatch.ts` and the `orca_routes` registry. **OpenCode** is also a host, not a surface: it has no `OPENCODE.md` or `.opencode/` instruction directory, reads the `AGENTS.md` SSOT, is configured by `opencode.json`, and Orca reaches it as the `opencode-deepseek` / `opencode-zai` routes. **DeepSeek** (the `dsh` / `dsh-account` routes) and **Z.AI** (the `opencode-zai` route and the `zcode` harness) are hosted model providers, not platforms of their own; the `zcode` and `hermes` routes are unpinnable and need `--allow-unpinned`. Workspace guide: `docs/guides/orca-platform-integration.md`.

## Team Mission

**Mission:** Architecture firm collaboration variant integrating design (UI/UX, service design, prototyping), research (analysis, content), project coordination (scheduling, acquisition), and engineering (SketchUp, ZWCAD) into a unified 5-team workspace with 6 named workflows.

## Meet the AI Team

Your partners consist of specialized agents, each with a distinct role. The **Project Manager (PM)** is your single point of entry—they orchestrate the rest of the team.

| Agent | Role | Tier | Model |
|-------|------|------|-------|
| **pm** | Project Manager (PM) — cross-team orchestrator; routes to Design / Research / Project / Engineering team leads at Phase 0 | medium | inherit |
| **technical-writer** | Technical writer - creates API documentation, technical guides, and developer re | medium | inherit |
| **design-lead** | Design system architect - defines visual language, design tokens, and component  | high | inherit |
| **zwcad-drafter** | ZWCAD technical drawing specialist | medium | inherit |
| **content-writer** | Content writer - transforms research into clear, accessible documentation and co | medium | inherit |
| **architect** | Produces implementation plans and design docs for co-architect's software/platfo | high | inherit |
| **analyst** | Research analyst - conducts systematic investigation, data synthesis, and eviden | medium | inherit |
| **project-coordinator** | Project coordinator - manages schedules, stakeholder communication, and delivery | low | inherit |
| **mep-engineer** | Mechanical, Electrical, Plumbing (MEP) and building services specialist | medium | inherit |
| **drafting-architect** | Architectural drafting standards lead and detail drawing specialist | medium | inherit |
| **design-storyteller** | Design storyteller - provides philosophical foundation, meaning, and narrative c | medium | inherit |
| **sketchup-modeler** | Engineering Team lead and 3D architectural modeling specialist | medium | inherit |
| **ux-researcher** | User research specialist - conducts user interviews, usability testing, and rese | medium | inherit |
| **bylaw-expert** | Building code, zoning ordinance, and regulatory compliance specialist | medium | inherit |
| **typography-expert** | Typography expert - specializes in font selection, type systems, and visual hier | medium | inherit |
| **visualization-expert** | Architectural 3D rendering and visual presentation specialist | medium | inherit |
| **storyteller** | Organizational storyteller - shapes organizational culture, manages change narra | medium | inherit |
| **prototype-engineer** | Interactive prototyping specialist - creates functional prototypes for testing a | medium | inherit |
| **interior-designer** | Interior architecture, space planning, and finish material specialist | medium | inherit |
| **visual-designer** | Visual design execution - creates UI designs, mockups, and design specifications | medium | inherit |
| **structural-engineer** | Structural engineering and load-bearing system specialist | medium | inherit |
| **ms365-expert** | Microsoft 365 expert - provides guidance on Outlook, Word, Excel, PowerPoint, Sh | low | inherit |
| **service-designer** | Service designer - designs end-to-end service experiences, customer journeys, an | medium | inherit |

## Skills

- **zwcad-ai-drawing**: 
- **script-lifecycle-manager**: 
- **explain-me**: 
- **team-builder**: 
- **service-design**: 
- **source-command-commit-push-pr**: 
- **skill-lifecycle-manager**: 
- **ci-triage**: 
- **i18n-formatting**: 
- **project-review**: 
- **translate**: 
- **standup-synthesizer**: 
- **platform-command-lifecycle-manager**: 
- **token-usage-lint**: 
- **cad-svg-preview**: 
- **gateguard**: 
- **finishing-a-development-branch**: 
- **i18n-audit**: 
- **api-documentation**: 
- **handbook**: 
- **i18n-locale-config**: 
- **security-scan**: 
- **decision-record**: 
- **handbook-sync-audit**: 
- **meeting-facilitation**: 
- **platform-skill-lifecycle-manager**: 
- **research-analysis**: 
- **accessibility-audit**: 
- **design-foundation**: 
- **agent-lifecycle-manager**: 
- **ui-ux-design-intelligence**: 
- **update-bun-packages**: 
- **sync**: 
- **cad-space-recognition**: 
- **documentation-writing**: 
- **i18n-layout**: 
- **cad-server-manager**: 
- **evidence-ledger**: 
- **generate-room-elevation**: 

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

1. **Team Assembly:** The PM creates specialized agents/skills if required.
2. **Triage:** The PM classifies the request; dispatches read-only agents in parallel.
3. **Analysis:** The PM synthesizes findings into requirements + acceptance criteria.
4. **Design:** An architect produces an implementation plan + ADR.
5. **Implementation:** Specialists implement; the PM loops up to 3× on failures.
6. **Finalization:** The PM logs decisions; runs `/sync`; opens a PR.

### C. Available Commands

Our daily operations are driven by slash commands (registered as Skills by Claude Code and Gemini CLI):

- `/sync "feat: ..."` — Full pipeline: memlog → changelog → audit → commit → PR.
- `/changelog "..."` — Add an entry to `CHANGELOG.md`.
- `/memlog "summary"` — Append a summary to today's session log.
- `meeting-facilitation` — Run a structured, inline multi-agent discussion (skill; the legacy `/meeting` slash command is retired).

## Variant Type

**Type**: collaboration

This variant focuses on General work, research, documentation, and project coordination.

> **⚠️ Beta variant** — not for production use.

- **Client Engagements**: 0/2 (see variant governance rules)
- **Beta Duration**: 0/2 months
- **Additional Checks**: Pending

See `scripts/helpers/variant-governance-rules.ts` for promotion criteria.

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
