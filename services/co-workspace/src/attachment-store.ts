import { lstatSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { HttpError } from "./http";
import { MAX_ATTACHMENT_FILES } from "./attachment-limits";
import { sameAttachmentOwner, validAttachmentTurnId, type AttachmentOwner } from "./attachment-policy";
import { AttachmentStaging, type AttachmentFileInfo } from "./attachment-staging";

export interface AttachmentUploadResult {
  id: string;
  name: string;
  size: number;
}

export interface AttachmentTurnClaim {
  stagingDir: string;
  files: Array<{ id: string; name: string; size: number; path: string }>;
}

interface TurnEntry {
  owner: AttachmentOwner;
  staging: AttachmentStaging;
  consumed: boolean;
  createdAtMs: number;
}

interface AttachmentRecord {
  owner: AttachmentOwner;
  staging: AttachmentStaging;
  file: AttachmentFileInfo;
}

/** Gateway-owned staging store for chat attachments. Every upload is bound to the
 * authenticated principal, the tenant and the client turn id; files live under a private
 * server-generated directory, never under a client filename. Turn directories are removed
 * after the turn, on expiry, on tenant deletion, and at boot (crash cleanup). */
export class AttachmentStore {
  private readonly turns = new Map<string, TurnEntry>();
  private readonly byId = new Map<string, AttachmentRecord>();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(private readonly rootDir: string, opts: { ttlMs?: number; now?: () => number } = {}) {
    this.ttlMs = opts.ttlMs ?? 60 * 60 * 1000;
    this.now = opts.now ?? (() => Date.now());
    this.prepareRoot();
    this.cleanupAll();
  }

  private prepareRoot(): void {
    mkdirSync(this.rootDir, { recursive: true, mode: 0o700 });
    const st = lstatSync(this.rootDir);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error("unsafe attachment root");
  }

  /** Crash cleanup: no upload survives a gateway restart. */
  private cleanupAll(): void {
    for (const entry of readdirSync(this.rootDir, { withFileTypes: true })) {
      if (!entry.name.startsWith("turn-")) continue;
      rmSync(join(this.rootDir, entry.name), { recursive: true, force: true });
    }
  }

  private key(owner: AttachmentOwner): string {
    return `${owner.tenantId}\0${owner.principal}\0${owner.turnId}`;
  }

  private assertOwnerShape(owner: AttachmentOwner): void {
    if (!validAttachmentTurnId(owner.turnId)) {
      throw new HttpError(400, "invalid attachment turn id", "invalid_attachment_turn");
    }
    if (!owner.principal || !owner.tenantId) {
      throw new HttpError(401, "attachment owner required");
    }
  }

  private async stagingFor(owner: AttachmentOwner): Promise<TurnEntry> {
    this.assertOwnerShape(owner);
    const key = this.key(owner);
    const existing = this.turns.get(key);
    if (existing) {
      if (existing.consumed) throw new HttpError(409, "attachment turn already used", "attachment_turn_used");
      return existing;
    }
    const staging = await AttachmentStaging.create(this.rootDir, owner);
    const entry: TurnEntry = { owner: { ...owner }, staging, consumed: false, createdAtMs: this.now() };
    this.turns.set(key, entry);
    return entry;
  }

  async add(owner: AttachmentOwner, stream: ReadableStream<Uint8Array>, name?: string): Promise<AttachmentUploadResult> {
    await this.purgeExpired();
    const entry = await this.stagingFor(owner);
    let id: string;
    try {
      id = await entry.staging.add(owner, stream, name);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message === "too many attachments") throw new HttpError(409, "too many attachments for one turn (max 5)", "attachment_limit_exceeded");
      if (message === "attachment too large" || message === "attachment total too large") {
        throw new HttpError(413, "attachment exceeds the size limit", "attachment_too_large");
      }
      if (message === "attachment owner mismatch") throw new HttpError(403, "attachment owner mismatch");
      if (message === "invalid attachment name") throw new HttpError(400, "invalid attachment name", "invalid_attachment_name");
      if (message === "attachment staging closed" || message === "attachment staging sealed") {
        throw new HttpError(409, "attachment turn is closed", "attachment_turn_used");
      }
      throw err;
    }
    const file = entry.staging.info(id);
    if (!file) throw new Error("attachment write failed");
    this.byId.set(id, { owner: { ...owner }, staging: entry.staging, file });
    return { id, name: file.name, size: file.size };
  }

  private validate(owner: AttachmentOwner, ids: string[]): { entry: TurnEntry; records: AttachmentRecord[] } {
    this.assertOwnerShape(owner);
    if (!Array.isArray(ids) || ids.length > MAX_ATTACHMENT_FILES) {
      throw new HttpError(400, "invalid attachment list", "invalid_attachment_list");
    }
    if (new Set(ids).size !== ids.length) throw new HttpError(400, "duplicate attachment id", "invalid_attachment_list");
    const key = this.key(owner);
    const entry = this.turns.get(key);
    if (!entry || entry.consumed) {
      throw new HttpError(409, "attachment turn is closed or already used", "attachment_turn_used");
    }
    const records: AttachmentRecord[] = [];
    for (const id of ids) {
      if (typeof id !== "string" || id.length === 0 || id.length > 128) {
        throw new HttpError(400, "invalid attachment list", "invalid_attachment_list");
      }
      const rec = this.byId.get(id);
      if (!rec) throw new HttpError(409, "attachment is unavailable or expired", "attachment_invalid");
      if (!sameAttachmentOwner(rec.owner, owner)) throw new HttpError(403, "attachment belongs to another request");
      if (rec.staging !== entry.staging) throw new HttpError(403, "attachment belongs to another request");
      records.push(rec);
    }
    return { entry, records };
  }

  /** Recheck ownership at dispatch without consuming the turn. Opportunistically
   * purges expired uploads first so a stale staging dir cannot be claimed after its
   * one-hour TTL when no later upload has triggered cleanup. */
  async validateTurn(owner: AttachmentOwner, ids: string[]): Promise<void> {
    await this.purgeExpired();
    if (ids.length === 0) return;
    this.validate(owner, ids);
  }

  /** Atomically consume the turn's uploads and make them read-only for the runtime. */
  async claimTurn(owner: AttachmentOwner, ids: string[]): Promise<AttachmentTurnClaim> {
    await this.purgeExpired();
    if (ids.length === 0) return { stagingDir: "", files: [] };
    const { entry, records } = this.validate(owner, ids);
    entry.consumed = true;
    await entry.staging.seal();
    return {
      stagingDir: entry.staging.directory,
      files: records.map((r) => ({ id: r.file.id, name: r.file.name, size: r.file.size, path: r.file.path })),
    };
  }

  async releaseTurn(owner: AttachmentOwner): Promise<void> {
    const key = this.key(owner);
    const entry = this.turns.get(key);
    if (!entry) return;
    this.turns.delete(key);
    for (const [id, rec] of this.byId) {
      if (rec.staging === entry.staging) this.byId.delete(id);
    }
    await entry.staging.dispose();
  }

  async remove(owner: AttachmentOwner, id: string): Promise<boolean> {
    await this.purgeExpired();
    this.assertOwnerShape(owner);
    const rec = this.byId.get(id);
    if (!rec) return false;
    if (!sameAttachmentOwner(rec.owner, owner)) return false;
    const key = this.key(owner);
    const entry = this.turns.get(key);
    if (!entry || entry.consumed) return false;
    const removed = await entry.staging.remove(owner, id);
    if (removed) {
      this.byId.delete(id);
      // Drop an emptied turn immediately instead of leaving an empty turn-* dir
      // behind until the next purge/boot.
      if (entry.staging.count === 0) {
        this.turns.delete(key);
        await entry.staging.dispose();
      }
    }
    return removed;
  }

  async purgeExpired(nowMs = this.now()): Promise<number> {
    let removed = 0;
    for (const [key, entry] of [...this.turns]) {
      if (nowMs - entry.createdAtMs <= this.ttlMs) continue;
      this.turns.delete(key);
      for (const [id, rec] of this.byId) {
        if (rec.staging === entry.staging) this.byId.delete(id);
      }
      await entry.staging.dispose();
      removed++;
    }
    return removed;
  }

  async purgeTenant(tenantId: string): Promise<number> {
    let removed = 0;
    for (const [key, entry] of [...this.turns]) {
      if (entry.owner.tenantId !== tenantId) continue;
      this.turns.delete(key);
      for (const [id, rec] of this.byId) {
        if (rec.staging === entry.staging) this.byId.delete(id);
      }
      await entry.staging.dispose();
      removed++;
    }
    return removed;
  }

  async shutdown(): Promise<void> {
    for (const [key, entry] of [...this.turns]) {
      this.turns.delete(key);
      await entry.staging.dispose();
    }
    this.byId.clear();
    await rm(this.rootDir, { recursive: true, force: true }).catch(() => {});
  }
}
