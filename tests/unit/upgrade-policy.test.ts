/**
 * Unit tests for scripts/lib/upgrade-policy.ts (2026-09-11-upgrade-policy-coverage-design.md):
 * claim resolution per policy, settings JSON merge semantics, and the drift guard that keeps
 * the lib's mirrored pass inventories in lockstep with scripts/upgrade-project.ts literals
 * (the script is a top-level executable and cannot be imported).
 *
 * v1.1.0 (2026-09-24, platform-parity P1 bug 4 — spec
 *         2026-09-24-platform-parity-p1-bugfixes-design.md D4/D8): CODEX.md
 *         joins MERGE_MANAGED_FILES — resolveClaim('CODEX.md') must return
 *         { policy: 'MERGE_MANAGED', pass: 'MERGE' } so the TEMPLATE TREE SYNC
 *         pass never wholesale-overwrites a project CODEX.md again (the MERGE
 *         pass, which already lists CODEX.md, becomes the sole delivery channel).
 *
 * v1.2.0 (2026-09-25, T-20260924-011 — spec
 *         2026-09-25-codex-merge-claim-routing-design.md D4 row 3): pins the
 *         claim contract the VARIANT ASSET DIRS pass filter relies on —
 *         procedures/** resolves ADD_IF_MISSING/PROCEDURES (the dedicated
 *         pass owns it), generic asset dirs resolve SYNC/VARIANT ASSET DIRS,
 *         and the exported VARIANT_ASSET_DIRS_PASS constant matches the
 *         resolveClaim pass id (TEMPLATE_TREE_SYNC_PASS precedent).
 *
 * v1.3.0 (2026-09-25, T-20260924-003 — spec
 *         docs/designs/2026-09-25-inventory-decisions-batch-design.md R2.4):
 *         pins isExtendsStub — true on the 13 variant i18n-specialist.md stubs
 *         and the 13 pm.md stubs (real template files), false on full bodies,
 *         frontmatter without extends:, and prose mentions outside frontmatter.
 *
 * v1.4.0 (2026-09-25, registry & platform-policy completeness batch — spec
 *         docs/designs/2026-09-25-registry-policy-completeness-design.md R4.4):
 *         `.agents/mcp.json` joins JSON_MERGE_FILES (design D6 — same genus as
 *         root `.mcp.json`; project-only MCP servers must survive upgrades);
 *         the `.codex/config.toml` ADD_IF_MISSING pin stays as the regression
 *         proof for the documented ADD_IF_MISSING ruling (design D7).
 *
 * v1.5.0 (2026-11-29, U-20261129-003/-004 — adjudication T-20261129-006, spec
 *         docs/designs/2026-11-29-variant-json-backfill-design.md): variant.json
 *         reclassification pins — ADD_IF_MISSING on TEMPLATE TREE SYNC
 *         (seed-when-absent / withhold-when-present); the remaining
 *         PROJECT_STATE members keep their classification; the fleet
 *         exclusion invariant (co-abap-plugin stays out of every fleet loop,
 *         DEC-20261107-01) is pinned so the reclassification can never reach
 *         non-member projects through automated machinery.
 *
 * @version 1.5.0
 */
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, test, expect } from 'bun:test';
import {
  TEMPLATE_TREE_SYNC_PASS,
  VARIANT_ASSET_DIRS_PASS,
  GOVERNANCE_FILES,
  MERGE_MANAGED_FILES,
  JSON_MERGE_FILES,
  PLACEHOLDER_ALLOWLIST,
  SCAFFOLD_COMMON_OWNED_FILES,
  DECISION_SEVERITY_CONTRACT,
  isDeliveryPolicy,
  isExtendsStub,
  isKnownTopDir,
  deliverableCommonAssetDirs,
  mergeSettingsData,
  mergeSettingsJson,
  resolveClaim,
  tombstoneGuard,
} from '../../scripts/lib/upgrade-policy.ts';
import { excludedFleetIds, isFleetMember } from '../../scripts/lib/fleet.ts';
import { readFileSync } from 'node:fs';

const workspaceRoot = resolve(import.meta.dir, '..', '..');
const VARIANT = 'co-develop';

