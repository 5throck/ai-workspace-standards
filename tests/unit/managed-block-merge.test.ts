/**
 * Tests for scripts/lib/managed-block-merge.ts (T-20260916-012): the pure
 * managed-block merge core extracted from upgrade-project.ts
 * mergeWorkspaceManaged(), plus the fix for the two compounding defects that
 * destroyed keyed WORKSPACE-MANAGED blocks during the 2026-09-16 co-develop
 * upgrade (the project .gitignore lost its secrets-patterns block — caught by
 * the upgrade's own security gate — and AGENTS.md lost its 43-line graft
 * block):
 *
 *   Defect 1: the project-side occurrence list counted ALL pattern matches
 *   (keyed blocks included) against a template count of UNLABELED blocks
 *   only, so keyed-only project files hit the count-mismatch reconcile and
 *   were sliced first-to-last with an EMPTY replacement.
 *   Defect 2: reconcile/positional offsets were captured BEFORE the keyed
 *   replacements mutated the content (stale offsets).
 *
 * Pins:
 * 1. Keyed merge by key; keyed insert when the project lacks the key.
 * 2. THE BUG: keyed-only project + keyed-only template → keyed content
 *    survives, no WARNING/RECONCILED.
 * 3. Fresh offsets: a length-changing keyed merge must not shift the
 *    unlabeled reconcile/positional spans (PROSE-MID/PROSE-TAIL sentinels).
 * 4. Unlabeled append / count-mismatch reconcile (unlabeled-only span) /
 *    equal-count positional replacement.
 * 5. COMMON-AGENTS zone parity: START/END pair preserved, byte-identical
 *    behavior for the always-unlabeled COMMON classes.
 * 6. Per-key union variant ∪ common.
 * 7. dryRun purity: content unchanged, logs still emitted.
 *
 * Scratch content strings only — no fs, no real templates/.
 *
 * v1.1.0 (2026-09-25, T-20260924-010 — spec
 *         2026-09-25-codex-merge-claim-routing-design.md D4 row 1): COMMON-CODEX
 *         zone parity block — merge/appended/reconciled cases mirroring the
 *         COMMON-CLAUDE/GEMINI coverage. Written BEFORE the MANAGED_PATTERNS
 *         entry landed (house AC5a: the three tests failed pre-fix with
 *         "INFO: Template has no managed markers — skipping CODEX.md").
 *
 * v1.2.0 (2026-10-25, spec docs/designs/2026-10-25-managed-platform-skeleton-design.md,
 *         ADR-0101): MERGE-pass composition fixture — the
 *         mergeManagedBlocks + mergeSkeletonSections (lib/
 *         platform-skeleton-merge.ts) sequence mergeWorkspaceManaged runs for
 *         CLAUDE.md/GEMINI.md: stale zones merged, registered skeleton
 *         sections inserted in template-relative order, project-local EOF
 *         tail byte-identical, second composition run a full no-op.
 *
 * v1.3.0 (2026-11-01, addendum
 *         docs/designs/2026-10-31-registry-platform-vocabulary-design.md
 *         §Addendum): tier-vocabulary restamp rows — lib v1.6.0's `restamps[]`
 *         result field, one block-level row per genuinely diverged managed
 *         block restamped template-wins. Fixtures mirror the real fleet shape
 *         (AGENTS.md tier-model-mapping gpt-5.6 → gpt-6.1 x2; CODEX.md
 *         COMMON-CODEX zone), plus dry-run purity, converged-pass idempotency
 *         (zero rows), and the negative: byte-equal non-tier managed blocks
 *         get no row and stay byte-identical.
 *
 * v1.4.0 (2026-11-17, T-20261116-001 — design
 *         docs/designs/2026-11-17-template-lifecycle-batch-design.md §2.3):
 *         monotonic Last Updated guard coverage for lib v1.7.0 — the design
 *         reproduction (COMMON-CLAUDE equal-count positional, project date
 *         strictly newer → template prose + project date verbatim + one
 *         `RESTAMPED Last Updated (project newer)` line, restamps[] row
 *         unchanged), second-call idempotency (merged:false, zero RESTAMPED),
 *         first-run silent no-op for a date-only divergence the guard
 *         resolves, project-older → template date with no log, equal dates →
 *         pure template-wins, missing dates on either side → template line,
 *         the keyed by-key path (including second-call no-op), and dry-run
 *         purity of the [DRY RUN]-tagged RESTAMPED line.
 *
 * @version 1.4.0
 */
import { describe, test, expect } from 'bun:test';
import {
  mergeManagedBlocks,
  findManagedBlocks,
  buildMergedTemplateBlocks,
  MANAGED_PATTERNS,
} from '../../scripts/lib/managed-block-merge.ts';
import { mergeSkeletonSections } from '../../scripts/lib/platform-skeleton-merge.ts';

const REL = '.gitignore';

function keyed(key: string, inner: string): string {
  return `<!-- WORKSPACE-MANAGED: ${key} -->\n${inner}\n<!-- /WORKSPACE-MANAGED -->`;
}

function unlabeled(inner: string): string {
  return `<!-- WORKSPACE-MANAGED -->\n${inner}\n<!-- /WORKSPACE-MANAGED -->`;
}

describe('MANAGED_PATTERNS / findManagedBlocks', () => {
  test('extracts keyed and unlabeled blocks with keys', () => {
    const content = `HEAD\n\n${keyed('graft repo context graph', 'graft lines')}\n\n${unlabeled('stale')}\n`;
    const found = findManagedBlocks(content);
    expect(found).toHaveLength(1);
    expect(found[0]!.pattern.label).toBe('WORKSPACE-MANAGED');
    expect(found[0]!.blocks.map((b) => b.key)).toEqual(['graft repo context graph', '']);
  });

  test('COMMON-* zone blocks are always unlabeled (key \'\')', () => {
    const content = '<!-- COMMON-AGENTS:START -->\nzone\n<!-- COMMON-AGENTS:END -->\n';
    const found = findManagedBlocks(content);
    expect(found[0]!.pattern.label).toBe('COMMON-AGENTS');
    expect(found[0]!.blocks.every((b) => b.key === '')).toBe(true);
  });

  test('union of template ∪ common keeps variant blocks and adds common-only keys', () => {
    const tpl = keyed('variant only', 'v') + '\n';
    const common = keyed('common only', 'c') + '\n';
    const merged = buildMergedTemplateBlocks(tpl, common);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.blocks.map((b) => b.key)).toEqual(['variant only', 'common only']);
  });

  test('union dedupes shared keys (variant wins)', () => {
    const tpl = keyed('shared', 'variant version') + '\n';
    const common = keyed('shared', 'common version') + '\n';
    const merged = buildMergedTemplateBlocks(tpl, common);
    expect(merged[0]!.blocks).toHaveLength(1);
    expect(merged[0]!.blocks[0]!.matched).toContain('variant version');
  });

  test('empty template and common → no managed blocks (INFO skip shape)', () => {
    expect(buildMergedTemplateBlocks('no markers', null)).toHaveLength(0);
  });
});

