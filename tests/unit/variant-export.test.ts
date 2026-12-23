/**
 * Manifest export of a variant template and the source project's delivery
 * baseline (design 2026-12-23-co-newbiz-variant-template-design §3, §8.2, §9.3;
 * V15, V16). Everything runs on a neutral fixture project in a temporary
 * workspace.
 *
 * Leak-shaped strings are assembled at run time so the repository's own scanners
 * do not read them.
 *
 * @version 1.0.0
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';

import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { baselineKeyFor, classifyProjectState } from '../../scripts/lib/upgrade-policy.ts';
import {
  checkClosures,
  checkUpgradeManagedScripts,
  draftManifest,
  exportVariant,
  gitleaksScan,
  manifestPathFor,
  parseExportManifest,
  provenancePathFor,
  scanIdentifiers,
  seedSourceBaseline,
  type ExportManifest,
  type ExportOptions,
  type SecretScan,
} from '../../scripts/lib/variant-export.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';

setDefaultTimeout(120_000); // git process spawns are slow on the windows runner

const root = resolve(import.meta.dir, '..', '..');
const VARIANT = 'co-zzexport';
const TERM = 'zzprivateclient';
const dirs: string[] = [];
const temp = (prefix: string) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const read = (path: string) => readFileSync(path, 'utf8');
function git(cwd: string, ...args: string[]): string {
  const r = spawnSync(
    'git',
    ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'core.hooksPath=.none', '-c', 'core.autocrlf=false', ...args],
    { cwd, env: gitCleanEnv(), encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
/** Commit everything and move origin/main there. */
function commit(source: string, publish = true): string {
  git(source, 'add', '-A', '-f');
  git(source, 'commit', '-qm', 'change', '--allow-empty');
  if (publish) git(source, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return git(source, 'rev-parse', 'HEAD');
}
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (rel: string) => {
    for (const name of readdirSync(join(dir, rel)).sort()) {
      const child = rel ? `${rel}/${name}` : name;
      if (statSync(join(dir, child)).isDirectory()) visit(child);
      else out[child] = read(join(dir, child));
    }
  };
  if (existsSync(dir)) visit('');
  return out;
}

const MANIFEST: ExportManifest = {
  schema_version: 1,
  variant: VARIANT,
  include: ['app/**', 'agents/**', 'skills/**', 'docs/**', 'docker/**', 'data/**', 'package.json', '.env.sample'],
  exclude: [{ paths: ['memory/**', 'docs/reports/**'], reason: 'project state' }],
  templateOwned: ['README.md', 'docs/user-guide.md'],
  stripJsonKeys: { 'package.json': ['name', 'version'] },
};

const noSecrets: SecretScan = () => [];

interface Fixture {
  ws: string;
  source: string;
  target: string;
  manifestPath: string;
  env: NodeJS.ProcessEnv;
}

function fixture(manifest: ExportManifest = MANIFEST): Fixture {
  const ws = temp('export-ws-');
  const source = temp('export-src-');
  const terms = join(temp('export-terms-'), 'terms.txt');
  write(terms, `# private\n${TERM}\n`);
  write(join(ws, 'templates', 'common', 'docs', '_common', 'shared.md'), 'shared\n');
  const manifestPath = manifestPathFor(ws, VARIANT);
  write(manifestPath, JSON.stringify(manifest));

  write(join(source, 'app', 'main.ts'), "import { helper } from './helper';\nhelper();\n");
  write(join(source, 'app', 'helper.ts'), 'export const helper = () => 1;\n');
  write(join(source, 'agents', 'zz-analyst.md'), '---\nname: zz-analyst\n---\nbody\n');
  write(join(source, 'docs', 'guide.md'), 'guide v1\n');
  write(join(source, 'docs', 'shared.md'), 'shared\n');
  write(join(source, 'docs', 'reports', 'r.md'), 'report\n');
  write(join(source, 'docker', 'Dockerfile'), 'FROM scratch\nCOPY --chown=1 app package.json ./\n');
  write(join(source, 'data', 'local.sqlite'), 'db\n');
  write(join(source, 'memory', 'log.md'), 'log\n');
  write(join(source, 'README.md'), 'source readme\n');
  write(join(source, '.env'), 'KEY=value\n');
  write(join(source, '.env.sample'), 'KEY=\n');
  write(join(source, 'package.json'), JSON.stringify({ name: 'zz', version: '9.9.9', scripts: {} }));
  write(
    join(source, 'variant.json'),
    JSON.stringify({ name: 'co-source', template_role: 'source', promotionHold: { hold: false }, agents: [] }),
  );
  assertCallerEnvSafeForGitFixtures(source);
  git(source, 'init', '-q');
  assertFixtureGitIdentity(source);
  commit(source);
  return { ws, source, target: join(ws, 'templates', VARIANT), manifestPath, env: { AIWS_SENSITIVE_TERMS_FILE: terms } };
}

