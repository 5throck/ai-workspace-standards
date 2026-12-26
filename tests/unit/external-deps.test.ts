/**
 * Tests for scripts/lib/external-deps.ts — the generic external-dependency
 * machinery (design docs/designs/2026-11-07-external-deps-machinery-design.md):
 *
 *   §4.1  manifest parsing + validation (schema drift, bad install_dir, unknown
 *         propagation value, non-https repos, placeholder resolution)
 *   §4.2  E2E scaffold fetch WITHOUT network — a fixture git repo is created in
 *         a temp dir (git init + one commit + tag v6.8.0) and consumed through a
 *         file:// path in the install command (parseExternalDepsManifest's
 *         allowLocalRepos opt-in is test-only — production scripts never enable
 *         it). Assertions: clone lands in install_dir, manifest commit filled,
 *         gitignore line appended, WARN-not-fail on a bogus repo, strict fails.
 *   §4.3  upgrade update pass core: newer tag detected via ls-remote on the
 *         fixture repo, compat test pass moves the pin, compat test fail holds,
 *         dry-run semantics (no writes) are the pass's own concern — here the
 *         lib primitives are pinned.
 *   §4.4  vendoring-guard detection (D4) + gitignore coverage logic (D5).
 *
 * v1.1.0 (external-deps standard design §7, T-20261107-005): schema v2 parse
 * + per-field rejections, v1 dual parse, license classes (allow / review /
 * review-standalone / deny incl. unknown + NOASSERTION, OR/AND/WITH
 * expressions), R3 install_dir collision + convention, E5 pre-install gate in
 * the scaffold fetch, verify checks V1-V9 against local fixture repos, and the
 * v1 → v2 migration.
 *
 * Fixture repos are cleaned per run. NO network: every git call targets a
 * local fixture (file:// or plain path).
 *
 * v1.1.1: fixture git calls run with a stripped GIT_* env + private config
 * (stray-commit incident under the pre-push hook context).
 * @version 1.2.0
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';

// Test-process git isolation: a git hook context (pre-push) exports GIT_DIR /
// GIT_WORK_TREE, which the library's own git() calls would inherit and resolve
// to the OUTER repository (stray-commit incident 2026-11-07; three fixture
// verify/install failures reproduced with GIT_DIR set). Strip them from the
// test process before any test runs; the per-call GIT_ENV below is the second
// layer.
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR', 'GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete process.env[k];
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';
import {
  parseExternalDepsManifest,
  mergeExternalDepsManifests,
  resolveInstallArgv,
  resolveCompatTestArgv,
  tokenizeCommand,
  installDependency,
  checkUpstreamTags,
  checkPinDrift,
  runCompatibilityTest,
  isNewerTag,
  isGitignoreCovered,
  ensureGitignoreCoverage,
  readGitignore,
  findVendoredInstallDirs,
  isUnderAnyInstallDir,
  extractInstallDirsLoose,
  fetchProjectExternalDeps,
  classifyLicenseExpression,
  evaluateLicensePolicy,
  evaluateInstallDirConvention,
  findInstallDirCollision,
  preInstallGate,
  verifyProjectExternalDeps,
  scanExcludedComponents,
  migrateManifestV1ToV2,
  isLegacyV1WithEntries,
  EXTERNAL_DEP_LICENSE_POLICY,
  ENTRY_FIELDS_V2,
  KNOWN_MARKET_SCOPES,
  V2_CONTRACT_FIELDS,
  type ExternalDepEntry,
  type ExternalDepsManifest,
  type UpstreamTagCheck,
  classifyInstallArgv0,
  classifySeedDivergence,
  resolveSeedTarget,
  readLockedIntegrity,
  seedPinAnchors,
} from '../../scripts/lib/external-deps.ts';

// ── fixture helpers ────────────────────────────────────────────────────────────

let scratchRoot = '';

// Fixture git calls NEVER resolve to the outer repository: strip every GIT_*
// variable the surrounding hook/CI context may export and run with a private
// config (stray-commit incident 2026-11-07 under the dev-sync pre-push hook).
const GIT_PASSTHROUGH = ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'protocol.file.allow=always'];
const GIT_ENV: Record<string, string> = (() => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (!k.startsWith('GIT_')) env[k] = v as string;
  env['GIT_CONFIG_GLOBAL'] = '/dev/null';
  env['GIT_CONFIG_SYSTEM'] = '/dev/null';
  return env;
})();

function git(args: string[], cwd: string): void {
  const argv = ['git', ...args];
  if (['add', 'commit', 'tag', 'checkout', 'init'].includes(args[0])) argv.splice(1, 0, ...GIT_PASSTHROUGH);
  const r = Bun.spawnSync(argv, { cwd, stdout: 'pipe', stderr: 'pipe', env: GIT_ENV });
  if (r.exitCode !== 0) {
    throw new Error(`git ${args.join(' ')} failed (exit ${r.exitCode}): ${r.stderr.toString()}`);
  }
}

/** Tiny local fixture repo: one commit tagged v6.8.0, a second tagged v6.9.0. */
function createFixtureRepo(dir: string, opts: { secondTag?: boolean; thirdTag?: boolean } = {}): string {
  fs.mkdirSync(dir, { recursive: true });
  // Fixture-suite self-assertion (spec 2026-11-09-repo-integrity-mode1-detector-design
  // §3.5): FM1 first (hostile caller env fails LOUDLY pre-write), FM2 right after init.
  assertCallerEnvSafeForGitFixtures(dir);
  git(['init', '-q'], dir);
  assertFixtureGitIdentity(dir);
  fs.writeFileSync(path.join(dir, 'README.md'), '# fixture\n');
  git(['add', '-A'], dir);
  git(['-c', 'user.email=fixture@test', '-c', 'user.name=Fixture', 'commit', '-q', '-m', 'v6.8.0 content'], dir);
  git(['tag', 'v6.8.0'], dir);
  if (opts.secondTag !== false) {
    fs.writeFileSync(path.join(dir, 'extra.txt'), 'newer\n');
    git(['add', '-A'], dir);
    git(['-c', 'user.email=fixture@test', '-c', 'user.name=Fixture', 'commit', '-q', '-m', 'v6.9.0 content'], dir);
    git(['tag', 'v6.9.0'], dir);
  }
  if (opts.thirdTag) {
    // U-20261129-006: a third tag makes upstream >1 semver step ahead of the
    // v6.8.0 pin — the shape that exposed the inverted-selector defect.
    fs.writeFileSync(path.join(dir, 'newest.txt'), 'newest\n');
    git(['add', '-A'], dir);
    git(['-c', 'user.email=fixture@test', '-c', 'user.name=Fixture', 'commit', '-q', '-m', 'v6.10.0 content'], dir);
    git(['tag', 'v6.10.0'], dir);
  }
  return dir;
}

function fileUrl(dir: string): string {
  // Trailing slash matters for git's file transport on some hosts; both work.
  return `file://${dir}`;
}

function writeManifest(projectDir: string, manifest: unknown): void {
  fs.writeFileSync(path.join(projectDir, 'external-deps.json'), JSON.stringify(manifest, null, 2) + '\n');
}

function entryFor(repoUrl: string, installDir = 'vendor/fixture-dep', pin = 'v6.8.0'): ExternalDepEntry {
  return {
    id: 'fixture-dep',
    repo: repoUrl,
    pin,
    install: 'git clone --depth 1 --branch {pin} {repo} {dir}',
    install_dir: installDir,
    compatibility_test: 'bun -e "process.exit(0)"',
    propagation: 'never',
  };
}

/** A schema-v2 entry at the conventional install_dir (standard §5.2 / R3). */
function v2EntryFor(repoUrl: string, extra: Partial<ExternalDepEntry> = {}): ExternalDepEntry {
  return {
    ...entryFor(repoUrl, 'external/fixture-dep'),
    license: 'MIT',
    usage: 'as-is',
    adapter: 'scripts/fixture-adapter.ts',
    ...extra,
  };
}

// ── §4.1 parsing + validation ──────────────────────────────────────────────────

