import { chmod, lstat, mkdir, mkdtemp, open, rm, unlink } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_FILES,
  MAX_ATTACHMENT_TOTAL_BYTES,
  readAttachmentBytes,
} from "./attachment-limits";
import { sameAttachmentOwner, validateAttachmentName, type AttachmentOwner } from "./attachment-policy";

export interface AttachmentFileInfo {
  id: string;
  name: string;
  size: number;
  path: string;
}

export interface AttachmentStagingLimits {
  maxFiles?: number;
  maxFileBytes?: number;
  maxTotalBytes?: number;
}

/** An isolated turn's private staging directory. File names never become paths. */
export class AttachmentStaging {
  private readonly entries = new Map<string, AttachmentFileInfo>();
  private pending = 0;
  private totalBytes = 0;
  private closed = false;
  private sealed = false;
  private pendingFinished: Array<() => void> = [];
  private disposePromise?: Promise<void>;
  private readonly maxFiles: number;
  private readonly maxFileBytes: number;
  private readonly maxTotalBytes: number;

  private constructor(
    private readonly dir: string,
    private readonly owner: AttachmentOwner,
    limits: AttachmentStagingLimits,
  ) {
    this.maxFiles = limits.maxFiles ?? MAX_ATTACHMENT_FILES;
    this.maxFileBytes = limits.maxFileBytes ?? MAX_ATTACHMENT_BYTES;
    this.maxTotalBytes = limits.maxTotalBytes ?? MAX_ATTACHMENT_TOTAL_BYTES;
  }

  static async create(root: string, owner: AttachmentOwner, limits: AttachmentStagingLimits = {}): Promise<AttachmentStaging> {
    if (!sameAttachmentOwner(owner, owner)) throw new Error("attachment owner required");
    await mkdir(root, { recursive: true, mode: 0o700 });
    const rootStat = await lstat(root);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error("unsafe attachment root");
    const dir = await mkdtemp(join(root, "turn-"));
    await chmod(dir, 0o700);
    return new AttachmentStaging(dir, owner, limits);
  }

  get directory(): string { return this.dir; }
  get count(): number { return this.entries.size; }
  get bytes(): number { return this.totalBytes; }

  info(id: string): AttachmentFileInfo | undefined {
    const e = this.entries.get(id);
    return e ? { ...e } : undefined;
  }

  files(): AttachmentFileInfo[] {
    return [...this.entries.values()].map((e) => ({ ...e }));
  }

  async add(owner: AttachmentOwner, stream: ReadableStream<Uint8Array>, rawName?: string): Promise<string> {
    if (!sameAttachmentOwner(this.owner, owner)) throw new Error("attachment owner mismatch");
    if (this.closed) throw new Error("attachment staging closed");
    if (this.sealed) throw new Error("attachment staging sealed");
    if (this.entries.size + this.pending >= this.maxFiles) throw new Error("too many attachments");
    const name = validateAttachmentName(rawName);
    this.pending++;
    try {
      const contents = await readAttachmentBytes(stream, this.maxFileBytes);
      if (this.totalBytes + contents.byteLength > this.maxTotalBytes) {
        throw new Error("attachment total too large");
      }
      this.totalBytes += contents.byteLength;
      const id = randomUUID();
      const path = join(this.dir, id);
      let handle;
      try {
        handle = await open(path, "wx", 0o600);
        await handle.writeFile(contents);
      } catch (error) {
        this.totalBytes = Math.max(0, this.totalBytes - contents.byteLength);
        await unlink(path).catch(() => {});
        throw error;
      } finally { await handle?.close(); }
      this.entries.set(id, { id, name, size: contents.byteLength, path });
      return id;
    } finally {
      this.pending--;
      if (this.pending === 0) for (const resolveDone of this.pendingFinished.splice(0)) resolveDone();
    }
  }

  async remove(owner: AttachmentOwner, id: string): Promise<boolean> {
    if (!sameAttachmentOwner(this.owner, owner)) throw new Error("attachment owner mismatch");
    if (this.closed) return false;
    const entry = this.entries.get(id);
    if (!entry) return false;
    this.entries.delete(id);
    this.totalBytes = Math.max(0, this.totalBytes - entry.size);
    await unlink(entry.path).catch(() => {});
    return true;
  }

  /** Make the turn directory and its files read-only for the runtime child. */
  async seal(): Promise<void> {
    if (this.sealed) return;
    this.sealed = true;
    for (const entry of this.entries.values()) await chmod(entry.path, 0o400).catch(() => {});
    await chmod(this.dir, 0o500).catch(() => {});
  }

  dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise;
    this.closed = true;
    this.disposePromise = (async () => {
      if (this.pending) await new Promise<void>((resolveDone) => this.pendingFinished.push(resolveDone));
      await chmod(this.dir, 0o700).catch(() => {});
      await rm(this.dir, { recursive: true, force: true });
      this.entries.clear();
      this.totalBytes = 0;
    })();
    return this.disposePromise;
  }
}
