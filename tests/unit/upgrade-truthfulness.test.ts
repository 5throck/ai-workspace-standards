/**
 * Delivery-truthfulness engine tests (design
 * docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage-design.md):
 * U-006a block-level LOCAL-PATCH coverage line + LOCAL_PATCH_COVERAGE (WARN) row,
 * and U-006b the JSON_IN_SYNC (INFO) row that makes an in-sync JSON_MERGE file
 * visible. Temp project against the real workspace templates (the established
 * upgrade-decision-log pattern).
 *
 * @version 1.0.0
 */
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { describe, test, expect } from 'bun:test';

const workspaceRoot = resolve(import.meta.dir, '..', '..');
const upgradeScript = join(workspaceRoot, 'scripts', 'upgrade-project.ts');
const VARIANT = 'co-develop';

function makeTempProject(): string {
  const tmp = mkdtempSync(join(tmpdir(), 'upgrade-truthfulness-'));
  spawnSync('git', ['init', '-q'], { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'] });
  spawnSync('git', ['-C', tmp, 'config', 'user.email', 'test@example.com'], { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'] });
  spawnSync('git', ['-C', tmp, 'config', 'user.name', 'Test'], { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'] });
  mkdirSync(join(tmp, '.claude'), { recursive: true });
  writeFileSync(join(tmp, '.claude', 'template-version.txt'), `variant=${VARIANT}\nversion=0.0.0\ncountry=none\n`);
  return tmp;
}

function commitAll(tmp: string, message: string): void {
  spawnSync('git', ['-C', tmp, 'add', '-A'], { stdio: ['ignore', 'pipe', 'pipe'] });
  spawnSync('git', ['-C', tmp, 'commit', '-q', '-m', message], { stdio: ['ignore', 'pipe', 'pipe'] });
}

function runUpgrade(tmp: string, extraArgs: string[] = []): { status: number; out: string } {
  const result = spawnSync('bun', [upgradeScript, tmp, '--variant', VARIANT, '--yes', ...extraArgs], {
    encoding: 'utf-8',
    timeout: 300000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return { status: result.status ?? -1, out: `${result.stdout ?? ''}\n${result.stderr ?? ''}` };
}

function readManifest(tmp: string): {
  decisions: Array<{ path: string; verdict: string; severity: string; detail: string }>;
} {
  return JSON.parse(readFileSync(join(tmp, '.claude', 'last-upgrade-delivery.json'), 'utf8'));
}

function resolveTemplateRel(rel: string): string {
  const variantPath = join(workspaceRoot, 'templates', VARIANT, rel);
  return existsSync(variantPath) ? variantPath : join(workspaceRoot, 'templates', 'common', rel);
}

describe('U-006a — block-level LOCAL-PATCH coverage', () => {
  test('an unregistered evolved block prints the coverage line and records a WARN (never blocks the gate)', () => {
    const tmp = makeTempProject();
    try {
      const rel = 'scripts/lib/fleet.ts';
      const template = readFileSync(resolveTemplateRel(rel), 'utf8');
      const projectCopy = [
        '// LOCAL-PATCH(upstream-request: U-20261209-006)',
        template.trimEnd(),
        '',
        '// project-authored addition (intentional, unregistered)',
        'export const PROJECT_LOCAL_PROBE = true;',
        '',
      ].join('\n');
      mkdirSync(dirname(join(tmp, rel)), { recursive: true });
      writeFileSync(join(tmp, rel), projectCopy);
      commitAll(tmp, 'chore: local patch probe');

      const { out } = runUpgrade(tmp);
      expect(out).toContain('Block-level marker coverage:');
      expect(out).toContain(
        'scripts/lib/fleet.ts — 1 marker(s) cover 1/2 evolved block(s) (1/3 line(s)); 1 block(s)/2 line(s) unregistered; 0 template-ahead block(s) reported separately',
      );

      const manifest = readManifest(tmp);
      const warn = manifest.decisions.filter((d) => d.path === rel && d.verdict === 'LOCAL_PATCH_COVERAGE');
      expect(warn).toHaveLength(1);
      expect(warn[0]!.severity).toBe('WARN');
      expect(warn[0]!.detail).toContain('carry no LOCAL-PATCH marker');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 300000);
});

describe('U-006b — in-sync JSON files are visible', () => {
  test('a second run records JSON_IN_SYNC (INFO) for the settled settings file', () => {
    const tmp = makeTempProject();
    try {
      // Run 1 settles the tree (writes .claude/settings.json + the hook helper
      // paths the template commands reference), so run 2's merge is a no-op.
      const first = runUpgrade(tmp);
      expect(first.status).toBe(0);
      commitAll(tmp, 'chore: first upgrade');

      const second = runUpgrade(tmp);
      expect(second.status).toBe(0);
      expect(second.out).toContain('OK     .claude/settings.json  (json merge — in sync)');

      const manifest = readManifest(tmp);
      const rows = manifest.decisions.filter(
        (d) => d.path === '.claude/settings.json' && d.verdict === 'JSON_IN_SYNC',
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]!.severity).toBe('INFO');
      expect(rows[0]!.detail).toContain('in sync — deep merge is a no-op');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 600000);
});