describe('upgrade-policy resolveClaim — dedicated passes keep their paths', () => {
  test('LOCKED', () => {
    for (const rel of ['.githooks/pre-commit', '.gitattributes', '.gitleaks.toml']) {
      expect(resolveClaim(rel, VARIANT)).toEqual({ policy: 'LOCKED', pass: 'LOCKED' });
    }
  });

  test('MERGE_MANAGED (platform + gitignore + pm.md + AGENTS.md)', () => {
    for (const rel of ['CLAUDE.md', 'GEMINI.md', 'CODEX.md', 'HERMES.md', '.gitignore', 'AGENTS.md', 'agents/pm.md']) {
      expect(resolveClaim(rel, VARIANT).policy).toBe('MERGE_MANAGED');
    }
  });

  test('CODEX.md claim is MERGE_MANAGED/MERGE (P1 bug 4 — tree-sync overwrite path is dead)', () => {
    // Design D4: resolveClaim('CODEX.md') must hit the MERGE_MANAGED_FILES set
    // (pass 'MERGE') — NOT the blanket root-file SYNC fallback that made the
    // TEMPLATE TREE SYNC pass destroy every project edit to CODEX.md.
    expect(resolveClaim('CODEX.md', 'co-design')).toEqual({ policy: 'MERGE_MANAGED', pass: 'MERGE' });
    expect(resolveClaim('CODEX.md', VARIANT)).toEqual({ policy: 'MERGE_MANAGED', pass: 'MERGE' });
  });

  test('HERMES.md claim is MERGE_MANAGED/MERGE (ADR-0093 — same delivery channel as CODEX.md)', () => {
    // ADR-0093: the Hermes instruction file joins MERGE_MANAGED_FILES so the
    // MERGE pass (platform hermes/all) is its sole delivery channel and the
    // blanket root-file SYNC fallback can never overwrite a project copy.
    expect(resolveClaim('HERMES.md', 'co-design')).toEqual({ policy: 'MERGE_MANAGED', pass: 'MERGE' });
    expect(resolveClaim('HERMES.md', VARIANT)).toEqual({ policy: 'MERGE_MANAGED', pass: 'MERGE' });
  });

  test('variant context file is DOCS_MERGE, parameterized by variant', () => {
    expect(resolveClaim(`docs/${VARIANT}.context.md`, VARIANT))
      .toEqual({ policy: 'MERGE_MANAGED', pass: 'DOCS_MERGE' });
    expect(resolveClaim('docs/co-news.context.md', VARIANT).pass).toBe(TEMPLATE_TREE_SYNC_PASS);
  });

  test('OVERWRITE (phase-definitions, security)', () => {
    expect(resolveClaim('docs/phase-definitions.md', VARIANT).policy).toBe('OVERWRITE');
    expect(resolveClaim('docs/security.md', VARIANT).policy).toBe('OVERWRITE');
  });

  test('former VARIANT_DOCS_SYNC inventory falls through to the default SYNC policy (folded v1.22.0)', () => {
    for (const rel of [
      'docs/context.md',
      'docs/engagement-orchestration.md',
      'docs/team-configuration-guide.md',
      'docs/privacy-design-checklist.md',
      'docs/privacy-design-checklist_ko.md',
    ]) {
      expect(resolveClaim(rel, VARIANT)).toEqual({ policy: 'SYNC', pass: TEMPLATE_TREE_SYNC_PASS });
    }
  });

  test('HASH_SYNC for platform commands', () => {
    expect(resolveClaim('.claude/commands/sync.md', VARIANT)).toEqual({ policy: 'HASH_SYNC', pass: 'COMMANDS_SYNC' });

    // ADR-0077 W4: codex platform mirrors must be claimed BEFORE the blanket
    // .codex/** ADD_IF_MISSING rule — otherwise fleet mirrors never receive updates.
    // Since T-20260921-009 (ADR-0085 D2) they ride the sync-skills mirror pass like
    // .claude/.gemini/.agents so l2_propagate:false skills are not re-delivered.
    expect(resolveClaim('.codex/skills/demo-skill/SKILL.md', VARIANT)).toEqual({ policy: 'SYNC', pass: 'sync-skills.ts (platform mirror)' });
    expect(resolveClaim('.codex/prompts/sync.md', VARIANT)).toEqual({ policy: 'SYNC', pass: 'sync-skills.ts (platform mirror)' });
    // per-project Codex config stays seed-only
    expect(resolveClaim('.codex/config.toml', VARIANT)).toEqual({ policy: 'ADD_IF_MISSING', pass: TEMPLATE_TREE_SYNC_PASS });
    expect(resolveClaim('.gemini/commands/memlog.md', VARIANT)).toEqual({ policy: 'HASH_SYNC', pass: 'COMMANDS_SYNC' });
  });

  test('ADD_IF_MISSING: governance files and procedures', () => {
    for (const rel of GOVERNANCE_FILES) {
      expect(resolveClaim(rel, VARIANT)).toEqual({ policy: 'ADD_IF_MISSING', pass: 'GOVERNANCE FILES' });
    }
    expect(resolveClaim('procedures/some-flow/PROBLEM.md', VARIANT)).toEqual({ policy: 'ADD_IF_MISSING', pass: 'PROCEDURES' });
  });

  test('REGENERATED files are generated in-project', () => {
    for (const rel of ['docs/skill-graph.json', '.claude/template-version.txt', 'docs/VERSION_MANIFEST.md']) {
      expect(resolveClaim(rel, VARIANT).policy).toBe('REGENERATED');
    }
  });

  test('agents/skills/scripts stay with the SYNC_IF_NEWER passes', () => {
    expect(resolveClaim('agents/architect.md', VARIANT).pass).toBe('SYNC_IF_NEWER: agents/');
    expect(resolveClaim('skills/whatever/SKILL.md', VARIANT).pass).toBe('SYNC_IF_NEWER: skills/');
    expect(resolveClaim('scripts/tooling.ts', VARIANT).pass).toBe('SYNC_IF_NEWER: scripts/');
  });

  test('platform skill mirrors belong to the post-upgrade sync-skills run', () => {
    expect(resolveClaim('.claude/skills/sync/SKILL.md', VARIANT).pass).toBe('sync-skills.ts (platform mirror)');
    expect(resolveClaim('.agents/skills/meeting-facilitation/SKILL.md', VARIANT).pass).toBe('sync-skills.ts (platform mirror)');
  });

  test('other top-level variant dirs stay with VARIANT ASSET DIRS', () => {
    expect(resolveClaim('workflows/ehs/x.yaml', VARIANT)).toEqual({ policy: 'SYNC', pass: 'VARIANT ASSET DIRS' });
  });
});

