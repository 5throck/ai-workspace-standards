/**
 * The variant conversion docs use the real CLI and never advise copying a project
 * or template recursively; the model sweep tolerates a missing template spec
 * (design 2026-12-23-variant-upgrade-tool-defects §13/§15).
 *
 * @version 1.0.0
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';

import { OPTIONAL_SURFACES, SURFACES } from '../../scripts/sync-model-registry.ts';

const root = resolve(import.meta.dir, '..', '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

describe('variant conversion docs', () => {
  test('no recursive-copy advice', () => {
    for (const rel of ['skills/promote-variant/SKILL.md', 'skills/project-to-variant/SKILL.md', 'scripts/project-to-variant.ts']) {
      expect(read(rel), rel).not.toMatch(/\bcp -r\b/);
    }
  });

  test('pipeline flags use the --key=value form it parses', () => {
    expect(read('skills/project-to-variant/SKILL.md')).not.toMatch(/--(l3-path|name|type|description) [<"A-Za-z]/);
  });

  test('create-variant examples pass a registered --domain', () => {
    const domains = [...read('skills/create-variant/SKILL.md').matchAll(/create-l3-scaffold\.ts \S+ --domain ([a-z-]+)/g)];
    expect(domains.length).toBeGreaterThan(0);
    for (const [, domain] of domains) {
      expect('security development design consulting collaboration lecture game abap-development safety learning utility'.split(' ')).toContain(domain);
    }
  });
});

describe('model registry sweep', () => {
  test('the co-game design spec is optional', () => {
    const spec = 'templates/co-game/docs/designs/specs/2026-06-26-pacman-agent-team-design.md';
    expect(SURFACES).not.toContain(spec);
    expect(OPTIONAL_SURFACES).toContain(spec);
  });
});
