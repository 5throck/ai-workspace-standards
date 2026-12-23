// static-guard.test.ts — what the deck tools' local servers may serve.
// @version 1.1.0
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveServable } from '../lib/static-guard.ts';

const base = mkdtempSync(join(tmpdir(), 'static-guard-'));
const root = join(base, 'deck');
mkdirSync(join(root, '.cache'), { recursive: true });
writeFileSync(join(root, 'deck.html'), 'ok');
writeFileSync(join(root, '.env'), 'x');
writeFileSync(join(root, '.cache', 'a.txt'), 'x');
writeFileSync(join(base, 'outside.txt'), 'x');
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('resolveServable', () => {
  test('serves a regular file inside the root', () => {
    expect(resolveServable(root, '/deck.html')).toEndWith('deck.html');
  });

  test('refuses dotfiles, traversal, directories and missing files', () => {
    for (const path of ['.env', '.cache/a.txt', '../outside.txt', '', 'missing.png']) {
      expect(resolveServable(root, path)).toBeNull();
    }
  });

  test.skipIf(process.platform === 'win32')('refuses a symlink that leaves the root', () => {
    symlinkSync(join(base, 'outside.txt'), join(root, 'link.txt'));
    expect(resolveServable(root, 'link.txt')).toBeNull();
  });

  test.skipIf(process.platform === 'win32')('refuses a visible symlink to a dotfile inside the root', () => {
    symlinkSync(join(root, '.env'), join(root, 'env.txt'));
    expect(resolveServable(root, 'env.txt')).toBeNull();
  });
});
