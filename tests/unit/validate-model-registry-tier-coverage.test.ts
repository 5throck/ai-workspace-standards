/**
 * validate-model-registry.ts tier-coverage tests
 * (ADR-0102 §5 post-soak flip / T-20261027-003, design §8.3 step 11;
 *  recursive arm T-20261031-004 — spec
 *  docs/designs/2026-10-31-registry-platform-vocabulary-design.md §R2.1)
 * @version 1.2.0
 *
 * v1.2.0 (2026-12-07, design 2026-12-07-orca-multi-tool-tier-routing §4/§16.2 —
 * ADR-0113): the MODELS fixture gains the deepseek row (9 platforms) so it stays
 * representative of PLATFORMS, and the live-tree assertion tolerates the one
 * pending docs row (AGENTS.md §3.6 gains the deepseek ids in the docs batch).
 *
 * v1.1.0 (2026-10-31, T-20261031-004/-005/-007): the MODELS fixture rebases
 * codex to the GPT-6.x ids and gains the zcode row (8 platforms, mirroring
 * docs/workspace-schema.json 1.8.0); the recursive-walk fixtures pin the
 * v2.3.0 delivered-side scan — nested legacy map-form blocks FAIL with kind
 * `legacy-block` at any depth ≤ 6, nested scalar files pass, README files are
 * excluded at every level, and the depth cap + `_legacy`/hidden-dir skips hold.
 *
 * Covers the tier-coverage classification and the full validation run
 * against /tmp fixtures so no tracked file is touched: scalar valid/invalid,
 * legacy uniform/mixed/unknown-platform blocks, missing tier at L0 vs
 * delivered contexts, CRLF scalars, the legacy model-id comment check, and
 * the report-shape contract (bare ✓ PASS line printed only on a clean run).
 *
 * v2.1.0 (2026-10-27): the transition WARN classes RETIRED — legacy
 * per-platform blocks (uniform and mixed) FAIL in both contexts
 * (`legacy-block`), a missing tier declaration FAILs in delivered contexts
 * too (`missing-tier`; L0 keeps `missing-tier-l0`), and the TIER COVERAGE
 * WARN summary is gone. Every tier-coverage finding asserts coverageFails.
 * The fleet converged (0 map-form files under templates/ after
 * T-20261027-001 remediated co-safety's nested trees), enabling the flip
 * promised by ADR-0102 §5 / design §8.3 step 11. agent_tiers is
 * intentionally absent from every fixture — the schema block was REMOVED
 * (user ruling 2, 2026-10-26); the former L0 parity row is retired.
 */

import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  classifyAgentTier,
  extractFrontmatter,
  printReport,
  runModelRegistryValidation,
  validateEffortMapSource,
  walkAgentTree,
  type ModelRegistryReport,
} from '../../scripts/validate-model-registry.ts';

const REPO_ROOT = join(import.meta.dir, '..', '..');

/** The real registry models block (9 platforms) — copied into every fixture. */
const MODELS = {
  claude: { high: 'claude-opus-5-5', medium: 'claude-sonnet-5-5', low: 'claude-haiku-5-5' },
  gemini: { high: 'gemini-3.1-pro', medium: 'gemini-3.8-flash', low: 'gemini-3.8-flash' },
  antigravity: { high: 'gemini-3.1-pro', medium: 'gemini-3.8-flash', low: 'gemini-3.8-flash' },
  'gemini-cli': { high: 'gemini-3.1-pro', medium: 'gemini-3.8-flash', low: 'gemini-3.8-flash' },
  codex: { high: 'gpt-6.1-sol', medium: 'gpt-6.1-terra', low: 'gpt-6-luna' },
  deepseek: { high: 'deepseek-v4-pro', medium: 'deepseek-flash', low: 'deepseek-flash' },
  hermes: { high: 'claude-opus-5-5', medium: 'claude-sonnet-5-5', low: 'claude-haiku-5-5' },
  zai: { high: 'glm-5.3', medium: 'glm-5.3-flash', low: 'glm-5.3-flash' },
  zcode: { high: 'glm-5.3', medium: 'glm-5.3-flash', low: 'glm-5.3-flash' },
};
const KNOWN_PLATFORMS = Object.keys(MODELS);

