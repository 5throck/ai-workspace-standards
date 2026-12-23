/**
 * R4 honours recorded tombstones; recorded reports detect stale template content
 * (design 2026-12-23-variant-upgrade-tool-defects §9/§10).
 *
 * @version 1.0.0
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';

import { templateContentHash } from '../../scripts/lib/template-hash.ts';
import { buildVariantReport, findUnresolvedUpgradeRows } from '../../scripts/validate-variant-readiness.ts';

describe('R4 judges tombstones by severity', () => {
  test('an honoured deletion is resolved; a refused one is not', () => {
    const honoured = '  🪦 TOMBSTONE (SKIP): docs/a.md — tombstoned deletion honored; delivery skipped';
    const refused =
      '  ⏭️  TOMBSTONE (SKIP): docs/b.md — project deleted a previously delivered file; delivery refused (severity ERROR)';
    expect(findUnresolvedUpgradeRows(honoured)).toEqual([]);
    expect(findUnresolvedUpgradeRows(refused)).toHaveLength(1);
  });
});

describe('template content hash', () => {
  test('changes with content, not with line endings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'template-hash-'));
    try {
      writeFileSync(join(dir, 'a.md'), 'one\ntwo\n');
      const first = templateContentHash(dir);
      writeFileSync(join(dir, 'a.md'), 'one\r\ntwo\r\n');
      expect(templateContentHash(dir)).toBe(first);
      writeFileSync(join(dir, 'a.md'), 'changed\n');
      expect(templateContentHash(dir)).not.toBe(first);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('readiness reports carry it', () => {
    const dir = resolve(import.meta.dir, '..', '..', 'templates', 'co-develop');
    const { report } = buildVariantReport(dir, { deep: false, readiness: false, fleetRoot: null });
    expect(report.templateHash).toBe(templateContentHash(dir));
  }, 120_000);
});
