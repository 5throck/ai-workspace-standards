/**
 * Tests for verify check V11 — the external-config presence gate
 * (T-20261129-001 — design docs/designs/2026-11-28-external-llm-config-design.md
 * §8, V11 leg + the value-blindness canary):
 *
 *   - present-and-complete → PASS row
 *   - absent → FAIL + remediation message naming config.path and .env.sample
 *   - missing one `requires` name → FAIL naming the key
 *   - empty value for a requires name → FAIL (OQ3 — nothing deeper)
 *   - `export ` prefix and quoted values tolerated (upstream loadEnv semantics)
 *   - optional-degrade → INFO-class rows only (absent → PASS/info; incomplete → WARN)
 *   - no config declared → NO V11 row (criterion 1: current verify output unchanged)
 *   - V3 gains a coverage row for the declared config path
 *   - VALUE-BLINDNESS CANARY: a canary secret in the fixture config file
 *     appears in NO in-process message and NO CLI stdout/stderr/JSON row
 *
 * All fixtures are local temp dirs; no network, no git.
 *
 * @version 1.0.0
 */
import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  ensureGitignoreCoverage,
  evaluateConfigRequirement,
  parseExternalDepsManifest,
  verifyProjectExternalDeps,
  type ExternalDepEntry,
  type ExternalDepsManifest,
} from '../../scripts/lib/external-deps.ts';

// The canary secret — must NEVER leak into any output under test.
const CANARY = 'sk-canary-DO-NOT-EMIT-9f3ab1c2';
const CONFIG_PATH = 'external-config/humanize.env';

const dirs: string[] = [];
function fixtureProject(opts: { gitignore?: string; withConfig?: boolean; envBody?: string } = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'external-deps-v11-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'external-config'), { recursive: true });
  writeFileSync(
    join(dir, 'external-deps.json'),
    JSON.stringify({ schema_version: 2, dependencies: [entryWithConfig()] }),
  );
  if (opts.gitignore !== undefined) writeFileSync(join(dir, '.gitignore'), opts.gitignore);
  if (opts.withConfig !== false) {
    writeFileSync(join(dir, CONFIG_PATH), opts.envBody ?? `LLM_PROVIDER=zai\nLLM_API_KEY=${CANARY}\nLLM_MODEL=gpt-5.2\n`);
  }
  return dir;
}

function entryWithConfig(mode = 'required'): Record<string, unknown> {
  return {
    id: 'humanize',
    repo: 'https://github.com/example/humanize',
    pin: 'v1.0.2',
    install: 'git clone --depth 1 --branch {pin} {repo} {dir}',
    install_dir: 'external/humanize',
    propagation: 'never',
    license: 'MIT',
    usage: 'as-is',
    adapter: 'scripts/humanize-adapter.ts',
    config: {
      path: CONFIG_PATH,
      requires: ['LLM_PROVIDER', 'LLM_API_KEY', 'LLM_MODEL'],
      mode,
      materialize: 'clone-env',
    },
  };
}

function parsedEntry(dir: string): ExternalDepEntry {
  const m: ExternalDepsManifest = parseExternalDepsManifest(
    // Re-read from the fixture so the test exercises the on-disk manifest.
    require('node:fs').readFileSync(join(dir, 'external-deps.json'), 'utf8'),
    'fixture',
  );
  return m.dependencies[0];
}

function v11(dir: string): { severity: string; message: string } | undefined {
  return verifyProjectExternalDeps(dir, { manifestOnly: true }).findings.find((f) => f.check === 'V11');
}

// ── Required mode (D6) ─────────────────────────────────────────────────────────

