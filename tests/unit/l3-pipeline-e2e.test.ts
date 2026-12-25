/**
 * Full l3-to-variant pipeline, no skip flags, in a disposable workspace copy
 * (design 2026-12-23-variant-upgrade-tool-defects §2/§4/§5/§6), plus what
 * project-to-variant and new-project must never copy (§3) and the converter's
 * variant.json identity rewrite (§11).
 *
 * v1.0.1: the workspace copy skips the co-newbiz application payload, which the
 * pipeline under test never reads and which pushed setup past its 600s limit on
 * windows-latest (CI run 51575627825).
 *
 * @version 1.0.1
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';

const root = resolve(import.meta.dir, '..', '..');
const NAME = 'co-zze2e';
let ws = '';
let source = '';
let target = '';

function run(cwd: string, cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, { cwd, env: gitCleanEnv(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
}
const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
function treeHash(dir: string): string {
  const hash = createHash('sha256');
  const visit = (rel: string) => {
    for (const name of readdirSync(join(dir, rel)).sort()) {
      const child = join(rel, name);
      if (statSync(join(dir, child)).isDirectory()) visit(child);
      else hash.update(child).update(readFileSync(join(dir, child)));
    }
  };
  visit('');
  return hash.digest('hex');
}
const pipeline = (...extra: string[]) =>
  run(ws, 'bun', [
    'scripts/l3-to-variant-pipeline.ts',
    `--l3-path=Projects/${NAME}`,
    `--name=${NAME}`,
    '--type=utility',
    '--description=E2E fixture variant',
    '--auto-fix-agents-md',
    ...extra,
  ]);

beforeAll(() => {
  ws = mkdtempSync(join(tmpdir(), 'l3-e2e-ws-'));
  const listed = run(root, 'git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).out;
  for (const rel of listed.split('\0')) {
    if (!rel.trim() || /^(memory|tickets|tests|services)\//.test(rel) || rel === 'node_modules') continue;
    if (/^templates\/co-newbiz\/(app|db|python|tests)\//.test(rel)) continue;
    if (!existsSync(join(root, rel)) || !statSync(join(root, rel)).isFile()) continue;
    mkdirSync(dirname(join(ws, rel)), { recursive: true });
    copyFileSync(join(root, rel), join(ws, rel));
  }
  symlinkSync(join(root, 'node_modules'), join(ws, 'node_modules'), 'junction');
  assertCallerEnvSafeForGitFixtures(ws);
  run(ws, 'git', ['init', '-q']);
  assertFixtureGitIdentity(ws);
  run(ws, 'git', ['config', 'user.email', 't@example.com']);
  run(ws, 'git', ['config', 'user.name', 't']);
  run(ws, 'git', ['add', '-A']);
  run(ws, 'git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'core.hooksPath=.none', 'commit', '-qm', 'seed']);

  run(ws, 'bun', ['scripts/create-l3-scaffold.ts', NAME]);
  source = join(ws, 'Projects', NAME);
  target = join(ws, 'templates', NAME);
  write(join(source, 'skills', 'zz-domain', 'SKILL.md'), '---\nname: zz-domain\ndescription: fixture\nversion: 1.0.0\n---\n# zz\n');
  write(join(source, 'skills', 'zz-domain', 'assets', 'page.html'), '<html></html>\n');
  write(join(source, 'scripts', NAME, 'tool.ts'), '// @version 1.0.0\nexport {};\n');
  write(join(source, 'docs', 'zz-data.yaml'), 'a: 1\n');
}, 600_000); // copying and committing the workspace takes ~230s on windows-latest

afterAll(() => {
  if (ws) rmSync(ws, { recursive: true, force: true });
});

describe('l3-to-variant pipeline', () => {
  test('an uncovered source path fails the run before anything is written', () => {
    write(join(source, 'src', 'app.ts'), 'export {};\n');
    const before = treeHash(source);
    const r = pipeline();
    expect(r.status).toBe(1);
    expect(r.out).toContain('src/app.ts');
    expect(existsSync(target)).toBe(false);
    expect(treeHash(source)).toBe(before);
    rmSync(join(source, 'src'), { recursive: true });
  }, 300_000);

  test('a target with an export manifest is refused before anything is written', () => {
    const manifest = join(ws, 'docs', 'templates', 'exports', `${NAME}.export.json`);
    write(manifest, '{}\n');
    try {
      const r = pipeline();
      expect(r.status).toBe(1);
      expect(r.out).toContain('--source-ref');
      expect(existsSync(target)).toBe(false);
    } finally {
      rmSync(manifest);
    }
  }, 300_000);

  test('a failing readiness gate removes a new target and restores an overlaid one', () => {
    const gate = join(ws, 'scripts', 'validate-variant-readiness.ts');
    const realGate = readFileSync(gate, 'utf8');
    writeFileSync(gate, 'process.exit(1);\n');
    try {
      const fresh = pipeline();
      expect(fresh.status).toBe(1);
      expect(fresh.out).toContain('Variant Readiness Gate FAILED');
      expect(existsSync(target)).toBe(false);

      write(join(target, 'variant.json'), JSON.stringify({ name: NAME, status: 'beta' }));
      write(join(target, 'previous.txt'), 'previous template\n');
      const before = treeHash(target);
      const overlay = pipeline('--overlay-variant');
      expect(overlay.status).toBe(1);
      expect(treeHash(target)).toBe(before);
      rmSync(target, { recursive: true });
    } finally {
      writeFileSync(gate, realGate);
    }
  }, 300_000);

  test('succeeds without skip flags and leaves the source untouched', () => {
    const before = treeHash(source);
    const r = pipeline();
    expect(r.status, r.out.slice(-4000)).toBe(0);
    expect(treeHash(source)).toBe(before);
    const vj = JSON.parse(readFileSync(join(target, 'variant.json'), 'utf8'));
    expect(vj.skills).toContainEqual({ name: 'zz-domain', file: 'skills/zz-domain/SKILL.md' });
    for (const rel of [
      'PROMOTION_CHECKLIST.md',
      'skills/zz-domain/assets/page.html',
      '.claude/skills/zz-domain/assets/page.html',
      `scripts/${NAME}/tool.ts`,
      'docs/zz-data.yaml',
    ]) {
      expect(existsSync(join(target, rel)), rel).toBe(true);
    }
  }, 300_000);
});

describe('copy hygiene', () => {
  const secrets = ['.env', '.env.local', 'data.db', 'run.log', '.claude/settings.local.json'];

  test('project-to-variant copies tracked files only, minus secrets, and rewrites identity', () => {
    const src = join(ws, 'Projects', 'zz-p2v');
    for (const rel of secrets) write(join(src, rel), 'secret\n');
    write(join(src, '.env.sample'), 'KEY=\n');
    write(join(src, 'docs', 'kept.md'), 'kept\n');
    write(
      join(src, 'variant.json'),
      JSON.stringify({ name: 'co-source', status: 'stable', version: '3.1.0', lifecycle: { statusSince: '2020-01-01' } }),
    );
    run(src, 'git', ['init', '-q']);
    run(src, 'git', ['add', '-A', '-f']);
    write(join(src, 'docs', 'untracked.md'), 'untracked\n');

    run(ws, 'bun', ['scripts/project-to-variant.ts', '--source', 'Projects/zz-p2v', '--target', 'co-zzp2v', '--force']);
    const out = join(ws, 'templates', 'co-zzp2v');
    expect(existsSync(join(out, 'docs', 'kept.md'))).toBe(true);
    expect(existsSync(join(out, '.env.sample'))).toBe(true);
    for (const rel of [...secrets, 'docs/untracked.md', '.git']) expect(existsSync(join(out, rel)), rel).toBe(false);
    const vj = JSON.parse(readFileSync(join(out, 'variant.json'), 'utf8'));
    expect(vj).toMatchObject({ name: 'co-zzp2v', status: 'beta', version: '0.1.0' });
    expect(vj.lifecycle.statusSince).not.toBe('2020-01-01');
    rmSync(out, { recursive: true, force: true });
  }, 300_000);

  test('new-project skips secrets, databases and logs found in a template', () => {
    for (const rel of secrets) {
      write(join(ws, 'templates', 'common', rel), 'secret\n');
      write(join(ws, 'templates', 'co-develop', 'docs', rel), 'secret\n');
    }
    const r = run(ws, 'bun', ['scripts/new-project.ts', 'zz-scaffold', '--variant', 'co-develop']);
    const out = join(ws, 'Projects', 'zz-scaffold');
    expect(existsSync(join(out, 'AGENTS.md')), r.out.slice(-3000)).toBe(true);
    for (const rel of secrets) {
      expect(existsSync(join(out, rel)) && readFileSync(join(out, rel), 'utf8') === 'secret\n', rel).toBe(false);
      expect(existsSync(join(out, 'docs', rel)), `docs/${rel}`).toBe(false);
    }
  }, 300_000);
});
