# co-game — Game Development Configuration

> Extends docs/context.md. This file IS the customization layer for this project.
> context.md is IMMUTABLE — all project-specific changes belong here.
>
> Read order for all AI tools:
>   1. docs/context.md              — immutable project identity (architecture, standards)
>   2. docs/co-game.context.md      — THIS FILE — tech stack, agents, skills, workflow

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Language** | TypeScript 5.7+ |
| **Framework** | None (Vanilla TypeScript) |
| **Rendering** | HTML5 Canvas API |
| **Audio** | Web Audio API (procedural sound generation) |
| **Build Tool** | Vite 6 |
| **Testing** | Vitest 3 |
| **Package Manager** | bun |
| **Runtime Dependencies** | None (zero-dependency game) |

---

## Agents

<!-- context-proximity: agent roles summarized here for AI context window efficiency; authoritative definitions in agents/*.md -->

<!-- Add/remove rows as agents are introduced or retired via lifecycle management. -->
<!-- Status: active | deprecated | experimental -->

| Agent | File | Role | Status |
|-------|------|------|--------|
| PM (Orchestrator) | `agents/pm.md` | Workflow management, dispatch, quality gates | active |
| Architect | `agents/architect.md` | Code architecture design, ADR production | active |
| Game Designer | `agents/game-designer.md` | Universal game design: core loop, difficulty curve, reward system, tutorial | active |
| Arcade Designer | `agents/arcade-designer.md` | Retro arcade game design: entity AI, wave systems, scoring, level layout | active |
| Puzzle Designer | `agents/puzzle-designer.md` | Puzzle/board game design: matching logic, turn systems, difficulty generation | active |
| Game Developer | `agents/game-developer.md` | Canvas engine, entity systems, gameplay implementation | active |
| Designer | `agents/designer.md` | UI/UX design: wireframes, component specs, design tokens | active |
| Visual Artist | `agents/visual-artist.md` | Sprite/animation specs, board/tile visuals, background, HUD elements | active |
| Sound Designer | `agents/sound-designer.md` | Procedural audio design: SFX, BGM loops, audio effects, Web Audio API | active |
| Game Debugger | `agents/game-debugger.md` | Bug analysis, fix proposals, bug pattern documentation | active |
| Security Monitor | `agents/security-monitor.md` | Security review, dependency vulnerability scan | active |
| Test Runner | `agents/test-runner.md` | Test authoring and execution, QA gate | active |
| Stack Setup | `agents/stack-setup.md` | Environment setup, build configuration | active |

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

- Copy `.env.sample` → `.env` and fill in all required values.
- **Node.js**: `bun install` (in both root and `projects/pacman/` directories)
- Required env keys (see `.env.sample`): *(fill in after project creation)*

---

## Development Workflow

```
Edit code
  →
/sync "feat: description"
  →
1. audit.ts — abort on failure
2. memory/YYYY-MM-DD.md — session log (4-section format)
3. MEMORY.md index update
4. git add -A → commit
5. pr/<date>-<slug> branch created (if on main)
6. git push + gh pr create
```

### Agent Dispatch Order (co-game standard)

```
PM → Game Designer (universal: core loop + difficulty + reward)
   → Genre Designer (arcade-designer OR puzzle-designer — based on genre)
   → Visual Artist (sprite/animation + board/tile + background)
   → Sound Designer (SFX + BGM + audio system)
   → Game Developer (engine + entities + systems + rendering)
   → Game Debugger (bug analysis + fix proposals)
   → Test Runner (QA gate)
   → Security Monitor (review)
```

### Genre-Based Dispatch

| Genre | Keywords | Design Agent |
|-------|----------|-------------|
| Arcade | maze, shooter, breakout, snake, reaction, real-time, reflex | `arcade-designer` |
| Puzzle/Board | match, logic, turn-based, grid, board, card, strategy | `puzzle-designer` |
| Hybrid | puzzle-action, tower defense, idle, roguelike | Both + `game-designer` |

### Workflow Phases

| Phase | Name | What Happens |
|-------|------|--------------|
| 0 | Team Assembly | PM creates specialized agents/skills if required |
| 1 | Triage | PM classifies request + genre; dispatches read-only agents in parallel |
| 2 | Analysis | PM synthesizes findings into requirements + acceptance criteria |
| 3 | Design | Game Designer produces universal spec; Genre Designer produces genre spec; Visual Artist + Sound Designer produce asset specs |
| 4 | Implementation | Game Developer → Test Runner → Game Debugger (loop up to 3× on failures) |
| 5 | Finalization | PM logs decisions; dispatches `/sync` to `automation-engineer`; verifies the PR landing |

---

<!-- VARIANT-INJECT: guidelines [REQUIRED] -->
## Coding Guidelines

### Core Rules

1. **Think before coding** — state assumptions; if uncertain, ask.
2. **Simplicity first** — minimum code that solves the problem.
3. **Surgical changes** — touch only what is necessary.
4. **No hardcoded secrets** — always use env vars / `.env.sample`.
5. **PR required** — all changes via `/sync`; never direct push to main.

### Game Development Specific Rules

1. **60fps frame budget** — All per-frame logic must complete within ~16ms. Profile when adding new systems.
2. **Tile-based collision** — Movement and collision use the 28×31 tile grid (16px tiles). Use `HALF_ENTITY_SIZE = 7` for leading-edge checks.
3. **Fixed timestep** — Game loop uses `FIXED_DT = 1000/60 ms` with accumulator pattern (100ms cap). Never use variable timestep for gameplay logic.
4. **Grid alignment** — Entities must snap to grid before direction changes. Use `ALIGNMENT_TOLERANCE = 2` for drift compensation.
5. **Classic Pac-Man fidelity** — Ghost AI, maze layout, scoring, and timings must match the original arcade game. Use ROM-accurate references as the authoritative source.
6. **No external game dependencies** — All rendering is procedural Canvas API. No sprite images, no game frameworks, no asset files.
7. **Entity-component clarity** — Use the established inheritance hierarchy: `EntityBase` → `Pacman` / `GhostBase` → ghost subclasses. Don't flatten or redesign without architect approval.

### Plan Mode

Enter plan mode when: new game mechanic, entity behavior change, or change touches more than 2 files.

### Subagent Pattern

Each implementation task follows the Phase 4 execution loop:
1. **game-developer** implements
2. **game-debugger** validates behavior against spec
3. **test-runner** verifies acceptance criteria
4. **audit script** validates compliance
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

### Recommended Folder Structure (co-game)
| Folder | Purpose |
|--------|---------|
| `projects/pacman/docs/` | Game design specifications (mechanics, AI, levels, assets) |
| `docs/adr/` | Architecture Decision Records |
| `docs/specs/` | Technical specifications |
| `memory/` | Session logs, meeting transcripts |
| `projects/pacman/` | Game sub-project root |
| `projects/pacman/src/` | Game source code |
| `projects/pacman/tests/` | Game test files |
| `projects/donkey-kong/` | Donkey Kong sub-project (4 arcade stages, pixel sprites) |
| `projects/portal/` | Arcade portal: game list, high scores, game launcher |
| `projects/portal/public/games/` | Built game bundles served by the portal (`bun run build:games`) |

---

## Domain Rules

1. All gameplay implementation must have a corresponding test.
2. Ghost AI behavior changes require Game Designer specification update before implementation.
3. Maze layout changes must be validated against ROM-accurate reference data. **[GAME-R1]**
4. Performance-sensitive code (rendering, collision) requires profiling data before optimization.
5. Security Monitor must review before any PR targeting auth, secrets, or infra.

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

*co-game.context.md version: 2.4 — COMMON-CONTEXT zone refreshed: coding-guidelines key rules gain the single test-runner entry point and the toolchain.json SSOT (context.md 2.22); previous: 2.3 — Sensitive Content (binding) section delivered from common (ADR-0112); previous: 2.2 — COMMON-CONTEXT zone refreshed: Security-Sensitive Content and Incident Reporting (ADR-0110) (2026-12-02); previous: 2.1 — Phase 5 finalization wording: `/sync` is dispatched to `automation-engineer`; previous: 2.0 — updated for game development project*

## Template Provenance

- **0.5.3**
  - **Template-Variant**: co-develop → co-game (forked and specialized for game development)
- **0.6.0**
  - **Template-Variant**: co-game
  - **Target-Jurisdiction**: region-neutral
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
