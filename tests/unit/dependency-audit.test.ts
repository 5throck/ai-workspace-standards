/**
 * Dependency-audit waiver-gate tests (T-20261003-011)
 * @version 1.2.0
 *
 * Covers the pure logic of scripts/dependency-audit.ts:
 * - strict waiver-file parsing (fail-closed schema)
 * - expiry (revisit-by) rules
 * - waiver matching, suppression, stale-waiver and version-drift guards
 * - scope contradiction detection
 * - bun audit --json parsing tolerance
 * - manifest-skip: no root package.json passes with a notice (T-20261004-029)
 * - lockfile-skip: package.json without an auditable lockfile reports
 *   NOT-APPLICABLE exit 0 naming the repo (T-20261126-004); the severity
 *   gate's exit-1 verdict stays intact on a fixture vulnerable tree
 * - L0 ↔ L1 script pair stays in sync (mirror identity)
 */

import { describe, test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import {
  GateError,
  discoverNestedManifestDirs,
  expiredWaivers,
  extractGhsa,
  failingFindings,
  findAuditableLockfile,
  installedVersion,
  matchWaivers,
  matchWaiversAcrossDirs,
  normalizeManifestKey,
  normalizeSeverity,
  parseAuditJson,
  parseWaiverFile,
  resolveManifestDir,
  scopeContradictions,
  type AuditFindings,
  type Waiver,
} from '../../scripts/dependency-audit';

const workspaceRoot = join(import.meta.dir, '..', '..');

const VALID_TOML = `# test waiver file
[[waiver]]
advisory = "GHSA-vfj7-8cjw-p6xm"
package = "braces"
version = "3.0.3"
scope = "dev-only"
reason = "no upstream fix"
decided_by = "T-20261003-011"
revisit_by = "2027-01-03"
`;

function makeWaiver(overrides: Partial<Waiver> = {}): Waiver {
  return {
    advisory: 'GHSA-VFJ7-8CJW-P6XM',
    package: 'braces',
    version: '3.0.3',
    scope: 'dev-only',
    reason: 'no upstream fix',
    decided_by: 'T-20261003-011',
    revisit_by: '2099-01-01',
    ...overrides,
  };
}

function makeFindings(): AuditFindings {
  return {
    braces: [
      {
        id: 1240992,
        url: 'https://github.com/advisories/GHSA-vfj7-8cjw-p6xm',
        title: 'braces DoS',
        severity: 'high',
        vulnerable_versions: '<=3.0.3',
      },
    ],
    'some-prod-pkg': [
      {
        id: 999,
        url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc',
        title: 'unrelated critical',
        severity: 'critical',
      },
    ],
  };
}

function tempRepoWithInstalled(pkg: string, version: string): string {
  const root = mkdtempSync(join(tmpdir(), 'dep-audit-test-'));
  mkdirSync(join(root, 'node_modules', ...pkg.split('/')), { recursive: true });
  writeFileSync(
    join(root, 'node_modules', ...pkg.split('/'), 'package.json'),
    JSON.stringify({ name: pkg, version }),
  );
  return root;
}

describe('extractGhsa', () => {
  test('extracts the GHSA id from a bun advisory URL', () => {
    expect(extractGhsa('https://github.com/advisories/GHSA-vfj7-8cjw-p6xm')).toBe(
      'GHSA-VFJ7-8CJW-P6XM',
    );
  });
  test('returns null for missing or non-GHSA urls', () => {
    expect(extractGhsa(undefined)).toBeNull();
    expect(extractGhsa('https://example.com/nothing')).toBeNull();
  });
});

describe('parseWaiverFile (strict schema)', () => {
  test('parses a valid file', () => {
    const waivers = parseWaiverFile(VALID_TOML);
    expect(waivers).toHaveLength(1);
    expect(waivers[0]).toEqual({
      advisory: 'GHSA-VFJ7-8CJW-P6XM',
      package: 'braces',
      version: '3.0.3',
      scope: 'dev-only',
      reason: 'no upstream fix',
      decided_by: 'T-20261003-011',
      revisit_by: '2027-01-03',
    });
  });

  test('a file with no [[waiver]] entries is valid (channel present, nothing waived)', () => {
    expect(parseWaiverFile('# only a comment\n')).toEqual([]);
  });

  test('malformed TOML fails closed', () => {
    expect(() => parseWaiverFile('this is [ not toml')).toThrow(/not valid TOML/);
  });

  test('unknown top-level key fails closed', () => {
    expect(() => parseWaiverFile(`${VALID_TOML}\n[extend]\nuseDefault = true\n`)).toThrow(
      /unknown top-level key "extend"/,
    );
  });

  test('unknown entry key fails closed', () => {
    expect(() =>
      parseWaiverFile(VALID_TOML.replace('revisit_by = "2027-01-03"', 'revisit_by = "2027-01-03"\nextra = 1')),
    ).toThrow(/unknown key "extra"/);
  });

  test('missing required key fails closed', () => {
    const withoutReason = VALID_TOML.split('\n')
      .filter((l) => !l.startsWith('reason'))
      .join('\n');
    expect(() => parseWaiverFile(withoutReason)).toThrow(/"reason" is required/);
  });

  test('empty string value fails closed', () => {
    expect(() => parseWaiverFile(VALID_TOML.replace('reason = "no upstream fix"', 'reason = ""'))).toThrow(
      /"reason" is required/,
    );
  });

  test('non-GHSA advisory id fails closed', () => {
    expect(() =>
      parseWaiverFile(VALID_TOML.replace('GHSA-vfj7-8cjw-p6xm', 'CVE-2024-4068')),
    ).toThrow(/"advisory" must be a GHSA id/);
  });

  test('invalid scope fails closed', () => {
    expect(() => parseWaiverFile(VALID_TOML.replace('scope = "dev-only"', 'scope = "dev"'))).toThrow(
      /"scope" must be/,
    );
  });

  test('malformed revisit_by date fails closed', () => {
    expect(() => parseWaiverFile(VALID_TOML.replace('2027-01-03', '2027/01/03'))).toThrow(
      /"revisit_by" must be a valid YYYY-MM-DD/,
    );
  });

  test('impossible calendar date fails closed', () => {
    expect(() => parseWaiverFile(VALID_TOML.replace('2027-01-03', '2027-02-30'))).toThrow(
      /"revisit_by" must be a valid YYYY-MM-DD/,
    );
  });

  test('non-semver version pin fails closed', () => {
    expect(() => parseWaiverFile(VALID_TOML.replace('version = "3.0.3"', 'version = "latest"'))).toThrow(
      /"version" must be an exact semver pin/,
    );
  });

  test('duplicate advisory/package fails closed', () => {
    expect(() => parseWaiverFile(VALID_TOML + VALID_TOML)).toThrow(/duplicate waiver/);
  });
});

describe('expiry (revisit-by)', () => {
  test('past date is expired', () => {
    expect(expiredWaivers([makeWaiver({ revisit_by: '2020-01-01' })], '2026-10-03')).toHaveLength(1);
  });
  test('revisit date itself is still valid (not yet past)', () => {
    expect(expiredWaivers([makeWaiver({ revisit_by: '2026-10-03' })], '2026-10-03')).toHaveLength(0);
  });
  test('future date is not expired', () => {
    expect(expiredWaivers([makeWaiver({ revisit_by: '2027-01-03' })], '2026-10-03')).toHaveLength(0);
  });
});

describe('matchWaivers', () => {
  test('suppresses a matching finding and keeps the rest', () => {
    const repo = tempRepoWithInstalled('braces', '3.0.3');
    const result = matchWaivers(makeFindings(), [makeWaiver()], repo);
    expect(result.suppressed).toHaveLength(1);
    expect(result.suppressed[0].pkg).toBe('braces');
    expect(result.stale).toHaveLength(0);
    expect(result.versionDrift).toHaveLength(0);
    // the unrelated critical finding must survive suppression
    expect(result.remaining).toHaveLength(1);
    expect(result.remaining[0].pkg).toBe('some-prod-pkg');
  });

  test('waiver whose advisory no longer appears is stale (fail-closed guard)', () => {
    const repo = tempRepoWithInstalled('braces', '3.0.3');
    const fixed = makeFindings();
    delete fixed.braces; // advisory got patched away
    const result = matchWaivers(fixed, [makeWaiver()], repo);
    expect(result.stale).toHaveLength(1);
    expect(result.suppressed).toHaveLength(0);
  });

  test('different advisory under the same package does not satisfy the waiver', () => {
    const repo = tempRepoWithInstalled('braces', '3.0.3');
    const other = makeFindings();
    other.braces[0].url = 'https://github.com/advisories/GHSA-zzzz-yyyy-xxxx';
    const result = matchWaivers(other, [makeWaiver()], repo);
    expect(result.stale).toHaveLength(1);
  });

  test('version drift between pin and installed version is flagged (fail-closed guard)', () => {
    const repo = tempRepoWithInstalled('braces', '3.0.2');
    const result = matchWaivers(makeFindings(), [makeWaiver()], repo);
    expect(result.versionDrift).toHaveLength(1);
    expect(result.versionDrift[0].installed).toBe('3.0.2');
    expect(result.suppressed).toHaveLength(0);
  });

  test('missing node_modules downgrades to a warning, matching proceeds on advisory+package', () => {
    const repo = mkdtempSync(join(tmpdir(), 'dep-audit-test-')); // no node_modules
    const result = matchWaivers(makeFindings(), [makeWaiver()], repo);
    expect(result.suppressed).toHaveLength(1);
    expect(result.versionDrift).toHaveLength(0);
  });
});

describe('installedVersion', () => {
  test('reads the installed version from node_modules', () => {
    const repo = tempRepoWithInstalled('@scope/pkg', '1.2.3');
    expect(installedVersion('@scope/pkg', repo)).toBe('1.2.3');
  });
  test('returns null when the package is absent', () => {
    const repo = mkdtempSync(join(tmpdir(), 'dep-audit-test-'));
    expect(installedVersion('braces', repo)).toBeNull();
  });
});

describe('scopeContradictions', () => {
  test('dev-only waiver for a production dependency is a contradiction', () => {
    const pkg = { dependencies: { braces: '^3.0.3' } };
    expect(scopeContradictions([makeWaiver({ scope: 'dev-only' })], pkg)).toHaveLength(1);
  });
  test('production-scope waiver for the same tree is fine', () => {
    const pkg = { dependencies: { braces: '^3.0.3' } };
    expect(scopeContradictions([makeWaiver({ scope: 'production' })], pkg)).toHaveLength(0);
  });
  test('dev-only waiver for a package only in devDependencies is fine', () => {
    const pkg = { devDependencies: { braces: '^3.0.3' } };
    expect(scopeContradictions([makeWaiver({ scope: 'dev-only' })], pkg)).toHaveLength(0);
  });
});

describe('normalizeSeverity', () => {
  test('unknown severity fails closed as high', () => {
    expect(normalizeSeverity(undefined)).toBe('high');
    expect(normalizeSeverity('weird')).toBe('high');
  });
  test('known severities pass through', () => {
    expect(normalizeSeverity('LOW')).toBe('low');
    expect(normalizeSeverity('moderate')).toBe('moderate');
  });
});

describe('parseAuditJson', () => {
  test('parses plain JSON', () => {
    expect(parseAuditJson('{"braces":[]}')).toEqual({ braces: [] });
  });
  test('parses JSON with a prefixed noise line', () => {
    expect(parseAuditJson('[0.06ms] ".env"\n{"braces":[]}\n')).toEqual({ braces: [] });
  });
  test('garbage fails closed via GateError', () => {
    expect(() => parseAuditJson('not json at all')).toThrow(GateError);
  });
});

describe('manifest-skip (T-20261004-029)', () => {
  test('a repo with no root package.json exits 0 with a SKIP notice (docs-only projects)', async () => {
    const bare = mkdtempSync(join(tmpdir(), 'dep-audit-bare-')); // no package.json
    const proc = Bun.spawn(['bun', join(workspaceRoot, 'scripts', 'dependency-audit.ts')], {
      cwd: bare,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const stdout = await new Response(proc.stdout).text();
    await proc.exited;
    expect(proc.exitCode).toBe(0);
    expect(stdout).toContain('[SKIP] no package.json at repo root');
  });
});

describe('lockfile-skip (T-20261126-004)', () => {
  test('a repo with a package.json but no lockfile exits 0 with NOT-APPLICABLE naming the repo', async () => {
    const noLock = mkdtempSync(join(tmpdir(), 'dep-audit-nolock-'));
    writeFileSync(join(noLock, 'package.json'), JSON.stringify({ name: 'no-runtime-deps', version: '1.0.0' }));
    const proc = Bun.spawn(['bun', join(workspaceRoot, 'scripts', 'dependency-audit.ts')], {
      cwd: noLock,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const stdout = await new Response(proc.stdout).text();
    await proc.exited;
    expect(proc.exitCode).toBe(0);
    expect(stdout).toContain('[NOT-APPLICABLE]');
    expect(stdout).toContain(noLock);
    // the manifest-skip line must NOT be the verdict here (package.json exists)
    expect(stdout).not.toContain('[SKIP] no package.json');
  });

  test('findAuditableLockfile resolves each lockfile bun audit consumes', () => {
    for (const lockfile of ['bun.lock', 'bun.lockb', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock']) {
      const repo = mkdtempSync(join(tmpdir(), 'dep-audit-lock-'));
      writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'probe', version: '1.0.0' }));
      writeFileSync(join(repo, lockfile), 'fixture');
      expect(findAuditableLockfile(repo)).toBe(lockfile);
    }
  });

  test('findAuditableLockfile is null for a lockfile-less repo (the NOT-APPLICABLE discriminator)', () => {
    const noLock = mkdtempSync(join(tmpdir(), 'dep-audit-nolock-'));
    writeFileSync(join(noLock, 'package.json'), JSON.stringify({ name: 'probe', version: '1.0.0' }));
    expect(findAuditableLockfile(noLock)).toBeNull();
  });

  test('resolveManifestDir resolves root package.json first, falls back to scripts/package.json, else null (T-20261201-012)', () => {
    const both = mkdtempSync(join(tmpdir(), 'dep-audit-both-'));
    writeFileSync(join(both, 'package.json'), JSON.stringify({ name: 'root', version: '1.0.0' }));
    mkdirSync(join(both, 'scripts'), { recursive: true });
    writeFileSync(join(both, 'scripts', 'package.json'), JSON.stringify({ name: 'scripts', version: '1.0.0' }));
    expect(resolveManifestDir(both)).toBe(both);

    const scriptsOnly = mkdtempSync(join(tmpdir(), 'dep-audit-scripts-'));
    mkdirSync(join(scriptsOnly, 'scripts'), { recursive: true });
    writeFileSync(join(scriptsOnly, 'scripts', 'package.json'), JSON.stringify({ name: 'co-safety-scripts', version: '1.0.0' }));
    writeFileSync(join(scriptsOnly, 'scripts', 'bun.lock'), 'fixture');
    const resolved = resolveManifestDir(scriptsOnly);
    expect(resolved).toBe(join(scriptsOnly, 'scripts'));
    expect(findAuditableLockfile(resolved!)).toBe('bun.lock');

    const neither = mkdtempSync(join(tmpdir(), 'dep-audit-neither-'));
    expect(resolveManifestDir(neither)).toBeNull();
  });

  test('failure path intact (fixture, no real audit run): a vulnerable tree behind an auditable lockfile still trips the exit-1 gate', () => {
    const vulnerableFixture = `{"braces":[{"id":1240992,"url":"https://github.com/advisories/GHSA-vfj7-8cjw-p6xm","title":"braces DoS","severity":"high","vulnerable_versions":"<=3.0.3"}]}`;
    const findings = parseAuditJson(vulnerableFixture);
    const match = matchWaivers(findings, [], mkdtempSync(join(tmpdir(), 'dep-audit-gate-')));
    const failing = failingFindings(match.remaining);
    // the wrapper's exit-1 verdict is exactly failingFindings(remaining).length > 0
    expect(failing).toHaveLength(1);
    expect(failing[0].pkg).toBe('braces');
    expect(normalizeSeverity(failing[0].advisory.severity)).toBe('high');
  });

  test('low/moderate-only trees keep reporting without failing (informational)', () => {
    const moderateFixture = `{"some-pkg":[{"id":42,"url":"https://github.com/advisories/GHSA-aaaa-bbbb-cccc","title":"moderate finding","severity":"moderate"}]}`;
    const findings = parseAuditJson(moderateFixture);
    const match = matchWaivers(findings, [], mkdtempSync(join(tmpdir(), 'dep-audit-gate-')));
    expect(failingFindings(match.remaining)).toHaveLength(0);
    expect(match.remaining).toHaveLength(1);
  });
});

describe('multi-manifest discovery and union waivers (v1.4.0, ADR-0109 A0)', () => {
  function fixture(dirs: Record<string, string[]>): string {
    const root = mkdtempSync(join(tmpdir(), 'dep-audit-multi-'));
    for (const [dir, files] of Object.entries(dirs)) {
      mkdirSync(join(root, dir), { recursive: true });
      for (const f of files) writeFileSync(join(root, dir, f), f === 'package.json' ? '{"name":"x","version":"1.0.0"}' : 'fixture');
    }
    return root;
  }

  test('finds nested dirs with package.json + lockfile at depth 1-3, skipping vendored/excluded trees', () => {
    const root = fixture({
      'app/web-next': ['package.json', 'bun.lock'],
      'services/a/b': ['package.json', 'bun.lock'],
      'a/b/c/d': ['package.json', 'bun.lock'], // depth 4: out of range
      'no-lock': ['package.json'],
      'node_modules/dep': ['package.json', 'bun.lock'],
      external: ['package.json', 'bun.lock'],
      'tests/.temp/x': ['package.json', 'bun.lock'],
      'templates/co-game/p': ['package.json', 'bun.lock'],
    });
    expect(discoverNestedManifestDirs(root, ['templates'])).toEqual(['app/web-next', 'services/a/b']);
    expect(discoverNestedManifestDirs(root)).toContain('templates/co-game/p');
  });

  test('co-architect shape: root manifest without a lockfile, scripts/ with one', () => {
    const root = fixture({ '.': ['package.json'], scripts: ['package.json', 'bun.lock'] });
    expect(discoverNestedManifestDirs(root)).toEqual(['scripts']);
  });

  test('normalizeManifestKey and the optional waiver manifest key', () => {
    expect(normalizeManifestKey('./app/web-next/')).toBe('app/web-next');
    expect(normalizeManifestKey('.')).toBe('.');
    const toml = `[[waiver]]
advisory = "GHSA-vfj7-8cjw-p6xm"
package = "braces"
version = "3.0.3"
scope = "dev-only"
reason = "r"
decided_by = "d"
revisit_by = "2099-01-01"
manifest = "./services/api/"
`;
    expect(parseWaiverFile(toml)[0].manifest).toBe('services/api');
    expect(() => parseWaiverFile(toml.replace('./services/api/', '../outside'))).toThrow();
    expect(() => parseWaiverFile(toml.replace('manifest = "./services/api/"', 'manifest = ""'))).toThrow();
  });

  test('a waiver is stale only when absent everywhere; a scoped waiver ignores other directories', () => {
    const rootDir = mkdtempSync(join(tmpdir(), 'dep-audit-a-'));
    const svcDir = mkdtempSync(join(tmpdir(), 'dep-audit-b-'));
    const perDir = [
      { dir: '.', absDir: rootDir, findings: {} as AuditFindings },
      { dir: 'svc', absDir: svcDir, findings: makeFindings() },
    ];
    const unscoped = makeWaiver();
    const r1 = matchWaiversAcrossDirs(perDir, [unscoped]);
    expect(r1.stale).toHaveLength(0); // matched in svc though absent from root
    expect(r1.dirs.find((d) => d.dir === 'svc')!.match.suppressed).toHaveLength(1);

    const scopedElsewhere = makeWaiver({ manifest: 'other' });
    expect(matchWaiversAcrossDirs(perDir, [scopedElsewhere]).stale).toHaveLength(1);
    const scopedHere = makeWaiver({ manifest: 'svc' });
    expect(matchWaiversAcrossDirs(perDir, [scopedHere]).stale).toHaveLength(0);
  });
});

describe('L0 ↔ L1 mirror identity', () => {
  test('templates/common/scripts/dependency-audit.ts is byte-identical to the L0 script', () => {
    const l0 = readFileSync(join(workspaceRoot, 'scripts', 'dependency-audit.ts'), 'utf-8');
    const l1 = readFileSync(
      join(workspaceRoot, 'templates', 'common', 'scripts', 'dependency-audit.ts'),
      'utf-8',
    );
    expect(l1).toBe(l0);
  });
});
