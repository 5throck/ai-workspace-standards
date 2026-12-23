// static-guard.ts — path resolution for the deck tools' local static servers.
// @version 1.0.0
import { realpathSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';

/**
 * Resolve a decoded URL path to a regular file under `root`. Returns null for
 * dotfiles and dot-directories, paths leaving the root, symlinks whose target
 * is outside the root, and anything that is not an existing file.
 */
export function resolveServable(root: string, urlPath: string): string | null {
  const segments = urlPath.split(/[\\/]/).filter(Boolean);
  if (urlPath.includes('\0') || segments.some((s) => s.startsWith('.'))) return null;
  try {
    const realRoot = realpathSync(root);
    const real = realpathSync(resolve(root, ...segments));
    return real.startsWith(realRoot + sep) && statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
}