describe('keyed blocks (WORKSPACE-MANAGED / VARIANT-INJECT)', () => {
  test('(a) merges by key: project block replaced by template content', () => {
    const proj = `HEAD\n\n${keyed('k1', 'old-content')}\n\nTAIL\n`;
    const tpl = keyed('k1', 'new-content') + '\n';
    const r = mergeManagedBlocks(proj, tpl, null, REL, false);
    expect(r.merged).toBe(true);
    expect(r.content).toContain('new-content');
    expect(r.content).not.toContain('old-content');
    expect(r.content).toContain('HEAD');
    expect(r.content).toContain('TAIL');
    expect(r.log).toContain(`    MERGED WORKSPACE-MANAGED:k1 in: ${REL}`);
    expect(r.log.join('\n')).not.toContain('RECONCILED');
    expect(r.log.join('\n')).not.toContain('WARNING');
  });

  test('(h) project with zero managed blocks + template keyed block → INSERTED', () => {
    const proj = 'just prose\n';
    const tpl = keyed('fresh key', 'fresh content') + '\n';
    const r = mergeManagedBlocks(proj, tpl, null, REL, false);
    expect(r.content).toContain('fresh content');
    expect(r.log).toContain(`    INSERTED WORKSPACE-MANAGED:fresh key in: ${REL}`);
  });

  test('(b) THE BUG: keyed-only project + keyed-only template keeps the keyed block', () => {
    // Pre-fix behavior: projOccurrences counted the keyed block, template had
    // 0 unlabeled → count mismatch → RECONCILED with an empty join deleted
    // the whole block (real co-develop .gitignore/AGENTS.md corruption).
    const proj = `HEAD\n\n${keyed('Git ignore patterns. Content outside this block is preserved during project upgrades.', '.env\n*.pem')}\n\nTAIL\n`;
    const tpl = keyed('Git ignore patterns. Content outside this block is preserved during project upgrades.', '.env\n*.pem\nnode_modules/') + '\n';
    const r = mergeManagedBlocks(proj, tpl, null, REL, false);
    expect(r.content).toContain('.env');
    expect(r.content).toContain('*.pem');
    expect(r.content).toContain('node_modules/');
    expect(r.content).toContain('HEAD');
    expect(r.content).toContain('TAIL');
    expect(r.log).toContain(`    MERGED WORKSPACE-MANAGED:Git ignore patterns. Content outside this block is preserved during project upgrades. in: ${REL}`);
    expect(r.log.join('\n')).not.toContain('RECONCILED');
    expect(r.log.join('\n')).not.toContain('count mismatch');
  });

  test('keyed VARIANT-INJECT block merges by key too', () => {
    const proj = `<!-- VARIANT-INJECT: section a -->\nold\n<!-- END VARIANT-INJECT -->\n`;
    const tpl = '<!-- VARIANT-INJECT: section a -->\nnew\n<!-- END VARIANT-INJECT -->\n';
    const r = mergeManagedBlocks(proj, tpl, null, 'AGENTS.md', false);
    expect(r.content).toContain('new');
    expect(r.content).not.toContain('old');
    expect(r.log).toContain('    MERGED VARIANT-INJECT:section a in: AGENTS.md');
  });
});

describe('unlabeled blocks (T-20260916-012 fixes)', () => {
  test('(c) mismatch reconcile operates on FRESH offsets after a length-changing keyed merge', () => {
    const longKeyed = keyed('alpha', 'LONG OLD KEYED CONTENT THAT IS DELIBERATELY QUITE LENGTHY');
    const proj = [
      'PROSE-HEAD',
      '',
      longKeyed,
      '',
      'PROSE-MID',
      '',
      unlabeled('STALE UNLABELED'),
      '',
      'PROSE-TAIL',
      '',
    ].join('\n');
    const tpl = [
      keyed('alpha', 'SHORT'),
      '',
      unlabeled('FRESH-UNLABELED-1'),
      '',
      unlabeled('FRESH-UNLABELED-2'),
      '',
    ].join('\n');
    const r = mergeManagedBlocks(proj, tpl, null, REL, false);
    // keyed merge happened (shrink) and unlabeled reconcile fired
    expect(r.log).toContain(`    MERGED WORKSPACE-MANAGED:alpha in: ${REL}`);
    expect(r.log.join('\n')).toContain('count mismatch');
    expect(r.log).toContain(`    RECONCILED WORKSPACE-MANAGED blocks in: ${REL}`);
    // FRESH offsets: the surrounding prose and the shrunk keyed block survive intact
    expect(r.content).toContain('PROSE-HEAD');
    expect(r.content).toContain('PROSE-MID');
    expect(r.content).toContain('PROSE-TAIL');
    expect(r.content).toContain('SHORT');
    expect(r.content).toContain('FRESH-UNLABELED-1');
    expect(r.content).toContain('FRESH-UNLABELED-2');
    expect(r.content).not.toContain('STALE UNLABELED');
    expect(r.content).not.toContain('LONG OLD KEYED CONTENT');
    // the replacement is exactly the two template blocks joined by a blank line
    expect(r.content).toContain(`${unlabeled('FRESH-UNLABELED-1')}\n\n${unlabeled('FRESH-UNLABELED-2')}`);
  });

  test('(e) reconcile with zero template unlabeled blocks removes ONLY the unlabeled span', () => {
    const proj = [
      'PROSE-HEAD',
      '',
      keyed('keep me', 'keyed content'),
      '',
      'PROSE-MID',
      '',
      unlabeled('STALE UNLABELED'),
      '',
      'PROSE-TAIL',
      '',
    ].join('\n');
    const tpl = keyed('keep me', 'keyed content NEW') + '\n';
    const r = mergeManagedBlocks(proj, tpl, null, REL, false);
    expect(r.log).toContain(`    RECONCILED WORKSPACE-MANAGED blocks in: ${REL}`);
    expect(r.content).toContain(keyed('keep me', 'keyed content NEW'));
    expect(r.content).not.toContain('STALE UNLABELED');
    expect(r.content).toContain('PROSE-HEAD');
    expect(r.content).toContain('PROSE-MID');
    expect(r.content).toContain('PROSE-TAIL');
  });

  test('(d) appends unlabeled template blocks when the project has none', () => {
    const proj = 'PROSE only, no markers\n';
    const tpl = unlabeled('brand new block') + '\n';
    const r = mergeManagedBlocks(proj, tpl, null, REL, false);
    expect(r.log).toContain(`    APPENDED WORKSPACE-MANAGED block to: ${REL}`);
    expect(r.content.endsWith(`${unlabeled('brand new block')}\n`)).toBe(true);
  });

  test('(f) equal counts replace positionally on fresh offsets', () => {
    const proj = [
      'PROSE-HEAD',
      '',
      keyed('alpha', 'A VERY LONG KEYED BODY INDEED YES QUITE LONG'),
      '',
      'PROSE-MID',
      '',
      unlabeled('old unlabeled body'),
      '',
      'PROSE-TAIL',
      '',
    ].join('\n');
    const tpl = [
      keyed('alpha', 'tiny'),
      '',
      unlabeled('new unlabeled body'),
      '',
    ].join('\n');
    const r = mergeManagedBlocks(proj, tpl, null, REL, false);
    expect(r.log).toContain(`    MERGED WORKSPACE-MANAGED:alpha in: ${REL}`);
    expect(r.log).toContain(`    MERGED WORKSPACE-MANAGED block in: ${REL}`);
    expect(r.log.join('\n')).not.toContain('RECONCILED');
    expect(r.log.join('\n')).not.toContain('WARNING');
    expect(r.content).toBe([
      'PROSE-HEAD',
      '',
      keyed('alpha', 'tiny'),
      '',
      'PROSE-MID',
      '',
      unlabeled('new unlabeled body'),
      '',
      'PROSE-TAIL',
      '',
    ].join('\n'));
  });
});

