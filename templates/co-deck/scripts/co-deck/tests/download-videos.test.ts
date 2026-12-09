/**
 * download-videos.ts pins (U-20261105-007).
 *
 * Offline video fetch step for lecture decks. Pins the idempotency contract:
 * skip-if-exists (never re-downloads a good file), --check-only reports
 * without downloading, no-videoId slidedata is a clean no-op, and missing
 * QuickDL with pending downloads is a clear fatal (exit 1) — not a crash.
 *
 * v1.1.0 (2026-11-16, quickdl external): `selftest` pins — a fake MIT clone passes (exit 0), a non-MIT or incomplete clone fails (exit 1).
 *
 * v1.2.0 (2026-12-09, ADR-0002 gate 1 amendment): identity-binding pins.
 * The wrong-file defect (Context item 1: "the newest mp4 in the downloader's
 * temp folder") is now impossible by construction:
 *   - lib/video-identity unit pins — id-matched selection beats a NEWER wrong
 *     file, no id match returns null (fail closed), prefix matches do not count;
 *   - fake-QuickDL integration pins — two staged mp4s where a fresh `touch`
 *     makes the wrong one newest: the stored file is the id-matched one, and
 *     the staging folder is the clean per-video `<tmp>/<id>/` folder;
 *   - fail-closed pin — when only a wrong-named file is produced the script
 *     exits 2 and stores NOTHING (the YouTube fallback stays authoritative);
 *   - capability pin — a clone whose --help lacks `--id-names` is refused
 *     (exit 1) instead of falling back to name guessing;
 *   - oEmbed verdict pins — match / mismatch / HTTP failure / transport throw,
 *     with an injected fetch (no network).
 *
 * @version 1.2.0
 */
import { describe, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  pickIdMatchedFile,
  selectStagedFile,
  verifyOembedIdentity,
  type FetchLike,
} from '../lib/video-identity';

const TOOL = join(import.meta.dir, '..', 'download-videos.ts');

function makeProject(slides: Array<Record<string, unknown>>): string {
  const dir = mkdtempSync(join(tmpdir(), 'cdk-dlvid-'));
  mkdirSync(join(dir, 'project'), { recursive: true });
  writeFileSync(join(dir, 'project', 'slidedata.json'), JSON.stringify(slides));
  return dir;
}

function run(dir: string, extra: string[] = [], quickdlDir = join(dir, 'no-quickdl-here')) {
  // Isolate QuickDL: point it at a guaranteed-nonexistent dir so tests never
  // reach the real downloader (or the network) even on hosts that have it.
  // CDK_SKIP_OEMBED keeps the oEmbed identity call off the network.
  return spawnSync(
    'bun',
    [TOOL, '--project', join(dir, 'project'), '--assets-dir', join(dir, 'assets', 'videos'), '--quickdl-dir', quickdlDir, ...extra],
    { encoding: 'utf-8', env: { ...process.env, CDK_SKIP_OEMBED: '1' } },
  );
}

/**
 * Build a fake QuickDL clone: `<root>/cli.py`, `<root>/.venv/bin/python`
 * (executable shim). The shim copies every file from `srcDir` into the
 * `--output` dir it is given, then `touch`es every non-id-matched file so the
 * WRONG file is always the newest — the exact defect scenario. It also records
 * the output dir it was handed, and refuses to run without `--id-names`.
 */
function makeFakeQuickdl(
  root: string,
  opts: { srcDir?: string; advertiseIdNames?: boolean } = {},
): string {
  const src = opts.srcDir ?? join(root, 'src');
  mkdirSync(src, { recursive: true });
  const outLog = join(root, 'outdir.log');
  const helpLine = opts.advertiseIdNames === false
    ? 'usage: cli.py URL --output DIR'
    : 'usage: cli.py URL --output DIR [--id-names]';
  const script = `#!/bin/sh
if [ "$1" = "--help" ] || [ "$2" = "--help" ] || [ "$1" = "-h" ]; then
  echo "${helpLine}"
  exit 0
fi
case " $* " in
  *" --id-names "*) ;;
  *) echo "missing --id-names" >&2; exit 9 ;;
esac
url="$2"
dir="$4"
id="\${url##*v=}"
for f in "${src}"/*; do
  [ -e "$f" ] || continue
  cp "$f" "$dir/$(basename "$f")"
done
for f in "$dir"/*; do
  [ -e "$f" ] || continue
  b=$(basename "$f")
  b="\${b%.*}"
  if [ "$b" != "$id" ]; then touch "$f"; fi
done
printf '%s' "$dir" > "${outLog}"
exit 0
`;
  writeFileSync(join(root, 'cli.py'), '# fake quickdl cli\n');
  writeFileSync(join(root, 'requirements.txt'), 'yt-dlp\n');
  writeFileSync(join(root, 'LICENSE'), 'MIT License\n');
  const bin = join(root, '.venv', 'bin');
  mkdirSync(bin, { recursive: true });
  const python = join(bin, 'python');
  writeFileSync(python, script);
  chmodSync(python, 0o755);
  return outLog;
}

