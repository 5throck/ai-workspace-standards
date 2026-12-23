# co-price Context

> Extends docs/context.md. This file IS the customization layer for this project.
> context.md is IMMUTABLE — all project-specific changes belong here.
>
> Read order for all AI tools:
>   1. docs/context.md                — immutable project identity (architecture, standards)
>   2. docs/co-price.context.md       — THIS FILE — tech stack, agents, skills, workflow

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Language** | TypeScript 5+ (strict) |
| **Framework** | Next.js 16 (App Router, React 19) · Standalone output |
| **Database** | SQLite + Prisma 7 ORM (@prisma/adapter-better-sqlite3) |
| **Math Engine** | mathjs BigNumber wrappers (`fAdd/fSub/fMul/fDiv`) — no IEEE 754 drift |
| **Validation** | Zod runtime guards |
| **Styling** | Tailwind CSS 4 · Onyx 2.0 design system |
| **Auth** | NextAuth v4 (dynamic cookie prefixing) |
| **AI Transport** | self-built multi-provider fetch adapters (ADR-0003) — zero LLM SDKs |
| **Package Manager** | Bun (single lock source `bun.lock`, ADR-0001) |
| **Testing** | Vitest harness ([Ref:] tagged) |

---

## Agents

16 agents across five groups. Full roster/dispatch: [`AGENTS.md`](../AGENTS.md);
authoritative definitions in `agents/*.md`.

| Agent | File | Role | Status |
|-------|------|------|--------|
| PM (Pricing Consulting Orchestrator) | `agents/pm.md` | Dual-lifecycle orchestration; sole dispatcher | active |
| finance-strategy-lead | `agents/finance-strategy-lead.md` | Multi-industry pricing/P&L LaTeX spec authorship | active |
| cost-asset-mgmt | `agents/cost-asset-mgmt.md` | Cost structures, depreciation, shock bands | active |
| cpa-auditor | `agents/cpa-auditor.md` | Double-entry audit, `[Ref:]` harness certificates | active |
| pricing-strategist | `agents/pricing-strategist.md` | Diagnostics → F/T/S recommendations | active |
| market-intelligence-analyst | `agents/market-intelligence-analyst.md` | Benchmarks, VW/GG analytics, provenance | active |
| engagement-director | `agents/engagement-director.md` | Engagement lifecycle & deliverable gates | active |
| lead-architect | `agents/lead-architect.md` | Prisma modeling, AI-infrastructure contracts | active |
| core-engine-dev | `agents/core-engine-dev.md` | Engine + AI transport implementation | active |
| security-auditor | `agents/security-auditor.md` | Zod guards, API boundaries, PRICE_* env | active |
| ux-specialist | `agents/ux-specialist.md` | Onyx UI, copilot panel, user guides | active |
| l10n-auditor | `agents/l10n-auditor.md` | 16-locale parity, glossary, RTL | active |
| security-monitor | `agents/security-monitor.md` | Vuln scans, gitleaks, dependency policy | active |
| qa-tester | `agents/qa-tester.md` | E2E, component mounting, streaming states | active |
| devops-admin | `agents/devops-admin.md` | bun toolchain, Docker, hooks, deploys | active |
| i18n-specialist | `agents/i18n-specialist.md` | Locale configuration, locale-specific formatting, text layout | active |

### Common Platform Agents

Shared L1 agents delivered to every project from `templates/common/agents/`:

| Agent | File | Tier | Role |
|-------|------|------|------|
| Automation Engineer | `agents/automation-engineer.md` | Medium | Executes `/sync`, repository automation, and approved platform-layer implementation |
| Contract Gate Engineer | `agents/contract-gate-engineer.md` | Medium | Owns runtime Zod contract patterns and the `zod-contract-gate` skill |
| Design System Lead | `agents/design-system-lead.md` | Medium | Guides design principles and token architecture; owns the `design-foundation` skill |

---

## Skills

Active registry with owners: [`skills/SKILLS.md`](../skills/SKILLS.md).
Highlights: `harness-verification` (5-gate engine certification), `van-westendorp-psm`
and `gabor-granger` (pricing research), `prisma-7`, `i18n-audit`.
Planned v10.1 additions are listed there and in `variant.json → skill_manifest`.

