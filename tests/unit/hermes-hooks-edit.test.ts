/**
 * Unit tests for scripts/helpers/hermes-hooks-edit.ts and the user-settings
 * installer command shape (T-20261227-016).
 *
 * @version 1.0.0
 */
import { describe, test, expect } from 'bun:test';
import { join } from 'node:path';
import {
  hasHermesGateguardHook,
  removeHermesGateguardHook,
  setHermesGateguardHook,
} from '../../scripts/helpers/hermes-hooks-edit.ts';
import { buildHermesHookCommand, hermesConfigPath } from '../../scripts/install-hermes-hooks.ts';

const COMMAND = '"C:/tools/bun" "C:/ws/scripts/hooks/gateguard-fact-force.ts" --platform hermes';

describe('Hermes GateGuard config editor (T-20261227-016)', () => {
  test('adds a hooks.pre_tool_call entry to an empty file', () => {
    const after = setHermesGateguardHook('', { command: COMMAND });
    expect(hasHermesGateguardHook(after)).toBe(true);
    expect(after).toContain('pre_tool_call:');
    expect(after).toContain('matcher: "write_file|patch"');
    expect(after).toContain('--platform hermes');
    expect(after).toContain('fail_closed: false');
  });

  test('preserves other config and comments byte-for-byte', () => {
    const before = [
      '# Hermes user config',
      'model: gpt-4',
      'display:',
      '  theme: dark',
      '',
      'hooks:',
      '  post_tool_call:',
      '    - matcher: "write_file|patch"',
      '      command: "~/bin/lint.sh"',
      '',
      'approvals:',
      '  mode: manual',
      '',
    ].join('\n');
    const after = setHermesGateguardHook(before, { command: COMMAND });
    expect(after).toContain('# Hermes user config');
    expect(after).toContain('post_tool_call:');
    expect(after).toContain('command: "~/bin/lint.sh"');
    expect(after).toContain('approvals:\n  mode: manual');
    expect(hasHermesGateguardHook(after)).toBe(true);
  });

  test('creates hooks: when absent without touching the rest', () => {
    const before = 'model: gpt-4\n# keep me\n';
    const after = setHermesGateguardHook(before, { command: COMMAND });
    expect(after).toContain('model: gpt-4\n# keep me\n');
    expect(after).toContain('hooks:\n  pre_tool_call:');
    expect(hasHermesGateguardHook(after)).toBe(true);
  });

  test('is idempotent', () => {
    const once = setHermesGateguardHook('model: gpt-4\n', { command: COMMAND });
    expect(setHermesGateguardHook(once, { command: COMMAND })).toBe(once);
  });

  test('replaces the existing GateGuard entry in place (no duplicate)', () => {
    const once = setHermesGateguardHook('model: gpt-4\n', { command: COMMAND });
    const updated = setHermesGateguardHook(once, { command: COMMAND.replace('C:/tools/bun', 'C:/new/bun') });
    expect(updated.match(/gateguard-fact-force\.ts/g)).toHaveLength(1);
    expect(updated).toContain('C:/new/bun');
  });

  test('removes only the GateGuard entry, restores the original document shape', () => {
    const before = [
      'model: gpt-4',
      '',
      'hooks:',
      '  pre_tool_call:',
      '    - matcher: "terminal"',
      '      command: "~/bin/block.sh"',
      '',
    ].join('\n');
    const added = setHermesGateguardHook(before, { command: COMMAND });
    const removed = removeHermesGateguardHook(added);
    expect(hasHermesGateguardHook(removed)).toBe(false);
    expect(removed).toContain('matcher: "terminal"');
    expect(removed).toContain('command: "~/bin/block.sh"');
    expect(removed).not.toContain('gateguard-fact-force.ts');
  });

  test('removal deletes a hooks block it created', () => {
    const added = setHermesGateguardHook('model: gpt-4\n', { command: COMMAND });
    const removed = removeHermesGateguardHook(added);
    expect(hasHermesGateguardHook(removed)).toBe(false);
    expect(removed).not.toContain('pre_tool_call');
    expect(removed).not.toContain('hooks:');
    expect(removed).toContain('model: gpt-4');
  });

  test('installer builds a shell-safe command and resolves the HERMES_HOME seam', () => {
    const cmd = buildHermesHookCommand('/usr/local/bin/bun', '/ws/with space/scripts/hooks/gateguard-fact-force.ts');
    expect(cmd).toContain('"/ws/with space/scripts/hooks/gateguard-fact-force.ts"');
    expect(cmd).toContain('--platform hermes');
    expect(hermesConfigPath({ env: { HERMES_HOME: '/tmp/h' }, homedir: () => '/home/u' })).toBe(join('/tmp/h', 'config.yaml'));
    expect(hermesConfigPath({ env: {}, homedir: () => '/home/u', platform: 'linux' })).toBe(join('/home/u', '.hermes', 'config.yaml'));
  });

  test('CRLF files keep CRLF endings', () => {
    const before = 'model: gpt-4\r\nhooks:\r\n  pre_tool_call:\r\n    - matcher: terminal\r\n      command: echo hi\r\n';
    const after = setHermesGateguardHook(before, { command: COMMAND });
    expect(after.replace(/\r\n/g, '')).not.toContain('\n');
    expect(hasHermesGateguardHook(after)).toBe(true);
  });
});
