> Part of [CONSTITUTION.md](../../CONSTITUTION.md) — §6 Skill Lifecycle Management
> **Do not edit in isolation** — changes must be reflected in the hub index.

### 6. Skills

Reusable workflow knowledge is defined as skills.

#### Ownership Layers

Skills follow the same L0/L1/L2/L3 model as scripts:

| Layer | Location | Owner | Update Policy |
|-------|----------|-------|---------------|
| **L0 — Workspace SSOT** | `skills/` (workspace root) | workspace maintainer | Edit directly; distribute via `bun run propagate:apply` |
| **L1 — Template snapshot** | `templates/common/skills/` | publish: `bun run propagate:apply` | Explicit publish from L0 |
| **L2 — Variant template** | `templates/co-*/skills/` | variant maintainer | Variant-specific skills (`scope: <variant-name>`), propagated from L0 |
| **L3 — Project** | `<project>/skills/` | project team | Independent snapshot after creation |

**Propagation rule**: Develop at L0 (`skills/`). Run `bun run propagate:apply` to distribute to `.claude/skills/` and `.gemini/skills/` and publish to the L1 template snapshot. Propagation filtering is controlled exclusively by SKILL.md frontmatter (`l2_propagate`/`scope`) — skills with `l2_propagate: false` or `scope: workspace` are excluded at the L0→L1 stage and never enter `templates/common/`. L3 projects snapshot L1 (plus any L2 variant overlay) at creation time — no automatic back-propagation.

> **Field-name note**: The `l2_propagate` frontmatter field is a literal code identifier that predates this document's L3 layer — its `L2` denotes "propagates all the way to a scaffolded project," which this document now calls L3. Skill layer values come from `scripts/helpers/layer-filter.ts`'s `LayerValue` type: skills resolve to `L0`, `L0+L1`, or (since DEC-20260829-02 / layer-filter 1.5.0) **`L0+L2`** for variant-exclusive skills. `L0+L1+L2` remains a valid LayerValue for **scripts only** (SCRIPTS.md byte-identical sync model) and is no longer produced by skill scope parsing. Do not rename these identifiers from this doc alone; that would require a coordinated code change to `layer-filter.ts` and every `SKILL.md` using the field.

> **Workspace Root vs. Individual Projects**:
> - **Workspace Root** (`ai-workspace-standards`): Skills focus on template maintenance and scaffolding validation (e.g., `simulate-project-creation`, `security-scan`).
> - **Individual Projects**: Skills are project-specific workflows defined by the development team.

#### 6.1 Folder Structure

Skills can exist in two locations:

```
# Project-specific skills (both AI tools)
skills/
└── <skill-name>/
    └── SKILL.md

# Claude Code-only skills (auto-registered)
.claude/skills/
└── <skill-name>/
    └── SKILL.md
```

> **Important:** Flat files like `skills/my-skill.md` are NOT recognized. Always use the directory format: `skills/my-skill/SKILL.md`.

| Location | Scope | AI Tools |
|----------|-------|----------|
| `skills/<name>/` | Project-specific, shared | Claude Code, Gemini |
| `.claude/skills/<name>/` | Claude Code-only | Claude Code only |

#### 6.1.1 Skill Discovery & Registration (.agents/skills.json)

For all AI tools (Claude Code, Gemini, and Antigravity) to automatically discover and load skills residing in the `skills/` directory, they must be registered in the workspace customizations configuration. Hermes Agent needs no registration file — it discovers skills by directory scan (`.hermes/skills/`, plus `.agents/skills/`), gated on its user-side `skills.trusted_project_dirs` trust list (ADR-0088 D7):
- **File Location**: `.agents/skills.json` (at project/workspace root)
- **Format**:
```json
{
  "entries": [
    {
      "path": "../skills"
    }
  ]
}
```
This configuration is automatically generated when scaffolding new projects and is committed to git in generated projects, ensuring out-of-the-box skill availability.

