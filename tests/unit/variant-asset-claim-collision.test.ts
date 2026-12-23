/**
 * Fleet static guard for the VARIANT ASSET DIRS claim routing (T-20260924-011,
 * spec docs/designs/2026-09-25-codex-merge-claim-routing-design.md D4 row 6).
 *
 * The VARIANT ASSET DIRS pass (scripts/upgrade-project.ts) walks every top-level
 * template directory outside VARIANT_ASSET_DIR_SKIP and — since upgrade-project
 * v1.48.0 — delivers only files whose resolveClaim pass is the VARIANT ASSET
 * DIRS pass. This guard re-proves the fleet invariant at test time: for ALL
 * variants, every file the walk can visit resolves to either
 *  - VARIANT ASSET DIRS (delivered here, generic asset), or
 *  - PROCEDURES (exactly the procedures/** rels — owned by the dedicated
 *    PROCEDURES pass, add-if-missing per entry).
 *
 * Any future template directory whose name resolves to a foreign claim
 * (ADD_IF_MISSING / TEMPLATE_ONLY / MERGE / …) fails here BEFORE the pass can
 * ever mis-deliver it — the durable form of the "variant assets can never
 * clobber a foreign claim" invariant (design D2/D6).
 *
 * @version 1.1.0 — counts and profile owners derived from data (delivery classes)
 */
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, test, expect } from 'bun:test';
import { deliveryClassFor, resolveClaim, VARIANT_ASSET_DIRS_PASS } from '../../scripts/lib/upgrade-policy.ts';

const workspaceRoot = resolve(import.meta.dir, '..', '..');
const templatesDir = join(workspaceRoot, 'templates');

