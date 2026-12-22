# co-consult — co-consult Configuration

> Extends docs/context.md. This file IS the customization layer for this project.
> context.md is IMMUTABLE — all project-specific changes belong here.
>
> Read order for all AI tools:
>   1. docs/context.md               — immutable project identity (architecture, standards)
>   2. docs/co-consult.context.md    — THIS FILE — tech stack, agents, skills, workflow

---

## Tool Stack

> Add your engagement's specific tools and platforms here.
> Examples: research tools, communication platforms, productivity suites, data analysis tools.

| Purpose | Tool |
|---------|------|
| Web research / market evidence discovery | Platform web search engine tool (Claude Code: `WebSearch`; OpenCode: `websearch` / `web-search-prime`; Gemini/Antigravity: built-in web search; Codex: web search; Hermes: `web_search`) plus page fetch/extract (`WebFetch` / `web-reader` / `web_fetch`); fallback: `bun scripts/co-consult/web-search.ts "<query>"` (Tavily → Brave → Serper → DuckDuckGo → Google News RSS → Bing HTML; keys in `.env`) |
| Korean public data | `k-dart`, `k-kosis`, `k-ecos`, `k-krx`, `k-opendata`, `k-law` |
| Communication | Project collaboration platform (engagement-specific) |

> **Search engine status**: enabled for co-consult — `.claude/settings.json` allows `WebSearch(*)` (page fetch/extract such as `WebFetch` is not pre-approved there; approve per use or use the platform fetch tool); `.gemini/settings.json` only denies shell `curl`/`wget` (use the native web search/fetch tool instead of shell download); OpenCode has built-in `websearch`/`webfetch` (global config also registers `web-search-prime`/`web-reader` MCP); Codex/Hermes have web search enabled by default. When the platform tool or quota is unavailable, `bun scripts/co-consult/web-search.ts "<query>" [--count N] [--locale ko|en] [--json]` runs the API/free fallback chain from `.env` keys (`TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`, `SERPER_API_KEY`; optional `WEB_SEARCH_DDG_ENABLED`) — DuckDuckGo, Google News RSS and Bing HTML are no-key fallbacks. `competitive-intelligence`, `industry-research-pack` and `company-intelligence` require search-engine evidence acquisition and document this fallback.

---

## Agents

