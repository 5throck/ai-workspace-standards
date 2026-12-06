# Project-Preserving Upgrade Dispositions

- **Spec ID:** `2026-12-05-project-preserving-upgrade-dispositions-design`
- **Status:** Implemented
- **Date:** 2026-12-05
- **Scope:** L0 upgrade engine and its delivery-manifest contract; feature implementation authorized, live fleet application separately gated
- **Related:** `docs/designs/2026-12-04-fleet-conflict-dispositions-design.md`; `T-20261203-002`, `T-20261203-004`–`T-20261203-008`; overwrite-protection decision `DEC-20261111-01`

## Summary

Add a narrowly scoped `keep-project` resolution for an explicitly reviewed, exact project-relative path. It leaves project bytes untouched, records that the project/template divergence was consciously retained, and does not advance or invent the normal delivery baseline. The acceptance is valid only while both the reviewed project bytes and effective template bytes remain unchanged; either-side change restores a blocking conflict.

The design is approved, and implementation of this feature is authorized. This does not authorize applying the feature to any live `Projects/co-*` checkout; live fleet upgrades remain separately gated. This design approval grants no keep disposition for any particular project or path.

## Context

The current engine defaults a project-evolved/template-changed conflict to `CONFLICT` (ERROR) and skips delivery. `--disposition adopt-template[=<glob>]` is the only persisted override: it delivers template content, records `ADOPT`, and writes a new baseline. The v2 `.claude/last-upgrade-delivery.json` manifest records delivered files, baselines, tombstones, and decision rows; tests cover v1/v2 compatibility, disposition grants, dry-run tombstones, marker loss, and core-script forks. There is no separate JSON schema for this manifest.

The confirmed current dry-run reports **7 conflict projects / 15 rows**: co-architect (2 scripts), co-deck (html-to-pdf), co-design (`tokens.json`), co-game (4 `bun.lock` files), co-newbiz (3 paths), co-safety (guide), and co-security (2 paths). Some targets are uncommitted. Existing approved designs identify some divergences as project-specific (including co-design tokens and co-security gates) and other paths as candidates to adopt. This inventory is evidence for the need for a third disposition, not authorization to choose it for any row.

## Requirements

1. A keep grant names one normalized, exact project-relative path. Reject globs, alternations, path traversal, absolute paths, duplicate/ambiguous paths, and paths outside the project. No bare “keep all” form.
2. The operator reviews a dry-run plan. Apply must match the exact reviewed project content and effective template content, plus the path, project/variant identity, resolved template source, and relevant baseline state. A mismatch fails closed before stash, manifest write, or any other mutation.
3. Keep the target bytes in place, not merely in a rollback stash. If the current stash/apply flow cannot preserve a dirty target byte-for-byte, refuse that keep before stashing; do not describe a stashed-away working copy as kept.
4. A keep is not a delivery: do not add the path to `files[]`, overwrite the path, create a baseline, or advance an existing baseline. Preserve any prior baseline unchanged; if none exists, keep it absent.
5. Persist accepted divergence separately from normal baselines. On later runs, the keep is effective only while both project and effective-template hashes still match the accepted hashes. A project edit or template change makes the keep stale and yields a blocking conflict until re-reviewed; it must never suppress a future conflict.
6. Preserve dry-run as zero-write, including no stash, lock, manifest, or generated-artifact writes. Dry-run and apply must use the same plan computation and emit the same planned disposition, hashes, and delivery/baseline effects.
7. Keep tombstone precedence, LOCAL-PATCH marker-loss/upstream guards, and core-script integrity guards unchanged. `keep-project` cannot create, clear, or override tombstones; cannot waive marker-loss or LOCAL-PATCH requirements; and cannot accept a `CORE_LOCKED`/core-script integrity violation.
8. Record a distinct accepted-divergence status. Never report the kept path as delivered, equal to template, or conflict-free. An accepted keep may cease to be an unresolved ERROR, but remains visible as a WARN in summaries and the generated PR decision section.

## Decision

### Review and CLI

Prefer hash-pinned CLI review over a proposal file or interactive confirm. The existing upgrader is a repeatable, non-interactive dry-run/apply CLI; a proposal file would violate dry-run zero-write, while an interactive prompt is unreliable in automation.

Illustrative UX (exact flag spelling is implementation detail):

```text
bun scripts/upgrade-project.ts <project> --dry-run --disposition keep-project=<exact-path>
bun scripts/upgrade-project.ts <project> --disposition keep-project=<exact-path> --keep-review=<review-hash>
```

Dry-run prints the exact path, project SHA-256, effective-template SHA-256, selected template source/version, prior-baseline identity, and a review hash over that canonical tuple. Apply recomputes the tuple from disk and accepts only a matching hash. The hash is a stale-review check, not an authorization credential; `--yes` cannot bypass it. Multiple paths require separate exact-path grants and review hashes. No glob or broad grant is supported.