// Mirror of scripts/upgrade-project.ts VARIANT_ASSET_DIR_SKIP, parsed from the
// source so the two cannot drift (the script is a top-level executable and
// cannot be imported — same convention as the upgrade-policy drift guard).
const SKIP_SET: Set<string> = (() => {
  const src = readFileSync(join(workspaceRoot, 'scripts', 'upgrade-project.ts'), 'utf8');
  const m = src.match(/const VARIANT_ASSET_DIR_SKIP = new Set\(\[([^\]]*)\]\)/);
  if (!m) throw new Error('cannot parse VARIANT_ASSET_DIR_SKIP from scripts/upgrade-project.ts');
  return new Set([...m[1].matchAll(/(['\"])([^'\"\n]*)\1/g)].map((x) => x[2]!));
})();

function* walkFiles(root: string, prefix: string): Generator<string> {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.DS_Store') continue;
    const rel = `${prefix}/${entry.name}`;
    const abs = join(root, entry.name);
    if (statSync(abs).isDirectory()) yield* walkFiles(abs, rel);
    else yield rel;
  }
}

const variants = readdirSync(templatesDir)
  .filter((d) => d.startsWith('co-') && statSync(join(templatesDir, d)).isDirectory())
  .sort();

/** Every region-profiles/** file any template ships, as "<variant>/<rel>". */
function regionProfileFiles(): string[] {
  return variants
    .filter((v) => statSync(join(templatesDir, v, 'region-profiles'), { throwIfNoEntry: false })?.isDirectory())
    .flatMap((v) => [...walkFiles(join(templatesDir, v, 'region-profiles'), 'region-profiles')].map((rel) => `${v}/${rel}`))
    .sort();
}

describe('variant asset-dir claim collision guard (T-20260924-011 fleet static guard)', () => {
  test('fleet size sanity: the variant templates are present', () => {
    expect(variants.length).toBeGreaterThanOrEqual(16);
  });

  test('every walked asset file resolves to VARIANT ASSET DIRS, except procedures/** → PROCEDURES and region-profiles/** → REGION PROFILES', () => {
    const foreign: string[] = [];
    const proceduresPassRels: string[] = [];
    const regionProfilesPassRels: string[] = [];
    for (const variant of variants) {
      const variantDir = join(templatesDir, variant);
      const topDirs = readdirSync(variantDir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !SKIP_SET.has(e.name))
        .map((e) => e.name);
      for (const dirName of topDirs) {
        for (const rel of walkFiles(join(variantDir, dirName), dirName)) {
          const claim = resolveClaim(rel, variant);
          // A declared delivery class (lib/variant-delivery.ts) is a deliberate claim.
          if (deliveryClassFor(rel, variant) !== null) continue;
          if (claim.pass === VARIANT_ASSET_DIRS_PASS) continue;
          if (claim.pass === 'PROCEDURES') {
            proceduresPassRels.push(`${variant}/${rel}`);
            continue;
          }
          if (claim.pass === 'REGION PROFILES') {
            regionProfilesPassRels.push(`${variant}/${rel}`);
            continue;
          }
          foreign.push(`${variant}/${rel} → pass '${claim.pass}' (policy ${claim.policy})`);
        }
      }
    }
    expect(foreign).toEqual([]);
    // The PROCEDURES-pass set is exactly the procedures/** rels: every rel the
    // guard classifies as PROCEDURES lives under procedures/ (entries carry the
    // "<variant>/" prefix, hence the /procedures/ path-segment match).
    for (const entry of proceduresPassRels) {
      expect(entry.includes('/procedures/')).toBe(true);
    }
    // And the set is non-empty — every variant ships procedures, so a silent
    // regression to zero coverage cannot pass unnoticed.
    expect(proceduresPassRels.length).toBeGreaterThan(0);
    // T-20260927-010: the REGION PROFILES-pass set is exactly the region-profiles/**
    // files of whichever templates ship the corpus.
    expect(regionProfilesPassRels.slice().sort()).toEqual(regionProfileFiles());
    expect(regionProfilesPassRels.length).toBeGreaterThan(0);
  });

  test('every region-profiles/** file in the walk resolves to the REGION PROFILES pass (no under-claim)', () => {
    let checked = 0;
    for (const variant of variants) {
      const rpDir = join(templatesDir, variant, 'region-profiles');
      if (statSync(rpDir, { throwIfNoEntry: false })?.isDirectory()) {
        for (const rel of walkFiles(rpDir, 'region-profiles')) {
          expect(resolveClaim(rel, variant)).toEqual({ policy: 'ADD_IF_MISSING', pass: 'REGION PROFILES' });
          checked++;
        }
      }
    }
    expect(checked).toBe(regionProfileFiles().length);
  });

  test('every procedures/** file in the walk resolves to the PROCEDURES pass (no under-claim)', () => {
    for (const variant of variants) {
      const procDir = join(templatesDir, variant, 'procedures');
      let checked = 0;
      if (statSync(procDir, { throwIfNoEntry: false })?.isDirectory()) {
        for (const rel of walkFiles(procDir, 'procedures')) {
          expect(resolveClaim(rel, variant)).toEqual({ policy: 'ADD_IF_MISSING', pass: 'PROCEDURES' });
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(0);
    }
  });

  // 2026-12-13 (design docs/designs/2026-12-13-co-security-artex-template-seed-design
  // §5.3 Change 2): co-security's services/ ships the ARTEX consumer starter whose
  // files resolve to PROJECT_STATE — the first top-level dir whose claim is foreign to
  // this guard's allowed set. It is admitted through the skip set (re-parsed above
  // from scripts/upgrade-project.ts), so the walk never visits it; this test pins the
  // entry and the underlying claim so neither can silently regress.
  test('services/ is in the parsed skip set and its files resolve PROJECT_STATE (first PROJECT_STATE asset dir)', () => {
    expect(SKIP_SET.has('services')).toBe(true);
    const claims = [
      'services/assessment-service/docker-compose.yml',
      'services/assessment-service/src/services/artex-client.ts',
      'services/assessment-service/.env.sample',
    ].map((rel) => resolveClaim(rel, 'co-security'));
    for (const claim of claims) {
      expect(claim).toEqual({ policy: 'PROJECT_STATE', pass: '(project-owned service skeleton)' });
    }
  });
});
