---
lang: ko
lang_reason: source-material
---

# Lifecycle Governance

> **Doc intent:** Human-readable governance specification for the 5 lifecycle-state domains (of 8 monitored surfaces) × 3-layer model.
> Machine-readable policy is in [`lifecycle-governance.json`](../templates/lifecycle-governance.json).
> Last Updated: 2026-12-08

---

## Overview

This workspace enforces lifecycle governance across **8 monitored domain surfaces** and **3 layers**. Every artifact — agents, skills, scripts, variant templates, and READMEs — has a defined lifecycle state, a validating tool, and an orchestrator that enforces it at the appropriate layer.

> **5 domains vs 8 domains.** This document's **5 domains** are the artifact types that carry a *lifecycle-state model* in [`docs/templates/lifecycle-governance.json`](../templates/lifecycle-governance.json): Variant, Agent, Skill, Script, README. The lifecycle-manager additionally monitors **three drift surfaces with no lifecycle state** — `platform-command`, `platform-skill`, and `template-contract` — which is why [`AGENTS.md`](../../AGENTS.md) and [`agents/lifecycle-manager.md`](../../agents/lifecycle-manager.md) state **8 domains × 3 layers**. Both numbers are correct at their scope: 8 is what the lifecycle-manager monitors; 5 is what has a state machine. The JSON is the machine-readable policy and carries 5.

**5 Lifecycle Domains:**
1. **Variant** — template readiness and promotion state
2. **Agent** — agent role status (`draft`, `active`, `deprecated`, `archived`)
3. **Skill** — skill capability status (same states as Agent)
4. **Script** — script registry entry and executable verification
5. **README** — structural completeness, i18n consistency, and freshness

**3 Layers:**
- **Layer 0 — Workspace Root** (repo root — `git rev-parse --show-toplevel`): the workspace itself, orchestrated by `audit.ts`
- **Layer 1 — Templates** (`templates/` relative to repo root): split into `common/` (shared base) and `co-*/` (variant instances)
- **Layer 2 — L2 Projects**: scaffolded from L1 via `bun scripts/new-project.ts`, each carrying a project copy of `audit.ts`

---

## Coverage Matrix

| Domain | Workspace Root (L0) | templates/common (L1a) | co-* Variants (L1b) | L2 Projects |
|--------|:-------------------:|:----------------------:|:-------------------:|:-----------:|
| **Variant** | N/A | ❌ gap | ⚠️ partial | N/A |
| **Agent** | ✅ active | N/A | ❌ gap | ✅ active |
| **Skill** | ✅ active | N/A | ❌ gap | ✅ active |
| **Script** | ✅ active | ⚠️ partial | ❌ gap | ❌ gap |
| **README** | ✅ active | ⚠️ partial | ❌ gap | ❌ gap |

**Legend:**
- ✅ `active` — check is wired into the orchestrator and passing
- ⚠️ `partial` — check exists but coverage is incomplete (see domain sections)
- ❌ `gap` — check is not wired in; audit.ts or validate-templates.ts does not call it
- N/A — domain is not applicable at this layer

**Target state (all cells):** ✅ active or N/A

---

## Per-Domain Specifications

### 1. Variant Domain

**What it tracks:** Whether a template variant (`templates/co-*/`) has a valid `variant.json` with required fields (`name`, `description`, `status`, `version`, `lifecycle.statusSince`, `lifecycle.lastTransition`) and whether its lifecycle state is consistent with its content.

**Lifecycle states:**
- `draft` — under construction, not ready for project creation
- `beta` — functional but pending stabilization
- `active` — stable, suitable for L3 project creation
- `deprecated` — no new projects; existing projects may continue
- `archived` — frozen, no new activity

**Validating tool:** `scripts/validate-templates.ts`

