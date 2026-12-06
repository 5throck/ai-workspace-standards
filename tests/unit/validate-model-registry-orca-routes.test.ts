/**
 * validate-model-registry-orca-routes.test.ts — Step 6 `validateOrcaRoutesSchema`
 * pins (design docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md
 * §13.1, §16.1 items 23-26; ADR-0114).
 * @version 1.0.0
 *
 * Covers: `deepseek` joining PLATFORMS with exactly three tiers; the `orca_routes`
 * block being required at the workspace root and skipped-with-a-note in delivered
 * contexts; one FAIL per structural violation (duplicate route id, pinnable:false
 * without evidence, provider-prefixed without provider, an alias key that is not a
 * registry id, an out-of-range `fixed:` level, a platform-set mismatch, a registry
 * row without exactly high|medium|low); and the AGENTS.md `distinct` prose failure
 * being reproducible when the deepseek ids are missing.
 */

import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PLATFORMS,
  printReport,
  runModelRegistryValidation,
  validateOrcaRoutesSchema,
  type ModelRegistryReport,
} from '../../scripts/validate-model-registry.ts';

const REPO_ROOT = join(import.meta.dir, '..', '..');

/** The real 9-platform registry (mirrors docs/workspace-schema.json models). */
const MODELS = {
  claude: { high: 'claude-opus-5-5', medium: 'claude-sonnet-5-5', low: 'claude-haiku-5-5' },
  gemini: { high: 'gemini-3.1-pro', medium: 'gemini-3.8-flash', low: 'gemini-3.8-flash' },
  antigravity: { high: 'gemini-4-carbon', medium: 'gemini-4-hydrogen', low: 'gemini-3.8-flash' },
  'gemini-cli': { high: 'gemini-3.1-pro', medium: 'gemini-3.8-flash', low: 'gemini-3.8-flash' },
  codex: { high: 'gpt-6.2-sol', medium: 'gpt-6.1-terra', low: 'gpt-6-luna' },
  deepseek: { high: 'deepseek-v4-pro', medium: 'deepseek-flash', low: 'deepseek-flash' },
  hermes: { high: 'claude-opus-5-5', medium: 'claude-sonnet-5-5', low: 'claude-haiku-5-5' },
  zai: { high: 'glm-5.4', medium: 'glm-5.3-flash', low: 'glm-5.3-flash' },
  zcode: { high: 'glm-5.4', medium: 'glm-5.3-flash', low: 'glm-5.3-flash' },
};

/** The production route table (docs/workspace-schema.json orca_routes). */
const ROUTE_TABLE = {
  platforms: {
    claude: [{ route: 'claude', agent: 'claude', pinnable: true, model_form: 'registry-id' }],
    gemini: [],
    antigravity: [{ route: 'antigravity', agent: 'antigravity', pinnable: true, model_form: 'registry-id' }],
    'gemini-cli': [],
    codex: [{ route: 'codex', agent: 'codex', pinnable: true, model_form: 'registry-id' }],
    deepseek: [
      {
        route: 'dsh',
        agent: 'dsh',
        pinnable: true,
        model_form: 'provider-prefixed',
        provider: 'deepseek-official',
        effort_surface: 'chat',
        effort_policy: 'tier',
      },
      {
        route: 'dsh-account',
        agent: 'dsh',
        pinnable: true,
        model_form: 'provider-prefixed',
        provider: 'deepseek-account',
        effort_surface: 'chat',
        effort_policy: 'tier',
      },
      {
        route: 'opencode-deepseek',
        agent: 'opencode',
        pinnable: true,
        model_form: 'provider-prefixed',
        provider: 'opencode',
        effort_policy: 'tier',
        model_aliases: { 'deepseek-flash': 'deepseek-v4.1-flash' },
      },
    ],
    hermes: [{ route: 'hermes', agent: 'hermes', pinnable: false, evidence: 'capability_unsupported' }],
    zai: [
      {
        route: 'opencode-zai',
        agent: 'opencode',
        pinnable: true,
        model_form: 'provider-prefixed',
        provider: 'zai-coding-plan',
        effort_policy: 'fixed:high',
      },
      { route: 'zcode', agent: 'zcode', pinnable: false, effort_policy: 'tier', evidence: 'capability_unsupported' },
    ],
    zcode: [{ route: 'zcode', agent: 'zcode', pinnable: false, evidence: 'same harness as zai.zcode' }],
  },
};

