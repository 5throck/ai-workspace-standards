/**
 * Step 4.64 Graph Delta Log wiring tests for dev-sync.ts (U-20261129-005).
 * Validates the L0 promotion of the graph-delta-log invocation: placement
 * before the 4.65 skill-graph gate, the guarded invocation contract, the
 * advisory (WARN-not-abort) failure tolerance, and scope derivation.
 *
 * dev-sync.ts is not import-safe (monolithic top-level-await script), so the
 * wiring is asserted textually (house pattern, see dev-sync-pipeline-order.test.ts).
 *
 * Provenance: co-safety docs/designs/2026-10-31-graph-delta-log-wiring-design.md
 * (T-20261030-007) — the same contract, re-homed at L0.
 * Design: docs/designs/2026-11-29-graph-delta-log-l0-promotion-design.md
 *
 * @version 1.0.0
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test, expect } from 'bun:test';

const workspaceRoot = resolve(import.meta.dir, '..', '..');
const devSyncPath = resolve(workspaceRoot, 'scripts', 'dev-sync.ts');
const devSyncSource = readFileSync(devSyncPath, 'utf-8');

// Slice out the step-4.64 block (comment header through the closing else branch)
// so assertions inside it can never be satisfied by another step's text.
const stepStart = devSyncSource.indexOf('4.64 Graph Delta Log');
const stepEnd = devSyncSource.indexOf('// 4.65 Skill Graph Gate');
const stepBlock = stepStart > -1 && stepEnd > stepStart ? devSyncSource.slice(stepStart, stepEnd) : '';

describe('dev-sync step 4.64 graph delta log wiring (v1.56.0, U-20261129-005)', () => {
  test('step 4.64 exists and sits after 4.63 and before the 4.65 gate', () => {
    expect(stepStart).toBeGreaterThan(-1);
    expect(stepEnd).toBeGreaterThan(stepStart);
    const step463 = devSyncSource.indexOf('4.63 Skill registry sync');
    expect(step463).toBeGreaterThan(-1);
    expect(stepStart).toBeGreaterThan(step463);
  });

  test('invocation is guarded on the generator existing (fresh-scaffold no-op)', () => {
    expect(devSyncSource).toContain('if (fs.existsSync("scripts/graph-delta-log.ts")) {');
    expect(stepBlock).toContain('📋 Step 4.64: Graph delta log...');
    expect(stepBlock).toContain('skipped — graph-delta-log not present in this context');
  });

  test('invocation happens on sync via .nothrow() before the 4.65 generate call', () => {
    expect(stepBlock).toContain('bun scripts/graph-delta-log.ts --scope ${deltaScope}`.nothrow()');
    // The pre-generate window invariant: the diff is only observable BEFORE
    // step 4.65 regenerates docs/skill-graph.json (proven design, §Placement).
    const generateGate = devSyncSource.indexOf('bun scripts/generate-skill-graph.ts`.nothrow()');
    expect(generateGate).toBeGreaterThan(stepEnd);
  });

  test('scope derives from variant.json with the documented common fallback', () => {
    expect(stepBlock).toContain('let deltaScope = "common";');
    expect(stepBlock).toContain('JSON.parse(fs.readFileSync("variant.json", "utf-8"))');
    expect(stepBlock).toContain('deltaScope = variantCfg.name');
  });

  test('failure tolerance is advisory: non-zero exit WARNs and continues — never aborts', () => {
    expect(stepBlock).toContain(
      '⚠️  Step 4.64: graph-delta-log exited ${deltaRes.exitCode} — continuing sync (non-blocking)',
    );
    // The step block must never exit the pipeline on the generator's failure.
    expect(stepBlock).not.toContain('process.exit');
    // Success line states the write-only-on-non-empty-diff contract.
    expect(stepBlock).toContain('record written only on non-empty diff');
  });

  test('the delivered generator supports the call unchanged (no flag addition required)', () => {
    const generatorSource = readFileSync(
      resolve(workspaceRoot, 'scripts', 'graph-delta-log.ts'),
      'utf-8',
    );
    // WARN-only contract: every failure path exits 0, so the wiring's WARN
    // branch only fires on a hard crash — matching the advisory design.
    expect(generatorSource).toContain('process.exit(0)');
    expect(generatorSource).not.toContain('process.exit(1)');
    // Output path contract: docs/graph-deltas/<YYYY>/<date>-<commit>-<scope>.json.
    expect(generatorSource).toContain('"docs", "graph-deltas"');
    // Root default scope is 'common' — the wiring's fallback matches it.
    expect(generatorSource).toContain('let scope = "common"');
  });
});