#### 6.2 Skill File Format (Standard Frontmatter)

```yaml
---
name: Skill Display Name
description: >
  Describe exactly when this skill should be loaded.
  The AI tool uses this to decide whether to auto-trigger it.
scope: common
l2_propagate: false   # optional; defaults to true — set false for workspace-management skills
version: 1.0.0
---
```

**Mandatory `scope` and semver**: `scope` is required in every SKILL.md (missing `scope`
fails `validate-templates.ts`), and `version` must be full semver `X.Y.Z` — 2-part
versions (`"1.0"`) are rejected.

**Skill Folder Standard Structure**: every skill directory requires only `SKILL.md`
(standard frontmatter + instructions). The per-skill `README.md`/`README_ko.md`
pair — mandated 2026-08-28 — was **retired 2026-08-29 (DEC-20260829-01)**: SKILL.md is
the authoritative, machine-consumed definition and per-skill READMEs were seeded
boilerplate duplicating its frontmatter. Existing per-skill README files in templates
were removed; authors may still add a hand-written README where a skill genuinely
needs a human-facing page, but none is gated. The variant-level `README.md`/
`README_ko.md` (VARIANT_CONTRACT, WS-08) is unaffected and remains mandatory.


**`scope` allowed values**: `workspace` (L0-only), `common` (L0+L1, shared unmodified across all variants), or the **literal name of the variant the skill belongs to** (e.g. `scope: co-consult`) — a **variant-exclusive** skill living only in `templates/co-*/skills/` (no workspace-root or `templates/common/` base; since DEC-20260829-02 the L0 dev-home copies of variant-exclusive skills have been removed). `scripts/helpers/layer-filter.ts` treats any value other than `workspace`/`common` as a variant-name marker and assigns the skill layer **L0+L2** — it ships to L3 projects of its owning variant via the variant overlay and never enters `templates/common/` (DEC-20260829-02; LayerValue change in layer-filter 1.5.0). `scripts/skill-lifecycle-audit.ts` validates `scope` against `workspace | common | variant | <current project's own directory name>` — run the audit from inside the variant directory (e.g. `cd templates/co-consult && bun ../../scripts/skill-lifecycle-audit.ts`) so it can resolve the variant name correctly.

#### `l2_propagate` (L1/L3) Propagation Control

Skills in `skills/` are propagated to `templates/common/skills/` (L1) by `propagate-to-templates.ts`, and then snapshot-copied to generated projects (L3) at `new-project` time. Skills with `l2_propagate: false` are **excluded at the L0→L1 propagation stage** — they never enter `templates/common/` and therefore never reach L3 projects. (The field is literally named `l2_propagate`, not `l3_propagate` — see the field-name note above.)

| `l2_propagate` value | Propagated to L1? | Copied to L3? |
|---------------------|-------------------|---------------|
| `true` (default) | ✅ Yes | ✅ Yes |
| `false` | ❌ No — stays in L0 only | ❌ No |

**When to use `l2_propagate: false`**: Workspace-management skills that should never leave the workspace root — variant creation tools, workspace audit scripts, etc. These skills exist only at L0 and are never propagated to templates or generated projects.

> ⚠️ **Never set `l2_propagate: false` on a skill living inside a variant template** (`templates/co-*/skills/`). The field is an L0→L1 propagation control and is self-contradictory in a variant: a variant skill exists precisely to be copied into projects scaffolded from that variant, yet `new-project.ts`'s safety-net honors the flag and **silently deletes the skill from every scaffold**. This exact combination (`scope: co-abap` + `l2_propagate: false` on 12 skills, plus one in co-consult) shipped co-abap projects without any of their SAP skills until it was found on 2026-08-21. A variant skill needs only `scope: <variant-name>` — nothing else.

**Current excluded skills**: `create-variant`, `promote-variant`

