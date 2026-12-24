/**
 * @version 1.0.0
 * End-to-end pins for the v2.2.0 surface checks of scripts/toolchain-check.ts
 * (ADR-0109 amendment, design 2026-12-02-runtime-ssot-and-bun-workspaces-design §9):
 * Dockerfile base images, setup-python read-step, .python-version, engines admit-the-pin.
 * Surface findings (tagged [surface:*]) FAIL by default since v2.3.0; --warn-surfaces opts back into WARN.
 */
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const GUARD = join(import.meta.dir, '..', '..', 'scripts', 'toolchain-check.ts');

function repo(files: Record<string, string>, toolchain = '{\n  "bun": "1.4.5",\n  "node": "26",\n  "python": "3.12"\n}\n'): string {
  const dir = mkdtempSync(join(tmpdir(), 'toolchain-surfaces-'));
  writeFileSync(join(dir, 'toolchain.json'), toolchain);
  writeFileSync(join(dir, '.tool-versions'), 'bun 1.4.5\nnode 26\npython 3.12\n');
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(dir, dirname(rel)), { recursive: true });
    writeFileSync(join(dir, rel), body);
  }
  return dir;
}

function run(dir: string, ...args: string[]) {
  const r = Bun.spawnSync({ cmd: ['bun', GUARD, ...args], cwd: dir, stdout: 'pipe', stderr: 'pipe' });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

describe('docker surface', () => {
  test('floating tags fail by default; --warn-surfaces downgrades to WARN', () => {
    const dir = repo({ Dockerfile: 'FROM oven/bun:1\nFROM node:22-slim\n' });
    const strict = run(dir);
    expect(strict.code).toBe(1);
    expect(strict.err).toContain('[surface:docker] Dockerfile:1');
    expect(strict.err).toContain('[surface:docker] Dockerfile:2');
    const warn = run(dir, '--warn-surfaces');
    expect(warn.code).toBe(0);
    expect(warn.out).toContain('[surface:docker] Dockerfile:1');
  });

  test('exact literal tags and a global ARG equal to the pin are clean', () => {
    const dir = repo({
      Dockerfile: 'ARG BUN_VERSION=1.4.5\nARG NODE_VERSION=26\nFROM oven/bun:${BUN_VERSION}-alpine AS a\nFROM node:${NODE_VERSION}-slim\nFROM python:3.12-slim\nFROM nousresearch/hermes-agent:v1\n',
    });
    const r = run(dir, '--strict-surfaces');
    expect(r.code).toBe(0);
    expect(r.out).not.toContain('[surface:docker]');
  });

  test('ARG default that drifted from the pin is flagged and --sync repairs it', () => {
    const dir = repo({ Dockerfile: 'ARG BUN_VERSION=1.4.4\nFROM oven/bun:${BUN_VERSION}\n' });
    expect(run(dir, '--warn-surfaces').out).toContain('ARG BUN_VERSION=1.4.4 != toolchain.json bun 1.4.5');
    const synced = run(dir, '--sync');
    expect(synced.code).toBe(0);
    expect(readFileSync(join(dir, 'Dockerfile'), 'utf8')).toContain('ARG BUN_VERSION=1.4.5');
  });

  test('a ${VAR} tag without a global ARG default is flagged', () => {
    const dir = repo({ Dockerfile: 'FROM oven/bun:${BUN_VERSION}\n' });
    expect(run(dir, '--warn-surfaces').out).toContain('no GLOBAL ARG default');
  });

  test('toolchain-exempt downgrades to WARN; an expired revisit date FAILS', () => {
    const live = repo({ Dockerfile: 'FROM node:22-slim # toolchain-exempt: native module rebuild check (revisit 2099-01-01)\n' });
    const ok = run(live, '--strict-surfaces');
    expect(ok.code).toBe(0);
    expect(ok.out).toContain('is exempt');
    const dead = repo({ Dockerfile: 'FROM node:22-slim # toolchain-exempt: native module rebuild check (revisit 2020-01-01)\n' });
    const bad = run(dead);
    expect(bad.code).toBe(1);
    expect(bad.err).toContain('expired');
  });

  test('the exemption marker on the comment line directly above a FROM works (Docker has no inline comments)', () => {
    const above = repo({
      Dockerfile: '# toolchain-exempt: native module rebuild check (revisit 2099-01-01)\nFROM node:22-slim AS node\n',
    });
    const r = run(above, '--strict-surfaces');
    expect(r.code).toBe(0);
    expect(r.out).toContain('is exempt');
    const expired = repo({ Dockerfile: '# toolchain-exempt: x (revisit 2020-01-01)\nFROM node:22-slim\n' });
    expect(run(expired).code).toBe(1);
  });

  test('a digest suffix does not hide the tag: the tag still has to follow the pin', () => {
    const digest = `@sha256:${'a'.repeat(64)}`;
    const ok = repo({ Dockerfile: `FROM oven/bun:1.4.5${digest}\nFROM python:3.12-slim${digest}\n` });
    expect(run(ok).out).not.toContain('[surface:docker]');
    const stale = repo({ Dockerfile: `FROM oven/bun:1.4.4${digest}\n` });
    expect(run(stale).code).toBe(1);
  });

  test('python image without a python key says to add the key', () => {
    const dir = repo({ Dockerfile: 'FROM python:3.12-slim\n' }, '{\n  "bun": "1.4.5"\n}\n');
    writeFileSync(join(dir, '.tool-versions'), 'bun 1.4.5\n');
    expect(run(dir, '--warn-surfaces').out).toContain('add the python key');
  });
});

describe('python surface', () => {
  const READ = [
    '      - name: Read pinned python toolchain',
    '        id: py-toolchain',
    '        shell: bash',
    '        run: echo "python=$(node -p "require(\'./toolchain.json\').python")" >> "$GITHUB_OUTPUT"',
  ];
  test('literal python-version WARNs; the read-step form is clean', () => {
    const literal = repo({ '.github/workflows/ci.yml': 'jobs:\n  a:\n    steps:\n      - uses: actions/setup-python@v6\n        with:\n          python-version: "3.12"\n' });
    expect(run(literal, '--warn-surfaces').out).toContain('[surface:python]');
    const good = repo({
      '.github/workflows/ci.yml': ['jobs:', '  a:', '    steps:', ...READ, '      - uses: actions/setup-python@v6', '        with:', '          python-version: ${{ steps.py-toolchain.outputs.python }}', ''].join('\n'),
    });
    const r = run(good);
    expect(r.out).not.toContain('[surface:python]');
  });

  test('.python-version must equal the key and --sync repairs only an existing file', () => {
    const dir = repo({ '.python-version': '3.11\n' });
    expect(run(dir, '--warn-surfaces').out).toContain('.python-version 3.11 != toolchain.json python 3.12');
    run(dir, '--sync');
    expect(readFileSync(join(dir, '.python-version'), 'utf8')).toBe('3.12\n');
    const none = repo({});
    run(none, '--sync');
    expect(() => readFileSync(join(none, '.python-version'), 'utf8')).toThrow();
  });
});

describe('engines surface', () => {
  test('ranges must admit the pin; floors are fine', () => {
    const dir = repo({
      'package.json': JSON.stringify({ engines: { bun: '1.4.4' } }),
      'svc/package.json': JSON.stringify({ engines: { bun: '<1.5', node: '>=18' } }),
      'old/package.json': JSON.stringify({ engines: { node: '<26' } }),
    });
    const out = run(dir, '--warn-surfaces').out;
    expect(out).toContain('[surface:engines] package.json: engines.bun "1.4.4" does not admit');
    expect(out).toContain('[surface:engines] old/package.json: engines.node "<26" does not admit');
    expect(out).not.toContain('svc/package.json');
  });

  test('requires-python floor above the pin WARNs', () => {
    const dir = repo({ 'pyproject.toml': '[project]\nrequires-python = ">=3.13"\n' });
    expect(run(dir, '--warn-surfaces').out).toContain('requires-python ">=3.13" does not admit');
  });
});
