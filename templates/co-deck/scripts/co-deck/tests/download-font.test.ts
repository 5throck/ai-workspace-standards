// download-font.test.ts — archive verification fails closed.
// @version 1.0.0
import { describe, expect, mock, test } from 'bun:test';
import { createHash } from 'node:crypto';

mock.module('fflate', () => ({ unzipSync: () => ({}) }));
const { verifySha256 } = await import('../download-font.ts');

const bytes = new TextEncoder().encode('archive');
const spec = { name: 'X', url: 'https://example.test/x.zip', headers: {}, extract: 'ttf', files: {} };

describe('verifySha256', () => {
  test('refuses an archive with no pinned checksum unless explicitly allowed', () => {
    expect(() => verifySha256(bytes, spec)).toThrow('cannot be verified');
    expect(() => verifySha256(bytes, spec, true)).not.toThrow();
  });

  test('accepts a match and refuses a mismatch even when unverified is allowed', () => {
    const good = createHash('sha256').update(bytes).digest('hex');
    expect(() => verifySha256(bytes, { ...spec, expected_sha256: good })).not.toThrow();
    expect(() => verifySha256(bytes, { ...spec, expected_sha256: '0'.repeat(64) }, true)).toThrow('mismatch');
  });
});
