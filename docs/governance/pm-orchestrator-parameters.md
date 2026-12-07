# PM Orchestrator Mode — Control Parameters (PM-02)

> **Purpose**: Document when and how the PM agent switches between Orchestrator mode and Direct Management mode, with concrete usage examples and decision criteria.  
> **Owner**: pm  
> **Related**: [agents/pm.md](../../agents/pm.md), [phase-definitions.md](../../templates/common/docs/phase-definitions.md)

---

## Overview

The PM agent operates in one of two modes at any given time:

| Mode | When Used | PM Role |
|------|-----------|---------|
| **Orchestrator** | Default — multi-step or multi-agent tasks | Facilitates, nominates specialists, synthesizes outputs |
| **Direct Management** | **DEPRECATED — never grants a file edit.** Formerly an exception for trivial tasks; see the deprecation notice under §"Parameter: Direct Management Mode" | PM does not execute; it reports the intended change and routes it through the Permission Denial Protocol |

---

## Parameter: Orchestrator Mode (Default)

### Activation Conditions

Orchestrator mode activates automatically when **any** of the following is true:

| Condition | Example |
|-----------|---------|
| Task spans 2+ files | "Update AGENTS.md and CHANGELOG.md" |
| Task requires 2+ sequential phases | Phase 4 execution → Phase 5 QA |
| Task dispatches a specialist agent | Architectural review, security scan |
| Task involves a meeting or structured decision | `/meeting` command invoked |
| Task modifies governance documents | Editing CONSTITUTION.md, variant.json |

### Behavior in Orchestrator Mode

1. **Execution Plan Display** (mandatory before Agent dispatch):
   ```
   | # | Task | Agent | Tier | Model |
   |---|------|-------|------|-------|
   | 1 | [task] | [agent] | High/Medium/Low | opus/sonnet/haiku |
   ```

2. **Specialist Nomination**: PM states which agent owns each sub-task and why.

3. **Synthesis**: After each specialist completes work, PM synthesizes findings into a single provisional decision before proceeding.

4. **Quality Gate**: PM enforces the audit check before any commit or PR.

### Orchestrator Mode — What PM Must NOT Do

- ❌ Write implementation code directly (`Write`, `Edit` on source files without PM-approval flag)
- ❌ Invoke specialist agents without displaying the execution plan table first
- ❌ Skip the QA gate (Phase 6) before finalizing
- ❌ Override specialist findings without documented justification

---

## Parameter: Direct Management Mode (DEPRECATED)

> **DEPRECATED (2026-12-08).** This mode no longer grants PM direct file edits. CONSTITUTION.md §5.5 and §5.5's PM Direct Execution Scope restrict PM writes to `memory/*.md` and `CHANGELOG.md`, and `scripts/pm-dispatch-gate.ts` enforces single-point-of-entry dispatch. Any earlier example below that had PM edit a source file, `variant.json`, a version bump, or any path outside those two exceptions was **never** compliant and is withdrawn.

Route every former "Direct Management" case through the **Permission Denial Protocol** ([agents/pm.md#permission-denial-protocol](../../agents/pm.md#permission-denial-protocol)):

| Former direct case | Correct path |
|--------------------|--------------|
| Edit a docs/source file (typo, version bump in `variant.json`, phase list) | **Type B** — PM reports the analysis as an unapplied change and dispatches the owning specialist (`docs-writer`, `automation-engineer`) |
| Run a command to fix a broken hook or CI incident | **Type C** — PM provides the manual execution instructions and requests the user run them directly, or dispatches `automation-engineer` |
| A one-line `CHANGELOG.md` edit | PM may write `CHANGELOG.md` inside its documented scope (§5.5) |

PM states the intended change and the denial Type, logs it to `memory/YYYY-MM-DD.md`, and halts the blocked task rather than substituting for the specialist.

---

## Mode Switch Procedure

### Orchestrator → Direct Management (deprecated)

There is no switch into direct execution. When an urgent fix is needed, PM dispatches the owning specialist immediately (Level 4 emergency dispatch, CONSTITUTION.md §5.5) and logs an incident note to `memory/YYYY-MM-DD.md`. If the specialist's tool is denied, PM follows the Permission Denial Protocol (Type C manual execution) instead of editing.

### Direct Management → Orchestrator

Not applicable — Direct Management no longer exists as an execution mode. PM is always in Orchestrator mode.

---

## Usage Examples

### Example 1 — Normal Orchestrator Flow

```
User: "Update the PM orchestrator docs and sync them to all variants."

PM (Orchestrator mode):
| # | Task                          | Agent             | Tier   | Model  |
|---|-------------------------------|-------------------|--------|--------|
| 1 | Update docs/governance/pm-*.md | docs-writer       | Medium | sonnet |
| 2 | Sync to templates/common/      | automation-engineer| Medium| sonnet |
| 3 | Audit and QA                  | auditor           | Medium | sonnet |

Sequential: 1 → 2 → 3
```

### Example 2 — Former Direct Management Exception (now routed)

```
User: "Quick fix — CHANGELOG.md has a typo in the [Unreleased] heading."

PM (Orchestrator mode):
"CHANGELOG.md is inside PM's documented write scope (§5.5) — editing it directly."
[Edits CHANGELOG.md]
[Runs bun scripts/audit.ts → PASS]

User: "Also bump the version in variant.json."
PM: "variant.json is outside PM's scope. Permission Denial — Type B. Dispatching automation-engineer to make the bump."
```

### Example 3 — Mode Decision Flowchart

```
New task received
       │
       ▼
  2+ files OR 2+ steps?
       │ Yes                  No
       ▼                      │
 Orchestrator mode            ▼
                         Specialist needed?
                              │ Yes          No
                              ▼              │
                         Orchestrator    Is it memory/*.md or CHANGELOG.md?
                            mode              │ Yes        No
                                              ▼            ▼
                                     PM writes it   Permission Denial Protocol
                                                    (dispatch specialist / Type C)
```

---

## Governance

| Field | Value |
|-------|-------|
| Created | 2026-05-29 |
| Owner | PM agent |
| Review trigger | PM agent role definition updated |
| Related document | [agents/pm.md](../../agents/pm.md) |

## Phase History

| Date | Version | Change |
|------|---------|--------|
| 2026-05-29 | 1.0.0 | Initial creation (A-05 from PM Facilitator Transition Review meeting) |
| 2026-12-08 | 1.1.0 | Deprecated Direct Management mode; PM direct-execution cases routed through the Permission Denial Protocol (Type C for Bash, Type B for edits) per CONSTITUTION.md §5.5 and `pm-dispatch-gate.ts` |

## Acceptance Criteria

- AC-05: This file documents PM orchestrator parameters with activation conditions and usage examples ✅

