# Context Documents Describe the Current State Only

- **Spec ID:** `2026-12-14-context-current-state-rule-design`
- **Status:** Implemented
- **Date:** 2026-12-14
- **Scope:** L0 + L1 + L2 — `docs/governance/variant-contract.md` (§Context Current-State Rule); `templates/common/docs/context.md` and 16 `templates/co-*/docs/*.context.md` (content + footer); `templates/common/docs/variant.context.template.md` (footer); `scripts/helpers/context-current-state.ts` (v1.0.0, L0+L1); `scripts/promote-context-section.ts` (v1.2.0, L0+L1); `scripts/validate-templates.ts` (v1.96.0, check CN-01, L0+L1); `scripts/audit.ts` (v2.81.0, project arm, L0); `tests/unit/context-current-state.test.ts` (L0). No agent, skill or command surface changes.
- **Related:** ADR-0050 Part 3 (context commonization); `docs/governance/variant-contract.md` §Context Current-State Rule; `docs/designs/2026-11-12-unified-batch-runner-design.md` (memory and history ownership); `scripts/promote-context-section.ts`; `scripts/validate-templates.ts` check CV-02; `scripts/audit.ts`.

## Summary

`<variant>.context.md` files and `templates/common/docs/context.md` had turned into a second
changelog. Bodies carried `Implementation status (YYYY-MM-DD)`, `Wave N`, `post-Wave` and
`YYYY-MM-DD wave` items, and footers had grown into multi-line version histories
(`version: X.Y — …; previous: …`). Both duplicate what `memory/YYYY-MM-DD.md` and
`CHANGELOG.md` already record, and both make the document harder to use: a reader cannot
tell which statements describe today from which describe a past release.

This design fixes the document contract: a context document describes the **current state
only**. History has exactly two homes, and the only version marker left in a context file is
a single-line footer. A WARN-first check (`context-current-state`) holds the rule in the
template tree and across the project fleet.

## Problem

1. **Two kinds of history accumulated in current-state documents.**
   - *Body items:* wave/phase/milestone sections and dated status logs. A body could read as
     a timeline of upgrades rather than a description of the current stack, agents, skills,
     scripts, workflow and domain rules.
   - *Footers:* the version-marker convention had no shape rule, so it absorbed a changelog.
     Live examples before the cleanup:
     `*co-abap.context.md version: 1.2 — Data Access Rules DA-1..DA-8 restored verbatim
     from git history (added 2026-10-10 at v1.1; dropped from the delivered copy by the
     0.18.0 upgrade wave; restored 2026-11-12); migrated 2026-08-15*` and
     `*co-architect.context.md version: 2.2 — added "Agent bindings — automation-engineer"
     (…); previous: 2.1 — updated to current 6-team structure (…)*`.
2. **The history is duplicated.** Session detail belongs to `memory/YYYY-MM-DD.md`, and
   user-visible releases belong to `CHANGELOG.md` (the ownership split recorded in the
   unified batch-runner design). A context doc repeating that history is a second copy that
   drifts from both sources.
3. **Chronology hides current state.** Entries are appended, never removed, so the document
   grows without bound and the current sentence about any subject is the last entry, not the
   section body. Readers — human and agent — must reconstruct "now" from a log.
4. **The drift is mechanical, not accidental.** `scripts/promote-context-section.ts` wrote
   the multi-version footer form, and nothing validated the body or the footer shape.
   `validate-templates.ts` check CV-02 compares context versions across templates, so the
   footer had to stay — but no rule said what it may contain.

## Decision

**A context document (`docs/<variant>.context.md`, and the common `docs/context.md`)
describes the current state only.**

1. **No timeline in the body.** No wave, phase, milestone or sprint sections or list items.
   No dated implementation-status logs. When something changes, rewrite the current-state
   sentence in the relevant subject section — never append a dated entry.
2. **One version marker, one line.** The only version marker is the footer
   `*<variant>.context.md version: X.Y*` (common: `*context.md version: X.Y*`). No
   `— description`, no `previous:` chain, no dated change text.
3. **History has two homes.** `memory/YYYY-MM-DD.md` holds session-by-session detail;
   `CHANGELOG.md` holds user-visible releases. ADR, ticket and design references may justify
   a current-state statement, but they are not chronology.
4. **Enforced WARN-first, in two places.** A new `context-current-state` check:
   - `validate-templates.ts` check **CN-01** for the template tree
     (`templates/common/docs/context.md`, every `templates/co-*/docs/*.context.md`);
   - an `audit.ts` project arm for the fleet (`Projects/*/docs/*.context.md`).
   Both reuse the same pure helper, so the rule has one derivation. Neither can FAIL: the
   arm reports WARN and points at `memory/YYYY-MM-DD.md` / `CHANGELOG.md`.

WARN-first is deliberate. The fleet's project-owned context docs carry their own history
until each project's next upgrade or review; a hard block would have failed those projects on
day one for content this change did not touch.

### Implemented change set

