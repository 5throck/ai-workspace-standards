# [Project Name] —co-work Configuration

> Extends docs/context.md. This file IS the customization layer for this project.
> context.md is IMMUTABLE —all project-specific changes belong here.
>
> Read order for all AI tools:
>   1. docs/context.md            —immutable project identity (architecture, standards)
>   2. docs/co-work.context.md    —THIS FILE —tool stack, agents, skills, workflow

---

## Tool Stack

| Purpose | Tool |
|---------|-------|
| **Research** | [e.g., Perplexity, Google Scholar, Zotero] |
| **Documentation** | [e.g., Notion, Google Docs, Markdown] |
| **Coordination** | [e.g., Calendly, Slack, MS Teams] |
| **Productivity Suite** | [e.g., MS365, Google Workspace] |
| **Version Control** | Git + LFS for large assets |

---

## Agents

<!-- context-proximity: agent roles summarized here for AI context window efficiency; authoritative definitions in agents/*.md -->

<!-- Add/remove rows as agents are introduced or retired via lifecycle management. -->
<!-- Status: active | deprecated | experimental -->

| Agent | File | Role | Status |
|-------|------|------|--------|
| Collaboration PM (Orchestrator) | `agents/pm.md` | Collaboration workflow management, dispatch | active |
| Analyst | `agents/analyst.md` | Research and data analysis | active |
| Content Writer | `agents/content-writer.md` | Documentation and communication | active |
| Project Coordinator | `agents/project-coordinator.md` | Schedule and stakeholder management | active |
| Storyteller | `agents/storyteller.md` | Narrative framework and audience alignment | active |
| Technical Writer | `agents/technical-writer.md` | Technical documentation and specifications | active |
| MS365 Expert | `agents/ms365-expert.md` | MS365 / SharePoint automation and publishing | active |

> Lifecycle management: `bun scripts/agent-lifecycle-audit.ts`
> After any agent change, update AGENTS.md and this table.

---

## Skills

<!-- Add/remove rows as skills are introduced or retired via lifecycle management. -->
<!-- Status: active | deprecated | experimental -->

<!-- DYNAMIC_SKILLS_START -->
<!-- DYNAMIC_SKILLS_END -->

> Lifecycle management: `bun scripts/skill-lifecycle-audit.ts`

> **Lifecycle procedures**: See `templates/common/docs/context.md § Lifecycle Management`

---

## Development Workflow

```
Brief / task received
  —
/sync "feat: description"
  —
  1. audit.ts —abort on failure
  2. memory/YYYY-MM-DD.md —session log (4-section format)
  3. MEMORY.md index update
  4. git add -A —commit
  5. pr/<date>-<slug> branch created (if on main)
  6. git push + gh pr create
```

### Agent Dispatch Order (co-work standard)

```
Collaboration PM
  —Analyst (research —async)
  —Storyteller (narrative framework)
  —Content Writer + Technical Writer (parallel drafting)
  —Project Coordinator (stakeholder review loop)
  —Content Writer + Storyteller (polish)
  —MS365 Expert (publication)
```

### Workflow Phases

| Phase | Name | What Happens | Primary Owner |
|-------|------|--------------|---------------|
| 0 | Team Assembly | PM forms collaboration team and establishes objectives | PM |
| 1 | Async Research & Discovery | Independent data gathering and fact-checking | Analyst |
| 2 | Narrative Framework & Alignment | Draft core storyline; obtain stakeholder alignment | Storyteller |
| 3 | Collaborative Drafting | Parallel creation of prose and technical docs | Content Writer, Technical Writer |
| 4 | Iterative Stakeholder Review | Continuous feedback loops with SMEs | Project Coordinator |
| 5 | Stylistic Polish & Finalization | Final formatting, brand voice refinement | Content Writer, Storyteller |
| 6 | Automated Publication | Push artifacts to channels, archive, notify stakeholders | MS365 Expert |

---

<!-- VARIANT-INJECT: guidelines [REQUIRED] -->
## Writing Guidelines

### Core Principles

1. **Audience-first** — write for the reader; tailor tone, depth, and format to their context.
2. **Clarity over cleverness** — plain language preferred; no jargon without definition.
3. **Evidence-based** — all claims supported by sources or data; cite inline.
4. **Consistent voice** — follow the established style guide for tone and terminology.
5. **PR required** — all content changes via `/sync`; never direct push to main.

### Content Review Process

All content must pass a peer review before publication. Use the content review checklist in `docs/content-review-checklist.md`.

### Hybrid Scripting

All scripts are TypeScript (`.ts`) executed via Bun — no `.sh`/`.ps1` counterparts (ADR-0036).
<!-- END VARIANT-INJECT -->

## Automation Runbook — When to Script vs When to Hand Off

Every recurring task in an engagement lands in exactly one of three lanes. Decide **before the second manual repetition**; record the decision (lane + one-line reason) in the engagement coordination log.

| Lane | Use when | Owner | Artifact |
|------|----------|-------|----------|
| **1. Workspace script** | Inputs/outputs are workspace files; the transform is deterministic; reruns happen inside this engagement | any agent, via `bun scripts/...` (TypeScript only — ADR-0036) | script under `scripts/co-work/` + SCRIPTS.md row once it recurs |
| **2. Platform automation (hand-off)** | Cross-system triggers or schedules that outlive the engagement; needs org credentials/tenancy; multi-step human approvals | `project-coordinator` PLANS it — connector id + node id cited from `docs/connector-schemas.json` **[WORK-R2]** | automation proposal; execution lands in the org's workflow platform (n8n / Power Automate class), never in this workspace |
| **3. Human process** | Judgment-heavy, stakeholder-relations nuance, or ≤2 expected occurrences | the responsible agent | written runbook step in the engagement coordination doc |

**Decision ladder** (first match wins):

1. Does it touch systems outside the workspace (mail, chat, forms, ERP) or must it keep running after the engagement? → Lane 2.
2. Would a script need credentials the workspace must not hold? → Lane 2.
3. Is the expected occurrence count ≤2, or does quality depend on human judgment? → Lane 3.
4. Otherwise → Lane 1.

**Tie-breakers**: torn between Lanes 1 and 2, prefer Lane 1 for anything that produces deliverable content (Computational Integrity applies to it) and Lane 2 only for orchestration around that content. When a Lane 3 task reaches its third repetition, re-decide — it has usually become Lane 1 or 2 by then.

**Hard boundaries**: connector contracts are planning artifacts, not executors (Domain Rule 5) — the workspace never runs a cross-system automation. Conversely, deliverable-producing computation never lives in an external platform, where it escapes version control and audit.

---

## Computational Integrity

All numeric outputs in deliverables (aggregations, statistics, percentages, metrics) must be computed by executed code (bun/TypeScript scripts) — never by the AI performing arithmetic directly. High-precision or safety-critical domains (Class A: aerospace, precision control, regulated finance) require validated external tools. See `docs/context.md` § Computational Integrity Standards for the full policy; label AI estimates **approximate**.

---

## Humanize External (Korean AI-tell lint)

The external clone declared in `external-deps.json` (spec `docs/designs/2026-11-16-humanize-external-design.md`; 2026-11-21 owner ruling per `docs/designs/2026-11-21-cowork-imnotai-retirement-design.md` retired the former im-not-ai dependency) supports Korean prose quality checks:

| id | upstream | pin | provides |
|----|----------|-----|----------|
| `humanize` | `5throck/Humanize` (MIT) | `v1.0.3` | local lint server (`serve.ts`, `engine/rules.js`) that detects Korean AI-tell patterns |

It installs into the gitignored `external/<id>/` directory.

```bash
bun scripts/external-deps.ts install --id humanize
bun scripts/humanize/humanize-adapter.ts serve [--port 8765]
bun scripts/humanize/humanize-adapter.ts analyze <file> [--url http://localhost:8765] [--json]
bun scripts/humanize/humanize-adapter.ts paths [--json]
bun scripts/humanize/humanize-adapter.ts selftest
```

- Agents call `scripts/humanize/humanize-adapter.ts` only — never a clone file directly — and never edit files inside `external/`.
- `analyze` is advisory: when the server is unreachable it prints "humanize: lint unavailable (server unreachable)" and exits 0, so it never blocks a build.
- The `humanize` pin `v1.0.3` (commit `26c29a8`, 2026-12-01; package.json toolchain-pin delta over v1.0.2) carries upstream v1.0.1's rule-engine relocation into `engine/` (`rules.js` → `engine/rules.js`, `prompt.js` → `engine/prompt.js`, `chunking.js` → `engine/chunking.js`; adds `engine/lexicon.js`, `engine/lexicon-data.js`, `engine/fidelity.js`) — the adapter's selftest contract follows the new layout.

### LLM configuration (dormant — nothing wired today)

Everything the fleet consumes from humanize is the offline rules engine (`/api/analyze` — zero LLM calls), so no LLM key is needed today and the manifest declares no `config` block. The configuration path below exists so the day humanize's upstream LLM mode is wired (browser-UI polish via `/proxy`, the eval harness) it has a sanctioned home (spec `docs/designs/2026-11-28-external-llm-config-design.md`, DEC-20261129-001; delivered by T-20261129-001):

- **Config file**: one gitignored project file, `external-config/humanize.env`, filled in from the upstream sample `external/humanize/.env.sample` — the humanize-native tuple `LLM_PROVIDER` / `LLM_API_KEY` / `LLM_MODEL` / optional `LLM_BASE_URL`. The upgrade pass auto-appends the path to `.gitignore` (the file is the single on-disk copy of the secret — never commit it, never print it).
- **Declaration**: the `humanize` entry in `external-deps.json` gains an optional `config` block (`{path, requires, mode, materialize}` — `mode: "required"` or `"optional-degrade"`, `materialize: "clone-env"`). Unknown shapes are manifest parse errors.
- **Materialization**: on every `serve`/`analyze`, the adapter makes `external/humanize/.env` a relative symlink to the config file (recreated fresh each run, so a pin re-fetch cannot strand a stale copy). A REAL file found at `.env` — e.g. written by the upstream UI's `/env-save` — is left untouched with a warning naming both surfaces.
- **Doctrine amendment (narrow)**: the "never edit files inside `external/`" rule above gains exactly one sanctioned exception — the adapter may manage `external/humanize/.env` as runtime configuration state, exactly as the upstream's own `/env-save` does. No other clone file is ever touched.
- **Startup behavior**: `mode: "required"` + missing file → typed error naming the remediation (`create it from external/humanize/.env.sample`) with the distinct exit code 4; `mode: "optional-degrade"` + missing → one-line degrade notice and the flow proceeds (the lint itself never needs a key).
- **Gate honesty (V11)**: `bun scripts/external-deps.ts verify` checks a required-mode config's presence, parseability (`KEY=VALUE`, `#` comments, optional `export ` prefix, quoted values) and key NAMES — values are never read, compared, logged, or emitted. The upgrade pass runs the same gate BEFORE any compatibility test or pin move (missing required config holds the pin, selftest not run).
- **ADR-0091 layering — do not conflate**: external config keys are humanize-native `LLM_*` names inside a gitignored FILE (`external-config/humanize.env`) consumed by the external clone — a different layer from the project's application-level ADR-0091 convention (`CO_WORK_LLM_PROVIDER|BASE_URL|API_KEY|MODEL` env vars consumed by co-work's own app code). The two never mix; one configures an external tool, the other configures this project's LLM stack.

---

## File Organization Policy

### Recommended Folder Structure (co-work)
| Folder | Purpose |
|--------|---------|
| `deliverables/reports/` | Final deliverables, client-ready reports |
| `deliverables/drafts/` | Work-in-progress documents and drafts |
| `deliverables/research/` | Research findings, analytical outputs, data analysis results |
| `deliverables/references/` | Reference materials, source archives, citations, supporting documents |
| `deliverables/presentations/` | Client presentation decks |
| `memory/` | Session logs, meeting transcripts |

> **Note**: The `deliverables/` subdirectories and their README.md files are created during project scaffolding.

### Output Destination Mapping

Each agent saves its deliverables to the designated folder with the naming convention `{topic}-YYYY-MM-DD[_ko].md`, where `{topic}` is derived from the engagement subject or client brief.

**Language Convention**: Deliverables are written in **Korean** by default. Korean-language files use the `_ko.md` suffix. English-language deliverables (only on explicit client request) use `.md` without suffix.

| Output Type | Destination | Naming Convention (Korean default) |
|-------------|-------------|-------------------|
| Final deliverables, client-ready reports | `deliverables/reports/` | `{topic}-report-{YYYY-MM-DD}_ko.md` |
| Work-in-progress documents and drafts | `deliverables/drafts/` | `{topic}-draft-{YYYY-MM-DD}_ko.md` |
| Research findings, analytical outputs | `deliverables/research/` | `{topic}-analysis-{YYYY-MM-DD}_ko.md` |
| Source archives, reference materials | `deliverables/references/` | `{topic}-{source-type}-ref-{YYYY-MM-DD}_ko.md` |
| Client presentation decks (final PPTX) | `deliverables/presentations/` | `{topic}-deck-{YYYY-MM-DD}_ko.pptx` |

---

## Domain Rules

<!-- co-work variant specific rules —edit after project creation -->
1. All research findings must be logged to memory/ with source citations.
2. Stakeholder review comments must be tracked in the project coordination log.
3. Publication artifacts must be version-controlled before distribution.
4. Corporate document styles are SSOT'd at `docs/document-style-registry.json` - style bundles keyed by document type (memo, report, deck, reserved spreadsheet) for OOXML compilation. Agents producing OOXML deliverables MUST read the registry for the target document type rather than inventing styles; see `docs/document-style-registry.md` for the schema and consumption contract. **[WORK-R1]**
5. Workflow connector contracts are SSOT'd at `docs/connector-schemas.json` - trigger/event and action node contracts per integration (n8n-style node typing) for coordination automations. `project-coordinator` automation proposals MUST cite a connector id + node id from the pack; contracts are planning artifacts, not executors. See `docs/connector-schemas.md` for the schema and consumption contract. **[WORK-R2]**
6. **Automation lane decisions follow the Automation Runbook** **[WORK-R3]**: before the second manual repetition of any recurring task, record a lane decision (workspace script / platform hand-off / human process) with a one-line reason in the engagement coordination log, per the decision ladder in the Automation Runbook section. Cross-system automations are planned via `docs/connector-schemas.json` and executed in the org's workflow platform — never from this workspace; deliverable-producing computation stays in workspace scripts.

---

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

---

*co-work.context.md version: 1.12 — COMMON-CONTEXT zone refreshed: coding-guidelines key rules gain the single test-runner entry point and the toolchain.json SSOT (context.md 2.22); previous: 1.11 — Sensitive Content (binding) section delivered from common (ADR-0112); previous: 1.10 — COMMON-CONTEXT zone refreshed: Security-Sensitive Content and Incident Reporting (ADR-0110) (2026-12-02); previous: 1.9 — Humanize External section: pin v1.0.2 → v1.0.3 (commit `26c29a8`; package.json toolchain-pin delta over v1.0.2, issue #2288); prior: 1.8 — Humanize External section: 'LLM configuration (dormant)' subsection added (external-config/humanize.env contract, adapter .env symlink materialization + the narrow doctrine amendment, D4 exit-4/degrade postures, V11 value-blind gate, ADR-0091 layering cross-reference; T-20261129-001, spec docs/designs/2026-11-28-external-llm-config-design.md); prior: 1.7 — Humanize External section: pin v1.0.0 → v1.0.2 and the rule-engine relocation (rules.js → engine/rules.js; adapter selftest contract follows the new layout; T-20261127-004); prior: 1.6 — Humanize External section: im-not-ai dependency retired per the 2026-11-21 owner ruling (adapter = sole Humanize coupling; docs/designs/2026-11-21-cowork-imnotai-retirement-design.md); prior: 1.5 — Humanize External section added (humanize + im-not-ai external deps, spec 2026-11-16-humanize-external-design); prior: 1.4 — Automation Runbook section added + Domain Rule 6 [WORK-R3] (when to script vs when to hand off; backlog §8 Open row 14, closed 2026-08-26); connector-schemas referenced (Domain Rule 5)*