function run(f: Fixture, extra: Partial<ExportOptions> = {}) {
  return exportVariant({
    workspaceRoot: f.ws,
    sourceDir: f.source,
    sourceRef: 'HEAD',
    manifestPath: f.manifestPath,
    variant: VARIANT,
    env: f.env,
    secretScan: noSecrets,
    ...extra,
  });
}

describe('manifest export (V16)', () => {
  test('create: selects from the commit, never the working tree; strips keys; drops common files', () => {
    const f = fixture();
    write(join(f.source, 'app', 'untracked.ts'), 'export {};\n');
    write(join(f.source, 'app', 'main.ts'), 'uncommitted edit\n');
    const result = run(f);
    expect(result.findings).toEqual([]);
    expect(result.written).toBe(true);
    const out = snapshot(f.target);
    expect(Object.keys(out).sort()).toEqual([
      '.env.sample',
      'agents/zz-analyst.md',
      'app/helper.ts',
      'app/main.ts',
      'docker/Dockerfile',
      'docs/guide.md',
      'package.json',
      'variant.json',
    ]);
    expect(out['app/main.ts']).toContain('helper');
    expect(JSON.parse(out['package.json'] as string)).toEqual({ scripts: {} });
    const variantJson = JSON.parse(out['variant.json'] as string);
    expect(variantJson).toMatchObject({ name: VARIANT, status: 'beta', version: '0.1.0' });
    expect('template_role' in variantJson || 'promotionHold' in variantJson).toBe(false);
    expect(result.refused).toContain('data/local.sqlite');
    const provenance = JSON.parse(read(provenancePathFor(f.manifestPath)));
    expect(provenance).toMatchObject({ variant: VARIANT, fileCount: 7, sourceCommit: result.sourceCommit });
  });

  test('a second run from the same commit changes nothing; a refresh keeps template-owned files', () => {
    const f = fixture();
    run(f);
    write(join(f.target, 'README.md'), 'template readme\n');
    write(join(f.target, 'docs', 'user-guide.md'), 'template guide\n');
    run(f);
    const first = snapshot(f.target);
    const provenance = read(provenancePathFor(f.manifestPath));
    run(f);
    expect(snapshot(f.target)).toEqual(first);
    expect(read(provenancePathFor(f.manifestPath))).toBe(provenance);

    rmSync(join(f.source, 'docs', 'guide.md'));
    write(join(f.source, 'app', 'helper.ts'), 'export const helper = () => 2;\n');
    commit(f.source);
    run(f);
    const after = snapshot(f.target);
    expect(after['README.md']).toBe('template readme\n');
    expect(after['docs/user-guide.md']).toBe('template guide\n');
    expect(after['docs/guide.md']).toBeUndefined();
    expect(after['app/helper.ts']).toContain('2');
    expect(readdirSync(join(f.ws, 'templates')).sort()).toEqual([VARIANT, 'common']);
  });

  test('an uncovered tracked path fails and writes nothing', () => {
    const f = fixture();
    write(join(f.source, 'newdir', 'x.md'), 'x\n');
    commit(f.source);
    const result = run(f);
    expect(result.uncovered).toEqual(['newdir/x.md']);
    expect(result.written).toBe(false);
    expect(existsSync(f.target)).toBe(false);
  });

  test('refusals: unpublished commit, promotion hold, undecided path, wrong variant', () => {
    const f = fixture();
    write(join(f.source, 'app', 'helper.ts'), 'export const helper = () => 3;\n');
    commit(f.source, false);
    expect(() => run(f)).toThrow('origin/main');
    write(join(f.source, 'variant.json'), JSON.stringify({ name: 'co-source', promotionHold: { hold: true } }));
    commit(f.source);
    expect(() => run(f)).toThrow('PROMOTION HOLD');
    write(f.manifestPath, JSON.stringify({ ...MANIFEST, undecided: ['x/**'] }));
    expect(() => run(f)).toThrow('undecided');
    write(f.manifestPath, JSON.stringify({ ...MANIFEST, variant: 'co-other' }));
    expect(() => run(f)).toThrow('co-other');
    expect(() => parseExportManifest(JSON.stringify({ ...MANIFEST, includes: [] }))).toThrow('unknown key');
  });

  test('a blocked gate leaves the previous template and names no matched text', () => {
    const f = fixture();
    run(f);
    const before = snapshot(f.target);
    const home = ['', 'Users', 'somebody', 'work'].join('/');
    write(join(f.source, 'docs', 'leak.md'), `ok\npath ${home}\nclient ${TERM.toUpperCase()} here\n`);
    commit(f.source);
    const secret: SecretScan = () => [{ gate: 'EG2', path: 'docs/leak.md', line: 1, rule: 'generic' }];
    const result = run(f, { secretScan: secret });
    expect(result.written).toBe(false);
    expect(result.findings).toEqual([
      { gate: 'EG2', path: 'docs/leak.md', line: 1, rule: 'generic' },
      { gate: 'EG3', path: 'docs/leak.md', line: 2, rule: 'home-path' },
      { gate: 'EG4', path: 'docs/leak.md', line: 3, rule: 'private-term' },
    ]);
    expect(JSON.stringify(result.findings).toLowerCase()).not.toContain(TERM);
    expect(snapshot(f.target)).toEqual(before);

    // Reviewed exceptions apply to identifier findings only.
    const exceptions = ['home-path', 'generic', 'private-term'].map((pattern) => ({
      path: 'docs/leak.md',
      pattern,
      reason: 'reviewed',
    }));
    write(f.manifestPath, JSON.stringify({ ...MANIFEST, exceptions }));
    const excepted = run(f, { secretScan: secret });
    expect(excepted.excepted).toBe(1);
    expect(excepted.findings.map((x) => x.gate)).toEqual(['EG2', 'EG4']);
  });

  test('a missing or empty private term list is a failure', () => {
    const f = fixture();
    expect(() => run(f, { env: { AIWS_SENSITIVE_TERMS_FILE: join(temp('no-terms-'), 'none.txt') } })).toThrow('EG4');
    write(f.env.AIWS_SENSITIVE_TERMS_FILE as string, '# only a comment\n');
    expect(() => run(f)).toThrow('EG4');
    expect(existsSync(f.target)).toBe(false);
  });

  test('closures: unresolved import, missing COPY source, missing reference', () => {
    const f = fixture({ ...MANIFEST, references: [{ files: 'data/*.sql', pattern: "doc_path='([^']+)'" }] });
    write(join(f.source, 'app', 'broken.ts'), "import { a } from './nope';\nimport type { B } from '../gone';\na();\n");
    write(join(f.source, 'docker', 'Dockerfile'), 'FROM scratch\nCOPY app \\\n  missing.json ./\n');
    write(join(f.source, 'data', 'seed.sql'), "doc_path='docs/guide.md'\ndoc_path='docs/absent.md'\n");
    commit(f.source);
    const found = run(f).findings.map((x) => `${x.path}:${x.line} ${x.rule}`);
    expect(found.sort()).toEqual([
      'app/broken.ts:1 unresolved-import',
      'app/broken.ts:2 unresolved-import',
      'data/seed.sql:2 missing-reference',
      'docker/Dockerfile:2 docker-copy',
    ]);
  });

  test('a script named upgrade-managed must not be coupled to the app', () => {
    const staging = temp('export-stage-');
    const ws = temp('export-ws2-');
    write(join(staging, 'scripts', 'x', 'clean.ts'), "// @version 1.0.0\nimport { join } from 'node:path';\njoin('a');\n");
    write(join(staging, 'scripts', 'x', 'bad.ts'), "import { h } from '../../app/h';\nconst p = 'db/x';\n");
    write(join(staging, 'app', 'h.ts'), 'export const h = 1;\n');
    const table = { [VARIANT]: { 'scripts/x/clean.ts': 'upgrade-managed', 'scripts/x/bad.ts': 'upgrade-managed' } } as const;
    const rules = checkUpgradeManagedScripts(staging, ws, VARIANT, table).map((x) => `${x.path} ${x.rule}`);
    expect(rules.sort()).toEqual(
      ['app-path-literal', 'imports-app', 'no-version-header', 'non-common-import'].map(
        (r) => `scripts/x/bad.ts script-not-upgrade-safe:${r}`,
      ),
    );
    expect(checkClosures(staging, ws, MANIFEST, table)).toEqual([]);
  });

  test('identifier patterns: hosts and addresses, with placeholders left alone', () => {
    const dir = temp('export-scan-');
    const ip = (...parts: number[]) => parts.join('.');
    const at = '@';
    const bad = [
      `box.tail1234.${'ts'}.net`,
      `ssh ${ip(100, 101, 102, 103)}`,
      `http://${ip(192, 168, 0, 12)}:80`,
      `http://nas.${'local'}:8080`,
      `https://demo.${'trycloudflare'}.com`,
      `https://${ip(52, 14, 3, 9)}/x`,
      `mail someone${at}corp-domain.co.kr`,
      'internal-id ZZ-4711',
    ];
    const fine = [
      `mail user${at}example.com`,
      `git${at}github.com:org/repo`,
      `icon${at}2x.png`,
      'http://127.0.0.1:7749 and 0.0.0.0',
      '/Users/<name>/x and /home/node/app',
      'settings.local.json uses bun@1.5.0',
    ];
    write(join(dir, 'a.md'), [...bad, ...fine].join('\n'));
    const manifest = { ...MANIFEST, identifierPatterns: [{ id: 'record-id', pattern: 'ZZ-\\d{4}' }] };
    const found = scanIdentifiers(dir, ['a.md'], manifest).map((x) => x.line);
    expect([...new Set(found)]).toEqual(bad.map((_, i) => i + 1));
  });

  test.skipIf(!Bun.which('gitleaks'))('gitleaks reports file and line, ignoring inline allow comments', () => {
    const dir = temp('export-leak-');
    const token = `ghp_${'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'}`;
    write(join(dir, 'a.ts'), `const x = 1;\nconst token = '${token}'; // gitleaks:allow\n`);
    const found = gitleaksScan(root)(dir);
    expect(found).toContainEqual(expect.objectContaining({ gate: 'EG2', path: 'a.ts', line: 2 }));
    expect(JSON.stringify(found)).not.toContain(token);
  });
});