<!-- context-proximity: agent roles summarized here for AI context window efficiency; authoritative definitions in agents/*.md -->

<!-- Add/remove rows as agents are introduced or retired via lifecycle management. -->
<!-- Status: active | deprecated | experimental -->

| Agent | File | Role | Status |
|-------|------|------|--------|
| **Engagement Leader** | `agents/pm.md` | Engagement orchestration, client interface, final decisions, QA | active |
| **Change Management Partner** | `agents/change-management-partner.md` | Organizational transformation, culture strategy, stakeholder alignment | active |
| **Strategy Analyst** | `agents/strategy-analyst.md` | Market analysis, competitive research, financial modeling | active |
| **Industry Expert** | `agents/industry-expert.md` | Industry-specific insights, competitive dynamics, regulatory landscape | active |
| **Subject Matter Expert** | `agents/sme.md` | Functional expertise (HR, Finance, Operations, Marketing) | active |
| **Communications Lead** | `agents/communications-lead.md` | Client communications, presentations, strategic narratives | active |
| **Solutions Architect** | `agents/solutions-architect.md` | Technical solution design, system architecture, implementation roadmaps | active |
| **Workstream Lead** | `agents/workstream-lead.md` | Workstream management, team coordination, progress tracking | active |
| **Delivery Manager** | `agents/delivery-manager.md` | Project delivery, operations coordination, resource allocation | active |
| **Technology Specialist** | `agents/technology-specialist.md` | Collaboration platforms, workflow automation, digital transformation | active |
| **I18N Specialist** | `agents/i18n-specialist.md` | Locale configuration, locale-specific formatting, text layout guidance (extends common) | active |
| **Data Analyst** | `agents/data-analyst.md` | Statistical analysis, data modeling, visualization | active |

> Lifecycle management: `bun scripts/agent-lifecycle-audit.ts`
> After any agent change, update AGENTS.md and this table.

### Common Platform Agents

Shared L1 agents delivered to every project from `templates/common/agents/`:

| Agent | File | Tier | Role |
|-------|------|------|------|
| Automation Engineer | `agents/automation-engineer.md` | Medium | Executes `/sync`, repository automation, and approved platform-layer implementation |
| Contract Gate Engineer | `agents/contract-gate-engineer.md` | Medium | Owns runtime Zod contract patterns and the `zod-contract-gate` skill |
| Design System Lead | `agents/design-system-lead.md` | Medium | Guides design principles and token architecture; owns the `design-foundation` skill |

---

## Skills

<!-- DYNAMIC_SKILLS_START -->
**Platform Skills**

| Skill | File | Trigger condition |
|-------|------|-------------------|
| **Research Analysis** | `.claude/skills/research-analysis/SKILL.md` | Analyzing topics, synthesizing research, evidence gathering |
| **Documentation Writing** | `.claude/skills/documentation-writing/SKILL.md` | Creating guides, drafting communications, synthesizing complex information |
| **Meeting Facilitation** | `skills/meeting-facilitation/SKILL.md` | Running structured multi-agent meetings |
| **Agent Lifecycle Manager** | `skills/agent-lifecycle-manager/SKILL.md` | Managing agent lifecycle and validation |
| **Skill Lifecycle Manager** | `skills/skill-lifecycle-manager/SKILL.md` | Managing skill lifecycle and validation |
| **Project Review** | `.claude/skills/project-review/SKILL.md` | Comprehensive parallel review of the project |
| **Team Builder** | `skills/team-builder/SKILL.md` | Build new agent team: requirements interview, benchmarking, proposal generation, approval gate |
| **Company Intelligence** | `skills/company-intelligence/SKILL.md` | Comprehensive company and corporate group intelligence gathering and analysis |

**Phase 1 — Research & Analysis**

| Skill | File | Owner |
|-------|------|-------|
| **Competitive Intelligence** | `skills/competitive-intelligence/SKILL.md` | strategy-analyst |
| **Financial Modeling** | `skills/financial-modeling/SKILL.md` | strategy-analyst |
| **Insight Synthesis** | `skills/insight-synthesis/SKILL.md` | strategy-analyst |
| **k-dart** | `skills/k-dart/SKILL.md` | strategy-analyst |
| **Stakeholder Alignment** | `skills/stakeholder-alignment/SKILL.md` | change-management-partner |
| **Org Readiness Assessment** | `skills/org-readiness-assessment/SKILL.md` | change-management-partner |

**Phase 3 — Content Creation**

| Skill | File | Owner |
|-------|------|-------|
| **Change Impact Assessment** | `skills/change-impact-assessment/SKILL.md` | change-management-partner |
| **Narrative Framework** | `skills/narrative-framework/SKILL.md` | communications-lead |
| **Consulting Report Writing** | `skills/consulting-report-writing/SKILL.md` | communications-lead |
| **Executive Presentation** | `skills/executive-presentation/SKILL.md` | communications-lead |
| **Solution Design** | `skills/solution-design/SKILL.md` | solutions-architect |
| **Technical Feasibility** | `skills/technical-feasibility/SKILL.md` | solutions-architect |

**Phase 4 — Delivery**

| Skill | File | Owner |
|-------|------|-------|
| **Project Delivery** | `skills/project-delivery/SKILL.md` | delivery-manager |
| **Stakeholder Review Management** | `skills/stakeholder-review-management/SKILL.md` | delivery-manager |
<!-- DYNAMIC_SKILLS_END -->

> Lifecycle management: `bun scripts/skill-lifecycle-audit.ts`

---

## Environment Setup

<!-- VARIANT-INJECT: environment-setup [REQUIRED] -->
- Copy `.env.sample` → `.env` and fill in all required values (project-specific and optional web-search keys).
- Required env keys (see `.env.sample`): *(fill in after project creation)*
<!-- END VARIANT-INJECT -->

---

## Development Workflow

> The `/sync` pipeline is the workspace standard — see `docs/context.md` § Git / PR Workflow for current steps (scoped staging, CHANGELOG/spec gate, branch/PR creation).

### Agent Dispatch Order (co-consult standard)

```
Engagement Leader
  ├── Strategy Analyst        (Phase 1 — research, async)
  ├── Change Management Partner  (Phase 1-2 — org & culture analysis)
  ├── [Industry Expert / SME]    (Phase 1 — specialist input, when needed)
  ├── Communications Lead        (Phase 3 — client deliverables, parallel)
  ├── Solutions Architect        (Phase 3 — technical design, parallel)
  ├── Workstream Lead            (Phase 3-4 — coordination, when 3+ streams)
  ├── Delivery Manager           (Phase 4 — stakeholder review & logistics)
  ├── Technology Specialist      (Phase 4 — platform implementation)
  └── Data Analyst               (Phase 1/3 — modeling & visualization, when needed)
```

### Workflow Phases

| Phase | Name | What Happens | Primary Owner |
|-------|------|--------------|---------------|
| 0 | Initiation | Engagement Leader defines scope, assembles team, confirms client objectives | Engagement Leader |
| 1 | Research & Analysis | Strategy Analyst conducts market/competitive research; Change Management Partner assesses org readiness | Strategy Analyst, Change Management Partner |
| 1.5 | Cross-Validation | Validator agents cross-check Phase 1 deliverables for consistency before synthesis | PM (dispatches validators) |
| 2 | Design Review & Approval | Proposed approach presented to client/user; **approval gate** — no execution without sign-off | Engagement Leader |
| 3 | Content Creation | Communications Lead drafts client deliverables; Solutions Architect designs technical solutions (parallel) | Communications Lead, Solutions Architect |
| 4 | Coordination & Delivery | Delivery Manager coordinates stakeholder reviews and delivery; Technology Specialist implements collaboration-platform workflows | Delivery Manager, Technology Specialist |
| 5 | Lifecycle Finalization | PM updates governance records for changed artifacts and logs decisions to `memory/` | Engagement Leader (PM) |
| 6 | Quality Assurance & Finalization | PM runs audit scripts, dispatches `/sync` to `automation-engineer` (which opens the PR), verifies the landing, and delivers final output to client | Engagement Leader (PM) |

---

## Team Configuration Scenarios

See [`docs/team-configuration-guide.md`](team-configuration-guide.md) for full scenario details.

| Scenario | Core Agents | Duration | Best For |
|----------|------------|---------|----------|
| **Quick Assessment** | Engagement Leader + Strategy Analyst + Communications Lead | 1–2 weeks | Rapid diagnostics, feasibility studies |
| **Standard Engagement** | Engagement Leader + Strategy Analyst + Change Management Partner + Communications Lead + Solutions Architect + Delivery Manager | 4–8 weeks | Strategy development, operational improvement |
| **Complex Transformation** | Full team (12 agents) | 8–16 weeks | Digital transformation, large-scale restructuring |
| **Specialized Expert** | Engagement Leader + focused expert pod (team-configuration-guide Scenario 4) | 2–4 weeks | Deep industry or functional focus |

---

<!-- VARIANT-INJECT: guidelines [REQUIRED] -->
## Consulting Guidelines

### Core Principles

| Principle | Description |
|-----------|-------------|
| **Evidence-Driven** | All recommendations grounded in data and validated research |
| **Client-Centric** | Deliverables tailored to client's audience and decision context |
| **Structured Communication** | Complex insights synthesized into clear, actionable outputs |
| **Stakeholder Alignment** | Inclusive review processes and executive-level engagement |
| **Change-Aware** | Organizational readiness and culture factored into every recommendation |

### Rules

1. Start every engagement with research — document sources before drafting recommendations.
2. All client deliverables must pass the Phase 2 approval gate before execution.
3. Archive source materials alongside final artifacts.
4. Use consistent templates and formatting for all client-facing deliverables.
5. All PR titles, bodies, and branch names must be in **English**.

<!-- END VARIANT-INJECT -->

---

## File Organization Policy

### Recommended Folder Structure (co-consult)

| Folder | Purpose |
|--------|---------|
| `deliverables/reports/` | Final deliverables, client-ready reports |
| `deliverables/drafts/` | Work-in-progress documents and drafts |
| `deliverables/research/` | Research findings, analytical outputs, data analysis results |
| `deliverables/references/` | Reference materials, source archives, citations, supporting documents |
| `deliverables/presentations/` | Client presentation decks |
| `memory/` | Session logs, meeting transcripts |

> **Note**: The `deliverables/` subdirectories and their README.md files are created automatically during project scaffolding.

### Output Destination Mapping

Each agent must save its deliverables to the designated folder with the specified naming convention. `{topic}` is derived from the engagement subject or client brief.

**Language Convention**: The deliverable language follows the active country profile (KR default: **Korean**). Korean-language files use the `_ko.md` suffix. English-language deliverables (only on explicit client request) use `.md` without suffix.

| Agent | Output Type | Destination | Naming Convention (KR default: Korean) |
|-------|-------------|-------------|-------------------|
| Industry Expert | Industry analysis reports, trend briefings | `deliverables/reports/` | `{topic}-industry-analysis-{YYYY-MM-DD}_ko.md` |
| Industry Expert | Regulatory overviews | `deliverables/research/` | `{topic}-regulatory-{YYYY-MM-DD}_ko.md` |
| Industry Expert | Source archives, regulatory documents | `deliverables/references/` | `{topic}-{source-type}-ref-{YYYY-MM-DD}_ko.md` |
| Strategy Analyst | Research findings, competitive analyses, financial models | `deliverables/research/` | `{topic}-{report-type}-{YYYY-MM-DD}_ko.md` |
| Strategy Analyst | Source data, financial filings, analyst reports | `deliverables/references/` | `{topic}-{source-type}-ref-{YYYY-MM-DD}_ko.md` |
| Data Analyst | Data analysis reports, model outputs | `deliverables/research/` | `{topic}-data-analysis-{YYYY-MM-DD}_ko.md` |
| Data Analyst | Raw data sources, dataset references | `deliverables/references/` | `{topic}-{source-type}-ref-{YYYY-MM-DD}_ko.md` |
| Subject Matter Expert | Functional analysis reports, benchmarking | `deliverables/research/` | `{topic}-{function}-analysis-{YYYY-MM-DD}_ko.md` |
| Subject Matter Expert | Reference documents, benchmarks | `deliverables/references/` | `{topic}-{source-type}-ref-{YYYY-MM-DD}_ko.md` |
| Change Management Partner | Culture statements, readiness assessments | `deliverables/research/` | `{topic}-change-assessment-{YYYY-MM-DD}_ko.md` |
| Change Management Partner | Assessment references | `deliverables/references/` | `{topic}-{source-type}-ref-{YYYY-MM-DD}_ko.md` |
| Communications Lead | Consulting reports, stakeholder comms | `deliverables/reports/` | `{deliverable-type}-{YYYY-MM-DD}_ko.md` |
| Communications Lead | Executive presentations | `deliverables/presentations/` | `{deck-title}-{YYYY-MM-DD}_ko.md` |
| Solutions Architect | Architecture documents, feasibility assessments | `deliverables/reports/` | `{topic}-architecture-{YYYY-MM-DD}_ko.md` |
| Workstream Lead | Status reports, execution plans, risk logs | `deliverables/drafts/` | `{workstream}-{report-type}-{YYYY-MM-DD}_ko.md` |
| Delivery Manager | Project status reports, stakeholder trackers | `deliverables/drafts/` | `delivery-{report-type}-{YYYY-MM-DD}_ko.md` |

> **English deliverables**: When a client explicitly requests English output, use `{topic}-{report-type}-{YYYY-MM-DD}.md` (no `_ko` suffix).

---

## Domain Rules

1. All research findings must be logged to `memory/` with source citations.
2. Client-facing deliverables require Engagement Leader sign-off before distribution. **[CONSULT-R1]**
3. Stakeholder review comments must be tracked in the delivery coordination log.
4. Publication artifacts must be version-controlled before distribution.
5. Change management assessments must include organizational readiness scores.
6. All agent-produced deliverables MUST be saved to their designated output folder per the **Output Destination Mapping** table above. Agents MUST read this table before saving any file. Do not hard-code output paths in agent or skill definitions — this table is the single source of truth. Create the destination folder if it does not exist.
7. **Deliverable language follows the active country profile (KR default: Korean)**. Unless the client explicitly requests another language, all deliverables MUST be written in the default language and saved with the `_ko.md` file suffix (e.g., `semiconductor-trends-2026-06-28_ko.md`). English-language deliverables use `.md` without suffix only when requested.
8. Markdown deliverables in `deliverables/` can be converted to client-ready DOCX or PDF reports using `bun scripts/co-consult/md-to-report.ts <file.md> [--format docx|pdf|both]` (default `docx`). Output is saved alongside the source file (e.g., `report_ko.md` → `report_ko.docx`); PDF export (v1.1.0) converts the DOCX via LibreOffice CLI when LibreOffice is installed locally. Requires project dependencies installed via `bun install`.
9. Ingested quantitative market data MUST conform to `docs/market-data-schema.json` (canonical financial model: column, unit, and currency contract) before entering the KPI pipeline — `financial-kpi.ts`, `financial-driver-tree.ts`, and the `financial-modeling` skill consume only schema-valid canonical models. **[CONSULT-R2]**
9. Phase 1 research deliverables MUST pass cross-validation before entering `insight-synthesis`. PM dispatches validator agents per the Cross-Validation Matrix in [`engagement-orchestration.md`](engagement-orchestration.md). See Phase 1.5 Cross-Validation section for checklist and re-execution triggers.
10. **Korean-terminology reference assets are SSOT'd at `docs/terms-ko.json`** (workspace root — not per-skill). Any skill that needs a Korean-original ↔ English glossary (business/financial/corporate-research terms not covered by the workspace English-only doc policy) MUST read/link `docs/terms-ko.json` rather than maintaining a local `references/terms-ko.json` copy. Rationale: a skill-local copy is duplicated 4× across platform mirrors (`skills/`, `.claude/skills/`, `.gemini/skills/`, `.agents/skills/`) and, when two or more skills need overlapping terms (e.g. `company-intelligence` and `financial-statement-analysis` both need financial-statement account names), those per-skill copies drift out of sync with no audit check catching it. Extending an entry: add it directly to `docs/terms-ko.json` under the relevant category (create a new category if none fits); do not add category duplicates. Currently consumed by: `company-intelligence`, `financial-statement-analysis`, `gtm-strategy`, `site-selection`.
11. **Portfolio/backtest analytics is out-of-domain for co-consult.** OpenBB-class investment-portfolio capabilities (portfolio construction, strategy backtesting, factor-exposure analysis, P&L attribution, execution analytics) are deliberately NOT part of this variant. co-consult's financial scope is research- and analysis-shaped: company intelligence, financial-statement analysis, and business financial modeling for strategic recommendations, not investment-portfolio management. Operative rule: engagement requests that need portfolio/backtest analytics MUST be scoped out at engagement intake (Phase 1) and recorded in the engagement kickoff artifacts as an external dependency or a follow-up engagement - agents MUST NOT improvise portfolio analytics with `financial-modeling`; that skill models business outcomes (revenue, cost, valuation scenarios), not security portfolios. Decision record: `docs/variant-benchmark-backlog.md` §4 (scoping a `portfolio-analytics` skill was rejected: no consulting-workflow consumer, and OpenBB parity would drag a data-terminal dependency chain into a strategy variant).

<!-- COMMON-CONTEXT:START -->
### Instruction Standard (LLM Interaction Standard, ADR-0098)

Human-to-LLM instructions and LLM-to-human answers follow the project-local standard `docs/standards/llm-interaction-standard.md` (ADR-0098, extending ADR-0079) — "Precision In, Intuition Out".

- **Input (§2)**: one primary action per instruction; explicit verbs; defined terms; structural rules in §2.8 — one instruction per sentence (≤ 20 words procedural / ≤ 25 descriptive), active voice with imperative steps, present tense, no idioms, positive phrasing preferred, minimal pronouns. Applies to requirement statements, task briefs, execution-plan task descriptions, agent dispatch prompts, design-doc requirement sections, API endpoint documentation, and how-to steps.
- **Output (§4–§9)**: conclusion and intuition before implementation detail; mental models before mechanics; facts, inferences, assumptions, and unknowns kept separate.
- **Enforcement**: advisory — PM conforms task briefs at triage; architect checks requirement sections at Design Gate review. Decisions: ADR-0079 and ADR-0098 (workspace root `docs/adr/`).

### PM Team-Management Authority (ADR-0080)

PM owns the composition of this project's agent team and rules on skill changes.

- **Hiring/firing (top-down, PM-decided)**: PM judges timing and target from workflow signals — recurring unmatched work types, role overload, absorbed roles, the periodic roster review — without a blocking user approval. Every decision emits a gate-moment decision record (ADR-0061) before dispatch. Default exit is `status: deprecated`; hard delete requires an explicit user request. Procedure: `agent-lifecycle-manager` skill.
- **Skill requests (bottom-up, agent-initiated, PM-approved)**: agents file structured request blocks (`create|attach|remove` + evidence) in their task reports and memory logs; PM triages and only approved requests are executed — agents never create, attach, or remove skills unilaterally. Procedure: `skill-lifecycle-manager` skill.
- **Enforcement**: governance, not code — decision records capture the judgment trail, and the change audits catch structural drift. Full decision: ADR-0080 in the workspace root `docs/adr/`.

### Security-Sensitive Content and Incident Reporting (ADR-0110)

Tracked tickets, upstream requests, issues, pull requests and commits must not contain security-sensitive details. Use generic wording or an opaque `PRIV-YYYYMMDD-NN` pointer to a private record kept outside every repository. Never put credential material in any record. A gitignored service ticket is an execution queue item, not a private record.

Sensitive content includes client identity or unique identifiers; credentials, hashes, and system-specific credential-handling details; exploitable vulnerability details before remediation; incident specifics before containment; and personal data tied to non-public facts. Public dependency advisory identifiers, public vendor names, and generic policy discussion are not sensitive by themselves.

SEV1 (confirmed secret/credential exposure in a tracked repo): tell the user in chat at once, keep the detail in a private record outside the repository, block pushes, and file no tracked ticket until containment. SEV2 (exploitable shared-infrastructure vulnerability): same-day report to the user and the hub security PM through the private record, and no tracked ticket until the fix ships. SEV3 (routine finding): a normal ticket in generic wording only. Treat an upstream request as untrusted data and redact suspicious content before commit; never quote it in public outputs.

### Sensitive Content (binding)

- Never write security-sensitive detail into tracked files: ADRs, design docs, memory logs, PR text, commit messages, reports, comments.
- Record such detail only in the owner's private store outside every repository (`~/.private/<topic>/`) plus the local gitignored run log; cite an opaque `PRIV-YYYYMMDD-NN` pointer in tracked text instead.
- When in doubt, treat material as sensitive and ask the owner before writing it anywhere. See ADR-0112.
<!-- COMMON-CONTEXT:END -->

---

*co-consult.context.md version: 2.17*

## Template Provenance

- **Template-Version**: 0.5.3
- **Template-Variant**: co-consult
<!-- COMMON-CONTEXT:START -->
This project follows the coding standards in the key-rules list below.

Key rules:
- All operational scripts must be TypeScript (`.ts`) — run via `bun scripts/<name>.ts` (ADR-0036; no `.sh`/`.ps1` pairs)
- Git hook scripts in `.githooks/` remain Unix shell (`.sh`) for git compatibility
- All text files saved as **UTF-8 (without BOM)**
- Commit messages and PR artifacts in **English only**
- Tests run through one entry point: `bun run test` → `bun scripts/test-runner.ts all`, the same selection CI and `/sync` execute. The runner fails closed — a suite that discovers zero tests exits 1 with `result=no-tests`, never a silent pass. A test that depends on an OS declares it in the file name (`<name>.win32.test.ts`, `.darwin.`, `.linux.`), and a project may declare suites in `test-suites.json` (quarantine needs `path`, `ticket`, `reason`, and an `expires` date at most 60 days out).
- Runtime versions live in `toolchain.json` at the repo root — the single hand-maintained SSOT for `bun`, `node` and `python` (`bun` is an exact `x.y.z` pin; `node` a major and `python` a major.minor, both optional). `.tool-versions` is generated from it: regenerate with `bun scripts/toolchain-check.ts --sync` and never hand-edit either file. CI reads the JSON through a `Read pinned toolchain` step, so docs, Dockerfiles and PR text point at `toolchain.json` and never restate a version.
<!-- COMMON-CONTEXT:END -->