describe('parseExternalDepsManifest (D1 strict validation)', () => {
  const valid = {
    schema_version: 1,
    dependencies: [{
      id: 'ppt-master',
      repo: 'https://github.com/hugohe3/ppt-master',
      pin: 'v6.8.0',
      commit: '5e8856be0da8e6bc85c4aa28acc614478f7b7137',
      install: 'git clone --depth 1 --branch {pin} {repo} {dir}',
      install_dir: 'presentations/ppt-master',
      consumer: 'deck pipeline',
      compatibility_test: 'python3 scripts/deck/tests/test_svg_check_parity.py',
      propagation: 'never',
    }],
  };

  test('accepts a valid manifest (round-trips every field)', () => {
    const m = parseExternalDepsManifest(JSON.stringify(valid));
    expect(m.schema_version).toBe(1);
    expect(m.dependencies).toHaveLength(1);
    expect(m.dependencies[0].id).toBe('ppt-master');
    expect(m.dependencies[0].commit).toBe('5e8856be0da8e6bc85c4aa28acc614478f7b7137');
    expect(m.dependencies[0].consumer).toBe('deck pipeline');
  });

  test('accepts the empty L1 seed (with $comment doc key)', () => {
    const m = parseExternalDepsManifest(JSON.stringify({ $comment: 'doc', schema_version: 1, dependencies: [] }));
    expect(m.dependencies).toHaveLength(0);
  });

  test('rejects schema drift', () => {
    expect(() => parseExternalDepsManifest(JSON.stringify({ ...valid, schema_version: 3 }))).toThrow(/schema_version/);
    expect(() => parseExternalDepsManifest('not json')).toThrow(/invalid JSON/);
    expect(() => parseExternalDepsManifest('[1,2]')).toThrow(/top level must be a JSON object/);
  });

  test('rejects unknown top-level fields', () => {
    expect(() => parseExternalDepsManifest(JSON.stringify({ ...valid, extra: 1 }))).toThrow(/unknown top-level field\(s\): extra/);
  });

  test('rejects unknown entry fields (interim co-work shape is NOT valid)', () => {
    const interim = {
      schema_version: 1,
      dependencies: [{ ...valid.dependencies[0], license: 'MIT', excluded_packages: [] }],
    };
    expect(() => parseExternalDepsManifest(JSON.stringify(interim))).toThrow(/unknown field\(s\) for schema v1: license, excluded_packages/);
  });

  test('rejects a bad propagation value', () => {
    const bad = { schema_version: 1, dependencies: [{ ...valid.dependencies[0], propagation: 'always' }] };
    expect(() => parseExternalDepsManifest(JSON.stringify(bad))).toThrow(/propagation must be one of \[never\]/);
  });

  test('rejects non-https and credential-embedding repos', () => {
    const http = { schema_version: 1, dependencies: [{ ...valid.dependencies[0], repo: 'http://github.com/x/y' }] };
    expect(() => parseExternalDepsManifest(JSON.stringify(http))).toThrow(/https:\/\/ URL/);
    const cred = { schema_version: 1, dependencies: [{ ...valid.dependencies[0], repo: 'https://user:pass@github.com/x/y' }] };
    expect(() => parseExternalDepsManifest(JSON.stringify(cred))).toThrow(/credentials/);
    const file = { schema_version: 1, dependencies: [{ ...valid.dependencies[0], repo: 'file:///tmp/repo' }] };
    expect(() => parseExternalDepsManifest(JSON.stringify(file))).toThrow(/file:\/\//);
  });

  test('allowLocalRepos accepts file:// and plain local paths (test manifests only)', () => {
    const local = { schema_version: 1, dependencies: [{ ...valid.dependencies[0], repo: '/tmp/some/repo' }] };
    expect(() => parseExternalDepsManifest(JSON.stringify(local), '', { allowLocalRepos: true })).not.toThrow();
    const file = { schema_version: 1, dependencies: [{ ...valid.dependencies[0], repo: 'file:///tmp/repo' }] };
    expect(() => parseExternalDepsManifest(JSON.stringify(file), '', { allowLocalRepos: true })).not.toThrow();
  });

  test('rejects traversal, absolute, and backslash install_dirs', () => {
    for (const bad of ['../escape', '/absolute', 'a\\b', '..', 'presentations/../..']) {
      const m = { schema_version: 1, dependencies: [{ ...valid.dependencies[0], install_dir: bad }] };
      expect(() => parseExternalDepsManifest(JSON.stringify(m))).toThrow(/install_dir/);
    }
  });

  test('rejects duplicate ids and malformed commits', () => {
    const dup = { schema_version: 1, dependencies: [valid.dependencies[0], valid.dependencies[0]] };
    expect(() => parseExternalDepsManifest(JSON.stringify(dup))).toThrow(/duplicate id/);
    const badCommit = { schema_version: 1, dependencies: [{ ...valid.dependencies[0], commit: 'abc123' }] };
    expect(() => parseExternalDepsManifest(JSON.stringify(badCommit))).toThrow(/40-hex/);
  });

  test('rejects install templates with shell metacharacters or missing placeholders', () => {
    const shell = { schema_version: 1, dependencies: [{ ...valid.dependencies[0], install: 'git clone --depth 1 --branch {pin} {repo} {dir}; rm -rf /' }] };
    expect(() => parseExternalDepsManifest(JSON.stringify(shell))).toThrow(/shell metacharacters/);
    const noPh = { schema_version: 1, dependencies: [{ ...valid.dependencies[0], install: 'git clone {repo} {dir}' }] };
    expect(() => resolveInstallArgv(parseExternalDepsManifest(JSON.stringify(noPh)).dependencies[0], '/proj')).toThrow(/placeholders/);
    // T-20261108-002: a curl template MISSING {pin} is still rejected — now
    // under the non-git placeholder rule (the old argv[0]='git' hard throw).
    const notGit = { schema_version: 1, dependencies: [{ ...valid.dependencies[0], install: 'curl -o {dir} {repo}' }] };
    expect(() => resolveInstallArgv(parseExternalDepsManifest(JSON.stringify(notGit)).dependencies[0], '/proj')).toThrow(/non-git install template must contain \{pin\} and \{dir\}/);
  });
});

describe('tokenizeCommand / resolveInstallArgv / resolveCompatTestArgv', () => {
  test('tokenizes with quote awareness, no shell', () => {
    expect(tokenizeCommand('git clone --branch "my tag" {dir}')).toEqual(['git', 'clone', '--branch', 'my tag', '{dir}']);
  });

  test('resolves {pin}/{repo}/{dir} (dir absolute under projectDir)', () => {
    const entry = entryFor('https://github.com/x/y', 'presentations/ppt-master');
    const argv = resolveInstallArgv(entry, '/proj');
    expect(argv[0]).toBe('git');
    expect(argv).toContain('v6.8.0');
    expect(argv).toContain('https://github.com/x/y');
    expect(argv[argv.length - 1]).toBe(path.resolve('/proj', 'presentations/ppt-master'));
  });

  test('compat test argv resolves from a plain command string', () => {
    expect(resolveCompatTestArgv({ compatibility_test: 'python3 scripts/deck/tests/test_svg_check_parity.py' }, 't'))
      .toEqual(['python3', 'scripts/deck/tests/test_svg_check_parity.py']);
  });
});

describe('mergeExternalDepsManifests (D1: variant extends common, merge on id)', () => {
  test('variant entries win on id collision; common-only entries survive', () => {
    const common: ExternalDepsManifest = {
      schema_version: 1,
      dependencies: [{ ...entryFor('https://github.com/x/shared'), id: 'shared', pin: 'v1.0.0' }],
    };
    const variant: ExternalDepsManifest = {
      schema_version: 1,
      dependencies: [
        { ...entryFor('https://github.com/x/shared'), id: 'shared', pin: 'v2.0.0' },
        entryFor('https://github.com/x/ppt-master'),
      ],
    };
    const merged = mergeExternalDepsManifests(common, variant);
    expect(merged.dependencies).toHaveLength(2);
    expect(merged.dependencies.find((d) => d.id === 'shared')?.pin).toBe('v2.0.0');
    expect(merged.dependencies.find((d) => d.id === 'fixture-dep')).toBeDefined();
  });

  test('null variant returns the common manifest', () => {
    const common: ExternalDepsManifest = { schema_version: 1, dependencies: [] };
    expect(mergeExternalDepsManifests(common, null).dependencies).toHaveLength(0);
  });
});

describe('isNewerTag (D3 semver-aware pin comparison)', () => {
  test('strictly newer release tags', () => {
    expect(isNewerTag('v6.9.0', 'v6.8.0')).toBe(true);
    expect(isNewerTag('v7.0.0', 'v6.8.0')).toBe(true);
    expect(isNewerTag('v6.8.1', 'v6.8.0')).toBe(true);
    expect(isNewerTag('v6.8.0', 'v6.8.0')).toBe(false);
    expect(isNewerTag('v6.7.9', 'v6.8.0')).toBe(false);
  });

  test('release beats pre-release of the same numeric version; non-semver never promotes', () => {
    expect(isNewerTag('v6.8.0', 'v6.8.0-rc1')).toBe(true);
    expect(isNewerTag('v6.8.0-rc2', 'v6.8.0-rc1')).toBe(false);
    expect(isNewerTag('latest', 'v6.8.0')).toBe(false);
    expect(isNewerTag('v6.8.0', 'not-semver')).toBe(false);
  });
});

// ── §4.2/§4.3 fixture-repo flows (NO network) ─────────────────────────────────

describe('installDependency against a local fixture repo', () => {
  beforeEach(() => { scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'extdeps-test-')); });
  afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

  test('clones at the pin into install_dir and records the resolved commit', () => {
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo'), { secondTag: false });
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    const outcome = installDependency(entryFor(fileUrl(repo)), projectDir);
    expect(outcome.status).toBe('installed');
    expect(outcome.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(fs.existsSync(path.join(projectDir, 'vendor/fixture-dep/README.md'))).toBe(true);
    // The clone carries the pinned tag's content (v6.9.0's extra.txt absent).
    expect(fs.existsSync(path.join(projectDir, 'vendor/fixture-dep/extra.txt'))).toBe(false);
  });

  test('is idempotent — an existing clone refreshes to the pin, not a re-clone', () => {
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo'));
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    const first = installDependency(entryFor(fileUrl(repo)), projectDir);
    expect(first.status).toBe('installed');
    const second = installDependency(entryFor(fileUrl(repo)), projectDir);
    expect(second.status).toBe('refreshed');
    expect(second.commit).toBe(first.commit);
  });

  test('returns a failure outcome (never throws) for a bogus repo', () => {
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    const outcome = installDependency(entryFor(fileUrl(path.join(scratchRoot, 'no-such-repo'))), projectDir);
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toBeTruthy();
  });
});

