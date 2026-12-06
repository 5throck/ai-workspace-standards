# Constitution-Tier Structural Accuracy — Ten Defects, One Correction Pass

- **Status**: Implemented
- **Date**: 2026-12-07
- **Author**: architect
- **Owner**: PM
- **Scope**: L0 governance text (`CONSTITUTION.md`, `docs/constitution/09-operations-workflow.md`, `templates/common/docs/context.md`) plus one governance ticket
- **Related**: ADR-0012 (VERSION_MANIFEST schema), ADR-0021 (platform settings parity), ADR-0097 (supported-surface registry), ADR-0105 (unified batch runner), ADR-0111 (Gemini CLI consumer retirement), DEC-20261104-02 (delete guard rulings)

## Context

An audit of 2026-11-01..2026-12-07 found that the constitution tier carries structural defects: tables and lists that were correct when written and then silently drifted from the code and the shipped tree. None of the defects was a rule dispute. Each one was a copy of a fact that lives somewhere authoritative, kept in a place nobody validates.

The recurring shape is the same in six of the ten findings: **a second copy of a machine-owned fact inside hand-maintained prose**. The enforcement matrix, the VERSION_MANIFEST schema block, the i18n translation-file layout and the pinned script version are all copies. The root folder list and the instruction-file lists are partial copies. The §9 numbering was a merge artifact. One finding is a live policy contradiction that needs a decision rather than an edit.

Two constraints shaped the pass:

1. **No gate may be weakened.** `scripts/audit.ts` fails any `templates/**/*.md` line that references `CONSTITUTION.md`, so every template-side edit stays reference-clean.
2. **Structure, not rules.** Where a rule is genuinely disputed (the protected-path/`memory/**` conflict) the pass files a ticket instead of choosing a side.

## Decision

### 1. §11.1 — replace the surface capability matrix with a registry pointer

`docs/workspace-schema.json` → `platform_surfaces.platforms` is the capability SSOT. It carries `hooks` / `skills` / `commands` / `agents` per platform, a `supported` flag, and a mandatory `evidence` string for every `supported: false` row, so an unsupported claim cannot be added without a reason. It also states its own enforcement boundary: the `agents` rows are machine-checked by the coverage guard in `scripts/sync-agent-mirrors.ts`; the other three rows are descriptive today.

The four-column matrix (Claude CLI, Claude Desktop, Gemini CLI, Antigravity) is deleted. §11.1 keeps the three-layer model (Hook / Prompt / Skill) with a mechanism-only table, states that the registry — not this document — answers "can surface X do Y", and records the family-keying caveat: the registry has eight *platform family* keys, while §11.0 lists eight *surfaces*; the desktop and CLI members of a family share the family row.

The hook-event mapping table gains Codex and Hermes, with `—` for an event the surface does not have. Codex has `SessionStart` and `UserPromptSubmit` only (that is all `.codex/hooks.json` carries); Hermes has no hook system at all (`platform_surfaces.platforms.hermes.hooks.supported: false`).

The section's stated owner was circular: `docs/designs/ecc-phase1-governance-design.md` names CONSTITUTION §11 as the place its content was consolidated, and §11 named the design as the full-detail owner. The intro now names ADR-0097, ADR-0021, ADR-0077, ADR-0088 and ADR-0093 as the owning decisions and marks the ECC design as a historical record.

The overclaim "the enforcement-layer rows for the two new surfaces have landed" is replaced with what the registry actually says for each surface: Codex is hooks-capable with a two-event lifecycle chain, Hermes is not hooks-capable at all.

**Trade-off**: a reader loses an at-a-glance capability table. That is the point — the at-a-glance table was wrong for four of eight surfaces and had no validator. The registry is one indirection away and cannot rot silently.

### 2. §11.2 — add the gate inventory

The constitution named exactly one gate (`gateguard-fact-force.ts`) while eight agent hooks are live. The inventory is a table of gate → what it blocks → where it is wired, covering `gateguard-fact-force`, `delete-guard`, `pm-dispatch-gate`, `agent-model-gate`, `orca-model-gate`, `codex-user-prompt-gate`, `pm-role-bootstrap` and `post-write-lifecycle-check`.

No new registry file was created. `scripts/SCRIPTS.md` already registers every script including `scripts/hooks/*` with version, layer and behaviour notes, and is the change-tracking home; the constitution gains the human-readable "what it blocks" view that SCRIPTS.md does not carry in one place. The `.githooks/` git-hook family is explicitly out of this inventory (§3 / ADR-0038 own it) so the two families do not get conflated.

