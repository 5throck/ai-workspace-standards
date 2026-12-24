/** Size of one workspace against its quota. Tool containers write straight into the mounted
 * folders, so the server measures instead of counting its own writes. */
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

/** Bytes of all regular files below `dir`; links are not followed. Infinity when a folder or a
 * file cannot be read: what cannot be measured counts as over the quota. */
export async function usedBytes(dir: string): Promise<number> {
  let total = 0;
  try {
    for (const d of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, d.name);
      if (d.isDirectory()) total += await usedBytes(p);
      else if (d.isFile()) total += (await lstat(p)).size;
    }
  } catch (e) {
    const code = (e as { code?: string }).code;
    // Removed or replaced while it was measured.
    if (code !== "ENOENT" && code !== "ENOTDIR") return Infinity;
  }
  return total;
}

export function quotaMessage(quotaBytes: number, used: number): string {
  return used === Infinity
    ? "the workspace cannot be measured because a folder or file is not readable; nothing more can be stored"
    : `the workspace is over its quota of ${quotaBytes} bytes; delete files before you store more`;
}
