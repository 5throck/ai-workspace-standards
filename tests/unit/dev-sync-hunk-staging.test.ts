/**
 * Contract tests for the T-20261117-015 hunk-adjudicated staging surface in
 * scripts/dev-sync.ts v1.51.0 (spec docs/designs/2026-11-18-dev-sync-hunk-staging-design.md
 * §2-§3): the --honor-staged opt-in (pre-staged index blob is authoritative for
 * designated paths; the step-6.5 promotion sweep never path-level re-adds them) and
 * the step-6.55 spec-registry dangling-reference gate.
 *
 * dev-sync.ts is a monolithic top-level-await script (not import-safe), so — like
 * tests/unit/dev-sync-scoped-staging-default.test.ts — these tests read the real
 * source and assert the contract textually.
 *
 * @version 1.0.4
 * v1.0.3 (2026-11-29): T8 pin 1.58.0 → 1.59.0 — dev-sync.ts bumped for the
 *          fresh-worktree store story (T-20261129-028, spec
 *          docs/designs/2026-11-29-ticket-store-root-resolution-design.md):
 *          3.88 Arm A fix string names ticket.ts mirror-store, guidance-only.
 * v1.0.2 (2026-11-27): T8 pin 1.53.0 → 1.54.0 — dev-sync.ts bumped for the 3.87
 *          AMBIGUOUS-vs-NOT-FOUND distinction (T-20261127-001a, spec
 *          docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md §3.3).
 * v1.0.1 (2026-11-21): T8 pin 1.52.0 → 1.52.1 — dev-sync.ts bumped for the step-6.55
 *          Windows argv-limit fix (chunked git ls-files spawn, spec-registry gate).
 */
import { describe, test, expect } from 'bun:test';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..', '..');
const src = readFileSync(join(root, 'scripts', 'dev-sync.ts'), 'utf-8');

