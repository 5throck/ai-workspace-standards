/**
 * Tests for the external-deps `config` declaration (T-20261129-001 — design
 * docs/designs/2026-11-28-external-llm-config-design.md §8, parser leg):
 *
 *   - valid block round-trips through parse (deep-equals) and re-parse
 *   - each malformed shape rejected with a precise message (unknown subfields
 *     and unknown enum values are parse errors — the strict-parser precedent)
 *   - path traversal / absolute / backslash / install_dir-inside rejections
 *   - v1 manifests still parse (config is a v2 field; a config on v1 is
 *     schema drift) and the v1→v2 migration NEVER fabricates a config
 *     declaration (not in V2_CONTRACT_FIELDS)
 *   - channel-2c adoption carries a seed config declaration verbatim
 *
 * Pure parsing + pure helpers — no I/O beyond temp manifest strings, no
 * network, no git.
 *
 * @version 1.0.0
 */
import { describe, expect, test } from 'bun:test';

import {
  ENTRY_FIELDS_V2,
  V2_CONTRACT_FIELDS,
  DEP_CONFIG_MODES,
  DEP_CONFIG_MATERIALIZATIONS,
  ENV_KEY_RE,
  parseEnvKeys,
  migrateManifestV1ToV2,
  parseExternalDepsManifest,
  validateConfigDeclaration,
  type ExternalDepsManifest,
} from '../../scripts/lib/external-deps.ts';
import { adoptSeedEntries } from '../../scripts/helpers/external-deps-reconcile.ts';

// ── Fixtures ───────────────────────────────────────────────────────────────────

const VALID_CONFIG = {
  path: 'external-config/humanize.env',
  requires: ['LLM_PROVIDER', 'LLM_API_KEY', 'LLM_MODEL'],
  mode: 'required',
  materialize: 'clone-env',
};

function entryWith(extra: Record<string, unknown> = {}): Record<string, unknown> {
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
    ...extra,
  };
}

function manifestWith(entries: Array<Record<string, unknown>>): string {
  return JSON.stringify({ schema_version: 2, dependencies: entries });
}

function parseOrThrow(raw: string): ReturnType<typeof parseExternalDepsManifest> {
  return parseExternalDepsManifest(raw, 'test-manifest');
}

function parseExpectError(raw: string): string {
  try {
    parseExternalDepsManifest(raw, 'test-manifest');
  } catch (err) {
    return (err as Error).message;
  }
  return '<no error thrown>';
}

// ── Field-set plumbing (D1: appended to ENTRY_FIELDS_V2, NOT contract fields) ──

describe('config field registration (D1)', () => {
  test('config is an ENTRY_FIELDS_V2 member and absent from V2_CONTRACT_FIELDS', () => {
    expect(ENTRY_FIELDS_V2).toContain('config');
    expect(V2_CONTRACT_FIELDS).not.toContain('config');
  });

  test('the documented enum sets', () => {
    expect([...DEP_CONFIG_MODES]).toEqual(['required', 'optional-degrade']);
    expect([...DEP_CONFIG_MATERIALIZATIONS]).toEqual(['clone-env']);
    expect(ENV_KEY_RE.test('LLM_API_KEY')).toBe(true);
    expect(ENV_KEY_RE.test('_private')).toBe(true);
    expect(ENV_KEY_RE.test('1BAD')).toBe(false);
    expect(ENV_KEY_RE.test('HAS SPACE')).toBe(false);
    expect(ENV_KEY_RE.test('')).toBe(false);
  });
});

// ── §8: valid block round-trips ────────────────────────────────────────────────

