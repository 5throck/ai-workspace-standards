---
sync_version: 1
content_hash: 188a2dd5e18ee11d64d0da7453730a9159b2af4f682ee74989c90095b02ab38d
---

# co-deck

> **Language**: **English** · [한국어](README_ko.md)
> **Status**: ✅ Stable — v0.2.3
> Lecture and presentation material production variant — 11-stage AI workflow from research to print-ready PDF, plus an independent H-Stage handbook pipeline. Includes 14 agents (1 PM orchestrator + 10 slide-pipeline specialists + 2 handbook specialists + 1 i18n-specialist) covering research, source verification, content, design, image curation, diagram/chart generation, HTML build (6 themes), layout measurement, PDF export, and handbook authoring/review.

## Overview

Lecture and presentation material production variant — 11-stage AI workflow from research to print-ready PDF, plus an independent H-Stage handbook pipeline. Includes 14 agents (1 PM orchestrator + 10 slide-pipeline specialists + 2 handbook specialists + 1 i18n-specialist) covering research, source verification, content, design, image curation, diagram/chart generation, HTML build (6 themes), layout measurement, PDF export, and handbook authoring/review. See docs/context.md for full architecture and standards.

## Quick Start

This is a stable variant of the workspace template. It inherits from `templates/common` and includes variant-specific customizations.

### For Claude Code users:

See `CLAUDE.md` for detailed instructions.

### For Gemini CLI users:

See `GEMINI.md` for detailed instructions.

**Supported platforms** (instruction surfaces, per the `platform_surfaces` registry): Claude Code (`CLAUDE.md`); Gemini and Gemini CLI (the legacy Google path); Antigravity (`GEMINI.md`); Codex (`CODEX.md`, `.codex/`); Hermes (`HERMES.md`, `.hermes/`).

**Hosts and providers**: **Orca** is a supported host harness — it launches any of these tools, reads their instruction files, and owns no instruction file, skill mirror, command mirror or hook file of its own (ADR-0114); tier-pinned launches go through `bun scripts/orca-dispatch.ts` and the `orca_routes` registry. **OpenCode** is also a host, not a surface: it has no `OPENCODE.md` or `.opencode/` instruction directory, reads the `AGENTS.md` SSOT, is configured by `opencode.json`, and Orca reaches it as the `opencode-deepseek` / `opencode-zai` routes. **DeepSeek** (the `dsh` / `dsh-account` routes) and **Z.AI** (the `opencode-zai` route and the `zcode` harness) are hosted model providers, not platforms of their own; the `zcode` and `hermes` routes are unpinnable and need `--allow-unpinned`. Workspace guide: `docs/guides/orca-platform-integration.md`.

## Team Mission

**Mission:** Lecture and presentation material production variant — 11-stage AI workflow from research to print-ready PDF, plus an independent H-Stage handbook pipeline. Includes 14 agents (1 PM orchestrator + 10 slide-pipeline specialists + 2 handbook specialists + 1 i18n-specialist) covering research, source verification, content, design, image curation, diagram/chart generation, HTML build (6 themes), layout measurement, PDF export, and handbook authoring/review.

## Meet the AI Team

Your partners consist of specialized agents, each with a distinct role. The **Project Manager (PM)** is your single point of entry—they orchestrate the rest of the team.

| Agent | Role | Tier | Model |
|-------|------|------|-------|
| **PM** | Project Manager — workflow orchestration, dispatch, quality gates | Medium | inherit |
| **version** | Version snapshots before any edit; restores prior states on demand | low | inherit |
| **research** | Gathers web sources and organizes content for storyline design | medium | inherit |
| **source-verifier** | Validates research URLs; produces source-verification.md + Trust Score | medium | inherit |
| **storyline** | Writes storyline.md and slide_deck.md with per-slide content | medium | inherit |
| **design** | Locks color palette, fonts, and layout into design_spec.md | medium | inherit |
| **image-curator** | Searches and downloads license-clear images for each slide | medium | inherit |
| **diagram-specialist** | Generates SVG concept diagrams and data charts from visual_spec | medium | inherit |
| **html-build** | Generates lecture HTML from slide_deck.md and design_spec.md | medium | inherit |
| **measure** | Validates 4-layer spec merge and prepares PDF layout (Playwright-free) | medium | inherit |
| **pdf-export** | Generates sample and full PDF from slidedata via pdf-lib | medium | inherit |
| **handbook-writer** | Writes handbook chapters, course overview, and instructor guide | medium | inherit |
| **handbook-reviewer** | Quality gate — runs validation scripts and applies fixes | medium | inherit |
| **i18n-specialist** | Localization review, locale config, and translation-sync for locale mirrors (common extends-stub; outside the slide/handbook pipelines) | medium | inherit |

## Skills

- **version**: Manages version snapshots of lecture files. Auto-backs up files before edits and restores prior versions on demand.
- **research**: Source collection and ideation for lecture materials. Confirms topic/audience, performs web research, writes research_notes.md.
- **storyline**: Designs lecture storyline and slide deck composition. Produces storyline.md and slide_deck.md.
- **design**: Locks visual design style. Decides layout, color palette, font family and saves design_spec.md.
- **html-build**: Generates HTML slides from slide_deck.md and design_spec.md. Applies theme, binds images, inserts special pages.
- **prep-pdf**: Playwright-free PDF preparation. Resolves the 4-layer spec merge, validates fonts, outputs a layout summary.
- **pdf-export**: Generates PDF from slide data using pdf-lib. Extracts slidedata, runs sample then full PDF generation.
- **slide-layout-gate**: Slide content conformance gate. Runs estimate-layout.ts --lint against the merged spec's content constraints; exit 1 blocks PDF export.
- **theme-authoring**: Entry point for creating a new co-deck theme or style. Dispatches Style Workflow or T-Stage.
- **handbook**: Provided by the common template via inherits_common (promoted 2026-08-30). Document production workflow — generates searchable, themed handbooks as static sites. H-Stage pipeline (H-0 through H-7).
- **presenter-mode**: Dual-window presenter state synchronization using browser BroadcastChannel API.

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

**Type**: lecture

This variant focuses on lecture and presentation material production — from research to print-ready PDF, plus themed handbooks as static sites.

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
