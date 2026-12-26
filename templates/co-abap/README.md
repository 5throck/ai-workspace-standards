---
sync_version: 1
content_hash: 7b15dcbea5cbc5c2c0c2b93bad3e43bb1e0c18d0aefc02144f1fc276a52ef0b8
---

# co-abap

> **Language**: **English** · [한국어](README_ko.md)
> **Status**: ✅ Stable — v1.0.0
> AI-assisted SAP ABAP development harness using the vsp MCP server. PM-led, multi-agent orchestration with specialized SAP module analysts (SD, MM, FI, CO, PP, LE), technical execution agents, and automated QA chains.

## Overview

Welcome to the **co-abap** workspace — your dedicated AI SAP ABAP development agent team. Optimized for collaborative work with Claude and Gemini AI assistants, this template gives you a full team of specialized AI agents ready to support your SAP development projects from day one. Following a 6-step harness lifecycle (Triage → Business Analysis → Governance → Tech Design → Implementation → Finalization), six SAP module analysts and technical agents collaborate to deliver high-quality ABAP solutions.

## Quick Start

This is a stable variant of the workspace template. It inherits from `templates/common` and includes variant-specific customizations.

1. Clone/scaffold this variant template
2. Place the `vsp` binary (`vsp.exe` on Windows) in the project root
3. Configure SAP credentials in `.env`
4. Activate git hooks: `git config core.hooksPath .githooks`
5. Open with a PM triage request — hand your request to the PM in plain language
   (the `/triage <request>` workflow convention; the PM classifies it, creates the
   task file, and dispatches parallel research — see [docs/user-guide.md](docs/user-guide.md))

### For Claude Code users:

See `CLAUDE.md` for detailed instructions.

### For Gemini CLI users:

See `GEMINI.md` for detailed instructions.

**Supported platforms** (instruction surfaces, per the `platform_surfaces` registry): Claude Code (`CLAUDE.md`); Gemini and Gemini CLI (the legacy Google path); Antigravity (`GEMINI.md`); Codex (`CODEX.md`, `.codex/`); Hermes (`HERMES.md`, `.hermes/`).

**Hosts and providers**: **Orca** is a supported host harness — it launches any of these tools, reads their instruction files, and owns no instruction file, skill mirror, command mirror or hook file of its own (ADR-0114); tier-pinned launches go through `bun scripts/orca-dispatch.ts` and the `orca_routes` registry. **OpenCode** is also a host, not a surface: it has no `OPENCODE.md` or `.opencode/` instruction directory, reads the `AGENTS.md` SSOT, is configured by `opencode.json`, and Orca reaches it as the `opencode-deepseek` / `opencode-zai` routes. **DeepSeek** (the `dsh` / `dsh-account` routes) and **Z.AI** (the `opencode-zai` route and the `zcode` harness) are hosted model providers, not platforms of their own; the `zcode` and `hermes` routes are unpinnable and need `--allow-unpinned`. Workspace guide: `docs/guides/orca-platform-integration.md`.

## Team Mission

**Mission:** To provide a comprehensive, multi-agent SAP ABAP development partnership.

We are designed to reduce context overload by delegating specific phases of work to specialized agents. Instead of chatting with a single omniscient AI, you act as the user or team lead collaborating with a full ABAP development team. Our goal is to handle business requirement analysis, technical design, code implementation, and quality verification — from SAP module experts to technical execution agents — delivering enterprise-grade ABAP solutions.

## Meet the AI Team

Your partners consist of specialized agents, each with a distinct role. The **Project Manager (PM)** is your single point of entry — they orchestrate the rest of the team.

| Agent | Role | Tier | Model |
|-------|------|------|-------|
| **PM** | Project Manager — workflow orchestration, dispatch, quality gates, lifecycle management | medium | inherit |
| **sd-analyst** | Sales & Distribution module analysis — activates on SD trigger keywords | medium | inherit |
| **mm-analyst** | Materials Management module analysis — activates on MM trigger keywords | medium | inherit |
| **fi-analyst** | Financial Accounting module analysis — activates on FI trigger keywords | medium | inherit |
| **co-analyst** | Controlling module analysis — activates on CO trigger keywords | medium | inherit |
| **pp-analyst** | Production Planning module analysis — activates on PP trigger keywords | medium | inherit |
| **le-analyst** | Logistics Execution module analysis — activates on LE trigger keywords | medium | inherit |
| **architect** | Technical Execution Lead — pattern selection, execution sequencing, DBA coordination | high | inherit |
| **code-writer** | ABAP implementation via WriteSource/EditSource, syntax check | low | inherit |
| **test-runner** | QA verification — unit tests, code coverage, ATC check | low | inherit |
| **dba** | Table/CDS/index design, SQL performance tuning, ERD normalization | medium | inherit |
| **devops-admin** | Transport management, infrastructure install, system audit | medium | inherit |
| **sap-investigator** | Codebase pattern scan, historical design extraction (read-only) | medium | inherit |
| **read-only-analyst** | Business data queries, AS-IS analysis with draft AC (read-only) | medium | inherit |
| **schema-inspector** | Table/CDS structure inspection, dependency maps (read-only) | medium | inherit |
| **interface-expert** | OData/RFC/IDoc interface design and connectivity validation | medium | inherit |
| **fiori-developer** | UI5/Fiori screen design and implementation | medium | inherit |
| **form-expert** | SAP Script, Smart Forms, Adobe Forms design and print programs | medium | inherit |
| **security-monitor** | Security policies enforcement and safe dependency audit | low | inherit |
| **gui-scripter** | BDC / VBS automation — LAST RESORT when no BAPI/OData/RFC alternative exists | low | inherit |
| **i18n-specialist** | Localization review, locale config, and translation-sync for locale mirrors (cross-cutting; outside the SAP delivery pipeline) | medium | inherit |