describe('valid config declaration parses', () => {
  test('full block round-trips deep-equal', () => {
    const m = parseOrThrow(manifestWith([entryWith({ config: VALID_CONFIG })]));
    expect(m.dependencies[0].config).toEqual(VALID_CONFIG);
  });

  test('re-stringify + re-parse is stable (schema round-trip)', () => {
    const first = parseOrThrow(manifestWith([entryWith({ config: VALID_CONFIG })]));
    const again = parseOrThrow(JSON.stringify({ schema_version: 2, dependencies: first.dependencies }));
    expect(again.dependencies[0].config).toEqual(VALID_CONFIG);
  });

  test('optional-degrade mode parses; single-key requires parses', () => {
    const cfg = { ...VALID_CONFIG, mode: 'optional-degrade', requires: ['LLM_API_KEY'] };
    const m = parseOrThrow(manifestWith([entryWith({ config: cfg })]));
    expect(m.dependencies[0].config?.mode).toBe('optional-degrade');
  });

  test('absent config parses as undefined (dormant default — zero behavior change)', () => {
    const m = parseOrThrow(manifestWith([entryWith()]));
    expect(m.dependencies[0].config).toBeUndefined();
  });

  test('validateConfigDeclaration accepts the documented shape directly', () => {
    expect(validateConfigDeclaration(VALID_CONFIG, 't')).toEqual(VALID_CONFIG);
  });
});

// ── §8: each malformed shape rejected with a precise message ──────────────────

describe('malformed config shapes are parse errors with precise messages', () => {
  test('non-object config', () => {
    const msg = parseExpectError(manifestWith([entryWith({ config: 'external-config/x.env' })]));
    expect(msg).toContain('config must be an object');
  });

  test('unknown subfield rejected (strict-parser precedent)', () => {
    const cfg = { ...VALID_CONFIG, values: { LLM_API_KEY: 'sk-...' } };
    const msg = parseExpectError(manifestWith([entryWith({ config: cfg })]));
    expect(msg).toContain('config must have exactly path, requires, mode, materialize');
    expect(msg).toContain('values');
  });

  test('missing subfield (each of the four)', () => {
    for (const drop of ['path', 'requires', 'mode', 'materialize']) {
      const cfg: Record<string, unknown> = { ...VALID_CONFIG };
      delete cfg[drop];
      const msg = parseExpectError(manifestWith([entryWith({ config: cfg })]));
      expect(msg).toContain('config must have exactly path, requires, mode, materialize');
    }
  });

  test('empty path', () => {
    const msg = parseExpectError(manifestWith([entryWith({ config: { ...VALID_CONFIG, path: '' } })]));
    expect(msg).toContain('config.path must be a non-empty string');
  });

  test('absolute path', () => {
    const msg = parseExpectError(manifestWith([entryWith({ config: { ...VALID_CONFIG, path: '/etc/humanize.env' } })]));
    expect(msg).toContain('must be project-relative, not absolute');
  });

  test('backslash path', () => {
    const msg = parseExpectError(manifestWith([entryWith({ config: { ...VALID_CONFIG, path: 'external-config\\x.env' } })]));
    expect(msg).toContain('must use forward slashes');
  });

  test('.. traversal segment', () => {
    const msg = parseExpectError(manifestWith([entryWith({ config: { ...VALID_CONFIG, path: '../outside/humanize.env' } })]));
    expect(msg).toContain("must not contain '.' or '..' segments");
  });

  test("'.' segment", () => {
    const msg = parseExpectError(manifestWith([entryWith({ config: { ...VALID_CONFIG, path: './humanize.env' } })]));
    expect(msg).toContain("must not contain '.' or '..' segments");
  });

  test('requires: not an array / empty array / non-string member / bad key name / duplicate', () => {
    expect(parseExpectError(manifestWith([entryWith({ config: { ...VALID_CONFIG, requires: 'LLM_API_KEY' } })]))).toContain(
      'config.requires must be a non-empty array',
    );
    expect(parseExpectError(manifestWith([entryWith({ config: { ...VALID_CONFIG, requires: [] } })]))).toContain(
      'config.requires must be a non-empty array',
    );
    expect(parseExpectError(manifestWith([entryWith({ config: { ...VALID_CONFIG, requires: [42] } })]))).toContain(
      'config.requires[0] must be an env-style key name',
    );
    expect(parseExpectError(manifestWith([entryWith({ config: { ...VALID_CONFIG, requires: ['1BAD'] } })]))).toContain(
      'config.requires[0] must be an env-style key name',
    );
    expect(
      parseExpectError(manifestWith([entryWith({ config: { ...VALID_CONFIG, requires: ['LLM_API_KEY', 'LLM_API_KEY'] } })])),
    ).toContain("duplicate key 'LLM_API_KEY'");
  });

  test('unknown mode value is a parse error', () => {
    const msg = parseExpectError(manifestWith([entryWith({ config: { ...VALID_CONFIG, mode: 'best-effort' } })]));
    expect(msg).toContain('config.mode must be one of [required, optional-degrade]');
  });

  test('unknown materialize value is a parse error', () => {
    const msg = parseExpectError(manifestWith([entryWith({ config: { ...VALID_CONFIG, materialize: 'copy' } })]));
    expect(msg).toContain('config.materialize must be one of [clone-env]');
  });

  test('config.path under an install_dir is a cross-entry parse error', () => {
    const m = manifestWith([
      entryWith({ config: { ...VALID_CONFIG, path: 'external/humanize/.env' } }),
      entryWith({ id: 'other', install_dir: 'external/humanize/deeper' }),
    ]);
    const msg = parseExpectError(m);
    expect(msg).toContain('config.path');
    expect(msg).toContain('outside every external clone');
  });

  test('config.path under ANOTHER entry install_dir is rejected too (cross-entry)', () => {
    const msg = parseExpectError(
      manifestWith([
        entryWith({ config: { ...VALID_CONFIG, path: 'external/ppt-master/x.env' } }),
        entryWith({ id: 'ppt-master', install_dir: 'external/ppt-master', adapter: 'scripts/ppt-master-adapter.ts' }),
      ]),
    );
    expect(msg).toContain('outside every external clone');
  });
});

