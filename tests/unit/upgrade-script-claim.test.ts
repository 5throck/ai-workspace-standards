/**
 * The script delivery lanes consult resolveClaim, and that changes nothing today:
 * every script any template carries is still deliverable (design
 * 2026-12-23-variant-upgrade-tool-defects §14).
 *
 * @version 1.0.0
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';

import { claimAllowsScriptDelivery } from '../../scripts/lib/upgrade-policy.ts';
import { VARIANT_DELIVERY } from '../../scripts/lib/variant-delivery.ts';

const root = resolve(import.meta.dir, '..', '..');
const templates = join(root, 'templates');

function walk(dir: string, rel = ''): string[] {
  return readdirSync(join(dir, rel), { withFileTypes: true }).flatMap((e) => {
    if (e.name === 'node_modules') return [];
    const child = rel ? `${rel}/${e.name}` : e.name;
    return e.isDirectory() ? walk(dir, child) : [child];
  });
}

describe('script lanes consult resolveClaim', () => {
  test('every template script is still allowed', () => {
    let count = 0;
    for (const variant of readdirSync(templates)) {
      const scripts = join(templates, variant, 'scripts');
      if (!statSync(join(templates, variant)).isDirectory()) continue;
      let files: string[] = [];
      try {
        files = walk(scripts);
      } catch {
        continue; // variant without scripts
      }
      // What the lanes walk: .ts/.py everywhere, plus .mjs/.json under scripts/<variant>/.
      for (const rel of files.filter((f) => /\.(ts|py)$/.test(f) || (f.startsWith(`${variant}/`) && /\.(mjs|json)$/.test(f)))) {
        // A variant's declared scaffold-only scripts are withheld on purpose.
        const path = `scripts/${rel}`;
        const declared = Object.entries(VARIANT_DELIVERY[variant] ?? {}).some(
          ([key, cls]) => cls === 'scaffold-only' && (path === key || path.startsWith(key.endsWith('/') ? key : `${key}/`)),
        );
        if (declared) continue;
        expect(claimAllowsScriptDelivery(`scripts/${rel}`, variant), `${variant}: ${rel}`).toBe(true);
        count++;
      }
    }
    expect(count).toBeGreaterThan(100);
  });

  test('the engine calls the predicate in all three script lanes', () => {
    const engine = readFileSync(join(root, 'scripts', 'upgrade-project.ts'), 'utf8');
    expect(engine.match(/if \(!claimAllowsScriptDelivery\(/g)?.length).toBe(3);
  });
});