describe('download-videos (U-20261105-007)', () => {

  test('no videoId in slidedata is a clean no-op (exit 0)', () => {
    const d = makeProject([{ title: 'cover' }, { title: 'text' }]);
    const res = run(d);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('nothing to do');
    rmSync(d, { recursive: true, force: true });
  });

  test('--check-only reports missing videos without downloading (no QuickDL needed)', () => {
    const d = makeProject([{ videoId: 'abc12345678' }]);
    const res = run(d, ['--check-only']);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('MISS yt-abc12345678.mp4');
    rmSync(d, { recursive: true, force: true });
  });

  test('skip-if-exists: a present video above the size floor short-circuits (exit 0, no QuickDL)', () => {
    const d = makeProject([{ videoId: 'goodvid1234' }]);
    const videos = join(d, 'assets', 'videos');
    mkdirSync(videos, { recursive: true });
    writeFileSync(join(videos, 'yt-goodvid1234.mp4'), Buffer.alloc(200_000, 'x'));
    const res = run(d);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('already present');
    rmSync(d, { recursive: true, force: true });
  });

  test('undersized or missing local file with QuickDL absent is a clear fatal (exit 1)', () => {
    const d = makeProject([{ videoId: 'needdl9999' }]);
    const res = run(d);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('QuickDL not found');
    rmSync(d, { recursive: true, force: true });
  });

  test('mixed deck: present video skipped, missing one still requires QuickDL (exit 1)', () => {
    const d = makeProject([{ videoId: 'present01' }, { videoId: 'present02' }, { videoId: 'missing1' }]);
    const videos = join(d, 'assets', 'videos');
    mkdirSync(videos, { recursive: true });
    writeFileSync(join(videos, 'yt-present01.mp4'), Buffer.alloc(200_000, 'x'));
    writeFileSync(join(videos, 'yt-present02.mp4'), Buffer.alloc(50, 'x')); // undersized → pending
    const res = run(d);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('2 video(s) remain missing');
    rmSync(d, { recursive: true, force: true });
  });

  test('missing slidedata is a fatal with a clear message', () => {
    const d = mkdtempSync(join(tmpdir(), 'cdk-dlvid-empty-'));
    const res = spawnSync('bun', [TOOL, '--project', join(d, 'project')], { encoding: 'utf-8' });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('slidedata not found');
    rmSync(d, { recursive: true, force: true });
  });
  test('selftest passes for an MIT clone with cli.py + requirements.txt (exit 0)', () => {
    const d = mkdtempSync(join(tmpdir(), 'cdk-dlvid-st-'));
    writeFileSync(join(d, 'cli.py'), '# stub');
    writeFileSync(join(d, 'requirements.txt'), 'yt-dlp\n');
    writeFileSync(join(d, 'LICENSE'), 'MIT License\n\nCopyright (c) test');
    const res = spawnSync('bun', [TOOL, 'selftest', '--quickdl-dir', d], { encoding: 'utf-8' });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('selftest: OK');
    rmSync(d, { recursive: true, force: true });
  });

  test('selftest fails for a non-MIT or incomplete clone (exit 1)', () => {
    const d = mkdtempSync(join(tmpdir(), 'cdk-dlvid-st-bad-'));
    writeFileSync(join(d, 'LICENSE'), 'GNU AFFERO GENERAL PUBLIC LICENSE');
    const res = spawnSync('bun', [TOOL, 'selftest', '--quickdl-dir', d], { encoding: 'utf-8' });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('LICENSE is not MIT');
    expect(res.stderr).toContain('cli.py missing');
    rmSync(d, { recursive: true, force: true });
  });
});

