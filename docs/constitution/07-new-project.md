> Part of [CONSTITUTION.md](../../CONSTITUTION.md) — §7 New Project Initialization
> **Do not edit in isolation** — changes must be reflected in the hub index.

### 7. New Project Initialization {#new-project-initialization}

#### 7.1 Project Scaffolding Commands

**Every new project starts with a project scaffolding command:**

- **CLI (all platforms)**: `bun scripts/new-project.ts "<project-name>" --variant <co-variant>` (`--variant` is required — without it the script lists valid variants and exits 1). There is no `/new-project` slash command; run the script directly.

> **Note**: `new-project.ts` is an L0-only script — it exists only in `scripts/` at the workspace root and is not propagated to `templates/common/scripts/` (L1). This is intentional: project scaffolding must run from the workspace, not from inside a generated project.

The script copies [`templates/`](../../templates/) directly into the new project directory,
substitutes the `[Project Name]` placeholder in all text files, removes `_examples/`,
and initializes git with hooks active.

#### 7.2 What Gets Generated

The [`templates/`](../../templates/) folder mirrors the exact structure of a new project -
browse it directly to see what every file should look like. All scaffold templates
live there as **real, editable files** (not embedded strings).

> **Locale (i18n) axis**: scaffolds deliver the locale SSOT (`docs/workspace-schema.json`,
> `i18n.locale_codes`) and the language policy text only — locale content setup
> (`locales/<code>/`, glossaries) is deliberately agent-driven via `i18n-specialist`
> (ADR-0085). The `--country` jurisdiction axis is separate and automated end-to-end.
>
> Programmatic project provisioning (variant agent teams served over an OpenAI-compatible API) is available via the Team Gateway service — [ADR-0092](../adr/0092-co-workspace-service.md). Optional question-history storage and its operator attestation are governed by [ADR-0119](../adr/0119-co-workspace-question-history-schema.md).

