/** Script hash manifest: build, load, verify. A script runs only when every file of its bundle
 * still has the recorded content, because scripts import each other. */
import { closeSync, constants, openSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { WorkspaceConfig } from "./config";
import { ToolError } from "./paths";

export interface Manifest {
  variant: string;
  bundleHash: string;
  files: Record<string, string>; // path -> sha256
}

const HASH_RE = /^[0-9a-f]{64}$/;
const sha256 = (data: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(data).digest("hex");

function hashFile(path: string): string {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return sha256(readFileSync(fd));
  } finally {
    closeSync(fd);
  }
}

/** Relative paths of every file except the top-level manifest.json. Links are refused. */
function walk(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((d) => {
    const rel = prefix ? `${prefix}/${d.name}` : d.name;
    if (d.isSymbolicLink()) throw new ToolError(`team bundle holds a symbolic link: ${rel}`);
    if (d.isDirectory()) return walk(dir, rel);
    if (!d.isFile()) throw new ToolError(`team bundle holds a special file: ${rel}`);
    return rel === "manifest.json" ? [] : [rel];
  });
}

const bundleHashOf = (files: Record<string, string>) =>
  sha256(Object.keys(files).sort().map((p) => `${p}\0${files[p]}\n`).join(""));

/** Manifest of files held in memory; the same hashes as `buildManifest` of the written folder. */
export function manifestOfFiles(variant: string, list: Array<{ path: string; content: Uint8Array }>): Manifest {
  const files = Object.fromEntries(list.map((f) => [f.path, sha256(f.content)]));
  return { variant, bundleHash: bundleHashOf(files), files };
}

export async function buildManifest(dir: string, variant: string): Promise<Manifest> {
  const files: Record<string, string> = {};
  for (const rel of walk(dir).sort()) files[rel] = hashFile(join(dir, rel));
  return { variant, bundleHash: bundleHashOf(files), files };
}

export async function verifyBundle(teamDir: string, m: Manifest, script: string): Promise<{ sha256: string }> {
  if (!/^(scripts|python)\//.test(script) || !Object.hasOwn(m.files, script)) {
    throw new ToolError(`not a team script: ${script}. run_script runs only files under team/scripts and team/python; send new code to run_code.`);
  }
  if (bundleHashOf(m.files) !== m.bundleHash) throw new ToolError("team bundle hash mismatch: the manifest was changed");
  const present = new Set(walk(teamDir));
  for (const rel of Object.keys(m.files)) {
    if (!present.delete(rel)) throw new ToolError(`team bundle file missing: ${rel}`);
    if (hashFile(join(teamDir, rel)) !== m.files[rel]) throw new ToolError(`team bundle hash mismatch: ${rel}`);
  }
  if (present.size) throw new ToolError(`team bundle holds an unlisted file: ${[...present][0]}`);
  return { sha256: m.files[script] };
}

/** The installed bundle of a team: `<D>/teams/<variant>/current` names the hash folder. Returns
 * null when none is installed. */
export function loadTeam(cfg: WorkspaceConfig, variant: string): { dir: string; manifest: Manifest } | null {
  const root = join(cfg.dataDir, "teams", variant);
  let hash: string;
  try {
    hash = readFileSync(join(root, "current"), "utf8").trim();
  } catch (e) {
    if ((e as { code?: string }).code === "ENOENT") return null;
    throw e;
  }
  if (!HASH_RE.test(hash)) throw new ToolError("the team bundle pointer is invalid");
  const dir = join(root, hash);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest;
  if (manifest.variant !== variant || manifest.bundleHash !== hash) throw new ToolError("the team bundle does not match its pointer");
  return { dir, manifest };
}
