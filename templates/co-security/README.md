---
sync_version: 1
content_hash: 056bf66b97b0815faf462c01009036910280c261a5097a228e0b98e252e9bb52
---

# co-security

> **Language**: **English** · [한국어](README_ko.md)
> **Status**: ✅ Stable — v1.0.0
> Security review and engineering workflow variant for Red Team operations, threat modeling, penetration testing, and cross-platform patch automation. Includes specialized security agents covering red team leadership, threat modeling, pentesting, patch engineering, and report writing.

## Overview

Welcome to the **Co-Security** workspace—your dedicated AI red team and threat modeling agent team. Optimized for collaborative work with Claude and Gemini AI assistants, this template gives you a full team of specialized AI agents ready to support your projects from day one. See `docs/context.md` for full architecture and standards.

## Quick Start

This is a stable variant of the workspace template. It inherits from `templates/common` and includes variant-specific customizations.

### For Claude Code users:

See `CLAUDE.md` for detailed instructions.

### For Gemini CLI users:

See `GEMINI.md` for detailed instructions.

**Supported platforms** (instruction surfaces, per the `platform_surfaces` registry): Claude Code (`CLAUDE.md`); Gemini and Gemini CLI (the legacy Google path); Antigravity (`GEMINI.md`); Codex (`CODEX.md`, `.codex/`); Hermes (`HERMES.md`, `.hermes/`).

**Hosts and providers**: **Orca** is a supported host harness — it launches any of these tools, reads their instruction files, and owns no instruction file, skill mirror, command mirror or hook file of its own (ADR-0114); tier-pinned launches go through `bun scripts/orca-dispatch.ts` and the `orca_routes` registry. **OpenCode** is also a host, not a surface: it has no `OPENCODE.md` or `.opencode/` instruction directory, reads the `AGENTS.md` SSOT, is configured by `opencode.json`, and Orca reaches it as the `opencode-deepseek` / `opencode-zai` routes. **DeepSeek** (the `dsh` / `dsh-account` routes) and **Z.AI** (the `opencode-zai` route and the `zcode` harness) are hosted model providers, not platforms of their own; the `zcode` and `hermes` routes are unpinnable and need `--allow-unpinned`. Workspace guide: `docs/guides/orca-platform-integration.md`.

## Team Mission

**Mission:** To provide a comprehensive, multi-agent security engagement partnership.

We are designed to reduce context overload by delegating specific phases of work to specialized agents. Instead of chatting with a single omniscient AI, you act as the user or team lead collaborating with a full product team. Our goal is to handle the scoping, threat modeling, exploitation, and patching while you guide the vision.

## Meet the AI Team

Your partners consist of specialized agents, each with a distinct role. The **Project Manager (PM)** is your single point of entry—they orchestrate the rest of the team.

| Agent | Role | Tier | Model |
|-------|------|------|-------|
| **PM** | Project Manager — workflow orchestration, dispatch, quality gates | high | inherit |
| **red-team-lead** | Attack methodology owner | high | inherit |
| **threat-modeler** | STRIDE analysis, MITRE ATT&CK mapping, and risk scoring | high | inherit |
| **pentester** | Hands-on vulnerability discovery and PoC development | medium | inherit |
| **patch-engineer** | Ansible-based cross-platform patch automation (Windows/macOS/Linux via SSH) | medium | inherit |
| **report-writer** | Pentest reports and executive summaries | medium | inherit |
| **i18n-specialist** | Locale config, locale-specific formatting, and text layout guidance for locale mirrors (common extends-stub; outside the engagement pipeline) | medium | inherit |

## Skills

- **sarif-exporter**: Exports security scan results, threat matrices, and vulnerability findings into standard SARIF v2.1.0 (Static Analysis Results Interchange Format) JSON reports.
- **stride-threat-matrix**: Automated STRIDE threat matrix generation and DREAD risk scoring framework for architecture, API endpoints, data flows, and infrastructure models.
- **verify-authorization**: Hard gate that confirms a signed authorization document exists and contains all required fields before allowing any Phase 1+ (recon, exploitation, patching) activity to proceed. Blocks work if authorization is missing or incomplete.
- **finding-reconciliation**: Merges duplicate and overlapping security findings from multiple scan passes and tools into one deduplicated finding set keyed by code location and rule identity, ready for reporting and SARIF export.
- **samm-maturity**: OWASP SAMM maturity self-assessment producing a scored 15-stream posture roadmap across five business functions with a three-level maturity rubric.
- **spdx-sbom**: SPDX 2.3 (ISO/IEC 5962) Software Bill of Materials generation from dependency manifests, producing standard JSON SBOMs for compliance and vulnerability analysis.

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

1. **Authorization Gate:** The PM enforces the `verify-authorization` skill before any activity.
2. **Threat Modeling:** The **Threat Modeler** maps the attack surface.
3. **Exploitation:** The **Red Team Lead** and **Pentester** perform authorized testing.
4. **Remediation & Reporting:** The **Patch Engineer** deploys fixes and the **Report Writer** documents findings.
5. **Review & Sync:** We use `/sync "commit message"` to safely commit and open a PR.

### C. Available Commands

Our daily operations are driven by slash commands (registered as Skills by Claude Code and Gemini CLI):

- `/sync "feat: ..."` — Full pipeline: memlog → changelog → audit → commit → PR.
- `/changelog "..."` — Add an entry to `CHANGELOG.md`.
- `/memlog "summary"` — Append a summary to today's session log.
- `meeting-facilitation` — Run a structured, inline multi-agent discussion (skill; the legacy `/meeting` slash command is retired).

### E. Deliverable Locations

- `docs/threat-models/` — STRIDE tables, attack trees, MITRE ATT&CK mappings.
- `docs/findings/` — Vulnerability finding tickets (`FIND-NNNN.md`) with CVSS scores.
- `docs/reports/` — Pentest reports and executive summaries.
- `playbooks/PATCH-NNNN.yml` — One Ansible playbook per finding, authored by the **Patch Engineer** at engagement time. This repository ships no `playbooks/` tree.
- `docs/patches/PATCH_LOG.md` — Engagement log of patch actions, kept by the **Patch Engineer** from the first remediation onward. This repository ships no repository-root `PATCH_LOG.md`.

For a task-oriented walkthrough (scenario → agent lookup, phase structure, deliverable paths), see [`docs/user-guide.md`](docs/user-guide.md).

## Variant Type

**Type**: security

This variant focuses on security review, pentesting, threat modeling, and patch engineering.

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