> `propagate-to-templates.ts` calls `includeSkillInL1()` from `helpers/layer-filter.ts`, which reads SKILL.md frontmatter directly — `l2_propagate: false` or `scope: workspace` returns `false` (excluded). `new-project.ts` also checks this as a safety net. SKILLS.md is not consulted for propagation decisions.

#### SKILLS.md Registry Principle

`SKILLS.md` (at both L0 and L1) is a **registry-only** file. It tracks:

| Column | Purpose |
|--------|---------|
| `skill` | Skill directory name |
| `version` | Current version |
| `status` | Lifecycle state (active/deprecated/archived) |
| `owner` | Responsible agent |
| `last_reviewed` | Date of last review |
| `removal-date` | Scheduled removal (if deprecated) |
| `notes` | Human-readable context |

> **Security Protocol (mandatory — immediate security action)**: When a vulnerability or privacy issue is found in a skill (SKILL.md, scripts, or shipped references), the response is immediate and ordered:
> 1. **Quarantine now** — set frontmatter `status: deprecated`, `security_hold: true`, and a `removal-date` (≤ 30 days). The skill must not be invoked while held.
> 2. **Open a remediation PR the same session** — fix or remove the affected content; cite the finding.
> 3. **Re-scan before release** — the security-scan skill must pass, and the hold is lifted only inside the remediation PR.
> `validate-skills.ts` FAILs on any skill that is active while `security_hold: true`, or that is held without a `removal-date`. Silence is never approval.

**Prohibited in SKILLS.md**: Columns that control propagation behavior (e.g., `layer`) are explicitly forbidden. Propagation is exclusively controlled via SKILL.md frontmatter (`l2_propagate`/`scope`). Adding a `layer` column to SKILLS.md would create a silent dead column that misleads future developers — `layer-filter.ts` no longer reads it.

**Inter-skill relations are also out of scope**: SKILLS.md does not track skill-to-skill relationships (prerequisites, related skills). Relations live in the generated skill graph (`docs/skill-graph.json` / `docs/skill-graph.md`), derived from SKILL.md frontmatter and agent/variant manifests per ADR-0060 — never as a SKILLS.md column.

The graph also derives `procedure`/`output_type` nodes and step edges from procedure schemas (`procedures/*/schema.yaml`); see [6.7 Procedure Lifecycle Management](06.7-procedure-lifecycle.md).

#### 6.2.1 Skill Relation System (3-Layer Flexibility Model)

Per ADR-0060 (Amendments 3–6) and the `reledgev` design (`docs/designs/2026-08-29-relation-graph-evolution-and-decision-chain-design.md`), skill relations are managed in three layers:

| Layer | Location | Persistence | Rules |
|-------|----------|-------------|-------|
| **L-A Explicit** | `relates_to` in SKILL.md frontmatter (typed `{skill, type}` form; types: `relates_to`, `composes_with`, `follows`, `enables`) | Permanent by intent | Legacy string arrays and typed objects must never be mixed within one skill. `validate-skills.ts` (Part 1c) enforces form homogeneity, type vocabulary, target existence (L0 + all `templates/*/skills/`, nested skills as slash-relative names), and rejects self-references. |
| **L-B Experimental** | `skill-graph.overrides.json` — per scope: `docs/` (L0) and `templates/<scope>/docs/` | Ephemeral by intent | `reason` and `since` are required (missing → verification failure). `since` older than 90 days → warning: promote into frontmatter `relates_to` or drop the entry. `suppress: true` entries remove matching frontmatter-derived edges. Overrides are a waiting room, not a second home. |
| **L-C Projection** | `docs/skill-graph.json` (+ `templates/<scope>/docs/skill-graph.json`) | Always regenerated | Derived artifact — never hand-edited. `verify-skill-graph.ts --determinism` enforces exact reproducibility. |

**Direction policy (ADR-0060 Amendment 6B)**: relations flow variant skill → L1 (`templates/common/skills/`) or same-variant targets only. Variant-specific edges are never written into L1 common skills, and L0-only skills are never targets of variant edges.