### 3. §4 — one i18n layout, stated once

The section defined translation files as `locales/<lang-code>/` in the translation-zone list and as flat `locales/<lang-code>.json` in the i18n standard paragraph. The fleet ships flat JSON (`Projects/co-price/locales/{en,ko,ja,…}.json`; the `i18n-locale-config` skill states `locales/<lang-code>.json`).

Resolution: the *translation-file* form is flat JSON. The *directory* form is retained only where it is real — translated-document trees such as a co-architect project's `locales/ko/research/*.md` — and it is now covered by the general `<lang-code>/` directory rule instead of being mislabelled as a translation file. The language-gate sentence now describes what the gate does: markdown under a locale directory is out of scan scope, and flat locale JSON never enters a markdown scan at all. The same wording is applied to the `COMMON-CONSTITUTION` zone in §10 and its delivered copy in `templates/common/docs/context.md`, because that zone is the propagation source for the context.md text.

**Note vs the audit description**: the audit described the shipped reality as flat-only. It is flat for translation files, but two projects also ship `locales/<lang-code>/` trees of translated markdown. Deleting the directory form outright would have made shipped content policy-violating, so the pass keeps the directory as a documentation zone and fixes the mislabelling instead.

### 4. §1 / §7 / §7.5 — the eight-surface folder and instruction lists

§1 listed nine folders and omitted `.agents/`, `.codex/` and `.hermes/`; it now names every platform directory by family, plus the shared `.agents/` mirror. `services/` is stated explicitly as an L0-only component that is never copied into `templates/` and never delivered to a project.

§7 listed only `CLAUDE.md`/`GEMINI.md` as generated instruction files. It now names the set the selected platform profile ships (`CLAUDE.md`, `GEMINI.md`, `CODEX.md`, `HERMES.md`) and records that `--platform` narrows the set and prunes owned paths (ADR-0100) while `AGENTS.md`, `skills/` and `.agents/` belong to no profile.

§7.5's non-propagation list and session-start sentence gain `CODEX.md` and `HERMES.md`. The §10 term "Platform Documentation Parity" is corrected in the same spirit: `scripts/validate-templates.ts` already checks the instruction twins (VA-05 per-twin, VA-06 cross-twin, plus the HERMES/CODEX trail-parity check), not just CLAUDE↔GEMINI.

### 5. §6.6 — delete the pasted VERSION_MANIFEST schema

The section carried a 129-line pasted schema whose enumerations had already drifted: its command sources omitted `.codex/prompts/` (the ADR-0077 D4 mapping), and its parity heading was "Claude ↔ Gemini" while the generator reports Claude / Gemini / Antigravity / Codex. It is replaced with a pointer to `docs/VERSION_MANIFEST.md` and ADR-0012 plus three invariants: the manifest is generated, platform parity is a registry property, and schema changes are ADR-governed.

### 6. §10 — remove the pinned script version

"Used by `upgrade-project.ts` (v1.22.0+)" was stale against a shipped `@version 1.135.0`. Version pins inside governance prose rot on every release with nothing to catch them; the text now points at `scripts/SCRIPTS.md` as the version home. The adjacent `upgrade-policy v1.21.0` pin is corrected the same way.

### 7. §9 — make the operations chapter numbering self-consistent

`docs/constitution/09-operations-workflow.md` had two `#### 9.8` sections (Projects End-of-Life Policy and Nightly Unified Batch Runner) and `9.9` (Test Baseline and Fleet CI) physically before `9.6` (Escalation Procedures). ADR-0089 D3, ADR-0105 D7, ADR-0082, ADR-0071 and three design docs all cite "§9.8" and meant the cadence section.

Decision: keep every cited number stable and move sections instead of renumbering them.

- §9.8 = Nightly Unified Batch Runner (Local Runner) — the number every citation means.
- §9.9 = Test Baseline and Fleet CI; §9.10 = Security-sensitive ticket content — both unchanged.
- Projects End-of-Life Policy becomes §9.11 and moves after §9.10.

Sections now read in numeric order 9.1 → 9.11. The move is text-preserving: a sorted-line comparison against the previous blob shows only the heading rename and one blank line. No rule text changed.

