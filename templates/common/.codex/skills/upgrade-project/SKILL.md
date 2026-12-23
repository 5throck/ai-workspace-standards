---
name: upgrade-project
description: "Upgrade an existing L2/L3 project to the current template version. Use when: upgrading a variant-based project, syncing template improvements, refreshing scripts/agents/skills/docs/commands."
version: 1.7.0
status: active
scope: workspace
owner: pm
last_updated: 2026-12-23
last_reviewed: 2026-12-23
relates_to:
  - skill: promote-variant
    type: follows
  - skill: project-resync
    type: composes_with
metadata:
  type: scaffolding
  triggers:
    - upgrade project
    - upgrade template
    - sync project with template
    - refresh project
    - update project infrastructure
---

# Upgrade Project

Upgrades an existing project created from a variant template to match the current template version.

## When to Use

- The workspace template has been updated with new scripts, agent improvements, or security fixes
- A project needs to receive the latest governance or automation infrastructure
- Periodic maintenance to keep projects in sync with template evolution

## Prerequisites

- The project must have been created from a `co-*` variant template
- The project must be a git repository
- `bun` must be installed

## Script

**Script**: `scripts/upgrade-project.ts` (see the `@version` header in the script)
**Location**: Workspace root only (`L0` per ADR-0073 Amendments 1, 3 and 4 — projects do not carry a copy; from inside a project use `bun ../../scripts/upgrade-project.ts .`)
**Usage**: `bun scripts/upgrade-project.ts <project-path> [--variant <name>] [--platform claude|antigravity|codex|all] [--dry-run] [--prune-removed] [--rollback] [--yes] [--skip-context-commonization] [--force-context-sync]`

### Arguments

| Argument | Required | Description |
|----------|----------|-------------|
| `<project-path>` | Yes | Path to the target project. A path that resolves to the workspace ROOT is rejected (root is L0, not a project); targets outside `Projects/` print a warning |
| `--variant <name>` | No | Auto-detected from project-root `template-version.txt` (legacy `.claude/template-version.txt` accepted) |
| `--platform <val>` | No | `claude`, `antigravity`, `codex`, or `all` — all three platforms (default: `all`; `both` was renamed to `all` in v1.34.0) |
| `--dry-run` | No | Analyze without making changes |
| `--prune-removed` | No | Remove files present in project but absent from template (falls back to a direct delete when `git rm` fails on untracked files). A script is removed only with a delivery baseline and a delivered-layer upstream registry row; L0-only rows never qualify |
| `--rollback` | No | Restore exactly the paths the last apply run changed, to the commit it started from; exits 1 (restoring nothing) when that is no longer safe. Under `--dry-run` it prints a no-op plan instead |
| `--yes` | No | Confirm a target outside `Projects/` and skip the proceed prompt when `template-version.txt` is missing. It applies to dry runs as well as delivery. |
| `--skip-context-commonization` | No | Opt out of the CONTEXT_COMMONIZATION pass for this run |
| `--force-context-sync` | No | Take the template `docs/context.md` even when the project copy carries project-only content (the discarded section count is logged) |
| `--changelog-entry` | No | Opt-in (default OFF): scaffold one editable `chore(upgrade): template sync` bullet at the top of the project CHANGELOG's `[Unreleased]` section for this delivery (idempotent per template version; apply-mode only — refused under `--dry-run`; spec 2026-10-29-delivery-bookkeeping-engine A3). The daily resync runner and operator upgrade sessions pass it by convention |

For an unattended dry run of a checkout outside `Projects/`, inspect the target's
canonical path first, then pass `--yes`, for example:

```bash
bun scripts/upgrade-project.ts /path/to/project --dry-run --prune-removed --yes
```

The explicit consent also suppresses the prompt for an absent version marker;
without it the outside-target prompt remains active even in dry-run mode.

## How It Works

The upgrade tool classifies files into categories:

| Category | Behavior | Examples |
|----------|----------|---------|
| **LOCKED** | Unconditional overwrite | Git hooks, `.gitleaks.toml`, `.gitattributes` |
| **MERGE** | Section-based merge via markers | `CLAUDE.md`, `GEMINI.md`, `.gitignore`, `agents/pm.md` |
| **DOCS_MERGE** | Section-based merge (managed blocks) | `AGENTS.md`, `docs/<variant>.context.md` |
| **DOCS_OVERWRITE** | Plain overwrite (no blocks) | `docs/phase-definitions.md` |
| **VARIANT_DOCS_SYNC** *(folded v1.22.0)* | No longer a separate pass — its files (`docs/context.md` and the shared docs pair set) are delivered by **TEMPLATE TREE SYNC**'s default SYNC policy with identical inline-version/hash/conflict semantics | — |
| **TEMPLATE TREE SYNC** | Default-policy delivery for template files no dedicated pass claims: add-if-missing, then inline-version/hash update with conflict warning. `JSON_MERGE` deep-merges platform settings (project-only array entries preserved; template hook entries whose command references a path absent from the project are dropped — the trail-migration guard, design 2026-10-31-graft-trail-migration R2.4); `ADD_IF_MISSING` seeds (`.codex/config.toml`, graft surfaces) never overwrite. When the project carries `.trail/` (the trail-migration marker) the retired graft-era helper seeds (`.claude/helpers/graft-hooks.cjs`, `.claude/helpers/graft-statusline.cjs`) are RETIRED — `SEED_SKIP` (retired-surface), never re-seeded. **`.mcp.json` is NOT a retired seed** — v1.43.0 removed it from `TRAIL_RETIRED_SEEDS`; it is a live `JSON_MERGE` seed (the single `trail` entry), so a `.trail/` project lacking it is re-seeded and an existing one is JSON-merged with project-local servers preserved. `WORKSPACE` seeds (`docs/designs/`, `docs/lifecycle/`, …) are add-if-missing only; `templates/common` top-level asset dirs outside the dedicated passes (`schemas/`, `decisions/`, `governance/`, `process/`) are delivered by the VARIANT ASSET DIRS channel (a variant dir of the same name wins). A `BASE_SECTION_SEEDED` claim is re-read from the final on-disk file and fails the run when absent (F5 honesty, ADR-0115) | Rest of the `docs/` tree (`user-guide`, variant domain docs, `countries/KR.md`, `skill-graph.overrides.json`), `.github/`, `.claude`/`.gemini/settings.json`, `.mcp.json`, `opencode.json`, `.editorconfig`, platform `skills.json` |
| **ENV_SAMPLE SYNC** *(since v1.23.0)* | Country-aware MERGE delivery of `.env.sample`: template content with `# >>> country-scoped:<CC>` blocks pruned to the project's detected country (region-neutral = all blocks stripped, matching scaffold posture); same-NAME keys superseded by the template line, project-only keys preserved under a marker section (idempotent); standard conflict warning on locally-modified copies | `.env.sample` |
| **CONTEXT_COMMONIZATION** *(since v1.20.0)* | After `docs/context.md` refreshes, near-duplicate top-level sections of `docs/<variant>.context.md` are pruned: token-overlap >= 0.65 → REMOVE (logged), >= 0.30 → REVIEW (manual Context Commonization Review, ADR-0050 Part 3 — never auto-removed), below → silent. Sections containing managed COMMON-*/VARIANT-INJECT content downgrade to REVIEW; managed zones and the version footer are excluded. Comparison reads the template source, so dry-run verdicts match apply | `docs/<variant>.context.md` |
| **GOVERNANCE FILES SYNC** *(since v1.12.0)* | Strictly add-if-missing delivery of top-level governance files from the variant template, then `templates/common`. An existing project file is always preserved (licenses are intentionally forkable) | `LICENSE`, `SECURITY.md` |
| **COMMANDS_SYNC** | Hash-based sync | `.claude/commands/*.md`, `.gemini/commands/*.md` |
| **SYNC_IF_NEWER** | Version-based update | Scripts (`.ts`), agents (`.md`), skills (`SKILL.md`) |
| **PRESERVE** | Never touched | `README.md`, `src/` |
| **OVERWRITE** | Governance files | `docs/_common/security.md` |

> **Path note**: the `docs/...` paths in the tables above (`docs/context.md`, `docs/phase-definitions.md`, `docs/engagement-orchestration.md`, `docs/team-configuration-guide.md`, `docs/_common/security.md`, etc.) live inside the generated variant project being upgraded, not at the workspace root.

**Coverage is deny-list by design** ([2026-09-11-upgrade-policy-coverage-design.md](../../docs/designs/2026-09-11-upgrade-policy-coverage-design.md)): the classification for every template path lives in `scripts/lib/upgrade-policy.ts`, and the fallback policy *delivers by default* — a file added to the template without a dedicated upgrade pass still reaches existing projects instead of silently falling through. `bun scripts/check-upgrade-coverage.ts [--variant <name>] [--strict] [--json]` reports (and with `--strict` gates) the classification matrix over the whole effective template tree: placeholder tokens in delivered files, WS-07 contamination (`docs/context.md` inside a variant template), and JSON health of `JSON_MERGE` targets.

### Supported Managed Block Markers

The merge engine recognizes these marker patterns for section-based merge:

| Marker | Open | Close | Use Case |
|--------|------|-------|----------|
| WORKSPACE-MANAGED | `<!-- WORKSPACE-MANAGED[:desc] -->` | `<!-- /WORKSPACE-MANAGED -->` | Generic managed sections |
| COMMON-CLAUDE | `<!-- COMMON-CLAUDE:START -->` | `<!-- COMMON-CLAUDE:END -->` | CLAUDE.md shared sections |
| COMMON-GEMINI | `<!-- COMMON-GEMINI:START -->` | `<!-- COMMON-GEMINI:END -->` | GEMINI.md shared sections |
| COMMON-CODEX | `<!-- COMMON-CODEX:START -->` | `<!-- COMMON-CODEX:END -->` | CODEX.md shared sections (managed-block-merge v1.2.0) |
| COMMON-HERMES | `<!-- COMMON-HERMES:START -->` | `<!-- COMMON-HERMES:END -->` | HERMES.md shared sections, ADR-0093 (managed-block-merge v1.3.0) |
| VARIANT-INJECT | `<!-- VARIANT-INJECT:label -->` | `<!-- END VARIANT-INJECT -->` | Variant template injection points |
| COMMON-AGENTS | `<!-- COMMON-AGENTS:START -->` | `<!-- COMMON-AGENTS:END -->` | AGENTS.md shared sections |
| COMMON-CONTEXT | `<!-- COMMON-CONTEXT:START -->` | `<!-- COMMON-CONTEXT:END -->` | Common coding-guidelines zone merged into `docs/<variant>.context.md` (since v1.26.0 — previously projects had no delivery channel for that zone) |
| DYNAMIC_SKILLS | `<!-- DYNAMIC_SKILLS_START -->` | `<!-- DYNAMIC_SKILLS_END -->` | Skill registry tables |

Keyed markers (WORKSPACE-MANAGED, VARIANT-INJECT) match project blocks by their `: label` suffix and insert labeled blocks the project lacks; unlabeled blocks match positionally.

### Safety Mechanisms

1. **Clean tree required**: apply mode refuses a tree with uncommitted or untracked files and writes nothing. The run records the starting commit and the paths it changed in `<git-dir>/upgrade-rollback.json`. Gitignored files are not covered
2. **Dry run on a dirty tree**: `--dry-run` still reports CONFLICT verdicts for uncommitted edits and notes that the apply run will refuse them
3. **Honest exit codes (v1.28.0)**: the script exits 1 when the tree is dirty, when `--rollback` cannot restore, or when the post-upgrade security summary is FAILED — a scripted consumer never sees a green exit for a red run
4. **Root-target guard (v1.27.0)**: a `<project-path>` resolving to the workspace ROOT is rejected with an error (the 2026-09-12 root-upgrade incident delivered the whole template/L1 tree through exactly this hole); targets outside `Projects/` warn
5. **`--dry-run` mode**: full analysis with zero writes; bootstrap artifacts are only verified on apply (they are materialized there), so dry runs skip the security checklist instead of reporting spurious failures
6. **Security bootstrap verification**: post-upgrade check of `.gitleaks.toml`, hooks, `.gitattributes`, `.gitignore`, and `core.hooksPath` (auto-fixed when drifted)
7. **Local modification detection**: warns when overwriting files that were locally modified before the upgrade started
8. **Post-upgrade sync-skills.ts**: automatically distributes platform skills after upgrade

### `docs/context.md` Version Sync

`docs/context.md` (the immutable common project-context file) carries an inline `*context.md
version: X.Y*` footer that the TEMPLATE TREE SYNC pass compares against `templates/common/docs/context.md`'s
footer on every upgrade run — if the project's copy is behind, it's updated automatically. Since v1.25.0
the overwrite is guarded: before copying, the pass detects project-only top-level sections (headings
absent from the template, outside COMMON-*/VARIANT-INJECT managed zones) or a missing version footer
(a fully restructured file). When project-only content exists, the copy is SKIPPED with a loud
CONTEXT PRESERVE log unless `--force-context-sync` takes the template version anyway (logging the
discarded section count). "Immutable" means don't hand-edit it for project-specific content (that
belongs in `docs/<variant>.context.md`) — it does not mean the file never changes; this is the
sanctioned, conflict-aware channel for it to receive non-breaking governance/infra updates over time.
`docs/<variant>.context.md`'s `<!-- VARIANT-INJECT -->`-wrapped sections (in DOCS_MERGE, above) are
the equivalent mechanism for that file's shared-guidance subset.