**Derivation sources (ADR-0060 Amendments 6 & 8)**: typed relations are derived, in order of precedence, from (1) procedure step adjacency — consecutive steps → `follows`, co-use within one procedure → `composes_with` (declared once, alphabetically-first skill), and (2) **agent co-use** (Amendment 8) — skills co-declared in one agent's `required_skills` → `composes_with`, declared on **both** sides. `tests/add-variant-relations.ts` is the idempotent migrator for both template and project (`--project <path>`) surfaces; already-declared relations are never overwritten.

**Term nodes (ADR-0072)**: each skill's `references/terms-ko.json` (§6.7) also feeds the projection — the generator derives `term:<용어>` nodes plus skill→term `references` edges from them, making Korean domain vocabulary (the `k-*` country-scoped family) queryable in the graph. `verify-skill-graph.ts` enforces `term:` id namespacing, uniqueness, and at least one referencing skill per term node.

**Pipeline integration**: the relation graph is regenerated at every lifecycle boundary — L0 `/sync` step 4.65 (all scopes), L3 scaffold (`new-project.ts` step 7.6), L3→variant promotion (`l3-to-variant-pipeline.ts` Phase 6.5), and project upgrade (`upgrade-project.ts` post-upgrade step). `validate-skills.ts` and `validate-decisions.ts` (ADR-0061 chain) run as fail-closed gates in `/sync` step 3.96.

#### 6.3 Skill Body Structure

```markdown
## Overview
One paragraph - what this skill enables and when to use it.

## <workflow-name>

**Purpose**: What this workflow accomplishes.
**Trigger**: When to apply it.

**Steps**:
1. Step one
2. Step two
3. Step three

**Output**: What the agent produces at the end.
```

#### 6.4 Skill Types

| Type | Description | Load timing |
|------|-------------|-------------|
| Session skill | Always-needed workflow for this project | Listed under `## Session Start Skills` in `docs/context.md` - loaded at session start by all AI tools |
| On-demand skill | Specialized knowledge for specific tasks | Auto-triggered by `description` matching |

#### 6.5 Skill Creation Workflow

When to create a new skill vs. reuse:
- Create a new skill when the workflow is project-specific and will be reused across sessions
- Reuse an existing skill when the workflow is generic and already defined
- Use the `skill-creator` plugin to scaffold new skills with proper frontmatter

**Registration Checklist** (must complete after creation):
- [ ] Add skill to `docs/context.md ## Skills` table (for individual projects)
- [ ] Add skill to `AGENTS.md ## Skills` table (workspace root)
- [ ] Verify skill file is in correct directory (`skills/<name>/SKILL.md` or `.claude/skills/<name>/SKILL.md`)
- [ ] If the asset is country-scoped: add the `country_scoped_assets` registry entry in **both** schema copies (`docs/workspace-schema.json` + `templates/common/docs/workspace-schema.json`) plus, for env keys, the `.env.sample` marker block — in the same commit (`validate-templates.ts` env-integrity errors enforce this)
- [ ] Run `bun scripts/skill-lifecycle-audit.ts` to verify registration

#### 6.6 Skill Lifecycle Management

Skills have a lifecycle managed by the PM agent. When agent configurations change, skills may need to be created, updated, deprecated, or archived.

##### Skill Lifecycle States

| State | Description | Action Required |
|-------|-------------|-----------------|
| **draft** | Skill under development | Move to active after review |
| **active** | Skill in production use | Regular health checks |
| **deprecated** | Superseded, pending removal | Add frontmatter warning + `superseded_by`, set a `removal-date`, bump the version (deprecation is a content change); archive after 30 days |
| **archived** | No longer used, kept for reference | Move to `skills/_archive/`, can delete after 90 days |