describe('V11 — mode required', () => {
  test('present-and-complete → PASS row naming the path, no values', () => {
    const dir = fixtureProject();
    const row = v11(dir)!;
    expect(row.severity).toBe('pass');
    expect(row.message).toContain(CONFIG_PATH);
    expect(row.message).toContain('values never read');
  });

  test('absent → FAIL + remediation message names config.path AND .env.sample', () => {
    const dir = fixtureProject({ withConfig: false });
    const row = v11(dir)!;
    expect(row.severity).toBe('fail');
    expect(row.message).toContain('required by external-deps.json');
    expect(row.message).toContain(CONFIG_PATH);
    expect(row.message).toContain('external/humanize/.env.sample');
  });

  test('missing one requires name → FAIL naming the key and the sample', () => {
    const dir = fixtureProject({ envBody: 'LLM_PROVIDER=zai\nLLM_MODEL=gpt-5.2\n' });
    const row = v11(dir)!;
    expect(row.severity).toBe('fail');
    expect(row.message).toContain('missing required key(s): LLM_API_KEY');
    expect(row.message).toContain('.env.sample');
  });

  test('EMPTY value for a requires name → FAIL (OQ3), value never echoed', () => {
    const dir = fixtureProject({ envBody: 'LLM_PROVIDER=zai\nLLM_API_KEY=\nLLM_MODEL=gpt-5.2\n' });
    const row = v11(dir)!;
    expect(row.severity).toBe('fail');
    expect(row.message).toContain('EMPTY value for required key(s): LLM_API_KEY');
    expect(row.message).not.toContain('zai');
  });

  test('export prefix and quoted values tolerated (loadEnv semantics)', () => {
    const dir = fixtureProject({
      // Quoted stub kept below the pre-commit secret-regex threshold
      // (co-workspace-tenant-loop-acl fixture precedent); quote TOLERANCE is
      // what this pins — the canary blindness lives in the unquoted fixtures.
      envBody: `# provider\nexport LLM_PROVIDER="zai"\nexport  LLM_API_KEY='stub'\nexport LLM_MODEL=gpt-5.2\n`,
    });
    const row = v11(dir)!;
    expect(row.severity).toBe('pass');
  });

  test('malformed line (no =) → FAIL with line NUMBER, no content echo', () => {
    const dir = fixtureProject({ envBody: `LLM_PROVIDER=zai\nTHIS IS NOT KV\nLLM_MODEL=gpt\nLLM_API_KEY=x\n` });
    const row = v11(dir)!;
    expect(row.severity).toBe('fail');
    expect(row.message).toContain('malformed line');
    expect(row.message).toContain('line 2');
    expect(row.message).not.toContain('THIS IS NOT KV');
  });

  test('in-process message never contains the canary (evaluateConfigRequirement)', () => {
    const dir = fixtureProject();
    const r = evaluateConfigRequirement(parsedEntry(dir), dir)!;
    expect(r.message).not.toContain(CANARY);
    expect(r.message).not.toContain('zai');
  });
});

// ── optional-degrade (D6: INFO rows only) ──────────────────────────────────────

describe('V11 — mode optional-degrade', () => {
  test('absent → PASS/INFO row (degrade by design), never a FAIL', () => {
    const dir = fixtureProject({ withConfig: false });
    const m = parseExternalDepsManifest(
      require('node:fs').readFileSync(join(dir, 'external-deps.json'), 'utf8'),
      'fixture',
    );
    m.dependencies[0] = { ...m.dependencies[0], config: { ...m.dependencies[0].config!, mode: 'optional-degrade' } };
    const r = evaluateConfigRequirement(m.dependencies[0], dir)!;
    expect(r.severity).toBe('pass');
    expect(r.message).toContain('optional-degrade');
    expect(r.message).toContain('rules engine is unaffected');
  });

  test('present-and-complete → PASS row', () => {
    const dir = fixtureProject();
    const m = parseExternalDepsManifest(
      require('node:fs').readFileSync(join(dir, 'external-deps.json'), 'utf8'),
      'fixture',
    );
    m.dependencies[0] = { ...m.dependencies[0], config: { ...m.dependencies[0].config!, mode: 'optional-degrade' } };
    const r = evaluateConfigRequirement(m.dependencies[0], dir)!;
    expect(r.severity).toBe('pass');
  });

  test('present-but-incomplete → WARN (misconfigured but still degrading)', () => {
    const dir = fixtureProject({ envBody: 'LLM_PROVIDER=zai\n' });
    const m = parseExternalDepsManifest(
      require('node:fs').readFileSync(join(dir, 'external-deps.json'), 'utf8'),
      'fixture',
    );
    m.dependencies[0] = { ...m.dependencies[0], config: { ...m.dependencies[0].config!, mode: 'optional-degrade' } };
    const r = evaluateConfigRequirement(m.dependencies[0], dir)!;
    expect(r.severity).toBe('warn');
    expect(r.message).toContain('degrading (optional-degrade)');
  });
});

// ── Criterion 1: no declaration → no new rows ──────────────────────────────────