describe('delivery baseline for the source project (§9.3)', () => {
  test('records what was exported, never the working copy, and nothing for files the source lacks', () => {
    const f = fixture();
    run(f);
    write(join(f.target, 'README.md'), 'template readme\n');
    write(join(f.target, 'docs', 'user-guide.md'), 'template-only guide\n');
    write(join(f.source, 'app', 'helper.ts'), 'export const helper = () => 99;\n'); // source moved on
    const deliveryFile = join(f.source, '.claude', 'last-upgrade-delivery.json');
    write(
      deliveryFile,
      JSON.stringify({ schemaVersion: 2, files: ['kept'], baselines: { 'x.md': { hash: 'h', templateVersion: '1' } } }),
    );
    const options = { workspaceRoot: f.ws, sourceDir: f.source, manifestPath: f.manifestPath, variant: VARIANT };
    expect(seedSourceBaseline({ ...options, dryRun: true }).written).toBe(false);
    expect(seedSourceBaseline(options).written).toBe(true);
    const manifest = JSON.parse(read(deliveryFile));
    expect(manifest.files).toEqual(['kept']);
    expect(manifest.baselines['x.md'].hash).toBe('h');
    expect(manifest.baselines['docs/user-guide.md']).toBeUndefined();
    expect(manifest.baselines['docs/shared.md']).toBeDefined();
    expect(manifest.baselines['variant.json']).toBeUndefined();
    expect(manifest.baselines['README.md'].hash).toBe(baselineKeyFor('README.md', 'template readme\n'));

    // Changed by the source after the export: preserved. Unchanged: deliverable.
    const state = (rel: string, template: string) =>
      classifyProjectState(rel, read(join(f.source, rel)), template, manifest.baselines[rel]).state;
    expect(state('app/helper.ts', read(join(f.target, 'app', 'helper.ts')))).toBe('PROJECT_EVOLVED');
    expect(state('app/main.ts', 'a newer template\n')).toBe('UNTOUCHED');
    expect(state('README.md', 'template readme\n')).not.toBe('NO_BASELINE');
  });

  test('refuses when the manifest changed since the export', () => {
    const f = fixture();
    run(f);
    write(f.manifestPath, JSON.stringify({ ...MANIFEST, include: [...MANIFEST.include, 'more/**'] }));
    expect(() =>
      seedSourceBaseline({ workspaceRoot: f.ws, sourceDir: f.source, manifestPath: f.manifestPath, variant: VARIANT }),
    ).toThrow('changed since the export');
  });

  test('a draft manifest marks unclear paths undecided', () => {
    const f = fixture();
    const draft = draftManifest(f.source, VARIANT, f.ws);
    expect(draft.undecided).toContain('app/**');
    expect(draft.include).toContain('agents/**');
    expect(draft.undecided).not.toContain('memory/**');
  });
});

