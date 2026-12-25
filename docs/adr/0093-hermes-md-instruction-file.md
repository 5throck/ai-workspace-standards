---
status: Accepted
date: 2026-09-27
author: PM
---

# ADR-0093: Hermes.md — a Hermes-Specific Behavioral Instruction File (Amends ADR-0088 D2)

## Context

ADR-0088 D2 (2026-09-25) rejected a `HERMES.md` instruction twin: Hermes' context chain is first-found-wins (`HERMES.md` → `AGENTS.md` → `CLAUDE.md` → `.cursorrules`, spike evidence F3), so a twin would shadow `AGENTS.md`, and a copy would fork the instruction SSOT. The same effort's Addendum 1 then found that Hermes caps context files at `context_file_max_chars` (default 20,000) and every `AGENTS.md` in the ecosystem exceeds it — so today Hermes sessions silently lose the governance body beyond the cap.

Requirement (user, 2026-09-27): create `Hermes.md` — an instruction file for the Hermes Agents platform — at L0, L1, and all 13 L2 variants, referencing `CLAUDE.md`/`GEMINI.md`/`CODEX.md`/`AGENTS.md`.

## Decision

1. **`Hermes.md` is a Hermes-specific behavioral instruction file, not an AGENTS.md copy** — it is the Hermes member of the `CLAUDE.md`/`GEMINI.md`/`CODEX.md` family: each platform reads its own file, and each is self-sufficient on behavioral essentials. This AMENDS ADR-0088 D2: the D2 anti-goal was a *copy-twin* that shadows AGENTS.md and forks the SSOT; a thin behavioral file in the sibling-family pattern avoids both (no registry content is duplicated — `AGENTS.md` is pointed at as the neutral SSOT registry).
2. **Hard size budget**: because Hermes loads exactly ONE context file, `Hermes.md` is kept under 19,000 characters at every layer (design margin below the 20,000 default cap). The truncation finding becomes the design constraint that justifies thin-plus-pointers.
3. **Family conventions apply in full**: one merge-managed `COMMON-HERMES` zone, English-only language-gate protection, governance-L1 propagation with the boundary-policy transform (Project Boundary Policy at L1/L2), MERGE-managed upgrade delivery on the `hermes`/`all` platform profiles, scaffold retention on the `hermes` profile, and L2 copies in all 13 variants.
4. **AGENTS.md pointer amended in one line**: the header note "Hermes Agent reads THIS file directly — no separate instruction file exists for it" is replaced by naming `Hermes.md (Hermes Agents)` alongside the sibling platform files; `AGENTS.md` remains the SSOT registry.

## Consequences

- **Positive**: Hermes sessions get a platform-owned instruction entry that fits the 20,000-char cap, carries the shared behavioral essentials, and routes everything else to `AGENTS.md` and the governance doc set; the five-platform instruction story is uniform (every surface has its own file).
- **Cost**: one more governance file in the propagation/gate/upgrade surface (delivery machinery wired once, then constant-driven); a sixth root `.md` file.
- **Neutral**: ADR-0088 D2's original decision record is preserved verbatim with a one-line amendment pointer; the AGENTS.md size-reduction effort (separate design) remains the remedy for AGENTS.md truncation itself.

## References

- Design: `docs/designs/2026-09-27-hermes-md-instruction-file-design.md` (background, requirements R1–R8, alternatives, verification)
- ADR-0088 (Hermes platform support — D2 as amended, F3 first-found-wins chain, Addendum 1 truncation finding), ADR-0077 (Codex twin delivery pattern), ADR-0035/ADR-0048 (AGENTS.md structure/SSOT)

## Amendment 1 (2026-09-27): COMMON-HERMES merge-pattern activation — existing-L2 delivery went live

Decision D3 specified "MERGE-managed upgrade delivery" for `Hermes.md`, but the initial
implementation (commit `1865ea0b`, same day) shipped the file only to L0/L1 and to NEW
scaffolds: `MANAGED_PATTERNS` in `scripts/lib/managed-block-merge.ts` had no
`COMMON-HERMES` entry, so the upgrade MERGE pass claimed the file
(`MERGE_MANAGED_FILES` already listed it, upgrade-policy v1.18.0) and then skipped every
existing project with `INFO: Template has no managed markers — skipping Hermes.md`.
Discovered during the 2026-09-27 post-v0.7.0 fleet upgrade of all 12 `Projects/co-*`
projects: none of them received the file.

