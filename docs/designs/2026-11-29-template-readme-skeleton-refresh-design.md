---
schemaVersion: 1.0.0
spec-id: 2026-11-29-template-readme-skeleton-refresh
---

# Template README Skeleton Refresh Design

Spec id: `2026-11-29-template-readme-skeleton-refresh`
Date: 2026-11-29
Ticket: T-20261129-027 (fleet README refresh — template-side follow-up, owner-directed)

## 1. Overview and Objectives

The 2026-11-29 fleet refresh (T-20261129-027) rewrote all 15 standing project READMEs to
current capabilities (landed as open PRs in each project repo: co-abap #260, co-news #37,
co-safety #247, co-work #61 among others). Those refreshed READMEs embody an improved
README STRUCTURE that the template skeletons do not yet carry. This design reflects that
structure into the template skeletons so future scaffolds inherit it.

Objective: extend the variant README Standard from 7 to 11 required top-level sections,
update every template README surface (tree READMEs + the scaffold rendering templates),
and settle the frontmatter tracking ruling — with zero changes to standing project repos.

## 2. Derived Common Structure (evidence)

Read from the four refresh commits (`docs(readme): refresh to current capabilities
(T-20261129-027)` in each project repo). co-news and co-work follow the variant-template
shape directly; co-abap and co-safety are heavily project-customized but share the same
deep inventory. The common improved section inventory, in order:

| # | Section (EN) | Present in |
|---|--------------|------------|
| 1 | Overview | co-news, co-work, co-safety, co-abap |
| 2 | Quick Start | all four |
| 3 | Team Mission | co-news, co-work |
| 4 | Meet the AI Team (Agent / Role / Tier / Model table) | all four |
| 5 | Skills (registry pointer `skills/SKILLS.md` + highlights) | all four |
| 6 | **Automation and Scripts** (`bun scripts/<name>.ts`, `scripts/SCRIPTS.md` pointer, highlights: audit.ts, dev-sync.ts, test-runner.ts, verify-readme-sync.ts) | co-news, co-work, co-abap |
| 7 | **Testing and CI** (CI job table + local commands) | co-news, co-work, co-abap |
| 8 | **Documentation Map** (path → contents table) | all four (co-abap: "Core Documentation") |
| 9 | **What's New** (dated highlights) | co-news, co-work |
| 10 | How to Collaborate (PM Gateway / phases / commands) | co-work |
| 11 | Variant Type | co-work |

Sections 6–9 (bold) are the four sections the current template standard lacks. They are
fleet-generic (identical across projects except for variant highlight bullets), so the
template skeleton can ship them as static generic content.

## 3. Rulings

### (a) Frontmatter tracking — ADR-0013 ruling

ADR-0013 (2026-06-01, `docs/adr/0013-content-hash-removal.md`) removed
`content_hash: PLACEHOLDER` because the field was "designed but never implemented — the
field did nothing", and explicitly allowed re-adoption: "If hash-based sync automation is
adopted in the future, the field can be re-added at that time with a working
implementation."

That escape clause is now satisfied. `verify-readme-sync.ts` v1.5.0 (delivered via
`templates/common/scripts/`) is a working implementation: it recomputes the SHA-256 of the
README body, enforces `content_hash == translated_from_hash` (en↔ko parity), and
drift-checks the stored hash against the recomputed body hash. It actively audits
`templates/common` and `templates/co-*` at the workspace root (`REQUIRED_DIRS`).

**Ruling: the refreshed skeletons carry REAL recomputed hashes, not the PLACEHOLDER
sentinel and not field removal.**

- PLACEHOLDER sentinel: rejected — ADR-0013's own rationale was that a non-functional
  sentinel creates confusion; the fleet refresh normalized on real hashes (co-news,
  co-work, co-abap, co-safety all carry real values; only co-deck — untouched since
  scaffold — still carries the legacy sentinel).
- Field removal: rejected — `validate-templates.ts` Check 11 warns on missing
  `content_hash`/`translated_from_hash`, and dropping the fields would blind the working
  drift gate.
- Mechanics: `content_hash` = sha256 of the new EN body (frontmatter stripped, exact
  `computeContentHash()` algorithm); `translated_from_hash` in README_ko.md = the same EN
  body hash; `sync_version` retained per ADR-0013. This also fixes the three ko files
  currently missing `translated_from_hash` (`templates/common/README_ko.md`,
  `templates/co-price/README_ko.md`, `templates/co-utility/README_ko.md`).
- Consequence (accepted): future template README body edits must refresh the hashes
  (`bun scripts/verify-readme-sync.ts --update-hashes`) or the workspace-root parity gate
  fails. That enforcement is the point.

No new ADR is required: ADR-0013 pre-authorized this exact re-adoption path.

### (b) Placeholders preserved

`templates/common/README.md` keeps its `[Project Name]`-style bracket placeholders for all
project-authored content. Variant tree READMEs keep their variant identity blocks (H1,
status line, description, agent roster, Team Mission, Variant Type — all already template
data in those files); the four NEW sections are inserted as static fleet-generic skeleton
content with a placeholder line for variant-specific highlights.

### (c) Surfaces changed (19, not 17)

The task names 17 tree surfaces (`templates/common/README.md` + `README_ko.md` + 16
`templates/co-*/README.md`/`README_ko.md`). Two more surfaces are in scope because they —
not the tree READMEs — are what future scaffolds actually receive:

- `templates/common/docs/README.template.md` + `README_ko.template.md` — the structural
  SSOT rendered by `generate-variant.ts` at Phase A/B scaffold time ("The template IS the
  structural SSOT", variant-contract.md §README Standard). New scaffolds are rendered
  from these; skipping them would mean scaffolds do NOT inherit the improved structure.
- Relationship mirrored: variant tree READMEs remain variant-customized (not byte-copies
  of common), exactly as today.

Deliberately NOT changed: `scripts/helpers/generate-variant.ts` (the renderer). The four
new sections carry static generic content, so no new `{{FIELDS}}` are introduced and the
substitution map is untouched. Delivered (frozen) renderer copies inside standing project
repos therefore remain compatible — a project re-running its own delivered generator
keeps rendering its own delivered (old) template copy consistently. Adding renderer
fields would have required syncing 16 project repos, which is out of scope. Narrative
override for the new sections is deferred; projects hand-edit READMEs post-scaffold
(README is delivery-SKIP), which is the same mechanism the fleet refresh used.

### (d) Standing projects not touched

The delivery engine classifies `README.md`/`README_ko.md` as SKIP (project-authored vs
placeholder skeleton — the root cause recorded in T-20261129-027), so template README
changes reach new scaffolds only. The refreshed project READMEs already landed
project-side. This PR touches only the workspace root repository.

### (e) Validator implications

- `validate-templates.ts` Check **WS-08**: `EN_H2`/`KO_H2` required-section lists extend
  7 → 11 (and the "only the 7 standard top-level sections" message updates). WS-08
  graduated to hard FAIL on 2026-08-09; severity is retained — every variant template is
  brought into conformance in the same PR, so the gate stays green. WS-08 applies to
  `templates/co-*` only; `templates/common/README.md` is refreshed to model the same
  structure but is not WS-08-enforced.
- Check 11 (`checkReadmePresence`): unchanged — fields are kept, and the three missing
  `translated_from_hash` ko files are fixed, clearing its warnings.
- `verify-readme-sync.ts` workspace-root audit: satisfied by recomputed hashes (§3a).
- `readme-lifecycle-audit.ts`: deliberately skips `templates/` (per
  `docs/governance/LIFECYCLE_GOVERNANCE.md`) to avoid a second drifting header list — no
  change.
- Unit tests: no test pins the WS-08 section list, `buildReadmeSubstitutions`, or
  `verify-readme-sync` (grep-verified 2026-11-29).

## 4. New Standard Section Inventory (7 → 11)

Identical set in EN and KO, in this order (the authoritative EN↔KO header table with the
exact Korean spellings lives in `docs/governance/variant-contract.md` §README Standard —
kept there to honor the workspace English-only policy for official documents; this design
references rather than duplicates it):

| # | English (`README.md`) |
|---|-----------------------|
| 1 | `## Overview` |
| 2 | `## Quick Start` |
| 3 | `## Team Mission` |
| 4 | `## Meet the AI Team` |
| 5 | `## Skills` |
| 6 | `## Automation and Scripts` (new) |
| 7 | `## Testing and CI` (new) |
| 8 | `## Documentation Map` (new) |
| 9 | `## What's New` (new) |
| 10 | `## How to Collaborate` |
| 11 | `## Variant Type` |

KO header spellings follow the refreshed co-work `README_ko.md`. The template header
`## What's New` is exact (no date suffix); projects may date-suffix theirs
("What's New (2026-11)") — the exact-match constraint binds templates only. Placement of
the four new sections between *Skills* and *How to Collaborate* mirrors the refreshed
co-work/co-news ordering; *How to Collaborate* and *Variant Type* stay terminal.

## 5. Alternatives Considered

- **Keep the sentinel everywhere** (status quo for co-deck): rejected per §3a — the
  working gate exists; sentinels are ADR-0013's rejected confusion.
- **Renderer + new `{{FIELDS}}`** (e.g. `{{WHATS_NEW_BLOCK}}`): more expressive but
  forces syncing `generate-variant.ts` into 16 standing project repos (out of scope) or
  risks literal `{{...}}` text leaking into scaffolded READMEs from stale delivered
  renderers.
- **Tree READMEs only** (17 surfaces, skip the rendering templates): rejected — new
  scaffolds are rendered from `README.template.md`, so the improved structure would not
  actually reach scaffolds. This is the 17 → 19 surface delta vs the task brief.
- **Common README as byte-source for variants**: rejected — variants have always been
  variant-customized; mirroring that relationship preserves per-variant identity data
  that scaffolds legitimately ship.

## 6. Verification Plan

1. `bun scripts/validate-templates.ts` — 0 errors (WS-08 conforms on all 16 variants;
   Check 11 warnings cleared).
2. `bun scripts/verify-readme-sync.ts` — 0 errors at workspace root (all 17 template
   pairs hash-consistent).
3. `bun scripts/test-runner.ts unit` — full unit suite green.
4. Pre-commit hooks run ungated (no `--no-verify`): audit spec-check sees the registered
   spec; readme parity gate passes on staged READMEs.
5. CI on the PR green; merge after real CI.

## 7. Risks and Mitigations

- **Stale-hash drift on future template edits**: mitigated by the drift check itself
  (loud failure) plus `--update-hashes`; documented in the contract update.
- **Delivered old renderers vs new template**: impossible mismatch by construction —
  renderer and template are both frozen per delivery; workspace-side scaffold pairs are
  updated together in this PR.
- **co-deck-style legacy sentinels in standing projects**: untouched (project scope);
  they pass the gate as "tracking not active" and will normalize whenever those projects
  next refresh their READMEs.
