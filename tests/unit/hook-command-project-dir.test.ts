/**
 * Regression pin for U-20261215-004: every hook command in root and template
 * settings that references a script path must resolve through the project root
 * (`${CLAUDE_PROJECT_DIR:-.}`, `$(git rev-parse --show-toplevel)`, or Gemini's
 * `$GEMINI_PROJECT_DIR` token, which Gemini CLI expands itself for both bash and
 * PowerShell), never a cwd-relative `bun scripts/...` path. Gemini hook commands
 * must not use the POSIX-only `${VAR:-default}` expansion (T-20261227-019).
 *
 * @version 1.0.0
 */
import { describe, test, expect } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '../..');
const TEMPLATES_DIR = join(ROOT, 'templates');

function collectCommands(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const item of node) collectCommands(item, out);
  } else if (node !== null && typeof node === 'object') {
    const record = node as Record<string, unknown>;
    if (typeof record.command === 'string') out.push(record.command);
    for (const value of Object.values(record)) collectCommands(value, out);
  }
  return out;
}

function settingsPaths(): string[] {
  const paths = ['.claude/settings.json', '.gemini/settings.json', '.codex/hooks.json', '.agents/hooks.json'];
  const relative = [...paths];
  const common = ['.claude/settings.json', '.gemini/settings.json', '.codex/hooks.json', '.agents/hooks.json'];
  for (const rel of common) {
    if (existsSync(join(TEMPLATES_DIR, 'common', rel))) relative.push(`templates/common/${rel}`);
  }
  for (const entry of readdirSync(TEMPLATES_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'common') continue;
    for (const rel of paths) {
      if (existsSync(join(TEMPLATES_DIR, entry.name, rel))) {
        relative.push(`templates/${entry.name}/${rel}`);
      }
    }
  }
  return relative;
}

const CWD_RELATIVE_SCRIPT = /(?:^|\s)bun\s+scripts\//;
const SCRIPT_REFERENCE = /scripts\/[\w./-]+\.(?:ts|cjs|mjs|js)/;

describe('hook commands resolve script paths through the project root (U-20261215-004)', () => {
  const paths = settingsPaths();

  test('root and common settings surfaces are included', () => {
    expect(paths).toContain('.claude/settings.json');
    expect(paths).toContain('templates/common/.claude/settings.json');
    expect(paths.length).toBeGreaterThanOrEqual(18);
  });

  for (const rel of paths) {
    test(`${rel} has no cwd-relative script hook commands`, () => {
      const parsed = JSON.parse(readFileSync(join(ROOT, rel), 'utf-8')) as unknown;
      const offending = collectCommands(parsed).filter(
        (command) => SCRIPT_REFERENCE.test(command) && CWD_RELATIVE_SCRIPT.test(command),
      );
      expect(offending).toEqual([]);
    });
  }

  const geminiPaths = paths.filter((rel) => rel.endsWith('.gemini/settings.json'));
  for (const rel of geminiPaths) {
    test(`${rel} uses a PowerShell-safe project-dir token`, () => {
      const parsed = JSON.parse(readFileSync(join(ROOT, rel), 'utf-8')) as unknown;
      const commands = collectCommands(parsed).filter((c) => SCRIPT_REFERENCE.test(c));
      expect(commands.length).toBeGreaterThan(0);
      for (const command of commands) {
        expect(command).not.toContain('${CLAUDE_PROJECT_DIR:-.');
        expect(command).toMatch(/\$(?:GEMINI_PROJECT_DIR|CLAUDE_PROJECT_DIR)\//);
      }
    });
  }
});
