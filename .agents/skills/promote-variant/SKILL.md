---
name: promote-variant
description: >
  Guides Phase B promotion of a completed Phase A prototype to an official workspace variant template.
  Use when: PROMOTION_CHECKLIST conditions are all met, ready to create templates/co-<name>/.
status: active
scope: common
l2_propagate: false
version: 1.8.1
owner: pm
last_reviewed: 2026-12-26
relates_to:
  - skill: create-variant
    type: follows
  - skill: sync
    type: follows
metadata:
  type: process
  triggers:
    - promote variant
    - Phase B
    - variant promotion
    - promote to template
    - create template from prototype
---

# Skill: promote-variant

## When to Use

Use this skill after all `PROMOTION_CHECKLIST.md` conditions are satisfied in `Projects/<variant-name>/`.

**Prerequisites**:
- All PROMOTION_CHECKLIST.md conditions show Done
- `bun scripts/audit.ts` passes (0 errors)
- `bun run agent:verify` passes (0 errors)
- User has reviewed `_ORIGIN.md §Manual Phase B Steps`
- **No promotion hold**: the source project's `variant.json` must NOT contain
  `promotionHold: { hold: true }`. A hold blocks `l3-to-variant-pipeline.ts`
  (Phase 0.5) and `project-to-variant.ts` mechanically and cannot be bypassed
  with `--force` — the owner removes the hold only after the user approves the
  promotion in plain language. Green readiness checks are not an approval.

---

## Phase B Process

### Step 1: Final verification

```bash
cd Projects/<variant-name>

# Verify all conditions
bun run agent:verify          # Conditions 1, 5
bun scripts/validate-skills.ts  # Condition 2
bun scripts/audit.ts          # Conditions 3, 4

# Review PROMOTION_CHECKLIST.md manually
# Conditions 6, 7 require human review
```

- [ ] `docs/context.md` contains no project-only sections (purification diff empty or already mirrored into `docs/<variant>.context.md`)

All conditions must show Done before proceeding.

### Step 1.5: Verify country-profile readiness

Run the country-profile criteria rows from `docs/templates/PROMOTION_CHECKLIST-template.md` (Criteria 1) — these gate promotion for both country-shipping and region-neutral variants:

- [ ] `country_config` valid (if the prototype ships country profiles): `supported` list declared, `default: null` (region-neutral default), and every `supported` code has a `docs/countries/<CODE>.md` profile with matching frontmatter `code`
- [ ] Country-specific assets (skills, env keys) registered in `country_scoped_assets` in both schema copies - nothing ships unregistered, and there are no variant-local forks of registry-governed scoped skills
- [ ] Region-neutral default intact: docs and agents reference a jurisdiction only via the active country profile or explicit `(CC: ...)` markers - no hardcoded target-jurisdiction assumptions in default paths

A region-neutral prototype passes by confirming the second and third checks only (no unregistered scoped assets leaked in).

### Step 2: Update pre-promotion metadata

Before running the pipeline, update these fields in `Projects/<variant-name>/`:

**`variant.json`**:
- Confirm `inherits_common` matches current workspace common version
- `phaseAComplete`: leave as `false` (pipeline sets this)

**`_ORIGIN.md`**:
- Confirm §Manual Phase B Steps lists all domain-specific folders
- Confirm §Reconcile Survival Notes is complete

### Step 3: Run l3-to-variant-pipeline.ts

```bash
# From workspace root C:\git\
bun scripts/l3-to-variant-pipeline.ts \
  --l3-path=Projects/<variant-name> \
  --name=co-<variant-name> \
  --type=<security|development|design|consulting|collaboration|lecture|game|abap-development|safety> \
  --description="<variant-description>" \
  --auto-fix-agents-md \
  --auto-fix-pm-md
```

Expected output:
- `templates/co-<variant-name>/` created
- Common files reconciled (duplicates removed)
- Platform parity validated
- Domain skills materialized into all three skill roots (`skills/`, `.claude/skills/`, `.gemini/skills/`) — no manual copying (generate-variant.ts ≥ 1.12.0)
- Agent `lifecycle` frontmatter preserved on the variant copy — no post-run backfills (generate-variant.ts ≥ 1.12.0)
- VARIANT-INJECT markers ensured in `docs/co-<variant-name>.context.md` even when the L3 source overwrites the marker-rich skeleton
- Context purification: N project-only section(s) merged into docs/<variant>.context.md, M superseded stub(s) dropped (Phase 4.7 gate: PASS)
- `AGENTS.md` regenerated with the full roster (`--auto-fix-agents-md`, via `regenerate-agents-md.ts --source`)

### Step 4: Manual copy — pipeline-excluded directories

Check `_ORIGIN.md §Manual Phase B Steps` for domain-specific folders NOT scanned by the pipeline.
The pipeline fails and lists them; run it with `--allow-uncovered=<glob>` for each folder you copy here.

Copy committed files only (a plain recursive copy would carry `.env` files, databases and logs
into a shared template). Name only the directories that exist:

```bash
git -C Projects/<variant-name> archive HEAD -- workflows regulations evidence-models industry-profiles \
  | tar -x -C templates/co-<variant-name>
# Add others per _ORIGIN.md
```

### Step 5: Verify common skills in generated template

```bash
ls templates/co-<variant-name>/.claude/skills/
ls templates/co-<variant-name>/.gemini/skills/
```

If common skills were stripped by reconcile (identical to L0), manually restore:
```bash
git archive HEAD:templates/common/.claude/skills | tar -x -C templates/co-<variant-name>/.claude/skills
git archive HEAD:templates/common/.gemini/skills | tar -x -C templates/co-<variant-name>/.gemini/skills
```

> **Reconcile boundary**: `l3-to-variant-pipeline.ts` strips files from L2 that are identical to L0. Skills (`.claude/skills/`, `.gemini/skills/`) are **excluded from reconcile** and must always be present in L2. If skills are missing after pipeline run, restore them manually from `templates/common/.claude/skills/` and `templates/common/.gemini/skills/`.

### Step 6: Verify new-project.ts picks up the new variant

`bun scripts/new-project.ts` automatically detects valid variants from `templates/` at runtime — **no manual update required**.

Verify detection works:
```bash
bun scripts/new-project.ts --help
# Should list co-<name> in the available variants output
```

### Step 6.5: Verify platform-mirror coverage

Before running validate-templates.ts, confirm skill-mirror parity is complete
across all five platform mirrors (`PLATFORM_MIRROR_DIRS` in
`scripts/lib/platforms.ts` is the SSOT — .claude, .gemini, .agents, .codex, .hermes):

```bash
# Verify every platform mirror carries the .claude/ set (SSOT-first convention):
for m in .gemini .agents .codex .hermes; do
  diff <(ls templates/co-<variant-name>/.claude/skills/) \
       <(ls templates/co-<variant-name>/$m/skills/) || true
done
# Or heal directly:
bun scripts/sync-skills.ts --dir templates/co-<variant-name>
```

Check that:
- [ ] All commands in `.claude/commands/` have a matching file in `.gemini/commands/` (or explicit `gemini-parity: skip` frontmatter)
- [ ] All skills in `.claude/skills/` have a matching file in every platform mirror's `skills/` (or `mirror-parity: skip`)
- [ ] Every mirror SKILL.md carries the same frontmatter version as the skills/ SSOT (VA-07 enforces; the 2026-10-08 co-deck html-build staleness class)
- [ ] `GEMINI.md` variant context section identical to `CLAUDE.md` variant context section
- [ ] Each `agents/*.md` file has Section C (Antigravity Integration)

If any gap found: fix before running validate-templates.ts.

### Step 7: Run validate-templates.ts

```bash
# From workspace root C:\git\
bun scripts/validate-templates.ts
```

Fix any P-01 parity failures before proceeding.

### Step 7.5: Record the stable operational-readiness gate (beta → stable only)

A template is created at `status: beta`. When it graduates to `status: stable`, the
readiness gate is mandatory — `stable` is not a badge, it is the claim that this
template can run a project today (design
`docs/designs/2026-12-07-stable-operational-readiness-design.md`; ADR-0099
Amendment 1).

```bash
# From the workspace root, BEFORE flipping variant.json status to stable:
bun scripts/validate-variant-readiness.ts --variant co-<name> --deep --require-ready --record
```

- `--deep` runs the instantiation/test-baseline row; `--require-ready` makes any FAIL exit
  non-zero **even though the variant is still `beta`** (promotion intent); `--record`
  writes `docs/lifecycle/readiness/co-<name>.json`.
- Every row must be PASS or an explicitly declared SKIP. Fix FAILs and re-run; never edit
  the report by hand.
- **R12 `adr-implementation`**: every Accepted ADR under `docs/adr/` (and `docs/_meta/adr/`)
  must carry resolvable implementation evidence — frontmatter `implements:` / `verified_by:`,
  an `## Implementation` / `## Verification` section, or a backticked path to the code. An
  Accepted ADR with no resolvable reference FAILs the promotion (design
  `docs/designs/2026-12-09-adr-implementation-readiness-gate-design.md`; ADR-0117;
  convention in `docs/adr/README.md`). Templates promoted before 2026-12-09 soak at WARN
  and are not failed retroactively.
