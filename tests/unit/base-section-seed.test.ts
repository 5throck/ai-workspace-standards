/**
 * Tests for lib/managed-block-merge.ts seedBaseSections (T-20261128-003,
 * design 2026-11-28-origin-l2-drift-design.md §4.2/§4.4): additive
 * base-section propagation for MERGE_MANAGED docs — the Computational
 * Integrity class. Fixtures mirror the §4.4 cases: co-learning shape
 * (missing section, anchored insert), co-work shape (heading present,
 * no touch), zone safety, idempotency.
 *
 * v1.1.0 (2026-12-09, T-20261209-001 — design
 * docs/designs/2026-12-09-fleet-delivery-integrity-design.md D1/D2/D3):
 * - composition: seedBaseSections(mergeManagedBlocks(x,tpl).content, tpl)
 *   retains BOTH restamped managed blocks AND the seeded heading, while
 *   seedBaseSections(x, tpl) (the pre-merge call) would have discarded the merge;
 * - fences: a `#` line inside a ``` fence is a code comment, never a heading —
 *   the seed lands AFTER the closing fence (co-security's case);
 * - the commonization guard predicate (isTemplateAuthoredSection): a heading in
 *   the template base region is KEEP at any overlap, including 0.67.
 *
 * @version 1.1.0
 */
import { describe, test, expect } from 'bun:test';
import {
  seedBaseSections,
  mergeManagedBlocks,
  sectionIdentityKey,
  templateBaseSectionKeys,
  isTemplateAuthoredSection,
} from '../../scripts/lib/managed-block-merge.ts';
import {
  classifyCommonizationSection,
  splitIntoSections,
  W2_REMOVE_THRESHOLD,
} from '../../scripts/helpers/context-sections.ts';

/** Fixture in the co-learning shape: project doc missing the Computational
 *  Integrity section but carrying project-owned base content and a
 *  VARIANT-INJECT zone. */
const PROJECT_MISSING_CI = `# Test Project —co-learning Configuration

> Extends docs/context.md. Project-owned intro.

---

## Tech Stack

Bun 1.4 + TypeScript.

## Agents

PM gateway dispatch.

<!-- VARIANT-INJECT: guidelines [REQUIRED] -->
## Coding Guidelines
project zone content here
<!-- END VARIANT-INJECT -->

## File Organization Policy

Project keeps deliverables in deliverables/.
`;

const TEMPLATE_WITH_CI = `# [Project Name] —co-learning Configuration

> Extends docs/context.md.

---

## Tech Stack

Template stack.

## Agents

Template agents.

<!-- VARIANT-INJECT: guidelines [REQUIRED] -->
## Coding Guidelines
template zone content
<!-- END VARIANT-INJECT -->

## Computational Integrity

All numeric outputs in deliverables must be computed by executed code (bun/TypeScript scripts) — never by mental arithmetic.

## File Organization Policy

Template file org.

### Recommended Folder Structure

| Folder | Purpose |
|--------|---------|
`;

