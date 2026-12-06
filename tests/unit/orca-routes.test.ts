/**
 * orca-routes.test.ts — route table, catalog parser and effort-rule pins for
 * scripts/lib/orca-dispatch-lib.ts
 * (design docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md §2, §3, §8;
 * ADR-0114).
 * @version 1.0.0
 *
 * Covers §16.1 items 1-12 and 18-19 at the pure-function level: the six verified
 * `orca agent models` payload shapes (including the typed failures and the
 * malformed/zero-model fail-closed path), orca_routes reading, route resolution
 * (default = first pinnable, explicit route, unknown route, all-unpinnable),
 * registry-id / provider-prefixed / model_aliases translation, and the effort rule
 * (`off` ranks below `low`, `default` is never selected, medium rounds up on
 * catalogs without it, `fixed:high` is reported as policy).
 */

import { describe, expect, test } from 'bun:test';
import {
  EFFORT_ORDER,
  PLATFORMS,
  effortPolicyOf,
  legacyRoutes,
  normalizeModelId,
  orcaRoutes,
  parseOrcaModels,
  pickEffort,
  resolveModelInRoute,
  resolveRoute,
  routesForPlatform,
  translateModelId,
  unpinnedResolution,
  type OrcaRoute,
  type Tier,
} from '../../scripts/lib/orca-dispatch-lib.ts';
import { PLATFORMS as validatorPlatformsList } from '../../scripts/validate-model-registry.ts';

// ── payload fixtures (shapes copied from live `orca agent models --json` output) ──

const EFFORTS = (...values: string[]) => values.map((value) => ({ value, label: value }));

const CLAUDE_PAYLOAD = {
  ok: true,
  result: {
    agent: 'claude',
    origin: 'probe',
    fetchedAt: 1796578168941,
    models: [
      {
        id: 'claude-opus-5-5',
        label: 'Opus 5.5',
        efforts: EFFORTS('low', 'medium', 'high', 'xhigh', 'max'),
        chatEfforts: EFFORTS('ultracode'),
      },
      { id: 'claude-sonnet-5-5', efforts: EFFORTS('low', 'medium', 'high', 'xhigh', 'max') },
      { id: 'claude-haiku-5-5', efforts: EFFORTS('low', 'medium', 'high') },
    ],
  },
};

// opencode: 116 provider/model ids incl. the real zai + deepseek rows; every entry
// carries the literal `default` effort label the parser must drop.
const OPENCODE_IDS = [
  ...Array.from({ length: 112 }, (_, i) => ({ id: `vendor${i}/model-${i}`, efforts: EFFORTS('low', 'high', 'default') })),
  { id: 'zai-coding-plan/glm-5.4', efforts: EFFORTS('low', 'high', 'max', 'default') },
  { id: 'zai-coding-plan/glm-5.3-flash', efforts: EFFORTS('low', 'high', 'max', 'default') },
  { id: 'opencode/deepseek-v4-pro', efforts: EFFORTS('high', 'max', 'default') },
  { id: 'opencode/deepseek-v4.1-flash', efforts: EFFORTS('low', 'high', 'max', 'default') },
];
const OPENCODE_PAYLOAD = { ok: true, result: { agent: 'opencode', origin: 'probe', fetchedAt: 1, models: OPENCODE_IDS } };

// dsh: array-form ids (verified: JSON-array strings), efforts off/low/high/max.
const dshModel = (provider: string, id: string) => ({
  id: JSON.stringify([provider, id]),
  efforts: EFFORTS('off', 'low', 'high', 'max'),
});
const DSH_PAYLOAD = {
  ok: true,
  result: {
    agent: 'dsh',
    origin: 'probe',
    fetchedAt: 1796578168941,
    models: [
      dshModel('deepseek-official', 'deepseek-v4-flash'),
      dshModel('deepseek-official', 'deepseek-flash'),
      dshModel('deepseek-official', 'deepseek-v4-pro'),
      dshModel('deepseek-account', 'deepseek-flash'),
      dshModel('deepseek-account', 'deepseek-v4-pro'),
    ],
  },
};

// antigravity: one model on this account, defaultEffort high.
const ANTIGRAVITY_PAYLOAD = {
  ok: true,
  result: {
    agent: 'antigravity',
    origin: 'probe',
    fetchedAt: 1796578168941,
    models: [{ id: 'gemini-4-hydrogen', defaultEffort: 'high', efforts: EFFORTS('low', 'medium', 'high', 'xhigh') }],
  },
};