> **Reference integrity (2026-09-21)**: `skill-lifecycle-audit.ts` Check RI FAILs when a SKILL.md body cites a skill name that resolves to nothing in `skills/` or `templates/*/skills/` — renaming or retiring a skill is not done until its references are updated or allowlisted in `docs/lifecycle/reference-allowlist.json` (intentional historical notes only). References to deprecated skills WARN with a pointer to the successor; the successor itself must be declared via `superseded_by:` in the deprecated skill's frontmatter. An expired `removal-date` on a still-present skill also FAILS (Check RD).

##### Skill Version Bump Rules

| Change Type | Version Bump | Examples |
|-------------|--------------|----------|
| **patch** (1.0.x) | Wording/description fix, no behavioral change | Fix typo in description, clarify a step |
| **minor** (1.x.0) | New step added, trigger criteria expanded | Add validation step, expand when-to-use |
| **major** (x.0.0) | Complete rewrite or incompatible change | Restructure workflow, remove steps |

> **Scope of the bump rules**: any change that lands in `SKILL.md` requires at least a **patch** bump — including frontmatter metadata beyond date bookkeeping (description, `related_skills`/`relates_to`, triggers), CLI usage examples, expected-output lines, and checklist items; a new checklist condition or expected-output contract qualifies for **minor**. Only pure date bookkeeping (`last_updated`, `last_reviewed`) is exempt. (Clarified 2026-09-10, T-20260910-008: promote-variant's PR #854 checklist/CLI-drift edits landed without a bump — retroactively bumped 1.3.0 → 1.4.0.)

> **Shared Skill Governance**: Skills with multiple owners (`owner: [agent1, agent2]`) require both owners' approval (PM decision) before modification.

##### Skill Frontmatter Template

All skills should include lifecycle metadata:

```yaml
---
name: skill-name
description: This skill should be used when...
version: 1.2.3

# Lifecycle metadata
status: active           # draft | active | deprecated | archived | experimental (skill-only, T-20260910-021)
owner: agent-name        # Primary owning agent (or [agent1, agent2] for shared)
requires: []             # Skills this depends on
supersedes: old-skill    # This replaces old skill
superseded_by: []        # If another skill replaces this

# Last updated
last_reviewed: 2026-05-25
last_reviewed_by: pm-agent
---
```

##### Skill `metadata.type` Taxonomy

`metadata.type` classifies a skill by its **functional role**. The vocabulary below is the documented taxonomy (established 2026-08-21 by surveying all values then in use — 19 distinct, grown organically since the field's introduction). `schema-validator.ts` emits a **warning** (not an error) for values outside this list, so an unlisted value is visible drift rather than a blocked commit.

| Value | Meaning | Representative skills |
|-------|---------|----------------------|
| `process` | Workflow, governance, or operational procedure | `agent-lifecycle-manager`, `sync` |
| `implementation` | Producing or transforming concrete artifacts (documents, code, interfaces) | `documentation-writing`, `hwp-document-processing` |
| `domain` | Variant-specific domain knowledge or methodology | co-consult's `competitive-intelligence`, `financial-modeling` |
| `module` | Reference knowledge for a specific external system module (a `domain` subkind; co-abap's SAP modules) | `sap-fi`, `sap-sd` |
| `core` | A variant's mandatory, always-on workflow (a `domain` subkind; semantically close to `process` but variant-owned) | co-abap's `post-write-chain`, `dump-monitor` |
| `analysis` | Analytical method producing structured findings | `financial-statement-analysis` |
| `research` | Source gathering and evidence collection | `company-intelligence` |
| `strategic-reasoning` | Structured reasoning frameworks for strategy work | `mece-logic-auditor` |
| `financial-analysis` | Financial-data analysis methods | `k-dart` |
| `legal-research` | Statute, precedent, and regulatory lookup | `k-law` |
| `testing` | Test execution or test-design methodology | — (reserved) |
| `accessibility-testing` | Accessibility evaluation rules and remediation | `accessibility-audit` |
| `security-reporting` | Producing standardized security findings output | `sarif-exporter` |
| `threat-modeling` | Threat enumeration and risk scoring | `stride-threat-matrix` |
| `contract-safety` | Interface/schema contract validation | `zod-contract-gate` |
| `scaffolding` | Project, variant, or upgrade scaffolding workflows | `project-to-variant`, `upgrade-project` |
| `presentation-sync` | Presenter/display synchronization | `presenter-mode` |
| `audio-synthesis` | Procedural audio generation | `sound-synth` |
| `orchestration` | Coordinating a multi-agent or multi-session workflow (a `process` subkind where the skill's product IS the coordination itself) | `project-resync` |
| `review` | Reviewing or auditing an artifact against a rubric to produce findings (a `process` subkind whose output is a verdict, not an artifact) | `token-usage-lint` |
| `release` | Publishing, versioning, or distribution workflows (a `process` subkind for shipping steps) | `release-template` |
| `quality` | Domain verification of deliverable quality against acceptance criteria (co-price subkind) | co-price's `harness-verification` |
| `task` | *Discouraged* — a procedure skill; prefer `process` (kept only because `desktop-app-fallback` uses it) | `desktop-app-fallback` |
| `utility` | *Example files only* — not for real skills | `docs/_examples/` samples |

**Decision rule**: reuse the closest existing value; add a new one only when no row fits, document it here in the same change, and keep it a hyphenated lowercase noun phrase. `module` and `core` are variant-ecosystem subkinds — do not invent new subkinds per variant.

##### Running Skill Health Audit

Execute the audit script to check skill health:

**Bun:**
```bash
bun scripts/skill-lifecycle-audit.ts
```

The audit checks for:
- ✅ Skills without owners
- ✅ Orphaned skills (owner agent doesn't exist)
- ✅ Deprecated skills still being modified
- ✅ Missing dependencies (requires field)
- ✅ Circular dependencies
- ✅ `scope` field validity (see §6.2)

**Run it in every location that matters, not just the workspace root**: the audit only resolves agents and scope relative to its own `cwd`. Run it once at the workspace root, and once from inside each variant directory:

```bash
bun scripts/skill-lifecycle-audit.ts                                   # workspace root (skills/, .claude/skills/)
cd templates/co-consult && bun ../../scripts/skill-lifecycle-audit.ts  # L2 variant layer — repeat per templates/co-*/ variant
cd templates/common && bun scripts/skill-lifecycle-audit.ts            # L1 common layer
```

> `docs/_examples/skills/**` is excluded from scanning — those `SKILL.md` files are illustrative documentation samples, not lifecycle-managed skills.

**Common-scope skill owner pitfall**: a `scope: common` skill is used by every variant, but `templates/common/agents/` intentionally contains only `pm.md` — L0 specialist agents (`security-expert`, `lifecycle-manager`, `docs-writer`, etc.) are **not** propagated there (ADR-0043; see `agents/_COMMON.md`), and individual variants are not guaranteed to define them either. A `scope: common` skill whose `owner` names one of those specialist roles will audit clean at the workspace root (where the specialist agents genuinely exist) while showing up as **orphaned in every variant** that inherits it. Set `owner: pm` for any `scope: common` skill unless every variant is confirmed to define the specialist agent itself — verify with the multi-location audit loop above before assigning a specialist owner to a common-scope skill.

##### Agent Configuration Change Workflow

When PM agent modifies the agent team:

**New Agent Added:**
1. Does agent need a skill? → Create using `skill-creator:skill-creator`
2. Can existing skill be shared? → Update `owner: [agent1, agent2]`

**Agent Role Changed:**
1. Find all skills with `owner: changed-agent`
2. Update skill descriptions to reflect new scope
3. Bump version if capabilities changed (follow version bump rules)

**Agent Removed:**
1. Find all skills with `owner: removed-agent`
2. Is skill shared? → Remove agent from owner list
3. Is skill needed by another agent? → Reassign owner
4. Is skill orphaned? → Change status to deprecated

**Agent Consolidation:**
1. List all skills from merged agents
2. Identify duplicates → Use `supersedes` field to mark old
3. Keep most complete version
4. Update `owner: new-consolidated-agent`

##### Pre-commit Integration

Skills are automatically validated on commit:

```bash
git add .claude/skills/new-skill/SKILL.md
git commit -m "feat: add new skill"
# → Skill Lifecycle Audit runs automatically
```

If audit fails:
- Add missing `owner: agent-name` to frontmatter
- Reassign orphaned skills to valid agents
- Archive deprecated skills to `skills/_archive/`

##### Session-Evidence Skill Review Loop (Observation-Based Revision)

Complementary to the structural audits above, this loop evaluates how skills
actually performed in sessions and accumulates evidence for future revisions.
Inspired by SkillHone (Tencent), reinterpreted for the PM Gateway: **evaluation
is automatic, revision is human-approved.** Normative decision:
[ADR-0067](../../docs/adr/0067-session-evidence-skill-review-loop.md); design doc:
`docs/designs/2026-09-06-skill-session-review-design.md`. Applies at **every
layer** — the review script is L0+L1 and ships with scaffolded projects, so
L3 projects run the identical loop through their own `/sync`.

```
Session --uses--> Skill --produces--> Outcome --reveals--> Observed Symptom
       --suggests--> Improvement Candidate --approved_by--> Skill Revision
```

**1. Evidence recording** — while a session is still open, the agent records
the skills it actually loaded into `memory/YYYY-MM-DD.md` under `## Skills Used`
(dev-sync step 2 provides the skeleton):

```markdown
- skill: <skill-name>
  usage: primary | supporting
  outcome: completed | partial | failed | abandoned
  observations:
    - "<what worked / what required manual workarounds>"
```

**2. Automatic detection (single-writer aggregate)** — dev-sync step 3.96c runs
`bun scripts/skill-session-review.ts` (non-fatal), which classifies evidence
into Observed Symptoms (taxonomy: `description_trigger_mismatch`,
`missing_procedure`, `repeated_manual_intervention`, `outcome_failure`) and
prints them as a report. The script is **report-only by default** and writes
nothing under `memory/skill-review/`; it writes only when invoked with
`--aggregate` on the repository default branch (`main`/`master`), and then it
aggregates **one completed day** (default: the previous local day) into exactly
**one** block in `memory/skill-review/YYYY-MM-DD.md`, collapsing any
pre-existing same-date blocks into the first block's position and preserving
human triage merged by `skill::type`. A second run over unchanged inputs writes
nothing (idempotent). `/sync` step 3.96c therefore writes only when
`SKILL_REVIEW_AGGREGATE=1` is set — the nightly runner's close-out sync; every
other `/sync`, including a feature-branch run, stays report-only. Design:
`docs/designs/2026-12-14-skill-review-single-writer-design.md`; block
idempotency history: ADR-0067 §Amendment 2026-12-07. The script generates
**only** `observed_symptom` + `evidence` — observation and judgment are
structurally separated, `diagnosis`/`candidate` are filled only at triage time
(step 3), and nothing is ever auto-applied.

**3. Human triage** — PM / lifecycle-manager fills `diagnosis.likely_cause`
and the improvement `candidate` (priority, confidence, `suggested_action`,
`status`) in the review record. Candidate status machine:

```
proposed → triaged → approved → applied
                   ↘ rejected
```

**4. Approved revision** — executed via the normal PM Gateway path
(docs-writer/skill-lifecycle-manager), following the version bump rules
(§6.6) and the whole-skill revision principle below. The governance record
Changelog entry must reference the observed symptom and its evidence
(sessions/occurrences) so revisions stay traceable to observations.

**5. Revalidation** — dependency analysis re-runs automatically at the next
sync (step 3.96c); the static Skill Graph regenerates at step 4.65.

**Whole-skill revision principle**: a revision may touch SKILL.md prose,
`scripts/`, and `references/` together in one approved change. Prompt-only
revisions cannot fix failures that live in helper scripts (SkillHone finding).


#### 6.7 Non-English Reference Material

The `lang: ko` frontmatter exception IS available for `skills/*.md` (with a declared `lang_reason`), but it never applies to the protected paths (`CONSTITUTION.md`, `CLAUDE.md`, `GEMINI.md`, `AGENTS.md`, and variant `*.context.md` files) — see [CONSTITUTION.md — Non-English Reference Material in Skills](../../CONSTITUTION.md#non-english-reference-material-in-skills).

When a skill needs source-language reference data (a terminology glossary, official field/status name mappings, source-language excerpts), place it in a **non-Markdown** file under `skills/<name>/references/` (e.g. `references/terms-ko.json`, `references/glossary-ko.csv`). `validate-md-language.ts` only scans `*.md`, so these reference assets are exempt from the English-only policy and may contain the source language directly. `SKILL.md` stays English-only and links to the reference file.

**Registration Checklist addition**: if a skill adds a `references/` reference asset, note it in the skill's `SKILLS.md` `notes` column (e.g. `notes: ko glossary in references/terms-ko.json`).

#### 6.8 Country-Scoped Skills

Skills whose **data access** is specific to one country (statute databases, national
statistics APIs, disclosure systems) are registered — not frontmatter-marked — in the
`country_scoped_assets` section of [`docs/workspace-schema.json`](../workspace-schema.json)
(SSOT; mirrored to `templates/common/docs/workspace-schema.json` for scaffolds):

```json
"country_scoped_assets": {
  "skills": { "k-law": "KR", "k-dart": "KR", "k-kosis": "KR" },
  "scripts": {},
  "env": { "DART_API_KEY": "KR", "LAW_API_OC": "KR" }
}
```

**Deployment rule**: `new-project.ts` and `create-l3-scaffold.ts` call
`scripts/helpers/prune-country-scoped-assets.ts` after the copy/overlay steps to delete
every registered skill from all four mirror directories (`skills/`, `.claude/skills/`,
`.gemini/skills/`, `.agents/skills/`) unless the project's target country (`--country`)
matches the registered scope. Region-neutral projects receive none of them.
Registered `env` keys are pruned by the same rule: `.env.sample` wraps each
country-scoped key block in `# >>> country-scoped:<CODE>` / `# <<< country-scoped:<CODE>`
marker comments, and the helper deletes every marker block whose code differs from the
target country (ADR-0058).

- **Registry-only by design** — no SKILL.md frontmatter field; one source of truth.
- **Language is never a country scope** — `translate` and other language skills must not
  be registered (country ≠ language, §4.3 of the constitution).
- **Agents reference country-scoped skills only through the active country profile**
  (its *Tooling & Skill Mapping* section), never via `required_skills:` frontmatter —
  pruning would otherwise strand a dangling reference.
- **Validation** — `validate-templates.ts` fails if a registered skill is missing from
  `templates/common/skills/` (registry drift) and warns on `required_skills` references
  to scoped skills in variants that do not support that country.

---

### Cross-Platform Deployment Rule

Any command file added or modified under `.claude/commands/` **MUST** have a corresponding file under `.gemini/commands/` at the same directory level. This rule applies at both the workspace root and template variant levels.

**Enforcement**: `audit.ts` runs `check_command_parity()` on every commit and warns on any `.claude/commands/` file that lacks a matching `.gemini/commands/` file.

**Intentional exceptions**: If a command is genuinely Claude Code-only (e.g., it relies on Claude-native tool dispatch with no Gemini equivalent), add the following to the file's frontmatter to suppress the parity warning:

```markdown
---
gemini-parity: skip
description: ...
---
```

**Sync rule**: When the content of a command file changes, update both platforms simultaneously. The `.claude/commands/` version is the SSOT; `.gemini/commands/` must be kept in sync.