describe('fetchProjectExternalDeps (D2 scaffold fetch core — WARN posture, D5 gitignore)', () => {
  beforeEach(() => { scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'extdeps-test-')); });
  afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

  test('happy path: clone lands, commit written back, gitignore appended', () => {
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo'), { secondTag: false });
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    writeManifest(projectDir, {
      schema_version: 2,
      dependencies: [{ ...v2EntryFor(fileUrl(repo)), commit: undefined }],
    });
    const result = fetchProjectExternalDeps(projectDir, { allowLocalRepos: true });
    expect(result.ok).toBe(true);
    expect(result.results).toHaveLength(1);
    expect(result.results[0].ok).toBe(true);
    expect(fs.existsSync(path.join(projectDir, 'external/fixture-dep/.git'))).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(path.join(projectDir, 'external-deps.json'), 'utf8'));
    expect(manifest.dependencies[0].commit).toMatch(/^[0-9a-f]{40}$/);

    const gitignore = readGitignore(projectDir);
    expect(isGitignoreCovered(gitignore, 'external/fixture-dep')).toBe(true);
    expect(result.gitignoreAppended).toEqual(['external/fixture-dep']);
  });

  test('second fetch run appends nothing (gitignore idempotence)', () => {
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo'), { secondTag: false });
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    writeManifest(projectDir, { schema_version: 2, dependencies: [v2EntryFor(fileUrl(repo))] });
    fetchProjectExternalDeps(projectDir, { allowLocalRepos: true });
    const second = fetchProjectExternalDeps(projectDir, { allowLocalRepos: true });
    expect(second.gitignoreAppended).toEqual([]);
  });

  test('bogus repo → WARN-not-fail (ok stays true non-strict)', () => {
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    writeManifest(projectDir, {
      schema_version: 2,
      dependencies: [v2EntryFor(fileUrl(path.join(scratchRoot, 'missing-repo')))],
    });
    const result = fetchProjectExternalDeps(projectDir, { allowLocalRepos: true });
    expect(result.ok).toBe(true); // D2: a scaffold must survive a failed fetch
    expect(result.results[0].ok).toBe(false);
    expect(result.results[0].status).toBe('failed'); // a real fetch failure, not a gate skip
    expect(result.results[0].error).toBeTruthy();
  });

  test('strict mode hard-fails on a fetch failure', () => {
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    writeManifest(projectDir, {
      schema_version: 2,
      dependencies: [v2EntryFor(fileUrl(path.join(scratchRoot, 'missing-repo')))],
    });
    const result = fetchProjectExternalDeps(projectDir, { allowLocalRepos: true, strict: true });
    expect(result.ok).toBe(false);
  });

  test('invalid manifest → manifestError (strict fails, non-strict warns)', () => {
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    writeManifest(projectDir, { schema_version: 3, dependencies: [] });
    const lax = fetchProjectExternalDeps(projectDir, { allowLocalRepos: true });
    expect(lax.ok).toBe(true);
    expect(lax.manifestError).toMatch(/schema_version/);
    const strict = fetchProjectExternalDeps(projectDir, { allowLocalRepos: true, strict: true });
    expect(strict.ok).toBe(false);
  });

  test('E5: a deny-class entry is NEVER cloned (skipped by the pre-install gate)', () => {
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo'), { secondTag: false });
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    writeManifest(projectDir, { schema_version: 2, dependencies: [v2EntryFor(fileUrl(repo), { license: 'AGPL-3.0-only' })] });
    const lax = fetchProjectExternalDeps(projectDir, { allowLocalRepos: true });
    expect(lax.ok).toBe(true);
    expect(lax.results[0].status).toBe('skipped');
    expect(lax.results[0].error).toContain('deny class');
    expect(fs.existsSync(path.join(projectDir, 'external/fixture-dep'))).toBe(false);
    const strict = fetchProjectExternalDeps(projectDir, { allowLocalRepos: true, strict: true });
    expect(strict.ok).toBe(false);
  });

  test('E5: a v1 entry (license undeclared) is not cloned either', () => {
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo'), { secondTag: false });
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    writeManifest(projectDir, { schema_version: 1, dependencies: [entryFor(fileUrl(repo), 'external/fixture-dep')] });
    const r = fetchProjectExternalDeps(projectDir, { allowLocalRepos: true });
    expect(r.results[0].status).toBe('skipped');
    expect(r.results[0].error).toContain('license undeclared');
  });

  test('absent manifest → vacuous no-op', () => {
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    const result = fetchProjectExternalDeps(projectDir);
    expect(result.manifestPresent).toBe(false);
    expect(result.results).toHaveLength(0);
  });
});

describe('checkUpstreamTags / checkPinDrift / runCompatibilityTest (D3 core)', () => {
  beforeEach(() => { scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'extdeps-test-')); });
  afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

  test('newer tag detected on the fixture repo; current pin short-circuits', () => {
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo'));
    const newer = checkUpstreamTags({ repo: fileUrl(repo), pin: 'v6.8.0' });
    expect(newer.ok).toBe(true);
    expect(newer.newer).toBe('v6.9.0');
    const current = checkUpstreamTags({ repo: fileUrl(repo), pin: 'v6.9.0' });
    expect(current.ok).toBe(true);
    expect(current.newer).toBeUndefined();
    const bogus = checkUpstreamTags({ repo: fileUrl(path.join(scratchRoot, 'missing')), pin: 'v1.0.0' });
    expect(bogus.ok).toBe(false);
    expect(bogus.error).toBeTruthy();
  });

  test('U-20261129-006: newest-tag selector picks the TRUE newest when upstream is >1 semver step ahead', () => {
    // Regression for the inverted sort comparator (v1.5.0 and earlier): the
    // ascending order made [0] the OLDEST tag newer than the pin, so a pin
    // lagging two steps (v6.8.0 behind v6.9.0 + v6.10.0) advanced only one
    // step per update pass (observed live: co-newbiz needed two compat-gated
    // passes to go v1.0.0 → v1.0.2). Single-step fixtures masked the defect —
    // this two-step-ahead shape is the pinned regression.
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo-multi'), { thirdTag: true });
    const check = checkUpstreamTags({ repo: fileUrl(repo), pin: 'v6.8.0' });
    expect(check.ok).toBe(true);
    expect(check.tags).toContain('v6.10.0');
    expect(check.newer).toBe('v6.10.0');
  });

  test('pin drift tripwire: recorded commit vs clone HEAD', () => {
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo'), { secondTag: false });
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    const outcome = installDependency(entryFor(fileUrl(repo)), projectDir);
    const dep = { ...entryFor(fileUrl(repo)), commit: outcome.commit };
    expect(checkPinDrift(dep, projectDir)).toMatchObject({ checked: true, drifted: false });
    expect(checkPinDrift({ ...dep, commit: '0'.repeat(40) }, projectDir)).toMatchObject({ checked: true, drifted: true });
    expect(checkPinDrift(dep, path.join(scratchRoot, 'empty-proj')).checked).toBe(false);
  });

  test('compatibility test pass/fail semantics', () => {
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    expect(runCompatibilityTest({ ...entryFor('https://x'), compatibility_test: 'bun -e "process.exit(0)"' }, projectDir))
      .toMatchObject({ ran: true, ok: true });
    const fail = runCompatibilityTest({ ...entryFor('https://x'), compatibility_test: 'bun -e "process.exit(1)"' }, projectDir);
    expect(fail.ok).toBe(false);
    expect(fail.error).toMatch(/exit 1/);
    // A missing compatibility_test can never authorize a pin move (design §5).
    expect(runCompatibilityTest({ ...entryFor('https://x'), compatibility_test: undefined }, projectDir).ran).toBe(false);
  });
});

// ── §4.4 vendoring guard (D4) + gitignore coverage (D5) ───────────────────────

