# co-consult Investment Feasibility Skill

- **Status**: implemented
- **Date**: 2026-12-05
- **Source request**: U-20261204-001
- **Owner**: strategy-analyst

## Problem and evidence

The co-consult project contains `skills/investment-feasibility-review/SKILL.md`
at version 2.2.1 (project commit `d8a55cdecb1a2c67e5f48ae95833ad0bdc961248`).
The co-consult variant lacks that skill. New projects therefore cannot receive
the method through normal variant delivery. The skill adds opportunity-specific
scope, comparable cases, verified risk screening, deal options, scenario
modeling, and decision gates. Existing `financial-modeling` covers a distinct
cost-estimation workflow; `industry-research-pack` covers broader research.

## Decision and scope

Promote the generalized method to the co-consult variant (L2), not root or
common. This is a consulting workflow and common demand has not been proven.
Use the project source as a reference, not an automatically applied patch.
Remove the project-only upstream marker from the new template copy. Keep the
project source untouched. Publish no engagement inputs, findings, names, or
client data. Use strategy-analyst as owner and let PM coordinate research,
financial modeling, and communications roles under their existing boundaries.

The source contains instructions that require correction before delivery:

- Resolve workbook and document tooling by capability and platform; `xlsx` and
  `docx` are not guaranteed skill IDs in this workspace. Prefer available,
  validated spreadsheet and document tooling, with an explicit unavailable-tool
  outcome. Do not require a particular external plugin.
- Do not instruct direct XML cache injection or a plain Python recalculation as
  a substitute for independently validated financial computation. Recalculate
  with a suitable verified engine and verify the rendered workbook; if not
  possible, report the limitation instead of presenting cached numbers as
  validated. Retain live formulas and traceable assumptions.
- Route specialist work through the PM. Do not require spawning parallel agents;
  allow independent research tracks to run sequentially when needed.
- Confirm scope only when an ambiguity affects the decision. Do not require a
  redundant approval where the user already supplied the information.
- Align output locations with `docs/co-consult.context.md` and the user's
  requested deliverable formats rather than hard-coding a project path.

Maintain the source method's seven-category evidence checks, location-specific
comparables, deal alternatives, explicit assumptions, scenario drivers,
breakeven, sensitivity, and conditional recommendation. Record unavailable or
unverified data; do not invent evidence. Keep the English language policy and
translation-zone rules. Review existing Korean trigger handling before reuse.

## Files and integration

| Surface | Planned action |
| --- | --- |
| `templates/co-consult/skills/investment-feasibility-review/SKILL.md` | Add the adapted canonical variant skill with active metadata, owner, triggers, and valid relations. |
| `templates/co-consult/variant.json` | Add skill to `skills` and `skill_manifest.variant_specific`; select variant layer and strategy-analyst mapping consistently with existing variant skills. |
| `templates/co-consult/skills/SKILLS.md` | Add curated lifecycle row matching the resulting frontmatter. |
| `templates/co-consult/agents/strategy-analyst.md` | Add the skill to the agent mapping if the lifecycle contract requires it; bump agent version and update lifecycle metadata. |
| `templates/co-consult/.claude/skills/`, `.gemini/skills/`, `.agents/skills/`, `.codex/skills/` | Regenerate or synchronize canonical skill mirrors using the supported tooling. Do not hand-copy divergent platform instructions. |
| `docs/lifecycle/skills/`, manifests, and skill graph | Add or regenerate only the variant-scoped records required by the current lifecycle validators; do not invent a root skill. |

Inspect the registered skill relations against the full delivered common plus
variant set. In particular, `research-analysis` is L0-delivered and
`evidence-ledger` is L1-only; validate the composed project, not L2 alone.
Avoid a dangling reference to the project-only `tender-feasibility-review`.
Use a version and lifecycle history that accurately distinguish the adapted
template from the project source, with provenance recorded in the change.

## Amendment (2026-12-14): template carries the project original

The delivered template skill now carries the co-consult project original
(`skills/investment-feasibility-review/SKILL.md`, version 2.2.1, 158 lines)
instead of the condensed v1.0.0 adaptation (103 lines, 6 steps) described
above.

**Why.** The template tracked the project skill, so the condensed copy was a
second maintenance point and had drifted from it: it omitted the scope lock
with explicit asset variants, the mandatory search behind every "not material"
risk verdict, the deal-structure preconditions, the parallel-research step, and
the modeling checks (units, periods, IRR wrapping, magnitude sanity, cached
values). One copy of the method is now maintained and delivered.

**What is superseded.** The "instructions that require correction before
delivery" list in the Decision section no longer describes the shipped text;
the project wording ships under the user's 2026-12-14 ruling, with only the two
canonical variant-skill section headings applied — the project's `## Output`
heading is renamed `## Output Format` and a `## Related Skills` section is added
(both required by the variant skill-section audit, same adaptation the
2026-12-09 fleet backport applied). The capability-resolved tooling
substitution, the prohibition on direct XML cache injection, and the
sequential-research allowance are therefore withdrawn, not silently dropped —
the original text resolves spreadsheet and document tooling through the `xlsx`
/ `docx` skill conventions and describes the `openpyxl` cached-value fallback,
which this record keeps as an accepted risk (see Open risks).

