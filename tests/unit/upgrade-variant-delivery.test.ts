/**
 * Engine behaviour for variant delivery classes and the template-source role
 * (design 2026-12-23-co-newbiz-variant-template-design §4.3, §9).
 *
 * The engine reads templates/ and scripts/lib/variant-delivery.ts relative to its
 * own location, so each run uses a fixture workspace: a copy of scripts/, a
 * `co-fixture` template and a delivery table written for the test.
 *
 * @version 1.0.0
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, describe, expect, test } from 'bun:test';

import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { baselineKeyFor } from '../../scripts/lib/upgrade-policy.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';

const workspaceRoot = resolve(import.meta.dir, '..', '..');
const VARIANT = 'co-fixture';

const tmpDirs: string[] = [];
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

function write(root: string, rel: string, content: string): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), content);
}
const read = (root: string, rel: string): string => readFileSync(join(root, rel), 'utf8');
const script = (version: string, body: string): string => `// @version ${version}\nexport const v = "${body}";\n`;

/** Template files the variant declares scaffold-only: [path, template, project]. */
const SCAFFOLD_ONLY: Array<[string, string, string]> = [
  ['app/web/page.ts', 'export const page = "template";\n', 'export const page = "project";\n'],
  ['app/config.json', '{ "from": "template" }\n', '{ "from": "project" }\n'],
  ['db/schema.sql', '-- template\n', '-- project\n'],
  ['docker-compose.yml', 'services: { web: { image: template } }\n', 'services: { web: { image: project } }\n'],
  ['docs/manuals/manual.md', '# Template manual\n', '# Project manual\n'],
  [`scripts/${VARIANT}/versioned.ts`, script('2.0.0', 'template'), script('1.0.0', 'project')],
  [`scripts/${VARIANT}/unversioned.ts`, 'export const u = "template";\n', 'export const u = "project";\n'],
  [`scripts/${VARIANT}/rules.json`, '{ "from": "template" }\n', '{ "from": "project" }\n'],
  ['scripts/top-level.ts', script('2.0.0', 'template'), script('1.0.0', 'project')],
];

const MANAGED = `scripts/${VARIANT}/shared.ts`;
const AGENT = 'agents/fixture-specialist.md';
const agent = (body: string): string => `---\nname: fixture-specialist\nversion: 1.0.0\n---\n\n${body}\n`;

function makeWorkspace(): string {
  // .native resolves Windows 8.3 short names in the temp path.
  const ws = realpathSync.native(mkdtempSync(join(tmpdir(), 'variant-delivery-ws-')));
  tmpDirs.push(ws);
  cpSync(join(workspaceRoot, 'scripts'), join(ws, 'scripts'), {
    recursive: true,
    filter: (src) => !src.includes('node_modules'),
  });
  // The fixture template is not a READY variant; the readiness gate is not under test.
  rmSync(join(ws, 'scripts', 'validate-variant-readiness.ts'));
  symlinkSync(join(workspaceRoot, 'node_modules'), join(ws, 'node_modules'), 'junction');
  write(
    ws,
    'scripts/lib/variant-delivery.ts',
    [
      '// @version 1.0.0',
      'export type DeliveryClass = "scaffold-only" | "add-if-missing" | "upgrade-managed";',
      'export type VariantDeliveryTable = Readonly<Record<string, Readonly<Record<string, DeliveryClass>>>>;',
      'export const VARIANT_DELIVERY: VariantDeliveryTable = {',
      `  "${VARIANT}": {`,
      '    "app/": "scaffold-only",',
      '    "db/": "scaffold-only",',
      '    "docker-compose.yml": "scaffold-only",',
      '    "docs/manuals/": "scaffold-only",',
      '    "industry-profiles/": "add-if-missing",',
      `    "scripts/${VARIANT}/": "scaffold-only",`,
      `    "${MANAGED}": "upgrade-managed",`,
      '    "scripts/top-level.ts": "scaffold-only",',
      '  },',
      '};',
      '',
    ].join('\n'),
  );
  write(ws, 'templates/VERSION', '1.0.0\n');
  write(ws, 'templates/common/docs/common-note.md', '# Common note\n');
  write(ws, 'templates/common/scripts/common-tool.ts', script('1.0.0', 'common'));
  write(
    ws,
    'templates/common/scripts/SCRIPTS.md',
    '| Script | Layer | Version | Status | Description | Deps | Source | Notes |\n|---|---|---|---|---|---|---|---|\n| `common-tool.ts` | L0+L1 | 1.0.0 | active | fixture | — | L1 | — |\n',
  );
  cpSync(join(workspaceRoot, 'docs', 'workspace-schema.json'), join(ws, 'docs', 'workspace-schema.json'));
  const tpl = `templates/${VARIANT}`;
  write(ws, `${tpl}/variant.json`, `{ "name": "${VARIANT}", "description": "fixture", "status": "beta" }\n`);
  for (const [rel, template] of SCAFFOLD_ONLY) write(ws, `${tpl}/${rel}`, template);
  write(ws, `${tpl}/${MANAGED}`, script('2.0.0', 'template'));
  write(ws, `${tpl}/${AGENT}`, agent('Template body.'));
  write(ws, `${tpl}/industry-profiles/kept.yaml`, 'from: template\n');
  write(ws, `${tpl}/industry-profiles/seeded.yaml`, 'from: template\n');
  return ws;
}

