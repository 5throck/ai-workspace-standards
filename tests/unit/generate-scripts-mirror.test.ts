#!/usr/bin/env bun
// @version 1.0.1
// generate-scripts-mirror.test.ts — buildMirrorRegistrySpan builder rules
//
// Spec: docs/designs/2026-09-25-propagation-engine-batch-design.md §6-D6 as
// amended by §14 Amendment 1 (T-20260924-001). Covers AC-10 (L0 rows never in
// the span — including the 81 legacy rows class; non-L0 byte-verbatim;
// synthesized rows from `// @version` headers; hard error on a missing
// header), R4 canonical ordering, R5 second-run byte-stability, the `_`
// fixture exclusion, and extractRegistrySpan/summarize semantics used by the
// CLI and the lifecycle-sync-audit Check B projection arm.

import { describe, test, expect } from 'bun:test';
import {
  buildMirrorRegistrySpan,
  extractRegistrySpan,
  synthesizeMirrorRow,
} from '../../scripts/generate-scripts-mirror.ts';
import { mkdirSync, writeFileSync, rmSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
// Registered in the fixture-git adoption pin (tests/unit/fixture-git-identity.test.ts):
// this suite is census-matched via its rationale-comment text ("gitCleanEnv"), though it
// spawns NO git itself — so the FM2 probe (which requires a fixture `git init`) is not
// applicable. The FM1 probe below still converts a hostile caller environment (exported
// GIT_DIR/GIT_WORK_TREE from a hook or agent shell) into a loud failure instead of a
// silent exposure. Spec: docs/designs/2026-11-09-repo-integrity-mode1-detector-design §3.5.
import { assertCallerEnvSafeForGitFixtures } from '../helpers/fixture-git.ts';

const HEADER = '| script | source | version | status | removal-date | security-advisory | layer | pair |';
const SEPARATOR = '|--------|--------|---------|--------|--------------|-------------------|-------|------|';

function rootRegistry(rows: string[]): string {
  return [HEADER, SEPARATOR, ...rows].join('\n');
}

/** In-memory template tree: { 'relative/key.ts': 'file content' }. */
function makeTemplateTree(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-mirror-test-'));
  for (const [key, content] of Object.entries(files)) {
    const full = join(dir, key);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content, 'utf-8');
  }
  return dir;
}