Activated by managed-block-merge v1.2.0 → v1.3.0 (spec
`docs/designs/2026-09-27-hermes-merge-marker-design.md`, PR #1129): the `COMMON-HERMES`
pattern joins `MANAGED_PATTERNS` after its COMMON-CODEX twin (key-less zones, positional
path — engine code unchanged; the COMMON-CODEX precedent of T-20260924-010 D1 applied to
the Hermes family member). upgrade-project skill 1.5.2 documents the marker pair, and the
same-day fleet re-upgrade delivered `Hermes.md` to all 12 existing projects (12 per-project
PRs, all merged 2026-09-27). Scaffold semantics were verified correct independently:
new-project v1.31.0 keeps the file on the `hermes`/`all` profiles (the default), and the
new-project E2E Test 8 asserts `Hermes.md` present for platform=all.

## Amendment 2 (2026-09-28): the file is named `HERMES.md`, not `Hermes.md`

**Finding.** Hermes Agent discovers its project instruction file by exact name:
`agent/prompt_builder.py` `_find_hermes_md()` probes `.hermes.md` then `HERMES.md`
(hermes-agent `801a9022a74`, 2026-09-27). The mixed-case `Hermes.md` shipped by this ADR
was found only because macOS and Windows filesystems are case-insensitive. On
case-sensitive filesystems — Linux, including the co-workspace Docker runtime (ADR-0092)
— Hermes skipped the file and fell through to `AGENTS.md`, the exact truncation path
this ADR was written to avoid.

**Decision.** The instruction file is renamed to `HERMES.md` at L0, L1, and all 13 L2
variants, matching the discovery name and the `CLAUDE.md`/`GEMINI.md`/`CODEX.md` family
casing. Every live reference (scaffold, upgrade, propagation, audit, language gate,
parity and E2E tests, workspace-schema allowlist, skill docs) moves with it; historical
records (this ADR's earlier sections, CHANGELOG entries, memory logs, design docs) keep
the old name as written.

**Delivery.** upgrade-project v1.55.0 renames a project's legacy `Hermes.md` to
`HERMES.md` before the MERGE pass, through `git mv` when the file is tracked (git's
`core.ignorecase` otherwise keeps the old index case) and via a temporary name in both
paths so case-insensitive filesystems record the change.

**Scope note.** The rename touches L0 and `templates/` in one change, an explicit
exception to the CLAUDE.md §9 template-boundary rule: scripts, tests, and templates must
flip together or the scaffold E2E and parity tests fail in between.

**Related cleanup.** `.clauderules` and `.cursorrules` — stale output of
`scripts/generate-ide-rules.ts` last regenerated 2026-08-06, not read by Claude Code, and
not regenerated by any pipeline — are untracked and added to the L0 and
`templates/common` `.gitignore`.

## Amendment 3 (2026-12-25): a variant carries `HERMES.md` only for variant content

**Finding.** Common edits to `templates/common/HERMES.md` did not reach the variant
copies, because no propagation domain carried the `COMMON-HERMES` zone or the text
outside the zones, and no check compared the files. Upgrade prefers the variant file, so
a stale copy removed newer common text from projects. Of the 17 copies, 16 added nothing.

**Decision.** This replaces the "L2 copies in all 13 variants" part of D3.

- A variant carries `HERMES.md` only when it adds content, held in a `VARIANT-INJECT`
  block outside the `COMMON-HERMES` zone. Every other variant receives
  `templates/common/HERMES.md` at scaffold and upgrade. Today only `co-abap` has a copy
  (SAP safety and parallel dispatch), because Hermes loads one context file and cuts it
  at 20,000 characters, so the same rules in its `AGENTS.md` are not read by default.
- The `hermes-bootstrap` and `hermes-common` propagation domains keep that copy current.
  A new variant copy must be listed in both.
- `validate-templates` check `instruction-file-parity` fails a variant `CLAUDE.md`,
  `GEMINI.md` or `HERMES.md` that differs from common outside its `VARIANT-INJECT`
  blocks, or that has no block.

**Scope note.** The change touches `scripts/` and `templates/` together, an explicit
exception to the CLAUDE.md §9 template-boundary rule, as in Amendment 2: the propagation
map, the deleted copies and the surface validator depend on each other.

**Design.** `docs/designs/2026-12-25-variant-hermes-single-source-design.md`.

## Amendment 4 (2026-12-26): upgrades deliver the `COMMON-HERMES-BOOTSTRAP` zone

**Finding.** `templates/common/HERMES.md` holds the session bootstrap text in a
`COMMON-HERMES-BOOTSTRAP` zone, but the upgrade merge engine did not know that marker.
Existing projects without the zone never received the text.

**Decision.** `COMMON-HERMES-BOOTSTRAP` is a managed zone of the upgrade merge engine. A
project that has the zone gets it replaced in place. A project that does not gets it
directly under the title of its `HERMES.md`, not at the end of the file. This adds no
hook: the bootstrap stays an instruction that the agent follows.

**Design.** `docs/designs/2026-12-26-instruction-delivery-gaps-design.md`.