As the number of variants grows, unrelated `docs/<variant>.context.md` files independently
converging on similar wording is expected. `scripts/audit.ts`'s cross-variant context
commonization check (WARN-only) flags sections with high textual overlap across variants as
candidates for promotion into `docs/context.md` (if shared by most variants) or a shared skill
(if shared by only a subset) — run it after scaffolding a new variant, or at minimum every 5
variants / quarterly. Full procedure: `skills/context-commonization-review/SKILL.md`. Full rationale: ADR-0050 Part 3.

## Step-by-Step Procedure

Run the upgrader from the workspace root (`bun scripts/upgrade-project.ts Projects/<p> ...`).

1. **Check version**: `cat Projects/<p>/template-version.txt` (legacy fallback path: `.claude/template-version.txt`)
2. **Dry run**: `bun scripts/upgrade-project.ts Projects/<p> --dry-run --prune-removed`. Save the complete output. When you review a CONFLICT or prepare an adjudication brief, build the file inventory from this full decision table (PRESERVED, CONFLICT, PENDING BACKPORT, MARKER_LOSS). Do not start from a verifier's list or a ticket's file list: those lists can be a subset (2026-11-25: a ticket named 12 files, the engine reported 42). Reconcile any shorter list against the dry run and state both counts in the brief.
3. **Ensure a clean tree**: apply mode refuses uncommitted changes, so land local work first via the project's own pipeline: `cd Projects/<p> && bun scripts/dev-sync.ts --body-file <body> "<msg>"`
4. **Run upgrade**: `bun scripts/upgrade-project.ts Projects/<p> --prune-removed` (`--prune-removed` is mandatory to retire stale engine copies; see project-resync Step 4)
5. **Review**: `cd Projects/<p> && git status && git diff --cached`
6. **Land**: from the project, `bun scripts/dev-sync.ts --body-file <body> "chore: upgrade template to vX.Y.Z"`
7. **Verify**: in the project, confirm `template-version.txt` (project root; legacy `.claude/template-version.txt` accepted) shows the new version, then run `bun scripts/audit.ts` and `bun scripts/verify-scripts.ts --verify`. Both must exit 0. If ghost entries appear, the project's `scripts/SCRIPTS.md` may need manual cleanup (see the Tier 3 SCRIPTS.md Filtering section of the script-lifecycle governance docs at the workspace root).

### Rollback

```bash
bun scripts/upgrade-project.ts <project> --rollback   # exits 1 if nothing could be restored
# Run it before committing the delivery; after a commit use git revert.
```

## Curated path (adoption-only variants)

A target whose `variant.json` declares `consumption: "adoption-only"` (e.g. a project adopted from the `co-utility` template) is **refused at the engine level** — fail-closed, with the curated-path pointer in the refusal message. The engine is the single funnel every caller passes through (manual CLI, skill-driven resync waves, gateway spawn, any cron), so this gate guards all of them by default; it is refusal-grade, unlike the outside-`Projects/` WARN + confirm prompt (H14), which is prompt-grade and `--yes`-bypassable.

The only route to deliver template content to an adoption-only project is the **curated path**:

1. **Dry run with the override**: `bun scripts/upgrade-project.ts <target> --confirm-curated --dry-run` — the refusal lifts and the full category plan prints. Dry-run stays the default until `--confirm` is also passed: **two explicit tokens** are required before anything writes.
2. **Human structure mapping**: review the plan and decide per-surface applicability by hand — adoption projects are structurally heterogeneous, so a standard wave is inapplicable by design.
3. **Execute narrowly**: append `--confirm --surfaces <claim-classes> --platform <p>`. `--surfaces` narrows delivery to the selected claim classes and is validated against the run's upgrade-policy claims; an unknown claim class fails the run.
4. **Manual commit** (adoption projects are never auto-committed), then verify `template-version.txt` (project root) and `bun scripts/audit.ts` in the project.

The overrides are **per-invocation only**: `--confirm-curated`, `--confirm`, and `--surfaces` are never persisted, and no project config can set them. Template status and project status are independent axes (an adopted project may be `stable` while its template is `beta`) — this gate, not a template-status gate, is the operative control. Full design: `docs/designs/2026-11-21-co-utility-dedup-and-adoption-role-design.md` §5 (gate table §5.4, curated runbook §5.5).

## See Also

- [Project Upgrade Guide](../../docs/guides/project-upgrade-guide.md)
- [Variant Conversion Guide](../../docs/guides/variant-conversion-guide.md)
- [Fork Model (ADR-0031)](../../docs/adr/0031-l1-l2-fork-model.md)

## Related

- **project-resync**: fleet-level cycle that invokes this skill (Step 4). Loop: project-review (diagnose) → project-resync (fleet sync/backport) → upgrade-project (deliver) → project-review baseline-only (verify).
