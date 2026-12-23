/**
 * The office adapter runs only a binary that matches the recorded sha256.
 * @version 1.0.0
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const source = path.join(import.meta.dir, '..', '..', 'templates', 'co-work', 'scripts', 'office', 'lib');
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'office-bin-'));
const lib = path.join(project, 'scripts', 'office', 'lib');
fs.mkdirSync(lib, { recursive: true });
for (const file of ['paths.ts', 'errors.ts']) fs.copyFileSync(path.join(source, file), path.join(lib, file));
const bin = path.join(project, 'external', 'officecli', 'officecli');
fs.mkdirSync(path.dirname(bin), { recursive: true });
fs.writeFileSync(path.join(project, 'external-deps.json'), JSON.stringify({
  schema_version: 2,
  dependencies: [{ id: 'officecli', pin: 'v1.0.0', install_dir: 'external/officecli',
    checksum: createHash('sha256').update('engine').digest('hex') }],
}));
const { resolvePinnedBin } = await import(path.join(lib, 'paths.ts'));
afterAll(() => fs.rmSync(project, { recursive: true, force: true }));

describe('resolvePinnedBin', () => {
  test('accepts the recorded bytes and refuses a replacement that is already executable', () => {
    fs.writeFileSync(bin, 'engine', { mode: 0o755 });
    expect(resolvePinnedBin().manifestPin).toBe('v1.0.0');
    fs.writeFileSync(bin, 'replaced', { mode: 0o755 });
    expect(() => resolvePinnedBin()).toThrow('does not match');
  });
});