- **R13 `ai-governance-audit`** (design `docs/designs/2026-12-19-ai-governance-and-audit-design.md`; ADR-0099 Amendment 2):
  `templates/co-<name>/docs/ai-governance/assessment.json` must exist and validate against the schema SSOT
  (`docs/ai-governance/assessment.schema.json`): all seven legal/regulatory domains and four IT-audit
  controls resolved (`reviewed` with evidence, `not_applicable` with rationale, or delegated; a template
  delegates use, not its own behaviour: a template-scope row about use may be `delegated_to_project` (with `owner`, `reviewed_at` and a rationale naming the project obligation; a legal row also names the laws per jurisdiction and what the adopter must check); `access_control_hitl` describes the template's own behaviour and may not be delegated), high-risk triggers carry human/counsel `legal_review` by opaque
  reference, no `open` rows, and `PROMOTION_CHECKLIST.md` carries the AI Governance & IT Audit row.
  R13 FAILs a stable transition on/after the implementation amendment date; pre-date stable templates
  soak as WARN. `--require-ready` applies R13 to the beta promotion intent.
- Commit the report in the same change that flips `variant.json` to `stable`
  (`lifecycle.statusSince` = the promotion date). `validate-templates` RDG-01 fails a
  stable variant whose report has a FAIL, whose report predates the transition, or whose
  post-2026-12-07 transition has no report.
- Service-bearing templates (a runnable app is detected) also run the S1–S8 section; a FAIL
  there blocks the promotion the same way.

If the variant used the ADR-0099 admission path (migration fast-track or beta-window
waiver), admission does **not** substitute for readiness: the report must still pass, and
the checklist must record the waiver vocabulary and the ratification row (R11).

### Step 8: Update lifecycle metadata

**`templates/co-<variant-name>/variant.json`**:
```json
{
  "status": "beta",
  "lifecycle": {
    "statusSince": "<today-date>",
    "lastTransition": "beta -> promoted on <today-date>",
    "stablePromotedOn": null
  }
}
```

**`Projects/<variant-name>/variant.json`**:
```json
{
  "phaseAComplete": true
}
```

### Step 9: Run tag-template.ts

After all template changes are committed and verified:

```bash
# From workspace root C:\git\
bun scripts/tag-template.ts
```

This publishes a `template-v{VERSION}` git tag.

### Step 10: Update workspace AGENTS.md

Add the new variant to the workspace root `AGENTS.md` if it has a unique agent roster that should be documented.

Run:
```bash
bun run agent:verify
```

---

## Post-Promotion Checklist

- [ ] `templates/co-<name>/` created and passes validate-templates.ts
- [ ] Bilingual user guide authored: `templates/co-<name>/docs/user-guide.md` + `docs/user-guide_ko.md` per the User-Guide Standard (enforced by validate-templates WS-11; reference: `templates/co-work/docs/`)
- [ ] co-<name> added to all 6 index READMEs — root `README.md` / `README_ko.md` / `README_es.md` / `README_ja.md` (tree + variant table) and `templates/README.md` / `templates/README_ko.md` (enforced by WS-12)
- [ ] `bun scripts/new-project.ts` correctly lists co-<name> in `--help` output (auto-detected from `templates/`)
- [ ] `templates/co-<name>/variant.json` status is `beta` with correct lifecycle dates
- [ ] Stable promotion: `bun scripts/validate-variant-readiness.ts --variant co-<name> --deep --require-ready --record` is PASS (including R12 adr-implementation and R13 ai-governance-audit), and `docs/lifecycle/readiness/co-<name>.json` is committed with the `status: stable` flip (RDG-01 gate)
- [ ] `Projects/<variant-name>/variant.json` has `phaseAComplete: true`
- [ ] `tag-template.ts` run and tag published
- [ ] Workspace AGENTS.md updated (if needed)
- [ ] `SECURITY.md` completed (not just stub)
- [ ] Variant `SECURITY.md` and any variant `docs/security.md` carry the ADR-0110 private-reporting pointer.
- [ ] All FIVE platform skill mirrors (`.claude/`, `.gemini/`, `.agents/`, `.codex/`, `.hermes/` — the `PLATFORM_MIRROR_DIRS` SSOT in `scripts/lib/platforms.ts`) carry the variant's mirrorable skills at the SSOT version (or `mirror-parity: skip` declared); `bun scripts/sync-skills.ts --dir templates/co-<name>` heals, validate-templates variant-mirror-parity + VA-07 enforce
- [ ] `.gemini/commands/` mirrors `.claude/commands/` (or gemini-parity: skip declared)
- [ ] All `agents/*.md` have Section C: Antigravity Integration
- [ ] L3 project `scripts/SCRIPTS.md` passes `bun scripts/verify-scripts.ts --verify` (no ghost entries, no PAIR MISSING)
- [ ] Variant `scripts/<variant>/SCRIPTS.md` sub-registry exists and lists all variant-specific scripts

---

## Testing the New Variant

After Phase B, verify `bun scripts/new-project.ts` creates a working instance:

```bash
# Bare names scaffold under Projects/:
bun scripts/new-project.ts "my-test-project" --variant co-<name>

# Verify created project structure:
ls Projects/my-test-project/
```

---

## Previous Skill

<- `skills/create-variant/SKILL.md` — Phase A creation process

## Skill Graph Note

Since `l3-to-variant-pipeline.ts` v1.23.1, Phase 6.5 regenerates and verifies the
promoted variant's scope skill graph automatically. If it reports non-zero (e.g. older
generator in the promoted output), run manually:
`bun scripts/generate-skill-graph.ts --scope co-<name> && bun scripts/verify-skill-graph.ts --scope co-<name>`
(ADR-0060 Amendment 6; `tests/add-variant-relations.ts` can backfill typed relations
from the variant's new procedure corpus — idempotent).
