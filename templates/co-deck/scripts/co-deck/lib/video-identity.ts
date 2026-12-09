// @version 1.0.0
// v1.0.0 (2026-12-09, ADR-0002 gate 1 amendment): first version. ID-bound
// staged-file selection + oEmbed identity verdict, extracted from
// download-videos.ts so the binding rules are unit-testable without a network
// or a real QuickDL clone.
//
// video-identity.ts — bind a downloaded file to the video id it came from.
//
// ADR-0002 Context item 1 records the defect this module exists to prevent:
// `download_all_videos.py` treated "the newest mp4 in the downloader's temp
// folder" as the requested video, so one deck slide shipped a terminal
// recording in place of its clip. Gate 1 (identity) therefore requires the
// stored file to match the referenced video id — never the newest file.
//
// Two independent checks, both fail-closed:
//   1. selectStagedFile()  — the staged basename must EQUAL the video id
//      (the downloader is invoked with --id-names → yt-dlp outtmpl
//      '%(id)s.%(ext)s'). No id match → null, and the caller must not bind.
//   2. verifyOembedIdentity() — the id's oEmbed payload must name that same id
//      in its embed src; a mismatch refuses the file, an unreachable oEmbed
//      reports `unverified` so the caller can warn instead of guessing.

import { existsSync, readdirSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

/** Container extensions yt-dlp may leave for a merged video. */
export const VIDEO_EXTS = ['.mp4', '.mkv', '.webm', '.mov'] as const;

/**
 * True when `file` is a video container whose basename is exactly `id`.
 * YouTube ids are `[A-Za-z0-9_-]{11}`, so an exact string compare is safe and
 * intentionally stricter than a prefix/contains match: `abc123.mp4` must never
 * satisfy a request for `abc12`.
 */
export function isIdMatchedFile(file: string, id: string): boolean {
  const ext = extname(file);
  if (!(VIDEO_EXTS as readonly string[]).includes(ext.toLowerCase())) return false;
  return basename(file, ext) === id;
}

/**
 * Pick the id-matched staged filename from a directory listing.
 *
 * Deterministic: prefers `.mp4` (the merge_output_format QuickDL is configured
 * with), then the lexicographically first match, so a stale partial of the same
 * id can never win by recency. Returns null when nothing matches — the caller
 * must fail that video closed rather than bind another video's file.
 */
export function pickIdMatchedFile(files: readonly string[], id: string): string | null {
  const matches = files.filter((f) => isIdMatchedFile(f, id));
  if (matches.length === 0) return null;
  const mp4 = matches.filter((f) => f.toLowerCase().endsWith('.mp4'));
  const pool = (mp4.length > 0 ? mp4 : matches).slice().sort();
  return pool[0];
}

/** Resolve the id-matched staged path inside `stagingDir`, or null. */
export function selectStagedFile(stagingDir: string, id: string): string | null {
  if (!existsSync(stagingDir)) return null;
  let files: string[];
  try {
    files = readdirSync(stagingDir);
  } catch {
    return null;
  }
  const name = pickIdMatchedFile(files, id);
  return name ? join(stagingDir, name) : null;
}

export const OEMBED_ENDPOINT = 'https://www.youtube.com/oembed';

/** oEmbed request URL for a watch id. */
export function oembedUrl(id: string): string {
  const watch = `https://www.youtube.com/watch?v=${id}`;
  return `${OEMBED_ENDPOINT}?url=${encodeURIComponent(watch)}&format=json`;
}

export type OembedVerdict =
  | { status: 'match'; title: string }
  | { status: 'mismatch'; reason: string }
  | { status: 'unverified'; reason: string };

/** Minimal fetch surface so tests can inject a fake transport. */
export type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

interface OembedPayload {
  title?: unknown;
  html?: unknown;
}

/**
 * oEmbed identity check (ADR-0002 gate 1, the verification step the ADR
 * records). YouTube's oEmbed payload for a watch URL carries an embed `html`
 * fragment whose src names the video id plus a human title.
 *
 *   match       — embed src names this id; `title` is returned for the
 *                 operator's identity review (ADR Context item 3).
 *   mismatch    — the payload names a DIFFERENT video. Caller must refuse.
 *   unverified  — transport/HTTP/shape failure. Identity could not be proven,
 *                 so the caller must say so out loud; it is not a match.
 */
export async function verifyOembedIdentity(
  id: string,
  opts: { fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<OembedVerdict> {
  const fetchImpl = opts.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const timeoutMs = opts.timeoutMs ?? 8000;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller && timeoutMs > 0
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;
  try {
    const res = await fetchImpl(oembedUrl(id), controller ? { signal: controller.signal } : undefined);
    if (!res.ok) return { status: 'unverified', reason: `oEmbed HTTP ${res.status}` };
    const body = (await res.json()) as OembedPayload | null;
    const html = typeof body?.html === 'string' ? body.html : '';
    const title = typeof body?.title === 'string' ? body.title : '';
    if (!html && !title) {
      return { status: 'unverified', reason: 'oEmbed payload carried no html/title' };
    }
    if (html && !html.includes(`/embed/${id}`)) {
      return { status: 'mismatch', reason: `oEmbed embed src does not name ${id}` };
    }
    if (!title) return { status: 'unverified', reason: 'oEmbed payload carried no title' };
    return { status: 'match', title };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { status: 'unverified', reason: `oEmbed request failed: ${reason}` };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
