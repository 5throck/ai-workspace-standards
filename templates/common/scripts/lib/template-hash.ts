// @version 1.0.0
// v1.0.0 (2026-12-23, design docs/designs/2026-12-23-variant-upgrade-tool-defects-design.md §10):
//          content hash of a variant template, stored in its readiness report so a
//          report recorded against other content is visible.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listSourceFiles } from "./source-files.ts";

/** Hash of the template's tracked files; line endings are normalized for cross-platform checkouts. */
export function templateContentHash(templateDir: string): string {
  const hash = createHash("sha256");
  for (const rel of listSourceFiles(templateDir).files.sort()) {
    hash.update(`${rel}\0`).update(readFileSync(join(templateDir, rel), "latin1").replace(/\r\n/g, "\n"));
  }
  return hash.digest("hex");
}