| Component | Change |
|-----------|--------|
| `docs/governance/variant-contract.md` | New **§Context Current-State Rule** — the normative guideline (current-state prose, no timeline items, rewrite in place, two history homes, single-line footer, enforcement pointer). |
| `templates/common/docs/context.md` and 16 `templates/co-*/docs/*.context.md` | Body history removed; current-state statements rewritten in place. Footer collapsed to the single-line form. Common `2.30 → 2.31`; each changed variant footer bumped `Y+1` (17 files total). |
| `scripts/helpers/context-current-state.ts` | **v1.0.0** — pure detection and footer parse/bump. Exports `CONTEXT_HISTORY_PATTERNS`, `findContextHistoryFindings`, `parseContextVersionFooter`, `bumpContextFooterVersion`. |
| `scripts/promote-context-section.ts` | **v1.2.0** — emits the single-line footer form. The parser still accepts the legacy form, so an existing footer migrates on the next promote. |
| `scripts/validate-templates.ts` | **v1.96.0** — check **CN-01** `context-current-state` over the template tree. WARN only. |
| `scripts/audit.ts` | **v2.81.0** — project arm beside `checkProjectDocMarkerDrift`, scanning fleet contexts via `listFleetProjects()`. WARN only, never FAIL. |
| `templates/common/docs/variant.context.template.md` | Footer uses `*{{VARIANT_NAME}}.context.md version: {{VERSION}}*` — the scaffolded file starts in the new form. |
| `tests/unit/context-current-state.test.ts` | 18 cases: detection positives, current-state prose negatives (including `wave systems`), finding message/line numbers, footer parse and bump for both forms. |

## Alternatives Considered

| Option | Verdict |
|--------|---------|
| Keep the footer as a changelog | Rejected. It duplicates `CHANGELOG.md`, produces CV-02 noise (a same-version content change with a hand-edited history footer is indistinguishable from a real edit), and it buries the current version in prose. |
| Rely on review without a validator | Rejected. The drift already exists across the template tree and the fleet; an unenforced convention is what produced it. The rule needs a mechanical detection path. |
| Remove the footer entirely | Rejected. `upgrade-project.ts` and `validate-templates.ts` check CV-02 compare the context version across template and project to decide whether content may overwrite; removing the marker would break that comparison. |
| Enforce the body rule with a hard FAIL from day one | Rejected for this change set. Project-owned context files carry their own history until each project is upgraded or reviewed; a hard block would break unrelated syncs for content this change does not own. WARN-first, with a named follow-up to tighten once the fleet converges. |
| A second, separate detector in `audit.ts` | Rejected. Two derivations drift. Both arms import `helpers/context-current-state.ts` v1.0.0, so template and fleet results are identical for identical content. |

## Interfaces / Behavior

### Detection contract

`findContextHistoryFindings(content, fileLabel)` is a pure function returning human-readable
`[WARN] <file>:<line> …` strings. It never reads the filesystem and never throws on missing
footers. Each body pattern requires a number or a date, so ordinary prose does not match:

| Label | Pattern (source) |
|-------|------------------|
| dated implementation log | `/Implementation status\s*\([^)\n]*\)?/i` |
| wave-numbered history marker | `/\b[Ww]ave\s+\d+(?:\.\d+)*/` |
| post-Wave history marker | `/\bpost-[Ww]ave\b/i` |
| dated wave marker | `/\b\d{4}-\d{2}-\d{2}\s+[Ww]ave\b/` |
| footer with `previous:` chain | matched on the footer line |
| footer with `— description` | matched on the footer line |

Deliberately **not** flagged: the domain phrase `wave systems` (no digit), and any prose
containing "wave" without a number. A document that never mentions history and carries no
footer produces zero findings.

### Footer contract

```text
*<variant>.context.md version: X.Y*      # variant
*context.md version: X.Y*                # common
```

- Footer regex: `^\s*\*([^*\n]*?\bcontext\.md) version:\s*(\d+)\.(\d+)([^*\n]*)\*\s*$`
  — the trailing capture is inspected: non-empty means a legacy description or chain.
- `parseContextVersionFooter` reads both the current form and the legacy form, recording
  whether the legacy line carried history.
- `bumpContextFooterVersion` increments the minor version and rewrites the line in the
  single-line current-state form, preserving the file name and the line's indentation/EOL.
  The legacy form therefore migrates rather than persisting.

### Enforcement points

- **CN-01 (`validate-templates.ts` v1.96.0):** targets `templates/common/docs/context.md`
  plus every `templates/co-*/docs/*.context.md`, skipping transient test fixtures. The helper
  emits complete WARN strings; the check strips the helper prefix and calls `warn(...)` with
  the variant and check id, so the JSON report carries `context-current-state`. On zero
  findings it passes with the number of scanned files.
- **Project arm (`audit.ts` v2.81.0):** runs immediately after `checkProjectDocMarkerDrift`.
  Fleet membership comes from `lib/fleet.ts listFleetProjects()` (linked worktrees and
  `.git`-less husk directories are excluded by the membership SSOT). `Projects/` is
  gitignored, so L1/L3 copies self-skip. Findings are `Warn(...)` only; the arm cannot FAIL.
  A missing `Projects/` prints a skip notice.