describe('COMMON-* zones (always unlabeled — byte-identical behavior)', () => {
  test('(g) COMMON-AGENTS START/END pair preserved across positional merge', () => {
    const proj = [
      '# Header',
      '',
      '<!-- COMMON-AGENTS:START -->',
      'old governance roster',
      '<!-- COMMON-AGENTS:END -->',
      '',
      'footer prose',
      '',
    ].join('\n');
    const tpl = [
      '# Header',
      '',
      '<!-- COMMON-AGENTS:START -->',
      'new governance roster',
      '<!-- COMMON-AGENTS:END -->',
      '',
    ].join('\n');
    const r = mergeManagedBlocks(proj, tpl, null, 'AGENTS.md', false);
    expect(r.log).toContain('    MERGED COMMON-AGENTS block in: AGENTS.md');
    expect(r.content).toContain('new governance roster');
    expect(r.content).not.toContain('old governance roster');
    expect(r.content).toContain('<!-- COMMON-AGENTS:START -->');
    expect(r.content).toContain('<!-- COMMON-AGENTS:END -->');
    expect(r.content.split('<!-- COMMON-AGENTS:START -->')).toHaveLength(2);
    expect(r.content).toContain('footer prose');
  });

  test('COMMON-CLAUDE append when the project lacks the zone', () => {
    const proj = 'prose\n';
    const tpl = '<!-- COMMON-CLAUDE:START -->\nzone\n<!-- COMMON-CLAUDE:END -->\n';
    const r = mergeManagedBlocks(proj, tpl, null, 'CLAUDE.md', false);
    expect(r.log).toContain('    APPENDED COMMON-CLAUDE block to: CLAUDE.md');
    expect(r.content).toContain('<!-- COMMON-CLAUDE:START -->');
  });
});

describe('per-key union at merge time (variant ∪ common)', () => {
  test('(i) common-only keyed block merges alongside the variant block', () => {
    const proj = [
      'HEAD',
      '',
      keyed('variant only', 'old v'),
      '',
      keyed('common only', 'old c'),
      '',
      'TAIL',
      '',
    ].join('\n');
    const tpl = keyed('variant only', 'new v') + '\n';
    const common = keyed('common only', 'new c') + '\n';
    const r = mergeManagedBlocks(proj, tpl, common, REL, false);
    expect(r.content).toContain('new v');
    expect(r.content).toContain('new c');
    expect(r.content).not.toContain('old v');
    expect(r.content).not.toContain('old c');
    expect(r.log).toContain(`    MERGED WORKSPACE-MANAGED:variant only in: ${REL}`);
    expect(r.log).toContain(`    MERGED WORKSPACE-MANAGED:common only in: ${REL}`);
  });
});

describe('dryRun purity and API shape', () => {
  test('dryRun=true leaves the computation identical and only tags the logs', () => {
    const proj = `HEAD\n\n${keyed('k1', 'old-content')}\n\n${unlabeled('old unlabeled')}\n`;
    const tpl = [keyed('k1', 'new-content'), '', unlabeled('new unlabeled'), ''].join('\n');
    const dry = mergeManagedBlocks(proj, tpl, null, REL, true);
    const applied = mergeManagedBlocks(proj, tpl, null, REL, false);
    // dryRun affects only the log tag, never the computed content
    expect(dry.content).toBe(applied.content);
    expect(dry.merged).toBe(true);
    expect(dry.log).toContain(`    [DRY RUN] MERGED WORKSPACE-MANAGED:k1 in: ${REL}`);
    expect(dry.log).toContain(`    [DRY RUN] MERGED WORKSPACE-MANAGED block in: ${REL}`);
    expect(applied.log.join('\n')).not.toContain('[DRY RUN]');
  });

  test('template with no managed markers → INFO skip, untouched content', () => {
    const proj = 'project content\n';
    const r = mergeManagedBlocks(proj, 'no markers here', null, REL, false);
    expect(r.content).toBe(proj);
    expect(r.merged).toBe(false);
    expect(r.log).toEqual([`    INFO: Template has no managed markers — skipping ${REL}`]);
  });
});

// ── COMMON-CODEX zone (T-20260924-010 — reproduce-then-fix, spec
//    2026-09-25-codex-merge-claim-routing-design D4 row 1). Pattern parity with
//    the COMMON-CLAUDE/GEMINI cases above: positional (key-less) merge, append
//    when the project lacks the zone, snapshot-guarded reconcile on mismatch.
//    Pre-fix (no MANAGED_PATTERNS entry) every case returned the project
//    content untouched with `INFO: Template has no managed markers`. ──
describe('COMMON-CODEX zone (T-20260924-010)', () => {
  const CODEX_OPEN = '<!-- COMMON-CODEX:START -->';
  const CODEX_CLOSE = '<!-- COMMON-CODEX:END -->';
  const ZONE_RE = /<!-- COMMON-CODEX:START -->[\s\S]*?<!-- COMMON-CODEX:END -->/;

  test('merges the template zone into the project copy; outside prose byte-identical', () => {
    const proj = [
      '# Codex intro',
      '',
      'project-owned prose before the zone',
      '',
      CODEX_OPEN,
      '### 4.5 Skill Resolution Priority (STALE COPY)',
      'old zone content',
      CODEX_CLOSE,
      '',
      'footer prose that must survive',
      '',
    ].join('\n');
    const tpl = [
      '# Codex intro',
      '',
      CODEX_OPEN,
      '### 4.5 Skill Resolution Priority',
      'new zone content from template',
      CODEX_CLOSE,
      '',
    ].join('\n');
    const r = mergeManagedBlocks(proj, tpl, null, 'CODEX.md', false);
    expect(r.log).toContain('    MERGED COMMON-CODEX block in: CODEX.md');
    expect(r.merged).toBe(true);
    // ONLY the zone span changed — prose before/after preserved byte-for-byte
    const projZone = proj.match(ZONE_RE)![0];
    const tplZone = tpl.match(ZONE_RE)![0];
    expect(r.content).toBe(proj.replace(projZone, () => tplZone));
    expect(r.content).toContain('project-owned prose before the zone');
    expect(r.content).toContain('footer prose that must survive');
    expect(r.content).not.toContain('STALE COPY');
    expect(r.content).toContain('new zone content from template');
    // equal counts: positional path, no snapshot
    expect(r.snapshots).toEqual([]);
    expect(r.log.join('\n')).not.toContain('count mismatch');
  });

  test('appends the zone when the project copy lacks it (pre-zone project copy)', () => {
    const proj = 'prose only, pre-COMMON-CODEX project copy\n';
    const tpl = `${CODEX_OPEN}\nzone content\n${CODEX_CLOSE}\n`;
    const r = mergeManagedBlocks(proj, tpl, null, 'CODEX.md', false);
    expect(r.log).toContain('    APPENDED COMMON-CODEX block to: CODEX.md');
    expect(r.merged).toBe(true);
    expect(r.content.endsWith(`${CODEX_OPEN}\nzone content\n${CODEX_CLOSE}\n`)).toBe(true);
    expect(r.content).toContain('prose only, pre-COMMON-CODEX project copy');
  });

  test('count-mismatch fires RECONCILED with a snapshot of the exact replaced span', () => {
    const proj = [
      'HEAD',
      '',
      CODEX_OPEN,
      'stale one',
      CODEX_CLOSE,
      '',
      'MID PROSE (between project zones)',
      '',
      CODEX_OPEN,
      'stale two',
      CODEX_CLOSE,
      '',
      'TAIL',
      '',
    ].join('\n');
    const tpl = [CODEX_OPEN, 'fresh zone', CODEX_CLOSE, ''].join('\n');
    const r = mergeManagedBlocks(proj, tpl, null, 'CODEX.md', false);
    expect(r.log.join('\n')).toContain('count mismatch');
    expect(r.log).toContain('    RECONCILED COMMON-CODEX blocks in: CODEX.md');
    expect(r.snapshots).toHaveLength(1);
    expect(r.snapshots[0]!.rel).toBe('CODEX.md');
    // the snapshot is the exact project span from the first zone start to the
    // last zone end (the engine's documented destructive reconcile span)
    expect(r.snapshots[0]!.content).toBe(
      proj.slice(proj.indexOf(CODEX_OPEN), proj.lastIndexOf(CODEX_CLOSE) + CODEX_CLOSE.length),
    );
    expect(r.content).toContain('fresh zone');
    expect(r.content).toContain('HEAD');
    expect(r.content).toContain('TAIL');
    expect(r.content).not.toContain('stale one');
    expect(r.content).not.toContain('stale two');
  });
});