// ── §8: v1 manifests still parse; migration never fabricates config ───────────

describe('v1 manifests and migration (D1: config NOT in V2_CONTRACT_FIELDS)', () => {
  // Bare v1 entry — no v2 contract fields (they are unknown on v1).
  const v1Entry = (): Record<string, unknown> => ({
    id: 'humanize',
    repo: 'https://github.com/example/humanize',
    pin: 'v1.0.0',
    install: 'git clone --depth 1 --branch {pin} {repo} {dir}',
    install_dir: 'external/humanize',
    propagation: 'never',
  });

  test('a v1 manifest WITHOUT config still parses (dual parse preserved)', () => {
    const v1 = JSON.stringify({ schema_version: 1, dependencies: [v1Entry()] });
    const m = parseOrThrow(v1);
    expect(m.schema_version).toBe(1);
    expect(m.dependencies[0].config).toBeUndefined();
  });

  test('a config field on a v1 manifest is schema drift (unknown field)', () => {
    const v1 = JSON.stringify({ schema_version: 1, dependencies: [{ ...v1Entry(), config: VALID_CONFIG }] });
    const msg = parseExpectError(v1);
    expect(msg).toContain('unknown field(s) for schema v1');
    expect(msg).toContain('config');
  });

  test('v1→v2 migration takes contract fields from the seed but NEVER fabricates config', () => {
    const seed: ExternalDepsManifest = parseOrThrow(manifestWith([entryWith({ config: VALID_CONFIG })]));
    const v1 = JSON.stringify({
      schema_version: 1,
      dependencies: [
        { id: 'humanize', repo: 'https://github.com/example/humanize', pin: 'v1.0.0', install: 'git clone --depth 1 --branch {pin} {repo} {dir}', install_dir: 'external/humanize', propagation: 'never' },
      ],
    });
    const mig = migrateManifestV1ToV2(v1, seed);
    const dep = (mig.document.dependencies as Array<Record<string, unknown>>)[0];
    expect(dep.license).toBe('MIT');
    expect(dep.usage).toBe('as-is');
    expect(dep.adapter).toBe('scripts/humanize-adapter.ts');
    expect(dep.config).toBeUndefined();
    expect(mig.migrated).toEqual(['humanize']);
  });
});

