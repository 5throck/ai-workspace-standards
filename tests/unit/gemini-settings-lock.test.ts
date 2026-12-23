/**
 * Every delivered Gemini settings file keeps the approval-mode lock that
 * templates/common declares.
 * @version 1.0.0
 */
import { describe, expect, test } from 'bun:test';
import * as fs from 'node:fs';
import * as path from 'node:path';

const templates = path.join(import.meta.dir, '..', '..', 'templates');
const read = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));
const common = read(path.join(templates, 'common', '.gemini', 'settings.json'));
const variants = fs
  .readdirSync(templates)
  .filter((name) => fs.existsSync(path.join(templates, name, 'variant.json')))
  .map((name) => path.join(templates, name, '.gemini', 'settings.json'))
  .filter((file) => fs.existsSync(file));

describe('Gemini approval-mode lock parity', () => {
  test('common declares the lock', () => {
    expect(common.general?.defaultApprovalMode).toBe('default');
    expect(common.security?.disableYoloMode).toBe(true);
  });

  test.each(variants)('%s matches common', (file) => {
    const settings = read(file);
    expect(settings.general?.defaultApprovalMode).toBe(common.general.defaultApprovalMode);
    expect(settings.security?.disableYoloMode).toBe(common.security.disableYoloMode);
  });
});