describe('findVendoredInstallDirs (D4 vendoring guard)', () => {
  beforeEach(() => { scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'extdeps-test-')); });
  afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

  test('flags an install_dir present as a directory inside the template tree', () => {
    const tpl = path.join(scratchRoot, 'templates', 'co-x');
    fs.mkdirSync(path.join(tpl, 'presentations', 'ppt-master'), { recursive: true });
    expect(findVendoredInstallDirs(tpl, ['presentations/ppt-master'])).toEqual(['presentations/ppt-master']);
  });

  test('flags a stray FILE named exactly like the install_dir leaf (partial vendor)', () => {
    const tpl = path.join(scratchRoot, 'templates', 'co-x');
    fs.mkdirSync(path.join(tpl, 'presentations'), { recursive: true });
    fs.writeFileSync(path.join(tpl, 'presentations', 'ppt-master'), 'x');
    expect(findVendoredInstallDirs(tpl, ['presentations/ppt-master'])).toEqual(['presentations/ppt-master']);
    // An unrelated file (different name) inside the parent dir is NOT vendoring.
    const tpl2 = path.join(scratchRoot, 'templates', 'co-y');
    fs.mkdirSync(path.join(tpl2, 'presentations'), { recursive: true });
    fs.writeFileSync(path.join(tpl2, 'presentations', 'ppt-master.py'), 'x');
    expect(findVendoredInstallDirs(tpl2, ['presentations/ppt-master'])).toEqual([]);
  });

  test('clean template tree → no hits; unrelated directories are ignored', () => {
    const tpl = path.join(scratchRoot, 'templates', 'co-x');
    fs.mkdirSync(path.join(tpl, 'presentations'), { recursive: true });
    fs.writeFileSync(path.join(tpl, 'presentations', 'README.md'), 'fine');
    expect(findVendoredInstallDirs(tpl, ['presentations/ppt-master'])).toEqual([]);
    expect(findVendoredInstallDirs(tpl, [])).toEqual([]);
  });
});

describe('isUnderAnyInstallDir / extractInstallDirsLoose (D4 exclusion helpers)', () => {
  test('path membership', () => {
    expect(isUnderAnyInstallDir('presentations/ppt-master', ['presentations/ppt-master'])).toBe(true);
    expect(isUnderAnyInstallDir('presentations/ppt-master/svg/x.svg', ['presentations/ppt-master'])).toBe(true);
    expect(isUnderAnyInstallDir('presentations/ppt-masterx', ['presentations/ppt-master'])).toBe(false);
    expect(isUnderAnyInstallDir('presentations/other', ['presentations/ppt-master'])).toBe(false);
  });

  test('loose extraction covers both the generic field and the interim install_path', () => {
    expect(extractInstallDirsLoose(JSON.stringify({ dependencies: [{ install_dir: 'a/b' }] }))).toEqual(['a/b']);
    expect(extractInstallDirsLoose(JSON.stringify({ dependencies: [{ install_path: 'c/d' }] }))).toEqual(['c/d']);
    expect(extractInstallDirsLoose(JSON.stringify({ dependencies: [{ install_dir: '../escape' }, { install_dir: '/abs' }, { nope: 1 }] }))).toEqual([]);
    expect(extractInstallDirsLoose('not json')).toEqual([]);
  });
});

describe('isGitignoreCovered / ensureGitignoreCoverage (D5)', () => {
  test('coverage via exact line, parent dir, trailing slash, and anchored forms', () => {
    const gi = ['# comment', 'presentations/ppt-master/', 'vendor/', 'build/output', '/logs'];
    expect(isGitignoreCovered(gi.join('\n'), 'presentations/ppt-master')).toBe(true);
    expect(isGitignoreCovered(gi.join('\n'), 'vendor')).toBe(true);
    expect(isGitignoreCovered(gi.join('\n'), 'vendor/x/y')).toBe(true);
    expect(isGitignoreCovered(gi.join('\n'), 'build/output')).toBe(true);
    expect(isGitignoreCovered(gi.join('\n'), 'build/output/deep')).toBe(true);
    expect(isGitignoreCovered(gi.join('\n'), 'logs')).toBe(true);
    // '/logs' is the root-level logs DIRECTORY — everything below it is covered
    // by git semantics, same as an unanchored parent-dir line.
    expect(isGitignoreCovered(gi.join('\n'), 'logs/sub')).toBe(true);
    expect(isGitignoreCovered(gi.join('\n'), 'presentations/other')).toBe(false);
    expect(isGitignoreCovered('', 'anything')).toBe(false);
  });

  test('negation lines never count as coverage', () => {
    expect(isGitignoreCovered('!presentations/ppt-master\n', 'presentations/ppt-master')).toBe(false);
  });

  test('ensureGitignoreCoverage appends exactly the uncovered dirs once', () => {
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    fs.writeFileSync(path.join(projectDir, '.gitignore'), 'node_modules/\n');
    const first = ensureGitignoreCoverage(projectDir, ['presentations/ppt-master', 'node_modules']);
    expect(first.appended).toEqual(['presentations/ppt-master']);
    const content = readGitignore(projectDir);
    expect(content).toContain('presentations/ppt-master/\n');
    expect(content).toContain('node_modules/');
    const second = ensureGitignoreCoverage(projectDir, ['presentations/ppt-master']);
    expect(second.appended).toEqual([]);
  });
});

// ── v1.1.0: external-deps STANDARD (design 2026-11-07-external-deps-standard §7) ──

const V2_VALID_ENTRY = {
  id: 'ppt-master',
  repo: 'https://github.com/hugohe3/ppt-master',
  pin: 'v6.8.0',
  commit: '5e8856be0da8e6bc85c4aa28acc614478f7b7137',
  install: 'git clone --depth 1 --branch {pin} {repo} {dir}',
  install_dir: 'external/ppt-master',
  consumer: 'deck pipeline',
  propagation: 'never',
  license: 'MIT',
  usage: 'as-is',
  adapter: 'scripts/deck/ppt-master-adapter.ts',
  excluded_components: [{ name: 'PyMuPDF', license: 'AGPL-3.0-or-later', reason: 'DEC-20261106-04 condition 4' }],
  license_decision: 'DEC-20261106-04',
};
function v2Doc(entries: unknown[]): string {
  return JSON.stringify({ schema_version: 2, dependencies: entries });
}

describe('schema v2 parse (standard §5.2)', () => {
  test('happy path round-trips the contract fields', () => {
    const m = parseExternalDepsManifest(v2Doc([V2_VALID_ENTRY]));
    expect(m.schema_version).toBe(2);
    const d = m.dependencies[0];
    expect(d.license).toBe('MIT');
    expect(d.usage).toBe('as-is');
    expect(d.adapter).toBe('scripts/deck/ppt-master-adapter.ts');
    expect(d.excluded_components).toEqual(V2_VALID_ENTRY.excluded_components);
    expect(d.license_decision).toBe('DEC-20261106-04');
  });

  test('license / usage / adapter are required in v2', () => {
    for (const f of ['license', 'usage', 'adapter']) {
      const e: Record<string, unknown> = { ...V2_VALID_ENTRY };
      delete e[f];
      expect(() => parseExternalDepsManifest(v2Doc([e]))).toThrow(new RegExp(`'${f}' must be a non-empty string`));
    }
  });

  test('rejects usage other than as-is', () => {
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, usage: 'adapted' }]))).toThrow(/usage must be one of \[as-is\]/);
  });

  test('rejects an adapter under an install_dir or with traversal', () => {
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, adapter: 'external/ppt-master/shim.ts' }]))).toThrow(/sits under an install_dir/);
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, adapter: '../escape.ts' }]))).toThrow(/adapter/);
  });

  test('rejects malformed excluded_components objects', () => {
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, excluded_components: {} }]))).toThrow(/must be an array/);
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, excluded_components: [{ name: 'x', license: 'y' }] }]))).toThrow(/exactly name, license, reason/);
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, excluded_components: [{ name: 'x', license: 'y', reason: '', extra: 1 }] }]))).toThrow(/exactly name, license, reason/);
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, excluded_components: [{ name: ' ', license: 'y', reason: 'z' }] }]))).toThrow(/name must be a non-empty string/);
  });

  test('rejects a bad license_decision id', () => {
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, license_decision: 'DEC-2026-1' }]))).toThrow(/license_decision must match/);
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, license_decision: 'ADR-0061' }]))).not.toThrow();
  });

  test('v1 non-empty parses but is flagged legacy; v1 empty is silent', () => {
    const v1 = parseExternalDepsManifest(JSON.stringify({ schema_version: 1, dependencies: [entryFor('https://github.com/x/y', 'external/fixture-dep')] }));
    expect(isLegacyV1WithEntries(v1)).toBe(true);
    const v1empty = parseExternalDepsManifest(JSON.stringify({ schema_version: 1, dependencies: [] }));
    expect(isLegacyV1WithEntries(v1empty)).toBe(false);
  });
});

// ── v1.4.0: advisory market_scope (T-20261121-001, standard Addendum C) ────────

