/**
 * Toolchain upgrade-policy tests (T-20261201-006).
 * Pins explicit upgrade-policy claims for toolchain.json (JSON_MERGE) and
 * .tool-versions (REGENERATED + pipeline artifact) and asserts that a
 * co-architect-shaped upgrade (templates/common bun+node over a project
 * carrying python 3.14) preserves the python pin through both JSON merge
 * and .tool-versions regeneration.
 *
 * @version 1.0.0
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  JSON_MERGE_FILES,
  TEMPLATE_TREE_SYNC_PASS,
  isPipelineArtifact,
  mergeSettingsJson,
  resolveClaim,
} from '../../scripts/lib/upgrade-policy.ts';

const WORKSPACE_ROOT = resolve(import.meta.dir, '..', '..');
const TOOLCHAIN_CHECK = join(WORKSPACE_ROOT, 'scripts', 'toolchain-check.ts');
const tmpDirs: string[] = [];

afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

describe('toolchain SSOT upgrade-policy claims (T-20261201-006)', () => {
  test('resolveClaim classifies toolchain.json as JSON_MERGE on TEMPLATE TREE SYNC', () => {
    expect(JSON_MERGE_FILES).toContain('toolchain.json');
    expect(resolveClaim('toolchain.json', 'co-architect')).toEqual({
      policy: 'JSON_MERGE',
      pass: TEMPLATE_TREE_SYNC_PASS,
    });
    expect(resolveClaim('toolchain.json', 'co-abap')).toEqual({
      policy: 'JSON_MERGE',
      pass: TEMPLATE_TREE_SYNC_PASS,
    });
  });

  test('resolveClaim classifies .tool-versions as REGENERATED and pipeline artifact', () => {
    expect(resolveClaim('.tool-versions', 'co-architect')).toEqual({
      policy: 'REGENERATED',
      pass: '(regenerated in place)',
    });
    expect(resolveClaim('.tool-versions', 'co-develop')).toEqual({
      policy: 'REGENERATED',
      pass: '(regenerated in place)',
    });
    expect(isPipelineArtifact('.tool-versions')).toBe(true);
  });

  test('co-architect-shaped upgrade dry-logic preserves python pin across JSON_MERGE and --sync regeneration', () => {
    const dir = mkdtempSync(join(tmpdir(), 'toolchain-upgrade-coarch-'));
    tmpDirs.push(dir);
    const projectJson = join(dir, 'toolchain.json');
    const templateJson = join(dir, 'common-toolchain.json');
    const projectShim = join(dir, '.tool-versions');

    // Project carries co-architect pins (bun 1.4.5, node 26, python 3.14).
    writeFileSync(projectJson, `${JSON.stringify({ bun: '1.4.5', node: '26', python: '3.14' }, null, 2)}\n`);
    writeFileSync(projectShim, 'bun 1.4.5\nnode 26\npython 3.14\n');
    // Template advances bun without declaring python (common template shape).
    writeFileSync(templateJson, `${JSON.stringify({ bun: '1.5.0', node: '26' }, null, 2)}\n`);

    const merged = mergeSettingsJson(projectJson, templateJson);
    expect(merged.changed).toBe(true);
    expect(merged.preserved).toEqual(['python']);
    const parsed = JSON.parse(merged.merged) as Record<string, string>;
    expect(parsed).toEqual({ bun: '1.5.0', node: '26', python: '3.14' });

    // Apply merged toolchain.json and regenerate .tool-versions via toolchain-check --sync.
    writeFileSync(projectJson, merged.merged);
    const syncRes = spawnSync(process.execPath, [TOOLCHAIN_CHECK, '--sync', '--root', dir], {
      encoding: 'utf-8',
      timeout: 30000,
    });
    expect(syncRes.status).toBe(0);
    const shimLines = readFileSync(projectShim, 'utf-8').replace(/\r\n/g, '\n').trim().split('\n');
    expect(shimLines).toEqual(['bun 1.5.0', 'node 26', 'python 3.14']);
  });
});