---

## Scripts

Single language: TypeScript under `scripts/` (run with `bun`); no `.sh`/`.ps1` pairs.

| Command | Purpose |
|---|---|
| `bun scripts/audit.ts` | Workspace standards gate |
| `bun scripts/dev-sync.ts "feat: …"` | memlog → index → changelog → audit → branch → PR |
| `bun scripts/sync-md.ts <date> <summary>` | MEMORY.md index update |
| `bun scripts/gen-pr-body.ts "<msg>"` | Structured PR body (stdout) |
| `bun scripts/setup.ts` | install + prisma + hooks bootstrap |

Git hooks (`.githooks/*`) are two-line shims executing `scripts/hooks/*.ts`.

---

## Workflow

### Harness Engineering order (non-negotiable)
`docs/biz_logic.md` LaTeX spec → `[Ref: biz_logic.Section_X]` Vitest tests (red) →
engine implementation (green) → Harness Pass Certificate.

### Dual lifecycle
1. **Build** (AIG 5-phase): parallel triage → design approval (DB/core needs user
   sign-off) → serial engine→UI implementation → verification chain → sync.
2. **Consulting engagement**: Diagnose → Design → Validate → Deliver; client-facing
   artifacts require a recorded human approval.

### Git / PR
```
bun scripts/dev-sync.ts "feat: description"
```
All changes reach `main` via PR only. Direct pushes to main are blocked by the pre-push hook.

---

## Project MCP servers (not shipped)

This variant declares no pricing or knowledge-base MCP server: it ships neither a server script nor a
real host. Add your own to `.mcp.json` once the script or service exists. Example shape:

```json
{
  "mcpServers": {
    "pricing-sim": {
      "command": "node",
      "args": ["scripts/mcp-server.mjs"],
      "env": { "DB_URL": "file:./prisma/dev.db", "MCP_MODE": "read-only" }
    },
    "internal-knowledge-base": { "type": "http", "url": "https://<your-internal-host>/mcp" }
  }
}
```

Point it only at a server you wrote or a host your organization operates.

## Global Financial Input Rules

- Capital Stock: $1 – $10,000,000 USD · Financial seeds > 0
- Quantity & Time: positive integers · Percentages 0–100% (growth/inflation exempt)

---

## Session Start Skills

- `skills/harness-verification/SKILL.md` — always, for simulation-integrity work
- `skills/prisma-7/SKILL.md` — when touching `prisma/schema.prisma`

---

## Commercial Operating Cycle (SSOT — 8-step closed loop)

The canonical business process for distribution/pricing/promotion strategy & execution.
Every stage has an owner agent, system surface, and a gate to the next stage.
Stage 8 output **feeds back into stages 0–2** of the next cycle — the loop is mandatory.

| # | Stage | Owner agent | System surface | Gate to advance |
|---|---|---|---|---|
| 0 | Objectives & Constraints | `pm` (+engagement-director) | Goal declaration, trade budget cap | User objective confirmed |
| 1 | Diagnose | `market-intelligence-analyst` | CompetitorPrice · SurveyResponse · diagnostics/GTN band · VW-GG | Minimum sample & ledger registration report |
| 2 | Select | `pricing-strategist` (review) | partner-pnl.scoreTradeLines rescore | Portfolio decision recorded |
| 3 | Allocate | `core-engine-dev` (verify) | mixRatio · TradeLine.supplyPrices | capacity/mix constraints met |
| 4 | Terms Design [TERMS] | `finance-strategy-lead` | TradeTerm(terms stack·settlement) | wholesaleParamsSchema pass |
| 5 | Price Path Design [PRICE] | `pricing-strategist` | ConsumerPricePlan(price path) | consumerParamsSchema pass |
| 6 | Validate | `cpa-auditor` + **User Gate** | ScenarioSnapshot tri-view comparison | Approved snapshot recorded |
| 7 | Execute | `engagement-director` | Path injection + settlement(on/off-invoice) | Active policy deployment complete |
| 8 | Review | `engagement-director` | **`promotion-analytics` netROI(8-week window)** · outcome classification · scorecard rescore → `trade-promotion-roi` skill | Review memo → next cycle 0–2 input |