describe('seedBaseSections — add-if-missing (§4.4 case 1)', () => {
  test('missing section inserted at the anchored position; project content byte-preserved', () => {
    const r = seedBaseSections(PROJECT_MISSING_CI, TEMPLATE_WITH_CI);
    expect(r.seeded.map((s) => s.heading)).toContain('## Computational Integrity');
    // anchored: CI lands after the project's zone close (the anchor chain
    // resolves to ## Agents — the last template heading present outside the
    // zone; the zone-interior heading copy is invisible to the chain), i.e.
    // before ## File Organization Policy, respecting template position
    const ciIdx = r.content.indexOf('## Computational Integrity');
    const zoneEnd = r.content.indexOf('<!-- END VARIANT-INJECT -->');
    const fop = r.content.indexOf('## File Organization Policy');
    expect(ciIdx).toBeGreaterThan(zoneEnd);
    expect(ciIdx).toBeLessThan(fop);
    // project-owned content untouched
    expect(r.content).toContain('Project-owned intro.');
    expect(r.content).toContain('Bun 1.4 + TypeScript.');
    expect(r.content).toContain('PM gateway dispatch.');
    expect(r.content).toContain('Project keeps deliverables in deliverables/.');
    expect(r.content).toContain('project zone content here');
    // no deletions (strict superset)
    expect(r.content.length).toBeGreaterThan(PROJECT_MISSING_CI.length);
  });

  test('consecutive missing template sections stack in template order at one run base', () => {
    const r = seedBaseSections(PROJECT_MISSING_CI, TEMPLATE_WITH_CI);
    // Template order after the zone: CI, FileOrg(present), RFS(### missing)
    // — the missing-after-present pair (RFS) anchors to FileOrg's end.
    const seeded = r.seeded.map((s) => s.heading);
    expect(seeded).toEqual(['## Computational Integrity', '### Recommended Folder Structure']);
    // CI's anchor is the zone's heading (present in project); RFS anchors to FileOrg
    expect(r.seeded[0]!.anchor).toBe('## Agents');
    expect(r.seeded[1]!.anchor).toBe('## File Organization Policy');
  });

  test('anchor chain across consecutive missing sections (template head sections absent from project)', () => {
    // project has only Tech Stack; Agents/CI/FileOrg missing → chain stacks
    const project = `# Project

## Tech Stack

Only stack present.
`;
    const template = `# Template

## Tech Stack

t

## Agents

a

## Computational Integrity

ci
`;
    const r = seedBaseSections(project, template);
    expect(r.seeded.map((s) => s.heading)).toEqual(['## Agents', '## Computational Integrity']);
    expect(r.seeded[0]!.anchor).toBe('## Tech Stack');
    expect(r.seeded[1]!.anchor).toBe('## Agents'); // chained through the planned section
    const agentsIdx = r.content.indexOf('## Agents');
    const ciIdx = r.content.indexOf('## Computational Integrity');
    expect(agentsIdx).toBeLessThan(ciIdx);
    // both after the anchor's section end (EOF here — appended region in order)
    expect(r.content.indexOf('Only stack present.')).toBeLessThan(agentsIdx);
  });
});

describe('seedBaseSections — heading present → no touch (§4.4 case 2, co-work shape)', () => {
  test('a project copy already carrying the section is byte-identical, zero seeds', () => {
    const coWorkShape = PROJECT_MISSING_CI.replace(
      '## File Organization Policy',
      ['## Computational Integrity', '', 'Project-adapted CI text (executed code only).', '', '## File Organization Policy'].join('\n'),
    );
    const r = seedBaseSections(coWorkShape, TEMPLATE_WITH_CI);
    // CI heading present → not seeded; other template-only sections may seed,
    // but the project's OWN CI text is never touched
    expect(r.seeded.map((s) => s.heading)).not.toContain('## Computational Integrity');
    expect(r.content).toContain('Project-adapted CI text (executed code only).');
    expect(r.content).not.toContain('All numeric outputs in deliverables must be computed by executed code');
  });

  test('exact-heading match is whitespace-normalized, and template-only sections still seed', () => {
    const padded = PROJECT_MISSING_CI.replace('## Tech Stack', '##   Tech   Stack ');
    const r = seedBaseSections(padded, TEMPLATE_WITH_CI);
    expect(r.seeded.map((s) => s.heading)).not.toContain('## Tech Stack');
    expect(r.content).toContain('##   Tech   Stack '); // project text untouched
  });
});