describe('download-videos identity binding (ADR-0002 gate 1)', () => {

  test('unit: the id-matched file wins even when a wrong file is newer', () => {
    // sorted by name only — recency is never consulted
    expect(pickIdMatchedFile(['wrongvid001.mp4', 'rightvid001.mp4'], 'rightvid001')).toBe('rightvid001.mp4');
    expect(pickIdMatchedFile(['rightvid001.mp4', 'wrongvid001.mp4'], 'rightvid001')).toBe('rightvid001.mp4');
  });

  test('unit: no id match returns null; prefix/contains matches do not count', () => {
    expect(pickIdMatchedFile(['wrongvid001.mp4'], 'rightvid001')).toBeNull();
    expect(pickIdMatchedFile(['rightvid001-extra.mp4'], 'rightvid001')).toBeNull();
    expect(pickIdMatchedFile(['rightvid001.m4a', 'rightvid001.txt'], 'rightvid001')).toBeNull();
    expect(pickIdMatchedFile([], 'rightvid001')).toBeNull();
  });

  test('unit: selectStagedFile returns the absolute id-matched path, or null', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cdk-ident-'));
    writeFileSync(join(dir, 'wrongvid001.mp4'), 'wrong');
    expect(selectStagedFile(dir, 'rightvid001')).toBeNull();
    expect(selectStagedFile(join(dir, 'nope'), 'rightvid001')).toBeNull();
    writeFileSync(join(dir, 'rightvid001.mp4'), 'right');
    expect(selectStagedFile(dir, 'rightvid001')).toBe(join(dir, 'rightvid001.mp4'));
    rmSync(dir, { recursive: true, force: true });
  });

  test('integration: the stored file is the id-matched one, not the newest, in a per-id staging folder', () => {
    const d = makeProject([{ videoId: 'rightvid001' }]);
    const qd = join(d, 'quickdl');
    const src = join(qd, 'fx');
    mkdirSync(src, { recursive: true });
    // older file is the real one; the fake makes the wrong one newest
    writeFileSync(join(src, 'rightvid001.mp4'), 'RIGHT');
    writeFileSync(join(src, 'wrongvid001.mp4'), 'WRONG');
    const outLog = makeFakeQuickdl(qd, { srcDir: src });

    const res = run(d, [], qd);
    expect(res.status).toBe(0);

    const dest = join(d, 'assets', 'videos', 'yt-rightvid001.mp4');
    expect(existsSync(dest)).toBe(true);
    expect(readFileSync(dest, 'utf-8')).toBe('RIGHT');
    expect(existsSync(join(d, 'assets', 'videos', 'yt-wrongvid001.mp4'))).toBe(false);
    expect(res.stdout).toContain('yt-rightvid001.mp4');
    // clean per-video staging folder: <tmp>/<videoId>
    expect(basename(readFileSync(outLog, 'utf-8'))).toBe('rightvid001');
    rmSync(d, { recursive: true, force: true });
  });

  test('integration: fails closed (exit 2, nothing stored) when no id-matched file is produced', () => {
    const d = makeProject([{ videoId: 'rightvid001' }]);
    const qd = join(d, 'quickdl');
    const src = join(qd, 'fx');
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'wrongvid001.mp4'), 'WRONG');
    makeFakeQuickdl(qd, { srcDir: src });

    const res = run(d, [], qd);
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('no id-matched file in the staging dir');
    expect(res.stderr).toContain('wrongvid001.mp4');
    expect(existsSync(join(d, 'assets', 'videos', 'yt-rightvid001.mp4'))).toBe(false);
    expect(existsSync(join(d, 'assets', 'videos', 'yt-wrongvid001.mp4'))).toBe(false);
    rmSync(d, { recursive: true, force: true });
  });

  test('integration: a clone without --id-names is refused (exit 1), not name-guessed', () => {
    const d = makeProject([{ videoId: 'rightvid001' }]);
    const qd = join(d, 'quickdl');
    makeFakeQuickdl(qd, { advertiseIdNames: false });

    const res = run(d, [], qd);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('does not accept --id-names');
    expect(existsSync(join(d, 'assets', 'videos', 'yt-rightvid001.mp4'))).toBe(false);
    rmSync(d, { recursive: true, force: true });
  });
});

describe('verifyOembedIdentity (ADR-0002 gate 1)', () => {
  const ok = (body: unknown): FetchLike => async () => ({
    ok: true, status: 200, json: async () => body,
  });

  test('match: embed src names the id — title returned for identity review', async () => {
    const verdict = await verifyOembedIdentity('rightvid001', {
      fetchImpl: ok({ title: 'A real video', html: '<iframe src="https://www.youtube.com/embed/rightvid001?feature=oembed"></iframe>' }),
    });
    expect(verdict.status).toBe('match');
    if (verdict.status === 'match') expect(verdict.title).toBe('A real video');
  });

  test('mismatch: embed src names a different video', async () => {
    const verdict = await verifyOembedIdentity('rightvid001', {
      fetchImpl: ok({ title: 'Other', html: '<iframe src="https://www.youtube.com/embed/othervid001"></iframe>' }),
    });
    expect(verdict.status).toBe('mismatch');
  });

  test('unverified: HTTP failure and transport throw are reported, never a silent pass', async () => {
    const http = await verifyOembedIdentity('rightvid001', {
      fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }),
    });
    expect(http.status).toBe('unverified');
    const thrown = await verifyOembedIdentity('rightvid001', {
      fetchImpl: async () => { throw new Error('offline'); },
    });
    expect(thrown.status).toBe('unverified');
    if (thrown.status === 'unverified') expect(thrown.reason).toContain('offline');
  });
});