describe('market_scope parse validation (T-20261121-001, standard Addendum C)', () => {
  test('KNOWN_MARKET_SCOPES is the documented registry; ENTRY_FIELDS_V2 admits the field; migration does not carry it', () => {
    expect(KNOWN_MARKET_SCOPES).toEqual(['KR', 'ko-language']);
    expect(ENTRY_FIELDS_V2).toContain('market_scope');
    expect(V2_CONTRACT_FIELDS).not.toContain('market_scope');
  });
  test('valid arrays parse and round-trip verbatim (unknown values included — new-market flexibility)', () => {
    for (const ms of [['KR'], ['ko-language'], ['KR', 'ko-language'], ['JP', 'JP']]) {
      const m = parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, market_scope: ms }]));
      expect(m.dependencies[0].market_scope).toEqual(ms);
    }
  });
  test('absence is legal (market-neutral entry)', () => {
    const m = parseExternalDepsManifest(v2Doc([V2_VALID_ENTRY]));
    expect(m.dependencies[0].market_scope).toBeUndefined();
  });
  test('non-array values are rejected with a precise error', () => {
    for (const bad of ['KR', 42, { scope: 'KR' }, null]) {
      expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, market_scope: bad }]))).toThrow(/market_scope must be an array of market-scope strings/);
    }
  });
  test('an empty array is rejected (omit the field for market-neutral instead)', () => {
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, market_scope: [] }]))).toThrow(/market_scope must be a non-empty array/);
  });
  test('non-string and empty members are rejected with the member index', () => {
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, market_scope: ['KR', 7] }]))).toThrow(/market_scope\[1\] must be a non-empty string/);
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, market_scope: [null] }]))).toThrow(/market_scope\[0\] must be a non-empty string/);
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, market_scope: [''] }]))).toThrow(/market_scope\[0\] must be a non-empty string/);
    expect(() => parseExternalDepsManifest(v2Doc([{ ...V2_VALID_ENTRY, market_scope: ['   '] }]))).toThrow(/market_scope\[0\] must be a non-empty string/);
  });
  test('a v1 document carrying the field is rejected as an unknown field (v2-only addition)', () => {
    const v1entry = { ...entryFor('https://github.com/x/y'), market_scope: ['KR'] };
    expect(() => parseExternalDepsManifest(JSON.stringify({ schema_version: 1, dependencies: [v1entry] }))).toThrow(/unknown field\(s\) for schema v1: market_scope/);
  });
});

describe('license policy (standard §5.4 + Addendum A.1 — R2)', () => {
  const ev = (license: string, decision?: string) => evaluateLicensePolicy({ id: 'd', license, license_decision: decision });
  test('allow class passes', () => {
    for (const l of ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'mit']) expect(ev(l).severity).toBe('pass');
  });
  test('review class WARNs without a decision, passes with one', () => {
    expect(ev('LGPL-3.0-only').severity).toBe('warn');
    expect(ev('LGPL-3.0-only', 'DEC-20261107-02').severity).toBe('pass');
  });
  test('standalone-process GPL FAILs without a decision, passes with one', () => {
    expect(ev('GPL-3.0-only').severity).toBe('fail');
    expect(ev('GPL-3.0-only', 'DEC-20261107-02').severity).toBe('pass');
    expect(ev('GPL-3.0-only').class).toBe('review-standalone');
  });
  test('deny class FAILs even with a decision: AGPL, SSPL, NOASSERTION, unknown ids', () => {
    for (const l of ['AGPL-3.0-only', 'SSPL-1.0', 'NOASSERTION', 'Made-Up-1.0', 'GPL-2.0+']) {
      expect(ev(l, 'DEC-20261107-02').severity).toBe('fail');
    }
  });
  test('expressions: OR → most permissive, AND / WITH → strictest', () => {
    expect(ev('MIT OR GPL-3.0-only').severity).toBe('pass');
    expect(ev('MIT AND GPL-3.0-only').severity).toBe('fail');
    expect(ev('(MIT OR Apache-2.0)').severity).toBe('pass');
    expect(classifyLicenseExpression('GPL-2.0-only WITH Classpath-exception-2.0').class).toBe('review-standalone');
    expect(classifyLicenseExpression('MIT OR AGPL-3.0-only AND Apache-2.0').class).toBe('deny');
  });
  test('missing license (v1 entry) fails as undeclared', () => {
    expect(evaluateLicensePolicy({ id: 'd' }).message).toContain('license undeclared');
  });
  test('the policy constant is the single source of truth (no overlap between classes)', () => {
    const all = [...EXTERNAL_DEP_LICENSE_POLICY.allow, ...EXTERNAL_DEP_LICENSE_POLICY.review, ...EXTERNAL_DEP_LICENSE_POLICY.reviewStandalone];
    expect(new Set(all.map((x) => x.toLowerCase())).size).toBe(all.length);
  });
});

describe('R3 install_dir collision + convention (Addendum A.2)', () => {
  test('equal or nested install_dirs are a parse error (registration refused)', () => {
    const b = { ...V2_VALID_ENTRY, id: 'other', install_dir: 'external/ppt-master' };
    expect(() => parseExternalDepsManifest(v2Doc([V2_VALID_ENTRY, b]))).toThrow(/install_dir collision/);
    const nested = { ...V2_VALID_ENTRY, id: 'other', install_dir: 'external/ppt-master/sub' };
    expect(() => parseExternalDepsManifest(v2Doc([V2_VALID_ENTRY, nested]))).toThrow(/install_dir collision/);
  });
  test('squatting another entry\'s conventional external/<id> path collides', () => {
    expect(findInstallDirCollision([
      { id: 'a', install_dir: 'external/b' },
      { id: 'b', install_dir: 'vendor/b' },
    ])).toContain("conventional path of entry 'b'");
    expect(findInstallDirCollision([{ id: 'a', install_dir: 'external/a' }, { id: 'b', install_dir: 'external/b' }])).toBeNull();
  });
  test('a NEW entry off-convention FAILs; an installed one is grandfathered (WARN)', () => {
    expect(evaluateInstallDirConvention({ id: 'x', install_dir: 'external/x' }).severity).toBe('pass');
    expect(evaluateInstallDirConvention({ id: 'x', install_dir: 'vendor/x' }).severity).toBe('fail');
    expect(evaluateInstallDirConvention({ id: 'x', install_dir: 'vendor/x', commit: 'a'.repeat(40) }).severity).toBe('warn');
  });
  test('preInstallGate combines license and convention', () => {
    const base = v2EntryFor('https://github.com/x/y');
    expect(preInstallGate(base).ok).toBe(true);
    expect(preInstallGate({ ...base, install_dir: 'vendor/fixture-dep' }).ok).toBe(false);
    expect(preInstallGate({ ...base, license: 'AGPL-3.0-only' }).reasons[0]).toContain('deny');
  });
});