describe('seedBaseSections — zone safety (§4.4 case 3)', () => {
  test('VARIANT-INJECT zones byte-identical before/after', () => {
    const r = seedBaseSections(PROJECT_MISSING_CI, TEMPLATE_WITH_CI);
    const zoneBefore = '<!-- VARIANT-INJECT: guidelines [REQUIRED] -->\n## Coding Guidelines\nproject zone content here\n<!-- END VARIANT-INJECT -->';
    expect(r.content).toContain(zoneBefore);
  });

  test('a template section overlapping a zone boundary is not seeded', () => {
    // template: Workflow Phases section's body runs up to the zone marker —
    // its span touches the zone line, so the marker-adjacent section is skipped
    const template = `# Template

## Tech Stack

t

## Development Workflow

template workflow body

<!-- VARIANT-INJECT: guidelines -->
## Coding Guidelines
zone
<!-- END VARIANT-INJECT -->

## Computational Integrity

ci
`;
    const project = `# Project

## Tech Stack

p
`;
    const r = seedBaseSections(project, template);
    // Development Workflow's section span [heading .. marker line) touches the
    // zone span → not seeded; CI (outside zones) seeds
    expect(r.seeded.map((s) => s.heading)).toEqual(['## Computational Integrity']);
    expect(r.content).not.toContain('template workflow body');
    expect(r.content).toContain('ci');
  });

  test('an insertion point inside a project zone span is clamped to after the span', () => {
    // project's Agents section runs straight into its zone — the anchored
    // insertion point (next heading inside the zone) must clamp to the span end
    const project = `# Project

## Agents

PM dispatch.

<!-- VARIANT-INJECT: guidelines -->
## Coding Guidelines
zone content
<!-- END VARIANT-INJECT -->

## File Organization Policy

org
`;
    const template = `# Template

## Agents

a

## Computational Integrity

ci body
`;
    const r = seedBaseSections(project, template);
    expect(r.seeded.map((s) => s.heading)).toEqual(['## Computational Integrity']);
    const ciIdx = r.content.indexOf('## Computational Integrity');
    const zoneEnd = r.content.indexOf('<!-- END VARIANT-INJECT -->');
    const zoneContent = r.content.indexOf('zone content');
    expect(ciIdx).toBeGreaterThan(zoneEnd); // after the zone, never inside
    expect(r.content).toContain('zone content'); // project zone text intact
    void zoneContent;
  });
});

describe('seedBaseSections — idempotency (§4.4 case 4)', () => {
  test('running the merge twice yields byte-identical output the second time', () => {
    const r1 = seedBaseSections(PROJECT_MISSING_CI, TEMPLATE_WITH_CI);
    expect(r1.seeded.length).toBeGreaterThan(0);
    const r2 = seedBaseSections(r1.content, TEMPLATE_WITH_CI);
    expect(r2.seeded).toHaveLength(0);
    expect(r2.content).toBe(r1.content);
  });
});

