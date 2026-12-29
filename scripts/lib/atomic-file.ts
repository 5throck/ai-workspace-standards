// @version 1.0.0
/** Replace a file using a unique sibling, preserving the destination on failure. */
import { closeSync, fsyncSync, openSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, dirname, join } from "node:path";

export function atomicWriteFile(
  path: string,
  data: string | Buffer,
  ops = { openSync, writeFileSync, fsyncSync, closeSync, renameSync, unlinkSync },
): void {
  const temp = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  let fd: number | undefined;
  let created = false;
  try {
    fd = ops.openSync(temp, "wx", 0o600);
    created = true;
    ops.writeFileSync(fd, data);
    ops.fsyncSync(fd);
    ops.closeSync(fd);
    fd = undefined;
    ops.renameSync(temp, path);
  } finally {
    if (fd !== undefined) {
      try {
        ops.closeSync(fd);
      } catch {
        /* retain original error */
      }
    }
    if (created) {
      try {
        ops.unlinkSync(temp);
      } catch {
        /* renamed or cleanup unavailable */
      }
    }
  }
}
