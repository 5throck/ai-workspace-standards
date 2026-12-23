/**
 * Proof that upgrade claims do not change for any existing template (design
 * 2026-12-23-co-newbiz-variant-template-design §4.3, V1).
 *
 * tests/fixtures/variant-claim-snapshot.json was recorded from the resolver as it
 * was BEFORE variant-scoped delivery classes existed. A directory whose files all
 * carry one claim is recorded once ("dir/"), so a new template file under it
 * needs no regeneration. An intentional claim change does:
 *   UPDATE_CLAIM_SNAPSHOT=1 bun test tests/unit/variant-claim-snapshot.test.ts
 *
 * A template that the snapshot does not name (a later variant) is not compared.
 *
 * @version 1.0.0
 */
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';

import { resolveClaim } from '../../scripts/lib/upgrade-policy.ts';

const root = resolve(import.meta.dir, '..', '..');
const templates = join(root, 'templates');
const snapshotPath = join(root, 'tests', 'fixtures', 'variant-claim-snapshot.json');

/** Section name of the files every variant receives from templates/common. */
const COMMON = 'common';

function walk(dir: string, rel = ''): string[] {
  return readdirSync(join(dir, rel), { withFileTypes: true }).flatMap((e) => {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === '.DS_Store') return [];
    const child = rel ? `${rel}/${e.name}` : e.name;
    return e.isDirectory() ? walk(dir, child) : [child];
  });
}

const claimOf = (rel: string, variant: string): string => {
  const { policy, pass } = resolveClaim(rel, variant);
  return `${policy}|${pass}`;
};

/** Collapse uniform directories. The root is never collapsed. */
function collapse(entries: Array<[string, string]>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  const dirs = new Map<string, Array<[string, string]>>();
  for (const [rel, claim] of entries) {
    const rest = rel.slice(prefix.length);
    const slash = rest.indexOf('/');
    if (slash === -1) out[rel] = claim;
    else {
      const dir = `${prefix}${rest.slice(0, slash + 1)}`;
      if (!dirs.has(dir)) dirs.set(dir, []);
      dirs.get(dir)!.push([rel, claim]);
    }
  }
  for (const [dir, children] of dirs) {
    const claims = new Set(children.map(([, c]) => c));
    if (claims.size === 1) out[dir] = children[0]![1];
    else Object.assign(out, collapse(children, dir));
  }
  return out;
}

/** The recorded claim of a path: the exact file row, else the nearest directory row. */
function recorded(section: Record<string, string>, rel: string): string | undefined {
  if (section[rel] !== undefined) return section[rel];
  const parts = rel.split('/');
  for (let i = parts.length - 1; i > 0; i--) {
    const hit = section[`${parts.slice(0, i).join('/')}/`];
    if (hit !== undefined) return hit;
  }
  return undefined;
}

const variants = readdirSync(templates, { withFileTypes: true })
  .filter((e) => e.isDirectory() && e.name.startsWith('co-'))
  .map((e) => e.name)
  .sort();

/** Paths each section covers, each with the claim the current resolver gives. */
function currentEntries(section: string, variant: string): Array<[string, string]> {
  const dir = join(templates, section);
  return walk(dir)
    .sort()
    .map((rel) => [rel, claimOf(rel, variant)]);
}

if (process.env.UPDATE_CLAIM_SNAPSHOT === '1') {
  const snapshot: Record<string, Record<string, string>> = {
    [COMMON]: collapse(currentEntries(COMMON, '')),
  };
  for (const v of variants) {
    snapshot[v] = collapse(currentEntries(v, v));
    // The one claim that depends on the variant name for a common-shaped path.
    snapshot[v][`docs/${v}.context.md`] = claimOf(`docs/${v}.context.md`, v);
  }
  mkdirSync(dirname(snapshotPath), { recursive: true });
  writeFileSync(snapshotPath, `${JSON.stringify(snapshot, null, 1)}\n`);
}

const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8')) as Record<string, Record<string, string>>;

describe('claims of existing templates are unchanged (V1)', () => {
  test('the snapshot covers the existing templates', () => {
    const covered = Object.keys(snapshot).filter((k) => k !== COMMON);
    expect(covered.length).toBeGreaterThanOrEqual(16);
    for (const v of covered) expect(existsSync(join(templates, v)), v).toBe(true);
  });

  for (const variant of Object.keys(snapshot).filter((k) => k !== COMMON)) {
    test(`${variant}: own and common files resolve as recorded`, () => {
      const changed: string[] = [];
      let compared = 0;
      const check = (section: string, rel: string, now: string): void => {
        // docs/<variant>.context.md is the one variant-dependent row.
        const expected = rel === `docs/${variant}.context.md` ? snapshot[variant]![rel] : recorded(snapshot[section]!, rel);
        if (expected === undefined) return; // added after the snapshot
        compared++;
        if (expected !== now) changed.push(`${rel}: ${expected} -> ${now}`);
      };
      for (const [rel, now] of currentEntries(variant, variant)) check(variant, rel, now);
      for (const [rel, now] of currentEntries(COMMON, variant)) check(COMMON, rel, now);
      expect(changed).toEqual([]);
      expect(compared).toBeGreaterThan(500);
    });
  }
});
