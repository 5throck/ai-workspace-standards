---
sync_version: 1
content_hash: 55a174678b6b316e63d23e48b86c621f80c1234ee23ae64f528a2e656f5d7948
---

# co-safety

> **Language**: **English** · [한국어](README_ko.md)
> **Status**: ✅ Stable — v0.1.0
> EHS (Environmental Health & Safety) AI Agent platform for South Korea regulatory compliance

## Overview

EHS (Environmental Health & Safety) AI Agent platform for South Korea regulatory compliance. See docs/context.md for full architecture and standards.

## Quick Start

This is a stable variant of the workspace template. It inherits from `templates/common` and includes variant-specific customizations.

### For Claude Code users:

See `CLAUDE.md` for detailed instructions.

### For Gemini CLI users:

See `GEMINI.md` for detailed instructions.

**Supported platforms** (instruction surfaces, per the `platform_surfaces` registry): Claude Code (`CLAUDE.md`); Gemini and Gemini CLI (the legacy Google path); Antigravity (`GEMINI.md`); Codex (`CODEX.md`, `.codex/`); Hermes (`HERMES.md`, `.hermes/`).

**Hosts and providers**: **Orca** is a supported host harness — it launches any of these tools, reads their instruction files, and owns no instruction file, skill mirror, command mirror or hook file of its own (ADR-0114); tier-pinned launches go through `bun scripts/orca-dispatch.ts` and the `orca_routes` registry. **OpenCode** is also a host, not a surface: it has no `OPENCODE.md` or `.opencode/` instruction directory, reads the `AGENTS.md` SSOT, is configured by `opencode.json`, and Orca reaches it as the `opencode-deepseek` / `opencode-zai` routes. **DeepSeek** (the `dsh` / `dsh-account` routes) and **Z.AI** (the `opencode-zai` route and the `zcode` harness) are hosted model providers, not platforms of their own; the `zcode` and `hermes` routes are unpinnable and need `--allow-unpinned`. Workspace guide: `docs/guides/orca-platform-integration.md`.

## Team Mission

**Mission:** EHS (Environmental Health & Safety) AI Agent platform for South Korea regulatory compliance

## Meet the AI Team

Your partners consist of specialized agents, each with a distinct role. The **Project Manager (PM)** is your single point of entry—they orchestrate the rest of the team.

