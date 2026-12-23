/**
 * Variant-scoped delivery classes and the temporary template-source role (design
 * 2026-12-23-co-newbiz-variant-template-design §4, §9). The shipped table is data;
 * these tests inject their own.
 *
 * @version 1.1.0
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, describe, expect, test } from 'bun:test';

import { removeTemplateOnlyFiles } from '../../scripts/helpers/scaffold-markers.ts';
import {
  claimAllowsScriptDelivery,
  deliveryClassFor,
  isScaffoldOnly,
  isScaffoldOnlyDir,
  isTemplateSourceProject,
  resolveClaim,
} from '../../scripts/lib/upgrade-policy.ts';
import { commonDelivered, parseExportManifest, selectFiles } from '../../scripts/lib/variant-export.ts';
import { VARIANT_DELIVERY, type VariantDeliveryTable } from '../../scripts/lib/variant-delivery.ts';

const table: VariantDeliveryTable = {
  'co-fixture': {
    'app/': 'scaffold-only',
    'docs/adr/': 'scaffold-only',
    'docker-compose.yml': 'scaffold-only',
    'industry-profiles/': 'add-if-missing',
    'scripts/co-fixture/': 'scaffold-only',
    'scripts/co-fixture/shared.ts': 'upgrade-managed',
  },
};

const tmpDirs: string[] = [];
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

describe('delivery classes', () => {
  test('the most specific entry wins, and a path without an entry has none', () => {
    expect(deliveryClassFor('scripts/co-fixture/run.ts', 'co-fixture', table)).toBe('scaffold-only');
    expect(deliveryClassFor('scripts/co-fixture/shared.ts', 'co-fixture', table)).toBe('upgrade-managed');
    expect(deliveryClassFor('app\\web\\page.tsx', 'co-fixture', table)).toBe('scaffold-only');
    expect(deliveryClassFor('apps/web/page.tsx', 'co-fixture', table)).toBeNull();
    expect(deliveryClassFor('app/web/page.tsx', 'co-other', table)).toBeNull();
    expect(deliveryClassFor('app/web/page.tsx', '', table)).toBeNull();
  });

  test('claims: scaffold-only and add-if-missing replace the general rules', () => {
    expect(resolveClaim('app/x.ts', 'co-fixture', table)).toEqual({
      policy: 'PROJECT_STATE',
      pass: '(project-owned application)',
    });
    expect(resolveClaim('industry-profiles/a.yaml', 'co-fixture', table)).toEqual({
      policy: 'ADD_IF_MISSING',
      pass: 'TEMPLATE TREE SYNC',
    });
    expect(resolveClaim('scripts/co-fixture/shared.ts', 'co-fixture', table)).toEqual(
      resolveClaim('scripts/co-fixture/shared.ts', 'co-fixture', {}),
    );
  });

  test('another variant keeps its claim for the same folder name', () => {
    expect(resolveClaim('app/x.ts', 'co-other', table)).toEqual(resolveClaim('app/x.ts', 'co-other', {}));
  });

  test('script lanes never deliver scaffold-only or add-if-missing paths', () => {
    expect(claimAllowsScriptDelivery('scripts/co-fixture/run.ts', 'co-fixture', table)).toBe(false);
    expect(claimAllowsScriptDelivery('industry-profiles/build.ts', 'co-fixture', table)).toBe(false);
    expect(claimAllowsScriptDelivery('scripts/co-fixture/shared.ts', 'co-fixture', table)).toBe(true);
  });

  test('a whole directory is scaffold-only only when nothing inside says otherwise', () => {
    expect(isScaffoldOnlyDir('app', 'co-fixture', table)).toBe(true);
    expect(isScaffoldOnlyDir('app/web', 'co-fixture', table)).toBe(true);
    expect(isScaffoldOnlyDir('scripts/co-fixture', 'co-fixture', table)).toBe(false);
    expect(isScaffoldOnlyDir('python', 'co-fixture', table)).toBe(false);
    expect(isScaffoldOnly('docker-compose.yml', 'co-fixture', table)).toBe(true);
  });
});

describe('new-project §2.6b', () => {
  function project(files: string[]): string {
    const dir = mkdtempSync(join(tmpdir(), 'scaffold-markers-adr-'));
    tmpDirs.push(dir);
    for (const rel of files) {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), 'x\n');
    }
    return dir;
  }

  test('a variant without entries loses the whole directory, as before', () => {
    const dir = project(['docs/adr/0001-a.md', 'docs/adr/sub/0002-b.md']);
    expect(removeTemplateOnlyFiles(dir, 'docs/adr', 'co-other', table)).toBe(0);
    expect(existsSync(join(dir, 'docs/adr'))).toBe(false);
  });

  test('a declared file survives', () => {
    const dir = project(['docs/adr/README.md']);
    expect(removeTemplateOnlyFiles(dir, 'docs/adr', 'co-fixture', table)).toBe(1);
    expect(existsSync(join(dir, 'docs/adr/README.md'))).toBe(true);
  });
});

describe('template source role (temporary build-time state)', () => {
  test('applies only while the field is present and the project names the variant', () => {
    expect(isTemplateSourceProject({ name: 'co-fixture', template_role: 'source' }, 'co-fixture')).toBe(true);
    // Finished: the source removed the field and is an ordinary target again.
    expect(isTemplateSourceProject({ name: 'co-fixture' }, 'co-fixture')).toBe(false);
    expect(isTemplateSourceProject({ name: 'co-other', template_role: 'source' }, 'co-fixture')).toBe(false);
    expect(isTemplateSourceProject(null, 'co-fixture')).toBe(false);
  });

  test('the schema allows one value and no template carries the field', () => {
    const root = resolve(import.meta.dir, '..', '..');
    const schema = JSON.parse(readFileSync(join(root, 'docs', 'templates', 'variant.schema.json'), 'utf8'));
    expect(schema.properties.template_role.enum).toEqual(['source']);
  });
});

describe('shipped delivery table and export manifests', () => {
  const root = resolve(import.meta.dir, '..', '..');
  const dir = join(root, 'docs', 'templates', 'exports');
  const manifests = readdirSync(dir)
    .filter((name) => name.endsWith('.export.json'))
    .map((name) => parseExportManifest(readFileSync(join(dir, name), 'utf8')));

  test('every delivery key is a forward-slash relative path', () => {
    for (const entries of Object.values(VARIANT_DELIVERY))
      for (const key of Object.keys(entries)) expect(key).toMatch(/^(?!\.?\/)[^\\*]+$/);
  });

  test('no entry withholds a templates/common file that a scaffold keeps', () => {
    const common = [...commonDelivered(root).keys()].filter((rel) => !rel.startsWith('docs/adr/'));
    for (const variant of Object.keys(VARIANT_DELIVERY))
      expect(common.filter((rel) => isScaffoldOnly(rel, variant))).toEqual([]);
  });

  test('a manifest is for a variant with delivery classes and never takes a database or environment file', () => {
    for (const manifest of manifests) {
      expect(Object.keys(VARIANT_DELIVERY)).toContain(manifest.variant);
      const tree = ['.env', 'db/data/app.sqlite', 'key.pem'].map((path) => ({ mode: '100644', oid: '', path }));
      expect(selectFiles(tree, manifest, root).included).toEqual([]);
    }
  });

  test('co-newbiz: the four seed records and the diverging root files are exported', () => {
    const manifest = manifests.find((m) => m.variant === 'co-newbiz')!;
    const paths = [
      ...['market-thresholds', 'technical-execution-thresholds', 'risk-thresholds', '2026-08-24-class-c-decisions'].map(
        (name) => `docs/decisions/${name}.md`,
      ),
      '.env.sample',
      'package.json',
      'bun.lock',
      'external-deps.json',
    ];
    const tree = paths.map((path) => ({ mode: '100644', oid: '', path }));
    expect(selectFiles(tree, manifest, root).included.map((e) => e.path)).toEqual(paths);
  });

  const coNewbiz = () => manifests.find((m) => m.variant === 'co-newbiz')!;
  const select = (paths: string[]) =>
    selectFiles(
      paths.map((path) => ({ mode: '100644', oid: '', path })),
      coNewbiz(),
      root,
    );

  test('co-newbiz: one-off records stay out, and only named parts of db/ are taken', () => {
    const out = [
      'app/web-next/public/mockups/bms-v2.html',
      'scripts/co-newbiz/backfill-hyd-brk-report.ts',
      'scripts/co-newbiz/seed-hydraulic-breaker-matrix.ts',
      'scripts/co-newbiz/register-hydraulic-breaker-assumptions.ts',
      'scripts/co-newbiz/fix-construction-machinery-link.ts',
      'docs/security/2026-11-11-admin-account-review.md',
    ];
    expect(select(out)).toEqual({ included: [], uncovered: [], refused: [] });
    const db = ['client.ts', 'migrate.ts', 'lib/a.ts', 'repositories/a.ts', 'migrations/1.sql', 'data/base-rates/a.json'];
    expect(select(db.map((p) => `db/${p}`)).included).toHaveLength(db.length);
    expect(select(['db/data/new-dump.json', 'db/seed.sql']).uncovered).toHaveLength(2);
  });

  test('co-newbiz: deployment host and label shapes are identifiers, example ones are not', () => {
    const patterns = coNewbiz().identifierPatterns!.map((p) => new RegExp(p.pattern, p.flags));
    const hit = (text: string) => patterns.some((p) => p.test(text));
    for (const text of ['https://newbiz.corp-x.org/a', 'org.corp-x.co-newbiz.prod.tick', '`org.corp-x.${SLUG}`'])
      expect(hit(text), text).toBe(true);
    for (const text of ['newbiz.example.org', 'dev-newbiz.example.org', 'org.example.co-newbiz', 'co-newbiz.context.md'])
      expect(hit(text), text).toBe(false);
  });

  test('co-newbiz: every exception is pinned to line content', () => {
    for (const exception of coNewbiz().exceptions ?? []) expect(exception.lines?.length, exception.path).toBeGreaterThan(0);
  });

  test('co-newbiz: translations the app embeds are scaffold-only, their common originals are not', () => {
    for (const rel of ['docs/phase-definitions_ja.md', 'docs/phase-definitions_ko.md', 'docs/standards/llm-interaction-standard_ja.md'])
      expect(isScaffoldOnly(rel, 'co-newbiz'), rel).toBe(true);
    for (const rel of ['docs/phase-definitions.md', 'docs/standards/llm-interaction-standard.md', 'docs/countries/KR.md'])
      expect(isScaffoldOnly(rel, 'co-newbiz'), rel).toBe(false);
  });
});
