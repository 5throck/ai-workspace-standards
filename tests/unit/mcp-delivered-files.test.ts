/**
 * U-006b (design docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-
 * manifest-coverage-design §B): the upstream server's delivery set reads
 * PROVENANCE (`files[] ∪ baselines`), so a path delivered by a prior run — and
 * not rewritten by an in-sync run — still reports as delivered.
 *
 * @version 1.0.0
 */
import { describe, test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { deliveredFiles, SERVER_VERSION } from '../../scripts/mcp-upstream-server.ts';
import { UnsupportedDeliveryManifestVersionError } from '../../scripts/lib/upgrade-policy.ts';

function withManifest(manifest: unknown, run: (projectDir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-delivered-files-'));
  try {
    mkdirSync(join(dir, '.claude'), { recursive: true });
    writeFileSync(join(dir, '.claude', 'last-upgrade-delivery.json'), JSON.stringify(manifest, null, 2));
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('deliveredFiles — files[] ∪ baselines', () => {
  test('baselines are delivery provenance even when files[] omits the path', () => {
    withManifest(
      {
        schemaVersion: 2,
        files: [],
        baselines: { '.claude/settings.json': { hash: 'h', templateVersion: '1.0.0' } },
        decisions: [],
      },
      (dir) => {
        expect([...deliveredFiles(dir)]).toEqual(['.claude/settings.json']);
      },
    );
  });

  test('files[] and baselines union without duplicates', () => {
    withManifest(
      {
        schemaVersion: 2,
        files: ['AGENTS.md', '.claude/settings.json'],
        baselines: {
          'AGENTS.md': { hash: 'a', templateVersion: '1.0.0' },
          'scripts/lib/fleet.ts': { hash: 'b', templateVersion: '1.0.0' },
        },
        decisions: [],
      },
      (dir) => {
        expect([...deliveredFiles(dir)].sort()).toEqual(['.claude/settings.json', 'AGENTS.md', 'scripts/lib/fleet.ts']);
      },
    );
  });

  test('a v1 manifest (no baselines) still reads its files', () => {
    withManifest({ files: ['AGENTS.md'] }, (dir) => {
      expect([...deliveredFiles(dir)]).toEqual(['AGENTS.md']);
    });
  });

  test('an unsupported future schema throws rather than silently narrowing', () => {
    withManifest({ schemaVersion: 99, files: [] }, (dir) => {
      expect(() => deliveredFiles(dir)).toThrow(UnsupportedDeliveryManifestVersionError);
    });
  });

  test('a missing manifest is an empty set', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mcp-delivered-files-empty-'));
    try {
      expect([...deliveredFiles(dir)]).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('SERVER_VERSION tracks the @version header', () => {
    expect(SERVER_VERSION).toBe('1.21.0');
  });
});
