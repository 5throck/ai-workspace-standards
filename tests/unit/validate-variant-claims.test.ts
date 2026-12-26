/**
 * Unit tests for validate-variant-claims.ts calibration-sensitive parsers
 * (T-20261006-006): the pure helpers behind the claim battery. The 1.0.0→1.4.0
 * hardening wave recalibrated these repeatedly with no regression pin; these
 * tests are that pin.
 *
 * The fs-bound check functions (roster walks, manifest reads) remain covered
 * by the live variant battery; the CI wiring asked for in the ticket is
 * deliberately NOT in this change (test.yml edits need explicit CI-change
 * approval per workspace §7 Security Boundaries).
 *
 * v1.1.0 (2026-10-29, U-20261028-022): parsePhaseAChecklistClaim pin — the
 * pure parser behind check u (checklist Phase A claim vs variant.json
 * phaseAComplete).
 *
 * v1.2.0 (2026-12-24): stage owner_agent accepts registered human roles (check e).
 *
 * v1.3.0 (2026-12-26, T-20261226-002): check p data-line rule pin.
 *
 * @version 1.3.0
 */
import { describe, expect, test } from 'bun:test';
import {
  splitMdRow,
  markerTableNames,
  setDiff,
  extractBareImports,
  isBuiltin,
  lineOf,
  parsePhaseAChecklistClaim,
  parseHumanRoles,
  isStageOwner,
  isShippedDataLiteral,
} from '../../scripts/validate-variant-claims.ts';

describe('splitMdRow (table-cell parser)', () => {
  test('splits a plain markdown row and trims cells', () => {
    expect(splitMdRow('| `agent-a` | High | 1 |')).toEqual(['`agent-a`', 'High', '1']);
  });
  test('a row ending without the trailing pipe still parses', () => {
    expect(splitMdRow('  | a | b ')).toEqual(['a', 'b']);
  });
  test('escaped pipes inside cells are NOT cell separators (known parser shape)', () => {
    // the parser is a plain split — this test PINS that behavior so a
    // calibration change to escape-awareness is deliberate, not accidental
    expect(splitMdRow('| a \\| b | c |').length).toBe(3);
  });
});

describe('markerTableNames (managed-block table extraction)', () => {
  const md = [
    'preamble',
    '<!-- RACI:START',
    '| name | accountable |',
    '|------|-------------|',
    '| `task-a` | pm |',
    '| `task-b` | pm |',
    '<!-- RACI:END -->',
    '| `outside` | nobody |',
  ].join('\n');

  test('extracts only data rows inside the marker block', () => {
    expect(markerTableNames(md, 'RACI')).toEqual(['task-a', 'task-b']);
  });
  test('header and separator rows are skipped', () => {
    const withHeader = markerTableNames(md, 'RACI');
    expect(withHeader).not.toContain('name');
  });
  test('absent or inverted markers yield an empty list (skip arm)', () => {
    expect(markerTableNames('no markers here', 'RACI')).toEqual([]);
    expect(markerTableNames('<!-- RACI:END -->\n<!-- RACI:START -->', 'RACI')).toEqual([]);
  });
});

describe('setDiff (missing/extra attribution)', () => {
  test('symmetric difference attribution', () => {
    expect(setDiff(['a', 'b', 'c'], ['b', 'c', 'd'])).toEqual({
      missing: ['a'],
      extra: ['d'],
    });
  });
  test('empty actual = everything declared is extra', () => {
    expect(setDiff([], ['x'])).toEqual({ missing: [], extra: ['x'] });
  });
});

describe('extractBareImports (claim-source scanner)', () => {
  test('finds bare module specifiers with line numbers', () => {
    const src = "import { x } from './helpers/foo.ts';\nconst y = 1;\nimport { z } from \"../lib/bar.mjs\";\n";
    const found = extractBareImports(src);
    expect(found).toEqual([
      { spec: './helpers/foo.ts', line: 1 },
      { spec: '../lib/bar.mjs', line: 3 },
    ]);
  });
  test('line numbers are 1-based and count every line', () => {
    const src = '\n\nimport { q } from "./a.ts";\n';
    expect(extractBareImports(src)[0]?.line).toBe(3);
  });
});

describe('isBuiltin', () => {
  test('node builtins are recognized', () => {
    expect(isBuiltin('node:fs')).toBe(true);
    expect(isBuiltin('path')).toBe(true);
  });
  test('relative and package imports are not builtins', () => {
    expect(isBuiltin('./x.ts')).toBe(false);
    expect(isBuiltin('js-yaml')).toBe(false);
  });
});

