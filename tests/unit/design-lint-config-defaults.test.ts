#!/usr/bin/env bun
// @version 1.1.0
// design-lint-config-defaults.test.ts — U-20261129-001 config-truth pins (spec
// docs/designs/2026-11-29-designlint-scanroots-and-ssot-sentence-design.md,
// DEC-20261129-003). The engine (helpers/design-lint-roots.ts) was already
// correct per U-20261026-006; this landing de-deads the SHIPPED DEFAULT:
//
// Pins:
//   1. The L1-delivered default (templates/common/docs/workspace-schema.json)
//      carries designLint.enabled=true with scanRoots=[] — the honest
//      fleet-wide default; resolution is per-checkout (conventional fallback
//      or loud skip).
//   2. The L0 root copy keeps scanRoots=["templates/co-design/playground/src"]
//      — a path that exists at the workspace root and arms the root gate's
//      template-tree scan (the second sanctioned L0↔L1 delta).
//   3. canonicalWsSchemaForParity accepts the sanctioned scanRoots divergence
//      AND still fails on unrelated divergence (the normalization must not
//      become a blanket exemption).
//   4. The UI-bearing variant templates declare configured roots in their
//      variant.json designLint blocks, and the blocks pass
//      validateDesignLintOverride (the shape audit.ts's gate consumes).
//   5. The gate's fallback annotation is unaffected: an empty configured set
//      with a conventional root present resolves source=conventional-fallback;
//      with nothing present it skips loudly (engine pins live in
//      design-lint-roots.test.ts — here we pin the wiring the new default
//      feeds).
// v1.1.0 (2026-11-29, T-20261129-023): co-architect joins pin 4 and gains the
//   shadow-heal pins — the only variant-shipped workspace-schema.json shadow
//   (templates/co-architect/docs/workspace-schema.json) still carried the dead
//   scanRoots default after U-20261129-001; it is healed to the fleet default
//   and co-architect's variant.json declares its workspace-declared UI root
//   (src/agent — project-authored UI per the T-20261129-002 triage, so the
//   root is pinned against the template's own workspace-declared software
//   layer, not a template-tree path).
import { describe, expect, test } from 'bun:test';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalWsSchemaForParity } from '../../scripts/validate-templates.ts';
import { resolveDesignLintRoots, validateDesignLintOverride } from '../../scripts/helpers/design-lint-roots.ts';

const ROOT = join(import.meta.dir, '..', '..');

const readJson = (rel: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(ROOT, rel), 'utf-8'));

const designLintOf = (rel: string): { enabled?: unknown; scanRoots?: unknown; allowlist?: unknown } =>
  (readJson(rel) as Record<string, unknown>).designLint as Record<string, unknown> ?? {};

describe('designLint config truth (U-20261129-001)', () => {
  test('L1 default: enabled true, scanRoots [] (the dead co-design path is gone)', () => {
    const dl = designLintOf('templates/common/docs/workspace-schema.json');
    expect(dl.enabled).toBe(true);
    expect(dl.scanRoots).toEqual([]);
    expect(JSON.stringify(dl)).not.toContain('templates/co-design/playground/src');
  });

  test('L0 root copy keeps its checkout-scoped configured root (exists at root)', () => {
    const dl = designLintOf('docs/workspace-schema.json');
    expect(dl.enabled).toBe(true);
    expect(dl.scanRoots).toEqual(['templates/co-design/playground/src']);
    expect(existsSync(join(ROOT, 'templates/co-design/playground/src'))).toBe(true);
  });

  test('the two schema copies share the same designLint description (parity surface)', () => {
    expect(designLintOf('docs/workspace-schema.json').description).toBe(
      designLintOf('templates/common/docs/workspace-schema.json').description,
    );
  });
});