// ── COMMON-HERMES zone (spec 2026-09-27-hermes-merge-marker-design —
//    reproduce-then-fix, the HERMES.md counterpart of the COMMON-CODEX block
//    above). ADR-0093 shipped HERMES.md to L0/L1 with COMMON-HERMES zones, but
//    without a MANAGED_PATTERNS entry the MERGE pass claimed the file and then
//    skipped it (`INFO: Template has no managed markers`), so existing L2
//    projects never received it. Pattern parity with COMMON-CLAUDE/GEMINI/CODEX:
//    positional (key-less) merge, append when the project lacks the zone,
//    snapshot-guarded reconcile on mismatch. ──
describe('COMMON-HERMES zone (HERMES.md delivery)', () => {
  const HERMES_OPEN = '<!-- COMMON-HERMES:START -->';
  const HERMES_CLOSE = '<!-- COMMON-HERMES:END -->';
  const ZONE_RE = /<!-- COMMON-HERMES:START -->[\s\S]*?<!-- COMMON-HERMES:END -->/;

  test('merges the template zone into the project copy; outside prose byte-identical', () => {
    const proj = [
      '# Hermes intro',
      '',
      'project-owned prose before the zone',
      '',
      HERMES_OPEN,
      '### Platform Mechanics (STALE COPY)',
      'old zone content',
      HERMES_CLOSE,
      '',
      'footer prose that must survive',
      '',
    ].join('\n');
    const tpl = [
      '# Hermes intro',
      '',
      HERMES_OPEN,
      '### Hermes Platform Mechanics',
      'new zone content from template',
      HERMES_CLOSE,
      '',
    ].join('\n');
    const r = mergeManagedBlocks(proj, tpl, null, 'HERMES.md', false);
    expect(r.log).toContain('    MERGED COMMON-HERMES block in: HERMES.md');
    expect(r.merged).toBe(true);
    // ONLY the zone span changed — prose before/after preserved byte-for-byte
    const projZone = proj.match(ZONE_RE)![0];
    const tplZone = tpl.match(ZONE_RE)![0];
    expect(r.content).toBe(proj.replace(projZone, () => tplZone));
    expect(r.content).toContain('project-owned prose before the zone');
    expect(r.content).toContain('footer prose that must survive');
    expect(r.content).not.toContain('STALE COPY');
    expect(r.content).toContain('new zone content from template');
    // equal counts: positional path, no snapshot
    expect(r.snapshots).toEqual([]);
    expect(r.log.join('\n')).not.toContain('count mismatch');
  });

  test('project copy without the zone is no longer an INFO skip — the zone appends', () => {
    // Pre-fix shape (the actual L2 delivery failure): the project has no
    // HERMES.md-equivalent zone, the template has one. With the pattern
    // missing, buildMergedTemplateBlocks returned [] and the MERGE pass logged
    // `INFO: Template has no managed markers — skipping HERMES.md`.
    const proj = 'prose only, no Hermes zone yet\n';
    const tpl = `${HERMES_OPEN}\nzone content\n${HERMES_CLOSE}\n`;
    const r = mergeManagedBlocks(proj, tpl, null, 'HERMES.md', false);
    expect(r.log).toContain('    APPENDED COMMON-HERMES block to: HERMES.md');
    expect(r.merged).toBe(true);
    expect(r.content.endsWith(`${HERMES_OPEN}\nzone content\n${HERMES_CLOSE}\n`)).toBe(true);
    expect(r.content).toContain('prose only, no Hermes zone yet');
  });

  test('count-mismatch fires RECONCILED with a snapshot of the exact replaced span', () => {
    const proj = [
      'HEAD',
      '',
      HERMES_OPEN,
      'stale one',
      HERMES_CLOSE,
      '',
      'MID PROSE (between project zones)',
      '',
      HERMES_OPEN,
      'stale two',
      HERMES_CLOSE,
      '',
      'TAIL',
      '',
    ].join('\n');
    const tpl = [HERMES_OPEN, 'fresh zone', HERMES_CLOSE, ''].join('\n');
    const r = mergeManagedBlocks(proj, tpl, null, 'HERMES.md', false);
    expect(r.log.join('\n')).toContain('count mismatch');
    expect(r.log).toContain('    RECONCILED COMMON-HERMES blocks in: HERMES.md');
    expect(r.snapshots).toHaveLength(1);
    expect(r.snapshots[0]!.rel).toBe('HERMES.md');
    expect(r.snapshots[0]!.content).toBe(
      proj.slice(proj.indexOf(HERMES_OPEN), proj.lastIndexOf(HERMES_CLOSE) + HERMES_CLOSE.length),
    );
    expect(r.content).toContain('fresh zone');
    expect(r.content).toContain('HEAD');
    expect(r.content).toContain('TAIL');
    expect(r.content).not.toContain('stale one');
    expect(r.content).not.toContain('stale two');
  });
});

describe('reconcile snapshots (T-20260917-010)', () => {
  test('count-mismatch reconcile captures the exact replaced span', () => {
    const proj = [
      'PROSE-HEAD',
      '',
      unlabeled('STALE UNLABELED'),
      '',
      'PROSE-TAIL',
      '',
    ].join('\n');
    const tpl = [unlabeled('FRESH-1'), '', unlabeled('FRESH-2'), ''].join('\n');
    const r = mergeManagedBlocks(proj, tpl, null, REL, false);
    expect(r.log.join('\n')).toContain('count mismatch');
    expect(r.snapshots).toHaveLength(1);
    expect(r.snapshots[0]!.rel).toBe(REL);
    // the span is exactly the stale block (markers included), no surrounding prose
    expect(r.snapshots[0]!.content).toBe(unlabeled('STALE UNLABELED'));
    // the merged content moved on, but the snapshot preserves what was replaced
    expect(r.content).not.toContain('STALE UNLABELED');
  });

  test('equal-count positional path captures no snapshot', () => {
    const proj = ['HEAD', '', unlabeled('OLD'), '', 'TAIL', ''].join('\n');
    const tpl = [unlabeled('NEW'), ''].join('\n');
    const r = mergeManagedBlocks(proj, tpl, null, REL, false);
    expect(r.merged).toBe(true);
    expect(r.snapshots).toEqual([]);
  });

  test('dry-run still returns snapshot data (purity: the write decision is the caller\u2019s)', () => {
    const proj = ['HEAD', '', unlabeled('STALE'), '', 'TAIL', ''].join('\n');
    const tpl = [unlabeled('A'), '', unlabeled('B'), ''].join('\n');
    const r = mergeManagedBlocks(proj, tpl, null, REL, true);
    expect(r.snapshots).toHaveLength(1);
    expect(r.snapshots[0]!.content).toBe(unlabeled('STALE'));
  });

  test('template with no managed blocks hits the early return with an empty snapshot list', () => {
    const proj = ['HEAD', '', keyed('k', 'v'), '', 'TAIL', ''].join('\n');
    const r = mergeManagedBlocks(proj, 'PLAIN TEMPLATE\n', null, REL, false);
    expect(r.merged).toBe(false);
    expect(r.snapshots).toEqual([]);
    expect(r.content).toBe(proj);
  });
});

