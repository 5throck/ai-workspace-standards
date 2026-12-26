/**
 * Engine behaviour for variant delivery classes and the template-source role
 * (design 2026-12-23-co-newbiz-variant-template-design §4.3, §9).
 *
 * The engine reads templates/ and scripts/lib/variant-delivery.ts relative to its
 * own location, so each run uses a fixture workspace: a copy of scripts/, a
 * `co-fixture` template and a delivery table written for the test.
 *
 * @version 1.1.0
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

const skill = (name: string, version: string, body: string): string =>
  `---\nname: ${name}\nversion: ${version}\n---\n\n${body}\n`;
const frozenAgent = (version: string, body: string): string =>
  `---\nname: frozen-specialist\nversion: ${version}\n---\n\n${body}\n`;

/**
 * Scaffold-only entries owned by passes outside the script and tree lanes:
 * [template path, delivery key, template content, project content or null (absent)].
 */
const PASS_OWNED: Array<[string, string, string, string | null]> = [
  [`templates/${VARIANT}/.claude/commands/frozen.md`, '.claude/commands/frozen.md', '# template\n', '# project\n'],
  ['templates/common/skills/common-frozen/SKILL.md', 'skills/common-frozen/', skill('common-frozen', '2.0.0', 't'), skill('common-frozen', '1.0.0', 'p')],
  [`templates/${VARIANT}/skills/variant-frozen/SKILL.md`, 'skills/variant-frozen/', skill('variant-frozen', '2.0.0', 't'), skill('variant-frozen', '1.0.0', 'p')],
  [`templates/${VARIANT}/agents/frozen-specialist.md`, 'agents/frozen-specialist.md', frozenAgent('2.0.0', 't'), frozenAgent('1.0.0', 'p')],
  [`templates/${VARIANT}/LICENSE`, 'LICENSE', 'template licence\n', null],
  [`templates/${VARIANT}/procedures/frozen/procedure.yaml`, 'procedures/', 'from: template\n', null],
  [`templates/${VARIANT}/region-profiles/KR.yaml`, 'region-profiles/', 'from: template\n', null],
  ['templates/common/docs/_common/security.md', 'docs/security.md', '# template\n', '# project\n'],
  ['templates/common/.githooks/pre-commit', '.githooks/pre-commit', '#!/bin/sh\n# template\n', '#!/bin/sh\n# project\n'],
  ['templates/common/AGENTS.md', 'AGENTS.md', '# Template agents\n', '# Project agents\n'],
  ['templates/common/.env.sample', '.env.sample', 'TEMPLATE_KEY=\n', 'PROJECT_KEY=\n'],
];
/** Project paths of the PASS_OWNED rows. */
const passOwnedRel = (tpl: string): string =>
  tpl.replace(/^templates\/[^/]+\//, '').replace(/^docs\/_common\//, 'docs/');

const REFRESH = 'bun scripts/regenerate-fixture.ts';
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
      ...PASS_OWNED.map(([, key]) => `    "${key}": "scaffold-only",`),
      '  },',
      '};',
      'export const VARIANT_REFRESH: Record<string, { trigger: string; commands: string[] }> = {',
      `  "${VARIANT}": { trigger: "agents/", commands: ["${REFRESH}"] },`,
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
  for (const [rel, , template] of PASS_OWNED) write(ws, rel, template);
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

  test('a changed agent prints the refresh command of the variant', () => {
    expect(run.out).toContain(REFRESH);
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
    expect(run.out).not.toContain(REFRESH);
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

describe('scaffold-only holds in every writing pass', () => {
  const owned = PASS_OWNED.filter(([, , , project]) => project !== null).map(
    ([tpl, , , project]): [string, string] => [passOwnedRel(tpl), project!],
  );
  const absent = PASS_OWNED.filter(([, , , project]) => project === null).map(([tpl]) => passOwnedRel(tpl));
  const expectUntouched = (project: string, out: string): void => {
    for (const [rel, content] of owned) expect(read(project, rel), `${rel}\n${out}`).toBe(content);
    for (const rel of absent) expect(existsSync(join(project, rel)), `${rel}\n${out}`).toBe(false);
  };

  test('commands, skills, agents, seeds and managed files stay as the project has them', () => {
    const project = makeProject({ name: VARIANT }, owned);
    const run = upgrade(ws, project);
    expectUntouched(project, run.out);
    // Each pass skipped on its own; the restore net had nothing to do.
    expect(run.out).not.toContain('SCAFFOLD-ONLY VIOLATION');
    expect(run.out).toContain('SKIPPED (scaffold-only)');
  }, SPAWN_TIMEOUT);

  test('a writer that ignores the class is undone and fails the run', () => {
    const rogue = makeWorkspace();
    const engine = 'scripts/upgrade-project.ts';
    const marker = '// ── SCAFFOLD-ONLY VERIFY';
    const source = read(rogue, engine);
    expect(source).toContain(marker);
    write(
      rogue,
      engine,
      source.replace(
        marker,
        `writeFileSync(join(projectDir, "db/schema.sql"), "-- rogue");\nwriteFileSync(join(projectDir, "db/rogue.sql"), "-- rogue");\n${marker}`,
      ),
    );
    const project = makeProject({ name: VARIANT }, owned);
    const run = upgrade(rogue, project);
    expect(run.out).toContain('SCAFFOLD-ONLY VIOLATION db/schema.sql');
    expect(run.status).not.toBe(0);
    const manifest = JSON.parse(read(project, '.claude/last-upgrade-delivery.json')) as {
      decisions: Array<{ path: string; severity: string }>;
    };
    expect(manifest.decisions.filter((d) => d.severity === 'ERROR').map((d) => d.path)).toContain('db/schema.sql');
    expect(read(project, 'db/schema.sql')).toBe('-- project\n');
    expect(existsSync(join(project, 'db/rogue.sql'))).toBe(false);
  }, SPAWN_TIMEOUT);
});

describe('an unreliable variant.json aborts the run', () => {
  const cases: Array<[string, string, string]> = [
    ['malformed JSON', '{ "name": "co-fixture", "template_role": "source",\n', 'not valid JSON'],
    ['a name that is not the detected variant', '{ "name": "other", "template_role": "source" }\n', 'is not the detected variant'],
    ['an unknown role value', `{ "name": "${VARIANT}", "template_role": "Source" }\n`, 'template_role must be'],
  ];
  for (const [label, text, message] of cases) {
    test(label, () => {
      const project = makeProject({ name: VARIANT });
      write(project, 'variant.json', text);
      git(project, 'commit', '-qam', 'variant');
      const run = upgrade(ws, project);
      expect(run.status, run.out).toBe(1);
      expect(run.out).toContain(message);
      expect(run.out).not.toContain('Upgrade Complete');
      expect(read(project, MANAGED)).toBe(script('1.0.0', 'project'));
      expect(existsSync(join(project, AGENT))).toBe(false);
    }, SPAWN_TIMEOUT);
  }
});

describe('template source role, populated delivery table', () => {
  const extraScript = 'python/source.py';
  const newer = 'LIMIT = 2\n';
  write(ws, `templates/${VARIANT}/${extraScript}`, 'LIMIT = 1\n');

  test('dry run and apply both stay common-only and change no variant path', () => {
    const project = makeProject({ name: VARIANT, template_role: 'source' }, [[extraScript, newer]]);
    for (const args of [['--dry-run'], []]) {
      const run = upgrade(ws, project, ...args);
      // Exit status is not asserted: the bare fixture fails the security checks.
      if (args.length === 0) expect(run.out).toContain('Upgrade Complete');
      expect(run.out).toContain('template_role: "source"');
      expect(run.out).not.toContain(`UPDATE ${extraScript}`);
      expect(read(project, extraScript)).toBe(newer);
      expect(read(project, MANAGED)).toBe(script('1.0.0', 'project'));
      expect(existsSync(join(project, AGENT))).toBe(false);
    }
    expect(read(project, 'docs/common-note.md')).toBe('# Common note\n');
  }, SPAWN_TIMEOUT);

  /** A source that has since dropped the role, with or without delivery baselines. */
  function formerSource(baselined: Array<[string, string]>): string {
    const project = makeProject({ name: VARIANT, template_role: 'source' }, [[extraScript, newer]]);
    write(project, 'variant.json', `${JSON.stringify({ name: VARIANT })}\n`);
    if (baselined.length > 0) {
      const baselines = Object.fromEntries(
        baselined.map(([rel, text]) => [rel, { hash: baselineKeyFor(rel, text), templateVersion: '1.0.0' }]),
      );
      const manifest = {
        schemaVersion: 2,
        timestamp: 'test',
        project: 'fixture',
        templateVersion: '1.0.0',
        templateSha: '',
        baseSha: '',
        files: Object.keys(baselines),
        baselines,
        decisions: [],
      };
      write(project, '.claude/last-upgrade-delivery.json', `${JSON.stringify(manifest, null, 2)}\n`);
    }
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'remove role');
    return project;
  }

  test('without baselines the apply run is refused and the dry run names the files', () => {
    const project = formerSource([]);
    const dry = upgrade(ws, project, '--dry-run');
    expect(dry.out).toContain('an apply run would be refused');
    expect(dry.out).toContain(`- ${extraScript}`);
    const run = upgrade(ws, project);
    expect(run.status, run.out).toBe(1);
    expect(run.out).toContain('No project file was modified');
    expect(run.out).not.toContain('Upgrade Complete');
    expect(read(project, extraScript)).toBe(newer);
    expect(read(project, MANAGED)).toBe(script('1.0.0', 'project'));
    expect(existsSync(join(project, AGENT))).toBe(false);
  }, SPAWN_TIMEOUT);

  test('with baselines at the export commit the run proceeds and keeps the newer file', () => {
    const project = formerSource([
      [extraScript, 'LIMIT = 1\n'],
      ['python/engine.py', 'RATE = 1\n'],
      [MANAGED, script('1.0.0', 'project')],
    ]);
    const run = upgrade(ws, project);
    expect(run.out).toContain('Upgrade Complete');
    expect(read(project, extraScript)).toBe(newer);
    expect(read(project, AGENT)).toBe(agent('Template body.'));
  }, SPAWN_TIMEOUT);
});

describe('former template source: seed-only files need no delivery baseline', () => {
  const seeded = 'docs/lifecycle/agents/fixture-specialist.md';
  const skillRecord = 'docs/lifecycle/skills/fixture-skill.md';

  function run(rel: string): { dry: ReturnType<typeof upgrade>; project: string } {
    const own = makeWorkspace();
    write(own, `templates/${VARIANT}/${rel}`, '# Template record\n');
    const project = makeProject({ name: VARIANT, template_role: 'source' }, [[rel, '# Project record\n']]);
    write(project, 'variant.json', `${JSON.stringify({ name: VARIANT })}\n`);
    git(project, 'commit', '-qam', 'remove role');
    return { dry: upgrade(own, project, '--dry-run'), project };
  }

  test('a differing workspace record is not reported', () => {
    const { dry, project } = run(seeded);
    // The fixture's managed script is unbaselined too, so the gate itself still speaks.
    expect(dry.out).toContain(`- ${MANAGED}`);
    expect(dry.out).not.toContain(`- ${seeded}`);
    expect(read(project, seeded)).toBe('# Project record\n');
  }, SPAWN_TIMEOUT);

  test('a differing skill record is still reported', () => {
    const { dry } = run(skillRecord);
    expect(dry.out).toContain(`- ${skillRecord}`);
  }, SPAWN_TIMEOUT);
});

describe('backport-diff: a template source is compared with templates/common only', () => {
  test('a variant-only counterpart is not used while the role is set', () => {
    const parent = realpathSync.native(mkdtempSync(join(tmpdir(), 'variant-delivery-source-')));
    tmpDirs.push(parent);
    const project = join(parent, VARIANT);
    mkdirSync(project);
    assertCallerEnvSafeForGitFixtures(project);
    git(project, 'init', '-q');
    assertFixtureGitIdentity(project);
    git(project, 'config', 'user.email', 'test@example.com');
    git(project, 'config', 'user.name', 'Test');
    write(project, 'variant.json', `${JSON.stringify({ name: VARIANT, template_role: 'source' })}\n`);
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'seed');
    write(project, AGENT, agent('Source work.'));
    write(project, 'docs/common-note.md', '# Changed\n');
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'work');

    const run = spawnSync('bun', [join(ws, 'scripts', 'backport-diff.ts'), '--project', project, '--base', 'HEAD~1', '--json'], {
      cwd: ws,
      encoding: 'utf8',
      env: gitCleanEnv(),
    });
    const out = `${run.stdout}\n${run.stderr}`;
    const [report] = JSON.parse(run.stdout.slice(run.stdout.indexOf('[\n')));
    const counterpart = (file: string): string | null =>
      report.rows.find((r: { file: string }) => r.file === file)?.counterpart?.replace(/\\/g, '/') ?? null;
    expect(counterpart(AGENT), out).toBeNull();
    expect(counterpart('docs/common-note.md'), out).toBe('templates/common/docs/common-note.md');
  }, SPAWN_TIMEOUT);
});