function git(cwd: string, ...args: string[]): void {
  spawnSync('git', ['-C', cwd, ...args], { env: gitCleanEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
}

/** A committed project holding older copies of every fixture file. */
function makeProject(variantJson: object, extra: Array<[string, string]> = []): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'variant-delivery-project-')));
  tmpDirs.push(dir);
  assertCallerEnvSafeForGitFixtures(dir);
  git(dir, 'init', '-q');
  assertFixtureGitIdentity(dir);
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'core.autocrlf', 'false');
  write(dir, '.claude/template-version.txt', `variant=${VARIANT}\nversion=0.0.0\ncountry=none\n`);
  write(dir, 'variant.json', `${JSON.stringify(variantJson)}\n`);
  for (const [rel, , project] of SCAFFOLD_ONLY) write(dir, rel, project);
  write(dir, MANAGED, script('1.0.0', 'project'));
  write(dir, 'industry-profiles/kept.yaml', 'from: project\n');
  for (const [rel, content] of extra) write(dir, rel, content);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'seed');
  return dir;
}

function upgrade(ws: string, project: string, ...args: string[]): { status: number; out: string } {
  const r = spawnSync('bun', [join(ws, 'scripts', 'upgrade-project.ts'), project, '--variant', VARIANT, '--yes', ...args], {
    encoding: 'utf8',
    timeout: 300000,
    env: { ...gitCleanEnv(), LC_ALL: 'C', LANG: 'C' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return { status: r.status ?? -1, out: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
}

const ws = makeWorkspace();
/** Per-test ceiling for tests that spawn the engine (slow on Windows runners). */
const SPAWN_TIMEOUT = 60000;

describe('scaffold-only paths survive an upgrade', () => {
  const project = makeProject({ name: VARIANT }, [[`scripts/${VARIANT}/project-only.ts`, script('1.0.0', 'own')]]);
  const run = upgrade(ws, project, '--prune-removed');

  test('every scaffold-only file keeps the project content', () => {
    for (const [rel, , content] of SCAFFOLD_ONLY) expect(read(project, rel), `${rel}\n${run.out}`).toBe(content);
  });

  test('the named upgrade-managed script and the variant agent are delivered', () => {
    expect(read(project, MANAGED)).toBe(script('2.0.0', 'template'));
    expect(read(project, AGENT)).toBe(agent('Template body.'));
  });

  test('add-if-missing seeds an absent file and keeps an existing one', () => {
    expect(read(project, 'industry-profiles/seeded.yaml')).toBe('from: template\n');
    expect(read(project, 'industry-profiles/kept.yaml')).toBe('from: project\n');
  });

  test('one summary line, no unclassified or drift row, nothing scaffold-only pruned', () => {
    expect(run.out).toContain('SKIPPED (scaffold-only)');
    expect(run.out).not.toContain('UNCLASSIFIED scripts/');
    expect(run.out).not.toContain('REGISTRY DRIFT');
    expect(existsSync(join(project, `scripts/${VARIANT}/project-only.ts`))).toBe(true);
  });
});

describe('template source: temporary build-time state', () => {
  test('while the role is set the project receives templates/common only', () => {
    const project = makeProject({ name: VARIANT, template_role: 'source' });
    const run = upgrade(ws, project);
    expect(run.out).toContain('template_role: "source"');
    expect(read(project, MANAGED)).toBe(script('1.0.0', 'project'));
    expect(existsSync(join(project, AGENT))).toBe(false);
    expect(existsSync(join(project, 'industry-profiles/seeded.yaml'))).toBe(false);
    expect(read(project, 'docs/common-note.md')).toBe('# Common note\n');
  }, SPAWN_TIMEOUT);

  // Finished template. An unversioned file that differs from the template is
  // overwritten when it has no delivery baseline; the baseline recorded at the
  // export commit is what protects work the source did after the export.
  const ASSET = 'python/engine.py';
  const exported = 'RATE = 1\n';
  const newer = 'RATE = 2  # changed in the source after the export\n';
  write(ws, `templates/${VARIANT}/${ASSET}`, exported);

  function finishedSource(withBaseline: boolean): string {
    const manifest = {
      schemaVersion: 2,
      timestamp: 'test',
      project: 'fixture',
      templateVersion: '1.0.0',
      templateSha: '',
      baseSha: '',
      files: [ASSET],
      baselines: { [ASSET]: { hash: baselineKeyFor(ASSET, exported), templateVersion: '1.0.0' } },
      decisions: [],
    };
    const extra: Array<[string, string]> = [[ASSET, newer]];
    if (withBaseline) extra.push(['.claude/last-upgrade-delivery.json', `${JSON.stringify(manifest, null, 2)}\n`]);
    return makeProject({ name: VARIANT }, extra);
  }

  test('without a baseline the newer source file would be overwritten, and the dry run says so', () => {
    const project = finishedSource(false);
    const dry = upgrade(ws, project, '--dry-run');
    expect(dry.out, dry.out).toContain(`UPDATE ${ASSET}`);
    expect(read(project, ASSET)).toBe(newer);
  }, SPAWN_TIMEOUT);

  test('with a baseline at the export commit the newer source file is preserved', () => {
    const project = finishedSource(true);
    const dry = upgrade(ws, project, '--dry-run');
    expect(dry.out, dry.out).toContain(`project-evolved, template unchanged): ${ASSET}`);

    const run = upgrade(ws, project);
    expect(read(project, ASSET), run.out).toBe(newer);
    // Unchanged elsewhere: an ordinary target receives the variant again.
    expect(read(project, AGENT)).toBe(agent('Template body.'));
  }, SPAWN_TIMEOUT);
});