describe('V11 — dormant default (criterion 1)', () => {
  test('a manifest WITHOUT config declarations produces NO V11 row and no config V3 row', () => {
    const dir = mkdtempSync(join(tmpdir(), 'external-deps-v11-'));
    dirs.push(dir);
    writeFileSync(
      join(dir, 'external-deps.json'),
      JSON.stringify({
        schema_version: 2,
        dependencies: [
          {
            id: 'humanize',
            repo: 'https://github.com/example/humanize',
            pin: 'v1.0.2',
            install: 'git clone --depth 1 --branch {pin} {repo} {dir}',
            install_dir: 'external/humanize',
            propagation: 'never',
            license: 'MIT',
            usage: 'as-is',
            adapter: 'scripts/humanize-adapter.ts',
          },
        ],
      }),
    );
    writeFileSync(join(dir, '.gitignore'), 'external/humanize/\n');
    const findings = verifyProjectExternalDeps(dir, { manifestOnly: true }).findings;
    expect(findings.find((f) => f.check === 'V11')).toBeUndefined();
    expect(findings.filter((f) => f.check === 'V3')).toHaveLength(1); // install_dir only
  });

  test('directory at the config path is treated as absent (gate checks a FILE)', () => {
    const dir = fixtureProject({ withConfig: false });
    rmSync(join(dir, CONFIG_PATH), { force: true, recursive: true });
    mkdirSync(join(dir, CONFIG_PATH), { recursive: true });
    const row = v11(dir)!;
    expect(row.severity).toBe('fail');
    expect(row.message).toContain('file absent');
  });
});

// ── D2: V3 coverage row + auto-append for the config path ─────────────────────

describe('D2 — gitignore coverage for declared config paths', () => {
  test('uncovered config path → V3 FAIL row naming the path', () => {
    const dir = fixtureProject({ gitignore: 'external/humanize/\n' });
    const v3 = verifyProjectExternalDeps(dir, { manifestOnly: true }).findings.filter((f) => f.check === 'V3');
    expect(v3).toHaveLength(2);
    const cfgRow = v3.find((f) => f.message.includes(CONFIG_PATH))!;
    expect(cfgRow.severity).toBe('fail');
    expect(cfgRow.message).toContain('must never be committed');
  });

  test('ensureGitignoreCoverage appends the config path as an exact FILE line', () => {
    const dir = fixtureProject({ gitignore: 'external/humanize/\n' });
    const { appended } = ensureGitignoreCoverage(dir, ['external/humanize'], { configPaths: [CONFIG_PATH] });
    expect(appended).toEqual([CONFIG_PATH]);
    const gi = require('node:fs').readFileSync(join(dir, '.gitignore'), 'utf8');
    expect(gi).toContain('external/humanize/\n');
    expect(gi).toContain(`${CONFIG_PATH}\n`);
    // Idempotent: a second run appends nothing.
    const second = ensureGitignoreCoverage(dir, ['external/humanize'], { configPaths: [CONFIG_PATH] });
    expect(second.appended).toEqual([]);
  });
});

// ── Value-blindness canary (§8): the secret reaches NO output surface ─────────

describe('value-blindness canary (§8)', () => {
  test('CLI verify (text + --json) never emits the canary on stdout or stderr', () => {
    const dir = fixtureProject();
    const script = resolve(import.meta.dir, '..', '..', 'scripts', 'external-deps.ts');
    for (const extra of [[], ['--json'], ['--manifest-only'], ['--json', '--manifest-only']]) {
      const r = spawnSync(process.execPath, [script, 'verify', '--project', dir, ...extra], {
        encoding: 'utf8',
        timeout: 60_000,
      });
      const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
      expect(out).not.toContain(CANARY);
      // The gate DID run: the required+present row is there.
      expect(out).toContain('V11');
      expect(out).toContain(CONFIG_PATH);
    }
  });

  test('decision-row shaped message (findings JSON) carries key NAMES only', () => {
    const dir = fixtureProject({ envBody: `LLM_PROVIDER=zai\nLLM_API_KEY=${CANARY}\n` }); // LLM_MODEL missing
    const findings = verifyProjectExternalDeps(dir, { manifestOnly: true }).findings;
    const all = JSON.stringify(findings);
    expect(all).not.toContain(CANARY);
    expect(all).not.toContain('zai');
    // Key NAMES are fine to surface (they are manifest-declared, not secrets):
    // the missing-key FAIL row names the missing name.
    expect(all).toContain('missing required key(s): LLM_MODEL');
  });

  test('the FAIL remediation path never echoes file content either', () => {
    const dir = fixtureProject({ envBody: `LLM_PROVIDER=zai\nLLM_API_KEY=${CANARY}\n` }); // LLM_MODEL missing
    const row = v11(dir)!;
    expect(row.severity).toBe('fail');
    expect(row.message).not.toContain(CANARY);
    expect(row.message).not.toContain('zai');
  });
});

// Cleanup (fixture dirs).
import { afterAll } from 'bun:test';
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