## Skills

- **abap-dev**: Specialized SAP ABAP development workflows — BAPI exploration, transport management, unit testing, performance analysis, impact architecture analysis, and documentation audits.
- **abap-code-review**: Clean ABAP review pass over naming, pretty-printer rules, and anti-patterns, with ATC cross-reference.
- **dump-monitor**: Standardized SAP system health check using ListDumps/GetDump to detect ABAP short dumps and route new findings into /triage.
- **performance-tuning**: Diagnose slow ABAP programs and expensive SQL statements using TraceExecution, ListSQLTraces, and GetCallGraph workflows.
- **post-write-chain**: Mandatory quality gate enforced after every WriteSource/EditSource/Activate: SyntaxCheck → RunUnitTests → GetCodeCoverage → RunATCCheck.
- **sap-co**: CO module process flows, table relationships, query patterns for cost centers, internal orders, CO-PA profitability analysis, and cost allocation.
- **sap-fi**: FI module process flows, table relationships, standard BAPIs for journal entries, account determination, G/L, accounts payable/receivable, and financial reporting.
- **sap-le**: LE module process flows, table relationships, query patterns for shipping, transport, warehouse management, delivery processing, and handling units.
- **sap-mm**: MM module process flows, table relationships, standard BAPIs for purchasing, goods receipt, material master, inventory, and procure-to-pay.
- **sap-pp**: PP module process flows, table relationships, query patterns for BOM, routing, production orders, MRP, and work center management.
- **sap-sd**: SD module process flows, table relationships, standard BAPIs for sales orders, deliveries, billing, pricing, and order-to-cash.
- **desktop-app-fallback**: Manual Post-Write QA chain for Claude Code Desktop App (hooks don't fire).
- **source-command-celebrate**: Celebrate the successful completion of a task to boost team morale.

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

1. **Triage & Research:** The PM classifies the request and dispatches immediate parallel research (sap-investigator + read-only-analyst + schema-inspector).
2. **Business Analysis:** Module analysts (SD, MM, FI, CO, PP, LE) define business requirements and Acceptance Criteria (AC).
3. **Governance & Approval:** PM reviews the PRD/AC and confirms scope. User approval required for high-risk changes.
4. **Tech Design & Implementation:** Architect selects the pattern and creates an execution plan, then code-writer implements the ABAP code.
5. **Verification:** test-runner executes the mandatory QA chain (SyntaxCheck → RunUnitTests → GetCodeCoverage → RunATCCheck).
6. **Review & Sync:** Use `/sync "commit message"` to safely commit and open a PR.

### C. Available Commands

Our daily operations are driven by the registered `/sync` skill and its companion commands:

- `/sync "feat: ..."` — Full pipeline: memlog → changelog → audit → commit → PR.
- `/changelog "..."` — Add an entry to `CHANGELOG.md`.
- `/memlog "summary"` — Append a summary to today's session log.
- `meeting-facilitation` skill — Run a structured, inline multi-agent discussion (explicit skill invocation; the legacy `/meeting` slash command was retired 2026-09-26).

Three further workflow steps are named conventions the **PM orchestrates** (not registered commands): **PM triage** (the `/triage <request>` shorthand — PM classifies the request, creates the task file, dispatches parallel research), the **post-write QA chain** (`/post-write` shorthand — SyntaxCheck → RunUnitTests → GetCodeCoverage → RunATCCheck, run manually when hooks are unavailable), and the **transport step** (`/transport` shorthand — PM dispatches devops-admin to create/release the CTS transport).

## Variant Type

**Type**: abap-development

This variant focuses on AI-assisted SAP ABAP development using the vsp MCP server, with PM-led multi-agent orchestration, six SAP module analysts (SD, MM, FI, CO, PP, LE), technical execution agents, and automated QA chains.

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