describe('verifyProjectExternalDeps (standard §5.3 V1-V9, local fixture repos)', () => {
  beforeEach(() => { scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'extdeps-verify-')); });
  afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

  function setup(opts: { license?: boolean } = {}): { projectDir: string; repo: string } {
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo'), { secondTag: false });
    if (opts.license !== false) {
      fs.writeFileSync(path.join(repo, 'LICENSE'), 'MIT\n');
      git(['add', '-A'], repo);
      git(['-c', 'user.email=fixture@test', '-c', 'user.name=Fixture', 'commit', '-q', '-m', 'license'], repo);
      git(['tag', '-f', 'v6.8.0'], repo);
    }
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(path.join(projectDir, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'scripts/fixture-adapter.ts'), '// adapter — PyMuPDF is excluded (comment only)\nexport {};\n');
    writeManifest(projectDir, { schema_version: 2, dependencies: [v2EntryFor(fileUrl(repo), { excluded_components: [{ name: 'PyMuPDF', license: 'AGPL-3.0-or-later', reason: 'test' }] })] });
    const r = fetchProjectExternalDeps(projectDir, { allowLocalRepos: true });
    expect(r.results[0].ok).toBe(true);
    return { projectDir, repo };
  }
  const sev = (f: ReturnType<typeof verifyProjectExternalDeps>['findings'], check: string) => f.filter((x) => x.check === check).map((x) => x.severity);

  test('a clean install passes V1-V9', () => {
    const { projectDir } = setup();
    const { findings } = verifyProjectExternalDeps(projectDir, { allowLocalRepos: true });
    expect(findings.filter((f) => f.severity === 'fail')).toEqual([]);
    for (const c of ['V1', 'V2', 'V3', 'V3a', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9']) expect(sev(findings, c)).toContain('pass');
  });

  test('V8 FAILs after editing a tracked upstream file; untracked files alone pass', () => {
    const { projectDir } = setup();
    const dir = path.join(projectDir, 'external/fixture-dep');
    fs.writeFileSync(path.join(dir, 'run-artifact.out'), 'ok\n');
    expect(sev(verifyProjectExternalDeps(projectDir, { allowLocalRepos: true }).findings, 'V8')).toEqual(['pass']);
    fs.appendFileSync(path.join(dir, 'README.md'), 'patched\n');
    expect(sev(verifyProjectExternalDeps(projectDir, { allowLocalRepos: true }).findings, 'V8')).toEqual(['fail']);
  });

  test('V9 FAILs when the upstream LICENSE is missing', () => {
    const { projectDir } = setup({ license: false });
    expect(sev(verifyProjectExternalDeps(projectDir, { allowLocalRepos: true }).findings, 'V9')).toEqual(['fail']);
  });

  test('V7 FAILs on a recorded commit mismatch', () => {
    const { projectDir } = setup();
    const p = path.join(projectDir, 'external-deps.json');
    const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
    doc.dependencies[0].commit = 'f'.repeat(40);
    fs.writeFileSync(p, JSON.stringify(doc));
    expect(sev(verifyProjectExternalDeps(projectDir, { allowLocalRepos: true }).findings, 'V7')).toEqual(['fail']);
  });

  test('V5 FAILs when requirements.txt names an excluded component; comments do not count', () => {
    const { projectDir } = setup();
    fs.writeFileSync(path.join(projectDir, 'requirements.txt'), '# PyMuPDF is excluded\nrequests==2.0\n');
    expect(sev(verifyProjectExternalDeps(projectDir, { manifestOnly: true, allowLocalRepos: true }).findings, 'V5')).toEqual(['pass']);
    fs.writeFileSync(path.join(projectDir, 'requirements.txt'), 'pymupdf>=1.23.0\n');
    const v5 = verifyProjectExternalDeps(projectDir, { manifestOnly: true, allowLocalRepos: true }).findings.find((f) => f.check === 'V5');
    expect(v5?.severity).toBe('fail');
    expect(scanExcludedComponents(v2EntryFor('x', { excluded_components: [{ name: 'PyMuPDF', license: 'x', reason: 'y' }] }), projectDir)).toEqual([{ component: 'PyMuPDF', file: 'requirements.txt' }]);
  });

  test('V3 / V4 FAIL: install_dir not gitignored, adapter missing; --manifest-only skips the clone checks', () => {
    const { projectDir } = setup();
    fs.writeFileSync(path.join(projectDir, '.gitignore'), 'node_modules/\n');
    fs.rmSync(path.join(projectDir, 'scripts/fixture-adapter.ts'));
    const { findings } = verifyProjectExternalDeps(projectDir, { manifestOnly: true, allowLocalRepos: true });
    expect(sev(findings, 'V3')).toEqual(['fail']);
    expect(sev(findings, 'V4')).toEqual(['fail']);
    expect(sev(findings, 'V8')).toEqual([]);
  });

  test('V6 WARNs (not FAIL) when the clone is absent; V1 FAILs on an invalid manifest', () => {
    const projectDir = path.join(scratchRoot, 'proj2');
    fs.mkdirSync(path.join(projectDir, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'scripts/fixture-adapter.ts'), 'export {};\n');
    fs.writeFileSync(path.join(projectDir, '.gitignore'), 'external/\n');
    writeManifest(projectDir, { schema_version: 2, dependencies: [v2EntryFor('https://github.com/x/fixture-dep')] });
    expect(sev(verifyProjectExternalDeps(projectDir).findings, 'V6')).toEqual(['warn']);
    writeManifest(projectDir, { schema_version: 2, dependencies: [{ id: 'broken' }] });
    expect(sev(verifyProjectExternalDeps(projectDir).findings, 'V1')).toEqual(['fail']);
  });

  test('a v1 manifest with entries: V1 WARN + V2 FAIL (license undeclared)', () => {
    const projectDir = path.join(scratchRoot, 'proj3');
    fs.mkdirSync(projectDir, { recursive: true });
    writeManifest(projectDir, { schema_version: 1, dependencies: [entryFor('https://github.com/x/fixture-dep', 'external/fixture-dep')] });
    const { findings } = verifyProjectExternalDeps(projectDir, { manifestOnly: true });
    expect(sev(findings, 'V1')).toEqual(['warn']);
    expect(sev(findings, 'V2')).toEqual(['fail']);
  });
});

describe('verify V10 — advisory market_scope registry (T-20261121-001, manifest-only)', () => {
  beforeEach(() => { scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'extdeps-v10-')); });
  afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

  function setupWithScope(marketScope: string[] | undefined): string {
    const projectDir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    const entry = v2EntryFor('https://github.com/x/fixture-dep', marketScope === undefined ? {} : { market_scope: marketScope });
    writeManifest(projectDir, { schema_version: 2, dependencies: [entry] });
    return projectDir;
  }
  const v10 = (f: ReturnType<typeof verifyProjectExternalDeps>['findings']) => f.filter((x) => x.check === 'V10');

  test('known values → PASS row; unknown values → WARN naming the value and the documented set', () => {
    const known = verifyProjectExternalDeps(setupWithScope(['ko-language']), { manifestOnly: true });
    expect(v10(known.findings).map((x) => x.severity)).toEqual(['pass']);
    expect(v10(known.findings)[0].message).toContain('nothing gates on it');
    const unknown = verifyProjectExternalDeps(setupWithScope(['JP']), { manifestOnly: true });
    expect(v10(unknown.findings).map((x) => x.severity)).toEqual(['warn']);
    expect(v10(unknown.findings)[0].message).toContain("'JP' not in the documented set [KR, ko-language]");
    const mixed = verifyProjectExternalDeps(setupWithScope(['KR', 'JP']), { manifestOnly: true });
    expect(v10(mixed.findings).map((x) => x.severity)).toEqual(['warn']);
    expect(v10(mixed.findings)[0].message).toContain("'JP'");
    expect(v10(mixed.findings)[0].message).not.toContain("'KR'");
  });
  test('absent → no V10 row (existing verify output stays byte-stable); V10 never FAILs', () => {
    const r = verifyProjectExternalDeps(setupWithScope(undefined), { manifestOnly: true });
    expect(v10(r.findings)).toEqual([]);
    expect(r.findings.some((f) => f.check === 'V10' && f.severity === 'fail')).toBe(false);
  });
});

describe('migrateManifestV1ToV2 (standard §5.6)', () => {
  test('seed ids get the contract fields; project pin/commit kept; project-only ids get no license', () => {
    const seed = parseExternalDepsManifest(v2Doc([V2_VALID_ENTRY]));
    const project = JSON.stringify({
      $comment: 'project doc',
      schema_version: 1,
      dependencies: [
        { ...entryFor('https://github.com/hugohe3/ppt-master', 'external/ppt-master', 'v6.7.0'), id: 'ppt-master', commit: 'c'.repeat(40) },
        entryFor('https://github.com/x/local', 'external/fixture-dep'),
      ],
    });
    const mig = migrateManifestV1ToV2(project, seed);
    expect(mig.document['schema_version']).toBe(2);
    expect(mig.document['$comment']).toBe('project doc');
    expect(mig.migrated).toEqual(['ppt-master']);
    expect(mig.unattested).toEqual(['fixture-dep']);
    const deps = mig.document['dependencies'] as Array<Record<string, unknown>>;
    expect(deps[0]['license']).toBe('MIT');
    expect(deps[0]['pin']).toBe('v6.7.0');
    expect(deps[0]['commit']).toBe('c'.repeat(40));
    expect(deps[1]['license']).toBeUndefined();
  });
});

// ── T-20261108-002: bounded non-git admission (port of co-work #38 / LOCAL-PATCH U-20261107-002) ──

describe('non-git admission (T-20261108-002, external-deps v1.2.0)', () => {
  const nonGitEntry = (overrides: Record<string, string>) => ({
    id: 'ppt-master',
    repo: 'https://github.com/hugohe3/ppt-master',
    pin: 'v0.8.7',
    install: 'curl -L https://example.com/pkg-{pin}.tgz -o {dir}/pkg.tgz',
    install_dir: 'external/ppt-master',
    propagation: 'never' as const,
    license: 'MIT',
    usage: 'as-is',
    adapter: 'svg-to-pptx',
    ...overrides,
  });

  test('a v2 manifest with an allowlisted non-git install parses (checksum optional)', () => {
    const d = parseExternalDepsManifest(JSON.stringify({
      schema_version: 2,
      dependencies: [nonGitEntry({})],
    }), 't');
    expect(d.dependencies[0].id).toBe('ppt-master');
  });

  test('a v2 manifest with an explicit valid checksum parses', () => {
    const d = parseExternalDepsManifest(JSON.stringify({
      schema_version: 2,
      dependencies: [nonGitEntry({ checksum: 'sha512-abcd' })],
    }), 't');
    expect(d.dependencies[0].checksum).toBe('sha512-abcd');
  });

  test('negative: non-semver pin rejected for a non-git entry', () => {
    expect(() => parseExternalDepsManifest(JSON.stringify({
      schema_version: 2,
      dependencies: [nonGitEntry({ pin: 'latest-build' })],
    }), 't')).toThrow(/npm registry version or a GitHub release tag/);
  });

  test('negative: un-admitted argv[0] (python3) rejected', () => {
    expect(() => parseExternalDepsManifest(JSON.stringify({
      schema_version: 2,
      dependencies: [nonGitEntry({ install: 'python3 fetch.py {pin} {dir}' })],
    }), 't')).toThrow(/allowlisted deterministic non-git tool/);
  });

  test('negative: malformed checksum rejected', () => {
    expect(() => parseExternalDepsManifest(JSON.stringify({
      schema_version: 2,
      dependencies: [nonGitEntry({ checksum: 'not-a-checksum' })],
    }), 't')).toThrow(/npm dist-integrity/);
  });

  test('git entries keep v1 semantics byte-compatible: free-form pin, no checksum required', () => {
    const gitEntry = {
      id: 'git-thing', repo: 'https://github.com/x/y', pin: 'some-free-tag',
      install: 'git clone --branch {pin} {repo} {dir}', install_dir: 'external/git-thing',
      propagation: 'never', license: 'MIT', usage: 'as-is', adapter: 'x',
    };
    const d = parseExternalDepsManifest(JSON.stringify({ schema_version: 2, dependencies: [gitEntry] }), 't');
    expect(d.dependencies[0].pin).toBe('some-free-tag');
  });

  test('classifyInstallArgv0 admits the four allowlisted tools and rejects everything else', () => {
    for (const tool of ['bun', 'npm', 'curl', 'wget']) {
      expect(classifyInstallArgv0(`${tool} x`, 't')).toBe('non-git');
    }
    expect(classifyInstallArgv0('git clone x', 't')).toBe('git');
    expect(() => classifyInstallArgv0('python3 x', 't')).toThrow(/allowlisted/);
  });
});

