/**
 * U-006a / U-006c / U-007(C) pure cores (design
 * docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage-design.md):
 * block-level LOCAL-PATCH coverage, the divergent-block census the upgrade
 * report builds from, the composed-body canonical comparison, and the
 * permission-deny posture classifier. No filesystem, no spawns.
 *
 * @version 1.0.0
 */
import { describe, test, expect } from 'bun:test';

import { censusDivergentBlocks, censusInstructionRegions } from '../../scripts/lib/upgrade-policy.ts';
import { measureLocalPatchCoverage } from '../../scripts/helpers/local-patch-coverage.ts';
import { composedBodyEquivalent, composedBodyLineDelta } from '../../scripts/lib/upgrade-policy.ts';
import { missingTemplatePermissionDeny } from '../../scripts/lib/upgrade-policy.ts';

const REL = 'AGENTS.md';

describe('censusDivergentBlocks — block shapes and row-text pin', () => {
  const project = [
    '---',
    'frontmatter',
    '---',
    '# Title',
    'line A',
    'project only line',
    'line C',
  ].join('\n');
  const template = [
    '---',
    'frontmatter',
    '---',
    '# Title',
    'line A',
    'line B',
    'line C',
  ].join('\n');

  test('an added block is a project line range; a removed block is a zero-length anchor', () => {
    const blocks = censusDivergentBlocks(project, template, REL);
    expect(blocks).toHaveLength(2);
    const added = blocks.find((b) => b.kind === 'added')!;
    expect(added.lines).toEqual(['project only line']);
    expect(added.start).toBe(5);
    expect(added.end).toBe(6);
    const removed = blocks.find((b) => b.kind === 'removed')!;
    expect(removed.lines).toEqual(['line B']);
    expect(removed.start).toBe(removed.end);
  });

  test('censusInstructionRegions rows are built from the same analysis (row text pinned)', () => {
    const census = censusInstructionRegions(REL, project, template);
    expect(census.divergent).toBe(true);
    expect(census.rows).toEqual([
      {
        verdict: 'REGION_IN_SYNC',
        severity: 'INFO',
        detail:
          '6 of 7 out-of-zone lines byte-equal — in-sync regions carry no write channel; 2 divergent block(s) below',
      },
      {
        verdict: 'EVOLVED_REGION',
        severity: 'WARN',
        detail:
          "project-authored line-block (1 line(s)) after '# Title' — preserved (WARN — port candidate: land it template-side inside a managed zone or skeleton-registry section per the adjudicated-port procedure (sync-overwrite-policy §6))",
      },
      {
        verdict: 'TEMPLATE_AHEAD_REGION',
        severity: 'WARN',
        detail:
          "template line-block (1 line(s)) absent from the project copy after '# Title' — template content the project never received, or a deliberate project deletion (WARN — never silently reverted; ERROR only when a write channel targets the span)",
      },
    ]);
  });
});

describe('measureLocalPatchCoverage — a marker inside the block or on the two lines above covers it', () => {
  test('a marker on the line immediately above the block (not inside it) covers it', () => {
    const marker = 'LOCAL-PATCH(upstream-request: U-20261209-006)';
    const project = ['# T', marker, 'project line 1', 'project line 2', 'tail'].join('\n');
    // Template carries the same marker line, so it is COMMON — the divergent
    // block starts one line below it and the "two lines above" branch applies.
    const template = ['# T', marker, 'tail'].join('\n');
    const cov = measureLocalPatchCoverage(project, template, REL);
    expect(cov).toEqual({
      markedBlocks: 1,
      evolvedBlocks: 1,
      evolvedLines: 2,
      markedLines: 2,
      unregisteredBlocks: 0,
      unregisteredLines: 0,
      templateAheadBlocks: 0,
    });
  });

  test('a marker more than two lines away does not cover a separate block → unregistered', () => {
    const marker = 'LOCAL-PATCH(upstream-request: U-20261209-006)';
    const commons = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'];
    const project = ['# T', marker, ...commons, 'p1'].join('\n');
    const template = ['# T', ...commons].join('\n');
    const cov = measureLocalPatchCoverage(project, template, REL);
    // Block 1 = the marker line (marked); block 2 = p1 six common lines below it.
    expect(cov.markedBlocks).toBe(1);
    expect(cov.evolvedBlocks).toBe(2);
    expect(cov.unregisteredBlocks).toBe(1);
    expect(cov.unregisteredLines).toBe(1);
    expect(cov.templateAheadBlocks).toBe(0);
  });

  test('template-ahead blocks are a separate class — never counted as unregistered', () => {
    const project = ['# T', 'line a'].join('\n');
    const template = ['# T', 'line a', 'template only 1', 'template only 2'].join('\n');
    const cov = measureLocalPatchCoverage(project, template, REL);
    expect(cov.evolvedBlocks).toBe(0);
    expect(cov.unregisteredBlocks).toBe(0);
    expect(cov.templateAheadBlocks).toBe(1);
  });
});

describe('composedBodyEquivalent / composedBodyLineDelta (U-007C)', () => {
  const composed = ['---', 'name: x', 'version: "1.2.3"', '---', '# Body', 'line 1', ''].join('\n');

  test('frontmatter and trailing blank differences are ignored', () => {
    const project = ['---', 'name: x', 'version: "9.9.9"', 'last_updated: 2026-12-09', '---', '# Body', 'line 1', '', ''].join(
      '\n',
    );
    expect(composedBodyEquivalent(project, composed)).toBe(true);
    expect(composedBodyLineDelta(project, composed)).toBe(0);
  });

  test('a real body difference is not equivalent and reports a line delta', () => {
    const project = ['---', 'name: x', '---', '# Body', 'line 1', 'project extra'].join('\n');
    expect(composedBodyEquivalent(project, composed)).toBe(false);
    expect(composedBodyLineDelta(project, composed)).toBe(1);
  });
});

describe('missingTemplatePermissionDeny (U-006c)', () => {
  const template = { permissions: { deny: ['curl', 'run_shell_command(curl)', 'ssh'] } };

  test('returns template deny entries absent from the project', () => {
    const project = { permissions: { deny: ['curl', 'run_shell_command(curl)'] } };
    expect(missingTemplatePermissionDeny(template, project)).toEqual(['ssh']);
  });

  test('a fully covered posture is empty; a missing permissions block returns every entry', () => {
    expect(
      missingTemplatePermissionDeny(template, {
        permissions: { deny: ['curl', 'run_shell_command(curl)', 'ssh'] },
      }),
    ).toEqual([]);
    expect(missingTemplatePermissionDeny(template, {})).toEqual(['curl', 'run_shell_command(curl)', 'ssh']);
  });

  test('no template deny entries → no classification', () => {
    expect(missingTemplatePermissionDeny({ permissions: { allow: [] } }, {})).toEqual([]);
  });
});
