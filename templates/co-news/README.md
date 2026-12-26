---
sync_version: 1
content_hash: 8d9313a42aa6bbd4205c18485cf6ebacad7a73fe17373855e84f9bd9bfe0c5ee
---

# co-news

> **Language**: **English** · [한국어](README_ko.md)
> **Status**: ✅ Stable — v0.1.0
> Business/finance journalism variant for economics reporters covering listed companies — synthesizes regulator financial disclosures (DART via the k-dart skill under the KR country profile in docs/countries/) and commercial-law research (k-law under KR) into fact-checked, naturally human-written articles (output language follows project i18n settings; the KR profile defaults to ko) with financial infographics for readers including listed-company IR staff, CFOs/executives, and PE/VC/bank finance professionals.

## Overview

Business/finance journalism variant for economics reporters covering listed companies — synthesizes regulator financial disclosures (DART via the k-dart skill under the KR country profile in docs/countries/) and commercial-law research (k-law under KR) into fact-checked, naturally human-written articles (output language follows project i18n settings; the KR profile defaults to ko) with financial infographics for readers including listed-company IR staff, CFOs/executives, and PE/VC/bank finance professionals. See docs/context.md for full architecture and standards.

## Quick Start

This is a stable variant of the workspace template. It inherits from `templates/common` and includes variant-specific customizations.

### For Claude Code users:

See `CLAUDE.md` for detailed instructions.

### For Gemini CLI users:

See `GEMINI.md` for detailed instructions.

**Supported platforms** (instruction surfaces, per the `platform_surfaces` registry): Claude Code (`CLAUDE.md`); Gemini and Gemini CLI (the legacy Google path); Antigravity (`GEMINI.md`); Codex (`CODEX.md`, `.codex/`); Hermes (`HERMES.md`, `.hermes/`).

**Hosts and providers**: **Orca** is a supported host harness — it launches any of these tools, reads their instruction files, and owns no instruction file, skill mirror, command mirror or hook file of its own (ADR-0114); tier-pinned launches go through `bun scripts/orca-dispatch.ts` and the `orca_routes` registry. **OpenCode** is also a host, not a surface: it has no `OPENCODE.md` or `.opencode/` instruction directory, reads the `AGENTS.md` SSOT, is configured by `opencode.json`, and Orca reaches it as the `opencode-deepseek` / `opencode-zai` routes. **DeepSeek** (the `dsh` / `dsh-account` routes) and **Z.AI** (the `opencode-zai` route and the `zcode` harness) are hosted model providers, not platforms of their own; the `zcode` and `hermes` routes are unpinnable and need `--allow-unpinned`. Workspace guide: `docs/guides/orca-platform-integration.md`.

## Team Mission

**Mission:** Business/finance journalism variant for economics reporters covering listed companies — synthesizes regulator financial disclosures (DART via the k-dart skill under the KR country profile in docs/countries/) and commercial-law research (k-law under KR) into fact-checked, naturally human-written articles (output language follows project i18n settings; the KR profile defaults to ko) with financial infographics for readers including listed-company IR staff, CFOs/executives, and PE/VC/bank finance professionals.

## Meet the AI Team

Your partners consist of specialized agents, each with a distinct role. The **Project Manager (PM)** is your single point of entry—they orchestrate the rest of the team.

| Agent | Role | Tier | Model |
|-------|------|------|-------|
| **PM** | Project Manager — workflow orchestration, dispatch, quality gates | medium | inherit |
| **fact-checker** | Fact-checker - the newsroom's citation gatekeeper | medium | inherit |
| **financial-analyst** | Financial analyst - runs the k-dart skill against DART filings (KR country profile) to produce articl | medium | inherit |
| **legal-researcher** | Legal researcher - runs the k-law skill against the National Law Information Cen | medium | inherit |
| **reporter** | Reporter - drafts the article headline, lead, and body strictly from the fact-ch | medium | inherit |
| **style-editor** | Style editor - runs the AI-tell reduction pass and house-style conformance pass  | medium | inherit |
| **visual-editor** | Visual editor - turns the financial-analyst's narrative brief into inline SVG fi | medium | inherit |
| **i18n-specialist** | Owns locale configuration, locale-specific formatting, and text layout guidance | medium | inherit |

## Skills

- **ai-tell-reduction**: 
- **financial-infographic-svg**: 
- **financial-journalism-style**: 
- **financial-narrative-brief**: 
- **source-verification-ledger**: 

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
- `/meeting` — retired 2026-09-26; invoke the `meeting-facilitation` skill explicitly for a structured, inline multi-agent discussion.

## Variant Type

**Type**: collaboration

This variant focuses on General work, research, documentation, and project coordination.

> **✅ Stable variant** — ready for production use.

Promoted from beta on 2026-11-30. See `variant.json` for lifecycle history.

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
