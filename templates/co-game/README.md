---
sync_version: 1
content_hash: 404fb5328c4fa0ffc573e8f295bd3d3dbaab4ebbbe76a137095659655e1b763c
---

# co-game

> **Language**: **English** · [한국어](README_ko.md)
> **Status**: ✅ Stable — v1.0.0
> Game development variant for HTML5 Canvas games using Vanilla TypeScript. Specialized agents for game design, arcade/puzzle genres, visual art, sound, engine implementation, debugging, and testing, plus architecture planning, security monitoring, and tech-stack setup.

## Overview

Game development variant for HTML5 Canvas games using Vanilla TypeScript. Specialized agents for game design, arcade/puzzle genres, visual art, sound, engine implementation, debugging, and testing, plus architecture planning, security monitoring, and tech-stack setup. See docs/context.md for full architecture and standards.

## Quick Start

This is a stable variant of the workspace template. It inherits from `templates/common` and includes variant-specific customizations.

### For Claude Code users:

See `CLAUDE.md` for detailed instructions.

### For Gemini CLI users:

See `GEMINI.md` for detailed instructions.

**Supported platforms** (instruction surfaces, per the `platform_surfaces` registry): Claude Code (`CLAUDE.md`); Gemini and Gemini CLI (the legacy Google path); Antigravity (`GEMINI.md`); Codex (`CODEX.md`, `.codex/`); Hermes (`HERMES.md`, `.hermes/`).

**Hosts and providers**: **Orca** is a supported host harness — it launches any of these tools, reads their instruction files, and owns no instruction file, skill mirror, command mirror or hook file of its own (ADR-0114); tier-pinned launches go through `bun scripts/orca-dispatch.ts` and the `orca_routes` registry. **OpenCode** is also a host, not a surface: it has no `OPENCODE.md` or `.opencode/` instruction directory, reads the `AGENTS.md` SSOT, is configured by `opencode.json`, and Orca reaches it as the `opencode-deepseek` / `opencode-zai` routes. **DeepSeek** (the `dsh` / `dsh-account` routes) and **Z.AI** (the `opencode-zai` route and the `zcode` harness) are hosted model providers, not platforms of their own; the `zcode` and `hermes` routes are unpinnable and need `--allow-unpinned`. Workspace guide: `docs/guides/orca-platform-integration.md`.

## Team Mission

**Mission:** Game development variant for HTML5 Canvas games using Vanilla TypeScript. Specialized agents for game design, arcade/puzzle genres, visual art, sound, engine implementation, debugging, and testing, plus architecture planning, security monitoring, and tech-stack setup.

## Meet the AI Team

Your partners consist of specialized agents, each with a distinct role. The **Project Manager (PM)** is your single point of entry—they orchestrate the rest of the team.

| Agent | Role | Tier | Model |
|-------|------|------|-------|
| **PM** | Project Manager — workflow orchestration, dispatch, quality gates | high | inherit |
| **architect** | Design agent — produces implementation plans and technical specs. | high | inherit |
| **game-designer** | Universal game design agent — core loop, difficulty curves, rewards. | high | inherit |
| **arcade-designer** | Arcade specialist — entity AI, wave/stage systems, scoring, items. | high | inherit |
| **puzzle-designer** | Puzzle/board specialist — matching logic, turn systems, difficulty. | high | inherit |
| **designer** | UI/UX design agent — wireframes, component specs, design tokens. | medium | inherit |
| **game-developer** | Game implementation — Canvas engine, game loop, collision, entities. | low | inherit |
| **visual-artist** | Visual asset specs — sprites, animation frames, tile/board visuals. | medium | inherit |
| **sound-designer** | Procedural audio design — SFX, BGM loops, Web Audio effect chains. | medium | inherit |
| **game-debugger** | Game debugger — root-causes bugs, proposes fixes, repro tests. | medium | inherit |
| **test-runner** | QA and verification — runs tests, validates acceptance criteria. | medium | inherit |
| **security-monitor** | Security monitor — scans vulnerabilities, advisories, secret leaks. | medium | inherit |
| **stack-setup** | Stack setup — environment config, build setup, stack recovery. | low | inherit |
| **i18n-specialist** | Locale config, locale-specific formatting, and text layout guidance for locale mirrors (common extends-stub; outside the game pipeline) | medium | inherit |

## Skills

- **code-review**: Conducts thorough code reviews focusing on correctness, maintainability, security, and best practices.
- **refactoring**: Improves code structure and design while preserving behavior using systematic refactoring techniques.
- **test-driven-development**: Implements software using Test-Driven Development (TDD) methodology with red-green-refactor cycle.
- **sound-synth**: Procedural 8-bit retro sound effect and audio synthesis rules using Web Audio API and jsfxr parameter specifications for games and interactive web apps.
- **arcade-physics**: Arcade physics rules — deterministic fixed-timestep integration, collision response, and genre-tuned movement constants for Canvas games.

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
| [docs/accessibility.md](docs/accessibility.md) | Accessibility baseline - shared audit skill, current coverage, i18n posture |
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

**Type**: game

This variant focuses on HTML5 Canvas game development using Vanilla TypeScript with genre-specialized design agents.

> **✅ Stable variant** — ready for production use.

Promoted from beta on 2026-08-12. See `variant.json` for lifecycle history.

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