describe('hyphenated and repeated keys (tier-model-mapping, 2026-09-29)', () => {
  const blk = (key: string, body: string) => `<!-- WORKSPACE-MANAGED: ${key} -->\n${body}\n<!-- /WORKSPACE-MANAGED -->`;

  test('a hyphenated key is recognized and keeps its full name', () => {
    const [{ blocks }] = findManagedBlocks(blk('tier-model-mapping', 'x')).filter((m) => m.pattern.label === 'WORKSPACE-MANAGED');
    expect(blocks.map((b) => b.key)).toEqual(['tier-model-mapping']);
  });

  test('repeated keys pair by occurrence order, each replaced in place', () => {
    const proj = `head\n${blk('tier-model-mapping', 'OLD-LIST')}\nmid\n${blk('tier-model-mapping', 'OLD-NOTE')}\ntail`;
    const tpl = `${blk('tier-model-mapping', 'NEW-LIST')}\n${blk('tier-model-mapping', 'NEW-NOTE')}`;
    const r = mergeManagedBlocks(proj, tpl, null, 'AGENTS.md', false);
    expect(r.content).toBe(`head\n${blk('tier-model-mapping', 'NEW-LIST')}\nmid\n${blk('tier-model-mapping', 'NEW-NOTE')}\ntail`);
  });

  test('common contributes every occurrence of a repeated key the variant lacks', () => {
    const proj = `a\n${blk('tier-model-mapping', 'OLD-LIST')}\nb\n${blk('tier-model-mapping', 'OLD-NOTE')}\nc`;
    const common = `${blk('tier-model-mapping', 'NEW-LIST')}\n${blk('tier-model-mapping', 'NEW-NOTE')}`;
    const r = mergeManagedBlocks(proj, 'no markers here', common, 'AGENTS.md', false);
    expect(r.content).toContain('NEW-LIST');
    expect(r.content).toContain('NEW-NOTE');
    expect(r.content).not.toContain('OLD-');
  });
});

describe('repeated-key insert placement', () => {
  const blk = (key: string, body: string) => `<!-- WORKSPACE-MANAGED: ${key} -->\n${body}\n<!-- /WORKSPACE-MANAGED -->`;
  test('a missing later occurrence is inserted right after the earlier one', () => {
    const proj = `top\n${blk('tier-model-mapping', 'OLD-LIST')}\n## Next\nbody\n${blk('graft repo context graph', 'G')}`;
    const tpl = `${blk('tier-model-mapping', 'NEW-LIST')}\n${blk('tier-model-mapping', 'NEW-NOTE')}`;
    const r = mergeManagedBlocks(proj, tpl, null, 'AGENTS.md', false);
    expect(r.content.indexOf('NEW-NOTE')).toBeGreaterThan(r.content.indexOf('NEW-LIST'));
    expect(r.content.indexOf('NEW-NOTE')).toBeLessThan(r.content.indexOf('## Next'));
  });
});

// ── MERGE-pass integration: managed-block merge → skeleton section merge ─────
// (spec docs/designs/2026-10-25-managed-platform-skeleton-design.md, ADR-0101):
// mergeWorkspaceManaged composes mergeManagedBlocks + mergeSkeletonSections
// (lib/platform-skeleton-merge.ts) for CLAUDE.md/GEMINI.md, the skeleton step
// running strictly AFTER the zone merge. This fixture pins the composition
// contract on a synthetic old-vintage CLAUDE.md: stale zones merged, the
// project-local EOF tail intact, and the registered skeleton sections
// inserted in template-relative order.

describe('MERGE-pass composition: zones merged + skeleton sections restored + tail intact', () => {
  const S4 = '### 4. Language Policy for Documentation';
  const EPB = '## Execution Plan Boilerplate';
  const OPEN = '<!-- COMMON-CLAUDE:START -->';
  const END = '<!-- COMMON-CLAUDE:END -->';

  // Synthetic template carrying the registered sections (bodies simplified —
  // the skeleton lib extracts by exact heading line, guarded by the
  // platform-skeleton-merge.test.ts real-tree pins).
  const tpl = [
    '# CLAUDE.md',
    'head prose',
    '',
    '### 2.5 Native Slash Commands',
    'slash body',
    '',
    '### 3. MCP Configurations & Absolute Resolving',
    'mcp body',
    '',
    OPEN,
    S4,
    '',
    'NEW policy body',
    END,
    '',
    '### 4.5 Skill Resolution Priority',
    'priority body',
    '',
    '### 5. Agent Dispatch Rules',
    '**MANDATORY PM GATEWAY**',
    '',
    OPEN,
    EPB,
    '',
    'NEW boilerplate body',
    END,
    '',
    '### 6. Native Sub-agents (`Agent` Tool)',
    OPEN,
    'sub-agent body',
    END,
    '',
  ].join('\n');

  // Old-vintage project: zones stale, sections missing, local EOF tail.
  const proj = [
    '# CLAUDE.md',
    'head prose',
    '',
    '### 2. Pre-Edit Quality Gate (All Platforms)',
    'old local body',
    '',
    OPEN,
    S4,
    '',
    'OLD policy body',
    END,
    '',
    OPEN,
    EPB,
    '',
    'OLD boilerplate body',
    END,
    '',
    '## Project Local Context',
    'local tail that must survive',
    '',
  ].join('\n');

  // The exact MERGE-pass composition (upgrade-project mergeWorkspaceManaged).
  const zonePass = mergeManagedBlocks(proj, tpl, null, 'CLAUDE.md', false);
  const skeletonPass = mergeSkeletonSections(zonePass.content, tpl, 'CLAUDE.md', false);

  test('zone pass merged the stale zones from the template', () => {
    expect(zonePass.merged).toBe(true);
    expect(zonePass.content).toContain('NEW policy body');
    expect(zonePass.content).toContain('NEW boilerplate body');
    expect(zonePass.content).not.toContain('OLD policy body');
  });

  test('skeleton pass inserted §2.5/§3/§4.5/§5/§6 in template-relative order (no collision — T-20261027-008 resolved §2)', () => {
    const inserted = skeletonPass.log.filter((l) => l.includes('SKELETON INSERTED'));
    expect(inserted.length).toBe(5);
    expect(inserted.some((l) => l.includes('claude-s2'))).toBe(true);
    expect(inserted.some((l) => l.includes('claude-s3'))).toBe(true);
    expect(inserted.some((l) => l.includes('claude-s45'))).toBe(true);
    expect(inserted.some((l) => l.includes('claude-s5'))).toBe(true);
    expect(inserted.some((l) => l.includes('claude-s6'))).toBe(true);
    expect(skeletonPass.log.some((l) => l.includes('SKELETON HEADING COLLISION'))).toBe(false);
    expect(skeletonPass.merged).toBe(true);
  });

  test('final content: sections in order, zones merged, local EOF tail byte-identical', () => {
    const c = skeletonPass.content;
    expect(c.indexOf('### 2. Pre-Edit Quality Gate')).toBeGreaterThan(-1);
    expect(c.indexOf('### 2. Pre-Edit Quality Gate')).toBeLessThan(c.indexOf('### 2.5 Native Slash Commands'));
    expect(c.indexOf('### 2.5 Native Slash Commands')).toBeLessThan(c.indexOf('### 4.5 Skill Resolution Priority'));
    expect(c.indexOf('### 4.5 Skill Resolution Priority')).toBeLessThan(c.indexOf('### 5. Agent Dispatch Rules'));
    expect(c.indexOf('### 5. Agent Dispatch Rules')).toBeLessThan(c.indexOf(OPEN + '\n' + EPB));
    expect(c.indexOf('### 6. Native Sub-agents (`Agent` Tool)')).toBeGreaterThan(c.indexOf(END + '\n\n### 6.'));
    expect(c).toContain('NEW policy body');
    expect(c).toContain('NEW boilerplate body');
    expect(c.endsWith('## Project Local Context\nlocal tail that must survive\n')).toBe(true);
    expect(skeletonPass.snapshots).toEqual([]);
  });

  test('second composition run changes nothing on the merged content', () => {
    const zonePass2 = mergeManagedBlocks(skeletonPass.content, tpl, null, 'CLAUDE.md', false);
    const skeletonPass2 = mergeSkeletonSections(zonePass2.content, tpl, 'CLAUDE.md', false);
    // The zone pass reports MERGED for byte-equal positional replacement
    // (pre-existing managed-block semantics) — the pinned contract is that
    // the CONTENT is unchanged and the skeleton pass inserts/replaces nothing.
    expect(zonePass2.content).toBe(skeletonPass.content);
    expect(skeletonPass2.merged).toBe(false);
    expect(skeletonPass2.content).toBe(zonePass2.content);
    expect(skeletonPass2.log.filter((l) => l.includes('SKELETON INSERTED') || l.includes('SKELETON REPLACED'))).toEqual([]);
  });
});