// ── §8: channel-2c adoption carries config verbatim ───────────────────────────

describe('channel-2c adoption carries config verbatim', () => {
  test('adoptSeedEntries copies the seed entry including its config block', () => {
    const seed: ExternalDepsManifest = parseOrThrow(manifestWith([entryWith({ config: VALID_CONFIG })]));
    const result = adoptSeedEntries(manifestWith([]), seed);
    expect(result.ok).toBe(true);
    expect(result.adopted).toEqual(['humanize']);
    const dep = (result.document.dependencies as Array<Record<string, unknown>>)[0];
    expect(dep.config).toEqual(VALID_CONFIG);
    // And the adopted document strictly revalidates (config accepted on re-parse).
    expect(parseOrThrow(JSON.stringify(result.document)).dependencies[0].config).toEqual(VALID_CONFIG);
  });

  test('a project entry that already carries config is preserved verbatim (project entries win)', () => {
    const seed: ExternalDepsManifest = parseOrThrow(manifestWith([entryWith()]));
    const result = adoptSeedEntries(manifestWith([entryWith({ config: VALID_CONFIG })]), seed);
    expect(result.ok).toBe(true);
    expect(result.adopted).toEqual([]);
    const dep = (result.document.dependencies as Array<Record<string, unknown>>)[0];
    expect(dep.config).toEqual(VALID_CONFIG);
  });
});

// ── parseEnvKeys (loadEnv semantics, value-blind) ─────────────────────────────

describe('parseEnvKeys — loadEnv semantics (design D6/R4)', () => {
  test('plain KEY=VALUE lines', () => {
    const r = parseEnvKeys('LLM_PROVIDER=zai\nLLM_MODEL=gpt\n');
    expect(r.keys).toEqual(['LLM_PROVIDER', 'LLM_MODEL']);
    expect(r.emptyKeys).toEqual([]);
    expect(r.malformedLines).toEqual([]);
  });

  test('export prefix and quotes tolerated (upstream loadEnv semantics)', () => {
    const r = parseEnvKeys(`export LLM_PROVIDER="zai"\nexport  LLM_API_KEY='sk-x'\nexport LLM_MODEL=gpt\n`);
    expect(r.keys).toEqual(['LLM_PROVIDER', 'LLM_API_KEY', 'LLM_MODEL']);
    expect(r.emptyKeys).toEqual([]);
  });

  test('comments and blank lines skipped', () => {
    const r = parseEnvKeys('# comment\n\nLLM_PROVIDER=zai\n   # indented comment\n');
    expect(r.keys).toEqual(['LLM_PROVIDER']);
    expect(r.malformedLines).toEqual([]);
  });

  test('empty values reported as emptyKeys (OQ3) — value itself never returned', () => {
    const r = parseEnvKeys('LLM_PROVIDER=zai\nLLM_API_KEY=\nLLM_MODEL=""\n');
    expect(r.keys).toEqual(['LLM_PROVIDER', 'LLM_API_KEY', 'LLM_MODEL']);
    expect(r.emptyKeys).toEqual(['LLM_API_KEY', 'LLM_MODEL']);
  });

  test('malformed lines reported by NUMBER only (no content echo)', () => {
    const r = parseEnvKeys('LLM_PROVIDER=zai\nNOT_AN_ASSIGNMENT\n=NOKEY\n1BAD=x\n');
    expect(r.malformedLines).toEqual([2, 3, 4]);
  });

  test('duplicate keys: last assignment wins for emptiness, key listed once', () => {
    const r = parseEnvKeys('LLM_API_KEY=\nLLM_API_KEY=sk-late\n');
    expect(r.keys).toEqual(['LLM_API_KEY']);
    expect(r.emptyKeys).toEqual([]);
  });
});
