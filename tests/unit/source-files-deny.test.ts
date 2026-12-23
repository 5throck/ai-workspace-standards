/**
 * Local settings and key stores never leave a source project.
 * @version 1.0.0
 */
import { describe, expect, test } from 'bun:test';
import { isDeniedSourcePath } from '../../scripts/lib/source-files.ts';

describe('isDeniedSourcePath — local settings and key stores', () => {
  test.each([
    '.claude/settings.local.json', '.gemini/settings.local.json', 'sub/.gemini/settings.local.json',
    '.mcp.local.json', 'certs/client.p12', 'certs/CLIENT.PFX',
  ])('denies %s', (p) => expect(isDeniedSourcePath(p)).toBe(true));

  test.each(['.gemini/settings.json', '.mcp.json', 'docs/pfx.md'])('keeps %s', (p) =>
    expect(isDeniedSourcePath(p)).toBe(false));
});