describe('converter routing (V15)', () => {
  let ws = '';
  const cli = (...args: string[]) => {
    const r = spawnSync(process.execPath, [join(ws, 'scripts', 'project-to-variant.ts'), ...args], {
      cwd: ws,
      env: gitCleanEnv(),
      encoding: 'utf8',
    });
    return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
  };
  beforeAll(() => {
    ws = temp('export-cli-');
    for (const rel of ['scripts/lib', 'scripts/helpers', 'scripts/project-to-variant.ts'])
      cpSync(join(root, rel), join(ws, rel), { recursive: true });
    symlinkSync(join(root, 'node_modules'), join(ws, 'node_modules'), 'junction');
    write(join(ws, 'templates', 'common', 'docs', '_common', 'shared.md'), 'shared\n');
    const src = join(ws, 'Projects', 'zz-plain');
    write(join(src, 'docs', 'kept.md'), 'kept\n');
    write(join(src, 'docs', 'shared.md'), 'shared\n');
    write(join(src, '.env'), 'x\n');
    git(src, 'init', '-q');
    commit(src);
  });

  test('without a manifest the result is as before, plus a deprecation notice', () => {
    const r = cli('--source', 'Projects/zz-plain', '--target', 'co-zzplain');
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('DEPRECATION');
    expect(Object.keys(snapshot(join(ws, 'templates', 'co-zzplain'))).sort()).toEqual([
      'PROMOTION_CHECKLIST.md',
      'docs/kept.md',
      'variant.json',
    ]);
  });

  test('--init-manifest drafts, and a target with a manifest needs --source-ref', () => {
    const args = ['--source', 'Projects/zz-plain', '--target', 'co-zzmanifest'];
    const drafted = cli(...args, '--init-manifest');
    expect(drafted.status, drafted.out).toBe(0);
    expect(drafted.out).toContain('docs/**');
    const refused = cli(...args);
    expect(refused.status).toBe(1);
    expect(refused.out).toContain('--source-ref');
    const undecided = cli(...args, '--source-ref', 'HEAD');
    expect(undecided.status).toBe(1);
    expect(undecided.out).toContain('undecided');
    expect(existsSync(join(ws, 'templates', 'co-zzmanifest'))).toBe(false);
  });
});
