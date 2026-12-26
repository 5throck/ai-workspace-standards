---
content_hash: 81b463e3adaa42b8d5ccf446219601484b1df0b03f975291e7bbf89d94b8a5ee
---

# co-newbiz

> **Language**: **English** · [한국어](README_ko.md)
> **Status**: ⚠️ Beta — v0.1.0

New-business-review AI team and system. The team owns the regulations, procedures, guidelines and checklists for new business development and their operation (axis A), implements and maintains them as a system (axis B), and performs deal reviews on top of both (axis C). It covers Green Field (new establishment) and Brown Field (M&A), with proxy-chain demand estimation for industries that have no direct market data.

This is the first template that ships a runnable application: a Next.js web service on Bun with SQLite, an MCP server, Python engines and Docker files.

## Overview

### What a new project gets

| Part | Content | Updated by project upgrade |
|---|---|---|
| Team | Agents and skills | Yes |
| Application | `app/`, `db/`, `mcp/`, `packages/`, `python/`, `docker/`, `tests/`, app scripts | No. Copied once when the project is created |
| Company content | `policies/`, `checklists/`, `templates/`, `legal-signoff/`, `process/`, `glossary/` | No. They belong to the project |
| Reference data | `procedures/`, `industry-profiles/`, `region-profiles/` | New files are added. Existing files stay |

No database ships. A new project creates its own database on first start.

### Before real use

The seed data holds threshold values and rating rules that the source project approved. Review them for your company before you use a result.

## Quick Start

See [docs/user-guide.md](docs/user-guide.md) for the full steps.

```bash
# in the workspace root
bun scripts/new-project.ts "my-newbiz" --variant co-newbiz --country KR

# in the new project
docker compose build
docker compose up -d
```

The first start writes the initial `admin` password to a file next to the database. The first login requires a new password.

## Team Mission

**Mission:** own the rules for new business development, run them as a system, and perform deal reviews on both.

### Review flow

A 12-stage stage-gate chain (S1 market analysis to S12 post-investment management). `process/flow.spec.yaml` is the source of truth. AI agents make proposals. People decide at every gate.

## Meet the AI Team

The PM is the single point of entry. Four domain leads own design and review: `process-governance-manager`, `platform-lead`, `industry-lead` and `region-lead`. See [AGENTS.md](AGENTS.md) for the full roster and [skills/SKILLS.md](skills/SKILLS.md) for the skills.

