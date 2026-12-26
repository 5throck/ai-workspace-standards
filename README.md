---
sync_version: 4
content_hash: b7ebbf6f59db7f3199acd6d3ade7dd29c4e6c77a14d04e537e002cec18ca9a3f
---

**Languages**: [English](README.md) · [한국어](README_ko.md) · [Español](README_es.md) · [日本語](README_ja.md)

---

# AI Workspace Standards

> **Master configuration for Vibe Coding and Harness Engineering across all AI coding tools.**

This repository defines the shared workspace standards used by every project under the workspace root. It is designed to be cloned directly as the workspace root (`C:\git` on Windows · `~/git` on macOS/Linux) so that all projects inherit the same AI behavior, workflow, and quality rules automatically.

## 🎥 Video Overview

[![co-workspace — video overview](https://i.ytimg.com/vi/q_creOFes7I/maxresdefault.jpg)](https://www.youtube.com/watch?v=q_creOFes7I)

A video overview of **co-workspace** by [SungHyuk Park](https://www.youtube.com/@SungHyukPark1997).

---

## What Is This?

Modern AI-assisted development requires more than prompts - it requires **consistent, enforced behavioral contracts** that every AI tool follows across every project. This repo provides:

| Concern | File | Audience |
|---------|------|----------|
| Shared workspace standards | [`CONSTITUTION.md`](CONSTITUTION.md) | All AI tools |
| Shared agent index (thin dispatcher) | [`AGENTS.md`](AGENTS.md) | All AI tools — Hermes Agent reads this file natively |
| Claude Code behaviors | [`CLAUDE.md`](CLAUDE.md) | Claude Code (CLI + Desktop) |
| Gemini / Antigravity behaviors | [`GEMINI.md`](GEMINI.md) | Gemini CLI + Antigravity engine |
| Codex behaviors | [`CODEX.md`](CODEX.md) | Codex (CLI + Desktop App) |
| Operational workflow references | [`docs/governance/agents/`](docs/governance/agents/) | All AI tools (pointer targets of AGENTS.md, ADR-0090) |
| Change history | [`CHANGELOG.md`](CHANGELOG.md) | All |

### Two Philosophies, One Standard

**Vibe Coding** - AI takes the wheel. The developer describes intent; the AI agents (PM → Architect → Designer → Code Writer → Test Runner) execute the full workflow autonomously. These standards define the guardrails that keep autonomous execution safe and auditable.

**Harness Engineering** - Developer stays in the loop. AI tools are precision instruments: surgical edits, explicit plans, mandatory review gates. These standards define the harness that keeps AI output predictable and reviewable.

---

### Built-in Country Profiles

Korean jurisdiction support ships with the workspace: a **KR country profile** (see the exemplar at [`templates/co-news/docs/countries/KR.md`](templates/co-news/docs/countries/KR.md)), six **KR-scoped `k-*` data skills** (statute lookup `k-law`, disclosures `k-dart`, statistics `k-kosis`, market data `k-krx`, macro-financial `k-ecos`, public data `k-opendata`), and per-project country configuration (`variant.json` `country_config`). A project declares its target country; KR projects automatically receive the k-* skills, Korean regulatory anchors, and the country API-key block in `.env.sample`. Country profiles ship per-variant/per-project rather than at the workspace root — see [`templates/common/docs/country-profiles.md`](templates/common/docs/country-profiles.md) for the shared reference. Variants currently shipping a KR profile: co-abap, co-architect, co-consult, co-deck, co-export, co-hr, co-newbiz, co-news, co-price, co-safety, and co-work.

---

## Prerequisites

**Before using this workspace**, ensure you have the required software installed:

> **📖 Detailed Guide**: See [Getting Started](docs/guides/getting-started.md) for complete installation instructions and troubleshooting.

### Must-Have Tools

| Tool | Version | Purpose | Install |
|------|---------|---------|---------|
| **Git** | 2.x+ | Version control, hooks automation | [git-scm.com](https://git-scm.com/downloads) |
| **Bun** ⭐ | 1.x+ | TypeScript scripts, project creation (REQUIRED) | `curl -fsSL https://bun.sh/install \| bash` |

**BREAKING CHANGE**: Bun is now **required** for project creation (replaces Python/PowerShell inline code).

### Optional Tools

| Tool | Purpose | Install |
|------|---------|---------|
| **GitHub CLI (gh)** | PR automation | [cli.github.com](https://cli.github.com/) |

### Quick Verification

```bash
# Check essential tools
git --version    # Should show 2.x.x
bun --version    # Should show 1.x.x
gh --version     # Optional: PR automation
```

**Install missing tools**: See [Getting Started](docs/guides/getting-started.md#-essential-software-must-have) for detailed installation instructions.

### Windows Prerequisites (running the test suite)

Running the unit suite (`bun scripts/test-runner.ts unit`) on Windows has three
environment requirements beyond the tools above (issue #2192 blocker 5):

| Requirement | Why |
|-------------|-----|
| **Developer Mode** (Settings → System → For developers), or an elevated shell | 10+ unit test files call `symlinkSync` directly with no capability guard; without Developer Mode they fail with `EPERM` on the symlink calls. |
| **Git's `usr\bin` directory on PATH** (e.g. `C:\Program Files\Git\usr\bin`) | `tests/unit/commit-msg-hook.test.ts` spawns `bash`, and `tests/unit/automation-lock.test.ts` spawns `true` as a process-liveness probe. The Git for Windows installer does not add `usr\bin` to `PATH` by default — only the main `Git\bin`. |
| **Bun 1.5.x** | CI reads its bun pin from `toolchain.json` (`.github/workflows/test.yml`); `package.json` engines require `bun >= 1.0.0`. Node.js is **not** required to run the suite — Bun is the only runtime (the CI `node-version` matrix value exists only to name the branch-protection check contexts). |

---

## Quick Start

### 0. Install prerequisites (if not already installed)

```bash
# Install Bun (REQUIRED) — https://bun.sh/docs/installation
curl -fsSL https://bun.sh/install | bash   # Unix/Linux/macOS
powershell -c "irm bun.sh/install.ps1 | iex"  # Windows

# Verify installation
git --version
bun --version
```

> **Note**: `scripts/install-bun.sh` and `install-bun.ps1` have been removed. Install Bun directly from [bun.sh](https://bun.sh) before using any workspace script.

### 1. Clone as workspace root

```bash
# Windows
git clone https://github.com/5throck/ai-workspace-standards.git C:\git

# macOS / Linux
git clone https://github.com/5throck/ai-workspace-standards.git ~/git
```

### 2. Open Claude Code

```bash
claude
```

> Git hooks (`.githooks/`) are configured automatically on first Claude session start via the `SessionStart` hook in `.claude/settings.json` — no manual `git config` needed.

### 3. Create your first project

```bash
# Default (latest template, co-develop variant) — all platforms
bun scripts/new-project.ts "my-project-name"

# Specify a variant
bun scripts/new-project.ts "my-project-name" --variant co-develop

# Use a specific template version (see available: bun scripts/list-template-versions.ts)
bun scripts/new-project.ts "my-project-name" --version 0.33.1
```

#### Supported platforms (9 tools, 4 profiles)

Nine AI tools map onto four platform profiles. Select profiles with `--platform` (ADR-0100). The three Google tools (Gemini CLI, Antigravity IDE, Antigravity CLI) share the `antigravity` profile — Gemini CLI is the legacy Google path (registry families `gemini` and `gemini-cli`), and Antigravity IDE and Antigravity CLI are the primary Google surfaces. The three Codex tools share `codex`.

| Tool | Profile | Instruction file |
|------|---------|------------------|
| Claude Code CLI, Claude Code Desktop App | `claude` | `CLAUDE.md` |
| Gemini CLI, Antigravity IDE, Antigravity CLI | `antigravity` | `GEMINI.md` |
| Codex CLI, Codex Desktop App, Codex IDE extension | `codex` | `CODEX.md`, `.codex/` |
| Hermes Agent | `hermes` | `HERMES.md`, `.hermes/` |

**Hosts and providers** — these launch the tools above or serve their models. They deliver no instruction file of their own, so they get no row in the table and no `platform_surfaces` entry:

- **Orca** is a supported host harness (ADR-0114). It launches any tool in the table and reads that tool's instruction file; it owns no instruction file, skill mirror, command mirror or hook file. Tier-pinned launches resolve through `bun scripts/orca-dispatch.ts` from the `orca_routes` registry and `models.<platform>.<tier>`.
- **OpenCode** is a host too: no `OPENCODE.md` and no `.opencode/` instruction directory. It reads the `AGENTS.md` SSOT and is configured by `opencode.json` (a `JSON_MERGE` settings surface). Orca reaches it as the `opencode-deepseek` and `opencode-zai` routes.
- **DeepSeek** and **Z.AI** are hosted model providers, not platforms of their own. DeepSeek runs through the `dsh`, `dsh-account` and `opencode-deepseek` routes; Z.AI runs through `opencode-zai` and `zcode` (the Z.AI harness). The `zcode` and `hermes` routes are unpinnable and need `--allow-unpinned`.

Route and effort rules: [`docs/guides/orca-platform-integration.md`](docs/guides/orca-platform-integration.md). The authoritative per-surface capability matrix is `platform_surfaces` in [`docs/workspace-schema.json`](docs/workspace-schema.json).

```bash
# All profiles (default)
bun scripts/new-project.ts "my-project-name" --platform all

# One profile
bun scripts/new-project.ts "my-project-name" --platform claude

# A comma-separated list keeps the union of the selected profiles' files
bun scripts/new-project.ts "my-project-name" --platform claude,codex
```

- `--platform` accepts `all` (default), one profile, or a comma list. `all` cannot be mixed with other values.
- The project keeps the files of every selected profile and drops the files of every unselected profile. Shared files (`AGENTS.md`, `skills/`, `.agents/`) are always kept.
- The legacy value `both` still works as `all` and prints a warning.
- `--platform codex` alone now drops `CLAUDE.md` and `GEMINI.md`. Use `--platform codex,claude,antigravity` for the previous result.
- `adopt-project` and `migrate-project` also accept `hermes`. The chosen list is recorded in project-root `template-version.txt` (legacy `.claude/template-version.txt` accepted) as `platform=<list>`.

> **[Breaking Change — 2026-06-11]**: `bash scripts/new-project.sh` and `.\scripts\new-project.ps1` have been replaced by `bun scripts/new-project.ts` (ADR-0036). Update any aliases or CI pipelines accordingly.

Each new project is scaffolded from the selected template variant with `docs/context.md`, `AGENTS.md`, `agents/pm.md`, and all required configuration files. The template version and variant are recorded in the project-root `template-version.txt` file, and the delivered `docs/<variant>.context.md` footer carries the same provenance (`Template-Version` / `Template-Variant`) for traceability.

### 4. Move to the new project & Start PM Kick-off

**CRITICAL**: You must exit your current AI session and start a new one inside the newly created project directory. If you remain at the workspace root, the AI will not load the project-specific configuration and will skip the kick-off meeting.

**Provide Context for Better Results**

The PM agent works best when you provide clear context:
1. **Project goal** - What you're building
2. **Agent team hint** (optional) - Suggested specialized agents
3. **Expected output** - Implementation plan, design, code

```bash
# 1. Exit the current AI session (if running)
# 2. Move into the newly created project folder
cd "my-project-name"

# 3. Start a fresh AI session to load project context
claude
# or
agy
```

**Example: Building a Tetris Game**

```
> "Build a Tetris game in TypeScript. Configure a specialized agent team
> (game-design for mechanics, game-logic for collision detection, graphics
> for rendering, qa for testing) and start the kick-off meeting to create
> an implementation plan."
```

This gives the PM agent clear context to:
- Understand your specific requirements
- Configure the right agent team (default or custom)
- Generate a focused kick-off agenda
- Present a concrete plan for your approval



---

## Repository Structure

```
C:\git\ (workspace root - this repo)
├── CONSTITUTION.md          # Master standard - read first in every session
├── AGENTS.md                # Shared agent index (thin dispatcher) - all AI tools
├── CLAUDE.md                # Claude Code workspace behaviors
├── GEMINI.md                # Gemini CLI / Antigravity workspace behaviors
├── CODEX.md                 # Codex CLI / Desktop App workspace behaviors
├── SECURITY.md              # Standard GitHub vulnerability reporting policy
├── CHANGELOG.md             # Workspace-level change history
├── README.md                # This file
├── README_ko.md             # This file (Korean)
├── memory/                  # Workspace-level memory logs
├── agents/                  # Workspace-level specialist agents
├── skills/                  # Workspace-level reusable skills
├── tests/                   # Integration and unit test suites
├── scripts/                 # Core automation and audit scripts
├── .githooks/               # Git hooks for enforcing PR policies and rules
├── .claude/ .gemini/ .agents/ .codex/ .hermes/   # AI tool platform directories (settings, skills mirrors, slash commands)
├── Handbooks/               # Local sources for the published learning handbooks
├── .trail/                  # Repo context graph index/cache (Trail, ADR-0076)
├── schemas/                 # Shared JSON schemas
├── tickets/                 # Governance decision tickets
├── docs/                    # Governance docs — manifest & creation criteria: docs/README.md
│   ├── governance/agents/   #   Operational workflow references (AGENTS.md pointer targets)
│   ├── standards/           #   Cross-cutting standards (LLM Interaction Standard, ADR-0098)
│   └── adr/ designs/ guides/ reports/ …  #   see the manifest for the full map
└── templates/               # Versioned AI project templates (co-develop, co-design, etc.)
    ├── common/              # Shared scripts, hooks, and skills across all variants
    ├── co-develop/          # ✅ Stable — full software development agent team
    ├── co-design/           # ✅ Stable — specialized UI/UX design agent team
    ├── co-work/             # ✅ Stable — general collaboration and documentation agent team
    ├── co-security/         # ✅ Stable — red team and threat modeling agent team
    ├── co-consult/          # ✅ Stable — strategy consulting and analysis agent team (KR country profile included)
    ├── co-deck/             # ✅ Stable — lecture and presentation material production agent team
    ├── co-game/             # ✅ Stable — HTML5 Canvas game development agent team
    ├── co-export/           # ✅ Stable — import/export trade compliance agent team (KR country profile included)
    ├── co-news/             # ✅ Stable — business/finance journalism agent team (KR country profile included)
    ├── co-abap/             # ✅ Stable — SAP ABAP development agent team
    ├── co-hr/               # ✅ Stable — HR & labor-relations consulting agent team (KR country profile included)
    ├── co-safety/           # ✅ Stable — EHS/GxP compliance platform agent team (KR country profile included)
    ├── co-price/            # 🔶 Beta — pricing management & consulting simulator (multi-industry, KR country profile included)
    ├── co-newbiz/           # 🔶 Beta — new-business review team with a runnable web application (KR country profile included)
    ├── co-architect/        # 🔶 Beta — architecture-firm collaboration agent team (KR country profile included)
    ├── co-learning/         # 🔶 Beta — learning & assessment workflow agent team (derived from co-develop)
    └── co-utility/          # 🔶 Beta — standalone utility/tool app agent team (adoption-only; doctrine from the QuickDL engagement)
```

Each sub-project lives in its own directory and git repository:

```
C:\git\
├── my-project\              # Independent git repo
│   ├── docs/context.md      # Project knowledge (all AI tools)
│   ├── AGENTS.md            # Agent index
│   ├── CLAUDE.md            # Project-level Claude Code overrides
│   └── GEMINI.md            # Project-level Gemini overrides
└── another-project\         # Another independent git repo
```

> **`Projects/` directory (if present)**: some workspace clones keep example/reference
> projects nested at `Projects/<name>/` inside this repo's own working tree, purely for
> local convenience. Each one is still a fully independent git repository (its own
> `.git/`, remote, history) scaffolded from `templates/co-*/` — nesting them here does
> not make them part of *this* repo. They are out of scope for this repo's own tooling:
> workspace-level scripts, tests, and audits must not read from, write to, or recurse
> into `Projects/*` (e.g. a bare `bun test` at the workspace root will otherwise pick up
> every nested project's test suite — scope test/build commands to this repo's own
> directories, such as `bun run test` → `tests/`, instead of unscoped recursive globs).

---

## Session Start Checklist

Every AI session begins by running this checklist (defined in `CONSTITUTION.md`):

0. `git config core.hooksPath .githooks`
1. Read `CONSTITUTION.md` (this workspace standard)
2. Read the project's `docs/context.md` (Skip at workspace root — `CONSTITUTION.md` covers it.)
3. Read `AGENTS.md` (shared agent index — thin dispatcher; follow its pointer table to the governance references)
4. Check `memory/MEMORY.md` for recent changes
5. Load skills from `docs/context.md ## Session Start Skills` (Skip at workspace root — `CONSTITUTION.md` covers it.)

> **Hermes Agent users**: run `hermes config set context_file_max_chars 100000` once (AGENTS.md exceeds the 20k default context cap) and add the project root to `skills.trusted_project_dirs` — see ADR-0088/0090.

---

## Multi-Agent Workflow

Each template variant in this workspace provides a highly optimized, specialized **multi-agent workflow and agent team** tailored for its specific purpose.

- **co-develop**: A 6-phase linear governance pipeline for software development and verification
- **co-learning**: Learning and assessment workflow — bias-audited question-bank authoring, remediation ledger review, and exam operations (beta; derived from co-develop)
- **co-utility**: Standalone utility/tool application workflow — multi-interface (web UI + desktop shell + CLI) apps sharing one core service, with runtime-output isolation, locale-matrix i18n, and external-input security audits (beta; doctrine from the QuickDL engagement)
- **co-design**: A 5-phase iterative design-native workflow focused on rapid prototyping and continuous user validation
- **co-work**: A 6-phase asynchronous collaboration workflow focused on parallel drafting and continuous stakeholder review
- **co-security**: A 6-phase security engagement workflow covering Red Team ops, threat modeling, and Ansible-based patch automation
- **co-consult**: A 7-phase strategy consulting workflow covering research, analysis, deliverable creation, and client delivery; jurisdiction-specific research anchors attach via country profiles under docs/countries/ (KR profile included)
- **co-deck**: An 11-stage lecture material production workflow from research to print-ready PDF, with 5 approval gates
- **co-game**: A game development workflow for HTML5 Canvas games using Vanilla TypeScript, with specialized agents for game design, arcade/puzzle genres, visual art, sound, engine implementation, debugging, and testing
- **co-export**: A trade/export-compliance workflow covering HS classification, export control and sanctions screening, FTA origin determination, customs duty drawback, logistics coordination, market entry strategy, foreign regulation monitoring, and trade documentation, with jurisdiction content via country profiles under docs/countries/ (KR profile included)
- **co-news**: A business/finance journalism workflow for economics reporters covering listed companies — financial-disclosure research (DART via k-dart under the KR country profile), commercial-law research (k-law, KR profile), fact-checking with citation ledger, AI-tell reduction, and financial infographic generation. Jurisdiction-specific data sources and law attach via country profiles under docs/countries/
- **co-abap**: A 6-phase SAP ABAP development workflow with PM-led orchestration, six SAP module analysts (SD, MM, FI, CO, PP, LE), technical execution agents, and automated QA chains (SyntaxCheck → RunUnitTests → GetCodeCoverage → RunATCCheck)
- **co-hr**: A 4-phase HR & labor-relations consulting workflow covering engagement intake, labor-law compliance audit for the target jurisdiction (country profiles under docs/countries/ — KR profile included), HRM/HRD system design, and org restructuring/change management, with k-law/k-kosis regulatory research integration (KR-scoped skills, attached only to KR-country projects) across a 12-agent roster
- **co-safety**: A 6-phase EHS/GxP compliance workflow covering Korean occupational safety (OSHA-KR, SAPA), process safety management (PSM), GxP pharmaceutical quality (GMP/GLP/GDP/GCP/GVP), medical device safety (KGMP-MD, ISO 13485), and 15 industry-specific domains (chemical, construction, semiconductor, battery, shipbuilding, steelmaking, etc.) across a 40+ agent roster; jurisdiction content attaches via country profiles under docs/countries/ (KR profile included)
- **co-price**: A multi-industry pricing management & consulting simulator workflow covering pricing strategy, finance strategy, CPA auditing, market intelligence, and engagement direction across a 15-agent roster, with a KR country profile under docs/countries/
- **co-newbiz**: A new-business review workflow (Green Field and Brown Field) with a 12-stage human-gated chain and a web application, MCP server and Docker files that a new project receives once at creation. See [`templates/co-newbiz/README.md`](templates/co-newbiz/README.md).
- **co-architect**: An architecture-firm collaboration workflow integrating design (UI/UX, service design, prototyping), research (analysis, content), project coordination (scheduling, acquisition), and engineering (SketchUp 3D modeling, ZWCAD 2D drafting, structural/MEP review) across a 23-agent, 5-team roster with 6 named workflows (market-research, design-exploration, project-acquisition, design-delivery, permit-compliance, interior-execution); jurisdiction content attaches via country profiles under docs/countries/ (KR profile included)

**💡 How to Check Workflow Details**
Specific agent rosters and governance phases are managed within the documents of each generated project. After scaffolding a project, check:
1. `AGENTS.md`: The shared agent index (thin dispatcher) — roster plus a pointer table into `docs/governance/agents/` (ADR-0090)
2. `docs/context.md`: The project goal and workflow context for initial session kickoff

---

## Template Variants

New projects are scaffolded from versioned template variants. Templates are tagged in git as `template-vX.Y.Z`.

| Variant | Status | Description |
|---------|--------|-------------|
| `co-develop` | ✅ Stable | Full software development workflow — PM, Architect, Designer, Code Writer, Test Runner, Security Monitor |
| `co-design` | ✅ Stable | UI/UX design workflow — PM, Design Lead, UX Researcher, Visual Designer, Prototype Engineer, Storyteller, Service Designer, Typography Expert |
| `co-work` | ✅ Stable | General collaboration workflow — PM, Analyst, Technical Writer, Content Writer, Project Coordinator, Storyteller, MS365 Expert |
| `co-security` | ✅ Stable | Security engagement workflow — PM, Red Team Lead, Pentester, Threat Modeler, Patch Engineer, Report Writer |
| `co-consult` | ✅ Stable | Strategy consulting workflow — Engagement Leader, Strategy Analyst, Industry Expert, Change Management Partner, Communications Lead, Solutions Architect, and more. Jurisdiction research anchors via country profiles (KR profile included) |
| `co-deck` | ✅ Stable | Lecture material production workflow — PM, Version, Research, Storyline, Design, Build, Measure, Export |
| `co-game` | ✅ Stable | HTML5 Canvas game development workflow — PM, Game Designer, Arcade/Puzzle Designers, Visual Artist, Sound Designer, Game Developer, Game Debugger, Test Runner, Security Monitor |
| `co-export` | ✅ Stable | Import/export trade-compliance AI agent team — HS classification, export control & sanctions screening, FTA origin determination, customs duty drawback, logistics coordination, market entry strategy, foreign regulation monitoring, trade documentation. Jurisdiction content via country profiles (KR profile included) |
| `co-news` | ✅ Stable | Business/finance journalism — PM, Reporter, Fact-Checker, Financial Analyst, Legal Researcher, Style Editor, Visual Editor. Jurisdiction data via country profiles (KR profile included) |
| `co-abap` | ✅ Stable | SAP ABAP development workflow — PM, Architect, Code Writer, Test Runner, DBA, DevOps Admin, SAP Investigators, Module Analysts (SD, MM, FI, CO, PP, LE), Interface/Fiori/Form Experts, Security Monitor |
| `co-hr` | ✅ Stable | HR & labor-relations consulting workflow — PM, Labor Compliance Analyst, Labor Relations Specialist, Safety & Health Officer, Talent Acquisition Specialist, Compensation & Benefits Analyst, Performance Management Consultant, L&D Specialist, Career & Succession Consultant, Org Design Consultant, Change Management Partner, Data Analyst. Labor-law scope via country profiles (KR profile included) |
| `co-safety` | ✅ Stable | EHS/GxP compliance platform workflow — PM/CSO, 40+ specialist agents (emergency, compliance, legal, training, PSM, risk, audit, 15 industry domains, 5 GxP domains), k-law regulatory research integration (KR-scoped); jurisdiction content via country profiles (KR profile included) |
| `co-price` | 🔶 Beta | Multi-industry pricing management & consulting simulator — PM, Finance Strategy Lead, CPA Auditor, Pricing Strategist, Market Intelligence Analyst, Engagement Director; KR country profile included |
| `co-newbiz` | 🔶 Beta | New-business review — PM, four domain leads and specialists, with a runnable web application |
| `co-architect` | 🔶 Beta | Architecture-firm collaboration workflow — 5 teams (Design, Research, Project Coordination, Engineering, Platform Engineering) with 23 agents covering UI/UX design, SketchUp 3D modeling, ZWCAD 2D drafting, structural/MEP review, and 6 named workflows from market research to interior execution; KR country profile included |

### Selecting a version and variant

```bash
# List available template versions
bun scripts/list-template-versions.ts

# Use latest template (default)
bun scripts/new-project.ts my-project

# Use a specific version
bun scripts/new-project.ts my-project --version 0.33.1

# Use a specific variant
bun scripts/new-project.ts my-project --variant co-develop
```

### Validating templates

When modifying template files, run the lifecycle validator to catch structural issues:

```bash
bun scripts/validate-templates.ts
```

Checks: agent frontmatter completeness, required sections (`## Meeting Participation`, `## Dispatch Protocol`), AGENTS.md roster parity, and shared file sync warnings. Also runs automatically via pre-commit when `templates/` files are staged.

---

## Design Principles

- **`docs/context.md` is the single source of truth** for every project - all AI tools share it.
- **`CLAUDE.md` / `GEMINI.md` (project-level) contain only platform-specific overrides.**
- **PR-only workflow** - all changes reach `main` via Pull Request. Direct push is blocked by `.githooks/pre-push`.
- **Conventional Commits** - `feat:` / `fix:` / `docs:` / `refactor:` / `chore:` / `test:` / `perf:` / `ci:` / `style:` / `revert:`
- **TypeScript-only scripts** - all `scripts/` are `.ts` files executed via `bun` (ADR-0036). No `.sh/.ps1` pairs.
- **Coding Guidelines are audited** - `audit.ts` fails the build if `## Coding Guidelines` is missing from `docs/context.md`.
- **Security-First Scaffold** - Projects are automatically equipped with secrets detection (`.gitleaks.toml`), `SECURITY.md`, and secure pre-commit hooks to prevent credential leaks.
- **LLM Interaction Standard** (ADR-0098) - "Precision In, Intuition Out": instructions follow ASD-STE100 controlled language; answers lead with conclusion and intuition before implementation detail (docs/standards/llm-interaction-standard.md).
- **docs/ folder manifest** - every docs/ top-level folder has a recorded purpose (docs/README.md); the audit gate fails unmanifested folders, and new projects ship a project-scoped manifest.
- **Ticket lifecycle with archive** - done tickets leave the live stores after a 7-day dwell (`bun scripts/ticket.ts archive`); governance tickets stay git-tracked under tickets/governance/.

---

## 📚 Learning Resources

New to this workspace? Start with the beginner-friendly introductory course:

**[Claude Code and Multi-Agent Harness](https://5throck.github.io/intro-to-ai-harness/)**

A practical, hands-on guide for AI beginners and Claude Desktop App users (macOS, Windows, Linux). 13 chapters across 4 parts — foundations, two hands-on projects (co-consult, co-deck), building custom agents/skills/teams, and workflow automation — each with step-by-step exercises.

For practitioners ready to go deeper, a comprehensive educational handbook is also available:

**[Multi-Agent Harness Engineering Handbook](https://5throck.github.io/multi-agent-harness-handbook/)**

This handbook is a 2-day intensive curriculum covering:
- **Day 1 — General Users**: Core AI concepts, Vibe Coding vs. Harness Engineering principles, guardrails, permission models, and basic multi-agent operations.
- **Day 2 — IT Professionals**: Deep-dive architecture (SSOT hierarchy L0→L1→L2), enterprise deployment strategies, custom variant engineering (Phase A/B), and comprehensive capstone projects.

All concepts are demonstrated across the supported platform set — 7 surfaces on 5 platform directories (Claude Code CLI + Claude Desktop App, Gemini CLI, Antigravity, Codex CLI + Codex Desktop, and Hermes Agent; see CONSTITUTION.md §11).

---

## Contributing

This is a **public repository**. Contributions are welcome via pull requests.

1. Branch off `main` using the naming convention: `feat/<slug>`, `fix/<slug>`, or `docs/<slug>`
2. All PRs must pass `bun scripts/audit.ts`
3. Add a `CHANGELOG.md` entry under `[Unreleased]` before merging
4. Follow `CONSTITUTION.md §8 - Coding Behavior Guidelines`
5. At least **1 approving review** is required before merging

---

## Optional project usage statistics

We plan to let users share weekly usage statistics from projects created with these templates, including projects created from independent clones. These aggregate statistics will help improve templates, skills, and agents.

Collection and upload will be off by default. Participants will be able to preview the local summary before sharing it. Shared reports can include skill and agent usage counts, completion and retry counts, and measured time or token totals. Reports exclude prompts, source code, file paths, and Git remote URLs.

---

## License

AGPL-3.0 - see [LICENSE](LICENSE)

---

*Maintained by [@5throck](https://github.com/5throck) · Last Updated: 2026-12-26*
