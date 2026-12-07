/**
 * Tests for ADR status consistency (T-20261207-006 blind spot 2).
 *
 * Before this change verify-adr-governance.ts extracted a status only to decide
 * linkage eligibility, so a Proposed-but-shipped ADR, an ADR with no parseable
 * metadata, and a Superseded ADR without a successor were all invisible. These
 * fixtures pin the Phase 4 contract in both directions: each defect makes
 * --strict exit nonzero, and the clean case (plus a Superseded ADR with a
 * resolvable successor) exits 0.
 *
 * @version 1.0.0
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  checkADRStatusConsistency,
  extractADRDate,
  extractADRStatus,
  normalizeADRStatus,
  type ADR,
} from '../../scripts/verify-adr-governance.ts';

const SCRIPT = resolve(import.meta.dir, '..', '..', 'scripts', 'verify-adr-governance.ts');

let root: string;
let adrDir: string;
let specsDir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'adr-status-test-'));
  adrDir = join(root, 'docs', 'adr');
  specsDir = join(root, 'docs', 'specs');
  mkdirSync(adrDir, { recursive: true });
  mkdirSync(specsDir, { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function writeAdr(number: string, body: string): void {
  writeFileSync(join(adrDir, `${number}-fixture.md`), body, 'utf-8');
}

function writeRegistry(specs: { id: string; file: string; status: string }[]): void {
  writeFileSync(join(specsDir, 'registry.json'), JSON.stringify({ version: '1.0.0', specs }, null, 2), 'utf-8');
}

function runStrict(): { status: number | null; output: string } {
  const res = spawnSync('bun', [SCRIPT, '--strict', '--root', root], { encoding: 'utf-8' });
  return { status: res.status, output: `${res.stdout ?? ''}${res.stderr ?? ''}` };
}

const CLEAN_ADR = `---
status: Accepted
date: 2026-01-01
---

# ADR-0900: Clean legacy fixture
`;

describe('normalize/extract (T-20261207-006)', () => {
  test('SB2-T0: frontmatter and bold body status/date parse; qualifiers split', () => {
    expect(extractADRStatus(CLEAN_ADR)).toBe('Accepted');
    expect(extractADRDate(CLEAN_ADR)).toBe('2026-01-01');
    expect(normalizeADRStatus('Accepted (Partially Superseded)')).toEqual({
      base: 'accepted',
      qualifier: '(Partially Superseded)',
    });
    expect(normalizeADRStatus('"Proposed"')).toEqual({ base: 'proposed', qualifier: null });
    expect(normalizeADRStatus(null)).toEqual({ base: null, qualifier: null });
  });
});

describe('checkADRStatusConsistency (pure)', () => {
  test('SB2-T1: clean ADR set → no findings', () => {
    const adrs: ADR[] = [
      { number: '0900', slug: 'clean', file: '0900-clean.md', status: 'Accepted', date: '2026-01-01' },
    ];
    const texts = new Map([['0900-clean.md', CLEAN_ADR]]);
    expect(checkADRStatusConsistency(adrs, texts, [])).toHaveLength(0);
  });
});

describe('verify-adr-governance --strict (T-20261207-006 blind spot 2)', () => {
  test('SB2-T2: missing status AND date is strict-blocking (post-cutoff unknown)', () => {
    writeAdr('0901', '# ADR-0901: no metadata at all\n');
    const res = runStrict();
    expect(res.status).not.toBe(0);
    expect(res.output).toContain('ADR-0901 has no parseable status');
    expect(res.output).toContain('ADR-0901 has no parseable date');
  });

  test('SB2-T3: out-of-vocabulary status reports the accepted set', () => {
    writeAdr('0902', '---\nstatus: Ratified\ndate: 2026-09-01\n---\n\n# ADR-0902: bad vocabulary\n');
    const res = runStrict();
    expect(res.status).not.toBe(0);
    expect(res.output).toContain('out-of-vocabulary status "ratified"');
    expect(res.output).toContain('accepted|active|proposed|superseded');
  });

  test('SB2-T4: Superseded without a successor is strict-blocking', () => {
    writeAdr('0903', '---\nstatus: Superseded\ndate: 2026-09-01\n---\n\n# ADR-0903: superseded, no successor\n');
    const res = runStrict();
    expect(res.status).not.toBe(0);
    expect(res.output).toContain('ADR-0903 is Superseded but names no successor');
  });

  test('SB2-T5: Superseded WITH a resolvable successor stays in the reference graph → clean', () => {
    writeAdr(
      '0904',
      '---\nstatus: Superseded\ndate: 2026-09-01\nsuperseded_by: ADR-0905\n---\n\n# ADR-0904: superseded by 0905\n',
    );
    writeAdr('0905', '---\nstatus: Accepted\ndate: 2026-01-01\n---\n\n# ADR-0905: terminal successor\n');
    const res = runStrict();
    expect(res.status).toBe(0);
    expect(res.output).toContain('1 Superseded ADR(s) resolve a successor');
  });

  test('SB2-T6: Proposed ADR whose registered design reads implemented is strict-blocking', () => {
    writeAdr(
      '0906',
      '---\nstatus: Proposed\ndate: 2026-09-01\n---\n\n# ADR-0906: proposed but shipped\n\nDesign: `docs/designs/2026-09-01-shipped-design.md`.\n',
    );
    writeRegistry([
      {
        id: '2026-09-01-shipped-design',
        file: 'docs/designs/2026-09-01-shipped-design.md',
        status: 'implemented',
      },
    ]);
    const res = runStrict();
    expect(res.status).not.toBe(0);
    expect(res.output).toContain('ADR-0906 is Proposed but its design');
    expect(res.output).toContain('registered "implemented"');
  });

  test('SB2-T7: clean case exits 0 (Accepted, dated, pre-cutoff)', () => {
    writeAdr('0900', CLEAN_ADR);
    const res = runStrict();
    expect(res.status).toBe(0);
  });
});