| Agent | Role | Tier | Model |
|-------|------|------|-------|
| **msds-agent** | MSDS / Chemical Safety specialist — manages chemical substance data, GHS classif | medium | sonnet |
| **psm-agent** | Process Safety Management specialist — manages PHA, MOC, PSSR, and LOTO for high | medium | sonnet |
| **training-agent** | Safety and health education specialist — manages worker training plans, curricul | medium | sonnet |
| **battery-agent** | Secondary Battery Safety specialist — manages battery cell manufacturing safety, | medium | sonnet |
| **biotech-agent** | Biopharmaceutical CDMO & Bio-Lab Safety specialist — manages bioreactor SIP stea | medium | sonnet |
| **cosmetics-agent** | Cosmetics Safety specialist — manages cosmetics quality systems, CGMP batch rele | medium | sonnet |
| **datacenter-agent** | Data Center Safety specialist — manages hyperscale IT infrastructure safety, lit | medium | sonnet |
| **defense-agent** | Defense & Explosives Safety specialist — manages ammunition propellant mixing ES | medium | sonnet |
| **ehschem-agent** | Chemical Plant Safety specialist — refining/petrochemical/fine-chemicals plant operations | medium | sonnet |
| **ehsconst-agent** | Construction Safety specialist — Korean construction industry safety mana | medium | sonnet |
| **food-agent** | Food & Beverage Safety specialist — manages food safety systems, HACCP CCP monit | medium | sonnet |
| **gasterm-agent** | Gas Terminal Safety specialist — LNG/LPG/hydrogen base and filling-station safety management per the High-Pressure Gas Safety Control Act | medium | sonnet |
| **gcp-agent** | Good Clinical Practice specialist — clinical trial management, IRB, informed con | medium | sonnet |
| **gdp-agent** | Good Distribution Practice specialist — pharmaceutical supply chain, storage, tr | medium | sonnet |
| **glp-agent** | Good Laboratory Practice specialist — non-clinical safety studies, MFDS + ME + O | medium | sonnet |
| **gmp-agent** | Good Manufacturing Practice (GMP) specialist — manages pharmaceutical quality sy | medium | sonnet |
| **gvp-agent** | Good Pharmacovigilance Practice specialist — post-market drug safety surveillanc | medium | sonnet |
| **logistics-agent** | Port Logistics & Automated Warehouse Safety specialist — manages port crane lift | medium | sonnet |
| **meddevice-agent** | Medical Device Safety specialist — KGMP-MD + ISO 13485 + ISO 14971 | medium | sonnet |
| **powergen-agent** | Power Generation Safety specialist — thermal/renewable power plant safety management per the Electric Utility Act + electrical safety regulations | medium | sonnet |
| **railway-agent** | Railway & Transit Infrastructure Safety specialist — manages 25kV catenary high- | medium | sonnet |
| **semicon-agent** | Semiconductor & Display Safety specialist — manages cleanroom EHS, special gas h | medium | sonnet |
| **shipbuilding-agent** | Shipbuilding & Offshore Safety specialist — manages ship tank confined space asp | medium | sonnet |
| **steelmaking-agent** | Steelmaking & Heavy Metals Safety specialist — manages molten metal furnace expl | medium | sonnet |
| **waste-agent** | Environmental Waste & Water Treatment Safety specialist — manages sewage H2S asp | medium | sonnet |
| **pm** | Chief Safety Officer (CSO) — governance routing, legal_basis gates, emergency override | medium | inherit |
| **safety-governance-manager** | Strategic safety governance —selects industry profiles, defines KPIs, approves p | high | opus |
| **safety-workflow-manager** | Harness Prompt agent —operational safety workflow execution, dynamic agent team  | high | opus |
| **asset-integrity-agent** | Asset integrity specialist; preventative maintenance and aging equipment managem | medium | sonnet |
| **audit-agent** | Safety audit and evidence traceability —finding documentation, corrective action | medium | sonnet |
| **compliance-agent** | Regulatory compliance validation —gap analysis, compliance checklists, and regul | medium | sonnet |
| **contractor-safety-agent** | Contractor safety management; onboarding and monitoring of external workers | medium | sonnet |
| **disaster-response-agent** | Disaster response specialist; handles natural disasters like typhoons and earthq | high | opus |
| **docs-writer** | Formats official documentation; enforces English-only policy and specific transl | medium | sonnet |
| **emergency-agent** | Emergency response —scenario classification, immediate protocol activation, CSO  | high | opus |
| **incident-investigation-agent** | Incident investigation and root cause analysis (RCA) specialist | medium | sonnet |
| **legal-agent** | Real-time legal interpretation and compliance advisory based on South Korean EHS | medium | sonnet |
| **occupational-health-agent** | Occupational health specialist; worker health examinations and environment monit | medium | sonnet |
| **reporting-agent** | Safety KPI reporting specialist; tracks TRIR, LTIR, and near-misses | medium | sonnet |
| **risk-assessment-agent** | Workplace risk assessment specialist —hazard identification, risk scoring, contr | medium | sonnet |
| **i18n-specialist** | Locale configuration, locale-specific formatting, and text layout guidance | medium | inherit |

## Skills

- **compliance-gap**: 
- **permit-to-work**: 
- **risk-assessment**: 
- **emergency-response**: 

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
- `meeting-facilitation` skill — Run a structured, inline multi-agent discussion (the legacy `/meeting` slash command is retired).

## Variant Type

**Type**: safety

This variant focuses on EHS / industrial-safety compliance — legal_basis-gated workflows, risk assessment, permit-to-work, emergency response, and regulatory audit trails.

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
