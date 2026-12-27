---
status: Accepted (Amended 2026-08-17)
date: 2026-06-02
author: PM + Architect + Auditor
---

# ADR 0021: Platform Settings Parity Policy — 3-Tier Classification

## Context

The workspace maintains two platform-specific settings files:
- `.claude/settings.json` — Claude Code configuration
- `.gemini/settings.json` — Antigravity CLI configuration

When Agent Teams support was added (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`, `teammateMode`, `TeammateIdle`/`TaskCompleted` hooks), an attempt was made to apply the same `.md` document parity rule (CLAUDE.md ↔ GEMINI.md must stay in sync) to settings files. This caused lifecycle violations: variant `.claude/settings.json` files were not updated, and Claude-only settings were incorrectly considered "missing" from `.gemini/settings.json`.

The root cause was a category error: document parity (same intent, same words) was confused with settings parity (same behavior across different platforms). Claude Code and Antigravity have fundamentally different capability sets — for example, `permissions`, `teammateMode`, and `TeammateIdle` hooks are Claude Code-only concepts with no Antigravity equivalent.

## Decision

Adopt a **3-tier classification** for platform settings, declared in `docs/templates/common-contract.json` under `platform_settings`:

| Tier | Definition | Parity requirement |
|------|-----------|-------------------|
| `shared` | Both platforms support the same capability | Required in both `.claude/settings.json` AND `.gemini/settings.json` |
| `claude_only` | Exclusive to Claude Code; Antigravity does not support | Absence from `.gemini/settings.json` is **correct** — not a violation |
| `gemini_only` | Exclusive to Antigravity; Claude Code does not support | Absence from `.claude/settings.json` is **correct** — not a violation |

**Current classification:**

| Shared | Claude Code | Gemini CLI | Classification |
|---------|-------------|------------|---------------|
| Session Init | `hooks.SessionStart` | `hooks.SessionStart` | **shared** |
| Pre-Tool Gate | `hooks.PreToolUse` | `hooks.BeforeTool` | claude_only / gemini_only |
| Post-Tool Audit | `hooks.PostToolUse` | `hooks.AfterTool` | claude_only / gemini_only |
| Pre-Compress | `hooks.PreCompact` | `hooks.PreCompress` | claude_only / gemini_only |

**Shared:** `mcpServers`, `hooks.SessionStart`

**Claude-only:** `permissions`, `env` (including `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`), `teammateMode`, `hooks.PreToolUse`, `hooks.PostToolUse`, `hooks.PreCompact`, `hooks.TeammateIdle`, `hooks.TaskCreated`, `hooks.TaskCompleted`, `hooks.WorktreeCreate`

**Gemini-only:** `hooks.BeforeTool`, `hooks.AfterTool`, `hooks.PreCompress`

> **Platform Hook Advisories:**
> - **Claude Desktop App**: Uses bundled CLI. Hooks configured in `.claude/settings.json` should fire per Anthropic documentation. However, workspace testing (2026-05) observed that some hooks did not fire. Treat Desktop App hook support as "verified by Anthropic, conditionally supported in practice."
> - **Antigravity**: Does NOT read the `hooks` block in `.gemini/settings.json` (shared with Gemini CLI for settings, but those hooks are not executed in the Antigravity runtime). *Amended 2026-12-27:* Antigravity has its own workspace hooks file `.agents/hooks.json` (vendor docs https://antigravity.google/docs/hooks, `PreToolUse`/`PostToolUse`, folder trust required); GateGuard is wired there. This does not change the settings-parity classification. *Amended 2026-12-27:* Gemini CLI has its own hooks in `.gemini/settings.json`.
> - **Gemini CLI**: Supports BeforeTool, AfterTool, and PreCompress hooks with stdin(JSON) → stdout(JSON) protocol.

The governing principle is **Functional Equivalence** — each platform implements equivalent *intent* using its own capabilities, not identical file content.

`validate-templates.ts` Check VA-04 enforces this policy automatically: it reads `platform_settings.shared` from `common-contract.json` and warns when a shared key is missing from either settings file. Claude-only keys absent from `.gemini/settings.json` do not trigger a warning. Gemini-only keys absent from `.claude/settings.json` also do not trigger a warning.

The lifecycle table in `CLAUDE.md §10` was updated to document four propagation rules for `.claude/settings.json` changes: (1) shared items propagate to `.gemini/settings.json`; (2) claude_only items do not; (3) propagate to `templates/common/.claude/settings.json`; (4) propagate to all 4 variant `.claude/settings.json` files.

## Consequences

- Eliminates false lifecycle violations caused by treating Claude-only settings as "missing" from Antigravity
- `common-contract.json` becomes the single source of truth for platform capability boundaries
- New settings additions require explicit tier classification before implementation
- VA-04 provides automated enforcement — settings parity is no longer enforced by human memory
- The `gemini_only` tier contains Gemini CLI hook events (`BeforeTool`, `AfterTool`, `PreCompress`) that have no Claude Code equivalent. Note: Antigravity shares `.gemini/settings.json` but does NOT read its `hooks` block; its own `.agents/hooks.json` hook surface is a separate file (2026-12-27 amendment).

## Amendment 1 (2026-08-01) — ECC Phase 2 Hardening

### A1.1 AfterTool Lifecycle Hook Activation

`post-write-lifecycle-check.ts` (v1.1.0) now supports `--platform gemini` for Gemini CLI AfterTool events. Previously this hook was Claude-only (PostToolUse). The `.gemini/settings.json` `AfterTool` hook block has been added, mirroring Claude's `PostToolUse` block.

**Classification unchanged** — `AfterTool` remains `gemini_only`. This amendment activates an existing classification, not a new one.

### A1.2 GateGuard Configurable Mode

`gateguard-fact-force.ts` (v1.1.0) adds a `--mode ask|deny` CLI flag:

| Mode | Claude Behavior | Gemini Behavior |
|------|----------------|-----------------|
| `ask` (default) | `{"decision":"ask"}`, exit 0 | Ignored — always deny |
| `deny` | `{"decision":"deny"}`, exit 2 | `{"decision":"deny"}`, exit 2 |

The default `ask` mode preserves backward compatibility. Users may opt into `deny` mode for stricter enforcement. Classification of `PreToolUse`/`BeforeTool` remains unchanged.

### A1.3 GateGuard Importer Regex Fix

Fixed importer search regex to handle `.ts`/`.js`/`.tsx`/`.jsx` extensions in import paths (e.g., `from './lib/ssrf.ts'`). Previous regex only matched bare module names, causing false negatives.

### A1.4 Claude Desktop App Hook Status — Unchanged

2026-05 observation of intermittent hook non-firing remains on record. No new evidence to change classification. Re-verification recommended with next Claude Code release.

### A1.5 Command Frontmatter JSON Schema

New `schemas/command.schema.json` (lenient, all optional) validates command frontmatter when present. No classification impact on ADR-0021.

## Amendment 2 (2026-08-01) — ECC Phase 3 Maturation

### A2.1 GateGuard State Persistence

`gateguard-fact-force.ts` (v1.2.0) now persists `_firstEditSeen` state across hook process spawns using a PID-keyed file (`.gateguard-state/<pid>.json`). Previously, each hook invocation spawned a fresh process with an empty in-memory Map, meaning the "first edit per file" gate never persisted. The state file is cleaned up on process exit. No classification impact.

### A2.2 GateGuard Non-Code File Scope

`gateguard-fact-force.ts` (v1.2.0) adds `GOVERNED_CONFIG_PATHS` for high-value non-code files (`CLAUDE.md`, `GEMINI.md`, `AGENTS.md`, `CONSTITUTION.md`, `package.json`). These files use reference-based gating (`git grep -l '<filename>'`) instead of importer search. No classification impact.

### A2.3 Encoding Vigilance Automated Enforcement

`audit.ts` adds three new audit sections for automated encoding vigilance:

| Section | Check | Severity |
|---------|-------|----------|
| 3.6 | CRLF line endings | WARN (initial rollout) |
| 3.7 | Homoglyph detection (Cyrillic/Greek/Fullwidth) | FAIL |
| 3.8 | Zero-width character detection | FAIL |

`encoding-utils.ts` (v1.1.0) provides `detectHomoglyphs()` and `detectZeroWidthChars()` functions. No classification impact on ADR-0021.

### A2.4 Claude Desktop App Hook Status — Unchanged

No new Anthropic documentation confirms or denies Desktop App hook support. The 2026-05 observation remains on record. Re-verification deferred to next Claude Code release.

## Amendment 3 (2026-08-17) — Homoglyph Check Directory Exemption

### A3.1 False Positives on Legitimate Mathematical Notation

The Homoglyph detection check added in A2.3 (`audit.ts` 3.7) scans `agents/docs/memory/scripts/skills/tests` with no exemption mechanism beyond a fixed `HOMOGLYPH_SKIP_PREFIXES` list (`node_modules/`, `.git/`, `templates/`, `memory/archive/`). This surfaced a real gap while restoring `Projects/co-architect`'s `CLAUDE.md`/`GEMINI.md` content (see ADR-0056): its `docs/adr/*.md` and `docs/designs/*.md` files legitimately use Greek letters (Σ, θ, Γ, etc.) as standard mathematical notation in architecture/algorithm documentation. The check flagged 13 such occurrences across 4 files as suspicious confusable characters — a false-positive rate of 100% for that content class, with no way to allowlist it short of editing the math notation out of technical docs.

**Fix**: Added `docs/adr/` and `docs/designs/` to `HOMOGLYPH_SKIP_PREFIXES` (`audit.ts` 2.13.0→2.13.1) rather than building a content-aware exemption (e.g. per-occurrence suppression comments, context-sensitive scoring). Path-based exclusion was chosen because:
- These two directories are the workspace's canonical home for technical/mathematical notation (ADRs and design docs), making a coarse exclusion low-risk.
- A content-aware mechanism (inline suppression markers, homoglyph-in-URL-only scoring) is more precise but adds meaningful implementation and review surface for a problem with only one observed occurrence pattern so far.
- If homoglyph attacks are ever found hiding inside `docs/adr/`/`docs/designs/` content, this exclusion can be narrowed later — it is not a permanent architectural commitment, just the minimal fix for the reported gap.

No classification impact on ADR-0021 proper (still a settings-parity policy document); this amendment only extends the A2.3 encoding-vigilance addendum.
