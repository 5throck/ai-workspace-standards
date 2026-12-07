# [Project Name] — {{VARIANT_NAME}} Configuration

> Extends docs/context.md. This file IS the customization layer for this project.
> context.md is IMMUTABLE — all project-specific changes belong here.
>
> Read order for all AI tools:
>   1. docs/context.md                        — immutable project identity (architecture, standards)
>   2. docs/{{VARIANT_NAME}}.context.md        — THIS FILE — tech stack, agents, skills, workflow

---

## Tech Stack

<!-- VARIANT-INJECT: tech-stack -->
| Layer | Technology |
|-------|-----------|
| **Language** | [e.g., TypeScript 5+ / Python 3.11+] |
| **Framework** | [e.g., Next.js / FastAPI / none] |
| **Database** | [e.g., PostgreSQL + Prisma / SQLite / none] |
| **Key Libraries** | [e.g., react-query, zod, httpx] |
| **Package Manager** | [e.g., pnpm / npm / uv] |
| **Testing** | [e.g., Vitest + Playwright / pytest] |
<!-- END VARIANT-INJECT -->

---

## Agents

<!-- Add/remove rows as agents are introduced or retired via lifecycle management. -->
<!-- Status: active | deprecated | experimental -->

<!-- context-proximity: This table intentionally mirrors AGENTS.md for AI context window efficiency.
     AI tools can read the full agent roster without loading AGENTS.md separately.
     Authoritative definitions: agents/*.md (full role specs) | AGENTS.md (roster + dispatch rules)
     Keep in sync with AGENTS.md when adding/removing agents. -->
<!-- VARIANT-INJECT: agents -->
| Agent | File | Role | Status |
|-------|------|------|--------|
| PM (Orchestrator) | `agents/pm.md` | {{PM_ROLE_DESCRIPTION}} | active |
<!-- END VARIANT-INJECT -->

> Lifecycle management: `bun scripts/agent-lifecycle-audit.ts`
> After any agent change, update AGENTS.md and this table.

---

## Skills

<!-- Add/remove rows as skills are introduced or retired via lifecycle management. -->
<!-- Status: active | deprecated | experimental -->

<!-- DYNAMIC_SKILLS_START -->
<!-- DYNAMIC_SKILLS_END -->

> Lifecycle management: `bun scripts/skill-lifecycle-audit.ts`

---

## Procedures

Optional: document this variant's structured workflows (`procedures/<name>/schema.yaml`). Author with `templates/common/procedures/_template/`, validate with `scripts/validate-procedures.ts`, and check agent-phase coverage with `scripts/procedure-coverage.ts`.

## Skill Relationship Graph

Skill relations are the generated projection per ADR-0060: `docs/skill-graph.json` / `skill-graph.md` — never hand-edited. Declare stable relations in SKILL.md `relates_to` (typed `{skill, type}`: relates_to / composes_with / follows / enables); put experimental relations in `docs/skill-graph.overrides.json` (`reason` + `since` required, 90-day review, `suppress: true` removes a derived edge). Relations flow variant skill → L1 or same-variant targets only. Regeneration happens at scaffold, promotion (l3 pipeline Phase 6.5), upgrade, and `/sync` step 4.65; verify with `bun scripts/verify-skill-graph.ts`.

## Scripts

<!-- Source Layer: L0 = templates/common (SSOT) | L1 = workspace root | L2 = project-local -->
<!-- Status: active | deprecated | experimental -->

| Script | Type | Entrypoint | Source Layer | Status |
|--------|------|------------|-------------|--------|
| `audit` | Tier 2 | `package.json` (`bun run audit`) | L0 | active |
| `dev-sync` | Tier 2 | `package.json` (`bun run dev-sync`) | L0 | active |
| `sync-md` | Tier 2 | `package.json` (`bun run sync-md`) | L0 | active |

> See SCRIPTS.md in templates/common/scripts/ for full lifecycle registry.

### Hybrid Scripting

All scripts are TypeScript (`.ts`) executed via Bun — no `.sh`/`.ps1` counterparts (ADR-0036).

---

## Environment Setup

<!-- VARIANT-INJECT: environment-setup -->
- Copy `.env.sample` — `.env` and fill in all required values.
- **Node.js**: `bun install`
- **Python**: `python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt`
- Required env keys (see `.env.sample`): *(fill in after project creation)*
<!-- END VARIANT-INJECT -->

---

## Development Workflow

<!-- VARIANT-INJECT: development-workflow -->
```
Edit code
  —
/sync "feat: description"
  —
  1. audit.ts — abort on failure
  2. memory/YYYY-MM-DD.md — session log (4-section format)
  3. MEMORY.md index update
  4. git add -A — commit
  5. pr/<date>-<slug> branch created (if on main)
  6. git push + gh pr create
```

### Workflow Phases

| Phase | Name | What Happens |
|-------|------|--------------|
| 0 | Team Assembly | PM creates specialized agents/skills if required |
| 1 | Triage | PM classifies request; dispatches read-only agents in parallel |
| 2 | Analysis | PM synthesizes findings into requirements + acceptance criteria |
| 3 | Design | Architect produces implementation plan + ADR |
| 4 | Implementation | Code Writer — Test Runner — loop up to 3× on failures |
| 5 | Finalization | PM logs decisions; dispatches `/sync` to `automation-engineer`; verifies the PR landing |
<!-- END VARIANT-INJECT -->

---

<!-- VARIANT-INJECT: guidelines [REQUIRED] -->
<!-- INSTRUCTION: Replace [Domain] with your variant's domain name (e.g., "Consulting", "Security", "Design"). Fill in the guidelines section with variant-specific standards. -->
## [Domain] Guidelines
<!-- rename to match variant domain:
     co-develop → ## Coding Guidelines
     co-consult → ## Consulting Guidelines
     co-security → ## Security Guidelines
     co-design  → ## Design Guidelines
     co-work    → ## Writing Guidelines -->

> Replace this placeholder with variant-specific guidelines.
> This section is REQUIRED — audit.ts will flag its absence.

<!-- END VARIANT-INJECT -->

---

## Computational Integrity

All numeric outputs in deliverables (aggregations, statistics, percentages, metrics) must be computed by executed code (bun/TypeScript scripts) — never by the AI performing arithmetic directly. High-precision or safety-critical domains (Class A: aerospace, precision control, regulated finance) require validated external tools. See `docs/context.md` § Computational Integrity Standards for the full policy; label AI estimates **approximate**.

---

## Sensitive Content (binding)

- Never write security-sensitive detail into tracked files: ADRs, design docs, memory logs, PR text, commit messages, reports, comments.
- Record such detail only in the owner's private store outside every repository (`~/.private/<topic>/`) plus the local gitignored run log; cite an opaque `PRIV-YYYYMMDD-NN` pointer in tracked text instead.
- When in doubt, treat material as sensitive and ask the owner before writing it anywhere. See ADR-0112.

---

## Git / PR Workflow
<!-- intentional-duplicate: workspace standards §3 — maintained locally for AI context proximity; source: docs/constitution/03-pr-workflow.md; hash: 02ff1776 -->

```
/sync "feat: description"
  — 1. memory log (memlog)
  — 2. MEMORY.md index update (sync-md)
  — 3. CHANGELOG.md [Unreleased] auto-add
  — 4. audit.ts  (must exit 0)
  — 5. git checkout -b pr/<date>-<slug>
  — 6. git commit + push
  — 7. gh pr create
```

> All PR titles, bodies, and review comments must be in **English**.

> Universal Design Gate (ADR-0074): every code change at any tier must carry spec activity — a design doc under docs/designs/ registered via scripts/spec-register.ts — enforced by the /sync spec-check (audit.ts --spec-check, FATAL). Trivial changes: --spec-exempt=E1..E5.

> LLM Work Routing (ADR-0078): substantive LLM-assisted work must reach /sync through the agent-team path — PM triage → Design Gate → specialist dispatch. Output pasted from an external LLM chat is input material, not a deliverable.

> Conflicted-PR recovery (ADR-0081): when origin/main advances past your branch, merge it in early — dev-sync warns at pre-flight naming the diverged shared pipeline files. If a merge conflict lands despite §3.3, resolve it and conclude through the gates with /sync --conclude-merge (bare git commit stays blocked).

> Billing-wall merge authority and protected paths (ADR-0105 Decisions 2-3, re-authorised 2026-12-06; DEC-20261206-01): when GitHub Actions fails on the account-level billing annotation so no real CI can run, the merge decision comes from `bun scripts/merge-gate.ts` — a verdict-only gate that prints `GREEN` / `BILLING_WALL` / `RED` / `PENDING` / `EMPTY` / `REFUSED` / `UNKNOWN`, exits 0 to permit and 1 to refuse, and never runs a merge itself. An empty check rollup is never green, and `scripts/battery.ts` is the compensation battery it runs. The gate resolves this project's `docs/protected-paths.json` (the workspace-root file wins when the project is a `Projects/*` fleet member; `--protected-paths <path>` overrides both) and runs the protected-path arm **before** it reads the check rollup, so a PR touching any protected glob is `REFUSED` with `protected_path:<glob>`. A checkout with no resolvable config refuses every merge. Three purely additive carve-outs keep machine-written memory mergeable (the `/sync` session block in `memory/YYYY-MM-DD.md` for the PR's own branch, the `scripts/skill-session-review.ts` block in `memory/skill-review/YYYY-MM-DD.md`, and `--fix-structure` `---` separator repairs); deletions and edits to a pre-existing block stay hold-for-human-merge.

---

## File Organization Policy

### Recommended Folder Structure ({{VARIANT_NAME}})

<!-- VARIANT-INJECT: file-organization -->
| Folder | Purpose |
|--------|---------|
| `memory/` | Session logs, meeting transcripts |
<!-- END VARIANT-INJECT -->

---

## Domain Rules

<!-- VARIANT-INJECT: domain-rules -->
<!-- Add variant-specific domain rules here after project creation. -->
1. *(Add domain rule 1)*
2. *(Add domain rule 2)*
<!-- END VARIANT-INJECT -->

---

*{{VARIANT_NAME}}.context.md version: {{VERSION}} — created by /new-project*