describe('schema hash-parity with the second sanctioned delta', () => {
  const rootRaw = () => readFileSync(join(ROOT, 'docs/workspace-schema.json'), 'utf-8');
  const l1Raw = () => readFileSync(join(ROOT, 'templates/common/docs/workspace-schema.json'), 'utf-8');

  test('the pair compares clean despite the scanRoots divergence', () => {
    expect(canonicalWsSchemaForParity(l1Raw(), 'l1')).toBe(canonicalWsSchemaForParity(rootRaw(), 'root'));
  });

  test('unrelated divergence still fails (normalization is not a blanket exemption)', () => {
    const mutated = JSON.parse(l1Raw()) as Record<string, unknown>;
    (mutated as { i18n: { description: string } }).i18n.description += ' mutated';
    expect(canonicalWsSchemaForParity(JSON.stringify(mutated), 'l1')).not.toBe(
      canonicalWsSchemaForParity(rootRaw(), 'root'),
    );
  });
});

describe('UI-bearing variants declare configured roots (option b)', () => {
  test('co-design: enabled true, scanRoots ["playground/src"], shape-valid', () => {
    const block = designLintOf('templates/co-design/variant.json');
    const checked = validateDesignLintOverride(block);
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.config.enabled).toBe(true);
      expect(checked.config.scanRoots).toEqual(['playground/src']);
    }
    expect(existsSync(join(ROOT, 'templates/co-design/playground/src'))).toBe(true);
  });

  test('co-game: enabled true, scanRoots ["src"], shape-valid', () => {
    const block = designLintOf('templates/co-game/variant.json');
    const checked = validateDesignLintOverride(block);
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.config.enabled).toBe(true);
      expect(checked.config.scanRoots).toEqual(['src']);
    }
    expect(existsSync(join(ROOT, 'templates/co-game/src'))).toBe(true);
  });

  test('co-architect: enabled true, scanRoots ["src/agent"], shape-valid (T-20261129-023)', () => {
    const block = designLintOf('templates/co-architect/variant.json');
    const checked = validateDesignLintOverride(block);
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.config.enabled).toBe(true);
      expect(checked.config.scanRoots).toEqual(['src/agent']);
    }
    // co-architect's UI is project-authored — the template tree ships no
    // src/ tree (unlike co-design/co-game), so the declared root is pinned
    // against the template's own workspace-declared software layer: the
    // context doc names src/agent/ (T-20261129-002 triage: the ungoverned
    // UI lives at src/agent/index.html in the deployed project).
    const contextDoc = readFileSync(
      join(ROOT, 'templates/co-architect/docs/co-architect.context.md'),
      'utf-8',
    );
    expect(contextDoc).toContain('src/agent/');
  });
});

describe('co-architect schema shadow healed (T-20261129-023)', () => {
  test('the only variant-shipped workspace-schema shadow carries the fleet default, not the dead root', () => {
    const dl = designLintOf('templates/co-architect/docs/workspace-schema.json');
    expect(dl.enabled).toBe(true);
    expect(dl.scanRoots).toEqual([]);
    expect(JSON.stringify(dl)).not.toContain('templates/co-design/playground/src');
  });

  test('the shadow shares the canonical designLint block description (parity surface)', () => {
    expect(designLintOf('templates/co-architect/docs/workspace-schema.json').description).toBe(
      designLintOf('templates/common/docs/workspace-schema.json').description,
    );
  });
});

describe('gate wiring under the new default (engine pins live in design-lint-roots.test.ts)', () => {
  test('empty configured set + existing conventional root → conventional-fallback scan', () => {
    const exists = (p: string) => p === './playground/src' || p === './src';
    expect(resolveDesignLintRoots([], exists)).toEqual({
      status: 'scan',
      roots: ['./playground/src', './src'],
      source: 'conventional-fallback',
    });
  });

  test('empty configured set + nothing on disk → loud skip naming both sets', () => {
    const result = resolveDesignLintRoots([], () => false);
    expect(result.status).toBe('skip');
    if (result.status === 'skip') {
      expect(result.message).toContain('[]');
      expect(result.message).toContain('./playground/src');
    }
  });
});