**Citation audit**: every in-repo `§9.8` citation resolves to the cadence section before and after the change, so no citation text needed editing. No in-repo citation pointed at Projects End-of-Life Policy. Anchor links (`#910-…`, `#97-…`, `#91-…`) are unaffected because those headings keep their numbers and titles.

### 8. §11.0 — align the Gemini CLI note with ADR-0111

"remains supported … while its settings files ship" implies a planned removal. ADR-0111 Decision 2 keeps every Gemini asset and Decision 3 says stopping delivery and deleting are deferred, not planned. The note now says exactly that and cites both decisions. The mirror sentence in `templates/common/docs/context.md` is aligned in the same pass (footer 2.22).

### 9. One governance ticket, no file policy change

`T-20261207-003` (normal, `kind: manual`) records the structural conflict: `/sync` step 2 always appends a `memory/**` block, `docs/protected-paths.json` marks `memory/**` hold-for-human-merge, and `scripts/merge-gate.ts` implements no protected-path logic at all. Taken literally every PR the runner produces is held forever, contradicting ADR-0105's premise that the runner merges nightly.

The ticket records three candidate resolutions — exempt the auto-appended session block; narrow `memory/**` to the content the rule really guards; declare memory writes ambient and keep the floor for the rest — and states that the choice is a governance decision needing an ADR amendment. `docs/protected-paths.json` and `scripts/merge-gate.ts` are untouched: both are protected paths themselves, and filing is not deciding.

## Files to change

| File | Action | Description |
|------|--------|-------------|
| `CONSTITUTION.md` | modify | §1 folder list and `services/`; §4 i18n zones and gate description; §6.6 reduction; §7 / §7.5 / §10 surface coverage; §10 version pins; §11 intro ownership, §11.0 Gemini note, §11.1 matrix replacement, §11.2 gate inventory |
| `docs/constitution/09-operations-workflow.md` | modify | Reorder 9.5–9.11 into numeric order; rename Projects End-of-Life Policy 9.8 → 9.11 |
| `templates/common/docs/context.md` | modify | Gemini CLI note aligned with ADR-0111; Korean plain-language zone i18n layout; footer 2.22 |
| `tickets/governance/T-20261207-003.yaml` | create | Protected-path / `memory/**` structural conflict with three candidate resolutions |
| `docs/designs/2026-12-07-constitution-tier-accuracy-design.md` | create | This record |

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — no hook, agent, command or settings change. `CONSTITUTION.md` is the L0 instruction surface and is read by every session | `CONSTITUTION.md` |
| Antigravity (GEMINI.md) | None — `GEMINI.md` is unchanged; the §11.1 corrections describe capability that the registry already declared | N/A |
| templates/common | Delivery required — the delivered `docs/context.md` carries the Gemini CLI note and the Korean plain-language zone, so both edits are mirrored into the L1 copy and the version footer is bumped for upgrade delivery | `templates/common/docs/context.md` |

The Codex and Hermes instruction twins are not touched; the pass only corrects prose in L0 governance text that describes them.

## Acceptance criteria

- [x] §11.1 contains no per-surface capability matrix and states the registry is authoritative.
- [x] Hook-event table covers Claude, Gemini, Codex and Hermes with explicit absence markers.
- [x] §11.2 inventories all eight live agent hooks with what each blocks and where it is wired.
- [x] §4 has one translation-file layout (flat JSON) and the directory form described as documentation.
- [x] §1, §7, §7.5 and the §10 parity term name every shipped instruction file; `services/` is stated as L0-only.
- [x] §6.6 is a pointer plus invariants, with no schema copy.
- [x] No pinned script version remains in the touched governance text.
- [x] §9 has exactly one section per number, in numeric order; no rule text changed.
- [x] §11.0's Gemini CLI note matches ADR-0111 Decisions 2–3.
- [x] One governance ticket filed; `docs/protected-paths.json` and `scripts/merge-gate.ts` unchanged.
- [x] `bun scripts/audit.ts`, `bun scripts/verify-adr-governance.ts --strict`, `bun scripts/typecheck.ts`, `bun scripts/validate-templates.ts` all pass.
- [x] No `templates/**/*.md` line references `CONSTITUTION.md`.

## Open questions

- The protected-path resolution stays open by design (`T-20261207-003`); this pass does not pre-empt it.
- `templates/common/docs/context.md` still carries its own "Hook Support by Platform" table (four rows, Claude/Gemini only). It is the same class of drift and should follow §11.1 into a registry pointer on the next context.md revision; it is not part of this pass to keep the delivered-copy diff reviewable.