describe('dev-sync hunk-adjudicated staging (T-20261117-015)', () => {
  test('T1: --honor-staged is parsed in both argv forms', () => {
    expect(src).toMatch(/arg === ['"]--honor-staged['"]/);
    expect(src).toMatch(/arg\.startsWith\(['"]--honor-staged=['"]\)/);
  });

  test('T2: SYNC_HONOR_STAGED env is unioned into the honor set', () => {
    expect(src).toMatch(/process\.env\.SYNC_HONOR_STAGED/);
    // comma-split + trim, like the design §2 surface
    expect(src).toMatch(/honorSet/);
    expect(src).toMatch(/\.split\(","\)/);
  });

  test('T3: ghost opt-in is fail-closed (honored path with no staged delta aborts)', () => {
    expect(src).toMatch(/honor-staged ghost opt-in/);
    expect(src).toMatch(/filter\(\(p\) => !taskStaged\.has\(p\)\)/);
    expect(src).toMatch(/git apply --cached <patch>/);
  });

  test('T4: honor set under --warn-staging is fail-closed', () => {
    expect(src).toMatch(/honor-staged cannot be honored under --warn-staging/);
  });

  test('T5: honored paths are excluded from the promotion sweep add batches', () => {
    // the sweep filter excludes the honor set — the staged blob is authoritative
    expect(src).toMatch(/\.filter\(\(p\) => !honorSet\.has\(p\)\)/);
    expect(src).toMatch(/honoring the pre-staged index blob/);
    // worktree divergence on an honored path is a WARN, not an error
    expect(src).toMatch(/worktree diverges from the staged blob/);
  });

  test('T6: step 6.55 reads the STAGED registry blob and fails closed on dangling refs', () => {
    expect(src).toMatch(/Step 6\.55/);
    expect(src).toMatch(/git show :\$\{SPEC_REGISTRY_PATH\}/);
    expect(src).toMatch(/parseRegistryEntries\(stagedRegRes\.stdout\.toString\(\)\)/);
    expect(src).toMatch(/spec-registry dangling-reference gate FAILED/);
    // existence = index blob OR HEAD blob not removed by this landing
    expect(src).toMatch(/parseCachedNameStatus\(rmRes\.stdout\.toString\(\)\)/);
    expect(src).toMatch(/headSet\.has\(p\) && !removedInIndex\.has\(p\)/);
  });

  test('T7: the pure detection is the shared lib (one derivation, two callers)', () => {
    expect(src).toMatch(/from "\.\/lib\/spec-landing\.ts"/);
    const lib = join(root, 'scripts', 'lib', 'spec-landing.ts');
    expect(existsSync(lib)).toBe(true);
    const libSrc = readFileSync(lib, 'utf-8');
    expect(libSrc).toMatch(/@version 1\.0\.0/);
    expect(libSrc).toMatch(/export function danglingSpecRefs/);
    expect(libSrc).toMatch(/export function parseRegistryEntries/);
  });

  test('T8: version header bumped with the spec reference', () => {
    // v1.54.0 (2026-11-27, T-20261127-001a): step 3.87 AMBIGUOUS distinction bumped
    // the header; this pin moves with every header bump (the two 2026-11-18
    // spec references below must survive each bump alongside it).
    // v1.56.0 (2026-11-29, U-20261129-005): step 4.64 Graph Delta Log bump — pin moved.
    // v1.56.1 (2026-11-29, T-20261129-021): 3.88 guidance wording gains the
    // restore-file pointer — pin moved.
    // v1.58.0 (2026-11-29, T-20261129-024): steps 2/3.88 merge-sweep valve
    // 20 -> 500 — pin moved (renumbered 1.57.0 -> 1.58.0 at the #2262 merge:
    // main's T-20261129-025 entry landed in the 1.57.0 slot first).
    // v1.57.0 (2026-11-29, T-20261129-025): step 2 session-block pre-existing
    // exclusion — pin moved.
    // v1.59.0 (2026-11-29, T-20261129-028): fresh-worktree store story
    // (mirror-store guidance, wording-only) — pin moved.
    // v1.59.1: clarify that config snapshots cannot identify their writer.
    // T-20261203-009: cooperative repository sync lock.
    // v1.61.0 (2026-12-04, T-20261202-018 + T-20261202-024): 4.88 Arm 1
    // delta classification, step 3.865 fresh-worktree store bootstrap, and
    // the 3.88 fused-block remedy/baseline wiring — pin moved.
    // v1.61.1 (2026-12-04): step-3.865 IC-01 fix (static type-only import
    // replaced by a local structural mirror) — pin moved.
    // v1.61.2 (2026-12-05): project-preserving upgrade dispositions — pin moved.
    // v1.62.0 (2026-12-06, spec 2026-12-06-ticket-identity-reconcile §3.7):
    // step 3.89b ticket identity reconcile — pin moved.
    // v1.63.0 (2026-12-07, T-20261207-001, spec
    // 2026-12-07-citation-resolution-design §Decision): step 3.87 resolves a
    // missing cited id against commit history — pin moved.
    // v1.64.0 (2026-12-07, T-20261207-017, spec
    // 2026-12-07-devsync-branch-aware-memory-arms-design): steps 2 and 6.9
    // address a session block by its branch marker — pin moved.
    // v1.64.1 (2026-12-07, T-20261207-017 follow-up): step 2's fused-adjacency
    // guard — pin moved.
    // v1.65.0 (2026-12-08, U-20261208-001): the rich-block skip path emits the
    // session marker (adoption) — pin moved.
    // v1.66.0 (2026-12-09, U-20261209-001): one canonical block boundary —
    // content-derived append separator, boundary-safe replace, landed-history
    // sparing — pin moved.
    // v1.66.1 (same PR): the landed-history guard keys on the merge base.
    // v1.66.3 (2026-12-12, spec
    // 2026-12-12-memory-archive-weekly-maintenance-design): step 3.8 memory
    // archival retired from /sync — pin moved.
    // v1.66.4 (2026-12-14, spec 2026-12-14-skill-review-single-writer-design):
    // step 3.96c adds --aggregate only under SKILL_REVIEW_AGGREGATE=1 — pin moved.
    // v1.67.0 (2026-12-14, T-20261214-002, spec
    // 2026-12-14-skill-surface-preconvergence-design): steps 3.89c/4.62b skill
    // surface pre-convergence + step 4.6 --all-variants — pin moved.
    // v1.67.1 (2026-12-14, U-20261214-002): detached-HEAD session marker —
    // pin moved. v1.67.2 (2026-12-18, U-20261218-002): planned PR branch
    // marker — pin moved. v1.67.3 (2026-12-19, T-20261219-001): early
    // --body-file language gate — pin moved.
    // v1.67.4 (2026-12-20, PR #2651): Biome 2.6.11 formatter update.
    // v1.67.5 (2026-12-21, T-20261214-004): step 3.89b default-enforce fallback — pin moved.
    // v1.67.6 (2026-12-22, runner-automation-reliability): detached-HEAD planned PR branch — pin moved.
    expect(src).toMatch(/@version 1\.67\.6/);
    expect(src).toMatch(/2026-11-18-dev-sync-hunk-staging-design\.md/);
    expect(src).toMatch(/2026-11-18-memory-gate-step2-deadlock-design\.md/);
  });
});
