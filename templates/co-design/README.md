---
sync_version: 1
content_hash: f57905a5346c3de476edab437454eedfa6caa6360dbbb55d13ac52efabb45aeb
---

# co-design

> **Language**: **English** · [한국어](README_ko.md)
> **Status**: ✅ Stable — v1.0.1
> Design and UX workflow variant for UI/UX design, design systems, prototyping, and design handoff. Includes specialized design agents covering visual design, service design, UX research, and prototyping.

## Overview

Welcome to the **co-design** workspace—your dedicated AI specialized UI/UX design agent team. Optimized for collaborative work with Claude and Gemini AI assistants, this template gives you a full team of specialized AI agents ready to support your projects from day one. See `docs/co-design.context.md` for full architecture and standards.

## Quick Start

This is a stable variant of the workspace template. It inherits from `templates/common` and includes variant-specific customizations.

### For Claude Code users:

See `CLAUDE.md` for detailed instructions.

### For Gemini CLI users:

See `GEMINI.md` for detailed instructions.

**Supported platforms** (instruction surfaces, per the `platform_surfaces` registry): Claude Code (`CLAUDE.md`); Gemini and Gemini CLI (the legacy Google path); Antigravity (`GEMINI.md`); Codex (`CODEX.md`, `.codex/`); Hermes (`HERMES.md`, `.hermes/`).

**Hosts and providers**: **Orca** is a supported host harness — it launches any of these tools, reads their instruction files, and owns no instruction file, skill mirror, command mirror or hook file of its own (ADR-0114); tier-pinned launches go through `bun scripts/orca-dispatch.ts` and the `orca_routes` registry. **OpenCode** is also a host, not a surface: it has no `OPENCODE.md` or `.opencode/` instruction directory, reads the `AGENTS.md` SSOT, is configured by `opencode.json`, and Orca reaches it as the `opencode-deepseek` / `opencode-zai` routes. **DeepSeek** (the `dsh` / `dsh-account` routes) and **Z.AI** (the `opencode-zai` route and the `zcode` harness) are hosted model providers, not platforms of their own; the `zcode` and `hermes` routes are unpinnable and need `--allow-unpinned`. Workspace guide: `docs/guides/orca-platform-integration.md`.

## Team Mission

**Mission:** To provide a comprehensive, multi-agent UI/UX design partnership.

We are designed to reduce context overload by delegating specific phases of work to specialized agents. Instead of chatting with a single omniscient AI, you act as the user or team lead collaborating with a full product team. Our goal is to handle the research, prototyping, and visual design while you guide the vision.

## Meet the AI Team

Your partners consist of specialized agents, each with a distinct role. The **Project Manager (PM)** is your single point of entry—they orchestrate the rest of the team.

| Agent | Role | Tier | Model |
|-------|------|------|-------|
| **PM** | Project Manager — workflow orchestration, dispatch, quality gates | high | inherit |
| **design-lead** | Design system architect — visual language, tokens, and component architecture | high | inherit |
| **i18n-specialist** | Owns locale configuration, locale-specific formatting, and text layout guidance | medium | inherit |
| **prototype-engineer** | Interactive prototyping specialist — builds functional prototypes for testing | medium | inherit |
| **service-designer** | Service designer — end-to-end service experiences, journeys, and blueprints | medium | inherit |
| **storyteller** | Brand narrative lead — design principles, brand voice, and pattern consistency audits | medium | inherit |
| **typography-expert** | Typography expert — font selection, type systems, and visual hierarchy | medium | inherit |
| **ux-researcher** | User research specialist — interviews, usability testing, and synthesis | medium | inherit |
| **visual-designer** | Visual design execution — UI designs, mockups, and specifications | medium | inherit |

## Skills

- **accessibility-audit**: Defines automated WCAG 2.1 Level AA accessibility evaluation rules, DOM audit patterns, and remediation guidance using axe-core for UI components, templates, and web applications.
- **design-foundation**: Style-neutral procedure for deriving a project's own design system — from domain evidence to design principles, recorded design decisions, and a 3-layer token architecture (Primitive → Semantic ← [data-theme] → Component). Use when: establishing design principles for a new project, creating a project design guide, setting up a design token system, or reviewing a project's design foundation completeness.
- **design-review**: Reviews an implemented UI (prototype or shipped screens) against the project's design SSOT and user journeys, and drives remediation of the issues found — design-system conformance, interaction affordances, user-journey walkthroughs, and an all-agent UI/UX critique session with a shared evidence-based issue log. Use when: reviewing an implemented UI for design conformance or running a gated UI/UX remediation loop.
- **service-design**: Designs end-to-end service experiences including customer journeys, service blueprints, and operational processes. Use when: mapping customer experiences, optimizing touchpoints, aligning frontstage and backstage operations, or improving service delivery.
- **token-usage-lint**: Lint procedure that scans co-design UI code for hardcoded design values (raw hex colors, rgb()/hsl() literals, raw px spacing) that bypass the tokens.json SSOT. Use when: reviewing generated UI code, auditing for hardcoded design values, or checking design token compliance in playground demos and handoff artifacts.
- **ui-ux-design-intelligence**: Provides comprehensive UI/UX design capabilities including design system creation, component design, visual hierarchy, and user-centered design principles. Use when: building design systems, creating visual designs, designing UI components, or establishing design specifications.

See [docs/user-guide.md](docs/user-guide.md) for a practical, task-oriented walkthrough of when to use each agent and skill, the workflow phases, and where deliverables are saved.

### Design Tokens & Playground

- **`tokens.json`** — the design-token SSOT (color, typography, spacing, borderRadius, shadow), compiled by `scripts/compile-tokens.ts` into CSS custom properties and typed TS constants. Theme presets (`dark`, `high-contrast`) live under the reserved `themes` key and compile to `[data-theme="<name>"]` CSS blocks — consumers switch themes via the `data-theme` attribute; layout tokens are theme-invariant ([DESIGN-R2]).
- **`playground/`** — a minimal Vite dev server wired to the compiled tokens for live preview during design phases. See [playground/README.md](playground/README.md) for quickstart and the token wiring diagram; runs inside a scaffolded co-design project. See [docs/operations.md](docs/operations.md) for build, test, deploy, and rollback.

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
| [docs/operations.md](docs/operations.md) | Operator runbook - build, test, deploy, rollback, known limitations |
| [docs/accessibility.md](docs/accessibility.md) | Accessibility baseline - WCAG 2.1 AA target, audit procedure, i18n posture |
| [docs/third-party-notices.md](docs/third-party-notices.md) | Bundled dependency and asset notices |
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

1. **Discovery & Research:** The PM brings in the **ux-researcher** to gather insights.
2. **Design Strategy:** The **design-lead** defines the creative direction and design system.
3. **Creation:** The **visual-designer** and **service-designer** build out components and journeys.
4. **Prototyping:** The **prototype-engineer** creates interactive handoff materials.
5. **Review & Sync:** We use `/sync "commit message"` to safely commit and open a PR.

### C. Available Commands

Our daily operations are driven by slash commands (registered as Skills by Claude Code and Gemini CLI):

- `/sync "feat: ..."` — Full pipeline: memlog → changelog → audit → commit → PR.
- `/changelog "..."` — Add an entry to `CHANGELOG.md`.
- `/memlog "summary"` — Append a summary to today's session log.
- `/meeting-facilitation` — Run a structured, inline multi-agent discussion (skill; the legacy `/meeting` slash command is retired).

## Variant Type

**Type**: design

This variant focuses on UI/UX design, design systems, prototyping, and design handoff with specialized agents for visual design, service design, UX research, and prototyping.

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