// ── services/** — the ARTEX consumer starter is PROJECT_STATE (design
//    docs/designs/2026-12-13-co-security-artex-template-seed-design.md §5.3): the
//    scaffold copies the starter, the project owns the deployment after creation, and
//    an upgrade never seeds, overwrites or backports a services/** file. The claim
//    sits beside the procedures/region-profiles seed branches, ABOVE the generic
//    top-dir fall-through, so every rel under services/ resolves to PROJECT_STATE —
//    including the nested .env.sample, which must NOT inherit the root ENV_SAMPLE SYNC.
describe('upgrade-policy resolveClaim — services/** is project-owned (ARTEX starter)', () => {
  const V = 'co-security';

  test('compose, adapter, .env.sample and nested test resolve PROJECT_STATE (AC-6)', () => {
    for (const rel of [
      'services/assessment-service/docker-compose.yml',
      'services/assessment-service/src/services/artex-client.ts',
      'services/assessment-service/.env.sample',
      'services/assessment-service/test/starter.test.ts',
    ]) {
      expect(resolveClaim(rel, V)).toEqual({ policy: 'PROJECT_STATE', pass: '(project-owned service skeleton)' });
    }
    // A nested .env.sample must not be swallowed by the root ENV_SAMPLE SYNC claim.
    expect(resolveClaim('services/assessment-service/.env.sample', V).pass)
      .not.toBe('ENV_SAMPLE SYNC');
  });

  test('PROJECT_STATE is not a delivery policy (out of the coverage/placeholder gates)', () => {
    expect(isDeliveryPolicy(resolveClaim('services/assessment-service/docker-compose.yml', V).policy)).toBe(false);
  });

  test('regression: the ROOT .env.sample still resolves SYNC / ENV_SAMPLE SYNC', () => {
    expect(resolveClaim('.env.sample', V)).toEqual({ policy: 'SYNC', pass: 'ENV_SAMPLE SYNC' });
    expect(resolveClaim('.env.sample', VARIANT)).toEqual({ policy: 'SYNC', pass: 'ENV_SAMPLE SYNC' });
  });
});

// ── T-20260924-011 claim-contract pins (spec 2026-09-25-codex-merge-claim-routing-design D4 row 3) ──
// These pass on the unmodified claim table by design: they pin the contract the
// VARIANT ASSET DIRS pass filter (upgrade-project.ts) relies on, not a regression.
describe('upgrade-policy resolveClaim — VARIANT ASSET DIRS pass contract (T-20260924-011 pins)', () => {
  test('procedures/** (nested) resolves to the dedicated PROCEDURES pass — ADD_IF_MISSING', () => {
    expect(resolveClaim('procedures/x/y.md', VARIANT)).toEqual({ policy: 'ADD_IF_MISSING', pass: 'PROCEDURES' });
    expect(resolveClaim('procedures/architecture-design/schema.yaml', VARIANT))
      .toEqual({ policy: 'ADD_IF_MISSING', pass: 'PROCEDURES' });
    expect(resolveClaim('procedures/_output-types.yaml', VARIANT))
      .toEqual({ policy: 'ADD_IF_MISSING', pass: 'PROCEDURES' });
  });

  test('generic asset dirs resolve to the VARIANT ASSET DIRS pass — SYNC', () => {
    expect(resolveClaim('workflows/a.yaml', VARIANT)).toEqual({ policy: 'SYNC', pass: 'VARIANT ASSET DIRS' });
    expect(resolveClaim('decisions/gates.yaml', 'co-design')).toEqual({ policy: 'SYNC', pass: 'VARIANT ASSET DIRS' });
    expect(resolveClaim('regulations/x.yaml', 'co-safety')).toEqual({ policy: 'SYNC', pass: 'VARIANT ASSET DIRS' });
  });

  test('CODEX.md claim is unchanged: MERGE_MANAGED on the MERGE pass (AC6)', () => {
    expect(resolveClaim('CODEX.md', VARIANT)).toEqual({ policy: 'MERGE_MANAGED', pass: 'MERGE' });
  });

  test('exported VARIANT_ASSET_DIRS_PASS constant matches the resolveClaim pass id', () => {
    // v1.14.0 (design D2/D3): the pass filter must compare identities, not a
    // second hard-coded literal — TEMPLATE_TREE_SYNC_PASS precedent.
    expect(VARIANT_ASSET_DIRS_PASS).toBe('VARIANT ASSET DIRS');
    expect(resolveClaim('workflows/a.yaml', VARIANT).pass).toBe(VARIANT_ASSET_DIRS_PASS);
  });
});

