import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { tmpdir } from "node:os";

function canonicalPath(path: string): string {
  let ancestor = resolve(path);
  while (!existsSync(ancestor)) {
    const parent = dirname(ancestor);
    if (parent === ancestor) break;
    ancestor = parent;
  }
  return resolve(realpathSync(ancestor), relative(ancestor, resolve(path)));
}

/** Scratch paths belong to a test worker, never to the application's data directory. */
export function testDataPath(name: string): string {
  if (!name || name.includes("/") || name.includes("\\") || name === "." || name === "..") {
    throw new Error("test data name must be a single path component");
  }
  const dir = process.env.TEST_TEMP_DIR
    ? resolve(process.env.TEST_TEMP_DIR, `run-${process.ppid}`)
    : join(tmpdir(), `co-newbiz-test-${process.pid}`);
  const activeDirs = [resolve(import.meta.dir, "../../db/data")];
  const canonicalDir = canonicalPath(dir);
  const target = canonicalPath(join(dir, name));
  for (const activeData of activeDirs) {
    const fromActive = relative(canonicalPath(activeData), canonicalDir);
    const toActive = relative(target, canonicalPath(activeData));
    if (
      !fromActive ||
      (!isAbsolute(fromActive) && fromActive !== ".." && !fromActive.startsWith(`..${sep}`)) ||
      !toActive ||
      (!isAbsolute(toActive) && toActive !== ".." && !toActive.startsWith(`..${sep}`))
    ) {
      throw new Error("test scratch directory must be outside db/data and configured database directory");
    }
  }
  if (process.env.CO_NEWBIZ_DB_PATH) {
    const active = canonicalPath(process.env.CO_NEWBIZ_DB_PATH);
    if (
      [active, `${active}-wal`, `${active}-shm`].some((file) => {
        const rel = relative(target, file);
        return !rel || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
      })
    ) {
      throw new Error("test scratch path must not match configured database directory file");
    }
  }
  mkdirSync(dir, { recursive: true });
  return join(dir, name);
}