| Generated file | Purpose | Action needed |
|----------------|---------|---------------|
| `docs/context.md` | Single source of truth - 10 required sections | Fill in `[...]` placeholders |
| `AGENTS.md` | Canonical agent index | Ready to use |
| `agents/pm.md` + `agents/i18n-specialist.md` + variant domain agents | Role definitions (common: pm, i18n-specialist; variant overlay: domain agents, e.g. co-design's design-lead, ux-researcher, visual-designer) | `[Project Name]` already substituted |
| `CLAUDE.md` / `GEMINI.md` | Platform-specific overrides | Add project-specific settings if needed |
| `.claude/settings.json` | Hooks config (disabled by default - `{}`) | Enable PostToolUse if needed |
| `.gemini/settings.json` | Gemini project settings | Ready to use (add settings as needed) |
| `.agents/skills.json` | Customizations config registering skills/ | Ready to use (enables skill loading) |
| `scripts/` | audit.ts, dev-sync.ts, sync-md.ts, validate-*.ts, verify-*.ts, etc. | Workspace-management scripts excluded (scope `L0` in SCRIPTS.md) |
| `.githooks/` | pre-commit (audit gate) + pre-push (block main) | Ready to use |
| `CHANGELOG.md` | User-visible change history | Ready to use |
| `README.md` | GitHub landing page | Fill in project description |
| `.env.sample` | Environment variable template | Add required env keys |
| `.gitignore` | Standard ignore rules | Ready to use |
| `memory/MEMORY.md` | Session log index | Ready to use |

> **Extension templates** - ADR, analyst agent, skill, and daily log formats are **not**
> generated at project init; consult the workspace `templates/` and `docs/` for current
> formats when you need them.
> **Design Foundation (ADR-0064)**: UI-bearing projects derive their own design system — the
> methodology ships from L1 (`templates/common/docs/design-foundation.md` spec,
> `docs/design-tokens.template.css` scaffold, `design-foundation` skill, `l2_propagate: false`).
> The project's `docs/design.md` is the design-system SSOT and must carry a `design_decisions`
> record; theme variation lives in semantic-token `[data-theme]` mapping (primitives stay
> theme-neutral). See [ADR-0064](../adr/0064-design-foundation-style-neutral-derivation.md).


#### 7.3 L3 Exclusion Rules

Workspace-management artifacts are excluded **at the L0→L1 propagation stage** by `propagate-to-templates.ts`, so `templates/common/` only contains artifacts that belong in generated projects. `new-project.ts` applies a secondary safety-net check after copying, in case any artifact was added directly to `templates/common/` without going through the propagation pipeline.

| Artifact type | Exclusion mechanism | How to add new exclusions |
|---------------|---------------------|--------------------------|
| **Skills** | `l2_propagate: false` in `SKILL.md` frontmatter | Add `l2_propagate: false` to the skill's SKILL.md in `skills/` (root only — `propagate-to-templates.ts` will exclude it from `templates/common/` automatically). The safety-net sweep runs over all three skill locations (`skills/`, `.claude/skills/`, `.gemini/skills/`), so a leak into the L1 platform dirs is also caught (T-20260910-023) |
| **Scripts** | Scope `L0` in SCRIPTS.md | Set scope to `L0` in SCRIPTS.md (`propagate-to-templates.ts` will exclude it from `templates/common/` automatically) |

The filtering is automatic — `propagate-to-templates.ts` enforces it at publish time, and `new-project.ts` re-checks as a safety net. No hardcoded exclusion lists are maintained.

**Excluded skills** (workspace-management): `create-variant`, `promote-variant`

**Excluded scripts** (workspace-management): `upgrade-project.ts` (layer `L0` per ADR-0073 Amendment 1 — the upgrade runs from the workspace root against the workspace-side template SSOT; a project-local copy could never source templates, and stale per-project copies are pruned by `upgrade-project --prune-removed`).

**Platform-doc skeleton (ADR-0101)**: upgrades also reconcile the registered out-of-zone skeleton sections of `CLAUDE.md`/`GEMINI.md` (canonical-section registry in `scripts/lib/platform-skeleton-merge.ts`, run in the MERGE pass after the marker-zone merge): missing canonical sections are inserted, drifted ones are replaced only when the span holds no project-local heading or comment (guard G1, size cap G2, fail-closed `<file>.pre-skeleton.bak` snapshot before any write), and project-local sections are never removed — see [ADR-0101](../adr/0101-managed-platform-skeleton-delivery.md).

#### 7.3.5 Target Country Selection (Country Profiles)

If the chosen variant declares `country_config` in its `variant.json`, `new-project.ts`
asks for the project's target country at scaffold time (or takes `--country <CODE>`):

- **`--country <CODE>`** — must be listed in the variant's `country_config.supported`
  (mismatch → error). Writes `docs/countries/ACTIVE.md` pointing at the profile
  (`docs/countries/<CODE>.md`), and records `Target-Jurisdiction: <CODE>` in the
  scaffold provenance block plus `country=<CODE>` in `.claude/template-version.txt`.
- **Region-neutral (the default — no flag, `--yes`, or CI)** — no active profile;
  the variant's profiles stay dormant on disk and agents operate
  jurisdiction-parametrically, confirming the applicable jurisdiction with the client
  at Phase 0 intake.

**Country-scoped skill pruning**: after the copy + overlay steps, the shared helper
`scripts/helpers/prune-country-scoped-assets.ts` deletes every skill registered in the
`country_scoped_assets` section of [`docs/workspace-schema.json`](../workspace-schema.json)
(SSOT) from all six mirror directories (`skills/`, `.claude/skills/`, `.gemini/skills/`,
`.agents/skills/`, `.codex/skills/`, `.hermes/skills/`) unless the selected country matches
the registered scope — e.g. the six `k-*` registry skills (`k-law`, `k-dart`, `k-kosis`, `k-opendata`,
`k-ecos`, `k-krx`; all KR) deploy only to `--country KR` projects and are
absent from region-neutral ones. The same helper runs in `create-l3-scaffold.ts`
(new-variant drafts take the same `--country` flag).

See [ADR-0057](../adr/0057-country-profile-mechanism.md) and the convention doc
[`templates/common/docs/country-profiles.md`](../../templates/common/docs/country-profiles.md).

#### 7.4 Post-Scaffold Checklist

```
□ docs/context.md
    □ [Project Name] on line 1 replaced with actual project name
    □ ## Tech Stack filled in
    □ ## Architecture src/ map filled in
    □ [KEY_NAME] env vars filled in (or "N/A - no env vars required")
    □ All 10 sections present:
        macOS/Linux : grep "^## " docs/context.md
        Windows     : Select-String -Path docs/context.md -Pattern "^## "

□ agents/ - [Project Name] substituted in all ## Role sections
    □ agents/pm.md                □ agents/i18n-specialist.md
    □ variant domain agents (per selected template — e.g. co-design:
      design-lead.md, prototype-engineer.md, service-designer.md,
      storyteller.md, typography-expert.md, ux-researcher.md, visual-designer.md)

□ README.md - project description filled in

□ Final validation
    □ bun scripts/audit.ts    → must exit 0
    □ git config core.hooksPath .githooks    (already set by script - verify it stuck)

---

## Variant Context Template (SSOT)

The canonical template for all variant `<variant>.context.md` files is:

```
templates/common/docs/variant.context.template.md
```

> **Shared immutable context (`docs/context.md`) — Single Source of Truth**: The immutable
> project context lives ONLY at `templates/common/docs/context.md` (L1) and is copied verbatim
> into every new project's `docs/context.md`. **Variant templates MUST NOT carry their own
> `docs/context.md`** — the variant overlay runs after the common copy, so a variant-level copy
> would clobber common's canonical file (and then be locked with `merge=ours`). Variant-specific
> content (tech stack, agents, skills, workflow) MUST live in `docs/<variant>.context.md`, which
> *extends* `context.md`. Enforced by `validate-templates.ts` Check **WS-07** and the
> L3→variant (L2) promotion pipeline (`generate-variant.ts` excludes `docs/context.md`).

### VARIANT-INJECT Governance

Variant-specific sections are marked with inject markers:

```
<!-- VARIANT-INJECT: <key> [REQUIRED|OPTIONAL] -->
...content...
<!-- END VARIANT-INJECT -->
```

| Classification | Meaning | Enforcement |
|----------------|---------|-------------|
| `REQUIRED` | Every variant must implement this section | `audit.ts` flags absence |
| `OPTIONAL` | Variant may include between standard sections | No enforcement |

**Required inject blocks** (every variant must have):
- `guidelines [REQUIRED]` — domain-specific rules section (Coding / Consulting / Security / Design / Writing)

**Generation**: `new-project.ts` and `generate-variant.ts` both call `applyContextTemplate()` from `scripts/helpers/template-utils.ts` to render `<variant>.context.md` from this template.

> **Conditional generation (Wave 1, fix C-03)**: `new-project.ts` creates `<variant>.context.md` only
> if the file is absent. An existing file is never overwritten. To force regeneration:
> `rm docs/<variant>.context.md && bun scripts/new-project.ts <name> <variant>`
>
> **Variant naming convention**: All variant names must follow the `co-` prefix convention enforced
> by `l3-to-variant-pipeline.ts` (regex: `^co-[a-z][a-z0-9-]{1,30}$`). See `docs/guides/creating-a-variant.md`.
```

#### 7.4.5 Variant Scaffolding — File Overlay Mechanics

When `new-project.ts` creates a project from a variant template, it applies files in a specific order. Understanding this order is critical for variant template authors.

**Scaffolding pipeline order**:

```
Step 1: Copy templates/common/ → <project>/        (L1 common files land first)
Step 2: Delete WORKSPACE_ONLY_FILES from <project>/ (remove workspace-only files)
Step 3: Copy templates/co-<variant>/ → <project>/  (variant overlay — replaces/adds files)
Step 4: merge-package-scripts.ts                    (inject audit/dev-sync/sync-md into package.json)
Step 5: write-scripts-snapshot.ts                   (create scripts-snapshot.json)
```

**`WORKSPACE_ONLY_FILES`** — files deleted in Step 2 (cannot exist in a generated project):
```
package.json, package-lock.json, bun.lock, bun.lockb,
propagation-map.json, variant.json
```
These are workspace-management files that have no meaning inside a generated project.

**Variant `package.json` survival mechanism**:

The L1 `templates/common/package.json` is deleted in Step 2 as part of `WORKSPACE_ONLY_FILES`. The variant's `templates/co-<variant>/package.json` (if present) is then copied in Step 3. This is the project's root `package.json`, containing variant-specific `dependencies` (e.g., `pdf-lib`, `playwright`).

Step 4 (`merge-package-scripts.ts`) then **injects** three npm script entries into that package.json:
- `"audit"` → `bun scripts/audit.ts`
- `"dev-sync"` → `bun scripts/dev-sync.ts`
- `"sync-md"` → `bun scripts/sync-md.ts`

This ensures every scaffolded project has the standard lifecycle scripts regardless of what the variant's `package.json` declares.

**`scripts/SCRIPTS.md` preservation**: The L1 `templates/common/scripts/SCRIPTS.md` (30+ entries) lands in Step 1. A variant MUST NOT include `scripts/SCRIPTS.md` in its overlay (Step 3), or it will overwrite the L1 registry. Variant script registries belong at `scripts/<variant>/SCRIPTS.md`. See [§6.5 Variant-Specific Scripts](06.5-script-lifecycle.md#variant-specific-scripts-l2-layer).

---

#### 7.5 Layer × Stage Reference Matrix

Two independent dimensions govern the workspace lifecycle:

- **Layer**: Physical file location — L0 (workspace root) / L1 (`templates/common/`) / L2 (`templates/co-*/`) / L3 (`Projects/*/`)
- **Stage**: Development phase — Phase A (Scaffold) / Phase B (Refinement & Reconcile) / Phase C (Template Promotion)

This table tracks the **variant-authoring** lifecycle specifically (creating a brand-new `co-<name>` variant). Day-to-day project creation from an *existing* L2 variant template (`new-project.ts`) is a separate, simpler L2→L3 copy that does not go through Phase A/B/C.

| | Phase A — Scaffold | Phase B — Refinement | Phase C — Promotion |
|---|---|---|---|
| **L0** (workspace root) | — | No L0 changes | `bun run propagate:apply` syncs L0→L1 |
| **L1** (`templates/common/`) | `propagate:apply` installs scripts | `propagate:docs` injects COMMON markers | — |
| **L2** (`templates/co-*/`) | — (does not exist yet) | — | `l3-to-variant-pipeline.ts` writes the promoted template here |
| **L3** (`Projects/<name>/`) | `create-l3-scaffold.ts` creates a new variant **draft** here | Developer refines the draft in place | Draft is consumed by promotion to L2 |

> **Key script roles**:
> - `create-l3-scaffold.ts` — creates a new variant **draft** at `Projects/<name>/` (L3)
> - `l3-to-variant-pipeline.ts` — promotes that L3 draft into an official L2 variant template at `templates/co-<name>/`
> - `new-project.ts` — separately, creates an ordinary L3 project at `Projects/<name>/` from an *existing* L2 variant template — this is the everyday project-creation path, not variant authoring
> - `propagate:apply` — syncs L0→L1(common); `propagate:docs` — syncs L1(common)→L2(variants)

#### 7.6 New Variant Requirements

- **ADR Requirement (ADR-0026)**: Every new variant addition MUST be accompanied by an ADR (`docs/adr/`) documenting the domain problem addressed, the rationale for the chosen agent roster, and how the variant differs from existing variants.
- **PROMOTION_CHECKLIST.md Universal vs. Domain-specific conditions (ADR-0028)**: Conditions split into **Universal** (agent/`AGENTS.md` registration, `CLAUDE.md`↔`GEMINI.md` platform parity, `bun install`/setup success, human sign-off on `_ORIGIN.md` § Manual Phase B Steps — non-overridable by any variant) and **Domain-specific** (skill validation, domain artifact completeness, domain audit script — each variant must define its own; an unmodified `TODO:` placeholder blocks promotion).