describe('upgrade-policy resolveClaim — PRESERVE / PROJECT_STATE / TEMPLATE_ONLY', () => {
  test('project-owned files are never touched', () => {
    for (const rel of ['README.md', 'README_ko.md', 'CHANGELOG.md', 'docs/README.md', 'docs/README_ko.md']) {
      expect(resolveClaim(rel, VARIANT).policy).toBe('PRESERVE');
    }
  });

  test('.env.sample has a dedicated country-aware pass (ENV_SAMPLE SYNC, v1.23.0)', () => {
    expect(resolveClaim('.env.sample', VARIANT)).toEqual({ policy: 'SYNC', pass: 'ENV_SAMPLE SYNC' });
  });

  test('runtime / generated state never delivered', () => {
    // v1.58.0 (U-20261129-003/-004): variant.json left PROJECT_STATE_FILES for
    // ADD_IF_MISSING_FILES — pinned in its own describe block below.
    for (const rel of ['package.json', 'bun.lock', 'bun.lockb', 'package-lock.json', 'memory/2026-01-01.md', 'docs/countries/ACTIVE.md']) {
      expect(resolveClaim(rel, VARIANT).policy).toBe('PROJECT_STATE');
    }
  });

  test('variant.json is ADD_IF_MISSING on TEMPLATE TREE SYNC (U-20261129-003/-004, v1.58.0)', () => {
    // Adjudication T-20261129-006: the registry SSOT is seeded when a project
    // lacks it (templates/<variant>/variant.json is the byte source) and
    // withheld when present (project-wins — consumption stamps, skill_manifest
    // pins, lifecycle blocks are project-operated state).
    expect(resolveClaim('variant.json', VARIANT)).toEqual({ policy: 'ADD_IF_MISSING', pass: TEMPLATE_TREE_SYNC_PASS });
    expect(resolveClaim('variant.json', 'co-hr')).toEqual({ policy: 'ADD_IF_MISSING', pass: TEMPLATE_TREE_SYNC_PASS });
    expect(resolveClaim('variant.json', 'co-news')).toEqual({ policy: 'ADD_IF_MISSING', pass: TEMPLATE_TREE_SYNC_PASS });
    // Variantless callers (adopt-plan deriveDeliveredPaths uses resolveClaim(rel))
    // resolve identically.
    expect(resolveClaim('variant.json')).toEqual({ policy: 'ADD_IF_MISSING', pass: TEMPLATE_TREE_SYNC_PASS });
    // Delivery policy — the coverage validator's placeholder/JSON gates now apply
    // (both pass: the template manifests carry no {{tokens}} and parse as JSON).
    expect(isDeliveryPolicy(resolveClaim('variant.json').policy)).toBe(true);
  });

  test('scripts-snapshot.json is REGENERATED, not frozen project state (U-20261006-001)', () => {
    // Regenerated in place post-upgrade (upgrade-project) like the other
    // generated artifacts — never template-delivered, never stale-frozen.
    expect(resolveClaim('scripts-snapshot.json', VARIANT)).toEqual({
      policy: 'REGENERATED',
      pass: '(regenerated in place)',
    });
  });

  test('scaffold-removed staging zones are TEMPLATE_ONLY', () => {
    for (const rel of [
      'docs/adr/0001-x.md', 'docs/variants/z.md',
      'docs/_templates/t.md', 'docs/_examples/e.md', 'docs/_common/security.md',
      'docs/variant.context.template.md', 'agents/_COMMON.md', 'agents/lifecycle-manager.md',
      'scripts/propagation-map.json', 'run.cmd',
    ]) {
      expect(resolveClaim(rel, VARIANT).policy).toBe('TEMPLATE_ONLY');
    }
  });

  test('docs/specs left the scaffold-removed zones — registry seed rides WORKSPACE semantics (ADR-0074)', () => {
    // ADR-0073 Amendment 2 (via ADR-0074): docs/specs is no longer a scaffold-deleted zone;
    // it is a WORKSPACE doc dir (add-if-missing seed, never overwrite/prune project entries).
    // The seed MUST ride TEMPLATE TREE SYNC — a named pass with no delivery code is silently
    // never delivered (the 2026-09-12 DESIGN GATE SEED incident).
    expect(resolveClaim('docs/specs/registry.json', VARIANT)).toEqual({
      policy: 'WORKSPACE',
      pass: 'TEMPLATE TREE SYNC',
    });
    expect(resolveClaim('docs/specs/y.md', VARIANT)).toEqual({
      policy: 'WORKSPACE',
      pass: 'TEMPLATE TREE SYNC',
    });
  });
});

describe('upgrade-policy variant.json reclassification — exclusion invariance (U-20261129-003/-004)', () => {
  // Adjudication T-20261129-006 ruling 4: co-abap-plugin does NOT get a
  // variant.json — DEC-20261107-01 rules it a plugin distribution project, not a
  // template-derived variant. The reclassification only changes how the upgrade
  // engine delivers variant.json to fleet-machinery targets; lib/fleet.ts is the
  // sole membership code path, so pinning the exclusion against the REAL
  // docs/fleet-membership.json proves the seed can never reach non-member
  // projects through any automated surface.
  test('co-abap-plugin stays excluded from the fleet (DEC-20261107-01)', () => {
    expect(excludedFleetIds(workspaceRoot).has('co-abap-plugin')).toBe(true);
    expect(isFleetMember('co-abap-plugin', excludedFleetIds(workspaceRoot))).toBe(false);
  });
});