function writeAgent(dir: string, name: string, body: string, crlf = false): void {
  writeFileSync(join(dir, 'agents', name), crlf ? body.replace(/\n/g, '\r\n') : body, 'utf-8');
}

/** Build a fixture workspace root. `l0` toggles the CONSTITUTION.md marker. */
function makeFixture(agentName: string, agentBody: string, opts?: { l0?: boolean; crlf?: boolean }): string {
  const root = mkdtempSync(join(tmpdir(), 'vmr-tier-'));
  mkdirSync(join(root, 'docs'), { recursive: true });
  mkdirSync(join(root, 'agents'), { recursive: true });
  writeFileSync(join(root, 'docs', 'workspace-schema.json'), JSON.stringify({ models: MODELS }), 'utf-8');
  writeAgent(root, agentName, agentBody, opts?.crlf);
  if (opts?.l0) writeFileSync(join(root, 'CONSTITUTION.md'), 'L0 marker\n', 'utf-8');
  return root;
}

// ── classifyAgentTier (pure) ──────────────────────────────────────────────────

describe('classifyAgentTier (ADR-0102 §9 matrix, pure)', () => {
  test('scalar valid', () => {
    const cls = classifyAgentTier('---\nname: x\ntier: medium\nmodel: inherit\n---\nbody\n', KNOWN_PLATFORMS);
    expect(cls).toEqual({ form: 'scalar', tier: 'medium', valid: true });
  });

  test('scalar with inline comment is tolerated', () => {
    const cls = classifyAgentTier('---\ntier: high  # expensive\n---\n', KNOWN_PLATFORMS);
    expect(cls).toEqual({ form: 'scalar', tier: 'high', valid: true });
  });

  test('scalar invalid value', () => {
    const cls = classifyAgentTier('---\ntier: extreme\n---\n', KNOWN_PLATFORMS);
    expect(cls).toEqual({ form: 'scalar', tier: 'extreme', valid: false });
  });

  test('legacy uniform block', () => {
    const cls = classifyAgentTier(
      '---\ntier:\n  claude: low\n  gemini: low\n  zai: low  # glm-5.3-flash\nmodel: inherit\n---\n',
      KNOWN_PLATFORMS,
    );
    expect(cls.form).toBe('legacy-uniform');
    expect(cls.tier).toBe('low');
  });

  test('legacy mixed block does not choose a value', () => {
    const cls = classifyAgentTier(
      '---\ntier:\n  claude: high\n  gemini: medium\n---\n',
      KNOWN_PLATFORMS,
    );
    expect(cls.form).toBe('legacy-mixed');
    expect(cls.tier).toBeUndefined();
    expect(cls.block).toEqual({ claude: 'high', gemini: 'medium' });
  });

  test('legacy block with an unknown platform key', () => {
    const cls = classifyAgentTier('---\ntier:\n  claude: low\n  warp: low\n---\n', KNOWN_PLATFORMS);
    expect(cls.form).toBe('legacy-unknown-platform');
    expect(cls.platform).toBe('warp');
  });

  test('missing tier declaration', () => {
    expect(classifyAgentTier('---\nname: x\nmodel: inherit\n---\n', KNOWN_PLATFORMS).form).toBe('missing');
    expect(classifyAgentTier('no frontmatter at all', KNOWN_PLATFORMS).form).toBe('missing');
  });

  test('CRLF scalar parses', () => {
    const cls = classifyAgentTier('---\r\nname: x\r\ntier: low\r\n---\r\nbody\r\n', KNOWN_PLATFORMS);
    expect(cls).toEqual({ form: 'scalar', tier: 'low', valid: true });
  });
});