const ERROR = (code: string, message: string) => ({ ok: false, error: { code, message } });

const capabilityUnsupported = ERROR('capability_unsupported', 'Agent zcode does not support --model at launch.');
const catalogUnavailable = ERROR('model_catalog_unavailable', 'No model catalog for agent copilot.');
const unknownAgent = ERROR('invalid_argument', 'Unknown TUI agent "gemini"');

const REGISTRY: Record<string, Record<Tier, string>> = {
  claude: { high: 'claude-opus-5-5', medium: 'claude-sonnet-5-5', low: 'claude-haiku-5-5' },
  zai: { high: 'glm-5.4', medium: 'glm-5.3-flash', low: 'glm-5.3-flash' },
  deepseek: { high: 'deepseek-v4-pro', medium: 'deepseek-flash', low: 'deepseek-flash' },
  antigravity: { high: 'gemini-4-carbon', medium: 'gemini-4-hydrogen', low: 'gemini-3.8-flash' },
};

const ROUTES = {
  claude: { route: 'claude', agent: 'claude', pinnable: true, model_form: 'registry-id' } as OrcaRoute,
  zaiDefault: {
    route: 'opencode-zai',
    agent: 'opencode',
    pinnable: true,
    model_form: 'provider-prefixed',
    provider: 'zai-coding-plan',
    effort_policy: 'fixed:high',
  } as OrcaRoute,
  zcode: {
    route: 'zcode',
    agent: 'zcode',
    pinnable: false,
    evidence: 'orca agent models --agent zcode --json → capability_unsupported (2026-12-07): Agent zcode does not support --model at launch.',
  } as OrcaRoute,
  dsh: {
    route: 'dsh',
    agent: 'dsh',
    pinnable: true,
    model_form: 'provider-prefixed',
    provider: 'deepseek-official',
    effort_surface: 'chat',
    effort_policy: 'tier',
  } as OrcaRoute,
  dshAccount: {
    route: 'dsh-account',
    agent: 'dsh',
    pinnable: true,
    model_form: 'provider-prefixed',
    provider: 'deepseek-account',
    effort_surface: 'chat',
    effort_policy: 'tier',
  } as OrcaRoute,
  opencodeDeepseek: {
    route: 'opencode-deepseek',
    agent: 'opencode',
    pinnable: true,
    model_form: 'provider-prefixed',
    provider: 'opencode',
    effort_policy: 'tier',
    model_aliases: { 'deepseek-flash': 'deepseek-v4.1-flash' },
  } as OrcaRoute,
};

function catalogOf(payload: unknown) {
  const parsed = parseOrcaModels(payload);
  if (!parsed.ok || !parsed.catalog) throw new Error(`fixture payload did not parse: ${parsed.error?.message}`);
  return parsed.catalog;
}

// ── §16.1 items 1-7: catalog parser ─────────────────────────────────────────