Two-track persistence: **PRICE track = `ConsumerPricePlan`**(§9.2 shelf paths) ·
**PRICING track = `TradeTerm`**(§9.1 terms stack, settlement on/off-invoice).
Analysis rides the snapshot tri-view double waterfall
(list → consumer promo → shelf → supply rate → trade discount → net supply).

---

## Development Workflow

Implementation follows the Harness Engineering order (non-negotiable):
`docs/biz_logic.md` LaTeX spec → `[Ref: biz_logic.Section_X]` Vitest tests (red) →
engine implementation (green) → Harness Pass Certificate (CPA).

Two lifecycles run in parallel:
1. **Build** (AIG 5-phase): parallel triage → design approval (DB/core changes need
   user sign-off) → serial engine→UI implementation → verification chain → sync.
2. **Consulting engagement**: Diagnose → Design → Validate → Deliver; client-facing
   artifacts require a recorded human approval before export.

All changes reach `main` via PR only. Direct pushes to main are blocked by pre-push hook.
Use `bun scripts/dev-sync.ts "feat: …"` (or the `/sync` slash command) to commit, audit, and open a PR.

<!-- VARIANT-INJECT: guidelines [REQUIRED] -->
## Guidelines

- Currency math via `mathjs` wrappers only (`fAdd/fSub/fMul/fDiv`); quantities are integers.
- Every user-facing string exists in all 16 locales within the same PR.
- `PRICE_*` keys and all secrets never leave env files; never log secrets.
- Client-facing deliverables require human approval before export.
- Conversational replies in Korean by default; code, docs, and logs in English.
<!-- END VARIANT-INJECT -->

## File Organization Policy

- `src/lib/engine/*` — drift-free math/pricing engine (BIZ_LOGIC-backed, `[Ref:]`-tested).
- `src/components/dashboard/*` — Onyx 2.0 dashboard tabs (incl. GovernanceTab).
- `agents/*.md` — agent roster definitions (PM-dispatched only).
- `skills/*/SKILL.md` — variant-specific skills (22 registered in `variant.json`).
- `docs/biz_logic.md` — immutable business-logic spec; `docs/co-price.context.md` — variant customization layer.
- `prisma/schema.prisma` — data model (Zod synced via `security-auditor`).

## Domain Rules

- Pricing architecture uses corridors, fences, and a MAP stance owned by `pricing-strategist`.
- Margin & waterfall floors are owned by `finance-strategy-lead`; trade-promotion netROI gate ≥ 2.0×.
- Channel strategy & Deal Desk process owned by `engagement-director` + `cpa-auditor` (exception log).
- The LLM copilot cites engine-computed figures only; it never computes its own numbers.
- Educational simulator only — no real customer/financial data; all samples are synthetic.

---

## Governance & Integrity Rules

### Single Sources of Truth

| Document | Authority |
|---|---|
| `docs/context.md` | Project-wide rules, tech stack, workflow |
| `docs/biz_logic.md` | Mathematical formulas & business rules (constitution for engine logic) |
| `docs/erd.md` | Data architecture (Prisma + SimulationState JSON) |
| `AGENTS.md` | Agent roster, dispatch protocol, role boundaries |

### Integrity Rules

- Double-entry invariant: Assets = Liabilities + Equity must hold per month.
- Boundary guards GUA-01…GUA-04 (`docs/biz_logic.md §1.2`) are enforced at engine level.
- Structural changes MUST pass the `bun run test` harness suite before Git synchronization.
- Traceability: Vitest descriptions MUST carry `[Ref: BIZ_LOGIC.Section_X]` tags; no engine modification without an accompanying tagged test.

### Documentation Integrity

- `README.md` changes require a simultaneous `README_ko.md` sync.
- `CHANGELOG.md` records what changed (user-facing); `memory/` logs record how and why (developer-facing). Significant architectural decisions are logged in `memory/YYYY-MM-DD.md` and indexed in `memory/MEMORY.md`.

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
*co-price.context.md version: 1.8*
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