describe('upgrade-policy resolveClaim — default-policy inversion (the gap fix)', () => {
  test('variant docs gaps land on TEMPLATE TREE SYNC', () => {
    for (const rel of [
      'docs/user-guide.md', 'docs/user-guide_ko.md', 'docs/handoff-spec.md',
      'docs/skill-graph.overrides.json',
      'docs/countries/KR.md', 'docs/wire-format.md', 'docs/benchmark-fixtures/ISSUE-001.md',
    ]) {
      const claim = resolveClaim(rel, VARIANT);
      expect(claim.policy).toBe('SYNC');
      expect(claim.pass).toBe(TEMPLATE_TREE_SYNC_PASS);
    }
  });

  test('common docs extras land on TEMPLATE TREE SYNC', () => {
    for (const rel of [
      'docs/country-profiles.md', 'docs/design-foundation.md', 'docs/procedure-schema-spec.md',
      'docs/workspace-schema.json', 'docs/design-tokens.template.css', 'docs/screen-patterns.template.md',
      'docs/README.template.md',
    ]) {
      expect(resolveClaim(rel, VARIANT).pass).toBe(TEMPLATE_TREE_SYNC_PASS);
    }
  });

  test('root-level stragglers land on TEMPLATE TREE SYNC', () => {
    for (const rel of ['.editorconfig', '.claude/skills.json', '.gemini/skills.json', '.agents/skills.json']) {
      expect(resolveClaim(rel, VARIANT).pass).toBe(TEMPLATE_TREE_SYNC_PASS);
    }
  });

  test('.github/ lands on TEMPLATE TREE SYNC (previously claimed by nobody)', () => {
    expect(resolveClaim('.github/CODEOWNERS', VARIANT).pass).toBe(TEMPLATE_TREE_SYNC_PASS);
    // dependabot.yml is seed-when-absent: fleet repos hand-shape it (spec 2026-12-02-dependabot-template-delivery §4.1).
    expect(resolveClaim('.github/dependabot.yml', VARIANT)).toEqual({ policy: 'ADD_IF_MISSING', pass: TEMPLATE_TREE_SYNC_PASS });
    // ci.yml left the SYNC default for MERGE_MANAGED in ADR-0094 (T-20260930-026).
    expect(resolveClaim('.github/workflows/ci.yml', VARIANT)).toEqual({ policy: 'MERGE_MANAGED', pass: 'MERGE' });
  });

  test('platform settings are JSON_MERGE via TEMPLATE TREE SYNC', () => {
    expect(resolveClaim('.claude/settings.json', VARIANT)).toEqual({ policy: 'JSON_MERGE', pass: TEMPLATE_TREE_SYNC_PASS });
    expect(resolveClaim('.gemini/settings.json', VARIANT)).toEqual({ policy: 'JSON_MERGE', pass: TEMPLATE_TREE_SYNC_PASS });
  });

  test('.agents/mcp.json is JSON_MERGE via TEMPLATE TREE SYNC (registry completeness R4.1, design D6)', () => {
    // Routed by JSON_MERGE_FILES membership — which must stay ABOVE the
    // blanket `.agents` SYNC claim in resolveClaim, or the merge is dead code.
    expect(JSON_MERGE_FILES).toContain('.agents/mcp.json');
    expect(resolveClaim('.agents/mcp.json', VARIANT)).toEqual({ policy: 'JSON_MERGE', pass: TEMPLATE_TREE_SYNC_PASS });
  });

  test('.codex/config.toml stays ADD_IF_MISSING (registry completeness R4.2 regression proof, design D7)', () => {
    expect(resolveClaim('.codex/config.toml', VARIANT)).toEqual({ policy: 'ADD_IF_MISSING', pass: TEMPLATE_TREE_SYNC_PASS });
  });

  test('.codex/hooks.json is JSON_MERGE via TEMPLATE TREE SYNC (T-20261227-025)', () => {
    // Routed by JSON_MERGE_FILES membership, which must stay ABOVE the blanket
    // `.codex/**` ADD_IF_MISSING claim, or existing projects never receive new hooks.
    expect(JSON_MERGE_FILES).toContain('.codex/hooks.json');
    expect(resolveClaim('.codex/hooks.json', VARIANT)).toEqual({ policy: 'JSON_MERGE', pass: TEMPLATE_TREE_SYNC_PASS });
  });

  test('docs workspaces are WORKSPACE seeds (add-if-missing only)', () => {
    for (const rel of ['docs/designs/a.md', 'docs/drafts/b.md', 'docs/lifecycle/agents/pm.md', 'docs/threat-models/tm.md']) {
      expect(resolveClaim(rel, VARIANT)).toEqual({ policy: 'WORKSPACE', pass: TEMPLATE_TREE_SYNC_PASS });
    }
  });
});