/** Deep clone so each test can mutate its own table. */
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** The managed tier block the `distinct` prose check parses. */
function agentsMd(models: Record<string, Record<string, string>>, opts?: { drop?: string }): string {
  const tiers = ['high', 'medium', 'low'] as const;
  const ids = (tier: (typeof tiers)[number]): string[] =>
    [...new Set(Object.values(models).map((row) => row[tier]).filter((id): id is string => Boolean(id)))].sort();
  return [
    '# AGENTS.md fixture',
    '',
    '<!-- WORKSPACE-MANAGED: tier-model-mapping -->',
    ...tiers.map((tier) => {
      const list = ids(tier).filter((id) => id !== opts?.drop);
      return `- **${tier[0]!.toUpperCase()}${tier.slice(1)}-tier**: description (${list.join(' / ')})`;
    }),
    '<!-- /WORKSPACE-MANAGED -->',
    '',
  ].join('\n');
}

function makeFixture(opts?: {
  l0?: boolean;
  schema?: unknown;
  agentsMd?: string | null;
}): string {
  const root = mkdtempSync(join(tmpdir(), 'vmr-orca-'));
  mkdirSync(join(root, 'docs'), { recursive: true });
  mkdirSync(join(root, 'agents'), { recursive: true });
  writeFileSync(
    join(root, 'docs', 'workspace-schema.json'),
    JSON.stringify(opts?.schema ?? { models: MODELS, orca_routes: clone(ROUTE_TABLE) }),
    'utf-8',
  );
  writeFileSync(join(root, 'agents', 'alpha.md'), '---\nname: alpha\ntier: high\n---\n', 'utf-8');
  if (opts?.l0) writeFileSync(join(root, 'CONSTITUTION.md'), 'L0 marker\n', 'utf-8');
  if (opts?.agentsMd !== null) writeFileSync(join(root, 'AGENTS.md'), opts?.agentsMd ?? agentsMd(MODELS), 'utf-8');
  return root;
}

