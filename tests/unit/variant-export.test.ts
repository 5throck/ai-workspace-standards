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
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';

import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { baselineKeyFor, classifyProjectState } from '../../scripts/lib/upgrade-policy.ts';
import {
  applyExceptions,
  checkClosures,
  checkUpgradeManagedScripts,
  deniedByBuiltin,
  draftManifest,
  exportVariant,
  gitleaksScan,
  manifestPathFor,
  parseExportManifest,
  provenancePathFor,
  runGates,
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

  test('closures: a shebang file is read, and an installed dependency is not a template file', () => {
    const f = fixture();
    write(
      join(f.source, 'app', 'cli.ts'),
      "#!/usr/bin/env bun\nimport '../node_modules/dep/index.js';\nimport './nope';\nimport '../node_modules/../app/gone';\n",
    );
    commit(f.source);
    expect(run(f).findings.map((x) => `${x.path}:${x.line} ${x.rule}`).sort()).toEqual([
      'app/cli.ts:3 unresolved-import',
      'app/cli.ts:4 unresolved-import',
    ]);
  });

  test('a pinned exception covers that line only', () => {
    const staging = temp('export-pin-');
    write(join(staging, 'a.ts'), '  reviewed line\nother line\n');
    const pinned = {
      ...MANIFEST,
      exceptions: [
        {
          path: 'a.ts',
          pattern: 'lan-address',
          reason: 'fixture',
          lines: [createHash('sha256').update('reviewed line').digest('hex')],
        },
      ],
    };
    const findings = [1, 2].map((line) => ({ gate: 'EG3' as const, path: 'a.ts', line, rule: 'lan-address' }));
    expect(applyExceptions(findings, pinned, staging)).toEqual({ open: [findings[1]!], excepted: 1, unused: [] });
  });

  test('a secret exception covers one value of one rule in one file', () => {
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    const finding = (path: string, rule: string, value: string) => ({
      gate: 'EG2' as const,
      path,
      line: 1,
      rule,
      valueSha256: hash(value),
    });
    const manifest = {
      ...MANIFEST,
      secretExceptions: [
        { path: 'a.ts', rule: 'generic-api-key', values: [hash('s1.reviewed')], reason: 'key name', reviewer: 'r' },
      ],
    };
    const covered = finding('a.ts', 'generic-api-key', 's1.reviewed');
    const rest = [
      finding('a.ts', 'generic-api-key', 's1.changed'),
      finding('b.ts', 'generic-api-key', 's1.reviewed'),
      finding('a.ts', 'jwt', 's1.reviewed'),
      // No hash (a binary or ignore-file finding) is never excepted.
      { gate: 'EG2' as const, path: 'a.ts', rule: 'generic-api-key' },
    ];
    expect(applyExceptions([covered, ...rest], manifest, temp('export-none-'))).toEqual({ open: rest, excepted: 1, unused: [] });
    // The older, unpinned exception list still cannot cover a secret.
    const pathOnly = { ...MANIFEST, exceptions: [{ path: 'a.ts', pattern: 'generic-api-key', reason: 'r' }] };
    expect(applyExceptions([covered], pathOnly, temp('export-none-')).excepted).toBe(0);
  });

  test('pins that match nothing are reported', () => {
    const staging = temp('export-unused-');
    write(join(staging, 'a.ts'), 'reviewed line\n');
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    const manifest = {
      ...MANIFEST,
      exceptions: [
        { path: 'a.ts', pattern: 'lan-address', reason: 'r', lines: [hash('reviewed line'), hash('gone line')] },
        { path: 'gone.ts', pattern: 'email', reason: 'r' },
      ],
      secretExceptions: [
        { path: 'a.ts', rule: 'jwt', values: [hash('kept'), hash('gone')], reason: 'r', reviewer: 'r' },
      ],
    };
    const findings = [
      { gate: 'EG3' as const, path: 'a.ts', line: 1, rule: 'lan-address' },
      { gate: 'EG2' as const, path: 'a.ts', line: 1, rule: 'jwt', valueSha256: hash('kept') },
    ];
    expect(applyExceptions(findings, manifest, staging).unused).toEqual([
      `a.ts lan-address ${hash('gone line').slice(0, 12)}`,
      'gone.ts email',
      `a.ts jwt ${hash('gone').slice(0, 12)}`,
    ]);
  });

  test('a secret exception needs an exact path, value hashes, reason and reviewer', () => {
    const entry = { path: 'app/[id]/a.ts', rule: 'generic-api-key', values: ['0'.repeat(64)], reason: 'r', reviewer: 'r' };
    const parse = (change: Record<string, unknown>) =>
      parseExportManifest(JSON.stringify({ ...MANIFEST, secretExceptions: [{ ...entry, ...change }] }));
    expect(parse({}).secretExceptions).toHaveLength(1);
    for (const change of [
      { path: 'app/**' },
      { path: 'app/*.ts' },
      { rule: '*' },
      { values: [] },
      { values: ['s1.reviewed'] },
      { values: undefined },
      { reason: '' },
      { reviewer: undefined },
      { line: 1 },
    ])
      expect(() => parse(change), JSON.stringify(change)).toThrow('secretException');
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

  test('a real-shaped project record id is a finding, a synthetic one is not', () => {
    const dir = temp('export-record-id-');
    const id = (prefix: string, tail: string) => `${prefix}-${tail}`;
    const bad = [
      `project ${id('PRJ', 'AB12CD')} is open`,
      `docs/${id('prj', 'ab12cd')}-draft.md`,
      `[${id('PRJ', 'QRSTVW')}]`,
    ];
    const fine = [
      id('PRJ', 'EXAMP1'),
      id('PRJ', 'ZZZZZZ'),
      id('PRJ', 'GOLDEN'),
      id('PRJ', 'DELTEST'),
      id('PRJ', 'EXAMPLE-1'),
      id('prj', 'header'),
      id('prj', 'examp2'),
      id('XPRJ', 'AB12CD'),
    ];
    write(join(dir, 'a.md'), [...bad, ...fine].join('\n'));
    const found = scanIdentifiers(dir, ['a.md'], MANIFEST);
    expect(found.map((x) => `${x.line} ${x.rule}`)).toEqual(bad.map((_, i) => `${i + 1} project-record-id`));
  });

  test.skipIf(!Bun.which('gitleaks'))('gitleaks reports file and line, ignoring inline allow comments', () => {
    const dir = temp('export-leak-');
    const token = `ghp_${'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'}`;
    write(join(dir, 'a.ts'), `const x = 1;\nconst token = '${token}'; // gitleaks:allow\n`);
    const found = gitleaksScan()(dir);
    expect(found).toContainEqual(expect.objectContaining({ gate: 'EG2', path: 'a.ts', line: 2 }));
    expect(JSON.stringify(found)).not.toContain(token);
  });

  test.skipIf(!Bun.which('gitleaks'))('a 64-hex key is flagged although the repository configs allow that shape', () => {
    const dir = temp('export-hex-');
    // Derived at run time: random-looking, the same on every run, and not in this file.
    const key = createHash('sha256').update('synthetic export gate key').digest('hex');
    write(join(dir, 'a.ts'), `const api_key = "${key}";\n`);
    expect(gitleaksScan()(dir)).toContainEqual(
      expect.objectContaining({ path: 'a.ts', rule: 'generic-api-key', valueSha256: createHash('sha256').update(key).digest('hex') }),
    );
  });

  test.skipIf(!Bun.which('gitleaks'))('a pinned value passes; a different value at the same path fails', () => {
    const dir = temp('export-pinned-');
    const token = (tail: string) => `ghp_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7${tail}`;
    write(join(dir, 'a.ts'), `const token = '${token('R8')}';\n`);
    const scan = gitleaksScan();
    const [first] = scan(dir);
    expect(first!.valueSha256).toBe(createHash('sha256').update(token('R8')).digest('hex'));
    const manifest = {
      ...MANIFEST,
      secretExceptions: [
        ...new Map(scan(dir).map((f) => [f.rule, f])).values(),
      ].map((f) => ({ path: f.path, rule: f.rule, values: [f.valueSha256!], reason: 'fixture', reviewer: 'test' })),
    };
    expect(applyExceptions(scan(dir), manifest, dir).open).toEqual([]);
    write(join(dir, 'a.ts'), `const token = '${token('S9')}';\n`);
    expect(applyExceptions(scan(dir), manifest, dir).open.length).toBeGreaterThan(0);
  });
});

/** A one-member zip, the container of xlsx, docx and jar files. */
function zip(name: string, text: string): Buffer {
  const data = Buffer.from(text);
  const crc = Bun.hash.crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + name.length, 12);
  end.writeUInt32LE(30 + name.length + data.length, 16);
  return Buffer.concat([local, Buffer.from(name), data, central, Buffer.from(name), end]);
}

