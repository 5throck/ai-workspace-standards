# AI Workspace Templates

![Template Version](https://img.shields.io/badge/version-0.36.0-blue)

This directory contains template variants for scaffolding new AI-assisted projects.
Select a variant when running `bun scripts/new-project.ts <name> --variant <variant>`.

## Template Structure

```
templates/
├── common/              # Shared infrastructure (all variants)
│   ├── .githooks/       # Git hooks
│   ├── .github/         # GitHub integration (CI/CD, dependabot)
│   ├── scripts/         # Automation scripts (dev-sync, test-runner, etc.)
│   └── docs/_examples/  # Reference documentation
├── co-develop/          # Software development variant
├── co-learning/         # Education / learning-operations variant (beta)
├── co-utility/          # Standalone utility/tool application variant (beta, adoption-only)
├── co-design/           # Design workflow variant
├── co-work/             # Collaboration variant
├── co-security/         # Security engagement variant
├── co-consult/          # Strategy consulting variant
├── co-price/            # Pricing management & consulting variant (beta)
├── co-newbiz/           # new-business review variant with a web application (beta)
├── co-deck/             # Lecture/presentation variant (stable)
├── co-game/             # Game development variant
├── co-export/           # Import/export trade compliance variant
├── co-news/             # business/finance journalism variant
├── co-abap/             # SAP ABAP development variant (stable)
├── co-hr/               # HR & labor-relations consulting variant
├── co-safety/           # EHS/GxP compliance platform variant (KR country profile included)
└── co-architect/        # Architecture-firm collaboration variant (beta, KR country profile included)
```

**How it works:** When scaffolding a new project, the script first copies `templates/common/` (shared infrastructure), then overlays the selected variant (variant-specific files override common files).

**Country-scoped skills:** `k-law`, `k-dart`, `k-kosis`, `k-opendata`, `k-ecos`, and `k-krx` are registered as KR-scoped in the `country_scoped_assets` section of `docs/workspace-schema.json` and are deployed only to projects scaffolded with target country `KR` (`--country KR`); region-neutral projects exclude them. See `common/docs/country-profiles.md` and ADR-0057 (`docs/adr/0057-country-profile-mechanism.md`).

## Available Variants

| Variant | Status | Description |
|---------|--------|-------------|
| [`co-develop`](co-develop/) | ✅ Stable | Software development workflow with 7 agents (pm, architect, code-writer, designer, security-monitor, stack-setup, test-runner) |
| [`co-learning`](co-learning/) | ⚠️ Beta | Learning and assessment workflow with 2 agents (pm, exam-bank-steward + common i18n-specialist) — bias-audited question banks and exam operations |
| [`co-utility`](co-utility/) | ⚠️ Beta | Standalone utility/tool workflow with 5 agents (pm, backend, frontend, qa, security + common i18n-specialist) — multi-interface apps, runtime-output isolation, locale-matrix i18n, external-input security audits |
| [`co-design`](co-design/) | ✅ Stable | Design workflow with 8 agents (design pm, design-lead, prototype-engineer, service-designer, etc.) |
| [`co-work`](co-work/) | ✅ Stable | General collaboration workflow with 8 agents (pm, analyst, content-writer, ms365-expert, deck-builder, etc.) |
| [`co-security`](co-security/) | ✅ Stable | Security engagement workflow with 6 agents (pm, red-team-lead, pentester, threat-modeler, etc.) |
| [`co-consult`](co-consult/) | ✅ Stable | Strategy consulting with 11 agents and 19 domain skills |
| [`co-price`](co-price/) | 🔶 Beta | Multi-industry pricing management & consulting simulator with 15 agents (PM, finance-strategy-lead, cpa-auditor, pricing-strategist, market-intelligence-analyst, engagement-director) and 22 skills (harness-verification, trade-promotion-roi, pricing-governance, map-channel-enforcement) |
| [`co-newbiz`](co-newbiz/) | 🔶 Beta | New-business review with a PM, domain leads and specialists, and a runnable web application |
| [`co-deck`](co-deck/) | ✅ Stable | Lecture/presentation production with 13 agents and multi-theme HTML-to-PDF pipeline |
| [`co-game`](co-game/) | ✅ Stable | Game development for HTML5 Canvas with Vanilla TypeScript and 13 agents |
| [`co-export`](co-export/) | ✅ Stable | Import/export trade-compliance workflow with 10 agents (HS classification, export control, FTA origin, duty drawback, logistics, market entry, foreign regulation monitoring, trade documentation) |
| [`co-news`](co-news/) | ✅ Stable | Business/finance journalism with 7 agents (pm, fact-checker, financial-analyst, legal-researcher, reporter, style-editor, visual-editor) and DART/regulatory research integration via country profiles (KR profile ships DART/k-dart + k-law) |
| [`co-abap`](co-abap/) | ✅ Stable | SAP ABAP development with 20 agents (6 SAP module analysts, 12 technical specialists, pm) and ABAP-specific skills (post-write chain, performance tuning, dump monitoring) |
| [`co-hr`](co-hr/) | ✅ Stable | HR & labor-relations consulting with 12 agents (pm + 11 specialists: labor compliance, labor relations, safety & health, talent acquisition, compensation & benefits, performance management, L&D, career & succession, org design, change management, data analyst) and k-law/k-kosis regulatory research integration (k-law/k-kosis are KR-scoped skills - KR-target projects only) |
| [`co-safety`](co-safety/) | ✅ Stable | EHS/GxP compliance platform with 40+ agents (PM/CSO, emergency, compliance, legal, training, PSM, risk, incident investigation, audit, 15 industry domains, 5 GxP domains) and k-law regulatory research integration (Korea-only) |
| [`co-architect`](co-architect/) | 🔶 Beta | Architecture-firm collaboration with 23 agents across 5 teams (design, research, project coordination, engineering, platform engineering), ZWCAD/SketchUp CAD skills, and 6 named workflows (market-research to interior-execution); KR country profile included |

## Phase 1, 2 & 3 Advancements

The following 2026 Q3–Q4 roadmap enhancements have been integrated across template variants:

- **`generate-ide-rules.ts`**: Automatically generates `.cursorrules` and `.clauderules` context rules during scaffolding to sync IDE coding agents with project context (`co-develop`).
- **`zod-contract-gate`**: Mandates Zod runtime schema validation across internal API contract boundaries in `co-develop`.
- **`swe-solve`**: Autonomous 4-stage problem-solving workflow (Ingest & Inspect → Localization & Plan → Mutation & Test → Review & PR) in `co-develop`.
- **`compile-tokens.ts`**: Compiles `tokens.json` design tokens to CSS custom properties and TypeScript types in `co-design`.
- **`accessibility-audit`**: Automated WCAG 2.1 AA accessibility evaluation using axe-core in `co-design`.
- **`mece-logic-auditor`**: Structural MECE issue tree auditor with ME/CE/Logic scorecards in `co-consult`.
- **`presenter-mode`**: Dual-window HTML5 presenter display with BroadcastChannel synchronization in `co-deck`.
- **`render-pdf-deck.ts`**: Playwright-based paged-media presentation PDF renderer supporting CSS `@page` print rules in `co-deck`.
- **`ecs-core.ts`**: Zero-dependency 150-line TypeScript Entity Component System core engine in `co-game`.
- **`sound-synth`**: Web Audio API procedural retro 8-bit sound effect generator (`jsfxr`) in `co-game`.
- **`stride-threat-matrix`**: Automated STRIDE threat modeling template with DREAD risk scoring in `co-security`.
- **`sarif-exporter`**: Exports security findings in SARIF v2.1.0 format for GitHub PR security checks in `co-security`.
- **`md-to-ooxml.ts`**: Markdown to native Microsoft Office OOXML (`.docx` / `.xlsx`) compiler script in `co-work`.
- **`standup-synthesizer`**: Automated 24-hour daily standup digest synthesizer in `co-work`.


## Usage

```bash
# Default (co-develop)
bun scripts/new-project.ts my-project

# Explicit variant
bun scripts/new-project.ts my-project --variant co-design

# Specify platform and version tag (all = every profile, the default)
bun scripts/new-project.ts my-project --variant co-develop --platform all --version 0.33.1

# Keep only some profiles: comma-separated list of claude|antigravity|codex|hermes
bun scripts/new-project.ts my-project --variant co-develop --platform claude,codex
```

> `--platform codex` alone drops `CLAUDE.md` and `GEMINI.md`; use `codex,claude,antigravity` to keep them. The legacy value `both` is treated as `all` with a warning (ADR-0100).

### Automation & Testing Scripts (templates/common/scripts)

Scaffolded projects inherit shared automation scripts from `templates/common/scripts/`:

- **`dev-sync.ts` (v1.5.0)**: Full development sync pipeline (`bun run dev-sync "feat: msg"` or `--body-file <path>`). Includes pre-flight markdown link validation gate (`bun scripts/validate-docs-links.ts`), session logging, MEMORY.md indexing, CHANGELOG check, audit gate, sensitive file detection, git commit/push, and GitHub PR creation.
- **`test-runner.ts` (v1.1.0)**: Test suite runner (`bun scripts/test-runner.ts [suite] [flags]`). Supports `unit`, `integration`, `scenarios`, and `scripts` suites with parallel execution (`--parallel`/`--sequential`), worker pool concurrency control (`--concurrency <n>`), per-test timeouts (`--timeout <ms>`), and isolated worker temp directories (`TEST_TEMP_DIR`).

## Shared File Sync Rule

Some files are shared between the workspace and templates:
- `.claude/commands/memlog.md` ↔ `templates/common/.claude/commands/memlog.md`

When the workspace version changes, manually sync to the common template:
```bash
cp .claude/commands/memlog.md templates/common/.claude/commands/memlog.md
bun scripts/validate-templates.ts  # confirm no drift
```

## Version Policy

See [CHANGELOG.md](CHANGELOG.md) for full history.

- **Major** bump: agent dispatch model changes
- **Minor** bump: new agents, new variants going stable, structural section changes
- **Patch** bump: documentation and description updates

*Last Updated: 2026-12-25*