function withFixture<T>(opts: Parameters<typeof makeFixture>[0], fn: (root: string) => T): T {
  const root = makeFixture(opts);
  try {
    return fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// ── item 23: deepseek joins the vocabulary ──────────────────────────────────

describe('deepseek in the platform vocabulary (item 23)', () => {
  test('PLATFORMS carries deepseek as the ninth platform', () => {
    expect(PLATFORMS).toContain('deepseek');
    expect(PLATFORMS).toHaveLength(9);
  });

  test('models.deepseek declares exactly high|medium|low (high = pro, medium = low = flash)', () => {
    const schema = JSON.parse(
      require('node:fs').readFileSync(join(REPO_ROOT, 'docs', 'workspace-schema.json'), 'utf-8'),
    ) as { models: Record<string, Record<string, string>> };
    const row = schema.models.deepseek!;
    expect(Object.keys(row).sort()).toEqual(['high', 'low', 'medium']);
    expect(row.high).toBe('deepseek-v4-pro');
    expect(row.medium).toBe('deepseek-flash');
    expect(row.low).toBe('deepseek-flash');
  });
});

// ── validateOrcaRoutesSchema: one FAIL per structural violation (item 25) ────

describe('validateOrcaRoutesSchema structural rules', () => {
  test('the production table is clean', () => {
    expect(validateOrcaRoutesSchema(clone(ROUTE_TABLE), MODELS)).toEqual([]);
  });

  test('a duplicate route id across the block fails', () => {
    const table = clone(ROUTE_TABLE);
    (table.platforms.zai as Array<Record<string, unknown>>)[1]!.route = 'opencode-zai';
    const errors = validateOrcaRoutesSchema(table, MODELS);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('reuses route id "opencode-zai" for a different route');
  });

  test('L8. identical copies whose model_aliases keys are in a different order are NOT a conflict', () => {
    const table = clone(ROUTE_TABLE);
    const base = (table.platforms.deepseek as Array<Record<string, unknown>>)[2]!;
    table.platforms.deepseek = [
      { ...base, model_aliases: { 'deepseek-flash': 'deepseek-v4.1-flash', 'deepseek-v4-pro': 'deepseek-v4-pro' } },
      { ...base, model_aliases: { 'deepseek-v4-pro': 'deepseek-v4-pro', 'deepseek-flash': 'deepseek-v4.1-flash' } },
    ];
    expect(validateOrcaRoutesSchema(table, MODELS)).toEqual([]);
  });

  test('pinnable:false without evidence fails', () => {
    const table = clone(ROUTE_TABLE);
    delete (table.platforms.hermes as Array<Record<string, unknown>>)[0]!.evidence;
    const errors = validateOrcaRoutesSchema(table, MODELS);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('pinnable:false without `evidence`');
  });

  test('provider-prefixed without a provider fails', () => {
    const table = clone(ROUTE_TABLE);
    delete (table.platforms.deepseek as Array<Record<string, unknown>>)[0]!.provider;
    const errors = validateOrcaRoutesSchema(table, MODELS);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('provider-prefixed without a non-empty `provider`');
  });

  test('a pinnable route needs a valid model_form', () => {
    const table = clone(ROUTE_TABLE);
    delete (table.platforms.claude as Array<Record<string, unknown>>)[0]!.model_form;
    const errors = validateOrcaRoutesSchema(table, MODELS);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('model_form');
  });

  test('a model_aliases key that is not a registry id fails', () => {
    const table = clone(ROUTE_TABLE);
    (table.platforms.deepseek as Array<Record<string, unknown>>)[2]!.model_aliases = { 'not-a-registry-id': 'x' };
    const errors = validateOrcaRoutesSchema(table, MODELS);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('"not-a-registry-id" is not a models.deepseek id');
  });

  test('an out-of-range fixed: level fails (validator vocabulary, not EFFORT_ORDER)', () => {
    const table = clone(ROUTE_TABLE);
    (table.platforms.zai as Array<Record<string, unknown>>)[0]!.effort_policy = 'fixed:ultra';
    const errors = validateOrcaRoutesSchema(table, MODELS);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('fixed level "ultra"');
  });

  test('an unknown effort_surface value fails', () => {
    const table = clone(ROUTE_TABLE);
    (table.platforms.deepseek as Array<Record<string, unknown>>)[0]!.effort_surface = 'terminal-only';
    const errors = validateOrcaRoutesSchema(table, MODELS);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('effort_surface "terminal-only"');
  });

  test('platform set mismatch fails in both directions', () => {
    const extra = clone(ROUTE_TABLE);
    (extra.platforms as Record<string, unknown>).copilot = [];
    const extraErrors = validateOrcaRoutesSchema(extra, MODELS);
    expect(extraErrors).toHaveLength(1);
    expect(extraErrors[0]!.message).toContain('is not a registry platform');

    const missing = clone(ROUTE_TABLE);
    delete (missing.platforms as Record<string, unknown>).hermes;
    const missingErrors = validateOrcaRoutesSchema(missing, MODELS);
    expect(missingErrors).toHaveLength(1);
    expect(missingErrors[0]!.message).toContain('orca_routes.platforms.hermes is missing');
  });

  test('a registry row without exactly high|medium|low fails', () => {
    const models = clone(MODELS) as Record<string, Record<string, string>>;
    models.deepseek = { high: 'deepseek-v4-pro', medium: 'deepseek-flash' };
    const errors = validateOrcaRoutesSchema(clone(ROUTE_TABLE), models);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('models.deepseek must declare exactly high|medium|low');
  });

  test('a missing platforms object fails closed', () => {
    expect(validateOrcaRoutesSchema({ version: 1 }, MODELS)).toEqual([
      { file: 'docs/workspace-schema.json', message: expect.stringContaining('has no `platforms` object') },
    ] as never);
  });

  test('route and agent are required', () => {
    const table = clone(ROUTE_TABLE);
    (table.platforms.claude as unknown[]) = [{ route: '', pinnable: true, model_form: 'registry-id' }];
    const errors = validateOrcaRoutesSchema(table, MODELS);
    expect(errors.map((e) => e.message).join('\n')).toContain('no non-empty `route` id');
    expect(errors.map((e) => e.message).join('\n')).toContain('no non-empty `agent`');
  });
});

// ── item 24: presence rules per context ─────────────────────────────────────

describe('runModelRegistryValidation — Step 6 presence rule (item 24)', () => {
  test('L0 without orca_routes FAILs', () => {
    withFixture({ l0: true, schema: { models: MODELS } }, (root) => {
      const report = runModelRegistryValidation(root);
      expect(report.orcaRouteMismatches).toHaveLength(1);
      expect(report.orcaRouteMismatches![0]!.message).toContain('no orca_routes block');
      expect(report.skippedProseTargets.some((s) => s.label === 'orca_routes')).toBe(false);
    });
  });

  test('a delivered context without orca_routes is skipped with a visible note', () => {
    withFixture({ schema: { models: MODELS } }, (root) => {
      const report = runModelRegistryValidation(root);
      expect(report.orcaRouteMismatches).toEqual([]);
      expect(report.skippedProseTargets.some((s) => s.label === 'orca_routes')).toBe(true);
    });
  });

  test('a structurally invalid table FAILs at the workspace root', () => {
    const table = clone(ROUTE_TABLE);
    delete (table.platforms.hermes as Array<Record<string, unknown>>)[0]!.evidence;
    withFixture({ l0: true, schema: { models: MODELS, orca_routes: table } }, (root) => {
      const report = runModelRegistryValidation(root);
      expect(report.orcaRouteMismatches).toHaveLength(1);
      expect(report.orcaRouteMismatches![0]!.message).toContain('evidence');
    });
  });

  test('printReport renders the findings as ERROR lines', () => {
    const report: ModelRegistryReport = {
      isWorkspaceRoot: true,
      agentFilesChecked: 1,
      coverageFails: [],
      modelMismatches: [],
      registryWarns: [],
      proseMismatches: [],
      effortMapMismatches: [],
      orcaRouteMismatches: [{ file: 'docs/workspace-schema.json', message: 'orca_routes test finding' }],
      skippedProseTargets: [],
    };
    const errors: string[] = [];
    const orig = console.error;
    console.error = (...args: unknown[]) => errors.push(args.join(' '));
    try {
      printReport(report);
    } finally {
      console.error = orig;
    }
    expect(errors.some((e) => e.startsWith('ERROR: docs/workspace-schema.json: orca_routes test finding'))).toBe(true);
  });
});

// ── item 26: the AGENTS.md distinct check now requires the deepseek ids ──────

describe('AGENTS.md distinct prose check covers deepseek (item 26)', () => {
  test('the complete generated block passes', () => {
    withFixture({ l0: true }, (root) => {
      const report = runModelRegistryValidation(root);
      expect(report.proseMismatches).toEqual([]);
    });
  });

  test('removing deepseek-flash fails and names it on the medium and low rows', () => {
    withFixture({ l0: true, agentsMd: agentsMd(MODELS, { drop: 'deepseek-flash' }) }, (root) => {
      const report = runModelRegistryValidation(root);
      const messages = report.proseMismatches.map((m) => m.message);
      expect(messages.filter((m) => m.includes('deepseek-flash'))).toHaveLength(2); // medium + low
      for (const m of messages) expect(m).toContain('but registry says');
    });
  });

  test('removing deepseek-v4-pro fails on the high row', () => {
    withFixture({ l0: true, agentsMd: agentsMd(MODELS, { drop: 'deepseek-v4-pro' }) }, (root) => {
      const report = runModelRegistryValidation(root);
      expect(report.proseMismatches).toHaveLength(1);
      expect(report.proseMismatches[0]!.message).toContain('deepseek-v4-pro');
    });
  });
});