describe('parseOrcaModels — the six verified payload shapes', () => {
  test('1. claude-shaped: plain ids, multi-level efforts, chatEfforts ignored', () => {
    const result = parseOrcaModels(CLAUDE_PAYLOAD);
    expect(result.ok).toBe(true);
    const catalog = result.catalog!;
    expect([...catalog.models.keys()].sort()).toEqual(['claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5-5']);
    expect(catalog.models.get('claude-opus-5-5')).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    expect(catalog.models.get('claude-haiku-5-5')).toEqual(['low', 'medium', 'high']);
    // chatEfforts is a per-surface extra (ultracode) and never joins the effort set.
    expect(catalog.models.get('claude-opus-5-5')).not.toContain('ultracode');
    expect(catalog.fetchedAt).toBe(1796578168941);
    expect(catalog.origin).toBe('probe');
  });

  test('2. opencode-shaped: 116 provider/model ids preserved, literal `default` filtered out', () => {
    const catalog = catalogOf(OPENCODE_PAYLOAD);
    expect(catalog.models.size).toBe(116);
    expect(catalog.models.has('zai-coding-plan/glm-5.4')).toBe(true);
    expect(catalog.models.get('zai-coding-plan/glm-5.4')).toEqual(['low', 'high', 'max']);
    expect(catalog.models.get('zai-coding-plan/glm-5.4')).not.toContain('default');
    for (const efforts of catalog.models.values()) expect(efforts ?? []).not.toContain('default');
  });

  test('3. dsh-shaped: JSON-array-string ids join to provider/model, `off` is kept', () => {
    const catalog = catalogOf(DSH_PAYLOAD);
    expect([...catalog.models.keys()]).toEqual([
      'deepseek-official/deepseek-v4-flash',
      'deepseek-official/deepseek-flash',
      'deepseek-official/deepseek-v4-pro',
      'deepseek-account/deepseek-flash',
      'deepseek-account/deepseek-v4-pro',
    ]);
    expect(catalog.models.get('deepseek-official/deepseek-v4-pro')).toEqual(['off', 'low', 'high', 'max']);
  });

  test('4. capability_unsupported → typed unpinnable result, no exit inside the parser', () => {
    const result = parseOrcaModels(capabilityUnsupported);
    expect(result.ok).toBe(false);
    expect(result.catalog).toBeUndefined();
    expect(result.error).toEqual({
      kind: 'unpinnable',
      code: 'capability_unsupported',
      message: 'Agent zcode does not support --model at launch.',
    });
  });

  test('5. model_catalog_unavailable → distinct catalog-unavailable result', () => {
    expect(parseOrcaModels(catalogUnavailable).error).toMatchObject({
      kind: 'catalog-unavailable',
      code: 'model_catalog_unavailable',
    });
  });

  test('6. invalid_argument → distinct unknown-agent result', () => {
    const error = parseOrcaModels(unknownAgent).error;
    expect(error).toMatchObject({ kind: 'unknown-agent', code: 'invalid_argument' });
    expect(error?.message).toContain('Unknown TUI agent "gemini"');
  });

  test('7. malformed / empty / zero-model payloads fail closed (never an unchecked catalog)', () => {
    for (const payload of [
      undefined,
      null,
      {},
      { ok: true },
      { ok: true, result: {} },
      { ok: true, result: { models: 'nope' } },
      { ok: true, result: { models: [] } },
      { ok: false },
      { ok: false, error: { code: 'something_new', message: 'unrecognized' } },
    ]) {
      const result = parseOrcaModels(payload);
      expect(result.ok).toBe(false);
      expect(result.catalog).toBeUndefined();
      expect(result.error?.kind).toBe('malformed');
    }
  });

  test('efforts given as plain strings and an absent efforts array are both tolerated', () => {
    const catalog = catalogOf({ ok: true, result: { models: [{ id: 'm1', efforts: ['low', 'default', 'high'] }, { id: 'm2' }] } });
    expect(catalog.models.get('m1')).toEqual(['low', 'high']);
    expect(catalog.models.get('m2')).toBeUndefined();
  });

  test('normalizeModelId leaves plain ids alone and tolerates a broken array form', () => {
    expect(normalizeModelId('claude-opus-5-5')).toBe('claude-opus-5-5');
    expect(normalizeModelId('opencode/deepseek-v4-pro')).toBe('opencode/deepseek-v4-pro');
    expect(normalizeModelId('["a","b"]')).toBe('a/b');
    expect(normalizeModelId('["a"]')).toBe('["a"]');
    expect(normalizeModelId('[not json')).toBe('[not json');
  });
});

// ── orca_routes reading ─────────────────────────────────────────────────────

const SCHEMA = {
  models: REGISTRY,
  orca_routes: {
    platforms: {
      claude: [ROUTES.claude],
      gemini: [],
      antigravity: [{ route: 'antigravity', agent: 'antigravity', pinnable: true, model_form: 'registry-id' }],
      'gemini-cli': [],
      codex: [{ route: 'codex', agent: 'codex', pinnable: true, model_form: 'registry-id' }],
      deepseek: [ROUTES.dsh, ROUTES.dshAccount, ROUTES.opencodeDeepseek],
      hermes: [{ route: 'hermes', agent: 'hermes', pinnable: false, evidence: 'capability_unsupported' }],
      zai: [ROUTES.zaiDefault, ROUTES.zcode],
      zcode: [{ route: 'zcode', agent: 'zcode', pinnable: false, evidence: 'same harness as zai.zcode' }],
    },
  },
};

