#!/usr/bin/env bun
// @version 1.3.0 (T-20261218-007: cross-platform PATH delimiter/node resolution helpers)
// contained-run-env.test.ts — U-20261128-001: the env allowlist forwards
// PLAYWRIGHT_BROWSERS_PATH when the caller sets it (v1.2.0 pass-through, like
// BUN_INSTALL_CACHE_DIR), and the contained PATH carries the directory of the
// `node` resolved from the inherited PATH (not just the runtime's dir). The
// credential deny-list properties are re-pinned here so the new pass-through
// cannot regress them. Each test spawns the real CLI on a temporary git project
// (same harness as contained-run-manifest-dir.test.ts) and prints the child
// environment for pinning.
//
// v1.2.0 (2026-12-01, T-20261201-007): pins defaultPlaywrightBrowsersPath() across
// darwin, linux, and win32 (%LOCALAPPDATA%\ms-playwright + fallback).
//
// v1.1.0 (2026-11-30, design
// docs/designs/2026-11-30-fleet-browser-consolidation-design.md §4.3): the
// unset case is re-pinned — v1.3.0 defaults PLAYWRIGHT_BROWSERS_PATH to the
// canonical machine-global browser store (~/Library/Caches/ms-playwright on
// darwin, ~/.cache/ms-playwright elsewhere) instead of leaving it absent; a
// caller-set value still wins (first test unchanged).

import { afterAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

import { containedPath, defaultPlaywrightBrowsersPath, resolveNodeDir } from '../../scripts/contained-run.ts';
import { gitCleanEnv } from '../../scripts/lib/git-env.ts';
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from '../helpers/fixture-git.ts';

const SCRIPT = join(import.meta.dir, '..', '..', 'scripts', 'contained-run.ts');
const dirs: string[] = [];

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), 'contained-run-env-'));
  dirs.push(dir);
  assertCallerEnvSafeForGitFixtures(dir);
  spawnSync('git', ['init', '-q'], { cwd: dir, env: gitCleanEnv(), stdio: 'ignore' });
  assertFixtureGitIdentity(dir);
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'p', version: '1.0.0' })}\n`);
  mkdirSync(join(dir, 'node_modules'), { recursive: true });
  return dir;
}

// The child prints the env facts under pin as JSON on one line.
const PROBE = `console.log('ENVJSON:' + JSON.stringify({ path: process.env.PATH, pw: process.env.PLAYWRIGHT_BROWSERS_PATH ?? null, bunCache: process.env.BUN_INSTALL_CACHE_DIR ?? null, home: process.env.HOME ?? null, gh: process.env.GITHUB_TOKEN ?? null, ghToken: process.env.GH_TOKEN ?? null, npm: process.env.NPM_TOKEN ?? null }))`;

function run(dir: string, extraEnv: Record<string, string>): { exit: number; env: Record<string, string | null> } {
  const r = spawnSync('bun', [SCRIPT, '--project', dir, '--', process.execPath, '-e', PROBE], {
    encoding: 'utf-8',
    timeout: 120000,
    env: { ...process.env, ...extraEnv },
  });
  const out = `${r.stdout}${r.stderr}`;
  const line = out.split('\n').find((l) => l.startsWith('ENVJSON:'));
  expect(line, `child did not print ENVJSON (exit ${r.status}): ${out.slice(0, 400)}`).toBeDefined();
  return { exit: r.status ?? -1, env: JSON.parse(line!.slice('ENVJSON:'.length)) };
}

function resolveNodeDirForTest(): string | null {
  const p = Bun.which('node');
  return p ? dirname(p) : null;
}

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe('contained-run — env allowlist (U-20261128-001)', () => {
  test('PLAYWRIGHT_BROWSERS_PATH is forwarded when the caller sets it', () => {
    const dir = project();
    const { exit, env } = run(dir, { PLAYWRIGHT_BROWSERS_PATH: '/tmp/contained-run-env-test-browsers' });
    expect(exit).toBe(0);
    expect(env.pw).toBe('/tmp/contained-run-env-test-browsers');
  });

  test('PLAYWRIGHT_BROWSERS_PATH defaults to the canonical store when the caller does not set it (v1.3.1)', () => {
    const dir = project();
    const { exit, env } = run(dir, { PLAYWRIGHT_BROWSERS_PATH: '' });
    expect(exit).toBe(0);
    expect(env.pw).toBe(defaultPlaywrightBrowsersPath());
  });

  test('defaultPlaywrightBrowsersPath resolves canonical store for darwin, linux, and win32 (T-20261201-007)', () => {
    expect(defaultPlaywrightBrowsersPath('darwin', '/Users/dev')).toBe('/Users/dev/Library/Caches/ms-playwright');
    expect(defaultPlaywrightBrowsersPath('linux', '/home/dev')).toBe('/home/dev/.cache/ms-playwright');
    expect(defaultPlaywrightBrowsersPath('win32', 'C:\\Users\\dev', 'C:\\Users\\dev\\AppData\\Local')).toBe(
      'C:\\Users\\dev\\AppData\\Local\\ms-playwright',
    );
    expect(defaultPlaywrightBrowsersPath('win32', 'C:\\Users\\dev', null)).toBe(
      'C:\\Users\\dev\\AppData\\Local\\ms-playwright',
    );
    expect(defaultPlaywrightBrowsersPath('win32', 'C:\\Users\\dev', '')).toBe(
      'C:\\Users\\dev\\AppData\\Local\\ms-playwright',
    );
  });

  test('BUN_INSTALL_CACHE_DIR pass-through is unchanged', () => {
    const dir = project();
    const { exit, env } = run(dir, { BUN_INSTALL_CACHE_DIR: '/tmp/contained-run-env-test-bun-cache' });
    expect(exit).toBe(0);
    expect(env.bunCache).toBe('/tmp/contained-run-env-test-bun-cache');
  });

  test('the contained PATH carries the node dir resolved from the inherited PATH', () => {
    const nodeDir = resolveNodeDirForTest();
    if (!nodeDir) {
      console.log('skip: node not resolvable in the test environment');
      return;
    }
    const dir = project();
    const { exit, env } = run(dir, {});
    expect(exit).toBe(0);
    const parts = (env.path ?? '').split(delimiter);
    expect(parts).toContain(nodeDir);
  });

  test('HOME is still the scratch dir, never the caller home', () => {
    const dir = project();
    const { exit, env } = run(dir, {});
    expect(exit).toBe(0);
    expect(env.home).toContain('contained-home-');
    expect(env.home).not.toBe(process.env.HOME);
  });
});

describe('contained-run — credential deny-list is unchanged alongside the new pass-through', () => {
  test('GITHUB_TOKEN / GH_TOKEN / NPM_TOKEN sentinels never reach the child', () => {
    const dir = project();
    const { exit, env } = run(dir, {
      GITHUB_TOKEN: 'sentinel-gh-system',
      GH_TOKEN: 'sentinel-gh-short',
      NPM_TOKEN: 'sentinel-npm',
      PLAYWRIGHT_BROWSERS_PATH: '/tmp/contained-run-env-test-browsers',
    });
    expect(exit).toBe(0);
    expect(env.gh).toBeNull();
    expect(env.ghToken).toBeNull();
    expect(env.npm).toBeNull();
    // The one sanctioned pass-through still works next to the denied set.
    expect(env.pw).toBe('/tmp/contained-run-env-test-browsers');
  });
});

describe('contained-run — cross-platform helpers (T-20261218-007)', () => {
  test('containedPath dedupes and joins with the platform delimiter', () => {
    expect(containedPath(['/a', undefined, '/a', '/b'], ':')).toBe('/a:/b');
    expect(containedPath(['C:\\a', '', 'C:\\b'], ';')).toBe('C:\\a;C:\\b');
    expect(containedPath([null, undefined])).toBe('');
  });

  test('resolveNodeDir uses the resolvable node binary directory', () => {
    const expected = Bun.which('node') ? dirname(Bun.which('node')!) : undefined;
    expect(resolveNodeDir()).toBe(expected);
  });
});