// ── Tier-vocabulary restamp rows (v1.6.0, 2026-11-01) ────────────────────────
// (addendum docs/designs/2026-10-31-registry-platform-vocabulary-design.md
// §Addendum): the result carries restamps[] — one block-level row per managed
// block whose PROJECT content diverged from the template and was restamped
// template-wins — so the engine can record TEMPLATE_DELTA (INFO) decision rows
// (PR #1787 models.* decision-log parity). Fixtures mirror the real fleet
// divergence the 0.26.0 wave left in co-deck/co-game/co-hr/co-learning:
// project AGENTS.md tier-model-mapping blocks carrying gpt-5.6-* vs a template
// carrying gpt-6.1-*/gpt-6-*, and the CODEX.md COMMON-CODEX zone.

describe('tier-vocabulary restamp rows (v1.6.0, 2026-11-01 addendum)', () => {
  const blk = (key: string, body: string) => `<!-- WORKSPACE-MANAGED: ${key} -->\n${body}\n<!-- /WORKSPACE-MANAGED -->`;

  const proj56 = [
    '### §3.6 3-Tier Strategy',
    '',
    blk('tier-model-mapping', '- **High-tier**: planning (gpt-5.6-sol)'),
    '',
    blk('tier-model-mapping', '> **Note**: alias table (gpt-5.6 note)'),
    '',
    'Project-authored §7 content lives outside the zones and must survive.',
  ].join('\n');
  const tpl61 = [
    blk('tier-model-mapping', '- **High-tier**: planning (gpt-6.1-sol)'),
    '',
    blk('tier-model-mapping', '> **Note**: alias table (gpt-6.1 note + zcode clause)'),
  ].join('\n');

  test('diverged keyed blocks restamp template-wins, one row per block, neighbors untouched', () => {
    const r = mergeManagedBlocks(proj56, tpl61, null, 'AGENTS.md', false);
    expect(r.content).toContain('gpt-6.1-sol');
    expect(r.content).toContain('gpt-6.1 note + zcode clause');
    expect(r.content).not.toContain('gpt-5.6');
    expect(r.restamps).toHaveLength(2);
    expect(r.restamps[0]).toEqual({ label: 'WORKSPACE-MANAGED', key: 'tier-model-mapping', linesBefore: 3, linesAfter: 3 });
    expect(r.restamps[1]).toEqual({ label: 'WORKSPACE-MANAGED', key: 'tier-model-mapping', linesBefore: 3, linesAfter: 3 });
    // project-authored content outside the managed zones is byte-identical
    expect(r.content).toContain('Project-authored §7 content lives outside the zones and must survive.');
    expect(r.content).toContain('### §3.6 3-Tier Strategy');
  });

  test('dry-run purity: restamp rows returned verbatim, content unchanged on disk side', () => {
    const r = mergeManagedBlocks(proj56, tpl61, null, 'AGENTS.md', true);
    expect(r.restamps).toHaveLength(2);
    expect(r.log.join('\n')).toContain('[DRY RUN] MERGED WORKSPACE-MANAGED:tier-model-mapping');
  });

  test('COMMON-CODEX equal-count positional restamp emits an unlabeled row', () => {
    const zone = (body: string) => `<!-- COMMON-CODEX:START -->\n${body}\n<!-- COMMON-CODEX:END -->`;
    const proj = `head\n${zone('> **Note (Codex-specific)**: Use the literal model ID (e.g. `gpt-5.6-sol`) ...')}\ntail`;
    const common = zone('> **Note (Codex-specific)**: Use the literal model ID (e.g. `gpt-6.1-sol`) ...\n- **High-tier** → `gpt-6.1-sol`\n- **Medium-tier** → `gpt-6.1-terra`\n- **Low-tier** → `gpt-6-luna`');
    const r = mergeManagedBlocks(proj, 'variant has no CODEX.md markers', common, 'CODEX.md', false);
    expect(r.content).toContain('gpt-6-luna');
    expect(r.content).not.toContain('gpt-5.6');
    expect(r.restamps).toEqual([{ label: 'COMMON-CODEX', key: '', linesBefore: 3, linesAfter: 6 }]);
    expect(r.content).toContain('head\n');
    expect(r.content.trimEnd().endsWith('tail')).toBe(true);
  });

  test('idempotency: the converged second pass changes no content and emits zero restamp rows', () => {
    const first = mergeManagedBlocks(proj56, tpl61, null, 'AGENTS.md', false);
    const second = mergeManagedBlocks(first.content, tpl61, null, 'AGENTS.md', false);
    expect(second.content).toBe(first.content);
    expect(second.restamps).toEqual([]);
    // byte-equal keyed blocks keep the legacy silent MERGED log but no row
    expect(second.log.join('\n')).toContain('MERGED WORKSPACE-MANAGED:tier-model-mapping');
  });

  test('negative: byte-equal non-tier managed blocks are neither restamped nor rowed', () => {
    const graft = blk('graft repo context graph', 'trail lines — unchanged');
    const proj = `top\n${blk('tier-model-mapping', '- gpt-5.6-sol')}\n## Next\n${graft}`;
    const tpl = `${blk('tier-model-mapping', '- gpt-6.1-sol')}\n${graft}`;
    const r = mergeManagedBlocks(proj, tpl, null, 'AGENTS.md', false);
    // exactly one restamp row: the divergent tier block only
    expect(r.restamps).toEqual([{ label: 'WORKSPACE-MANAGED', key: 'tier-model-mapping', linesBefore: 3, linesAfter: 3 }]);
    // the non-tier managed block is preserved byte-identical
    expect(r.content).toContain(graft);
  });

  test('no managed markers on either side → early return with empty restamps', () => {
    const r = mergeManagedBlocks('plain project', 'plain template', null, 'AGENTS.md', false);
    expect(r.restamps).toEqual([]);
    expect(r.merged).toBe(false);
  });
});