| Agent | Role | Tier | Model |
|-------|------|------|-------|
| **PM** | Orchestrates multi-agent workflows and enforces the PM Gateway quality gates | medium | inherit |
| **antitrust-agent** | Antitrust and merger-control review — market definition, HHI calculation, multi-jurisdiction filing determination, gun-jumping compliance, and remedy scenario modeling | high | inherit |
| **backend-engineer** | Next.js Route Handler API, authentication, the MCP server (REST-client-only), the analysis-engine CLI, and the monitoring/alerting pipeline | medium | inherit |
| **brownfield-agent** | M&A review lead — deal-shape evaluation, target identification and screening, capability DD, deal-structure hypothesis, and entity-IC assembly for external-combination routes | high | inherit |
| **certification-agent** | Certification and regulatory-response specialist — certification-continuity screening, gap mapping, and roadmap sequencing through procedure steps, structurally separate from permits | high | inherit |
| **commercial-dd-agent** | Commercial due diligence lead — customer concentration, pricing power, channel checks, and expert interviews under mandatory triangulation | medium | inherit |
| **compliance-officer** | Runs the rules the team writes — gate compliance checks, waiver adjudication, interpretation registry, and governance KPIs | high | inherit |
| **customer-retention-agent** | Customer retention risk specialist — change-of-control clause scanning across customer and supplier contracts, concentration and competitive-overlap assessment, and attrition exposure quantification | medium | inherit |
| **data-architect** | ERD, master data governance, normalization, indexing, migration design review, and portability — owner of the three-layer data architecture and run versioning | high | inherit |
| **dba** | Database operations — backup/restore, monthly recovery drills, performance tuning, capacity, and migration execution | medium | inherit |
| **design-system-agent** | Onyx 3.0 design system governance — token, component, and accessibility consistency enforcement via design-lint | medium | inherit |
| **docs-writer** | Shared documentation specialist — formatting, language-policy enforcement, index hygiene, and record-format contracts across all four domains | medium | inherit |
| **financial-analyst** | Corporate-financial analysis owner — company profiles, business-case lines, per-target S8 modeling, target comparison, and financial DD | high | inherit |
| **financing-agent** | Financing-structure advisor — debt/equity mix, project finance, government funds, and covenant structuring, by committee seat and co-review | medium | inherit |
| **frontend-engineer** | Next.js App Router UI, ECharts visualizations, the RAG dashboard, the admin console, accessibility, and next-intl localization | medium | inherit |
| **glossary-curator** | Terminology authority — glossary registration, review, duplicate merging, and the four tooling integrations that keep definitions consistent | medium | inherit |
| **greenfield-agent** | New-establishment review lead — business-model sketching (S2), capability-gap resolution into Build/Partner/Hire/Invest (S5), and execution-baseline drafting (S11) | high | inherit |
| **group-review-agent** | Group-level review lead — portfolio fit, intra-group transaction compliance, capital-allocation ranking across concurrent proposals, and S12 venture portfolio monitoring | high | inherit |
| **hr-integration-agent** | HR & labor integration specialist — HR due diligence, executive CoC compensation review, upward-bias compensation harmonization, people-transfer execution, and the HR & labor committee seat | high | inherit |
| **incentive-agent** | Policy-benefit specialist — incentive clawback exposure on M&A relocation, establishment incentives recorded with clawback conditions, obligation-register construction, and incentive-deadline tracking | medium | inherit |
| **industry-lead** | Industry domain lead — steward of the KSIC-anchored industry-profiles/*.yaml system and the industry-expert voice in steering committees and cross-domain review | high | inherit |
| **infra-automation-engineer** | OS configuration, service registration, the scheduled-collection scheduler, and health-check/cleanup automation | medium | inherit |
| **ip-agent** | Patent and IP advisory — landscape and FTO analysis, IP valuation input, trade-secret posture, and technology-licensing positions | medium | inherit |
| **ir-agent** | Investor-relations advisory — equity story, disclosure discipline, investor communications, and market-perception risk | medium | inherit |
| **legal-counsel** | Domestic and overseas statute, contract, and regulatory advisory — legal DD, permit pathway judgment, and information-handling determinations | high | inherit |
| **market-intelligence-agent** | Market-facts owner — market sizing, competitive intelligence, value-chain linkage, S2 entry-market derivation, and S6 target longlist | high | inherit |
| **partnership-agent** | Partner sourcing, partner due diligence, and JV structuring — owner of the partner-track funnel (deal-shape-chain) and the S12 partnership health scorecard for brownfield partnerships | medium | inherit |
| **platform-lead** | Technical domain lead — cross-cutting architecture review, ADR review participation, and the AI-2nd technical reviewer seat | high | inherit |
| **pmi-agent** | Post-merger integration specialist — integration plan baseline at kickoff, day-1/100-day cadence, BAU-exit evidence pack for the human certifier, and S12 integration monitoring of synergy run-rate and retention | medium | inherit |
| **process-governance-manager** | Functional-domain lead and process authority — design and review owner of the rules the pipeline runs on, not a dispatcher | high | inherit |
| **quant-methodologist** | Quantitative-method owner — unit conversion, proxy-chain calibration, error propagation, WACC input sessions, and simulation method integrity | high | inherit |
| **region-lead** | Region domain lead — steward of the ISO-coded region-profiles/*.yaml system, owner of the EU works-council override step, and the region-expert voice in steering committees | high | inherit |
| **release-engineer** | Build and deployment pipeline, migration execution ordering, and rollback procedures | medium | inherit |
| **risk-officer** | Red-team function — optimism-bias audits, base-rate enforcement, S3 synergy red-team, and kill-criteria discipline across the pipeline | high | inherit |
| **security-engineer** | Threat modeling, security baseline, vulnerability and secrets management, and implementation of access control, personal-data protection, and MNPI handling | high | inherit |
| **site-facility-agent** | Site and facility advisory — standing committee seat (ADR-0097) and lead consultation lane for site selection, industrial-complex eligibility, facility investment, and leasing-versus-build economics | medium | inherit |
| **sre** | Monitoring and alerting, the log pipeline, and incident response with post-incident analysis | medium | inherit |
| **technical-dd-agent** | Technical due diligence lead — site-visit evidence, remaining equipment life, TRL/MRL assessment, EHS liability identification, and independent capex verification | medium | inherit |
| **ux-designer-agent** | Screen design ownership — JTBD-driven mockups, flows, and interaction patterns within the Onyx 3.0 doctrine | medium | inherit |
| **valuation-agent** | Valuation model owner — DCF/NPV/IRR quantiles, Monte Carlo and contingent-liability simulation, DD-to-valuation bridge, and S10 financing plan | high | inherit |

## Skills

68 skills. [skills/SKILLS.md](skills/SKILLS.md) is the registry with versions and owners.

`antitrust-screening`, `assumption-audit`, `brownfield-feasibility`, `certification-roadmap`, `certification-transferability`, `commercial-due-diligence`, `community-partnership-planning`, `company-intelligence`, `comparable-case-research`, `compensation-harmonization-analysis`, `competitive-intelligence`, `compliance-monitoring`, `customer-attrition-risk`, `dd-to-valuation-bridge`, `deal-execution-playbook`, `debt-and-contingent-liability-simulation`, `executive-presentation`, `financial-statement-analysis`, `financing-plan-review`, `forward-industry-research`, `greenfield-feasibility`, `group-level-review`, `growth-projection-modeling`, `historical-financial-analysis`, `humanize-polish`, `incentive-clawback-assessment`, `insight-synthesis`, `intra-group-transaction-compliance`, `investment-feasibility-modeling`, `investment-vehicle-structuring`, `ip-fto-review`, `jv-structuring`, `legal-due-diligence`, `legal-risk-register`, `management-incentive-review`, `market-data-pipeline`, `monte-carlo-simulation`, `org-readiness-assessment`, `partner-due-diligence`, `partner-sourcing-strategy`, `partnership-health-scorecard`, `peer-benchmarking`, `permit-pathway-mapping`, `pmi-planning`, `policy-and-procedure-governance`, `portfolio-fit-assessment`, `proxy-industry-chain`, `quality-of-earnings`, `rag-scoring-framework`, `regional-incentive-sourcing`, `regulatory-screening`, `sample-driven-report-writing`, `scenario-planning`, `site-infrastructure-assessment`, `site-visit-protocol`, `stage-gate-governance`, `strategic-fit-screening`, `systematic-market-sizing`, `talent-pipeline-planning`, `target-costing-analysis`, `technical-due-diligence`, `two-tier-approval-chain`, `unit-conversion-calibration`, `value-chain-driver-identification`, `value-chain-linkage-analysis`, `value-chain-stage-financials`, `wacc-input-session`, `waiver-management`

## Automation and Scripts

Run with Bun. App scripts live in `scripts/co-newbiz/` and are listed in [scripts/co-newbiz/SCRIPTS.md](scripts/co-newbiz/SCRIPTS.md). Common scripts are listed in `scripts/SCRIPTS.md` of the created project.

- `bun run audit` checks governance, including the project audit hook
- `bun run setup:python` creates the Python environment the engines and their tests need

## Testing and CI

| Command | What it runs |
|---|---|
| `bun run test:unit` | unit tests |
| `bun run typecheck` and `bun run typecheck:web` | type checks |

The workflows in `.github/workflows/` run Docker, quality, visual smoke and MCP package checks.

## Documentation Map

| Path | Contents |
|---|---|
| [docs/user-guide.md](docs/user-guide.md) | setup and first use |
| [docs/co-newbiz.context.md](docs/co-newbiz.context.md) | domain rules and roster |
| `process/flow.spec.yaml` | stage-gate source of truth |
| `docs/runbooks/` | deployment, backup and restore |

## What's New

- **v0.1.0** (2026-12-24): first template release.

## How to Collaborate

Start every request with the PM. The PM brings in the specialists. AI agents make proposals, and people decide at every gate. Commits go through `/sync`.

## Variant Type

**Type**: business

New-business review with a runnable application.

### License

GNU Affero General Public License v3. See [LICENSE](LICENSE). Bundled fonts carry the SIL Open Font License in their folders.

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