// ── Full run against fixtures (v2.1.0 severity matrix: everything FAILs) ─────

describe('runModelRegistryValidation v2.1.0 severity matrix (post-soak flip)', () => {
  test('scalar valid → OK at L0 (parity row retired — no agent_tiers anywhere)', () => {
    const root = makeFixture('alpha.md', '---\nname: alpha\ntier: high\nmodel: inherit\n---\n', { l0: true });
    try {
      const report = runModelRegistryValidation(root);
      expect(report.isWorkspaceRoot).toBe(true);
      expect(report.coverageFails).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('scalar valid → OK in a delivered context', () => {
    const root = makeFixture('alpha.md', '---\ntier: low\n---\n');
    try {
      const report = runModelRegistryValidation(root);
      expect(report.isWorkspaceRoot).toBe(false);
      expect(report.coverageFails).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('scalar invalid → FAIL in both contexts', () => {
    for (const l0 of [true, false]) {
      const root = makeFixture('alpha.md', '---\ntier: extreme\n---\n', { l0 });
      try {
        const report = runModelRegistryValidation(root);
        expect(report.coverageFails).toHaveLength(1);
        expect(report.coverageFails[0].kind).toBe('invalid-scalar');
        expect(report.coverageFails[0].message).toContain("'extreme'");
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  test('legacy uniform block → FAIL (post-soak flip, was WARN) naming the exact fix; comment check kept', () => {
    const root = makeFixture(
      'alpha.md',
      '---\ntier:\n  claude: medium  # claude-sonnet-5-5\n  gemini: medium  # gemini-3.8-flash\n---\n',
      { l0: true },
    );
    try {
      const report = runModelRegistryValidation(root);
      expect(report.coverageFails).toHaveLength(1);
      expect(report.coverageFails[0].kind).toBe('legacy-block');
      expect(report.coverageFails[0].message).toContain('legacy per-platform tier block');
      expect(report.coverageFails[0].message).toContain("normalize to 'tier: medium'");
      // Legacy comment check: matching comments are clean.
      expect(report.modelMismatches).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('legacy uniform block → FAIL in a delivered context too', () => {
    const root = makeFixture('alpha.md', '---\ntier:\n  claude: low\n  gemini: low\n---\n');
    try {
      const report = runModelRegistryValidation(root);
      expect(report.coverageFails).toHaveLength(1);
      expect(report.coverageFails[0].kind).toBe('legacy-block');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('legacy uniform block with a WRONG model comment still fails the comment check', () => {
    const root = makeFixture(
      'alpha.md',
      '---\ntier:\n  claude: medium  # claude-opus-5-5\n  gemini: medium  # gemini-3.8-flash\n---\n',
    );
    try {
      const report = runModelRegistryValidation(root);
      expect(report.modelMismatches).toHaveLength(1);
      expect(report.modelMismatches[0]).toMatchObject({
        file: 'agents/alpha.md',
        platform: 'claude',
        tier: 'medium',
        declaredModel: 'claude-opus-5-5',
        expectedModel: 'claude-sonnet-5-5',
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('legacy mixed block → FAIL without the validator picking a value', () => {
    const root = makeFixture('alpha.md', '---\ntier:\n  claude: high\n  gemini: medium\n---\n');
    try {
      const report = runModelRegistryValidation(root);
      expect(report.coverageFails).toHaveLength(1);
      expect(report.coverageFails[0].kind).toBe('legacy-block');
      expect(report.coverageFails[0].message).toContain('mixed values');
      expect(report.coverageFails[0].message).toContain('does not pick a value');
      expect(report.coverageFails[0].message).not.toMatch(/normalize to 'tier: (high|medium|low)'/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('legacy block with an unknown platform key → FAIL in both contexts', () => {
    for (const l0 of [true, false]) {
      const root = makeFixture('alpha.md', '---\ntier:\n  claude: low\n  warp: low\n---\n', { l0 });
      try {
        const report = runModelRegistryValidation(root);
        expect(report.coverageFails).toHaveLength(1);
        expect(report.coverageFails[0].kind).toBe('unknown-platform');
        expect(report.coverageFails[0].message).toContain("'warp'");
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  test('missing tier → FAIL in BOTH contexts (v2.1.0 flip: delivered WARN retired)', () => {
    const l0Root = makeFixture('alpha.md', '---\nname: alpha\n---\n', { l0: true });
    try {
      const report = runModelRegistryValidation(l0Root);
      expect(report.coverageFails).toHaveLength(1);
      expect(report.coverageFails[0].kind).toBe('missing-tier-l0');
    } finally {
      rmSync(l0Root, { recursive: true, force: true });
    }

    const deliveredRoot = makeFixture('alpha.md', '---\nname: alpha\n---\n');
    try {
      const report = runModelRegistryValidation(deliveredRoot);
      expect(report.coverageFails).toHaveLength(1);
      expect(report.coverageFails[0].kind).toBe('missing-tier');
      expect(report.coverageFails[0].message).toContain('no tier declaration');
    } finally {
      rmSync(deliveredRoot, { recursive: true, force: true });
    }
  });

  test('CRLF scalar → clean run', () => {
    const root = makeFixture('alpha.md', '---\nname: alpha\ntier: medium\nmodel: inherit\n---\n', {
      crlf: true,
      l0: true,
    });
    try {
      const report = runModelRegistryValidation(root);
      expect(report.coverageFails).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('README files are excluded from the roster', () => {
    const root = makeFixture('alpha.md', '---\ntier: low\n---\n', { l0: true });
    writeFileSync(join(root, 'agents', 'README.md'), '---\nnot: an agent\n---\n', 'utf-8');
    try {
      const report = runModelRegistryValidation(root);
      expect(report.agentFilesChecked).toBe(1);
      expect(report.coverageFails).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ── Recursive arm (v2.3.0, T-20261031-004): nested trees are scanned ─────────

/** Build a fixture root from a map of agents/-relative paths → file bodies. */
function makeTreeFixture(files: Record<string, string>, opts?: { l0?: boolean }): string {
  const root = mkdtempSync(join(tmpdir(), 'vmr-tree-'));
  mkdirSync(join(root, 'docs'), { recursive: true });
  writeFileSync(join(root, 'docs', 'workspace-schema.json'), JSON.stringify({ models: MODELS }), 'utf-8');
  for (const [rel, body] of Object.entries(files)) {
    const abs = join(root, 'agents', rel);
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, body, 'utf-8');
  }
  if (opts?.l0) writeFileSync(join(root, 'CONSTITUTION.md'), 'L0 marker\n', 'utf-8');
  return root;
}

// The exact defect shape T-004 reported: Projects/co-safety agents/domains/**
// carried map-form tier blocks + a stale `model:` field while the template was
// scalarized. The legacy block mirrors that shape (claude/gemini-cli/antigravity).
const CO_SAFETY_LEGACY =
  '---\nname: biotech-agent\ntier:\n  claude: medium\n  gemini-cli: medium\n  antigravity: medium\nmodel: sonnet\n---\nbody\n';

describe('recursive agent scan (v2.3.0 arm, design §R2.1)', () => {
  test('nested legacy map-form block → FAIL kind legacy-block (delivered context)', () => {
    const root = makeTreeFixture({ 'domains/industry/biotech/biotech-agent.md': CO_SAFETY_LEGACY });
    try {
      const report = runModelRegistryValidation(root);
      expect(report.isWorkspaceRoot).toBe(false);
      expect(report.agentFilesChecked).toBe(1);
      expect(report.coverageFails).toHaveLength(1);
      expect(report.coverageFails[0].kind).toBe('legacy-block');
      expect(report.coverageFails[0].relFile).toBe('agents/domains/industry/biotech/biotech-agent.md');
      expect(report.coverageFails[0].message).toContain("normalize to 'tier: medium'");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('nested scalar file at the depth-6 boundary → clean run', () => {
    const root = makeTreeFixture({
      'a/b/c/d/e/leaf.md': '---\ntier: low\n---\n',
    });
    try {
      const report = runModelRegistryValidation(root);
      expect(report.agentFilesChecked).toBe(1);
      expect(report.coverageFails).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('files beyond the depth-6 cap are not scanned', () => {
    const root = makeTreeFixture({
      'a/b/c/d/e/f/g/too-deep.md': CO_SAFETY_LEGACY, // 7 dir levels — outside the cap
      'a/b/c/scalar.md': '---\ntier: high\n---\n', // depth 3 — inside
    });
    try {
      const report = runModelRegistryValidation(root);
      expect(report.agentFilesChecked).toBe(1);
      expect(report.coverageFails).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('README files are excluded at nested levels; _legacy and dot-dirs are skipped', () => {
    const root = makeTreeFixture({
      'domains/industry/README.md': '---\ntier:\n  claude: low\n---\n', // excluded by name
      'domains/_legacy/old-agent.md': CO_SAFETY_LEGACY, // skipped dir
      'domains/.hidden/secret-agent.md': CO_SAFETY_LEGACY, // skipped dot-dir
      'domains/industry/steel/steel-agent.md': '---\ntier: medium\n---\n',
    });
    try {
      const report = runModelRegistryValidation(root);
      expect(report.agentFilesChecked).toBe(1);
      expect(report.coverageFails).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('walkAgentTree sorts deterministically and skips symlinks', () => {
    const root = mkdtempSync(join(tmpdir(), 'vmr-walk-'));
    mkdirSync(join(root, 'zeta'), { recursive: true });
    mkdirSync(join(root, 'alpha'), { recursive: true });
    writeFileSync(join(root, 'zeta', 'b.md'), 'x\n');
    writeFileSync(join(root, 'alpha', 'a.md'), 'x\n');
    symlinkSync(join(root, 'zeta', 'b.md'), join(root, 'alpha', 'link.md'));
    try {
      expect(walkAgentTree(root)).toEqual([join(root, 'alpha', 'a.md'), join(root, 'zeta', 'b.md')]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ── Report shape (v2.1.0): bare ✓ PASS line printed only on a clean run ──────

describe('printReport report shape', () => {
  function capture(report: ModelRegistryReport): { logs: string[]; warns: string[]; errors: string[] } {
    const logs: string[] = [];
    const warns: string[] = [];
    const errors: string[] = [];
    const origLog = console.log;
    const origWarn = console.warn;
    const origError = console.error;
    console.log = (...args: unknown[]) => logs.push(args.join(' '));
    console.warn = (...args: unknown[]) => warns.push(args.join(' '));
    console.error = (...args: unknown[]) => errors.push(args.join(' '));
    try {
      printReport(report);
    } finally {
      console.log = origLog;
      console.warn = origWarn;
      console.error = origError;
    }
    return { logs, warns, errors };
  }

  function baseReport(): ModelRegistryReport {
    return {
      isWorkspaceRoot: true,
      agentFilesChecked: 1,
      coverageFails: [],
      modelMismatches: [],
      registryWarns: [],
      proseMismatches: [],
      skippedProseTargets: [],
    };
  }

  test('clean pass prints the bare ✓ line', () => {
    const out = capture(baseReport());
    expect(out.logs).toEqual(['✓ All agent model names + tier→model mapping prose match registry']);
  });

  test('coverage FAILs suppress the ✓ line and print as ERROR (v2.1.0: no WARN summary exists)', () => {
    const report = baseReport();
    report.coverageFails = [
      { relFile: 'agents/a.md', kind: 'legacy-block', message: 'agents/a.md: legacy per-platform tier block' },
      { relFile: 'agents/b.md', kind: 'missing-tier', message: 'agents/b.md: no tier declaration' },
    ];
    const out = capture(report);
    expect(out.logs).toEqual([]); // bare ✓ PASS line suppressed
    expect(out.errors.some((e) => e.includes('legacy per-platform tier block'))).toBe(true);
    expect(out.errors.some((e) => e.includes('no tier declaration'))).toBe(true);
    expect(out.warns.some((w) => w.includes('TIER COVERAGE WARN'))).toBe(false);
  });
});

// ── Live tree (converged): post-flip invariant ───────────────────────────────

describe('live workspace root (post-soak converged state)', () => {
  test('root run produces zero FAILs — the fleet is fully scalar', () => {
    const report = runModelRegistryValidation(REPO_ROOT);
    expect(report.isWorkspaceRoot).toBe(true);
    // v2.1.0 invariant: root agents/ are all scalar, so the flipped validator
    // stays green; any future map-form/missing tier now FAILs (exit 1).
    expect(report.coverageFails).toEqual([]);
    expect(report.modelMismatches).toEqual([]);
    expect(report.effortMapMismatches).toEqual([]);
    expect(report.orcaRouteMismatches ?? []).toEqual([]);
    // The AGENTS.md §3.6 managed block gains the deepseek ids in the docs batch
    // (design §13.4 row 12 — a separate owner). Until that lands, the only
    // tolerated prose finding is the pending deepseek family in that block; every
    // other prose row must already match the registry.
    const pendingDeepseek = report.proseMismatches.filter(
      (m) => m.file === 'AGENTS.md' && m.message.includes('deepseek'),
    );
    expect(report.proseMismatches.filter((m) => !pendingDeepseek.includes(m))).toEqual([]);
  });
});

// ── Orca EFFORT_BY_TIER drift check (v2.4.0, T-20261204-003) ────────────────

describe('Orca EFFORT_BY_TIER drift check (v2.4.0, T-20261204-003)', () => {
  const tiers = ['high', 'low', 'medium'];

  test('passes when EFFORT_BY_TIER has exact tier parity and valid effort values', () => {
    const src = `export const EFFORT_BY_TIER: Record<Tier, string> = { high: "high", medium: "medium", low: "low" };`;
    expect(validateEffortMapSource(src, tiers)).toEqual([]);
  });

  test('accepts xhigh and max as valid effort values', () => {
    const src = `export const EFFORT_BY_TIER = { high: "max", medium: "xhigh", low: "low" };`;
    expect(validateEffortMapSource(src, tiers)).toEqual([]);
  });

  test('fails when a registry tier is missing from EFFORT_BY_TIER', () => {
    const src = `export const EFFORT_BY_TIER = { high: "high", medium: "medium" };`;
    const errs = validateEffortMapSource(src, tiers);
    expect(errs).toHaveLength(1);
    expect(errs[0]!.message).toContain('missing registry tier(s): low');
  });

  test('fails when EFFORT_BY_TIER declares an extra unknown tier', () => {
    const src = `export const EFFORT_BY_TIER = { high: "high", medium: "medium", low: "low", ultra: "max" };`;
    const errs = validateEffortMapSource(src, tiers);
    expect(errs).toHaveLength(1);
    expect(errs[0]!.message).toContain('unknown tier(s) not in registry: ultra');
  });

  test('fails when an effort value is invalid', () => {
    const src = `export const EFFORT_BY_TIER = { high: "extreme", medium: "medium", low: "low" };`;
    const errs = validateEffortMapSource(src, tiers);
    expect(errs).toHaveLength(1);
    expect(errs[0]!.message).toContain('invalid effort "extreme"');
  });

  test('fails when EFFORT_BY_TIER declaration is absent', () => {
    const errs = validateEffortMapSource('export const OTHER = {};', tiers);
    expect(errs).toHaveLength(1);
    expect(errs[0]!.message).toContain('EFFORT_BY_TIER declaration not found');
  });
});