describe('monotonic Last Updated guard (v1.7.0, T-20261116-001)', () => {
  // Mirrors the verified root cause (design
  // docs/designs/2026-11-17-template-lifecycle-batch-design.md §2 work item A):
  // templates/common/CLAUDE.md carries its `*Last Updated:` provenance line
  // INSIDE the last COMMON-CLAUDE zone, so the equal-count positional replace
  // overwrote a project's newer date with the template's older one (reproduced
  // empirically pre-fix: project 2026-11-17 lost to template 2026-11-12).
  const claudeZone = (date: string, prose: string): string =>
    `<!-- COMMON-CLAUDE:START -->\n## Git & PR Additions (Claude Code)\n\n${prose}\n\n*Last Updated: ${date} — changelog note*\n<!-- COMMON-CLAUDE:END -->`;
  const keyedZone = (date: string, prose: string): string =>
    `<!-- WORKSPACE-MANAGED: graft repo context graph -->\n${prose}\n\n*Last Updated: ${date} — changelog note*\n<!-- /WORKSPACE-MANAGED -->`;

  test('design reproduction: COMMON-CLAUDE equal-count positional — project date strictly newer wins verbatim, template prose wins everywhere else', () => {
    const proj = `HEAD\n\n${claudeZone('2026-11-17', 'project-local prose')}\n\nTAIL\n`;
    const tpl = `${claudeZone('2026-11-12', 'template prose')}\n`;
    const r = mergeManagedBlocks(proj, tpl, null, 'CLAUDE.md', false);
    expect(r.merged).toBe(true);
    // template prose replaced the project's prose…
    expect(r.content).toContain('template prose');
    expect(r.content).not.toContain('project-local prose');
    // …but the project's strictly newer date line survives verbatim
    expect(r.content).toContain('*Last Updated: 2026-11-17 — changelog note*');
    expect(r.content).not.toContain('*Last Updated: 2026-11-12');
    // additive log contract: exactly one RESTAMPED line naming the direction
    const restamped = r.log.filter((l) => l.includes('RESTAMPED Last Updated (project newer)'));
    expect(restamped).toHaveLength(1);
    expect(restamped[0]).toContain('2026-11-17 > 2026-11-12');
    // v1.6.0 restamps[] semantics untouched: the byte divergence still rows
    expect(r.restamps).toEqual([{ label: 'COMMON-CLAUDE', key: '', linesBefore: 7, linesAfter: 7 }]);
  });

  test('idempotency (design §2.3): the second merge call on merged content is a no-op — merged:false, no RESTAMPED', () => {
    const proj = `HEAD\n\n${claudeZone('2026-11-17', 'project-local prose')}\n\nTAIL\n`;
    const tpl = `${claudeZone('2026-11-12', 'template prose')}\n`;
    const first = mergeManagedBlocks(proj, tpl, null, 'CLAUDE.md', false);
    const second = mergeManagedBlocks(first.content, tpl, null, 'CLAUDE.md', false);
    expect(second.merged).toBe(false);
    expect(second.content).toBe(first.content);
    expect(second.log.join('\n')).not.toContain('RESTAMPED');
    expect(second.restamps).toEqual([]);
  });

  test('date-only divergence resolved by the guard is a silent no-op on the first run too', () => {
    // prose already template-identical; only the date line differs (project newer)
    const proj = `HEAD\n\n${claudeZone('2026-11-17', 'template prose')}\n\nTAIL\n`;
    const tpl = `${claudeZone('2026-11-12', 'template prose')}\n`;
    const r = mergeManagedBlocks(proj, tpl, null, 'CLAUDE.md', false);
    expect(r.merged).toBe(false);
    expect(r.content).toBe(proj);
    expect(r.log.join('\n')).not.toContain('RESTAMPED');
    expect(r.restamps).toEqual([]);
  });

  test('project date older → template date wins, no RESTAMPED line', () => {
    const proj = `HEAD\n\n${claudeZone('2026-10-01', 'project-local prose')}\n\nTAIL\n`;
    const tpl = `${claudeZone('2026-11-12', 'template prose')}\n`;
    const r = mergeManagedBlocks(proj, tpl, null, 'CLAUDE.md', false);
    expect(r.merged).toBe(true);
    expect(r.content).toContain('*Last Updated: 2026-11-12 — changelog note*');
    expect(r.content).not.toContain('2026-10-01');
    expect(r.log.join('\n')).not.toContain('RESTAMPED');
  });

  test('equal dates, divergent prose → pure template-wins, no RESTAMPED line', () => {
    const proj = `HEAD\n\n${claudeZone('2026-11-12', 'project-local prose')}\n\nTAIL\n`;
    const tpl = `${claudeZone('2026-11-12', 'template prose')}\n`;
    const r = mergeManagedBlocks(proj, tpl, null, 'CLAUDE.md', false);
    expect(r.merged).toBe(true);
    expect(r.content).toContain('template prose');
    expect(r.log.join('\n')).not.toContain('RESTAMPED');
  });

  test('missing dates on either side → template line (or bare template block), no RESTAMPED line', () => {
    // project span without the line
    const projNoDate =
      'HEAD\n\n<!-- COMMON-CLAUDE:START -->\n## Z\n\nproject-local prose\n<!-- COMMON-CLAUDE:END -->\n\nTAIL\n';
    const tpl = `${claudeZone('2026-11-12', 'template prose')}\n`;
    const r1 = mergeManagedBlocks(projNoDate, tpl, null, 'CLAUDE.md', false);
    expect(r1.content).toContain('*Last Updated: 2026-11-12 — changelog note*');
    expect(r1.log.join('\n')).not.toContain('RESTAMPED');
    // template block without the line (equal count, 7 lines) — nothing to
    // splice, the template wins bare and the project date is NOT carried over
    const proj = `HEAD\n\n${claudeZone('2026-11-17', 'project-local prose')}\n\nTAIL\n`;
    const tplNoDate =
      '<!-- COMMON-CLAUDE:START -->\n## Git & PR Additions (Claude Code)\n\ntemplate prose\n\n\n<!-- COMMON-CLAUDE:END -->\n';
    const r2 = mergeManagedBlocks(proj, tplNoDate, null, 'CLAUDE.md', false);
    expect(r2.content).toContain('template prose');
    expect(r2.content).not.toContain('Last Updated');
    expect(r2.log.join('\n')).not.toContain('RESTAMPED');
  });

  test('keyed path: the guard applies to the by-key replace too, second call a no-op', () => {
    const proj = `HEAD\n\n${keyedZone('2026-11-17', 'project-local prose')}\n\nTAIL\n`;
    const tpl = `${keyedZone('2026-11-12', 'template prose')}\n`;
    const r = mergeManagedBlocks(proj, tpl, null, 'AGENTS.md', false);
    expect(r.merged).toBe(true);
    expect(r.content).toContain('template prose');
    expect(r.content).toContain('*Last Updated: 2026-11-17 — changelog note*');
    const restamped = r.log.filter((l) => l.includes('RESTAMPED Last Updated (project newer)'));
    expect(restamped).toHaveLength(1);
    expect(restamped[0]).toContain('(WORKSPACE-MANAGED:graft repo context graph)');
    const second = mergeManagedBlocks(r.content, tpl, null, 'AGENTS.md', false);
    expect(second.merged).toBe(false);
    expect(second.content).toBe(r.content);
    expect(second.log.join('\n')).not.toContain('RESTAMPED');
  });

  test('dry-run purity: the guard fires in the log with the [DRY RUN] tag, computed content identical', () => {
    const proj = `HEAD\n\n${claudeZone('2026-11-17', 'project-local prose')}\n\nTAIL\n`;
    const tpl = `${claudeZone('2026-11-12', 'template prose')}\n`;
    const dry = mergeManagedBlocks(proj, tpl, null, 'CLAUDE.md', true);
    const wet = mergeManagedBlocks(proj, tpl, null, 'CLAUDE.md', false);
    // dryRun only tags the logs, never the returned content (lib contract)
    expect(dry.content).toBe(wet.content);
    expect(dry.content).toContain('*Last Updated: 2026-11-17 — changelog note*');
    expect(dry.log.join('\n')).toContain('[DRY RUN] RESTAMPED Last Updated (project newer)');
  });
});