const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');
const fakeToken = () => `ghp_${'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'}`;
const fakeMail = () => ['someone', 'corp-domain.co.kr'].join('@');

/** Run every gate on a staging tree made of `files`. */
function gate(files: Record<string, string | Buffer>, extra: Partial<ExportManifest> = {}, terms = [TERM]) {
  const staging = temp('export-gate-');
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(staging, rel)), { recursive: true });
    writeFileSync(join(staging, rel), content);
  }
  const list = join(temp('export-gate-terms-'), 'terms.txt');
  write(list, `${terms.join('\n')}\n`);
  return runGates(staging, {
    workspaceRoot: temp('export-gate-ws-'),
    manifest: { ...MANIFEST, ...extra },
    env: { AIWS_SENSITIVE_TERMS_FILE: list },
    secretScan: noSecrets,
  }).open.map((f) => `${f.path} ${f.gate} ${f.rule}`);
}

describe('content the scans cannot read plainly', () => {
  test('UTF-16 text is decoded and scanned', () => {
    const le = Buffer.from(`\ufeff${fakeMail()}\n${TERM}\n`, 'utf16le');
    const be = Buffer.from(le).swap16();
    expect(gate({ 'a.txt': le, 'b.txt': be }).sort()).toEqual([
      'a.txt EG3 email',
      'a.txt EG4 private-term',
      'b.txt EG3 email',
      'b.txt EG4 private-term',
    ]);
  });

  test('any other NUL or non-UTF-8 file fails unless reviewed by content hash', () => {
    const nul = Buffer.from('\0data\n');
    const latin1 = Buffer.from([0x63, 0x61, 0x66, 0xe9]);
    const files = { 'a.txt': nul, 'b.txt': latin1 };
    expect(gate(files).sort()).toEqual(['a.txt EG2 unreviewed-binary', 'b.txt EG2 unreviewed-binary']);
    const reviewedBinaries = [{ reason: 'reviewed', files: { 'a.txt': sha256(nul), 'b.txt': sha256(latin1) } }];
    expect(gate(files, { reviewedBinaries })).toEqual([]);
    expect(gate({ 'a.txt': Buffer.from('\0changed') }, { reviewedBinaries })).toEqual(['a.txt EG2 unreviewed-binary']);
  });

  test('compressed files need a reviewed entry and their members are scanned', () => {
    const files = {
      'a.gz': gzipSync(`${fakeMail()} ${TERM}`),
      'b.xlsx': zip('sheet.xml', `<c>${TERM}</c>`),
      'c.pdf': Buffer.from('%PDF-1.4\n'),
    };
    const reviewedBinaries = [
      { reason: 'reviewed', files: Object.fromEntries(Object.entries(files).map(([r, c]) => [r, sha256(c)])) },
    ];
    expect(gate(files, { reviewedBinaries }).sort()).toEqual([
      'a.gz EG3 email',
      'a.gz EG4 private-term',
      'b.xlsx EG4 private-term',
    ]);
    expect(gate({ 'c.pdf': files['c.pdf'] })).toEqual(['c.pdf EG2 unreviewed-binary']);
  });

  test('the export lists unreviewed binaries with hashes; a reason is mandatory', () => {
    const f = fixture();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]);
    writeFileSync(join(f.source, 'docs', 'img.png'), png);
    commit(f.source);
    const result = run(f);
    expect(result.written).toBe(false);
    expect(result.unreviewedBinaries).toEqual({ 'docs/img.png': sha256(png) });
    const reviewedBinaries = [{ reason: 'screenshot, reviewed', files: result.unreviewedBinaries }];
    write(f.manifestPath, JSON.stringify({ ...MANIFEST, reviewedBinaries }));
    expect(run(f).written).toBe(true);
    for (const bad of [
      { reason: '', files: result.unreviewedBinaries },
      { reason: 'r', files: { 'docs/img.png': 'abc' } },
    ])
      expect(() => parseExportManifest(JSON.stringify({ ...MANIFEST, reviewedBinaries: [bad] }))).toThrow(
        'reviewedBinaries',
      );
  });

  test('environment and credential files are denied in any case', () => {
    const denied = ['.ENV', '.Env.local', '.envrc', '.netrc', '_netrc', 'prod.env', 'conf/PROD.ENV', 'Node_Modules/x.js'];
    expect(denied.filter((rel) => !deniedByBuiltin(rel))).toEqual([]);
    expect(['.env.sample', 'app/environment.ts', 'env/readme.md'].filter(deniedByBuiltin)).toEqual([]);
  });

  test('private terms match inside identifiers and escapes', () => {
    const escaped = `\\u007a${TERM.slice(1)}`;
    const files = {
      'a.ts': `const ${TERM}_id = 1;\nconst my${TERM}Client = 2;\n`,
      'b.json': `{"n":"${escaped}"}\n`,
      'c.json': `{"m":"someone\\u0040corp-domain.co.kr"}\n`,
      'd.ts': 'const qxzId = 1;\nconst myQxz_2 = 1;\nconst QXZClient = 1;\nconst aqxzb = 1;\n',
    };
    const found = gate(files, {}, [TERM, 'qxz']);
    expect(found.filter((f) => f.startsWith('a.ts'))).toHaveLength(2);
    expect(found).toContain('b.json EG4 private-term');
    expect(found).toContain('c.json EG3 email');
    // A short term matches at identifier boundaries only.
    expect(found.filter((f) => f.startsWith('d.ts'))).toHaveLength(3);
  });

  test('the provenance record does not claim the manual gate passed', () => {
    const f = fixture();
    run(f);
    expect(JSON.parse(read(provenancePathFor(f.manifestPath))).gates.EG5).toStartWith('NOT CHECKED');
  });

  test.skipIf(!Bun.which('gitleaks'))('gitleaks has no path exceptions and reads UTF-16 and archives', () => {
    const dir = temp('export-leak-paths-');
    const line = `const token = '${fakeToken()}';\n`;
    const files: Record<string, string | Buffer> = {
      'app/bun.lock': line,
      'app/package-lock.json': line,
      'app/vendor/github.com/x.js': line,
      'app/a.min.js': line,
      'app/a.svg': line,
      'app/b.pdf': line,
      'app/u16.txt': Buffer.from(`\ufeff${line}`, 'utf16le'),
      'app/c.gz': gzipSync(line),
      'app/d.xlsx': zip('sheet.xml', line),
    };
    for (const [rel, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), content);
    }
    const found = gitleaksScan()(dir);
    expect([...new Set(found.map((f) => f.path))].sort()).toEqual(Object.keys(files).sort());
    expect(JSON.stringify(found)).not.toContain(fakeToken());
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
