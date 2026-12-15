# [Project Name] —co-design Configuration

> Extends docs/context.md. This file IS the customization layer for this project.
> context.md is IMMUTABLE —all project-specific changes belong here.
>
> Read order for all AI tools:
>   1. docs/context.md             —immutable project identity (architecture, standards)
>   2. docs/co-design.context.md   —THIS FILE —design stack, agents, skills, workflow

---

## Design Stack

| Layer | Technology / Standard |
|-------|----------------------|
| **Design Tokens** | JSON SSOT (`tokens.json`) compiled to CSS custom properties + TS via `scripts/compile-tokens.ts` (themes emitted as `[data-theme]` blocks) |
| **Component Library** | Custom, token-bound primitives catalog (`docs/component-primitives.md`); no external UI dependency |
| **Prototyping Tool** | Built-in vanilla TypeScript playground (`playground/`, Vite) — live pattern demos with accessibility evidence |
| **Handoff Format** | `docs/component-primitives.md` + `docs/screen-patterns.md` + `docs/accessibility.md` + compiled token artifacts |
| **Research Tools** | UX audit → re-audit walkthroughs + `accessibility-audit` skill (axe-core, WCAG 2.1 AA) |

> The design system of record is `docs/component-primitives.md` and `tokens.json`; this table is a pointer summary.

---

## Agents