// ── v1.2.0 (T-20261118-005 — design docs/designs/2026-11-18-pin-divergence-
//    symmetry-design.md §7): pure pin-divergence-symmetry helpers. No network,
//    no fixtures — synthetic objects only.
describe('classifySeedDivergence (pin-divergence symmetry, Arm 1)', () => {
  const REPO = 'https://github.com/x/y';

  test('project strictly newer than the seed pin → project-ahead (T-20261117-012 replica: co-deck quickdl v1.0.1 vs seed v1.0.0)', () => {
    expect(
      classifySeedDivergence({ pin: 'v1.0.1', commit: 'aaa' }, { pin: 'v1.0.0', commit: 'bbb', repo: REPO }, REPO).kind,
    ).toBe('project-ahead');
  });

  test('project strictly behind the seed pin → project-behind (the Arm 2 direction — consumed by resolveSeedTarget, no report row)', () => {
    expect(
      classifySeedDivergence({ pin: 'v1.0.0', commit: 'bbb' }, { pin: 'v1.0.1', commit: 'aaa', repo: REPO }, REPO).kind,
    ).toBe('project-behind');
  });

  test('equal pins + equal commits → in-sync (the fleet majority — zero rows, G4)', () => {
    expect(
      classifySeedDivergence({ pin: 'v1.0.1', commit: 'abc' }, { pin: 'v1.0.1', commit: 'abc', repo: REPO }, REPO).kind,
    ).toBe('in-sync');
  });

  test('equal pins + both commits present and different → same-pin-commit-divergence (#2099 replica: 57e4fe78 vs 228044a3)', () => {
    expect(
      classifySeedDivergence(
        { pin: 'v1.0.1', commit: '57e4fe78deadbeefdeadbeefdeadbeefdeadbeef' },
        { pin: 'v1.0.1', commit: '228044a3deadbeefdeadbeefdeadbeefdeadbeef', repo: REPO },
        REPO,
      ).kind,
    ).toBe('same-pin-commit-divergence');
  });

  test('equal pins + either commit absent → in-sync (nothing comparable)', () => {
    expect(classifySeedDivergence({ pin: 'v1.0.1' }, { pin: 'v1.0.1', commit: 'abc', repo: REPO }, REPO).kind).toBe('in-sync');
    expect(classifySeedDivergence({ pin: 'v1.0.1', commit: 'abc' }, { pin: 'v1.0.1', repo: REPO }, REPO).kind).toBe('in-sync');
  });

  test('non-semver project pin vs semver seed pin → non-semver-divergence', () => {
    expect(
      classifySeedDivergence({ pin: 'main-rc1', commit: 'abc' }, { pin: 'v1.0.0', commit: 'def', repo: REPO }, REPO).kind,
    ).toBe('non-semver-divergence');
  });

  test('commit-only seed pin vs semver project pin → non-semver-divergence (unsupported, report-only)', () => {
    expect(
      classifySeedDivergence(
        { pin: 'v1.0.0', commit: 'abc' },
        { pin: '57e4fe78deadbeefdeadbeefdeadbeefdeadbeef', repo: REPO },
        REPO,
      ).kind,
    ).toBe('non-semver-divergence');
  });

  test('repo strings differ → repo-mismatch even with equal pins (id reused across repos)', () => {
    expect(
      classifySeedDivergence(
        { pin: 'v1.0.1', commit: 'abc' },
        { pin: 'v1.0.1', commit: 'abc', repo: 'https://github.com/other/z' },
        REPO,
      ).kind,
    ).toBe('repo-mismatch');
  });
});

describe('resolveSeedTarget (pin-divergence symmetry, Arm 2 max-rule)', () => {
  const REPO = 'https://github.com/x/y';

  function upstreamCheck(partial: Partial<UpstreamTagCheck>): UpstreamTagCheck {
    return { ok: true, tags: [], ...partial };
  }

  test('upstream.newer present → upstream wins even when the seed pin is also newer (ruling (e) max case)', () => {
    const res = resolveSeedTarget({ pin: 'v1.0.0' }, { pin: 'v1.0.1', repo: REPO }, upstreamCheck({ tags: ['v1.0.1', 'v1.2.0'], newer: 'v1.2.0' }));
    expect(res.target).toBe('v1.2.0');
    expect(res.source).toBe('upstream');
    expect(res.reason).toBeUndefined();
  });

  test('upstream check failed → the strictly-newer semver seed pin becomes the target (source seed)', () => {
    const res = resolveSeedTarget(
      { pin: 'v1.0.0' },
      { pin: 'v1.0.1', repo: REPO },
      { ok: false, error: 'git ls-remote failed: network unreachable', tags: [] },
    );
    expect(res.target).toBe('v1.0.1');
    expect(res.source).toBe('seed');
  });

  test('upstream ok with no newer tag + seed pin among upstream tags → seed target (the anomalous-but-sound path)', () => {
    const res = resolveSeedTarget({ pin: 'v1.0.0' }, { pin: 'v1.0.1', repo: REPO }, upstreamCheck({ tags: ['v1.0.1'], newer: undefined }));
    expect(res.target).toBe('v1.0.1');
    expect(res.source).toBe('seed');
  });

  test('upstream ok, no newer, seed pin NOT among upstream tags → no target + the out-of-sync reason', () => {
    const res = resolveSeedTarget({ pin: 'v1.0.0' }, { pin: 'v9.9.9', repo: REPO }, upstreamCheck({ tags: ['v1.0.0'], newer: undefined }));
    expect(res.target).toBeUndefined();
    expect(res.reason).toMatch(/out of sync with upstream/);
  });

  test('commit-only seed pin → never a target (install templates are tag-only)', () => {
    const res = resolveSeedTarget(
      { pin: 'v1.0.0' },
      { pin: '57e4fe78deadbeefdeadbeefdeadbeefdeadbeef', repo: REPO },
      { ok: false, error: 'git ls-remote failed', tags: [] },
    );
    expect(res.target).toBeUndefined();
  });

  test('seed pin not newer than the project pin (equal or older) → no target', () => {
    expect(resolveSeedTarget({ pin: 'v1.0.1' }, { pin: 'v1.0.1', repo: REPO }, upstreamCheck({})).target).toBeUndefined();
    expect(resolveSeedTarget({ pin: 'v1.2.0' }, { pin: 'v1.0.1', repo: REPO }, upstreamCheck({})).target).toBeUndefined();
  });

  test('no seed entry for the id → no target (upstream arm only)', () => {
    const res = resolveSeedTarget({ pin: 'v1.0.0' }, undefined, { ok: false, error: 'git ls-remote failed', tags: [] });
    expect(res.target).toBeUndefined();
    expect(res.source).toBe('upstream');
  });
});

// ── Install integrity (every arm fails closed) ────────────────────────────────

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

