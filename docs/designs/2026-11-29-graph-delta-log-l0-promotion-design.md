# Design: promote the graph-delta-log invocation to the root dev-sync pipeline (U-20261129-005)

- **Status**: implemented (docs/graph-deltas/ populated; dev-sync cites this design; registry flip 2026-11-30) 2026-11-29 (owner ruling on U-20261129-005: L0 promotion; the Design Gate is jointly satisfied by the pre-existing approved upstream design — co-safety `docs/designs/2026-10-31-graph-delta-log-wiring-design.md`, lifecycle approved 2026-10-31, implemented 2026-10-31 as step 4.64 (PR #226), evicted 2026-11-19 by adjudication T-20261119-003 — plus today's owner ruling recorded on the ticket).
- **Date**: 2026-11-29
- **Provenance**: the invocation contract proven by co-safety's `Projects/co-safety/docs/designs/2026-10-31-graph-delta-log-wiring-design.md` (spec id `2026-10-31-graph-delta-log-wiring`, registered in the co-safety project registry, not root). That design ran in production for ~3 weeks before the template 0.30.0 wave correctly evicted the project-local wiring (core-script standardization: variant content inside a delivered core script is not a sustainable L3 state). This promotion re-homes the exact proven step at L0, where delivery makes it inherited rather than variant-owned.
- **Upstream ticket**: U-20261129-005 (from co-safety, L1, flagged needs_human_review — resolved by this landing).
- **ADR of record**: `docs/adr/0084-actor-model-evidence-backporting-graph-delta-log.md` Decision 7 ("on every /sync, but written only when the diff is non-empty").
- **Design of record (trigger semantics)**: `docs/designs/2026-09-19-actor-model-and-evidence-backport-design.md` §5.3/§5.5.

## Verified problem

- Root `scripts/dev-sync.ts` (v1.55.0): `grep -c graph-delta-log` = **0** — the generator is never invoked at the workspace root.
- `scripts/graph-delta-log.ts` v1.1.0 IS delivered fleet-wide (root, templates, variants) and is correct — but **nothing invokes it anywhere** (verified: root dev-sync, delivered common-template dev-sync, and the co-* project copies all lack the call since the 2026-11-19 eviction).
- Channel state (verified on the clean tree, 2026-11-29): the workspace-root `docs/graph-deltas/` holds exactly two tracked records, both dated 2026-09-19 (commit b9191a07, scopes `common` and `co-hr` — the actor-model design-validation era). No record since; co-safety's project channel dir does not exist at all (upstream repro). A clean-tree generator probe exits 0, writes nothing, and leaves the tree untouched — the empty-diff no-op contract holds, so the absence of records is invocation absence, not generator failure.
- Consequence: the delta channel has been dead fleet-wide since the last root-era record (2026-09-19) — the ADR-0084 Decision 7 requirement (delta written on every sync when the committed-vs-derived graph diff is non-empty) is unmet at every layer, and the native M2/M4 Graph Delta Log verification (>= 90-day accumulated span) is structurally unreachable — the evidence clock cannot restart. This is the exact defect co-safety's T-20261030-007 fixed at L3 and the 2026-11-19 standardization wave then re-broke by removing the only invocation.

## Why L0 promotion (owner ruling 2026-11-29)

Two compliant homes existed per the eviction adjudication (T-20261119-003): (a) a template-step promotion — the invocation lands in the delivered core `scripts/dev-sync.ts` so every consumer inherits it; (b) a variant-owned pluggable hook per `variant.json` script_manifest. The owner ruled **L0 promotion**: the channel is fleet doctrine (ADR-0084 Decision 7 binds every layer), the generator is already a delivered core script, and a per-variant hook would re-fragment N copies of one contract. Promoting to the root dev-sync puts the step in the file every variant receives via the upgrade wave, healing co-safety's eviction at the proper layer (L0 delivery, not a local re-patch that the next standardization pass would evict again).

## Wiring spec (D1) — step 4.64, mirroring the proven co-safety semantics

New **step 4.64** in root `scripts/dev-sync.ts`, between step 4.63 (skill registry sync) and the 4.65 Skill Graph Gate — the same slot the proven co-safety implementation occupied (root numbering has 4.64 free; 4.65 was never renumbered).

**Placement invariant (from the proven design, re-verified against the current generator)**: `graph-delta-log.ts` diffs the **on-disk** `docs/skill-graph.json` against `buildGraph()` re-derived from the current tree. Step 4.65 regenerates that file from the current tree before the commit and fails fatal — so at any point after 4.65 the on-disk file, HEAD, and a fresh build are identical and the diff is empty forever. The only window where the designed diff (committed vs. derived) can be non-empty is **before 4.65's generate overwrites the file**. ADR-0084 Decision 7 fixes the trigger, not the step number; honoring it requires the pre-generate window. The record written at 4.64 is staged by step 6.5 as pipeline output and lands in the same commit as the graph change it describes.

Contract (verbatim semantics from the proven co-safety step):

- **Guard**: `fs.existsSync("scripts/graph-delta-log.ts")` — the same guarded-invocation pattern as step 4.65; skips cleanly where the script is absent (fresh scaffolds).
- **Scope derivation**: `variant.json` → `name`, falling back to `common` when the file is absent or unreadable. At the workspace root `variant.json` does not exist, so the scope is `common` — which is exactly the generator's documented root default ("default: 'common' at workspace root"). Inside a variant checkout the same delivered code derives the variant name, so the scope is never hardcoded and one wiring serves both layers.
- **Invocation**: `bun scripts/graph-delta-log.ts --scope ${deltaScope}` with `.nothrow()`. No generator changes are needed — v1.1.0's CLI (`--root`, `--scope`), exit contract (always exits 0; every failure mode is a WARN on stderr), and output path (`docs/graph-deltas/<YYYY>/<YYYY-MM-DD>-<commit-short>-<scope>.json`) already support this call. No incremental/full mode flag is required: the generator is inherently incremental-by-diff (an empty diff writes nothing; a non-empty diff writes one record) — the mode the pipeline needs.
- **Failure tolerance (advisory)**: the channel must never block sync. The generator itself never exits non-zero on any failure mode (loads, diffs, persists — all WARN-and-exit-0); belt-and-braces, a non-zero exit at the wiring layer (script crash) logs a WARN and continues — never `process.exit`, never fatal in any context. This is deliberately WEAKER than neighboring steps: 4.63 is fatal-in-L0 on crash and 4.65 is fatal on drift, because those steps produce artifacts the commit depends on; 4.64 only produces an evidence record, and a missed record is a gap in evidence, not a broken build.
- **Idempotence / output behavior**: handled generator-side (proven in co-safety's landing, re-confirmed in v1.1.0 source): record filename is `<date>-<commit-short>-<scope>.json`; a same-HEAD re-run overwrites the same file rather than duplicating; an empty diff writes nothing; a failed persist is a WARN (no partial state). Running the pipeline twice cannot double-append.
- **Output location**: each layer writes under its own repo root — root writes `docs/graph-deltas/` at the workspace root; variants inherit the delivered step and write their own `docs/graph-deltas/` in their own repos. This matches the generator's two-layer delivery contract (§5.7 header: "at workspace root: consolidated graph; inside projects: each project runs its own copy to describe its own graph").

## Rollout

1. Root lands this wiring (this PR) — root syncs begin recording consolidated-graph deltas immediately.
2. Variants receive the step via the next template upgrade wave (dev-sync is a delivered core script; the root-to-L1 propagation and L1→L2 delivery are the standing sync/upgrade mechanisms, invoked by this repo's existing pipeline — no new delivery machinery).
3. co-safety's eviction is thereby healed at the proper layer: the step returns as delivered content, so no future standardization pass can evict it, and the variant needs no local patch or `LOCAL-PATCH` marker.
4. First-record honesty (carried from the proven design): a landing that changes no graph inputs has a genuinely empty diff and writes no record. The M2/M4 >= 90-day evidence clock starts at the first sync that legitimately changes a graph input (skills/, agents/, overrides, gates) — not at this merge. No record is seeded or backdated (evidence falsification was rejected in the original ticket and remains rejected here).

## Validation plan

1. **Wiring unit test** (`tests/unit/dev-sync-graph-delta-log-wiring.test.ts`, textual house pattern — dev-sync.ts is a monolithic top-level-await script and not import-safe): step 4.64 exists; sits after 4.63 and before 4.65; guard, scope derivation, `.nothrow()` invocation, and the WARN-not-abort failure branch are all present; no `process.exit` inside the step block.
2. **Generator no-op probe**: `bun scripts/graph-delta-log.ts --scope common` on a clean tree exits 0 silently with no write (correct no-op on empty diff).
3. **Full unit suite** green (`bun run test:unit`); spec-check passes against this registered approved spec.

## Verification

- `grep -c graph-delta-log scripts/dev-sync.ts` >= 1 after the wiring (was 0).
- Test asserts ordering 4.63 < 4.64 < 4.65 and the advisory contract (WARN string present, no `process.exit` in the block).
- CI green on the PR; spec-check references the approved spec `2026-11-29-graph-delta-log-l0-promotion`.