**What still holds.** The project-side
`<!-- LOCAL-PATCH(upstream-request: U-20261204-001) -->` marker is removed from
the template copy: it records a patch to a delivered file, which has no meaning
inside the template that delivers it. No project-only identifiers, engagement
inputs, or findings are carried over. The earlier scope decision (co-consult
L2, not common) and the owner mapping (strategy-analyst) are unchanged.

## Amendment (2026-12-15): cached-value provenance reporting

The step 6 `- **Cached values**:` bullet now requires the agent to report when
cached values came from the `openpyxl` fallback and which figures were not
independently recalculated.

**Why.** When LibreOffice (`soffice`) is unavailable, the bullet tells the agent
to replicate formulas in plain Python and inject cached `<v>` values into the
sheet XML. The fallback's verification reloads the workbook with
`data_only=True` and checks that summary cells are non-empty — a rendering
check, not an arithmetic validation. The step did not require reporting the
fallback, so cached values could read as if LibreOffice had recalculated them.
The accepted risk recorded in the 2026-12-14 amendment and `## Open risks` is
not reversed; only the disclosure duty is made explicit.

**Decision.** Add exactly one sentence to the step 6 `- **Cached values**:`
bullet, immediately after the existing "Verify by reloading with
`data_only=True` that summary cells are non-empty." sentence:

> Using this fallback is not equivalent to a LibreOffice recalculation: the
> `data_only=True` check shows the cells are populated, not that the arithmetic
> is right. When you use the fallback, state in the report that cached values
> came from the fallback and which figures were not independently recalculated.

**Version.** Template skill frontmatter `version: 2.2.1` → `2.2.2` (content
change ≥ patch per skill-lifecycle-manager §6.6) and `last_reviewed:
2026-12-04` → `2026-12-15`.

**Scope.** Canonical
`templates/co-consult/skills/investment-feasibility-review/SKILL.md` plus the
five platform mirrors (`.claude`, `.gemini`, `.agents`, `.codex`, `.hermes`);
registry rows in `templates/co-consult/skills/SKILLS.md` and
`skills/SKILLS.md`; template lifecycle history row in
`docs/lifecycle/templates/co-consult.md`; derived skill graph and
`VERSION_MANIFEST` regenerated in the implementation row.

**What is unchanged.** `Projects/co-consult/skills/investment-feasibility-review/SKILL.md`
stays at 2.2.1: the template is the delivery canonical copy and the next
project upgrade delivers 2.2.2. The accepted risk entry in `## Open risks`
stands.

## Alternatives and trade-offs

| Option | Benefit | Cost | Decision |
| --- | --- | --- | --- |
| co-consult L2 promotion | Makes method available to new consulting projects without widening its scope. | Requires variant registry and platform parity updates. | Select. |
| Promote to common | Shares it with every variant. | Cross-domain demand and tool contracts are unproven. | Defer. |
| Copy source unchanged | Minimal diff. | Includes non-portable tooling and unsafe cache instructions. | Reject. |

## Platform Impact

| Platform | Impact |
| --- | --- |
| Claude Code | Variant skill mirror must match the canonical skill. |
| Gemini / Antigravity | Variant skill mirror must match; no platform-specific execution assumptions. |
| Codex and `.agents` | Variant skill mirrors must match and resolve artifact capabilities portably. |
| `templates/common` | No change: the method is variant-specific, and common skills remain inherited. |

## Implementation and verification

1. Confirm PM's skill-change ruling and required lifecycle record. Inspect the
   current branch and variant propagation contracts before editing.
2. Adapt the project method at L2 and update the owner and registry surfaces.
3. Run platform mirror and lifecycle generators through supported commands.
4. Run `bun run verify-skills`, `bun scripts/validate-templates.ts`, and the
   relevant lifecycle and skill-graph audits. Investigate any drift or missing
   delivered relation; do not disable checks.
5. Scaffold a disposable co-consult fixture. Check that the canonical skill,
   all four platform mirrors, owner mapping, and composed relations exist.
   Confirm unrelated variants do not gain the skill.
6. Record test evidence and land through the normal scoped `/sync` workflow.
   Resolve the upstream request only after the fix is actually merged and the
   required resolution evidence is available.

## Acceptance criteria

- A new co-consult scaffold receives the adapted skill and all platform mirrors.
- Registries, owner mapping, and composed skill references validate cleanly.
- The method requires search-backed materiality and traceable model assumptions.
- The method does not promise validated numerical results without validation.
- Template content contains no project-only marker or engagement-specific data.
- Existing source project files and unrelated variants remain unchanged.

## Accessibility and preview

Not applicable: this change delivers agent instructions, not an interactive UI.

## Open risks

The original project text (shipped since the 2026-12-14 amendment) names the
`xlsx` and `docx` skill conventions and the `openpyxl` cached-value fallback.
Neither skill id is guaranteed to resolve in every project that receives this
variant; the text requires the agent to report an unavailable tool or an
unvalidated calculation rather than conceal it, which bounds the risk but does
not remove it. Re-validate if either skill id is introduced or renamed at L0/L1.

The original text also allows parallel research tracks where the platform
supports them; projects whose platform has no parallel dispatch run the same
tracks sequentially, and the method does not require parallel execution.

The original project's `tender-feasibility-review` is deprecated and names
`investment-feasibility-review` as its successor. Do not revive or promote it.
This design does not assume the source project has adopted the template fix.
