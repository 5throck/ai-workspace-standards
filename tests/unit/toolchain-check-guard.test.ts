/**
 * @version 1.0.0
 * End-to-end pins for scripts/toolchain-check.ts multi-setup hardening
 * (ADR-0109, v2.1.0 nightly slot-C review): a workflow whose SECOND job
 * omits its SSOT pin or read-step must FAIL the guard — the pre-hardening
 * non-global regexes capped setup counts at 1 and let that slip through.
 */
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const GUARD = join(import.meta.dir, '..', '..', 'scripts', 'toolchain-check.ts');

function scaffold(workflow: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'toolchain-guard-'));
  writeFileSync(join(dir, 'toolchain.json'), '{\n  "bun": "1.4.5"\n}\n');
  writeFileSync(join(dir, '.tool-versions'), 'bun 1.4.5\n');
  mkdirSync(join(dir, '.github', 'workflows'), { recursive: true });
  writeFileSync(join(dir, '.github', 'workflows', 'ci.yml'), workflow);
  return dir;
}

function runGuard(dir: string): { exitCode: number | null; stdout: string; stderr: string } {
  const r = Bun.spawnSync({ cmd: ['bun', GUARD], cwd: dir, stdout: 'pipe', stderr: 'pipe' });
  // failMsg writes to console.error (stderr); OK lines to stdout.
  return { exitCode: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
}

const GOOD_TWO_JOB = [
  'jobs:',
  '  a:',
  '    steps:',
  '      - name: Read pinned toolchain',
  '        id: toolchain',
  '        shell: bash',
  '        run: echo "bun=$(node -p "require(\'./toolchain.json\').bun")" >> "$GITHUB_OUTPUT"',
  '      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0',
  '        with:',
  '          bun-version: ${{ steps.toolchain.outputs.bun }}',
  '  b:',
  '    steps:',
  '      - name: Read pinned toolchain',
  '        id: toolchain',
  '        shell: bash',
  '        run: echo "bun=$(node -p "require(\'./toolchain.json\').bun")" >> "$GITHUB_OUTPUT"',
  '      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0',
  '        with:',
  '          bun-version: ${{ steps.toolchain.outputs.bun }}',
  '',
].join('\n');

// Job b carries a setup-bun but NO read-step and NO pin line at all —
// the exact shape the non-global count bug let pass.
const BAD_MISSING_JOB_B = [
  'jobs:',
  '  a:',
  '    steps:',
  '      - name: Read pinned toolchain',
  '        id: toolchain',
  '        shell: bash',
  '        run: echo "bun=$(node -p "require(\'./toolchain.json\').bun")" >> "$GITHUB_OUTPUT"',
  '      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0',
  '        with:',
  '          bun-version: ${{ steps.toolchain.outputs.bun }}',
  '  b:',
  '    steps:',
  '      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0',
  '',
].join('\n');

// Job b pins a floating range — the hardcoded-pin line scan must catch it.
const BAD_FLOATING_JOB_B = [
  'jobs:',
  '  a:',
  '    steps:',
  '      - name: Read pinned toolchain',
  '        id: toolchain',
  '        shell: bash',
  '        run: echo "bun=$(node -p "require(\'./toolchain.json\').bun")" >> "$GITHUB_OUTPUT"',
  '      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0',
  '        with:',
  '          bun-version: ${{ steps.toolchain.outputs.bun }}',
  '  b:',
  '    steps:',
  '      - name: Read pinned toolchain',
  '        id: toolchain',
  '        shell: bash',
  '        run: echo "bun=$(node -p "require(\'./toolchain.json\').bun")" >> "$GITHUB_OUTPUT"',
  '      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0',
  '        with:',
  '          bun-version: "1.4.x"',
  '',
].join('\n');

describe('toolchain-check multi-setup guard (v2.1.0 slot-C review)', () => {
  test('two-job workflow with both jobs pinned + read-steps passes', () => {
    const dir = scaffold(GOOD_TWO_JOB);
    try {
      const r = runGuard(dir);
      expect(r.exitCode).toBe(0);
      expect(r.stdout).toContain('2 setup-bun block(s) read from JSON SSOT');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('second job missing its pin AND read-step FAILS (count equality)', () => {
    const dir = scaffold(BAD_MISSING_JOB_B);
    try {
      const r = runGuard(dir);
      expect(r.exitCode).toBe(1);
      expect(r.stderr).toContain('1 SSOT-output bun-version line(s) for 2 setup-bun use(s)');
      expect(r.stderr).toContain('1 "Read pinned toolchain" step(s) != 2 setup-bun use(s)');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('second job floating range FAILS (hardcoded-pin scan)', () => {
    const dir = scaffold(BAD_FLOATING_JOB_B);
    try {
      const r = runGuard(dir);
      expect(r.exitCode).toBe(1);
      expect(r.stderr).toContain('hardcoded bun pin');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