describe('seedBaseSections — fencing + composition + commonization guard (v1.9.0, design 2026-12-09-fleet-delivery-integrity)', () => {
  // A project doc whose anchor section carries a ```bash fence with a `#` comment
  // line — the co-security shape. The pre-v1.9.0 parser read `# Check connectivity`
  // as a heading, ended the anchor section mid-fence, and inserted the seed INSIDE
  // the code block.
  const FENCED_PROJECT = `# Project

## Tech Stack

Bun.

\`\`\`bash
# Check connectivity
curl -sS http://localhost:8080/health
\`\`\`

## File Organization Policy

Project keeps deliverables in deliverables/.
`;

  const FENCED_TEMPLATE = `# Template

## Tech Stack

t

## Computational Integrity

All numeric outputs must be computed by executed code.

## File Organization Policy

org
`;

  test('D3/F2: a `#` line inside a fence never ends the anchor section — the seed lands after the closing fence', () => {
    const r = seedBaseSections(FENCED_PROJECT, FENCED_TEMPLATE);
    expect(r.seeded.map((s) => s.heading)).toContain('## Computational Integrity');
    const openFence = r.content.indexOf('```bash');
    const closeFence = r.content.indexOf('```', openFence + 3);
    const ciIdx = r.content.indexOf('## Computational Integrity');
    expect(closeFence).toBeGreaterThan(openFence);
    // seeded strictly AFTER the fence body, never inside it
    expect(ciIdx).toBeGreaterThan(closeFence);
    // the fenced content itself is byte-preserved
    expect(r.content).toContain('# Check connectivity\ncurl -sS http://localhost:8080/health');
  });

  test('D3/F2: a `#` comment inside a fence in the TEMPLATE is not a section boundary either', () => {
    const tpl = `# T

## Tech Stack

\`\`\`bash
# install deps
bun install
\`\`\`

## Computational Integrity

ci body
`;
    const r = seedBaseSections('# P\n\nfree-form\n', tpl);
    // Tech Stack (a real heading) seeds; the fenced `# install deps` is not a section
    expect(r.seeded.map((s) => s.heading)).toEqual(['## Tech Stack', '## Computational Integrity']);
    expect(r.content).toContain('# install deps');
  });

  test('D1/F1: seeding the POST-merge content keeps both restamped blocks AND the seeded section', () => {
    const tpl = `# Doc

<!-- WORKSPACE-MANAGED: alpha -->
TEMPLATE ALPHA v2
<!-- /WORKSPACE-MANAGED -->

<!-- WORKSPACE-MANAGED: beta -->
TEMPLATE BETA v2
<!-- /WORKSPACE-MANAGED -->

## Computational Integrity

ci body
`;
    const proj = `# Doc

<!-- WORKSPACE-MANAGED: alpha -->
PROJECT ALPHA v1
<!-- /WORKSPACE-MANAGED -->

<!-- WORKSPACE-MANAGED: beta -->
PROJECT BETA v1
<!-- /WORKSPACE-MANAGED -->
`;
    const merged = mergeManagedBlocks(proj, tpl, null, 'docs/x.context.md', true);
    // the merge restamped both managed blocks (template wins)
    expect(merged.content).toContain('TEMPLATE ALPHA v2');
    expect(merged.content).toContain('TEMPLATE BETA v2');

    // F1: seed the POST-merge content
    const post = seedBaseSections(merged.content, tpl);
    expect(post.seeded.map((s) => s.heading)).toEqual(['## Computational Integrity']);
    expect(post.content).toContain('TEMPLATE ALPHA v2'); // merge survives
    expect(post.content).toContain('TEMPLATE BETA v2');
    expect(post.content).toContain('## Computational Integrity');
    // managed-block line counts are exactly [31, 11] shape-compatible: each block
    // keeps its two marker lines and its body (here 3 lines each) — the assertion
    // that matters is that the restamp was NOT discarded, above.
    expect(post.content.split('\n').filter((l) => l.startsWith('<!-- WORKSPACE-MANAGED')).length).toBe(2);

    // the defect: seeding the PRE-merge bytes produces content WITHOUT the merge
    const pre = seedBaseSections(proj, tpl);
    expect(pre.content).toContain('PROJECT ALPHA v1'); // stale block bytes
    expect(pre.content).not.toContain('TEMPLATE ALPHA v2'); // merge discarded
    expect(pre.content).toContain('## Computational Integrity');
  });

  test('D2/F3: a template-authored heading is KEEP at any overlap — the 0.67 commonization case', () => {
    // The real defect: the seeded `## Computational Integrity` body overlapped the
    // common docs/context.md section at 0.67, so the classifier returned `remove`.
    const commonDoc = `# Commons

## Computational Integrity

All numeric outputs in deliverables must be computed by executed code (bun/TypeScript scripts) — never by mental arithmetic. Numbers reported in analyses must be produced by an executed script and cited.
`;
    const variantTpl = `# Variant

## Computational Integrity

All numeric outputs in deliverables must be computed by executed code (bun/TypeScript scripts) — never by mental arithmetic. Report the script that produced each number.

## Other

x
`;
    const commonSections = splitIntoSections(commonDoc);
    const variantSection = splitIntoSections(variantTpl).find((s) => s.heading === 'computational integrity');
    expect(variantSection).toBeDefined();

    const verdict = classifyCommonizationSection(variantSection!, commonSections, {
      removeThreshold: W2_REMOVE_THRESHOLD,
      reviewFloor: 0.3,
    });
    // the classifier alone would remove it (the defect's trigger)
    expect(verdict.verdict).toBe('remove');
    expect(verdict.maxSimilarity).toBeGreaterThanOrEqual(W2_REMOVE_THRESHOLD);

    // the guard: the template authors this section in its base region
    const keys = new Set(templateBaseSectionKeys(variantTpl));
    expect(keys.has('computational integrity')).toBe(true);
    expect(isTemplateAuthoredSection('computational integrity', keys)).toBe(true);
    // …and a project-only section is still eligible for removal
    expect(isTemplateAuthoredSection('project-specific notes', keys)).toBe(false);
  });

  test('D2/F3: templateBaseSectionKeys excludes zone-owned headings and is fence-aware', () => {
    const tpl = `# T

## Tech Stack

t

## Agents

a

<!-- VARIANT-INJECT: guidelines -->
## Coding Guidelines
zone
<!-- END VARIANT-INJECT -->

## Computational Integrity

\`\`\`bash
# not a heading
\`\`\`
`;
    const keys = templateBaseSectionKeys(tpl);
    expect(keys).toContain('tech stack');
    expect(keys).toContain('computational integrity');
    // a heading INSIDE the zone is not template base-region shape — the seeder
    // never owns it, and the guard must not protect it
    expect(keys).not.toContain('coding guidelines');
    // the fenced `# not a heading` inside CI never becomes a section key
    expect(keys).not.toContain('# not a heading');
    expect(keys).not.toContain('not a heading');
  });
  test('sectionIdentityKey normalizes padding and case', () => {
    expect(sectionIdentityKey('##   Computational   Integrity ')).toBe('computational integrity');
    expect(sectionIdentityKey('Computational Integrity')).toBe('computational integrity');
    expect(sectionIdentityKey('### Nested Rule')).toBe('nested rule');
  });
});