### Persisted state and outcomes

Add an active `projectKeeps` map keyed by exact path, with: `status` (`accepted-divergence`), `acceptedAt`, `projectSha256`, `effectiveTemplateSha256`, `templateSource`, `templateVersion`, `reviewHash`, and the unchanged prior-baseline identity (or `null`). An optional `justificationRef` may point to a DEC, ticket, or registered design; do not persist free-form rationale or file contents.

Append a decision row with the exact path, policy/pass, `PROJECT_DIVERGENCE_ACCEPTED` verdict, `WARN` severity, both reviewed hashes, and explicit “not delivered; baseline unchanged” detail. A stale record produces `PROJECT_KEEP_STALE` / `CONFLICT` with `ERROR`; retain the accepted hashes for diagnosis rather than silently replacing them. Re-adoption through the existing `adopt-template` path may supersede an active keep only after its ordinary guards pass and records the normal `ADOPT`/new-baseline outcome.

Use manifest schema v3 because active keep state changes future classification; treating it as an ignorable v2 extension risks an older writer silently dropping that state. Read v1/v2 as having no active keeps, preserve their existing baselines/tombstones, and write v3 only when the new contract is active. Reject unsupported newer schemas. The implementation must update all manifest readers/writers together, including tombstone helpers, and retain tests for v1/v2 inputs. Do not run older upgrader versions against v3 keep manifests.

### Rollback

Keep itself makes no project-file change. Existing `--rollback` only restores the pre-upgrade stash; it does not reverse delivery-manifest writes. Provide an explicit, exact-path keep-revocation operation that removes active keep metadata, appends a `PROJECT_KEEP_REVOKED` audit row, and does not deliver or advance a baseline in that invocation. The ordinary conflict policy applies again on a subsequent run. Any other writes from the same upgrade remain subject to the existing stash and rollback contract.

## Platform Impact

No Claude Code, Antigravity, or UI surface change. Implementation would affect the L0 upgrade engine/policy, manifest consumers and their delivered copies, plus unit/integration tests. This design creates no project checkout or template changes.

## Acceptance criteria

- The design and registered spec are approved; this task changes no code, template, or project checkout.
- Tests reject broad/glob/traversal grants and prove exact-path isolation.
- Apply rejects changed project bytes, effective-template bytes/source, project identity, or baseline review state before any write or stash; a dirty target is either byte-preserved in place or refused before stash.
- Dry-run leaves the project tree, Git status, manifest, stash list, and generated artifacts unchanged while matching apply’s planned verdicts and baseline effects.
- Accepted keep leaves target bytes unchanged, excludes the path from `files[]`, preserves or omits its prior baseline exactly as before, and records the distinct WARN status and both hashes.
- A later change on either side makes the acceptance stale and produces an ERROR without delivering or advancing a baseline; unchanged accepted divergence remains visible on later runs.
- Tombstone, LOCAL-PATCH/marker-loss, and core-script integrity regressions remain blocked; a keep grant cannot change their outcomes.
- Migration tests cover v1/v2 manifests without keep state, v3 round-trip, and refusal of unsupported newer schema. Revocation is exact-path, audited, non-delivering, and does not erase historical decision rows.
- Existing `adopt-template` behavior and its glob semantics remain unchanged.

## Risks / Open questions

- Schema v3 requires a coordinated reader/writer rollout; older upgrader binaries cannot be trusted to preserve active keep state. Confirm all supported execution paths before enabling v3 writes.
- Dirty-target refusal is safest with the current stash-before-delivery architecture, but may require users to commit or manually preserve local work before applying. Do not weaken the byte-preservation requirement to improve convenience.
- Decide whether an explicit justification reference is mandatory at apply time. If required, use a constrained identifier, not free-form text.
- Accepted divergence is non-error for the current gate but remains a warning. Confirm that summaries and `/sync` reporting expose it without treating the project as template-equal.

## Interaction with existing designs, DEC, and tickets

This adds a third explicit outcome beside default conflict-skip and `adopt-template`; it does not weaken `DEC-20261111-01` overwrite protection or change tombstone ownership. The 2026-12-04 fleet disposition design and `T-20261203-002`, `T-20261203-004`–`-008` remain the per-path adjudication record: existing adopt/template-port decisions stay as written, and project-specific decisions may use keep only after an exact-path review. Do not convert the 15 current rows wholesale to keep, or infer adoption/keep from the fleet count.

The design is approved and feature implementation is authorized. Live fleet upgrades and any application to `Projects/co-*` remain separately gated and require explicit authorization; this approval grants no keep disposition for any project or path.
