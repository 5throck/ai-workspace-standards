# [Project Name] —co-develop Configuration

> Extends docs/context.md. This file IS the customization layer for this project.
> context.md is IMMUTABLE —all project-specific changes belong here.
>
> Read order for all AI tools:
>   1. docs/context.md              —immutable project identity (architecture, standards)
>   2. docs/co-develop.context.md   —THIS FILE —tech stack, agents, skills, workflow

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Language** | [e.g., TypeScript 5+ / Python 3.11+] |
| **Framework** | [e.g., Next.js / FastAPI / none] |
| **Database** | [e.g., PostgreSQL + Prisma / SQLite / none] |
| **Key Libraries** | [e.g., react-query, zod, httpx] |
| **Package Manager** | [e.g., pnpm / npm / uv] |
| **Testing** | [e.g., Vitest + Playwright / pytest] |

---

## Agents

<!-- context-proximity: agent roles summarized here for AI context window efficiency; authoritative definitions in agents/*.md -->

<!-- Add/remove rows as agents are introduced or retired via lifecycle management. -->
<!-- Status: active | deprecated | experimental -->

| Agent | File | Role | Status |
|-------|------|------|--------|
| PM (Orchestrator) | `agents/pm.md` | Workflow management, dispatch, quality gates | active |
| Architect | `agents/architect.md` | System design, ADR production | active |
| Code Writer | `agents/code-writer.md` | Implementation per approved plan | active |
| Test Runner | `agents/test-runner.md` | Test authoring and execution | active |
| Security Monitor | `agents/security-monitor.md` | Security review, hook enforcement | active |
| Designer | `agents/designer.md` | UI/UX specs and component definitions | active |
| Stack Setup | `agents/stack-setup.md` | Unknown tech stack identification, risk-assessed setup plan, security-reviewed environment bootstrap | active |
| I18N Specialist | `agents/i18n-specialist.md` | Locale documentation — translation zones, language-policy enforcement, Korean plain-language output (common extends-stub; engaged on demand) | active |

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

## Environment Setup

- Copy `.env.sample` —`.env` and fill in all required values.
- **Node.js**: `bun install`
- **Python**: `python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt`
- Required env keys (see `.env.sample`): *(fill in after project creation)*

---

## Development Workflow

```
Edit code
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

### Agent Dispatch Order (co-develop standard)

```
PM —Architect (design + ADR)
   —Code Writer (implementation)
   —Test Runner (QA gate)
   —Security Monitor (review)
```

### Workflow Phases

Canonical 7-phase model (see `docs/phase-definitions.md`):

| Phase | Name | What Happens |
|-------|------|--------------|
| 0 | Team Assembly & Environment Baseline | PM assembles the team and confirms scope; `stack-setup` (optional) and `security-monitor` establish the environment baseline |
| 1 | Analysis & Stack Setup | `architect` analyzes requirements and acceptance criteria into an implementation-ready brief |
| 2 | Design Review & Approval | `architect` produces the implementation plan + ADR; explicit user approval required before execution |
| 3 | UI/UX Design | `designer` (optional) produces wireframes, component specs, and design tokens when a UI/UX component is in scope |
| 4 | Implementation & QA Gate | Code Writer → Test Runner — loop up to 3× on failures |
| 5 | Security Review & Lifecycle Finalization | `security-monitor` runs the pre-PR advisory check; PM logs decisions and updates governance records |
| 6 | Quality Assurance & Finalization | PM runs the audit, dispatches `/sync` to `automation-engineer`, and verifies the PR landing |

---

<!-- VARIANT-INJECT: guidelines [REQUIRED] -->
## Coding Guidelines

### Core Rules

1. **Think before coding** —state assumptions; if uncertain, ask.
2. **Simplicity first** —minimum code that solves the problem.
3. **Surgical changes** —touch only what is necessary.
4. **No hardcoded secrets** —always use env vars / `.env.sample`.
5. **PR required** —all changes via `/sync`; never direct push to main.

### Plan Mode

Enter plan mode when: new feature, significant refactor, or change touches more than 2 files.

### Subagent Pattern

Each implementation task follows the Phase 4 execution loop:
1. **code-writer** implements
2. **test-runner** verifies acceptance criteria
3. **audit script** validates compliance
Maximum 3 iterations before escalating to user.

### Hybrid Scripting
All scripts are TypeScript (`.ts`) executed via Bun — no `.sh`/`.ps1` counterparts (ADR-0036).

### Package Policy

Prefer OSI-approved licenses: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC.
Avoid: GPL-3.0, AGPL-3.0, SSPL, BSL unless explicitly justified.

<!-- END VARIANT-INJECT -->

---

## Computational Integrity

All numeric outputs in deliverables (aggregations, statistics, percentages, metrics) must be computed by executed code (bun/TypeScript scripts) — never by the AI performing arithmetic directly. High-precision or safety-critical domains (Class A: aerospace, precision control, regulated finance) require validated external tools. See `docs/context.md` § Computational Integrity Standards for the full policy; label AI estimates **approximate**.

---


## File Organization Policy

### Recommended Folder Structure (co-develop)
| Folder | Purpose |
|--------|---------|
| `docs/adr/` | Architecture Decision Records |
| `docs/specs/` | Technical specifications |
| `docs/api/` | API documentation |
| `memory/` | Session logs, meeting transcripts, QA reports, stack-setup records |

---

## Per-Role Deliverable Artifacts

Every specialist dispatch leaves one durable artifact on disk - never chat output only (MetaGPT-style PRD/design/task hand-off chain). The same contract is stated in each agent file's `## Output Format → Required Deliverable Artifact` section.

| Role | Required artifact | Path convention | Consumed by |
|------|-------------------|-----------------|-------------|
| PM | Execution plan table + session log | `memory/YYYY-MM-DD.md` (workspace-governed, see AGENTS.md §5) | All specialists |
| architect | Implementation plan doc (+ ADR for architectural decisions) | `docs/specs/<NNNN>-<slug>-design.md`, `docs/adr/NNNN-slug.md` | designer, code-writer |
| designer | Design specification (wireframes, components, tokens) | `docs/specs/<NNNN>-<slug>-ui-spec.md` | code-writer |
| code-writer | Source change + colocated tests (+ `docs/api/` when interfaces change) | project source tree | test-runner |
| test-runner | QA Report (audit + tests + acceptance verdict) | `memory/qa/<YYYY-MM-DD>-<slug>.md` | PM |
| security-monitor | Structured finding files + scan summary | `security/YYYY-MM-DD-{slug}.md` | PM |
| stack-setup | Approved setup record (commands, sources, risks, results) | `memory/<YYYY-MM-DD>-stack-setup-<slug>.md` | PM, future sessions |

---

## Domain Rules

<!-- co-develop variant specific rules —edit after project creation -->
1. All implementation must have a corresponding test.
2. Architecture changes require Architect agent ADR before implementation.
3. Security Monitor must review before any PR targeting auth, secrets, or infra. **[DEVELOP-R1]**
4. Every specialist dispatch must leave its Required Deliverable Artifact on disk - chat output alone does not complete a hand-off (see Per-Role Deliverable Artifacts). **[DEVELOP-R2]**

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

*co-develop.context.md version: 1.6 — COMMON-CONTEXT zone refreshed: coding-guidelines key rules gain the single test-runner entry point and the toolchain.json SSOT (context.md 2.22); previous: 1.5 — Sensitive Content (binding) section delivered from common (ADR-0112); previous: 1.4 — COMMON-CONTEXT zone refreshed: Security-Sensitive Content and Incident Reporting (ADR-0110) (2026-12-02); previous: 1.3 — Phase 6 finalization wording: `/sync` is dispatched to `automation-engineer`; previous: 1.2 — Per-Role Deliverable Artifacts chain + [DEVELOP-R2] added (2026-08-25); previous: 1.1 normalized to canonical template structure*
