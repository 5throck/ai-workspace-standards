---
status: Accepted
date: 2026-12-09
author: architect
owner: PM
approval: design 2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage (U-006/U-007 rulings) and merge #2508 (fleet delivery integrity)
---

# ADR-0115: Delivery Integrity — A Claim Is Observable or It Is Not a Claim

## Context

The upgrade engine reported deliveries that a project did not receive, and a
fleet that was larger than it is. The proof landed across two change sets:

- **#2508** (`docs/designs/2026-12-09-fleet-delivery-integrity-design.md`)
  fixed four defects: a base-section seed that was written over by its own stale
  input, commonization that removed the section it had just been given, heading
  regexes that read `#` inside a fenced code block as a section boundary, and a
  fleet derivation that admitted a `.git`-less directory as a member.
- **This change set** (`docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage-design.md`,
  U-006 a/b/c and U-007 C) made the remaining surfaces truthful: block-level
  LOCAL-PATCH coverage, an in-sync JSON file that is visible in the decision
  log, provenance that includes baselines, a scoped `.gemini` verdict, and a
  composed-body canonical for extends-stub paths.

Each fix proves one invariant. Written as rules rather than as code changes,
they are what a future delivery surface must satisfy.

## Decision

Four invariants, each mechanically enforced or honestly reported:

1. **A delivery claim is true on disk, or the run fails.** A
   `BASE_SECTION_SEEDED` (and, by extension, every claimed delivery) is
   re-read from the final on-disk file after every content-mutating pass. A
   claimed-but-absent section records `CONFLICT` (ERROR) and exits non-zero
   through the existing severity gate (design F5). "Claimed but absent" can no
   longer ship. The truthfulness rows (`LOCAL_PATCH_COVERAGE`,
   `STUB_RESOLVED_IN_SYNC`, `STUB_RESOLVED_DRIFT`) apply the same principle at
   WARN/INFO: the log states what is true, and only ERROR blocks.

2. **`templates/common` top-level asset directories are delivered.**
   Common top-level dirs outside `KNOWN_TOP_DIRS` (`schemas/`, `decisions/`,
   `governance/`, `process/`) are enumerated by VARIANT ASSET DIRS and delivered
   with per-file claim filtering. A variant dir of the same name still wins.
   Twelve of sixteen projects previously never received `schemas/**` or the
   `_template/` seeds.

3. **A fleet member is an independent git checkout (`.git` DIRECTORY).**
   `.git` as a FILE is a reported worktree skip; no `.git` at all is a reported
   husk skip. Every rejected directory is surfaced (`fleet-list.ts` on stderr,
   `--json` `skipped[]`), never silently dropped and never admitted.

4. **Commonization never removes a template-authored section.** The
   `W2_REMOVE_THRESHOLD` is unchanged; ownership decides, not similarity. A
   variant template's base-region section is `KEEP (template-authored section)`
   at any overlap score. Commonization prunes project-authored duplication, never
   template-owned shape.

Plus three truthfulness rules from U-006/U-007:

- **Coverage is measured per block.** A LOCAL-PATCH marker covers the block it
  sits in or on the two lines immediately above; template-ahead content is a
  separate class and never counts against marker compliance.
- **Provenance is the union of writes and baselines.** An upstream delivery
  lookup reads `files[] ∪ baselines`, so an in-sync run does not erase a prior
  delivery's provenance.
- **A composed stub's body is canonical.** For extends-stub paths the composed
  body is the expected body; the log records in-sync vs drift, and the delivery
  verdict (`STUB_SKIP`) is unchanged.

## Consequences

**Positive.** A delivery claim is now falsifiable: a claim that does not hold
fails the run or is reported at the severity its consequence warrants. The fleet
count is honest, and every rejected directory is visible. Common-dir drift is
delivered instead of measured. A project's intentional divergence has an
attributable registration, and a composed agent body has a provable canonical.

**Negative / costs.** Block-level coverage adds a second pass over marker-carrying
files (bounded: marker-carrying files only). The `.git`-directory rule changes
fleet membership semantics for any tooling that assumed a directory without git
was a member; the two consumers (`fleet-list.ts`, `fleet-script-parity.ts`) were
updated together. The composed-body rows add decision-log volume (one INFO/WARN
per MERGE-owned stub per run), accepted as the price of provability.

**Supersession.** The F5 honesty check and the common-dir/`.git`/section-guard
invariants are additive to ADR-0073 (coverage classification, delivery by
default) and ADR-0085 (drift policy). This record does not change either;
it fixes places where their claims were not observable.

## Platform Impact

| Platform | Impact | Files Affected |
|----------|--------|----------------|
| Claude Code | None — the engine (`scripts/upgrade-project.ts`) is L0-only and runs from the workspace root; the CLAUDE.md instruction surface is unchanged | N/A |
| Antigravity (GEMINI.md) | None — same L0-only engine; the GEMINI.md instruction surface is unchanged. The `.gemini/settings.json` verdict scoping is an upgrade decision row, not a GEMINI.md rule | N/A |
| templates/common | Delivered engine libraries change: `scripts/lib/upgrade-policy.ts` v1.66.0 and the new `scripts/helpers/local-patch-coverage.ts` v1.0.0 are published L0→L1 byte-identically. `scripts/upgrade-project.ts`, `scripts/fleet-script-parity.ts` and `scripts/mcp-upstream-server.ts` stay L0-only (already L0) | `templates/common/scripts/lib/upgrade-policy.ts`, `templates/common/scripts/helpers/local-patch-coverage.ts` |

## References

- Merge #2508 (fleet delivery integrity): `docs/designs/2026-12-09-fleet-delivery-integrity-design.md`
- This change set: `docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage-design.md`
- Composed-body ruling: `docs/decisions/DEC-20261209-01.md`
- Upstream requests: `U-20261209-006` (a/b/c), `U-20261209-007` (C), `U-20261209-008`
- Related decisions: ADR-0073 (coverage classification), ADR-0085 (drift policy),
  ADR-0105 (protected paths — `scripts/upgrade-project.ts` is hold-for-human-merge)