// ─── COMMON-HERMES-BOOTSTRAP placement (design
//     docs/designs/2026-12-26-instruction-delivery-gaps-design.md §3) ─────────
describe("COMMON-HERMES-BOOTSTRAP", () => {
  const BOOT = "<!-- COMMON-HERMES-BOOTSTRAP:START -->\n> Read AGENTS.md first.\n<!-- COMMON-HERMES-BOOTSTRAP:END -->";
  const ZONE = "<!-- COMMON-HERMES:START -->\n### 1. Role\n<!-- COMMON-HERMES:END -->";
  const template = `# HERMES.md\n\n${BOOT}\n\n> Intro.\n\n${ZONE}\n`;
  const merge = (project: string, tpl = template) => mergeManagedBlocks(project, tpl, null, "HERMES.md", false);
  const count = (s: string): number => s.split("COMMON-HERMES-BOOTSTRAP:START").length - 1;

  test("an absent block goes directly under the title, once", () => {
    const res = merge(`# Hermes.md\n\n> Intro.\n\n${ZONE}\n\nProject tail.\n`);
    expect(res.content).toBe(`# Hermes.md\n\n${BOOT}\n\n> Intro.\n\n${ZONE}\n\nProject tail.\n`);
    expect(res.merged).toBe(true);
    expect(count(res.content)).toBe(1);
  });

  test("text that follows the title without a blank line is separated from the block", () => {
    const res = merge(`# Hermes.md\n> Intro.\n\n${ZONE}\n`);
    expect(res.content).toBe(`# Hermes.md\n\n${BOOT}\n\n> Intro.\n\n${ZONE}\n`);
  });

  test("a file without a title gets the block at the top", () => {
    const res = merge(`> Intro.\n\n${ZONE}\n`);
    expect(res.content).toBe(`${BOOT}\n\n> Intro.\n\n${ZONE}\n`);
  });

  test("a '# ' line inside a code fence is not the title", () => {
    const res = merge(`\`\`\`bash\n# comment\n\`\`\`\n\n${ZONE}\n`);
    expect(res.content.startsWith(BOOT)).toBe(true);
    expect(res.content).toContain("```bash\n# comment\n```");
  });

  test("a present block is replaced in place and text outside the zones is unchanged", () => {
    const old = BOOT.replace("first", "later");
    const res = merge(`# T\n\nProject intro.\n\n${old}\n\n${ZONE}\n\nProject tail.\n`);
    expect(res.content).toBe(`# T\n\nProject intro.\n\n${BOOT}\n\n${ZONE}\n\nProject tail.\n`);
  });

  test("a second merge changes nothing", () => {
    const first = merge(`# Hermes.md\n\n> Intro.\n\n${ZONE}\n`);
    expect(merge(first.content).content).toBe(first.content);
  });

  test("an absent COMMON-HERMES block still appends", () => {
    const res = merge(`# T\n\n${BOOT}\n\nProject tail.\n`);
    expect(res.content).toBe(`# T\n\n${BOOT}\n\nProject tail.\n\n\n${ZONE}\n`);
  });
});

// ─── COMMON-BOOTSTRAP (design
//     docs/designs/2026-12-26-instruction-bootstrap-followups-design.md) ──────
describe("COMMON-BOOTSTRAP", () => {
  const TEXT = "> **Session bootstrap (mandatory)**: read AGENTS.md first.\n> Read it once per session.";
  const BOOT = `<!-- COMMON-BOOTSTRAP:START -->\n${TEXT}\n<!-- COMMON-BOOTSTRAP:END -->`;
  const merge = (project: string) => mergeManagedBlocks(project, `# CLAUDE.md\n\n${BOOT}\n`, null, "CLAUDE.md", false);

  test("an absent block goes under the title", () => {
    expect(merge("# CLAUDE.md\n\nBody.\n").content).toBe(`# CLAUDE.md\n\n${BOOT}\n\nBody.\n`);
  });

  test("an exact unmarked copy gets markers and is not duplicated", () => {
    const res = merge(`# CLAUDE.md\n\n${TEXT}\n\nBody.\n`);
    expect(res.content).toBe(`# CLAUDE.md\n\n${BOOT}\n\nBody.\n`);
    expect(merge(res.content).content).toBe(res.content);
  });

  test("a differing unmarked copy is left alone", () => {
    const own = "# CLAUDE.md\n\n> **Session bootstrap (mandatory)**: read AGENTS.md first, then NOTES.md.\n";
    expect(merge(own).content).toBe(own);
  });
});

// The common copies are regenerated from the root files (--governance-l1), so
// both must carry the markers or an upgrade delivers no bootstrap text.
describe("COMMON-BOOTSTRAP real tree", () => {
  const root = new URL("../../", import.meta.url);
  for (const file of ["CLAUDE.md", "GEMINI.md", "CODEX.md"]) {
    test(`${file}: root and templates/common wrap the bootstrap text`, async () => {
      for (const rel of [file, `templates/common/${file}`]) {
        const text = await Bun.file(new URL(rel, root)).text();
        expect(text).toMatch(
          /<!-- COMMON-BOOTSTRAP:START -->\r?\n> \*\*Session bootstrap [\s\S]*?<!-- COMMON-BOOTSTRAP:END -->/,
        );
        const merged = mergeManagedBlocks(`# ${file}\n\nBody.\n`, text, null, file, false);
        expect(merged.content).toContain("Session bootstrap (mandatory)");
      }
    });
  }
});