<!-- context-proximity: agent roles summarized here for AI context window efficiency; authoritative definitions in agents/*.md -->

<!-- Add/remove rows as agents are introduced or retired via lifecycle management. -->
<!-- Status: active | deprecated | experimental -->

| Agent | File | Role | Status |
|-------|------|------|--------|
| Design PM (Orchestrator) | `agents/pm.md` | Design workflow management, dispatch, quality gates | active |
| I18N Specialist | `agents/i18n-specialist.md` | Locale configuration, formatting, text layout guidance | active |
| UX Researcher | `agents/ux-researcher.md` | User research and insights | active |
| Design Lead | `agents/design-lead.md` | Design direction and system architecture | active |
| Visual Designer | `agents/visual-designer.md` | Visual designs and specifications | active |
| Prototype Engineer | `agents/prototype-engineer.md` | Interactive prototypes and handoff | active |
| Storyteller | `agents/storyteller.md` | Brand narrative, design principles, cross-pattern consistency | active |
| Typography Expert | `agents/typography-expert.md` | Type hierarchy and font systems | active |
| Service Designer | `agents/service-designer.md` | End-to-end service experience design | active |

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
Design brief received
  —
/sync "type(scope): description"
  —
  0. git add <task files> —stage task files explicitly (never git add -A)
  1. memory/YYYY-MM-DD.md —session log (4-section format) + MEMORY.md index update
  2. CHANGELOG.md [Unreleased] —entry required; empty CHANGELOG is fatal
  3. audit gate —abort on failure
  4. pr/<timestamp>-<slug> branch created (if on main)
  5. commit + push + gh pr create (English PR body)
```

> Normative pipeline: `.agents/skills/sync/SKILL.md` (step order, scoped staging, PR-body contract). This block is a compact summary.

### Agent Dispatch Order (co-design standard)

```
Design PM
  —UX Researcher + Design Lead (parallel —research + strategy)
  —Visual Designer —Prototype Engineer (sequential —design + prototype)
  —UX Researcher (validation loop —continuous)
  —Design Lead + Visual Designer (system refinement + handoff)
```

### Workflow Phases

| Phase | Name | What Happens | Who Acts |
|-------|------|--------------|----------|
| 0 | Project Initiation | Clarify the design objective, confirm scope, assemble the team | PM |
| 1 | User Research & Narrative Foundation | User research, personas, design philosophy statement | `ux-researcher`, `storyteller` |
| 2 | Design Direction & Approval | Direction + token architecture synthesized; explicit user-approval gate | PM + `design-lead`, `storyteller` |
| 3 | Design System & Execution | High-fidelity designs, specifications, type system per approved direction | `design-lead`, `visual-designer`, `service-designer`, `typography-expert` |
| 4 | Prototyping & Handoff | Interactive prototypes, interaction specs, developer handoff docs | `prototype-engineer` (optional support: `i18n-specialist`) |
| 5 | Lifecycle Finalization | Governance records updated, decisions logged | PM |
| 6 | Quality Assurance & Finalization | Audit gate, `/sync`, PR | PM |

> Authoritative phase model: [docs/phase-definitions.md](phase-definitions.md) (derived from agent frontmatter `phases:`).

---

<!-- VARIANT-INJECT: guidelines [REQUIRED] -->
## Design Guidelines

### Core Principles

1. **User-centered** — all design decisions grounded in user needs and research.
2. **Consistency first** — follow the established design system; document exceptions.
3. **Accessibility** — WCAG 2.1 AA compliance required for all UI components.
4. **Simplicity** — prefer fewer, well-considered decisions over complex solutions.
5. **PR required** — all design changes via `/sync`; never direct push to main.

### Design System

Maintain component library consistency: reuse existing components before creating new ones. Document new components in `docs/specs/` (see Recommended Folder Structure below). Component-to-token bindings are defined in `docs/component-primitives.md`; token values live in `tokens.json` (SSOT).

### Hybrid Scripting

All scripts are TypeScript (`.ts`) executed via Bun — no `.sh`/`.ps1` counterparts (ADR-0036).
<!-- END VARIANT-INJECT -->

---

## Computational Integrity

All numeric outputs in deliverables (aggregations, statistics, percentages, metrics) must be computed by executed code (bun/TypeScript scripts) — never by the AI performing arithmetic directly. High-precision or safety-critical domains (Class A: aerospace, precision control, regulated finance) require validated external tools. See `docs/context.md` § Computational Integrity Standards for the full policy; label AI estimates **approximate**.

---


## File Organization Policy

### Recommended Folder Structure (co-design)
| Folder | Purpose |
|--------|---------|
| `docs/designs/` | Design decisions and rationale |
| `docs/specs/` | UI/UX specifications |
| `docs/prototypes/` | Prototype documentation |
| `memory/` | Session logs, design review transcripts |

---

## Domain Rules

<!-- co-design variant specific rules —edit after project creation -->
1. Design tokens must be documented before implementation.
2. All new components require design system review from Design Lead. **[DESIGN-R1]**
3. User testing findings must be logged to memory/ before design decisions are finalized.
4. Theme presets (`tokens.json` → `themes`) override color and shadow tokens only — layout tokens (typography, spacing, borderRadius) are theme-invariant. Adding or changing a theme preset requires visual-designer approval, same as the base palette. **[DESIGN-R2]**
5. When changing `playground/` dependencies, run its install and checks from `playground/`; its manifest is separate from the project root.
6. The root `package.json` `overrides` security floor for esbuild (`esbuild >= 0.28.1`, dev-server advisory GHSA-67mh-4wv8-2f99) does **not** reach the playground's nested install — esbuild resolves 0.25.x transitively via vite inside the sub-package, unconstrained by the root manifest's `overrides`. Flag any playground dependency-audit work accordingly.

---

## Decision-Records Topology

This project keeps **no local `docs/adr/` ledger** — by design, not omission:

- Normative workspace decisions live in the **workspace root** `docs/adr/`
  (e.g. ADR-0061 gate-moment decision records, ADR-0065 accessibility baseline,
  ADR-0066 design pipeline, ADR-0068 Universal Design lens, ADR-0070 rendered-preview
  verification, ADR-0073 template upgrade, ADR-0074 Universal Design Gate, ADR-0078
  LLM work routing, ADR-0079 instruction writing standard, ADR-0080 PM team
  management, ADR-0090 thin dispatch, ADR-0093 Hermes delivery).
- **Project-level** decision records are design docs under `docs/designs/`,
  registered in `docs/specs/registry.json` via `scripts/spec-register.ts` (the
  Universal Design Gate's project-side trail).

Do not create a parallel local ADR ledger; reference workspace ADRs by number.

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

*co-design.context.md version: 1.9*
