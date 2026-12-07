/**
 * Tests for the spec record gates (T-20261207-006).
 *
 * Blind spot 1 — stale unadjudicated specs: a non-final status older than the
 * 14-day window with no review_notes is a claim that may have outlived its
 * evidence. Both directions are pinned (stale fails, adjudicated passes) and
 * the corrected / terminal statuses pass unchanged.
 *
 * Blind spot 3 — added-design registration: every docs/designs/2026-*.md added
 * in the change set needs a docs/specs row matched on the entry `file` field
 * (never the id slug). The reverse direction (a row pointing at a missing file)
 * keeps its dev-sync step-6.55 enforcement, exercised here over the same fixture
 * set via lib/spec-landing.ts.
 *
 * @version 1.0.0
 */
import { describe, test, expect } from 'bun:test';
import {
  findStaleUnadjudicatedSpecs,
  findUnregisteredDesigns,
  hasEvidencePointer,
  isDatedDesignPath,
  normalizeRepoPath,
  SPEC_ADJUDICATION_WINDOW_DAYS,
  type SpecLike,
} from '../../scripts/lib/spec-record-gates.ts';
import { danglingSpecRefs } from '../../scripts/lib/spec-landing.ts';

const TODAY = new Date('2026-12-07T12:00:00Z');

function spec(overrides: Partial<SpecLike> = {}): SpecLike {
  return {
    id: '2026-11-01-fixture-design',
    title: 'fixture design',
    file: 'docs/designs/2026-11-01-fixture-design.md',
    status: 'approved',
    created: '2026-11-01',
    ...overrides,
  };
}

describe('findStaleUnadjudicatedSpecs (T-20261207-006 blind spot 1)', () => {
  test('SB1-T1: stale non-final entry with no review_notes → finding', () => {
    const findings = findStaleUnadjudicatedSpecs([spec({ status: 'approved' })], TODAY);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      id: '2026-11-01-fixture-design',
      status: 'approved',
      created: '2026-11-01',
    });
    expect(findings[0].ageDays).toBe(36);
  });

  test('SB1-T2: adjudicated entry (review_notes present) → no finding', () => {
    const findings = findStaleUnadjudicatedSpecs(
      [spec({ review_notes: 'Re-confirmed 2026-12-01: still planned; ticket T-20261201-001 tracks it.' })],
      TODAY,
    );
    expect(findings).toHaveLength(0);
  });

  test('SB1-T3: every non-final status is in scope; terminal statuses are not', () => {
    const entries = [
      spec({ id: 'draft', status: 'draft', created: '2026-01-01' }),
      spec({ id: 'proposed', status: 'proposed', created: '2026-01-01' }),
      spec({ id: 'planned', status: 'planned', created: '2026-01-01' }),
      spec({ id: 'approved', status: 'approved', created: '2026-01-01' }),
      spec({ id: 'implemented', status: 'implemented', created: '2026-01-01' }),
      spec({ id: 'archived', status: 'archived', created: '2026-01-01' }),
      spec({ id: 'superseded', status: 'superseded', created: '2026-01-01' }),
    ];
    expect(findStaleUnadjudicatedSpecs(entries, TODAY).map((f) => f.id).sort()).toEqual([
      'approved',
      'draft',
      'planned',
      'proposed',
    ]);
  });

  test('SB1-T4: the 13 corrected shipped entries (implemented, old) pass unchanged', () => {
    const corrected = Array.from({ length: 13 }, (_, i) =>
      spec({ id: `corrected-${i}`, status: 'implemented', created: '2026-09-01' }),
    );
    expect(findStaleUnadjudicatedSpecs(corrected, TODAY)).toHaveLength(0);
  });

  test('SB1-T5: window boundary — exactly 14 days is not stale, 15 is', () => {
    expect(findStaleUnadjudicatedSpecs([spec({ created: '2026-11-23' })], TODAY)).toHaveLength(0);
    expect(findStaleUnadjudicatedSpecs([spec({ created: '2026-11-22' })], TODAY)).toHaveLength(1);
    expect(SPEC_ADJUDICATION_WINDOW_DAYS).toBe(14);
  });

  test('SB1-T6: malformed created dates are skipped, never thrown', () => {
    expect(findStaleUnadjudicatedSpecs([spec({ created: 'not-a-date' })], TODAY)).toHaveLength(0);
  });
});