describe('orca_routes reader', () => {
  test('reads the declared table and preserves optional fields', () => {
    const table = orcaRoutes(SCHEMA)!;
    expect(Object.keys(table).sort()).toEqual([...PLATFORMS].sort());
    expect(table.deepseek).toHaveLength(3);
    expect(table.deepseek?.[0]).toMatchObject({ route: 'dsh', provider: 'deepseek-official', effort_surface: 'chat' });
    expect(table.deepseek?.[2]?.model_aliases).toEqual({ 'deepseek-flash': 'deepseek-v4.1-flash' });
    expect(table.gemini).toEqual([]);
  });

  test('absent block → null (the §17.2 legacy path), declared-but-empty → []', () => {
    expect(orcaRoutes({ models: {} })).toBeNull();
    expect(orcaRoutes(null)).toBeNull();
    expect(routesForPlatform({ models: {} }, 'claude')).toBeNull();
    expect(routesForPlatform(SCHEMA, 'gemini')).toEqual([]);
    expect(routesForPlatform(SCHEMA, 'claude')).toHaveLength(1);
  });

  test('a shape Step 6 would reject is never trusted at dispatch time', () => {
    const table = orcaRoutes({
      orca_routes: {
        platforms: {
          claude: [{ route: 'ok', agent: 'claude', pinnable: true }, { agent: 'no-route-id' }, 'not-an-object'],
        },
      },
    })!;
    expect(table.claude).toHaveLength(1);
    expect(table.claude?.[0]?.pinnable).toBe(true);
  });

  test('legacyRoutes synthesizes the three pre-routes platforms and refuses the rest', () => {
    expect(legacyRoutes('claude')).toEqual([{ route: 'claude', agent: 'claude', pinnable: true, model_form: 'registry-id' }]);
    expect(legacyRoutes('codex')?.[0]?.agent).toBe('codex');
    expect(legacyRoutes('antigravity')?.[0]?.agent).toBe('antigravity');
    expect(legacyRoutes('zai')).toBeNull();
    expect(legacyRoutes('deepseek')).toBeNull();
  });
});

// ── §16.1 items 8-12: route resolution + translation ───────────────────────

describe('resolveRoute (design §3.2)', () => {
  test('default is the first pinnable route; explicit route disables the default', () => {
    const zai = routesForPlatform(SCHEMA, 'zai')!;
    expect(resolveRoute(zai)).toMatchObject({ ok: true, explicit: false, route: { route: 'opencode-zai' } });
    expect(resolveRoute(zai, 'zcode')).toMatchObject({ ok: true, explicit: true, route: { route: 'zcode' } });
  });

  test('an explicit unknown route names the available ids', () => {
    const result = resolveRoute(routesForPlatform(SCHEMA, 'zai')!, 'nope');
    expect(result).toEqual({ ok: false, kind: 'unknown-route', available: ['opencode-zai', 'zcode'] });
  });

  test('no routes at all → no-route; routes but none pinnable → unpinnable', () => {
    expect(resolveRoute([])).toEqual({ ok: false, kind: 'no-route' });
    const onlyUnpinnable = [{ ...ROUTES.zcode }];
    const result = resolveRoute(onlyUnpinnable);
    expect(result.ok).toBe(false);
    if (!result.ok && result.kind === 'unpinnable') expect(result.routes.map((r) => r.route)).toEqual(['zcode']);
    else throw new Error('expected unpinnable');
  });
});

describe('translateModelId', () => {
  test('registry-id routes pass the id verbatim (and honor an alias)', () => {
    expect(translateModelId(ROUTES.claude, 'claude-opus-5-5')).toBe('claude-opus-5-5');
    expect(translateModelId({ ...ROUTES.claude, model_aliases: { a: 'b' } }, 'a')).toBe('b');
  });

  test('provider-prefixed routes join provider/id, and an alias replaces the id segment', () => {
    expect(translateModelId(ROUTES.dsh, 'deepseek-v4-pro')).toBe('deepseek-official/deepseek-v4-pro');
    expect(translateModelId(ROUTES.dshAccount, 'deepseek-flash')).toBe('deepseek-account/deepseek-flash');
    expect(translateModelId(ROUTES.zaiDefault, 'glm-5.4')).toBe('zai-coding-plan/glm-5.4');
    expect(translateModelId(ROUTES.opencodeDeepseek, 'deepseek-flash')).toBe('opencode/deepseek-v4.1-flash');
    expect(translateModelId(ROUTES.opencodeDeepseek, 'deepseek-v4-pro')).toBe('opencode/deepseek-v4-pro');
  });

  test('an alias already carrying a provider segment is not prefixed twice', () => {
    expect(translateModelId({ ...ROUTES.dsh, model_aliases: { x: 'other/x' } }, 'x')).toBe('other/x');
  });
});