describe('lineOf (needle locator)', () => {
  test('returns the 1-based line containing the needle', () => {
    expect(lineOf('a\nb\nc-d\n', 'c-d')).toBe(3);
  });
  test('null when the needle is absent', () => {
    expect(lineOf('a\nb\n', 'zzz')).toBeUndefined();
  });
});

describe('parsePhaseAChecklistClaim (check u, U-20261028-022)', () => {
  const header = (value: string): string =>
    ['# co-safety Promotion Checklist', '', `**Phase A Complete:** ${value}`].join('\n');

  test('parses the co-safety header shape (bold, colon inside bold)', () => {
    expect(parsePhaseAChecklistClaim(header('false'))).toEqual({ value: false, line: 3 });
    expect(parsePhaseAChecklistClaim(header('true'))).toEqual({ value: true, line: 3 });
  });

  test('plain (non-bold) form with space before the colon also parses', () => {
    expect(parsePhaseAChecklistClaim('Phase A Complete : true\n')).toEqual({ value: true, line: 1 });
  });

  test('case-insensitive value and label', () => {
    expect(parsePhaseAChecklistClaim('**phase a complete:** TRUE')?.value).toBe(true);
  });

  test('first matching line wins', () => {
    const text = ['**Phase A Complete:** false', '', '**Phase A Complete:** true'].join('\n');
    expect(parsePhaseAChecklistClaim(text)).toEqual({ value: false, line: 1 });
  });

  test('no claim line (absent field) yields null — nothing to contradict', () => {
    expect(parsePhaseAChecklistClaim('# checklist\n\n| Phase A complete | Pending |')).toBeNull();
  });

  test('prose mentions without a trailing boolean value do not match', () => {
    expect(parsePhaseAChecklistClaim('Phase A Complete is tracked in variant.json')).toBeNull();
    expect(parsePhaseAChecklistClaim('**Phase A Complete:** pending')).toBeNull();
  });
});

describe('stage owner validity (check e: roster agent or registered human role)', () => {
  const roles = parseHumanRoles('human_roles:\n  bau-exit-certifier:\n    description: certifier\n');
  const isAgent = (n: string): boolean => n === 'pm';

  test('a registered human role is a valid stage owner', () => {
    expect(isStageOwner('bau-exit-certifier', roles, isAgent)).toBe(true);
    expect(isStageOwner('pm', roles, isAgent)).toBe(true);
  });
  test('an unregistered name still fails', () => {
    expect(isStageOwner('bau-exit-certifer', roles, isAgent)).toBe(false);
    expect(isStageOwner('description', roles, isAgent)).toBe(false);
  });
  test('a missing or malformed registry grants nothing', () => {
    expect(parseHumanRoles(null).size).toBe(0);
    expect(parseHumanRoles('human_roles:\n  - a\n').size).toBe(0);
    expect(parseHumanRoles('human_roles: [unclosed').size).toBe(0);
  });
});

describe('isShippedDataLiteral (check p: module-name data lines)', () => {
  const files = ['app/lib/auth.ts', 'python/report/render_docx.py', 'scripts/x/run.ts'];

  test('a data literal naming a shipped file is accepted', () => {
    expect(isShippedDataLiteral("const S = new Set(['auth.ts']);", 'auth.ts', files)).toBe(true);
    expect(isShippedDataLiteral('  docx: "render_docx.py",', 'render_docx.py', files)).toBe(true);
    expect(isShippedDataLiteral('if (p.endsWith("lib/auth.ts")) {', 'lib/auth.ts', files)).toBe(true);
    expect(isShippedDataLiteral('else if (e.name === "auth.ts") out.push(p);', 'auth.ts', files)).toBe(true);
  });

  test.each([
    ['  script: "scripts/x/missing.ts",', 'scripts/x/missing.ts'],
    ["spawnSync('bun', ['missing.ts', ...(args.includes('--x') ? ['--x'] : [])]);", 'missing.ts'],
    ["if (mode === 'full') spawnSync('bun', ['missing.ts']);", 'missing.ts'],
    ["const jobs = new Map([['a', () => spawnSync('bun', ['missing.ts'])]]);", 'missing.ts'],
  ])('a missing script stays reportable: %s', (line, lit) => {
    expect(isShippedDataLiteral(line, lit, files)).toBe(false);
  });

  test('a spawn line stays path-strict even when the name exists elsewhere', () => {
    expect(isShippedDataLiteral("if (mode === 'full') spawnSync('bun', ['auth.ts']);", 'auth.ts', files)).toBe(false);
  });

  test('a suffix match needs a path boundary', () => {
    expect(isShippedDataLiteral("new Set(['uth.ts'])", 'uth.ts', files)).toBe(false);
  });
});