/** Canonical builder invocation with cleanup. */
function build(rootRows: string[], treeFiles: Record<string, string>): { span: string; cleanup: () => void } {
  const dir = makeTemplateTree(treeFiles);
  return {
    span: buildMirrorRegistrySpan(rootRegistry(rootRows), dir),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

const row = (key: string, layer: string, version = '1.0.0', annotation = '—') =>
  `| \`${key}\` | L0 | ${version} | active | ${annotation}| —| ${layer} | —|`;

describe('buildMirrorRegistrySpan — R1/R2 (byte-verbatim non-L0; L0 never in span)', () => {
  test('AC-10: L0+L1 root row appears byte-verbatim, all columns including annotation', () => {
    const line = row('audit.ts', 'L0+L1', '2.44.0', 'v2.44.0 did things. ');
    const { span, cleanup } = build([line], {});
    cleanup();
    expect(span).toContain(line);
  });

  test('AC-10: a root L0 row never appears in the generated span (R2-rule)', () => {
    const { span, cleanup } = build([row('ticket.ts', 'L0'), row('audit.ts', 'L0+L1')], {});
    cleanup();
    expect(span).not.toContain('`ticket.ts`');
    expect(span).toContain('`audit.ts`');
  });

  test('AC-10: L0-only layer value is excluded exactly like L0', () => {
    const { span, cleanup } = build([row('hooks/_test-module.ts', 'L0-only'), row('dev-sync.ts', 'L0+L1')], {});
    cleanup();
    expect(span).not.toContain('`hooks/_test-module.ts`');
  });

  test('surviving rows keep root file order (R4 first clause)', () => {
    const a = row('alpha.ts', 'L0+L1');
    const b = row('beta.ts', 'L0+L1');
    const c = row('gamma.ts', 'L0+L1');
    const { span, cleanup } = build([c, a, b], {});
    cleanup();
    const ia = span.indexOf('`alpha.ts`');
    const ib = span.indexOf('`beta.ts`');
    const ic = span.indexOf('`gamma.ts`');
    expect(ic < ia && ia < ib).toBe(true);
  });
});

describe('buildMirrorRegistrySpan — R3 (synthesis from // @version headers)', () => {
  test('template-tree file with no root row gets the exact synthesized row format', () => {
    const { span, cleanup } = build([row('audit.ts', 'L0+L1')], {
      'handbook/check-links.ts': '#!/usr/bin/env bun\n// @version 1.4.2\nexport {};\n',
    });
    cleanup();
    expect(span).toContain(synthesizeMirrorRow('handbook/check-links.ts', '1.4.2'));
    expect(span).toContain('| `handbook/check-links.ts` | L0 | 1.4.2 | active | — | — | common | — |');
  });

  test('AC-10: unparseable/missing @version header throws (hard error)', () => {
    const dir = makeTemplateTree({ 'handbook/no-version.ts': 'export {};\n' });
    try {
      expect(() => buildMirrorRegistrySpan(rootRegistry([row('audit.ts', 'L0+L1')]), dir)).toThrow(/no parseable .*@version/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('R17: `_`-prefixed basenames are excluded from the mirror-only scan', () => {
    const { span, cleanup } = build([row('audit.ts', 'L0+L1')], {
      'hooks/_test-module.ts': '// @version 1.0.0\nexport {};\n',
      'hooks/real.ts': '// @version 2.0.0\nexport {};\n',
    });
    cleanup();
    expect(span).not.toContain('`hooks/_test-module.ts`');
    expect(span).toContain(synthesizeMirrorRow('hooks/real.ts', '2.0.0'));
  });

  test('keys are relative to the template scripts dir (recursive walk)', () => {
    const { span, cleanup } = build([], {
      'lib/deep/nested.ts': '// @version 0.9.1\nexport {};\n',
    });
    cleanup();
    expect(span).toContain(synthesizeMirrorRow('lib/deep/nested.ts', '0.9.1'));
  });

  test('a template-tree file WITH a root row is not double-registered (R1 wins, no synthesis)', () => {
    const line = row('audit.ts', 'L0+L1', '2.0.0');
    const { span, cleanup } = build([line], { 'audit.ts': '// @version 9.9.9\n' });
    cleanup();
    expect(span.split('\n').filter((l) => l.includes('`audit.ts`'))).toHaveLength(1);
    expect(span).toContain(line);
  });
});

describe('buildMirrorRegistrySpan — R4 (canonical ordering)', () => {
  test('R3 group is sorted and inserts before the first R1 row with a greater key', () => {
    // Root order: validators/types.ts is the first row greater than the
    // group's max key ('tests/deploy-readme-patch.test.ts').
    const r1 = [row('validators/types.ts', 'L0+L1'), row('audit.ts', 'L0+L1')];
    const { span, cleanup } = build(r1, {
      'handbook/b.ts': '// @version 1.0.0\n',
      'handbook/a.ts': '// @version 1.0.0\n',
      'tests/z.test.ts': '// @version 1.0.0\n',
    });
    cleanup();
    const lines = span.split('\n').filter((l) => l.startsWith('| `'));
    const keys = lines.map((l) => l.split('|')[1].trim().replace(/`/g, ''));
    // Sorted group block: handbook/a, handbook/b, tests/z — then validators/types.
    expect(keys).toEqual(['handbook/a.ts', 'handbook/b.ts', 'tests/z.test.ts', 'validators/types.ts', 'audit.ts']);
    expect(keys.indexOf('validators/types.ts')).toBe(keys.indexOf('tests/z.test.ts') + 1);
  });

  test('group with no greater R1 row appends at the end of the table', () => {
    const { span, cleanup } = build([row('aaa.ts', 'L0+L1')], {
      'zzz/last.ts': '// @version 1.0.0\n',
    });
    cleanup();
    const keys = span.split('\n').filter((l) => l.startsWith('| `')).map((l) => l.split('|')[1].trim());
    expect(keys[keys.length - 1]).toBe('`zzz/last.ts`');
  });
});

describe('buildMirrorRegistrySpan — R5/R18 (determinism, second-run byte-stability)', () => {
  test('identical inputs produce byte-identical output (build twice)', () => {
    const rootRows = [row('migrate-project.ts', 'L0'), row('audit.ts', 'L0+L1', '2.0.0', 'note. ')];
    const tree = { 'handbook/x.ts': '// @version 1.0.0\n' };
    const first = build(rootRows, tree);
    const second = build(rootRows, tree);
    expect(first.span).toBe(second.span);
    first.cleanup();
    second.cleanup();
  });

  test('splicing the span into a mirror and regenerating is a no-op (normalization converges)', () => {
    const rootRows = [row('audit.ts', 'L0+L1', '2.0.0'), row('legacy.ts', 'L0')];
    const tree = { 'handbook/x.ts': '// @version 1.0.0\n' };
    const dir = makeTemplateTree(tree);
    const generated = buildMirrorRegistrySpan(rootRegistry(rootRows), dir);
    // Simulate a stale mirror carrying the legacy L0 row ahead of the group.
    const staleMirror = ['# MIRROR', '', '## Registry', '', HEADER, SEPARATOR, row('legacy.ts', 'L0'), row('handbook/x.ts', 'L0', '1.0.0', ' '), '', '## Next'].join('\n');
    const span = extractRegistrySpan(staleMirror)!;
    expect(span).not.toBe(generated); // pending normalization IS drift
    // Splice (the CLI's write path): replace the span inside the mirror.
    const normalized = staleMirror.replace(span, generated);
    // A second generation pass over the normalized tree state is byte-stable.
    expect(extractRegistrySpan(normalized)).toBe(generated);
    expect(generated).toBe(buildMirrorRegistrySpan(rootRegistry(rootRows), dir));
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('extractRegistrySpan (R15 span definition)', () => {
  test('span = | script | header row through the last consecutive table row', () => {
    const content = ['# Title', '', '## Registry', '', HEADER, SEPARATOR, row('a.ts', 'L0+L1'), row('b.ts', 'L0'), '', '---', '', '## Next'].join('\n');
    const span = extractRegistrySpan(content)!;
    expect(span).toBe([HEADER, SEPARATOR, row('a.ts', 'L0+L1'), row('b.ts', 'L0')].join('\n'));
  });

  test('null when no | script | header row exists', () => {
    expect(extractRegistrySpan('# nothing here\n')).toBeNull();
  });

  // U-20261121-002: a Windows checkout smudges both files to CRLF. The
  // synthesized span is "\n"-joined, so raw \r in the extracted span made an
  // unchanged registry read as drift (measured before the fix: both-CRLF
  // reported unequal).
  test('CRLF content yields the same span as LF (EOL-insensitive)', () => {
    const lf = ['# Title', '', '## Registry', '', HEADER, SEPARATOR, row('a.ts', 'L0+L1'), row('b.ts', 'L0')].join('\n');
    const crlf = lf.replace(/\n/g, '\r\n');
    expect(extractRegistrySpan(crlf)).toBe(extractRegistrySpan(lf));
  });

  test('a CRLF root registry and a CRLF mirror report no drift', () => {
    const content = rootRegistry([row('a.ts', 'L0+L1'), row('b.ts', 'L0')]);
    const dir = makeTemplateTree({});
    try {
      const lfSpan = buildMirrorRegistrySpan(content, dir);
      const crlfSpan = buildMirrorRegistrySpan(content.replace(/\n/g, '\r\n'), dir);
      expect(crlfSpan).toBe(lfSpan);
      expect(extractRegistrySpan(crlfSpan.replace(/\n/g, '\r\n'))).toBe(extractRegistrySpan(lfSpan));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('live tree invariants (post-normalization)', () => {
  test('FM1: the caller environment does not redirect git away from fixture roots (adoption pin, FM2 N/A — no git spawns)', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gen-mirror-fm1-')));
    try {
      assertCallerEnvSafeForGitFixtures(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('the generator itself (L0-only) has no registry row in the mirror span (R2 proves itself)', () => {
    const mirror = readFileSync(join(import.meta.dir, '..', '..', 'templates', 'common', 'scripts', 'SCRIPTS.md'), 'utf-8');
    const span = extractRegistrySpan(mirror)!;
    const rowKeys = span.split('\n')
      .filter((l) => l.startsWith('| `'))
      .map((l) => l.split('|')[1].trim().replace(/`/g, ''));
    expect(rowKeys).not.toContain('generate-scripts-mirror.ts');
    expect(rowKeys).toHaveLength(218); // 2026-12-26 (design docs/designs/2026-12-26-project-disclaimer-delivery-design.md): +1 delivered sync-disclaimer.ts (imported by the delivered validate-templates.ts). // 2026-12-23 (design docs/designs/2026-12-23-co-newbiz-variant-template-design.md): +1 delivered lib row (lib/variant-delivery.ts — imported by the delivered upgrade-policy). // 2026-12-23 (design docs/designs/2026-12-23-variant-upgrade-tool-defects-design.md): +2 delivered lib rows (lib/source-files.ts, lib/template-hash.ts — imported by the delivered readiness validator). // 2026-12-19 (AI governance design docs/designs/2026-12-19-ai-governance-and-audit-design.md): +1 delivered lib row (lib/ai-governance.ts — schema-driven assessment validator; ai-governance-audit.ts is L0-only and stays out of the mirror span). // 2026-12-14 (context current-state rule, design docs/designs/2026-12-14-context-current-state-rule-design.md): +1 delivered helper row (helpers/context-current-state.ts — pure dated-history detector + footer parse/bump shared by validate-templates.ts CN-01 and the audit.ts fleet arm; L0+L1 delivery follows its importers). // 2026-12-11 (handbook skill 0.7.0): +2 L0+L1 rows (scripts/handbook/migrate-sidebar-drawer.ts, scripts/tests/handbook-mobile-drawer.test.ts). // 2026-12-09 (U-20261209-006 a): +1 delivered helper row (helpers/local-patch-coverage.ts — block-level LOCAL-PATCH coverage consumed by the delivered upgrade-project closure and the fleet report; L0+L1). // 2026-12-07 (T-20261207-006): +1 delivered lib row (lib/spec-record-gates.ts — pure detectors imported by the delivered audit.ts spec-check Checks 7/8 and by spec-hygiene-sweep.ts; IC-01 import-closure forces it into the delivered closure, L0+L1) // 2026-12-06 (spec docs/designs/2026-12-06-spoke-delegation-improvement-gate-design.md §8.4): +1 delivered delegate.ts (spoke-side delegation shim, L0+L1 — the single documented filing command) // 2026-12-06 (DEC-20261206-01, billing-wall fallback): +2 L0+L1 rows — merge-gate.ts (new verdict-only gate) and battery.ts (promoted L0 -> L0+L1 so the CI substitute ships to L1/L3) // 2026-12-05 (CodeQL sanitization fixes): +1 delivered helpers/sanitize-strings.ts (shared fixed-point HTML stripping + quoted-string escaper imported by the delivered agent-lifecycle-audit/readme-lifecycle-audit/lib-skills-used/skill-session-review/migrate-quality-gates and the handbook checks — IC-01 import-closure, delivery-riding precedent); T-20261202-018: +1 delivered helpers/memory-structure-fix.ts (--fix-structure engine, imported by the delivered verify-memory.ts v1.4.0, IC-01 closure — delivery-riding precedent); T-20261204-002: +1 delivered hooks/orca-model-gate.ts; T-20261203-009: +1 delivered lib/dev-sync-lock.ts; // 2026-11-30 (ADR-0109, spec docs/designs/2026-11-30-toolchain-version-ssot-design.md): +1 L0+L1 row (toolchain-check.ts — toolchain version SSOT guard, delivered byte-identical via templates/common/scripts) // 2026-11-28 (T-20261128-004, design docs/designs/2026-11-28-origin-l2-drift-design.md §3.1): +1 delivered lib row (lib/skill-frontmatter-merge.ts; the origin-L2 authority model pure helpers — compareVersions/mergeStaleFrontmatter/healSkillFile + WS-05a legalization, imported by sync-skills-to-l2.ts v2.0.0's heal apply lane; landed in the delivered scripts-lib closure via the wholesale scripts/lib propagation, row registered in both SCRIPTS.md spans per the delivery-riding R2 no-row-no-delivery contract; unit-pinned by tests/unit/skill-frontmatter-merge.test.ts) // 2026-11-28 (U-20261128-003/-005): +2 delivered lib rows (lib/extends-resolution.ts — the shared canonical extends resolver imported by sync-agent-mirrors/audit/upgrade-project; lib/worktree-prep.ts — the dev-sync step-3.94 self-provisioning helpers), both IC-01 import-closure delivered per ADR-0073 Amendment 4 // 2026-11-23 (T-20261123-008 intent, spec docs/designs/2026-11-23-fleet-graph-machinery-batch-design.md §3): +1 delivered lib row (lib/snapshot-freshness.ts; the pure assessment behind audit.ts v2.71.0's skill-graph snapshot freshness gate — imported by the delivered audit.ts, so IC-01 import-closure forces it into the delivered closure per ADR-0073 Amendment 4, spec-landing.ts precedent; unit-pinned by tests/unit/snapshot-freshness.test.ts) // 2026-11-22 (T-20261122-004 / U-20261122-010, spec docs/designs/2026-11-22-dev-sync-skill-graph-preconvergence-design.md): +1 delivered lib row (lib/audit-fail-hint.ts; the pure parser behind dev-sync.ts v1.53.0's step-3.9 failing-sub-check hint — imported by the delivered dev-sync.ts, so IC-01 import-closure forces it into the delivered closure per ADR-0073 Amendment 4, delivery-riding.ts/git-status.ts precedent; unit-pinned by tests/unit/audit-fail-hint.test.ts) // 2026-11-21 (handbook backport): +1 delivered row (handbook/check-generated-content.ts; ported from the Handbooks repo copy into the L1 handbook toolkit, unit-pinned by tests/unit/check-generated-content.test.ts) // 2026-11-20 (T-20261120-001, spec docs/designs/2026-11-20-adoption-gaps-batch-design.md): +1 delivered helpers row (helpers/adoption-provenance.ts; imported by the delivered upgrade-project.ts v1.113.0 residue arm — IC-01 import-closure, delivery-riding.ts precedent; unit-pinned by tests/unit/adoption-provenance.test.ts) // 2026-11-19 (T-20261119-005 residual + T-20261119-009, spec docs/designs/2026-11-19-delivery-riding-records-design.md): +1 delivered helpers row (helpers/delivery-riding.ts; imported by the delivered upgrade-project.ts v1.112.0 — the IC-01 import-closure gate forces the leaf pure-module into the delivered closure per ADR-0073 Amendment 4, skills-registry.ts precedent; unit-pinned by tests/unit/delivery-riding.test.ts) // 2026-11-18 (detection batch PR-C, T-20261118-001): +1 delivered row (detect-backport.ts; syncDetection gate detector published to L1 alongside the validate-templates.ts v1.86.0 shape check, spec docs/designs/2026-11-17-sync-auto-detection-design.md §5.7 P2) // 2026-11-18 (T-20261117-015): +1 delivered lib row (lib/spec-landing.ts; imported by the delivered dev-sync.ts v1.51.0 step-6.55 dangling-reference gate, IC-01 closure — workspace-hygiene.ts precedent) // 2026-11-12 (CA-3+AE-3): +1 delivered lib row (lib/country-scoped-agents.ts; imported by the delivered helpers/scaffold-markers.ts, IC-01 closure) // 2026-11-12 (U-20261112-005 PR-1): +1 delivered row (generate-skill-lifecycle-records.ts; imported by delivered validate-templates.ts) // 2026-11-12 (overwrite-protection PR-B): +1 delivered lib row (lib/template-vintage.ts; imported by upgrade-project.ts) // 2026-11-11 (T-20261110-012): +2 delivered lib rows (lib/post-delivery-verify.ts, lib/hermetic-test-roots.ts; imported by delivered upgrade-project.ts/audit.ts) // 2026-11-09 (spec docs/designs/2026-11-09-repo-integrity-mode1-detector-design.md §7/§9, T-20261109-002): row count UNCHANGED — version-only bumps to three EXISTING delivered rows (lib/repo-integrity.ts v1.0.0 → v1.1.0 corruption-mode-1 rogue-commit detector + worktree-scope snapshot; dev-sync.ts v1.45.0 → v1.46.0 step 4.88 second arm; hooks/pre-push.ts v1.8.1 → v1.9.0 pushed-range rogue scan); no new registry row, delivered copies regenerate through the mirror sync (propagate-to-templates + generate-scripts-mirror) // 2026-11-09 (spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md §11): +1 lib/repo-integrity.ts delivered to L1 (repository-config integrity guard — snapshotRepoConfig/diffRepoConfig/assertWorkTreeHealthy; imported by the delivered dev-sync.ts v1.45.0 and the delivered hooks/pre-push.ts v1.8.0, so the IC-01 import-closure gate forces the leaf pure-module into the delivered closure per ADR-0073 Amendment 4 — git-env.ts/workspace-hygiene.ts precedent; every git spawn inside it runs under gitCleanEnv(), and it carries no L0-only dependency; unit-pinned by tests/unit/repo-integrity.test.ts) // 2026-11-09 (rogue-commit incident): +1 lib/git-env.ts delivered to L1 (git repo-redirection env sanitizer — gitCleanEnv()/gitEnvUnset()/GIT_REDIRECT_ENV_KEYS; imported by the delivered hooks/pre-push.ts and the delivered dev-sync.ts / generate-version-manifest.ts / lib/git-aware-scan.ts, so the IC-01 import-closure gate forces the leaf pure-module into the delivered closure per ADR-0073 Amendment 4 — git-status.ts precedent; single derivation so every test spawn and every git exec share one key list; unit-pinned via tests/unit/upgrade-decision-log.test.ts's GIT_DIR probe) // (spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md §5.1): +1 lib/workspace-hygiene.ts delivered to L1 (fixture-root hygiene classifier — classifyWorkspaceHygieneResidue/formatHygieneResidueReport; imported by the delivered dev-sync v1.44.0 step 6.4 hygiene residue gate, so the IC-01 import-closure gate forces the leaf pure-module into the delivered closure per ADR-0073 Amendment 4 — git-status.ts precedent; L1 delivery follows its importer dev-sync.ts — byte-identical mirror; self-contained pure string classifier, unit-pinned by tests/unit/workspace-hygiene.test.ts; its other caller scripts/check-workspace-hygiene.ts stays L0-only per design §9) // (design docs/designs/2026-11-08-trail-fleet-standard-design.md §5.4, DEC-20261108-01 R1/R3, T-20261108-001): +1 lib/trail-block-parity.ts delivered to L1 (TB-01 primitives — extractTrailBlock/countTrailBlocks/compareTrailBlock for the tool-owned AGENTS.md trail marker block; imported by validate-templates.ts v1.75.0's trail-block-parity arm, so the IC-01 import-closure gate forces the leaf pure-module into the delivered closure per ADR-0073 Amendment 4; unit-pinned by tests/unit/validate-trail-block-parity.test.ts) // (+1 scripts/external-deps.ts, external-deps standard §5.3 — project CLI delivered L0+L1 byte-identical) // (spec docs/designs/2026-11-07-fleet-membership-ssot-design.md, DEC-20261107-01 condition 7): +1 lib/fleet.ts delivered to L1 (fleet membership SSOT pure helper — loadFleetRegistry/fleetExclusions/isFleetMember/listFleetProjects/isFleetProjectPath; imported by the L0+L1 audit.ts A6, validate-templates.ts A8, evidence-backport-scan.ts A3, so the IC-01 import-closure gate forces the leaf pure-module into the delivered closure per ADR-0073 Amendment 4; design §11's "never delivered" rule amended FOR THE HELPER ONLY — the registry docs/fleet-membership.json stays strictly L0-only and a delivered copy reads the PROJECT's own registry, absent → zero exclusions → historical behavior; unit-pinned by tests/unit/fleet-membership.test.ts + tests/unit/fleet-iteration-routing.test.ts delivery-deviation pin) // (spec docs/designs/2026-11-07-external-deps-machinery-design.md): +1 lib/external-deps.ts delivered to L1 (shared external-dependency machinery — manifest parse/validate, git argv-array install/refresh, D3 update core, D5 gitignore coverage, D4 vendoring-guard detection; imported by new-project.ts §7.9 and upgrade-project.ts's EXTERNAL DEPS pass; unit-pinned by tests/unit/external-deps.test.ts) // T-20261104-001: +1 helpers/memory-union-verify.ts delivered to L1 (pure memory session-block union-verify core — verifyUnion/verifyWellFormed/parseBlocks + thin git plumbing with the two-tier activation cutoff; consumed by dev-sync v1.40.0 step 3.88 (BLOCKING, two-tier rollout); L1 delivery follows its importer dev-sync.ts — byte-identical mirror; self-contained (node:fs + git subprocess only), so the check is fully armed in delivered trees; unit-pinned by tests/unit/memory-union-verify.test.ts) // T-20261104-004 item 3: +1 helpers/ticket-drift.ts delivered to L1 (pure referenced-id drift check consumed by dev-sync v1.39.0 step 3.87 (BLOCKING) and the ticket.ts v1.15.0 doctor diagnostic arm; L1 delivery follows its importer dev-sync.ts — byte-identical mirror; the L0-only store dependency is loaded through a guarded dynamic import so the delivered tree degrades the check to a documented no-op instead of dangling (unit-pinned by tests/unit/ticket-drift.test.ts)) // T-20261104-004 item 1: +1 hooks/delete-guard.ts delivered to L1 (v1.1.0 L1 promotion — the gemini-settings propagation SSOT mirrored the root .gemini BeforeTool wiring into templates/common/.gemini on every sync, so the delivered wiring needed its hook file; design docs/designs/2026-11-04-project-loss-hardening-design.md §6 had deferred the mirror to Phase 2 and did not account for the propagation contract — deviation flagged for PM review; unit-pinned by tests/unit/delete-guard.test.ts) U-20261104-003: +1 helpers/agent-mechanical-date-bump.ts delivered to L1 (pure decision core of dev-sync v1.38.0 step 4.87 — mechanical frontmatter rewrite detection + last_updated re-stamp; L1 delivery follows its importer dev-sync.ts; unit-pinned by tests/unit/agent-mechanical-date-bump.test.ts) U-20261104-001: +1 helpers/audit-hook-sweep.ts delivered to L1 (audit.ts §28 sweep core extracted verbatim so the sweep is unit-testable; L1 delivery follows its importer audit.ts v2.62.0; unit-pinned by tests/unit/audit-hook-sweep.test.ts) 2026-12-04 (Orca tier dispatch design, PR-1): +2 L0+L1 rows (orca-dispatch.ts, lib/orca-dispatch-lib.ts).
// T-20261103-004: +1 lib/git-aware-scan.ts delivered to L1 (git-aware discovery helpers for committed-projection scripts — trackedFilesUnder/isTrackedRel/checkoutBranch/isTransientCheckoutBranch/filterTransientCheckouts; imported by generate-skill-graph.ts v2.0.1 L1 mirror and skill-graph-fleet-report.ts v2.3.0) // 2026-11-01 (design docs/designs/2026-11-01-hub-consolidation-design.md Phase 1): +1 helpers/hub-topology.ts delivered to L1 (pure hub_topology registry helpers — semver, shape validation, duplicate derivation, the three FAIL legs — shared by validate-templates.ts v1.70.0 hub legs, audit.ts v2.61.0 hub-resolve, and hub-promotion.ts v1.0.0; unit-pinned by tests/unit/hub-topology-legs.test.ts) // U-20261031-008 (spec docs/designs/2026-10-31-template-security-hardening-design.md): +1 lib/hook-dedupe.ts delivered to L1 (hook-entry dedupe + drift analysis for .claude/settings.json; consumed by upgrade-project v1.86.0's JSON_MERGE pass and lifecycle-sync-audit v1.20.0 Check I, pure + unit-pinned by tests/unit/hook-dedupe.test.ts) // U-20261029-004 (spec docs/designs/2026-10-31-variant-generators-design.md): +1 lib/generator-manifest.ts delivered to L1 (loader + runner for project-authored scripts/<variant>/generators.json manifests; consumed by dev-sync v1.37.0 step 3.86 declared-generator pre-convergence and the validate-templates v1.66.0 additive arm, pure parse + fs-bound loader, unit-pinned by tests/unit/generator-manifest.test.ts) // T-20261031-003 (spec docs/designs/2026-10-31-changelog-normalize-design.md): +1 changelog-normalize.ts delivered to L1 (the step-3b gate-carried migration healer; consumed by dev-sync v1.36.0 fail-then-heal, pure + unit-pinned by tests/unit/changelog-normalize.test.ts) // T-20261029-005 (spec docs/designs/2026-10-29-route-audit-scan-fleet-design.md): +1 route-audit-scan.ts delivered to L1 (fleet-general write-route audit tripwire generalized from co-newbiz PR #742 FR-SEC-07; scripts domain, registry rows in both SCRIPTS.md spans) // 2026-10-29-delivery-bookkeeping PR3 (U-20261028-013): +1 helpers/changelog-duplicates.ts delivered to L1 (dev-sync step 3b CHANGELOG structural-duplicate gate detection, pure + unit-pinned; spec docs/designs/2026-10-29-delivery-bookkeeping-engine-design.md §3.A4) // T-20261029-002: +1 helpers/spec-header-consistency.ts delivered to L1 (audit.ts v2.59.0 spec-check Check 6 registry-vs-design-header status parsing; L0+L1 delivery follows its importer audit.ts) // spec 2026-10-28-platform-agent-mirror (DEC-20261028-06): +1 sync-agent-mirrors.ts delivered to L1 (the agent-mirror generator + blocking parity gate; consumed by audit.ts spawn-if-exists arm and dev-sync step 4.61) // U-20261027-005: +1 helpers/theme-token-policy.ts delivered to L1 (DESIGN-R2 theme-invariance classification shared by compile-tokens v1.3.0 + design-lint v2.3.0, both L0+L1 importers) // T-20261027-009: +1 helpers/pre-commit-script-gate.ts delivered to L1 (pre-commit check 6 merge gate; L0+L1 delivery follows its importer hooks/pre-commit.ts) // U-20261026-006: +1 helpers/design-lint-roots.ts delivered to L1 (audit.ts v2.56.0 design-lint scan-root fallback helper); U-20261026-002: +1 helpers/variant-context.ts delivered to L1; ADR-0073 am4 (l1-import-closure): -1 templates/common/scripts/upgrade-project.ts L1 copy removed (imported L0-only helpers), +1 lib/platform-skeleton-merge.ts delivered to L1 (the L1 upgrade-project's extracted skeleton-merge module) // post-normalization invariant: rows == template .ts files (pm-gate wave: +1 hooks/pm-dispatch-gate.ts delivered to L0+L1; T-20260930-026: +1 lib/ci-workflow-merge.ts delivered to L1; W5 follow-up: +6 delivered helpers, -1 generate-variant demoted to L0; ADR-0091 c77e74db: +1 regenerate-agents-md.ts delivered to L1 — this pin lagging the delivery is what tripped CI as T-20260926-011; T-20261001-018: +1 validate-surface-registry.ts delivered to L1; T-20261002-001: +1 lib/self-managed-tools.ts delivered to L1; spec 2026-10-02-pm-role-bootstrap-design: +1 hooks/pm-role-bootstrap.ts delivered to L0+L1; T-20261003-011: +1 dependency-audit.ts delivered to L1; spec 2026-10-07-registry-provenance-normalization-design: +1 normalize-registry-provenance.ts delivered to L1; spec 2026-10-08-skill-graph-v2-scoped-identity-design: +3 lib/skill-graph-compat.ts, lib/skills-used.ts, helpers/version-bump.ts delivered to L1; T-20261009-002: +1 lib/package-merge.ts delivered to L1; U-20261008-001: +1 helpers/commit-message.ts delivered to L1; T-20261011-014: +1 helpers/ignored-tooling.ts delivered to L1; same landing backfills +1 lifecycle-sync-audit.ts (the eight-platform wave added its L1 mirror without a registry row); T-20261011-015: +1 lib/model-literal-patterns.ts delivered to L1 (Check MM shared pattern set); T-20261012-001/006 (U-20261012-001): +4 helpers/local-patch-scan.ts, helpers/substitute-placeholders.ts, lib/env-sample.ts, lib/managed-block-merge.ts delivered to L1 as upgrade-project import dependencies; spec 2026-10-18-codex-user-prompt-gate-design: +1 hooks/codex-user-prompt-gate.ts delivered to L0+L1
  });
});
