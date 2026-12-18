/**
 * AC-18 (design docs/designs/2026-12-13-co-security-artex-template-seed-design.md §5.4):
 * the scaffold's post-install success line prints the recorded `digest` for an image
 * entry — never "<unknown commit>" — while a git result still reports its (truncated)
 * `commit`.
 *
 * new-project.ts is a top-level imperative script (no import guard — it cannot be
 * imported), so the report ref formatting lives in the shared lib
 * (scripts/lib/external-deps.ts formatInstalledRef) next to FetchDepResult, and the
 * wiring is pinned by a source-level assertion (same convention as the
 * upgrade-policy drift guard / the variant-asset-claim-collision SKIP_SET parse).
 *
 * @version 1.0.0
 */
import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { formatInstalledRef } from '../../scripts/lib/external-deps.ts';

const workspaceRoot = resolve(import.meta.dir, '..', '..');
const DIGEST = 'sha256:' + 'a'.repeat(64);
const COMMIT = 'ed319aafd559e41cf7980ef70ab84ec24f68c059';

describe('new-project external-deps report line (AC-18: image entries print their digest)', () => {
  test('an image result reports its recorded digest, never "<unknown commit>"', () => {
    const ref = formatInstalledRef({ digest: DIGEST });
    expect(ref).toBe(DIGEST);
    expect(ref).not.toContain('<unknown commit>');
  });

  test('a git result still reports its commit, truncated to 12 chars', () => {
    expect(formatInstalledRef({ commit: COMMIT })).toBe(COMMIT.slice(0, 12));
  });

  test('digest wins when both are somehow present (image result with a stale commit field)', () => {
    expect(formatInstalledRef({ commit: COMMIT, digest: DIGEST })).toBe(DIGEST);
  });

  test('neither field → the honest fallback stays "<unknown commit>" (failed/unknown shape)', () => {
    expect(formatInstalledRef({})).toBe('<unknown commit>');
  });

  test('wiring pin: the scaffold report line calls formatInstalledRef (the script cannot be imported)', () => {
    const src = readFileSync(join(workspaceRoot, 'scripts', 'new-project.ts'), 'utf8');
    expect(src).toContain('formatInstalledRef(dep)');
    // The old raw expression must be gone, or an image install would print
    // "<unknown commit>" again while its digest is written correctly.
    expect(src).not.toContain('dep.commit?.slice(0, 12) ?? "<unknown commit>"');
    expect(src).toContain('import { fetchProjectExternalDeps, formatInstalledRef }');
  });
});
