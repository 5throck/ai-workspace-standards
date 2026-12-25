/** Size of one workspace against its quota. Tool containers write straight into the mounted
 * folders, so the server measures instead of counting its own writes. */
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

/** Space that one file counts for: its length, or the blocks it takes when that is more. */
export const fileBytes = (s: { size: number; blocks?: number }): number => Math.max(s.size, (s.blocks ?? 0) * 512);

/** Removed or replaced while it was measured. */
const gone = (e: unknown) => ["ENOENT", "ENOTDIR"].includes((e as { code?: string }).code ?? "");

/** Bytes of all regular files below `dir`; links are not followed. Infinity when a folder or a
 * file cannot be read: what cannot be measured counts as over the quota. An entry that vanishes
 * is skipped by itself, so that the rest is still counted. */
export async function usedBytes(dir: string): Promise<number> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (e) {
    return gone(e) ? 0 : Infinity;
  }
  let total = 0;
  for (const d of entries) {
    const p = join(dir, d.name);
    try {
      if (d.isDirectory()) total += await usedBytes(p);
      else if (d.isFile()) total += fileBytes(await lstat(p));
    } catch (e) {
      if (!gone(e)) return Infinity;
    }
  }
  return total;
}

export function quotaMessage(quotaBytes: number, used: number): string {
  return used === Infinity
    ? "the workspace cannot be measured because a folder or file is not readable; nothing more can be stored"
    : `the workspace is over its quota of ${quotaBytes} bytes; delete files before you store more`;
}