describe('hasEvidencePointer (T-20261207-006 status-advance guard)', () => {
  test('SB1-T7: accepts PR, commit, ticket, DEC and ADR pointers', () => {
    expect(hasEvidencePointer('shipped in PR #2454')).toBe(true);
    expect(hasEvidencePointer('merged as 1a2b3c4d')).toBe(true);
    expect(hasEvidencePointer('confirmed by T-20261207-006')).toBe(true);
    expect(hasEvidencePointer('DEC-20261207-01')).toBe(true);
    expect(hasEvidencePointer('see ADR-0074')).toBe(true);
  });

  test('SB1-T8: rejects empty and pointer-free prose (hex-looking English words too)', () => {
    expect(hasEvidencePointer(undefined)).toBe(false);
    expect(hasEvidencePointer('   ')).toBe(false);
    expect(hasEvidencePointer('decided to keep it open for now')).toBe(false);
    expect(hasEvidencePointer('defaced acceded decade')).toBe(false);
  });
});

describe('findUnregisteredDesigns (T-20261207-006 blind spot 3)', () => {
  test('SB3-T1: an added 2026 design with no registry row is reported, naming the path', () => {
    const added = ['docs/designs/2026-12-07-new-design.md'];
    expect(findUnregisteredDesigns(added, [spec({ file: 'docs/designs/2026-01-01-other.md' })])).toEqual(added);
  });

  test('SB3-T2: file-field matching — an id without the -design suffix still registers the file', () => {
    // The audit's §3 false positives came from slug matching: id
    // "2026-07-02-retry-handler-fail-fast-design" vs file
    // "docs/designs/retry-handler-fail-fast-design.md". Match on `file`.
    const added = ['docs/designs/2026-07-02-retry-handler-fail-fast.md'];
    const entries = [
      { id: '2026-07-02-retry-handler-fail-fast-design', file: 'docs/designs/2026-07-02-retry-handler-fail-fast.md' },
    ];
    expect(findUnregisteredDesigns(added, entries)).toEqual([]);
  });

  test('SB3-T3: clean case — added design with a matching row → nothing', () => {
    const added = ['docs/designs/2026-12-07-record-gate-hardening-design.md'];
    const entries = [{ file: 'docs/designs/2026-12-07-record-gate-hardening-design.md' }];
    expect(findUnregisteredDesigns(added, entries)).toEqual([]);
  });

  test('SB3-T4: historical designs not in the change set are never flagged', () => {
    // Only the added set is examined; this is what keeps the historical corpus green.
    expect(findUnregisteredDesigns([], [{ file: 'docs/designs/2025-01-01-old.md' }])).toEqual([]);
  });

  test('SB3-T5: only dated docs/designs/2026-*.md paths are in scope; paths normalize', () => {
    expect(isDatedDesignPath('docs/designs/2026-01-01-x.md')).toBe(true);
    expect(isDatedDesignPath('docs/designs/notes.md')).toBe(false);
    expect(isDatedDesignPath('docs/adr/2026-01-01-x.md')).toBe(false);
    expect(normalizeRepoPath('.\\docs\\designs\\2026-01-01-x.md')).toBe('docs/designs/2026-01-01-x.md');
    expect(findUnregisteredDesigns(['./docs/designs/2026-01-01-x.md'], [{ file: 'docs/designs/2026-01-01-x.md' }])).toEqual(
      [],
    );
  });

  test('SB3-T6: reverse direction keeps failing — a row pointing at a missing file (step 6.55)', () => {
    // One fixture set, both directions: the forward detector above reads the
    // same entries the reverse detector resolves paths for.
    const entries = [
      { id: '2026-12-07-record-gate-hardening-design', file: 'docs/designs/2026-12-07-record-gate-hardening-design.md' },
    ];
    expect(findUnregisteredDesigns([entries[0].file], entries)).toEqual([]);
    expect(findUnregisteredDesigns([entries[0].file], [])).toEqual([entries[0].file]);
    const dangling = danglingSpecRefs(entries, () => false);
    expect(dangling.length).toBeGreaterThan(0);
    expect(dangling.join('\n')).toContain('docs/designs/2026-12-07-record-gate-hardening-design.md');
  });
});