- **Promotion (`promote-context-section.ts` v1.2.0):** when it bumps a context version, it
  writes the single-line footer. The pure parse/bump lives in the helper so it is testable
  without the CLI (which parses argv and writes files at import time).

### Non-goals

- No rewrite of project-owned context content under `Projects/`; those are cleaned by each
  project's upgrade or review.
- No change to CV-02's comparison semantics, and no change to `upgrade-project.ts`.
- No hard FAIL, and no roll-up into a blocking gate in this change set.

## Acceptance Criteria

| ID | Criterion (testable) | Verification |
|----|----------------------|--------------|
| AC-1 | Every clean template and common context file contains zero history markers from the detection table. | Run CN-01 in `validate-templates.ts` → zero `context-current-state` WARNs. |
| AC-2 | Every context footer matches the single-line regex, carries no `previous:` chain and no `—` description, and the version advanced for each file whose content changed (common 2.31; variants `Y+1`). | Inspect the 17 footers; CN-01 reports no footer finding; git diff shows the version advance. |
| AC-3 | The validator WARNs on `Implementation status (`, `Wave <digit>` (e.g. `Wave 5.10`), `post-Wave`, `YYYY-MM-DD wave`, and a legacy footer (chain or description). | `tests/unit/context-current-state.test.ts` detection cases. |
| AC-4 | The validator does **not** flag the domain phrase `wave systems`, number-free "wave" prose, a clean current-state paragraph, or the new single-line footer. | Same test file, negative cases. |
| AC-5 | Findings name the file, give the offending line number, and carry the memory/CHANGELOG fix hint. | Same test file, message and line-number cases. |
| AC-6 | The footer parser accepts both forms; the bump rewrites the legacy form into the single-line form and advances the minor version, preserving the file name. | Same test file, parse/bump cases (6). |
| AC-7 | `promote-context-section.ts` emits the single-line footer and still parses legacy footers. | Code review of v1.2.0 + AC-6 bump cases. |
| AC-8 | The `audit.ts` project arm scans fleet `Projects/*/docs/*.context.md` and reports WARN only — never FAIL — and skips cleanly when `Projects/` is absent. | Run `bun scripts/audit.ts` on the workspace; confirm WARN lines and no FAIL from this arm. |
| AC-9 | `templates/common/docs/variant.context.template.md` emits the single-line footer with the scaffolded variant name. | Read the template footer. |
| AC-10 | Suites green: `tests/unit/context-current-state.test.ts` (18 cases), `bun scripts/typecheck.ts`, `bun scripts/verify-scripts.ts --verify`, `bun scripts/validate-templates.ts`, `bun scripts/audit.ts`. | Run each command; all pass with no new errors. |

## Risks

- **Fleet residue.** `Projects/*/docs/*.context.md` still carry project-owned wave/status
  history until each project's next upgrade or review. The audit arm surfaces them as WARN;
  it does not rewrite them. Until then, fleet output is noisy by design and the finding count
  is not a regression signal.
- **WARN-first means no hard block.** A writer can still append a `Wave N` item and merge;
  the only consequence is a WARN. Drift can return if reviewers ignore the check. The
  mitigation is the guideline in `variant-contract.md` plus a follow-up decision to tighten
  after fleet convergence.
- **Legacy footers survive until a promote.** The parser accepts the old form so no existing
  footer breaks, but a template whose footer is never promoted keeps its legacy chain until
  the next edit. CN-01 flags it, so it is visible rather than silent.
- **Footer integrity.** CV-02 and `upgrade-project.ts` depend on the footer's presence and
  version value. A hand-deleted footer is a WARN, not a FAIL, so it can reach a project; the
  comparison then falls back to its existing missing-footer behaviour.
- **Pattern scope.** The six patterns cover the observed history shapes (dated status log,
  numbered wave, post-Wave, dated wave, two footer histories). A novel phrasing — for
  example "in the 0.18.0 upgrade wave" — is not matched unless it carries a date or a
  numbered wave; the guideline covers it even when the check does not.
- **Writer discipline.** Future writers must follow the variant-contract rule; the rule is
  only as strong as review plus the WARN. The check is the safety net, not the authority.

## References

1. ADR-0050 Part 3 — `docs/context.md` is the SSOT for content shared by all variants; the
   context-commonization review. `docs/adr/0050-variant-script-inheritance-and-golden-reference-ssot.md`.
2. `docs/governance/variant-contract.md` §Context Current-State Rule — the normative
   guideline.
3. `docs/designs/2026-11-12-unified-batch-runner-design.md` — memory and history ownership
   (`memory/YYYY-MM-DD.md` session detail; `CHANGELOG.md` releases).
4. `scripts/promote-context-section.ts` (v1.2.0) — footer emission and legacy migration.
5. `scripts/validate-templates.ts` (v1.96.0, check CN-01) and `scripts/audit.ts` (v2.81.0,
   project arm) — the two enforcement points, sharing
   `scripts/helpers/context-current-state.ts` v1.0.0.
6. `tests/unit/context-current-state.test.ts` — 18 cases covering detection, negatives and
   footer parse/bump.
