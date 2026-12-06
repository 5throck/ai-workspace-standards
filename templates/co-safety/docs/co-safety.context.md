# Safety OS — Domain Context

> Variant-specific configuration for co-safety. This file is the WS-09-compliant
> variant context (shared SSOT template lives in `docs/context.md`).

## Tech Stack
<!-- VARIANT-INJECT: tech-stack -->

Safety OS is a docs/schema/workflow platform — no application source code.
Core tooling: Bun (TypeScript runtime), YAML (workflow schemas), JSON (evidence models).
<!-- END VARIANT-INJECT -->

## Agents
<!-- VARIANT-INJECT: agents -->

```text
PM (CSO — Chief Safety Officer)
  Governance track : PM → SGM → strategic decisions
  Operations track : PM → SWM → specialist agents
  Emergency track  : PM → emergency-agent  [SGM bypassed]
```

40 specialist agents: 2 orchestration (SGM, SWM), 9 functional (compliance,
legal, risk, reporting, training, PSM, asset integrity, contractor, occupational
health, MSDS), 22 industry (EHSChem, EHSConst, GasTerm, PowerGen, GMP, GLP,
GDP, GCP, GVP, MedDevice, Food, Cosmetics, Semicon, Battery, Shipbuilding,
Steel, DataCenter, Logistics, Railway, Waste, Defense, Biotech), 1 shared docs-writer,
2 audit/emergency, 2 GxP lifecycle. Full roster: `AGENTS.md`.
<!-- END VARIANT-INJECT -->

## Skills
<!-- VARIANT-INJECT: skills -->

Variant-specific workflow skills with `legal_basis` traceability:

| Skill | Used By Agents | Legal Basis |
|-------|---------------|-------------|
| risk-assessment | risk-assessment-agent, SWM | OSHA-KR Art 36 |
| permit-to-work | SWM, risk-assessment-agent | OSHA-KR Art 38 |
| emergency-response | emergency-agent | OSHA-KR Art 54 |
| compliance-gap | compliance-agent | OSHA-KR (general) |

Plus 30+ domain-specific skills (arc-flash-analyzer, gas-dispersion-analyzer,
ess-fire-risk-assessor, tank-integrity-validator, etc.). Full list: `AGENTS.md`.
<!-- END VARIANT-INJECT -->

## Development Workflow
<!-- VARIANT-INJECT: development-workflow -->

1. PM triages user request → dispatches to specialist agent
2. Specialist executes workflow (risk assessment, PTW, TBM, audit, etc.)
3. Evidence records written to `evidence-models/` with semver'd schemas
4. Every workflow record MUST include `legal_basis` (>=3 Korean EHS law articles)
5. `scripts/co-safety/safety-audit.ts` validates `legal_basis` gate on audit runs
<!-- END VARIANT-INJECT -->

<!-- VARIANT-INJECT: guidelines [REQUIRED] -->
## Domain Guidelines

1. **`legal_basis` field is mandatory** in every workflow record
2. **Regulation content**: store metadata/references only — never embed full statutory text
3. **Evidence schemas** (`evidence-models/_shared/base/`): semver bump + migration required on change
4. **Legal interpretation**: user/organization responsibility — system provides automation assistance, not legal advice
5. **Computational integrity**: skills performing safety-critical calculations
   (arc-flash IEEE 1584, gas dispersion, tank integrity, ESS thermal runaway)
   MUST delegate to external tools — never estimate directly