describe('install integrity', () => {
  test("a seed pin move takes the seed's commit and checksum, never the old ones", () => {
    const dep = entryFor('https://example.test/r');
    const seed = { ...dep, pin: 'v7.0.0', commit: 'a'.repeat(40), checksum: 'b'.repeat(64) } as ExternalDepEntry;
    expect(seedPinAnchors(dep as never, seed, 'v7.0.0')).toEqual({ commit: 'a'.repeat(40), checksum: 'b'.repeat(64) });
    expect(seedPinAnchors(dep as never, seed, 'v7.1.0')).toEqual({});
    expect(seedPinAnchors({ repo: 'https://example.test/other' }, seed, 'v7.0.0')).toEqual({});
  });

  beforeEach(() => { scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'extdeps-test-')); });
  afterEach(() => fs.rmSync(scratchRoot, { recursive: true, force: true }));

  const project = (): string => {
    const dir = path.join(scratchRoot, 'proj');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };

  function downloadEntry(payload: string, checksum?: string): ExternalDepEntry {
    const source = path.join(scratchRoot, 'asset-v1.0.0');
    fs.writeFileSync(source, payload);
    return {
      id: 'tool', repo: fileUrl(source), pin: 'v1.0.0', install_dir: 'external/tool', propagation: 'never',
      install: 'curl --fail --silent --output {dir}/tool-{pin} {repo}',
      ...(checksum ? { checksum } : {}),
    } as ExternalDepEntry;
  }

  test('a download matching the recorded sha256 is put in place', () => {
    const dir = project();
    const outcome = installDependency(downloadEntry('payload', sha256('payload')), dir);
    expect(outcome.status).toBe('installed');
    expect(fs.readFileSync(path.join(dir, 'external/tool/tool-v1.0.0'), 'utf8')).toBe('payload');
  });

  test.skipIf(process.platform === 'win32')('a downloaded program is executable, a data file is not', () => {
    const mode = (payload: string): number => {
      const dir = project();
      expect(installDependency(downloadEntry(payload, sha256(payload)), dir).status).toBe('installed');
      return fs.statSync(path.join(dir, 'external/tool/tool-v1.0.0')).mode & 0o111;
    };
    expect(mode('#!/bin/sh\nexit 0\n')).toBe(0o111);
    expect(mode('payload')).toBe(0);
  });

  test('a download that differs is discarded and reported', () => {
    const dir = project();
    const outcome = installDependency(downloadEntry('tampered', sha256('payload')), dir);
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toContain('sha256 mismatch');
    expect(fs.readdirSync(path.join(dir, 'external/tool'))).toEqual([]);
  });

  test('a failed download removes an unverified file left under the target name', () => {
    const dir = project();
    fs.mkdirSync(path.join(dir, 'external/tool'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'external/tool/tool-v1.0.0'), 'leftover');
    expect(installDependency(downloadEntry('tampered', sha256('payload')), dir).status).toBe('failed');
    expect(fs.readdirSync(path.join(dir, 'external/tool'))).toEqual([]);
  });

  test.skipIf(process.platform === 'win32')('a download tool that writes no file is a failure', () => {
    const bin = path.join(scratchRoot, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'curl'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const savedPath = process.env.PATH;
    process.env.PATH = `${bin}${path.delimiter}${savedPath}`;
    try {
      const outcome = installDependency(downloadEntry('payload', sha256('payload')), project());
      expect(outcome.status).toBe('failed');
      expect(outcome.error).toContain('no output file');
    } finally {
      process.env.PATH = savedPath;
    }
  });

  test('a download without a recorded sha256 is refused before anything is fetched', () => {
    const dir = project();
    const outcome = installDependency(downloadEntry('payload'), dir);
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toContain("no sha256 'checksum'");
    expect(fs.existsSync(path.join(dir, 'external/tool'))).toBe(false);
  });

  test('a fresh clone whose tag is not the recorded commit is refused and removed', () => {
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo'), { secondTag: false });
    const dir = project();
    const outcome = installDependency({ ...entryFor(fileUrl(repo)), commit: '0'.repeat(40) } as ExternalDepEntry, dir);
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toContain('recorded commit');
    expect(fs.existsSync(path.join(dir, 'vendor/fixture-dep'))).toBe(false);
  });

  test('refresh refuses a moved tag; fetch never overwrites the recorded commit', () => {
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo'), { secondTag: false });
    const dir = project();
    const entry = entryFor(fileUrl(repo));
    const first = installDependency(entry, dir);
    fs.writeFileSync(path.join(repo, 'moved.txt'), 'moved\n');
    git(['add', '-A'], repo);
    git(['-c', 'user.email=fixture@test', '-c', 'user.name=Fixture', 'commit', '-q', '-m', 'moved'], repo);
    git(['tag', '-f', 'v6.8.0'], repo);
    const outcome = installDependency({ ...entry, commit: first.commit } as ExternalDepEntry, dir);
    expect(outcome.status).toBe('failed');
    expect(fs.existsSync(path.join(dir, 'vendor/fixture-dep/moved.txt'))).toBe(false);
  });

  test("a pin move is not held to the old pin's recorded commit", () => {
    const repo = createFixtureRepo(path.join(scratchRoot, 'fixture-repo'));
    const dir = project();
    const entry = entryFor(fileUrl(repo));
    const first = installDependency(entry, dir);
    fs.writeFileSync(
      path.join(dir, 'external-deps.json'),
      JSON.stringify({ dependencies: [{ id: entry.id, pin: 'v6.8.0', commit: first.commit }] }),
    );
    const moved = installDependency({ ...entry, pin: 'v6.9.0', commit: first.commit } as ExternalDepEntry, dir);
    expect(moved.status).toBe('refreshed');
    expect(moved.commit).not.toBe(first.commit);
  });

  test('a package install without a recorded sha512 integrity is refused', () => {
    const outcome = installDependency(
      { id: 'pkg', repo: 'https://example.test/pkg', pin: 'v1.0.0', install_dir: 'external/pkg', propagation: 'never',
        install: 'bun add --cwd {dir} pkg@{pin}' } as ExternalDepEntry,
      project(),
    );
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toContain("no sha512 integrity 'checksum'");
  });

  test.skipIf(process.platform === 'win32')('package arm installs only after the staged integrity matches', () => {
    // Stand-in npm: writes a lockfile under --prefix and logs each call.
    const bin = path.join(scratchRoot, 'bin');
    const log = path.join(scratchRoot, 'calls.log');
    fs.mkdirSync(bin);
    fs.writeFileSync(
      path.join(bin, 'npm'),
      `#!/bin/sh\necho "$@" >> '${log}'\nprintf '%s' '{"packages":{"node_modules/pkg":{"version":"1.0.0","integrity":"sha512-GOOD"}}}' > "$3/package-lock.json"\n`,
      { mode: 0o755 },
    );
    const entry = (checksum: string): ExternalDepEntry =>
      ({ id: 'pkg', repo: 'https://example.test/pkg', pin: 'v1.0.0', install_dir: 'external/pkg', propagation: 'never',
         install: 'npm install --prefix {dir} pkg@{pin}', checksum }) as ExternalDepEntry;
    const dir = project();
    const savedPath = process.env.PATH;
    process.env.PATH = `${bin}${path.delimiter}${savedPath}`;
    try {
      const refused = installDependency(entry('sha512-OTHER'), dir);
      expect(refused.status).toBe('failed');
      const staged = fs.readFileSync(log, 'utf8').trim().split('\n');
      expect(staged).toHaveLength(1);
      expect(staged[0]).toContain('--ignore-scripts');
      expect(fs.existsSync(path.join(dir, 'external/pkg'))).toBe(false);
      expect(installDependency(entry('sha512-GOOD'), dir).status).toBe('installed');
      for (const call of fs.readFileSync(log, 'utf8').trim().split('\n')) expect(call).toContain('--ignore-scripts');
      // A later failed install drops node_modules it cannot verify.
      fs.mkdirSync(path.join(dir, 'external/pkg/node_modules'), { recursive: true });
      expect(installDependency(entry('sha512-OTHER'), dir).status).toBe('failed');
      expect(fs.existsSync(path.join(dir, 'external/pkg/node_modules'))).toBe(false);
    } finally {
      process.env.PATH = savedPath;
    }
  });

  test('locked integrity is read from bun.lock and package-lock.json', () => {
    const dir = project();
    fs.writeFileSync(path.join(dir, 'bun.lock'), '{ "packages": {\n  "pkg": ["pkg@1.0.0", "", {}, "sha512-AAAA=="],\n } }\n');
    expect(readLockedIntegrity(dir, 'pkg', '1.0.0')).toBe('sha512-AAAA==');
    expect(readLockedIntegrity(dir, 'pkg', '1.0.1')).toBeUndefined();
    fs.rmSync(path.join(dir, 'bun.lock'));
    fs.writeFileSync(
      path.join(dir, 'package-lock.json'),
      JSON.stringify({ packages: { 'node_modules/pkg': { version: '1.0.0', integrity: 'sha512-BBBB==' } } }),
    );
    expect(readLockedIntegrity(dir, 'pkg', '1.0.0')).toBe('sha512-BBBB==');
  });

  test('every non-git entry a template ships records a checksum of the right kind', () => {
    const templates = path.join(import.meta.dir, '..', '..', 'templates');
    for (const name of fs.readdirSync(templates)) {
      const manifest = path.join(templates, name, 'external-deps.json');
      if (!fs.existsSync(manifest)) continue;
      for (const dep of JSON.parse(fs.readFileSync(manifest, 'utf8')).dependencies ?? []) {
        const tool = String(dep.install ?? '').split(' ')[0];
        if (tool === 'curl' || tool === 'wget') expect(dep.checksum).toMatch(/^[0-9a-f]{64}$/);
        if (tool === 'bun' || tool === 'npm') expect(dep.checksum).toStartWith('sha512-');
      }
    }
  });
});