describe('resolveModelInRoute — tier floor + effort rule', () => {
  test('8. claude: registry ids verbatim, catalog consulted (no unchecked source exists)', () => {
    const r = resolveModelInRoute({
      tier: 'high',
      registry: REGISTRY.claude,
      route: ROUTES.claude,
      catalog: catalogOf(CLAUDE_PAYLOAD).models,
    });
    expect(r).toMatchObject({
      ok: true,
      source: 'registry',
      model: 'claude-opus-5-5',
      effort: 'high',
      effortRequested: 'high',
      effortPolicy: 'tier',
      effortSubstituted: false,
    });
  });

  test('9. zai: fixed:high on every tier, model still chosen by tier', () => {
    const catalog = catalogOf(OPENCODE_PAYLOAD).models;
    const high = resolveModelInRoute({ tier: 'high', registry: REGISTRY.zai, route: ROUTES.zaiDefault, catalog });
    expect(high).toMatchObject({ model: 'zai-coding-plan/glm-5.4', effort: 'high', effortPolicy: 'fixed:high', effortSubstituted: false });
    for (const tier of ['medium', 'low'] as Tier[]) {
      const r = resolveModelInRoute({ tier, registry: REGISTRY.zai, route: ROUTES.zaiDefault, catalog });
      expect(r).toMatchObject({
        model: 'zai-coding-plan/glm-5.3-flash',
        effort: 'high',
        effortRequested: tier,
        effortPolicy: 'fixed:high',
        effortSubstituted: true,
      });
      expect(effortPolicyOf(ROUTES.zaiDefault)).toEqual({ policy: 'fixed:high', fixed: 'high' });
    }
  });

  test('10. deepseek dsh: provider-prefixed registry ids', () => {
    const catalog = catalogOf(DSH_PAYLOAD).models;
    expect(
      resolveModelInRoute({ tier: 'high', registry: REGISTRY.deepseek, route: ROUTES.dsh, catalog }),
    ).toMatchObject({ model: 'deepseek-official/deepseek-v4-pro', effort: 'high' });
    expect(
      resolveModelInRoute({ tier: 'medium', registry: REGISTRY.deepseek, route: ROUTES.dsh, catalog }),
    ).toMatchObject({ model: 'deepseek-official/deepseek-flash', effort: 'high', effortRequested: 'medium', effortSubstituted: true });
  });

  test('11. opencode-deepseek: aliases apply after the floor rule (medium/low → v4.1-flash)', () => {
    const catalog = catalogOf(OPENCODE_PAYLOAD).models;
    expect(
      resolveModelInRoute({ tier: 'high', registry: REGISTRY.deepseek, route: ROUTES.opencodeDeepseek, catalog }),
    ).toMatchObject({ model: 'opencode/deepseek-v4-pro', effort: 'high' });
    for (const tier of ['medium', 'low'] as Tier[]) {
      expect(
        resolveModelInRoute({ tier, registry: REGISTRY.deepseek, route: ROUTES.opencodeDeepseek, catalog }),
      ).toMatchObject({ model: 'opencode/deepseek-v4.1-flash' });
    }
  });

  test('12. dsh-account: the account provider segment', () => {
    const catalog = catalogOf(DSH_PAYLOAD).models;
    expect(
      resolveModelInRoute({ tier: 'low', registry: REGISTRY.deepseek, route: ROUTES.dshAccount, catalog }),
    ).toMatchObject({ model: 'deepseek-account/deepseek-flash' });
  });

  test('floor rule: a higher-tier registry model stands in; a missing tier without --allow-lower refuses', () => {
    const catalog = catalogOf(ANTIGRAVITY_PAYLOAD).models;
    const medium = resolveModelInRoute({ tier: 'medium', registry: REGISTRY.antigravity, route: ROUTES.claude, catalog });
    expect(medium).toMatchObject({ ok: true, model: 'gemini-4-hydrogen', source: 'registry' });
    const refused = resolveModelInRoute({ tier: 'high', registry: REGISTRY.antigravity, route: ROUTES.claude, catalog });
    expect(refused.ok).toBe(false);
    expect(refused.source).toBe('refused');
    expect(refused.model).toBeUndefined();
    expect(refused.available?.map((a) => a.model)).toEqual(['gemini-4-hydrogen']);
    expect(refused.defaultEffort).toBeNull(); // resolveModelInRoute only reports what it was given
  });
});

