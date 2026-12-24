// @version 1.0.0
/**
 * external-images.ts — the image variables that compose reads, from external-deps.json.
 *
 *   bun services/co-workspace/scripts/external-images.ts env [manifest]
 *
 * Prints `<ID>_IMAGE=<image>@<digest>` for each entry, never a tag. Exits 1, printing
 * no variable, when an entry has no digest; 2 on a usage error. Offline.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DEFAULT_MANIFEST = join(import.meta.dir, "..", "external-deps.json");
const ID_RE = /^[a-z0-9-]+$/;
const IMAGE_RE = /^[a-z0-9._:/-]+$/;
const DIGEST_RE = /^sha256:[a-f0-9]{64}$/;

/** Throws when an entry cannot be named by id, image and digest. */
export function imageVariables(manifestText: string): string[] {
  const manifest = JSON.parse(manifestText) as {
    dependencies?: Array<{ id?: string; image?: string; digest?: string }>;
  };
  if (!manifest.dependencies?.length) throw new Error("the manifest declares no dependency");
  return manifest.dependencies.map(({ id = "", image = "", digest = "" }) => {
    if (!ID_RE.test(id) || !IMAGE_RE.test(image)) throw new Error(`entry '${id}' is not a valid image entry`);
    if (!DIGEST_RE.test(digest)) throw new Error(`entry '${id}' has no digest — run external-deps.ts install`);
    return `${id.toUpperCase().replaceAll("-", "_")}_IMAGE=${image}@${digest}`;
  });
}

if (import.meta.main) {
  const [command, path = DEFAULT_MANIFEST] = process.argv.slice(2);
  if (command !== "env") {
    console.error("Usage: bun scripts/external-images.ts env [manifest]");
    process.exit(2);
  }
  try {
    console.log(imageVariables(readFileSync(path, "utf8")).join("\n"));
  } catch (err) {
    console.error(`external-images: ${(err as Error).message}`);
    process.exit(1);
  }
}
