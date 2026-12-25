/** Size and number of entries of one workspace against its limits. Tool containers write straight
 * into the mounted folders, so the server measures instead of counting its own writes. */
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";

export interface Usage {
  /** Bytes of the regular files. */
  bytes: number;
  /** Every entry: files, folders and links. */
  files: number;
}

/** Folders below the measured one; a deeper tree counts as not measurable. */
const MAX_DEPTH = 100;

/** Space that one file counts for: its length, or the blocks it takes when that is more. */
export const fileBytes = (s: { size: number; blocks?: number }): number => Math.max(s.size, (s.blocks ?? 0) * 512);

/** Removed or replaced (by a file or a link) while it was measured. */
const gone = (e: unknown) => ["ENOENT", "ENOTDIR", "ELOOP"].includes((e as { code?: string }).code ?? "");

export const above = (u: Usage, max: Usage): boolean => u.bytes > max.bytes || u.files > max.files;

/** Adds the folder `path` to `total`. False when a part of it cannot be measured. */
async function walk(path: string | Buffer, depth: number, total: Usage, stop: Usage | undefined): Promise<boolean> {
  if (depth > MAX_DEPTH) return false;
  let folder;
  try {
    // A link in the place of a folder is not followed.
    if (process.platform !== "win32") folder = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    // On Linux the children are reached through the open folder, so that a folder that is
    // swapped for a link during the measurement is not followed either. Other platforms are for
    // development only and use the path.
    const base = process.platform === "linux" ? `/proc/self/fd/${folder!.fd}` : path;
    // Names are read as bytes: a name that is not valid UTF-8 does not survive as a string.
    const prefix = Buffer.concat([Buffer.from(base), Buffer.from("/")]);
    for (const name of await readdir(base, { encoding: "buffer" })) {
      total.files++;
      const p = Buffer.concat([prefix, name]);
      let entry;
      try {
        entry = await lstat(p);
      } catch (e) {
        if (!gone(e)) return false;
        continue;
      }
      if (entry.isFile()) total.bytes += fileBytes(entry);
      if (stop && above(total, stop)) return true;
      if (entry.isDirectory() && !(await walk(p, depth + 1, total, stop))) return false;
      if (stop && above(total, stop)) return true;
    }
    return true;
  } catch (e) {
    return gone(e);
  } finally {
    await folder?.close();
  }
}

/** What lies below `dir`; links are not followed. Both values are Infinity when a folder or a
 * file cannot be read, or the tree is too deep: what cannot be measured counts as over the limit.
 * An entry that vanishes is skipped by itself, so that the rest is still counted. With `stop`, the
 * measurement ends as soon as one value is above it. */
export async function usage(dir: string, stop?: Usage): Promise<Usage> {
  const total = { bytes: 0, files: 0 };
  return (await walk(dir, 0, total, stop)) ? total : { bytes: Infinity, files: Infinity };
}

/** The text for the user; `reached` holds the values that are over their limit. */
export function quotaMessage(max: Usage, reached: Usage): string {
  if (reached.bytes === Infinity || reached.files === Infinity) {
    return "the workspace cannot be measured because a folder or file is not readable or folders are nested too deeply; nothing more can be stored";
  }
  return reached.bytes > max.bytes
    ? `the workspace is over its quota of ${max.bytes} bytes; delete files before you store more`
    : `the workspace is over its limit of ${max.files} files and folders; delete files before you store more`;
}