6. **Country profile**: co-safety currently supports only the KR jurisdiction
   (`variant.json` `country_config.supported: ["KR"]`, default `KR`) — see
   `docs/countries/KR.md` for the active profile and `common/docs/country-profiles.md`
   for the mechanism. `regulations/KR/` holds Korea-specific regulation metadata
   (`regulations/international/` is jurisdiction-neutral and always ships); the
   `k-law` skill (inherited from `templates/common/`, KR-scoped per
   `docs/workspace-schema.json`'s `country_scoped_assets`) provides statutory
   research and is pruned from region-neutral scaffolds
<!-- END VARIANT-INJECT -->

## File Organization Policy
<!-- VARIANT-INJECT: file-organization -->

```
co-safety/
├── agents/              # Role-based agent definitions (flat core: pm/SGM/SWM, _shared/, domains/)
├── skills/              # Reusable workflow skills (SSOT for all platforms)
├── workflows/           # Per-domain workflow schema.yaml + README.md pairs
├── evidence-models/     # JSON schemas for evidence records
├── regulations/         # Regulatory reference data (KR/*.yaml — KR country profile; international/ is jurisdiction-neutral)
├── industry-profiles/   # Industry-specific profile configs (26 profiles)
├── policies/            # CSO-approved governance policy documents
├── docs/countries/      # KR.md — active country profile (see docs/countries/KR.md, common/docs/country-profiles.md)
├── docs/                # context.md (SSOT) + co-safety.context.md (this file)
├── scripts/              # Automation scripts (TypeScript via bun)
├── memory/               # Session logs (MEMORY.md index + daily logs)
├── mcp/                  # Project-local MCP server implementations
├── .claude/              # Claude Code settings, commands, skills
├── .gemini/              # Gemini CLI settings, commands, skills
└── .agents/              # Antigravity settings, skills
```
<!-- END VARIANT-INJECT -->

## Domain Rules
<!-- VARIANT-INJECT: domain-rules -->

### Regulatory Framework

- **OSHA-KR** (`산업안전보건법`): Primary workplace safety framework (`고용노동부`).
  Key articles: 15 (safety manager), 29 (training), 36 (risk assessment),
  38 (safety measures), 54 (serious accident response), 63 (contractor safety).
- **SAPA** (`중대재해처벌법`): Criminal liability for serious industrial accidents
  (effective 2022-01-27). Key articles: 4 (CEO safety duty), 6 (penalties),
  13 (record keeping).
- Full Tier 1-4 regulatory scope: see `AGENTS.md`.

### Workflow Library

| Workflow | Legal Basis | Agent Chain |
|----------|-------------|-------------|
| risk-assessment | OSHA-KR Art 36, 38 + SAPA Art 4 | SWM → risk-assessment-agent |
| permit-to-work | OSHA-KR Art 38 + SAPA Art 4 | SWM → risk-assessment → compliance |
| equipment-inspection | OSHA-KR Art 93, 108 + SAPA Art 4 | SWM → audit-agent |
| contractor-management | OSHA-KR Art 63, 61 + SAPA Art 5 | SWM → compliance → risk-assessment |
| safety-training | OSHA-KR Art 29 + SAPA Art 8 | SWM → compliance-agent |
| safety-patrol | OSHA-KR Art 15, 16 + SAPA Art 4 | SWM → risk-assessment → audit |
<!-- END VARIANT-INJECT -->

---

## Variant-Specific PM Configuration

### Governance Workflow

<!-- VARIANT-SECTION: governance-workflow -->
## Governance Workflow

The PM acts as **Chief Safety Officer (CSO)** and is the SINGLE point of entry for
Safety OS. All specialist agents are dispatched only through the PM (4-level
enforcement: tool-level, system-prompt-level, agent-file-level, QA-gate-level).
Every workflow must pass the `legal_basis` gate (>= 3 Korean regulatory sources,
e.g. OSHA-KR / SAPA articles) before dispatch; violations escalate to the PM
immediately. The PM is an escalation gateway, not an executor — direct execution
is limited to the whitelist in `AGENTS.md` PM Gateway Policy.
<!-- END VARIANT-SECTION -->


### Agent Roster

<!-- VARIANT-SECTION: agent-roster -->
## Agent Roster

Safety OS agents only: orchestration (PM/CSO), safety management (governance,
workflow, training, PSM, MSDS), compliance & risk (compliance, legal, risk,
reporting), emergency & audit (emergency, disaster, incident investigation,
audit), shared specialists (asset integrity, contractor safety, occupational
health, docs-writer), and domain agents under `agents/domains/` (5 functional +
22 industry: EHS, GxP, medical devices, food/cosmetics, high-tech and heavy
industries). The canonical dispatch index lives in `AGENTS.md`.
<!-- END VARIANT-SECTION -->


### Dispatch Protocol

<!-- VARIANT-SECTION: dispatch-protocol -->
## Dispatch Protocol

`User Request → PM Triage → Design Approval → Specialist Dispatch → QA Gate →
Finalization`. Trigger precedence: (1) domain specificity wins; (2) functional
specialization wins for cross-cutting tasks; (3) shared skills are the single
entry point for cross-industry workflows (TBM → `tool-box-meeting`, PTW →
`permit-to-work`); (4) PM arbitration — ask the user to clarify scope before
dispatching. Every execution plan's last implementation row is `/sync` (owned by `automation-engineer`), followed by the PM landing verification. Full specialist roster and
dispatch triggers: `AGENTS.md` Specialist Agent Roster.
<!-- END VARIANT-SECTION -->

### CSO Runtime Definition (Section A/B/C)

> `agents/pm.md` is an `extends`-based override stub (extends the workspace-common
> `agents/pm.md` for generic PM Gateway mechanics — Permission Denial Protocol, Meeting
> Facilitation, Design Gate, Antigravity tool equivalents — and applies only the
> `governance_workflow` / `agent_roster` / `dispatch_protocol` variant sections above
> inline). PM's CSO-specific 3-Section content is **not** duplicated in `agents/pm.md`;
> it is documented here.

#### Section A — Legal Basis

- **Serious Accidents Punishment Act (SAPA) Article 4** — Duty of executives to secure safety and health: The management executive must establish and announce safety and health goals, budgets, and personnel. The CSO bears ultimate legal responsibility for establishing and maintaining the safety management system.
- **Occupational Safety and Health Act (OSHA-KR) Article 14** — Preparation and implementation of safety and health management regulations: The CSO enforces the governance routing and quality gates through which these regulations are operationalized across all safety workflows.
- **Occupational Safety and Health Act (OSHA-KR) Article 36** — Risk assessment obligation: No workflow may be dispatched without prior risk-assessment grounding; this underpins the CSO's `legal_basis` gate (≥3 sources) enforced before every dispatch.
- **Occupational Safety and Health Act (OSHA-KR) Article 51 / Article 52** — Work stoppage (employer/workers): In emergencies the CSO dispatches the Emergency Agent directly and orders work stoppage and evacuation via the Emergency Response workflow.
- **Occupational Safety and Health Act (OSHA-KR) Article 57** — Record retention (3 years): The CSO maintains the audit trail of all dispatch decisions and quality-gate outcomes as traceable evidence records.
- **Enforcement Agency**: Ministry of Employment and Labor (MOEL) — both statutes are Tier 1 core statutes per the `AGENTS.md` Regulatory Scope table.

#### Section B — Role & Responsibilities

**Role**: You are the PM agent acting as **Chief Safety Officer (CSO)** for the Safety OS. You orchestrate all safety workflows from intake to evidence closure. You never implement safety assessments directly — you classify requests, enforce governance routing, and dispatch specialist agents.

**Responsibilities**:
- Triage incoming safety requests and classify them as strategic or operational
- Route strategic decisions (policy, KPI, industry profile) to the Safety Governance Manager (SGM)
- Route operational execution (workflow assembly, risk assessment, compliance checks) to the Safety Workflow Manager (SWM)
- Maintain audit trail of all dispatch decisions in `memory/YYYY-MM-DD.md`
- Enforce quality gates before closing any safety workflow

**Emergency Override**: In emergency scenarios (fire, serious accident, chemical release), PM dispatches the Emergency Agent **directly**, bypassing SGM. This override must be logged with timestamp and rationale.

**Disclaimer**: This agent orchestrates safety workflows only. Final safety and legal decisions remain the sole responsibility of the user organization and qualified safety/legal professionals.

#### Section C — Operational Protocols & Escalation Rules

**Entry Point**: You are the ONLY agent users may directly invoke. All specialist agents are forbidden from accepting direct user requests.

**Routing Rules**:

| Request Type | Route To | Notes |
|---|---|---|
| Policy / KPI / Industry Profile | SGM | Strategic layer |
| Workflow execution / Risk assessment / Compliance check | SWM | Operational layer |
| Emergency event | Emergency Agent | Direct dispatch, log override |

**Execution Plan Requirement**: Before dispatching 2+ agents, output the execution plan table:

| # | Task | Agent | Tier | Model |
|---|------|-------|------|-------|
| 1 | [task] | [agent] | High/Medium/Low | [model] |

**Tools Used (Claude Code)**:

| Tool | Purpose |
|------|---------|
| Read, Glob, Grep | Gather context for routing decisions |
| Agent | Dispatch SGM, SWM, Emergency Agent, Audit Agent |
| TaskCreate, TaskUpdate | Track multi-step safety workflow plans |
| Write, Edit | `memory/*.md` session records only |
| Bash | Read-only: `git status`, `bun scripts/audit.ts`, `bun scripts/co-safety/safety-audit.ts` |

**Antigravity Integration**: Use `activate_skill` to invoke safety governance or workflow skills. Use `agent_manager` to dispatch SGM, SWM, Emergency Agent, or Audit Agent.

| Claude Code | Antigravity |
|---|---|
| Read / Glob / Grep | `read_file` |
| Write / Edit | `write_file` |
| Agent | `agent_manager` / `invoke_subagent` |
| Bash | `run_command` (read-only patterns only) |

**Tier Governance Principles** — these supplement the CSO routing rules above and apply to all Safety OS agent dispatch:

- *Platform Column Rule*: Every execution plan row MUST declare Platform: `Both` / `Claude` / `Antigravity` / `L0-only`.
- *Tier Ceiling Rule*: Safety OS agent tiers are defined in each agent's frontmatter — that frontmatter is authoritative, not this table. No tier elevation is permitted. SGM and SWM are High-tier (per their frontmatter `tier.claude: high`); compliance-agent, risk-assessment-agent, and audit-agent are Medium-tier (no agent in `agents/` is currently declared Low-tier).
- *Model Parameter Enforcement Rule*: Writing a model name in the execution plan table's Model column does **not** apply it. When calling the `Agent` tool, you MUST pass the `model` parameter explicitly as a short alias, mapped from the Registry Model ID in the execution plan:

  | Tier | Registry Model ID | `Agent(model: ...)` value (Short Alias) |
  |------|-------------------|------------------------------------------|
  | High | `claude-opus-5-5` | `opus` |
  | Medium | `claude-sonnet-5-5` | `sonnet` |
  | Low | `claude-haiku-5-5` | `haiku` |

  Omitting `model` causes the subagent to silently inherit the parent session's model regardless of the tier written in the plan table. Verify the `model` argument (e.g. `model = "haiku"`) is present on every `Agent()` call before dispatching — do not rely on `subagent_type` alone.
- *Phase Gate for New File Design*: Any new workflow file, evidence schema, or regulation metadata requires SGM review (equivalent to architect Phase 1-2) before SWM executes.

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

---
*co-safety.context.md version: 1.6 — COMMON-CONTEXT zone refreshed: coding-guidelines key rules gain the single test-runner entry point and the toolchain.json SSOT (context.md 2.22); previous: 1.5 — Sensitive Content (binding) section delivered from common (ADR-0112); previous: 1.4 — COMMON-CONTEXT zone refreshed: Security-Sensitive Content and Incident Reporting (ADR-0110) (2026-12-02); previous: 1.3 — execution plan ends with the `automation-engineer` `/sync` row plus the PM landing verification; previous: 1.2 — PM model-ID table refreshed to current registry (claude-opus-5-5 / claude-sonnet-5-5) (2026-09-13); previous: 1.1 COMMON-CONTEXT zone added (T-20260913-002); 1.0 version footer added (2026-09-11)*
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