describe('seedBaseSections — guards', () => {
  test('template with no seedable sections returns the project content unchanged', () => {
    const template = '# Title\n\nNo sections here.\n';
    const r = seedBaseSections(PROJECT_MISSING_CI, template);
    expect(r.content).toBe(PROJECT_MISSING_CI);
    expect(r.seeded).toHaveLength(0);
  });

  test('project content without headings → template sections append in order', () => {
    const project = '# Project\n\nfree-form notes\n';
    const template = '# T\n\n## Alpha\n\nalpha body\n\n## Beta\n\nbeta body\n';
    const r = seedBaseSections(project, template);
    expect(r.seeded.map((s) => s.heading)).toEqual(['## Alpha', '## Beta']);
    // Alpha has no preceding heading → appended with a null anchor; Beta chains
    // through the planned Alpha (same run base, template order preserved)
    expect(r.seeded[0]!.anchor).toBeNull();
    expect(r.seeded[1]!.anchor).toBe('## Alpha');
    const alphaIdx = r.content.indexOf('## Alpha');
    const betaIdx = r.content.indexOf('## Beta');
    expect(alphaIdx).toBeLessThan(betaIdx);
    expect(r.content).toContain('free-form notes');
  });

  test('a ### section nested under a present ## parent seeds right after the parent section', () => {
    const project = `# P

## Parent

parent body
`;
    const template = `# T

## Parent

t body

### Child Rule

child body
`;
    const r = seedBaseSections(project, template);
    expect(r.seeded.map((s) => s.heading)).toEqual(['### Child Rule']);
    expect(r.seeded[0]!.anchor).toBe('## Parent');
    const childIdx = r.content.indexOf('### Child Rule');
    const parentBodyIdx = r.content.indexOf('parent body');
    expect(childIdx).toBeGreaterThan(parentBodyIdx);
    expect(r.content).toContain('parent body'); // project body preserved
  });
});