**Applicable layers:** L1b (`co-*` variants). L0 and L2 are not variant containers. `templates/common/` itself has no `variant.json` — its lifecycle is tracked via `lifecycle-governance.json` (this file's companion).

**Current gaps:**
- `validate-templates.ts` checks `variant.json` field presence but does not enforce state transition rules (e.g., `draft` → `beta` requires agent/skill directories).
- `templates/common/` has no version or status tracking.

---

### 2. Agent Domain

**What it tracks:** Each agent file (`agents/<name>.md`) must declare a `status:` field in its YAML frontmatter. The audit checks that all agents have a valid status, that deprecated agents are not referenced as active, and — since lifecycle-sync-audit Check F — that frontmatter status matches the lifecycle record's Current Phase and the record's Last Updated does not lag the agent file. The AGENTS.md roster carries no status column, so no roster reconciliation tool exists (`sync-agent-status.ts` was removed 2026-09-15 as a no-op against the current roster format).

**Lifecycle states:**
- `draft` — role defined but not yet deployed
- `active` — in regular use
- `deprecated` — superseded; kept for reference
- `archived` — removed from active roster

**Validating tool:** `scripts/agent-lifecycle-audit.ts`
**Metadata gates:** `scripts/lifecycle-sync-audit.ts` Check F (status ↔ phase, record freshness, tier)

**Applicable layers:** L0 (workspace root agents), L1b (variant-scoped agents), L2 (project agents). `templates/common/agents/` hosts the two L1-common agents (`pm`, `i18n-specialist`), registered in `common-contract.json` `common_agents`.

**Current gaps:**
- L1b variants are not audited by `agent-lifecycle-audit.ts` during `validate-templates.ts` runs.

---

### 3. Skill Domain

**What it tracks:** Each skill file (`skills/<name>/SKILL.md` or equivalent) must declare a `status:` field in its frontmatter. The audit checks that all skill directories have a valid SKILL.md, that deprecated skills are not actively invoked, and that `sync-skill-status.ts` can reconcile the registry.

**Lifecycle states:** Same as Agent (`draft`, `active`, `deprecated`, `archived`)

**Validating tool:** `scripts/skill-lifecycle-audit.ts`
**Sync tool:** `scripts/sync-skill-status.ts`

**Applicable layers:** L0, L1b, L2. `templates/common/` does not host skills directly.

**Current gaps:**
- L1b variants are not audited by `skill-lifecycle-audit.ts` during `validate-templates.ts` runs.

---

### 4. Script Domain

**What it tracks:** Every script in `scripts/` must have a corresponding entry in `scripts/SCRIPTS.md`. The verification tool checks that: all registered scripts exist as files, all existing scripts are registered, and no registered script is marked active but missing.
Additionally, script creation must follow the **Hybrid Scripting Architecture**:
- **Tier 1**: Bootstrap & Native Scripts (Native Shell, `.sh`/`.ps1`) for environment setup.
- **Tier 2**: Ops & Automation Scripts (Bun/TS + `package.json`) for routine pipeline tasks.

**Lifecycle states:**
- `active` — registered, file present, callable
- `deprecated` — registered but flagged for removal
- `missing` — registered but file absent (error state)
- `unregistered` — file present but not in SCRIPTS.md (warning state)

**Validating tool:** `scripts/verify-scripts.ts`

**Applicable layers:** L0 (primary), L1b (drift detection between L0 and variant script copies), L2 (optional, non-mandatory).

**Current gaps:**
- L1b `validate-templates.ts` does not check variant script registries.

> **Resolved (2026-12-08)**: `audit.ts` at L0 **does** call `verify-scripts.ts --verify` (audit.ts:1264); the Script domain at L0 is active, not a gap. A non-zero exit FAILs the audit.

---

### 5. README Domain

**What it tracks:** Each variant `README.md` / `README_ko.md` must conform to the unified README Standard (see `docs/governance/variant-contract.md` "README Standard") — the 7 required top-level sections, a `> **Status**: (✅ Stable|⚠️ Beta) — vX.Y.Z` blockquote, the language-selector line, and the 4-column agent roster table — plus a paired translation and a non-stale `Last Updated` date (threshold: 90 days).

**Lifecycle states:**
- `pass` — all checks green
- `stale` — Last Updated date older than threshold
- `missing-sections` — required standard sections absent
- `i18n-drift` — `README.md` and `README_ko.md` section count divergence exceeds tolerance
- `missing-pair` — one language file exists without the other

**Validating tools:**
- `scripts/validate-templates.ts` Check **WS-08** — structural-conformance SSOT for L1b (`templates/co-*/`). The only validator that enforces the standard section set; consults `variantValidationPolicy.warningOnly` for WARN/FAIL severity. `scripts/readme-lifecycle-audit.ts` deliberately skips `templates/` to avoid a second, drifting copy of the header list.
- `scripts/readme-lifecycle-audit.ts` — freshness and pairing for L0 / L1a / L2.

**Applicable layers:** L0, L1a (partial), L1b (structural via WS-08), L2.

**Current gaps:**
- L3 projects do not have `readme-lifecycle-audit.ts` wired into their local `audit.ts` copies.

> **Resolved (2026-12-08)**: `audit.ts` at L0 **does** call `readme-lifecycle-audit.ts --json` (audit.ts:1282); the README domain at L0 is active, not a gap. A non-zero exit FAILs the audit.

---

## Orchestrator Mapping

| Orchestrator | Layer | Domains Currently Enforced | Domains Missing |
|---|---|---|---|
| `scripts/audit.ts` | L0 Workspace Root | agent, skill, script, readme, memory | — |
| `scripts/validate-templates.ts` | L1b co-* Variants | variant (partial), readme (WS-08) | agent, skill, script |
| `scripts/audit.ts` (project copy) | L2 Projects | agent, skill | script (optional), readme (optional) |
| *(none)* | L1a templates/common | *(none)* | variant, script, readme |

### Remediation Priority

1. **~~High — add `verify-scripts.ts` to `audit.ts` (L0)~~ (resolved 2026-12-08):** `audit.ts` already spawns `verify-scripts.ts --verify` (audit.ts:1264) and FAILs on a non-zero exit; the Script domain at L0 is active. Likewise `readme-lifecycle-audit.ts --json` is wired at audit.ts:1282 for the README domain.
2. **~~High — remove README exclusion in `readme-lifecycle-audit.ts` for L1b~~ (resolved by WS-08):** L1b variant-README structural conformance is now enforced by `validate-templates.ts` Check WS-08 (single enforcer, no drifting header list). `readme-lifecycle-audit.ts` keeps skipping `templates/` by design; freshness for L0/L1a/L2 remains an open gap.
3. **Medium — wire agent + skill audits into `validate-templates.ts`:** Run per-variant subdirectory scans before approving a variant as `active`.
4. **Medium — add script registry to `validate-templates.ts`:** Variants with scripts not listed in any registry are a drift source.
5. **Low — add `common.lifecycle.json` to `templates/common/`:** Gives the shared base layer a version and status anchor.

---

## New Variant Addition Checklist

Use this checklist when creating a new `templates/co-<name>/` variant. Steps are ordered; validation is the final gate.

- [ ] Create the variant directory: `templates/co-<name>/`
- [ ] Create `variant.json` with required fields:
  - `name`, `description`, `status` (start with `"draft"`), `version` (start with `"0.1.0"`)
  - `lifecycle.statusSince` (today's date), `lifecycle.lastTransition` (today's date)
- [ ] Create `agents/` directory with at least `pm.md` (status: `draft`)
- [ ] Create `AGENTS.md` roster listing all agent files
- [ ] Create `skills/` directory with at least `agent-lifecycle-manager/`
- [ ] Create `docs/<variant>.context.md` with architecture overview
- [ ] Create `README.md` (English) following the README Standard — 7 required sections: Overview, Quick Start, Team Mission, Meet the AI Team, Skills, How to Collaborate, Variant Type (see `docs/governance/variant-contract.md` "README Standard")
- [ ] Create `README_ko.md` (Korean) mirroring the same 7 sections (`개요 · 빠른 시작 · 팀 미션 · AI 팀 소개 · 스킬 · 협업 방법 · 변형 유형`)
- [ ] Add variant entry to workspace `docs/templates/VERSION_REGISTRY.json` if applicable
- [ ] Run `bun scripts/validate-templates.ts --variant co-<name>` — all mandatory checks must pass
- [ ] Promote `variant.json` `status` from `"draft"` to `"beta"` once validation passes
- [ ] Submit PR; `validate-templates.ts` runs in CI as a required check

> See `../templates/lifecycle-governance.json` → `variantValidationPolicy` for which checks are mandatory vs. warning-only before `new-project.ts` allows project creation from this variant.

---

## References

| Resource | Purpose |
|---|---|
| [`lifecycle-governance.json`](../templates/lifecycle-governance.json) | Machine-readable policy (layer/domain matrix, currentStatus, mandatoryBeforeProjectCreation) |
| [`variant-lifecycle.md`](variant-lifecycle.md) | Variant promotion rules and state transition diagram |
| [`variant-lifecycle.md` — integration section](variant-lifecycle.md) | Integration guide for embedding lifecycle checks in CI/CD |
| [`VERSION_REGISTRY.json`](../templates/VERSION_REGISTRY.json) | Canonical version registry for all tracked variants |
| [`version-registry-schema.md`](version-registry-schema.md) | Schema documentation for VERSION_REGISTRY.json |
| `../../scripts/audit.ts` | L0 orchestrator — workspace-level audit pipeline |
| `../../scripts/validate-templates.ts` | L1b orchestrator — template variant validation |
| `../../scripts/agent-lifecycle-audit.ts` | Agent domain validator |
| `../../scripts/skill-lifecycle-audit.ts` | Skill domain validator |
| `../../scripts/verify-scripts.ts` | Script domain validator |
| `../../scripts/readme-lifecycle-audit.ts` | README domain validator |
| `../../CONSTITUTION.md` | Workspace design philosophy and shared standards |
| `../../AGENTS.md` | Canonical agent roster for L0 |

## Docs Propagation Policy (ADR-0069)

The `docs` propagation domain is **disabled by decision** (ADR-0069, 2026-09-06):
L1 `templates/common/docs/` is independently maintained — it is project-facing
normative documentation, not a mirror of L0 governance docs. Normative content
that must reach L1 travels via COMMON-CONSTITUTION marker zones, L1 spec
documents, and propagated skills/scripts; when L0 changes such content, the L1
hand-sync is a required step of the same change. Reopening mirror/whitelist
propagation requires a new ADR superseding ADR-0069.