describe('upgrade-policy drift guard vs scripts/upgrade-project.ts literals', () => {
  const src = require('node:fs').readFileSync(join(workspaceRoot, 'scripts', 'upgrade-project.ts'), 'utf8');

  test('VARIANT_DOCS_SYNC literal stays folded out of the script (no re-duplication)', () => {
    expect(src).not.toMatch(/const VARIANT_DOCS_SYNC\s*:\s*string\[\]/);
    expect(src).not.toContain("docs/privacy-design-checklist.md',");
  });

  test('GOVERNANCE_FILES literal matches the lib inventory', () => {
    const m = src.match(/const GOVERNANCE_FILES = \[([^\]]*)\]/);
    expect(m).not.toBeNull();
    const literal = [...m![1].matchAll(/(['"])([^'"\n]*)\1/g)].map(x => x[2]);
    expect(literal).toEqual([...GOVERNANCE_FILES]);
  });

  // ADR-0094: the MERGE pass list is a hardcoded literal, NOT derived from
  // MERGE_MANAGED_FILES — adding a file to the set alone delivers nothing.
  test('every MERGE_MANAGED_FILES member has a delivery site in the MERGE or DOCS_MERGE pass', () => {
    const pushed = new Set<string>();
    for (const m of src.matchAll(/MERGE_FILES\.push\(([\s\S]*?)\);/g)) {
      for (const q of m[1].matchAll(/(['"])([^'"\n]*)\1/g)) pushed.add(q[2]);
    }
    const docsMerge = src.match(/const DOCS_MERGE_FILES: string\[\] = \[([^\]]*)\]/);
    expect(docsMerge).not.toBeNull();
    for (const q of docsMerge![1].matchAll(/(['"])([^'"\n]*)\1/g)) pushed.add(q[2]);
    // The script names ci.yml through a const; resolve it for the comparison.
    const ciConst = src.match(/const CI_WORKFLOW_REL = (['"])([^'\"]+)\1/);
    expect(ciConst).not.toBeNull();
    if (/MERGE_FILES\.push\([^)]*CI_WORKFLOW_REL/.test(src)) pushed.add(ciConst![2]);

    const platformGated = new Set(['CLAUDE.md', 'GEMINI.md', 'CODEX.md', 'HERMES.md']);
    for (const f of MERGE_MANAGED_FILES) {
      if (platformGated.has(f)) {
        expect(new RegExp(`MERGE_FILES\\.push\\(['\"]${f}['\"]\\)`).test(src)).toBe(true);
      } else {
        expect(pushed.has(f)).toBe(true);
      }
    }
  });
});

describe('upgrade-policy mergeSettingsData (settings JSON merge, design D4)', () => {
  test('objects recurse with template winning conflicts, project-only keys preserved', () => {
    const result = mergeSettingsData(
      { env: { A: 'tpl' }, hooks: { a: 1 } },
      { env: { A: 'proj', B: 'projOnly' }, hooks: { a: 9 }, projectCustom: true },
    );
    expect(result.merged).toEqual({ env: { A: 'tpl', B: 'projOnly' }, hooks: { a: 1 }, projectCustom: true });
    expect(result.preserved).toEqual(['env.B', 'projectCustom']);
  });

  test('arrays are unioned with project-only entries kept', () => {
    const result = mergeSettingsData(
      { permissions: { allow: ['Bash(bun scripts/audit.ts *)'], deny: ['Bash(rm -rf *)'] } },
      { permissions: { allow: ['Bash(bun scripts/audit.ts *)', 'Bash(my-project-tool *)'] } },
    );
    expect(result.merged).toEqual({
      permissions: {
        allow: ['Bash(bun scripts/audit.ts *)', 'Bash(my-project-tool *)'],
        deny: ['Bash(rm -rf *)'],
      },
    });
    expect(result.preserved).toContain('permissions.allow[]');
  });

  test('scalar conflict: template wins', () => {
    expect(mergeSettingsData('auto', 'manual').merged).toBe('auto');
  });
});

describe('upgrade-policy mergeSettingsJson (file-level)', () => {
  test('merges template over project, preserving project-only entries; idempotent on second run', () => {
    const dir = mkdtempSync(join(tmpdir(), 'settings-merge-'));
    try {
      const tpl = join(dir, 'template.json');
      const proj = join(dir, 'project.json');
      writeFileSync(tpl, JSON.stringify({
        permissions: { allow: ['Bash(bun scripts/audit.ts *)'] },
        hooks: { SessionStart: [{ matcher: '', type: 'command' }] },
      }, null, 2) + '\n');
      writeFileSync(proj, JSON.stringify({
        permissions: { allow: ['Bash(project-only *)'] },
        projectFlag: true,
      }, null, 2) + '\n');

      const first = mergeSettingsJson(proj, tpl);
      expect(first.changed).toBe(true);
      const merged = JSON.parse(first.merged);
      expect(merged.permissions.allow).toEqual(['Bash(bun scripts/audit.ts *)', 'Bash(project-only *)']);
      expect(merged.projectFlag).toBe(true);
      expect(merged.hooks.SessionStart).toHaveLength(1);

      writeFileSync(proj, first.merged);
      const second = mergeSettingsJson(proj, tpl);
      expect(second.changed).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('upgrade-policy placeholder allowlist (design D8)', () => {
  test('unrendered README templates are allowlisted', () => {
    expect(PLACEHOLDER_ALLOWLIST.has('docs/README.template.md')).toBe(true);
    expect(PLACEHOLDER_ALLOWLIST.has('docs/README_ko.template.md')).toBe(true);
    expect(PLACEHOLDER_ALLOWLIST.has('docs/user-guide.md')).toBe(false);
  });
});

describe('SCAFFOLD_COMMON_OWNED_FILES (T-20260917-009)', () => {
  test('contains docs/context.md', () => {
    expect(SCAFFOLD_COMMON_OWNED_FILES.size).toBeGreaterThan(0);
    expect(SCAFFOLD_COMMON_OWNED_FILES.has('docs/context.md')).toBe(true);
  });

  test('contains docs/security.md (single common-owned security home)', () => {
    expect(SCAFFOLD_COMMON_OWNED_FILES.has('docs/security.md')).toBe(true);
  });

  test('new-project derives the variant overlay skip from the classification (no hand list)', () => {
    const src = readFileSync(resolve(import.meta.dir, '..', '..', 'scripts', 'new-project.ts'), 'utf-8');
    expect(src).toContain('SCAFFOLD_COMMON_OWNED_FILES');
    expect(src).not.toMatch(/VARIANT_OVERLAY_SKIP\s*=\s*new Set/);
  });

  test('validate-templates WS-07 derives its forbidden list from the same classification', () => {
    const src = readFileSync(resolve(import.meta.dir, '..', '..', 'scripts', 'validate-templates.ts'), 'utf-8');
    expect(src).toMatch(/SCAFFOLD_COMMON_OWNED_FILES/);
    expect(src).not.toMatch(/const variantContextMd = join\(TEMPLATES_DIR, variant, 'docs', 'context.md'\)/);
  });
});

describe('isExtendsStub (T-20260924-003 R2.4)', () => {
  const templatesDir = resolve(import.meta.dir, '..', '..', 'templates');
  const STUB_VARIANTS = [
    'co-abap', 'co-consult', 'co-deck', 'co-design', 'co-develop', 'co-export',
    'co-game', 'co-hr', 'co-news', 'co-price', 'co-safety', 'co-security', 'co-work',
  ];

  test('true on all 13 variant i18n-specialist stubs (real template files)', () => {
    for (const variant of STUB_VARIANTS) {
      const content = readFileSync(join(templatesDir, variant, 'agents', 'i18n-specialist.md'), 'utf-8');
      if (!isExtendsStub(content)) {
        throw new Error(`${variant}/agents/i18n-specialist.md is not an extends-stub`);
      }
    }
    expect(STUB_VARIANTS.length).toBe(13);
  });

  test('true on all 13 variant pm.md stubs (real template files)', () => {
    for (const variant of STUB_VARIANTS) {
      const content = readFileSync(join(templatesDir, variant, 'agents', 'pm.md'), 'utf-8');
      expect(isExtendsStub(content)).toBe(true);
    }
  });

  test('false on full agent bodies (common i18n-specialist, root automation-engineer)', () => {
    const commonI18n = readFileSync(join(templatesDir, 'common', 'agents', 'i18n-specialist.md'), 'utf-8');
    expect(isExtendsStub(commonI18n)).toBe(false);
    const rootAgent = readFileSync(
      resolve(import.meta.dir, '..', '..', 'agents', 'automation-engineer.md'),
      'utf-8',
    );
    expect(isExtendsStub(rootAgent)).toBe(false);
  });

  test('false on no-frontmatter content and on frontmatter without extends:', () => {
    expect(isExtendsStub('# Just a body\n')).toBe(false);
    expect(isExtendsStub('---\nname: pm\n---\nbody')).toBe(false);
    // A resolved project file never carries the extends: pointer.
    expect(isExtendsStub('---\nname: pm\nrole: resolved\n---\n# PM\n')).toBe(false);
    // Prose mentions of "extends:" outside frontmatter do not count.
    expect(isExtendsStub('---\nname: pm\n---\nThe pattern extends: something.\n')).toBe(false);
  });
});

// ── Delivery tombstones (U-20261028-001 D1–D3, spec
//    docs/designs/2026-10-28-delivery-tombstone-ownership-design.md) ──────────
describe('upgrade-policy tombstoneGuard (U-20261028-001 D2/D3)', () => {
  const REL = 'docs/governance/agents/workflows.md';
  const baseline = { hash: 'a'.repeat(64), templateVersion: '0.22.0' };
  const tombstone = { hash: 'a'.repeat(64), templateVersion: '0.22.0', recordedAt: '2026-10-29', reason: 'Ruling 3 — un-adapted L0 copy' };

  test('absent + delivered baseline (no tombstone) → TOMBSTONED (ERROR) with the two resolution paths', () => {
    const out = tombstoneGuard(REL, { baselines: { [REL]: baseline } }, true);
    expect(out.fires).toBe(true);
    expect(out.verdict).toBe('TOMBSTONED');
    expect(out.severity).toBe('ERROR');
    expect(out.detail).toContain('--tombstone');
    expect(out.detail).toContain('restore');
  });

  test('absent + recorded tombstone → TOMBSTONED_SKIP (INFO) naming the recording', () => {
    const out = tombstoneGuard(REL, { baselines: { [REL]: baseline }, tombstones: { [REL]: tombstone } }, true);
    expect(out.fires).toBe(true);
    expect(out.verdict).toBe('TOMBSTONED_SKIP');
    expect(out.severity).toBe('INFO');
    expect(out.detail).toContain('2026-10-29');
    expect(out.detail).toContain('Ruling 3');
  });

  test('absent + no provenance (never delivered) → no fire', () => {
    expect(tombstoneGuard(REL, { baselines: {}, tombstones: {} }, true).fires).toBe(false);
    expect(tombstoneGuard(REL, null, true).fires).toBe(false);
    expect(tombstoneGuard(REL, undefined, true).fires).toBe(false);
  });

  test('project copy present (absent=false) → no fire, even with full provenance', () => {
    const out = tombstoneGuard(REL, { baselines: { [REL]: baseline }, tombstones: { [REL]: tombstone } }, false);
    expect(out.fires).toBe(false);
    expect(out.verdict).toBeNull();
    expect(out.severity).toBeNull();
  });

  test('tombstone wins over baseline when both are present', () => {
    const out = tombstoneGuard(REL, { baselines: { [REL]: baseline }, tombstones: { [REL]: tombstone } }, true);
    expect(out.verdict).toBe('TOMBSTONED_SKIP');
  });

  test('v2 manifest WITHOUT the tombstones key still parses (baselines-only → TOMBSTONED)', () => {
    const out = tombstoneGuard(REL, { baselines: { [REL]: baseline } }, true);
    expect(out.fires).toBe(true);
    expect(out.verdict).toBe('TOMBSTONED');
  });

  test('v1-shaped manifest (no baselines, no tombstones) parses and does not fire', () => {
    expect(tombstoneGuard(REL, {}, true).fires).toBe(false);
    // A v1 manifest parsed as unknown/loose shape also must not fire.
    expect(tombstoneGuard(REL, { tombstones: undefined, baselines: undefined }, true).fires).toBe(false);
  });

  test('severity contract rows (D3): TOMBSTONED=ERROR, TOMBSTONED_SKIP=INFO', () => {
    expect(DECISION_SEVERITY_CONTRACT.TOMBSTONED).toBe('ERROR');
    expect(DECISION_SEVERITY_CONTRACT.TOMBSTONED_SKIP).toBe('INFO');
  });
});

// ── Defect 2 (design 2026-12-09-fleet-delivery-integrity): templates/common
// top-level asset dirs are delivered by the VARIANT ASSET DIRS pass.
describe('deliverableCommonAssetDirs — common-dir enumeration (Defect 2)', () => {
  const SKIP = new Set(['agents', 'skills', 'scripts', 'docs', 'memory', 'node_modules', '.git', '.github']);

  test('common dirs outside KNOWN_TOP_DIRS are delivered (schemas, decisions, governance, process)', () => {
    const out = deliverableCommonAssetDirs(
      ['agents', 'skills', 'scripts', 'docs', 'procedures', 'memory', 'schemas', 'decisions', 'governance', 'process'],
      [],
      SKIP,
    );
    expect(out).toEqual(['schemas', 'decisions', 'governance', 'process']);
  });

  test('a variant template dir of the same name wins (no common shadow)', () => {
    const out = deliverableCommonAssetDirs(['schemas', 'decisions'], ['schemas'], SKIP);
    expect(out).toEqual(['decisions']);
  });

  test('KNOWN_TOP_DIRS content is never enumerated (no double delivery)', () => {
    for (const name of ['agents', 'skills', 'scripts', 'docs', 'procedures', '.claude', '.gemini', '.codex', 'memory']) {
      expect(isKnownTopDir(name)).toBe(true);
      expect(deliverableCommonAssetDirs([name], [], new Set())).toEqual([]);
    }
    // a caller-supplied exclusion also drops the name
    expect(deliverableCommonAssetDirs(['schemas'], [], new Set(['schemas']))).toEqual([]);
    // procedures can never slip through even if the caller's skip set is empty
    expect(deliverableCommonAssetDirs(['procedures'], [], new Set())).toEqual([]);
  });

  test('every enumerated common dir resolves to the VARIANT ASSET DIRS delivery channel', () => {
    for (const name of deliverableCommonAssetDirs(['schemas', 'decisions', 'governance', 'process'], [], SKIP)) {
      const claim = resolveClaim(`${name}/_file.md`, VARIANT);
      expect(claim.pass).toBe(VARIANT_ASSET_DIRS_PASS);
      expect(claim.policy).toBe('SYNC');
    }
  });

  test('COMMON_DIR_DELIVERY carries INFO severity', () => {
    expect(DECISION_SEVERITY_CONTRACT.COMMON_DIR_DELIVERY).toBe('INFO');
  });
});


describe('upgrade-policy Codex hooks merge (T-20261227-025)', () => {
  test('mergeSettingsData unions template hooks into existing Codex hooks and keeps project-only hooks', () => {
    const template = {
      hooks: {
        SessionStart: [{ hooks: [{ type: 'command', command: 'bun bootstrap.ts' }] }],
        PreToolUse: [{ matcher: 'apply_patch', hooks: [{ type: 'command', command: 'bun gateguard.ts --platform codex' }] }],
      },
    };
    const project = {
      hooks: {
        SessionStart: [{ hooks: [{ type: 'command', command: 'bun bootstrap.ts' }] }],
        PreToolUse: [{ matcher: 'apply_patch', hooks: [{ type: 'command', command: 'bun project-only.ts' }] }],
        Notification: [{ hooks: [{ type: 'command', command: 'bun notify.ts' }] }],
      },
    };
    const result = mergeSettingsData(template, project);
    const merged = result.merged as typeof template & { hooks: Record<string, unknown[]> };
    expect(merged.hooks.PreToolUse).toEqual([
      { matcher: 'apply_patch', hooks: [{ type: 'command', command: 'bun gateguard.ts --platform codex' }] },
      { matcher: 'apply_patch', hooks: [{ type: 'command', command: 'bun project-only.ts' }] },
    ]);
    expect(merged.hooks.Notification).toHaveLength(1);
    expect(merged.hooks.SessionStart).toHaveLength(1);
  });
});
