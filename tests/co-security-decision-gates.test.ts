import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { classifyProjectState, resolveDisposition, sha256Hex } from '../scripts/lib/upgrade-policy';
import { buildGraph } from '../scripts/generate-skill-graph';

const root = 'templates/co-security';
const gates = load(readFileSync(`${root}/decisions/gates.yaml`, 'utf8')) as any;
const types = load(readFileSync(`${root}/procedures/_output-types.yaml`, 'utf8')) as any;
const guide = readFileSync(`${root}/docs/user-guide.md`, 'utf8');

describe('co-security decision definitions', () => {
  test('new gates use declared inputs and the established decision vocabulary', () => {
    const ids = gates.gates.map((gate: any) => gate.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const [id, stage] of [['DG-AUTH-01', 'S1'], ['DG-NETWORK-01', 'S2']]) {
      const gate = gates.gates.find((entry: any) => entry.id === id);
      expect(gate.stage).toBe(stage);
      expect(gate.decider_agent).toBe('pm');
      expect(gate.record_kind).toBe('DEC');
      expect(gate.outcomes).toEqual(['proceed', 'rework']);
      for (const input of gate.inputs) expect(types.output_types[input]).toBeDefined();
    }
  });

  test('guidance records failure and N/A cases without claiming automated enforcement', () => {
    for (const phrase of ['expired', 'delegated hub registry', 'IPv4 and IPv6', 'wildcard',
      'exact service and host port', 'unresolved substitution', 'not-applicable',
      'not automatic network enforcement']) expect(guide).toContain(phrase);
    expect(guide).not.toContain('verify-authorization-gate.ts');
  });

  test('project gate changes conflict rather than being overwritten by changed template', () => {
    const baseline = 'gates:\n  - id: DG-SECURITY-01\n';
    const project = `${baseline}  - id: PROJECT-ONLY\n`;
    const template = `${baseline}  - id: DG-NETWORK-01\n`;
    const state = classifyProjectState('decisions/gates.yaml', project, template,
      { hash: sha256Hex(baseline), templateVersion: '0.0.0' });
    const result = resolveDisposition(state, 'decisions/gates.yaml', { adoptTemplate: new Set(), keepProject: new Set() } as any);
    expect(result.verdict).toBe('CONFLICT');
    expect(result.deliver).toBe(false);
  });

  test('declared external gate inputs are graph nodes without fabricated producer edges', () => {
    const graph = buildGraph();
    for (const type of ['engagement_scope', 'deployment_topology']) {
      const id = `output_type.${type}`;
      expect(graph.nodes.some(node => node.id === id && node.type === 'output_type')).toBe(true);
      expect(graph.edges.some(edge => edge.type === 'decides_on' && edge.to === id)).toBe(true);
      expect(graph.edges.some(edge => edge.type === 'produces' && edge.to === id)).toBe(false);
    }
  });
});
