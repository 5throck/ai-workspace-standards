/**
 * @version 1.2.2
 * Regression test for PR #1338, restructured for ADR-0109 (toolchain version
 * SSOT): templates/common ci.yml must read bun-version from toolchain.json via
 * the `Read pinned toolchain` step (preinstalled node, no jq) — no hardcoded version may appear — and
 * .tool-versions itself must carry an exact bun pin >= 1.4 (never `latest`,
 * ranges, or 1.3.x, which cannot parse lockfileVersion 2 or drift against the
 * delivered lockfiles).
 */
import { describe, test, expect } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Exact-pin floor for the .tool-versions bun line (PR #1338 intent, tightened
// to exact versions only — ranges are forbidden under ADR-0109).
function isExactPinnedVersion(version: string): boolean {
  const pinnedRe = /^1\.[4-9]\.\d+$|^[2-9]\.\d+\.\d+$/;
  return pinnedRe.test(version);
}

// The only sanctioned bun-version value in a workflow (ADR-0109 Decision 3).
const SSOT_FORM = '${{ steps.toolchain.outputs.bun }}';

describe('CI template bun-version SSOT reading (PR #1338 → ADR-0109)', () => {
  const templatePath = resolve(import.meta.dir, '..', '..', 'templates', 'common', '.github', 'workflows', 'ci.yml');
  const template = readFileSync(templatePath, 'utf8');

  test('every bun-version line is the SSOT-output form (no hardcoded version)', () => {
    const values = [...template.matchAll(/bun-version:\s*(.+?)\s*$/gm)].map((m) => m[1]);
    expect(values.length).toBeGreaterThan(0);
    for (const value of values) {
      expect(value).toBe(SSOT_FORM);
    }
  });

  test('a Read pinned toolchain step exists for every setup-bun use', () => {
    const setupCount = (template.match(/oven-sh\/setup-bun@/g) || []).length;
    const readSteps = (template.match(/id: toolchain/g) || []).length;
    expect(setupCount).toBeGreaterThan(0);
    expect(readSteps).toBeGreaterThanOrEqual(setupCount);
  });

  test('the SSOT read-step reads toolchain.json via preinstalled node (no awk, no jq)', () => {
    expect(template).toContain(`node -p "require('./toolchain.json').bun"`);
  });

  test('toolchain.json pins bun to an exact version >= 1.4 (never latest or a range)', () => {
    const tc = JSON.parse(readFileSync(resolve(import.meta.dir, '..', '..', 'toolchain.json'), 'utf-8')) as { bun: string };
    expect(isExactPinnedVersion(tc.bun)).toBe(true);
  });

  test('the generated .tool-versions shim matches toolchain.json (ADR-0109 layering)', () => {
    const tc = JSON.parse(readFileSync(resolve(import.meta.dir, '..', '..', 'toolchain.json'), 'utf-8')) as { bun: string };
    // CRLF-normalize: Windows checkouts may flip LF to CRLF per core.autocrlf.
    const shim = readFileSync(resolve(import.meta.dir, '..', '..', '.tool-versions'), 'utf-8').replace(/\r\n/g, '\n');
    expect(shim.trim().split('\n')).toContain(`bun ${tc.bun}`);
  });

  test('template copies carry parity SSOTs (templates/common + templates/co-architect; no redundant co-abap duplicates)', () => {
    for (const tpl of ['templates/common', 'templates/co-architect']) {
      const tc = JSON.parse(readFileSync(resolve(import.meta.dir, '..', '..', tpl, 'toolchain.json'), 'utf-8')) as {
        bun: string;
        python?: string;
      };
      expect(tc.bun).toMatch(/^1\.[4-9]\.\d+$/);
      const shim = readFileSync(resolve(import.meta.dir, '..', '..', tpl, '.tool-versions'), 'utf-8').replace(
        /\r\n/g,
        '\n',
      );
      expect(shim.trim().split('\n')).toContain(`bun ${tc.bun}`);
      if (tpl === 'templates/co-architect') {
        expect(tc.python).toBe('3.14');
        expect(shim.trim().split('\n')).toContain('python 3.14');
      }
    }
    expect(existsSync(resolve(import.meta.dir, '..', '..', 'templates/co-abap/toolchain.json'))).toBe(false);
    expect(existsSync(resolve(import.meta.dir, '..', '..', 'templates/co-abap/.tool-versions'))).toBe(false);
  });

  test('rejects unquoted latest and range strings', () => {
    expect(isExactPinnedVersion('latest')).toBe(false);
    expect(isExactPinnedVersion('1.3.x')).toBe(false);
    expect(isExactPinnedVersion('1.4.x')).toBe(false);
  });
});