describe('effort rule (design §8)', () => {
  test('18. medium rounds UP (never down) on a catalog without medium; `off` is never selected', () => {
    expect(pickEffort('medium', ['off', 'low', 'high', 'max'])).toEqual({ kind: 'level', effort: 'high', substituted: true });
    expect(pickEffort('high', ['off', 'low', 'high', 'max'])).toEqual({ kind: 'level', effort: 'high', substituted: false });
    expect(pickEffort('low', ['off', 'low', 'high', 'max'])).toEqual({ kind: 'level', effort: 'low', substituted: false });
    for (const tier of ['high', 'medium', 'low'] as Tier[]) {
      const pick = pickEffort(tier, ['off', 'low', 'high', 'max']);
      expect(pick.kind === 'level' ? pick.effort : null).not.toBe('off');
    }
    // A level stronger than the catalog's ceiling falls back to the ceiling.
    expect(pickEffort('max', ['low', 'high'])).toEqual({ kind: 'level', effort: 'high', substituted: true });
    // `default` is a label, never a candidate.
    expect(pickEffort('max', ['low', 'high', 'default'])).toEqual({ kind: 'level', effort: 'high', substituted: true });
  });

  test('M2. a model with no effort list yields no effort at all (unknown is not "supports everything")', () => {
    expect(pickEffort('high', undefined)).toEqual({ kind: 'none' });
    expect(pickEffort('high', [])).toEqual({ kind: 'none' });
    // Every value filtered as a pseudo-value: still "no efforts", never the wanted level.
    expect(pickEffort('high', ['default'])).toEqual({ kind: 'none' });

    const catalog = catalogOf({ ok: true, result: { models: [{ id: 'claude-opus-5-5' }] } });
    const r = resolveModelInRoute({ tier: 'high', registry: REGISTRY.claude, route: ROUTES.claude, catalog: catalog.models });
    expect(r.ok).toBe(true);
    expect(r.model).toBe('claude-opus-5-5');
    expect(r.effort).toBeUndefined();
    expect(r.effortSubstituted).toBe(false);
    expect(r.reason).toContain('catalog reports no efforts for claude-opus-5-5');
  });

  test('`off` ranks below `low` in EFFORT_ORDER', () => {
    expect(EFFORT_ORDER.indexOf('off')).toBe(0);
    expect(EFFORT_ORDER.indexOf('off')).toBeLessThan(EFFORT_ORDER.indexOf('low'));
  });

  test('20. --effort override that the catalog cannot express is recorded as a substitution', () => {
    const catalog = catalogOf(OPENCODE_PAYLOAD).models;
    const r = resolveModelInRoute({
      tier: 'low',
      registry: REGISTRY.zai,
      route: ROUTES.zaiDefault,
      catalog,
      effort: 'max',
    });
    // glm-5.3-flash supports max, so the override holds without substitution.
    expect(r).toMatchObject({ effort: 'max', effortRequested: 'max', effortSubstituted: false });
    const over = resolveModelInRoute({
      tier: 'low',
      registry: REGISTRY.claude,
      route: ROUTES.claude,
      catalog: catalogOf(CLAUDE_PAYLOAD).models,
      effort: 'ultra',
    });
    expect(over).toMatchObject({ effort: 'high', effortRequested: 'ultra', effortSubstituted: true });
    expect(over.reason).toContain('ultra not supported');
  });

  test('19. dsh actions surface: effort policy still reports tier, model second', () => {
    // The surface rule itself is CLI-level (chat default / terminal refusal); the
    // pure layer pins that dsh keeps policy `tier` and no fixed level.
    expect(effortPolicyOf(ROUTES.dsh)).toEqual({ policy: 'tier', fixed: null });
    expect(ROUTES.dsh.effort_surface).toBe('chat');
  });
});

describe('unpinnedResolution (design §7)', () => {  test('records the intended model, no model, no effort, source unpinned', () => {
    const r = unpinnedResolution({ tier: 'high', registry: REGISTRY.zai, route: ROUTES.zcode });
    expect(r).toMatchObject({
      ok: true,
      source: 'unpinned',
      requestedModel: 'glm-5.4',
      effortRequested: 'high',
      effortPolicy: 'tier',
    });
    expect(r.model).toBeUndefined();
    expect(r.effort).toBeUndefined();
    expect(r.reason).toContain('unpinnable');
  });
});

// ── QA M5: the two platform vocabularies cannot drift apart ─────────────────

describe('PLATFORMS is one vocabulary (QA M5)', () => {
  test('the dispatch lib and the validator carry the same platform list, in the same order', () => {
    // Two hand-maintained lists exist (the delivered lib cannot import the L0-only
    // validator), so a platform added to one only must fail here.
    const validatorPlatforms = [...validatorPlatformsList];
    expect([...PLATFORMS]).toEqual(validatorPlatforms);
    expect(new Set(PLATFORMS).size).toBe(PLATFORMS.length);
  });
});
